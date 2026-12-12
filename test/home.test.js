import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { mergeApps } from '../public/apps.js';
import { createHome, parseDomain } from '../src/modules/home.js';
import { startHomeFakes } from './home-fakes.js';

const start = async (change = {}) => {
  const fakes = await startHomeFakes();
  return { fakes, home: createHome({ dataDir: tmpdir(), ...fakes.config, ...change }) };
};

test('Status: alle Zimmer, ohne Geheimnisse aus Docker', async () => {
  const { home } = await start();
  const s = await home['GET status']();
  assert.deepEqual(s.programs.find((p) => p.name === 'immich'), { name: 'immich', image: 'ghcr.io/immich-app/immich-server', running: true, sick: false, can: ['restart', 'stop'], ports: [2283] });
  assert.ok(!JSON.stringify(s).includes('streng-geheim'));
  assert.equal(s.ads.on, true);
  assert.deepEqual(s.ads.sites, [{ domain: 'spiel.example', allowed: true }]);
  assert.deepEqual(s.addresses[0], { id: 1, domains: ['panel.home.arpa'], target: '192.168.1.20:8090', on: true, https: true });
  assert.ok(s.pc.diskTotal > s.pc.diskFree && s.pc.memoryTotal > s.pc.memory);
});

test('Programme: nur Erlaubtes, wichtige lassen sich nicht stoppen', async () => {
  const { fakes, home } = await start();
  const act = (name, action) => home['POST program']({ name, action });
  await act('immich', 'stop');
  assert.equal(fakes.containers.immich.State, 'exited');
  await act('immich', 'start');
  assert.equal(fakes.containers.immich.State, 'running');
  for (const name of ['npm', 'adguard', 'portainer', 'minecraft', 'minecraft-backup', 'panel', 'panel-socket-proxy']) await assert.rejects(act(name, 'stop'), { status: 409 }, name);
  await assert.rejects(act('minecraft', 'restart'), { status: 409 });
  await assert.rejects(act('../x', 'stop'), { status: 404 });
  await assert.rejects(act('immich', 'kill'), { status: 400 });
  await act('npm', 'restart');
  assert.deepEqual(fakes.actions, ['immich/stop', 'immich/start', 'npm/restart']);
});

test('Werbeblocker: Pause endet von selbst, fremde Regeln bleiben', async () => {
  const { fakes, home } = await start();
  await home['POST protection']({ on: false });
  const { ads } = await home['GET status']();
  assert.deepEqual([ads.on, ads.pausedMs], [false, 600_000]);
  await home['POST protection']({ on: true });
  assert.equal(fakes.adguard.on, true);

  const site = (domain, rule) => home['POST site']({ domain, rule });
  await Promise.all([site('https://www.Werbung.example/seite?x=1', 'block'), site('gut.example', 'allow')]);
  assert.deepEqual(fakes.adguard.rules, ['# meine Regeln', '@@||spiel.example^', '/werbung[0-9]+/', '||werbung.example^', '@@||gut.example^']);
  await site('werbung.example', 'allow');
  await site('gut.example', 'none');
  assert.deepEqual(fakes.adguard.rules, ['# meine Regeln', '@@||spiel.example^', '/werbung[0-9]+/', '@@||werbung.example^']);
  await assert.rejects(site('panel.home.arpa', 'block'), { status: 400 });
});

test('Adressen: Eingaben', () => {
  assert.equal(parseDomain(' Fotos.home.arpa '), 'fotos.home.arpa');
  for (const bad of ['', 'de', '*', '192.168.1.1', 'a b.de', 'x^$important.de', 'a.de\n||b.de', null, {}]) assert.throws(() => parseDomain(bad), { status: 400 }, String(bad));
});

