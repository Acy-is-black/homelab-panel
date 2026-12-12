import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { createMinecraft, parsePlayers } from '../src/modules/minecraft.js';
import { createPanel } from '../src/server.js';
import { startFakes } from './fakes.js';

const password = 'ein-langes-testpasswort';
let fakes, panel, base, dataDir, cookie;

async function startPanel(dir, rconPassword = 'geheim') {
  const p = createPanel({ dataDir: dir, modules: { minecraft: createMinecraft({ ...fakes.config, rconPassword }) } });
  await new Promise((resolve) => p.server.listen(0, '127.0.0.1', resolve));
  return { ...p, base: `http://127.0.0.1:${p.server.address().port}` };
}
const post = (path, body, headers = {}, url = base) => fetch(`${url}/api/${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: JSON.stringify(body),
});
const get = (path) => fetch(`${base}/api/${path}`, { headers: { cookie } });
const tmp = () => mkdtempSync(join(tmpdir(), 'panel-test-'));

before(async () => {
  fakes = await startFakes({ password: 'geheim' });
  dataDir = tmp();
  panel = await startPanel(dataDir);
  base = panel.base;
  cookie = '';
});

test('ohne Anmeldung ist alles gesperrt', async () => {
  assert.equal((await get('minecraft/status')).status, 401);
  assert.equal((await get('minecraft/logs')).status, 401);
  assert.equal((await post('minecraft/action', { name: 'stop' })).status, 401);
  assert.equal((await post('minecraft/command', { command: 'list' })).status, 401);
  assert.equal(fakes.world.requests.length, 0);
});

test('Einrichtung braucht Code und langes Passwort, geht nur einmal', async () => {
  assert.equal((await post('setup', { code: 'falsch', password })).status, 401);
  assert.equal((await post('setup', { code: panel.auth.setupCode, password: 'kurz' })).status, 400);
  const res = await post('setup', { code: panel.auth.setupCode, password });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
  cookie = res.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('setup', { code: panel.auth.setupCode, password })).status, 409);
  assert.ok(!readFileSync(join(dataDir, 'users.json'), 'utf8').includes(password));
});

test('Status führt Ping, Docker und Spielerliste zusammen', async () => {
  const s = await (await get('minecraft/status')).json();
  assert.equal(s.state, 'online');
  assert.deepEqual(s.game, { version: '1.21.11', motd: 'Homelab Vanilla', online: 2, max: 10 });
  assert.deepEqual(s.players, ['Alex_01', 'Steve']);
  assert.equal(Math.round(s.stats.cpuPercent), 20);
  assert.equal(s.stats.memory, 3 * 2 ** 30);
  assert.deepEqual(s.problems, []);
});

test('Befehle: Antwort, lange Antwort, Reihenfolge, eine Verbindung', async () => {
  const run = async (command) => (await (await post('minecraft/command', { command })).json()).answer;
  assert.equal(await run('/say hi'), 'OK: say hi');
  assert.equal((await run('help')).length, 9000);
  assert.deepEqual(await Promise.all(['a', 'help', 'b'].map(run)), ['OK: a', 'h'.repeat(9000), 'OK: b']);
  assert.equal(fakes.world.rconConnections, 1);
  assert.equal((await post('minecraft/command', { command: 'a\nb' })).status, 400);
  assert.equal((await post('minecraft/command', { command: 'ä'.repeat(800) })).status, 400);
});

test('fremde Webseiten können nichts auslösen', async () => {
  assert.equal((await post('minecraft/action', { name: 'stop' }, { 'Content-Type': 'text/plain' })).status, 415);
});

test('nur erlaubte Aktionen und Pfade', async () => {
  assert.equal((await post('minecraft/action', { name: '../../vaultwarden/stop' })).status, 400);
  assert.equal((await get('constructor/status')).status, 404);
  assert.equal((await get('minecraft/nix')).status, 404);
});

test('Spieler verwalten: Listen aus Dateien, Änderung per Befehl, nur gültige Namen', async () => {
  const status = async () => (await get('minecraft/status')).json();
  let s = await status();
  assert.deepEqual([s.whitelist, s.ops, s.banned], [['Alex_01', 'Steve'], ['Steve'], []]);
  for (const [name, action] of [['Neu', 'whitelist-add'], ['Alex_01', 'op'], ['Steve', 'deop'], ['Boese', 'ban']]) {
    assert.equal((await post('minecraft/player', { name, action })).status, 200);
  }
  s = await status();
  assert.deepEqual([s.whitelist, s.ops, s.banned], [['Alex_01', 'Steve', 'Neu'], ['Alex_01'], ['Boese']]);
  for (const name of ['@a', 'a b', 'a\nop x', '', 'x'.repeat(17), null, ['Steve']]) {
    const before = fakes.world.commands.length;
    const res = await post('minecraft/player', { name, action: 'kick' });
    if (res.status === 200) assert.fail(`Name ${JSON.stringify(name)} wurde angenommen`);
    assert.equal(fakes.world.commands.length, before);
  }
  assert.equal((await post('minecraft/player', { name: 'Steve', action: 'constructor' })).status, 400);
});

test('Backups: Liste, auslösen, kein zweites währenddessen', async () => {
  let { backups } = await (await get('minecraft/status')).json();
  assert.deepEqual(backups.files.map((f) => f.name), ['world-neu.tar.gz', 'world-alt.tar.gz']);
  assert.equal(backups.running, false);
  const double = await Promise.all([post('minecraft/backup', {}), post('minecraft/backup', {})]);
  assert.deepEqual(double.map((r) => r.status).sort(), [200, 409]);
  await new Promise((r) => setTimeout(r, 200));
  ({ backups } = await (await get('minecraft/status')).json());
  assert.equal(backups.files[0].name, 'world-jetzt.tar.gz');
  assert.equal(backups.running, true, 'frische Datei gilt noch als in Arbeit');
  assert.equal((await post('minecraft/backup', {})).status, 409);
  assert.equal(fakes.world.requests.filter((r) => r.includes('minecraft-backup')).length, 1);
});

test('Logs kommen live, ohne Farbcodes, und werden beim Schließen beendet', async () => {
  const abort = new AbortController();
  const res = await fetch(`${base}/api/minecraft/logs`, { headers: { cookie }, signal: abort.signal });
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  while (!text.includes('Beispiel')) text += (await reader.read()).value;
  assert.ok(text.includes('data: [12:00:00] [Server thread/INFO]: Done (4.2s)!\n\n'));
  abort.abort();
  while (fakes.world.logClients.size) await new Promise((r) => setTimeout(r, 10));
});

test('Stoppen antwortet sofort, sperrt weitere Aktionen und zeigt dann offline', async () => {
  assert.equal((await post('minecraft/action', { name: 'stop' })).status, 200);
  assert.equal((await post('minecraft/action', { name: 'start' })).status, 409);
  await new Promise((r) => setTimeout(r, 200));
  const s = await (await get('minecraft/status')).json();
  assert.equal(s.state, 'offline');
  assert.equal(s.busy, null);
  await post('minecraft/action', { name: 'start' });
  await new Promise((r) => setTimeout(r, 200));
});

test('falsches RCON-Passwort wird verständlich gemeldet', async () => {
  const other = await startPanel(tmp(), 'falsch');
  const res = await post('setup', { code: other.auth.setupCode, password }, {}, other.base);
  const own = res.headers.get('set-cookie').split(';')[0];
  const s = await (await fetch(`${other.base}/api/minecraft/status`, { headers: { cookie: own } })).json();
  assert.equal(s.state, 'online');
  assert.match(s.problems[0], /RCON-Passwort stimmt nicht/);
});

test('Abmelden beendet die Sitzung, Passwort gilt nach Neustart, Sperre nach 5 Versuchen', async () => {
  await post('logout', {});
  assert.equal((await get('minecraft/status')).status, 401);
  const again = await startPanel(dataDir);
  assert.equal((await post('login', { password }, {}, again.base)).status, 200);
  const codes = await Promise.all(Array.from({ length: 8 }, async () => (await post('login', { password: 'x' }, {}, again.base)).status));
  assert.equal(codes.filter((c) => c === 401).length, 5);
  assert.equal((await post('login', { password }, {}, again.base)).status, 429);
});

test('Spielerliste', () => {
  assert.deepEqual(parsePlayers('There are 0 of a max of 10 players online: '), []);
  assert.deepEqual(parsePlayers('There are 1 of a max of 10 players online: A'), ['A']);
});