test('Adressen: schalten und anlegen mit passendem Zertifikat', async () => {
  const { fakes, home } = await start();
  await home['POST address']({ id: 2, on: false });
  assert.equal(fakes.npm.hosts[1].enabled, false);
  await assert.rejects(home['POST address']({ id: '2/../1', on: false }), { status: 400 });
  const add = (body) => home['POST newaddress']({ domain: 'fotos.home.arpa', host: '192.168.1.20', port: 2283, ...body });
  await add();
  const { domain_names, forward_host, forward_port, certificate_id, ssl_forced } = fakes.npm.hosts.at(-1);
  assert.deepEqual([domain_names, forward_host, forward_port, certificate_id, ssl_forced], [['fotos.home.arpa'], '192.168.1.20', 2283, 7, true]);
  await assert.rejects(add({ domain: 'fotos.fremd.example' }), { status: 409 });
  for (const body of [{ host: 'x; deny all' }, { host: '' }, { port: 0 }, { port: '80' }]) await assert.rejects(add(body), { status: 400 });
});

test('Abgelaufene Anmeldung wird erneuert', async () => {
  const { fakes, home } = await start();
  await home['GET status']();
  fakes.npm.token = 'neu';
  assert.equal((await home['GET status']()).addresses.length, 3);
  assert.equal(fakes.npm.logins, 2);
});

test('Falsches Passwort: klare Meldung, kein Dauerfeuer', async () => {
  const fakes = await startHomeFakes();
  const { dockerUrl, adguard, npm } = fakes.config;
  const home = createHome({ dockerUrl, dataDir: tmpdir(), adguard: { ...adguard, password: 'falsch' }, npm: { ...npm, password: 'falsch' } });
  for (let i = 0; i < 4; i++) {
    const s = await home['GET status']();
    assert.ok(Array.isArray(s.programs));
    if (i) assert.match(s.ads.error + s.addresses.error, /AdGuard lehnt.*Nginx Proxy Manager lehnt/);
  }
  assert.equal(fakes.adguard.denied, 2);
  assert.equal(fakes.npm.logins, 1);
});

test('Nicht verbunden oder nicht erreichbar: der Rest geht weiter', async () => {
  const { home } = await start({ adguard: { url: '' }, npm: { url: 'http://127.0.0.1:1' } });
  const s = await home['GET status']();
  assert.deepEqual(s.ads, { setup: true });
  assert.match(s.addresses.error, /nicht erreichbar/);
  assert.ok(Array.isArray(s.programs));
  await assert.rejects(home['POST protection']({ on: false }), { status: 409 });
});

test('Übersicht: Programm und Adresse gehören zusammen', () => {
  const program = (name, image, ports, more) => ({ name, image, ports, running: true, sick: false, can: ['restart'], ...more });
  const address = (id, domain, target) => ({ id, domains: [domain], target, on: true });
  const { apps, hidden } = mergeApps([
    program('fotos', 'x/immich-server', [2283]), program('vault', 'vaultwarden/server', [8222], { running: false }), program('panel', 'x/homelab-panel', [8090], { can: [] }), program('intern', 'x/y', []),
  ], [
    address(1, 'panel.home.arpa', '10.0.0.2:8090'), address(2, 'bilder.home.arpa', '10.0.0.2:2283'), address(3, 'drucker.home.arpa', '10.0.0.9:8222'), address(4, 'y.home.arpa', 'intern:80'),
  ], 'panel.home.arpa');
  assert.deepEqual(apps.map((a) => [a.name, a.addresses.map((x) => x.id)]), [['Vaultwarden', []], ['Drucker', [3]], ['Immich', [2]], ['Intern', [4]]]);
  assert.deepEqual(hidden, ['Dieses Panel']);
});

test('Startseite hält die eigene Sicherheitsregel ein (kein Skript oder Stil im HTML)', () => {
  const html = readFileSync(new URL('../public/home.html', import.meta.url), 'utf8');
  assert.ok(!/ style=|<style| on\w+=|<script(?! type="module" src=)/.test(html));
});
