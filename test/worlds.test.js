import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { readArchive } from '../src/archive.js';
import { createMinecraft } from '../src/modules/minecraft.js';
import { readProperties, writeProperties } from '../src/settings.js';
import { startFakes } from './fakes.js';
import { PLAYER_IDS, tar } from './world.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'panel-test-'));
const LEVEL = ['./world/level.dat', 'neu'];
const pack = (entries) => gzipSync(tar(entries));
const GiB = 2 ** 30;

// Eigener nachgebauter Server und eigenes Panel, mit kurzen Wartezeiten
async function setup(options = {}) {
  const fakes = await startFakes({ password: 'geheim', radius: 2 });
  const { dataDir, backupDir } = fakes.config, stateDir = tmp();
  fakes.world.actionDelay = 10;
  const open = () => createMinecraft({ ...fakes.config, rconPassword: 'geheim', stateDir, writingMs: 100, worldOptions: { pollMs: 10, stopMs: 200, startMs: 400, free: async () => 100 * GiB, ...options } });
  const at = (...parts) => join(dataDir, ...parts);
  const mark = (file = 'world/marke.txt') => writeFileSync(at(file), 'alt');
  const finish = async (panel) => {
    for (let i = 0; i < 500; i++) {
      if (!(await panel['GET status']()).busy) return panel['GET status']();
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail('wird nicht fertig');
  };
  const add = (name, content) => fakes.addBackup(name, new Date(Date.now() - 60_000), content);
  const leftovers = () => readdirSync(dataDir).filter((name) => name.startsWith('panel-') || name === '.paused');
  const kept = () => readdirSync(dataDir).filter((name) => name.startsWith('vorher-'));
  return { ...fakes, dataDir, backupDir, stateDir, open, at, mark, finish, add, leftovers, kept };
}

test('Archiv: kaputt, abgeschnitten, Ausbruch aus dem Ordner, Links', async () => {
  const dir = tmp(), outside = join(dir, 'draussen');
  mkdirSync(outside);
  const run = async (content) => {
    const file = join(dir, 'a.tar.gz'), target = mkdtempSync(join(outside, 'ziel-'));
    writeFileSync(file, content);
    const around = () => readdirSync(dir, { recursive: true }).filter((name) => !name.startsWith(target.slice(dir.length + 1)));
    const before = around();
    await assert.rejects(readArchive(file), { status: 409 });
    await assert.rejects(readArchive(file, target), { status: 409 });
    assert.deepEqual([around(), readdirSync(target).filter((name) => name !== 'world')], [before, []], 'nichts außerhalb');
    assert.ok(!readdirSync(target, { recursive: true }).some((name) => /boese|link|harmlos/.test(name)));
  };
  const good = pack([LEVEL, ['./world/gross', Buffer.alloc(300_000, 7)]]);
  await run(good.subarray(0, good.length - 4));
  await run(good.subarray(0, good.length / 2));
  await run(gzipSync(tar([LEVEL]).subarray(0, -1024)));
  await run(gzipSync(tar([LEVEL, ['./world/b', 'x'.repeat(2000)]]).subarray(0, 2500)));
  await run(Buffer.from('kein Archiv'));
  await run(Buffer.alloc(0));
  const flipped = tar([LEVEL]);
  flipped[3] ^= 1;
  await run(gzipSync(flipped));
  for (const name of ['./world/../../boese', '../boese', '/etc/boese', 'world/..', 'C:/boese', 'world\\..\\..\\boese', `./world/${'../'.repeat(50)}boese`]) await run(pack([LEVEL, [name, 'x']]));
  for (const type of ['1', '2', '3', '6', 'S']) await run(pack([LEVEL, ['./world/link', '', type]]));
  await run(pack([LEVEL, ['./x', `${'30 path=../../boese'.length + 1} path=../../boese\n`, 'x'], ['./world/harmlos', 'x']]));
});

test('Archiv: nur "world" wird ausgepackt, lange Namen und Dateien über Blockgrenzen stimmen', async () => {
  const dir = tmp(), file = join(dir, 'a.tar.gz'), long = `./world/${'ordner/'.repeat(20)}datei.txt`, big = Buffer.from(Array.from({ length: 200_001 }, (_, i) => i % 251));
  writeFileSync(file, pack([['./', null], ['./ops.json', '[]'], ['./link', '', '2'], ['./world/', null], LEVEL, ['./world/leer/', null], [long, 'lang'], ['./world/gross', big], ['./welt/x', 'x']]));
  assert.deepEqual(await readArchive(file, join(dir, 'ziel')), { size: 3 + 4 + big.length, level: true });
  assert.deepEqual(readdirSync(join(dir, 'ziel')), ['world']);
  assert.equal(readFileSync(join(dir, 'ziel', long), 'utf8'), 'lang');
  assert.deepEqual(readFileSync(join(dir, 'ziel', 'world', 'gross')), big);
  assert.ok(existsSync(join(dir, 'ziel', 'world', 'leer')));
  writeFileSync(file, pack([['./ops.json', '[]']]));
  assert.equal((await readArchive(file)).level, false);
});

test('Zurückspielen: Backup davor, Welt getauscht, alte bleibt liegen, Karte neu', async () => {
  const s = await setup(), panel = s.open(), reset = panel['POST reset'];
  s.add('world-alt.tar.gz', pack([LEVEL, ['./ops.json', 'fremd'], ['./world/region.txt', 'r']]));
  s.mark();
  mkdirSync(join(s.stateDir, 'map'));
  for (const body of [{ kind: 'restore' }, { kind: 'restore', file: '../x.tar.gz', confirm: 'Zurückspielen' }, { kind: 'restore', file: 'world-alt.tar.gz' }, { kind: 'restore', file: 'world-alt.tar.gz', confirm: 'ja' }, { kind: 'constructor' }, {}]) {
    await assert.rejects(reset(body), (err) => err.status === 400 || err.status === 404);
  }
  assert.ok(!s.world.requests.some((request) => request.startsWith('POST')));
  await reset({ kind: 'restore', file: 'world-alt.tar.gz', confirm: ' zurückspielen ' });
  await assert.rejects(reset({ kind: 'nether', confirm: 'Nether' }), { status: 409 });
  for (const [route, body] of [['POST action', { name: 'restart' }], ['POST backup'], ['POST settings', { values: { 'max-players': 5 } }]]) {
    await assert.rejects(panel[route](body), { status: 409 }, route);
  }
  assert.equal((await panel['GET status']()).busy, 'world');
  const status = await s.finish(panel);
  assert.deepEqual(status.problems, []);
  assert.equal(status.state, 'online');
  assert.deepEqual(readdirSync(s.at('world')).sort(), ['level.dat', 'region.txt']);
  assert.notEqual(readFileSync(s.at('ops.json'), 'utf8'), 'fremd');
  assert.deepEqual(s.leftovers(), []);
  assert.equal(readFileSync(s.at(s.kept()[0], 'world', 'marke.txt'), 'utf8'), 'alt');
  assert.ok(!existsSync(join(s.stateDir, 'map')));
  assert.equal(s.world.backupPaused, false);
  assert.deepEqual(s.world.requests.filter((request) => request.startsWith('POST')), ['POST /containers/minecraft-backup/restart', 'POST /containers/minecraft/stop', 'POST /containers/minecraft/start']);

  const [old] = await panel['GET old']();
  assert.equal(old.kind, 'restore');
  assert.ok(old.size > 0);
  await assert.rejects(panel['POST old']({ name: 'world', confirm: 'Löschen' }), { status: 404 });
  await assert.rejects(panel['POST old']({ name: old.name }), { status: 400 });
  assert.deepEqual(await panel['POST old']({ name: old.name, confirm: 'löschen' }), []);
  assert.deepEqual(s.kept(), []);
  assert.ok(existsSync(s.at('world', 'level.dat')));
});

test('Resets: nur das Gewählte verschwindet', async () => {
  const s = await setup(), panel = s.open();
  const nether = 'world/dimensions/minecraft/the_nether/region/r.0.0.mca', end = 'world/dimensions/minecraft/the_end/region/r.0.0.mca';
  for (const file of [nether, end, 'world/marke.txt']) s.mark(file);
  await panel['POST reset']({ kind: 'nether', confirm: 'Nether' });
  assert.deepEqual((await s.finish(panel)).problems, []);
  assert.deepEqual([nether, end, 'world/marke.txt'].map((file) => existsSync(s.at(file))), [false, true, true]);
  assert.ok(existsSync(s.at(s.kept()[0], nether)));

  const stats = (name) => existsSync(s.at('world', 'players', 'stats', `${PLAYER_IDS[name]}.json`));
  assert.deepEqual(await panel['GET saves'](), ['Mia']);
  await assert.rejects(panel['POST reset']({ kind: 'player', player: 'Niemand', confirm: 'Niemand' }), { status: 404 });
  await assert.rejects(panel['POST reset']({ kind: 'player', player: 'Mia', confirm: 'Steve' }), { status: 400 });
  await panel['POST reset']({ kind: 'player', player: 'Mia', confirm: 'Mia' });
  assert.deepEqual((await s.finish(panel)).problems, []);
  assert.deepEqual([stats('Mia'), stats('Steve')], [false, true]);
  assert.deepEqual(await panel['GET saves'](), []);

  await panel['POST places']({ add: { name: 'Basis', color: 0, player: 'Steve' } });
  await panel['POST reset']({ kind: 'world', confirm: 'Neue Welt' });
  assert.deepEqual((await s.finish(panel)).problems, []);
  assert.ok(!existsSync(s.at('world/marke.txt')) && existsSync(s.at('world/level.dat')));
  assert.deepEqual((await panel['GET map']()).places, []);
  assert.equal(s.kept().length, 3);
});

test('Gestoppter Server: sichert trotzdem vorher und bleibt gestoppt', async () => {
  const s = await setup(), panel = s.open();
  s.world.running = false;
  s.mark();
  await panel['POST reset']({ kind: 'world', confirm: 'Neue Welt' });
  const status = await s.finish(panel);
  assert.deepEqual([status.state, status.problems.filter((text) => !/Spielerliste/.test(text))], ['offline', []]);
  assert.equal(s.world.backupPaused, true);
  assert.deepEqual(s.leftovers(), []);
  assert.ok(!existsSync(s.at('world')));
});

// Nach jedem Fehler: alte Welt an ihrem Platz, nichts Halbes übrig, Meldung da
async function failing(s, body, message) {
  s.mark();
  const panel = s.open();
  await panel['POST reset'](body);
  const { problems, backups } = await s.finish(panel);
  assert.match(problems.join(' '), message);
  assert.match(problems.join(' '), /alles ist wieder wie vorher/);
  assert.equal(readFileSync(s.at('world/marke.txt'), 'utf8'), 'alt');
  assert.deepEqual([s.leftovers(), s.kept()], [[], []]);
  assert.equal(readFileSync(join(s.stateDir, 'welt.json'), 'utf8'), 'null');
  return backups;
}
const restore = { kind: 'restore', file: 'world-x.tar.gz', confirm: 'Zurückspielen' };

test('Fehler: kaputtes Backup, keine Welt darin, zu wenig Platz, kein Backup möglich', async () => {
  const s = await setup();
  for (const [content, message] of [[pack([LEVEL]).subarray(0, -9), /kaputt oder unvollständig/], [pack([LEVEL, ['./world/../../x', 'x']]), /unerlaubter Pfad/], [pack([['./ops.json', '[]']]), /keine Welt/]]) {
    s.add('world-x.tar.gz', content);
    await failing(s, restore, message);
    assert.ok(!s.world.requests.includes('POST /containers/minecraft/stop'), 'Server läuft einfach weiter');
  }
  s.config.backupContainer = 'fehlt';
  await failing(s, { kind: 'world', confirm: 'Neue Welt' }, /Backup vorher hat nicht geklappt/);

  const full = await setup({ free: async () => GiB / 4 });
  await assert.rejects(full.open()['POST reset']({ kind: 'world', confirm: 'Neue Welt' }), /zu wenig Speicher/);
  let asked = 0;
  const later = await setup({ free: async () => asked++ ? GiB / 4 : 100 * GiB });
  later.add('world-x.tar.gz', pack([LEVEL]));
  await failing(later, restore, /zu wenig Speicher/);
});

test('Fehler: Server stoppt nicht, startet mit der neuen Welt nicht', async () => {
  const s = await setup();
  s.add('world-x.tar.gz', pack([LEVEL]));
  s.world.ignoresStop = true;
  await failing(s, restore, /nicht stoppen/);
  assert.equal(s.world.running, true);
  s.world.ignoresStop = false;
  s.world.breaksOnStart = true;
  await failing(s, restore, /startet damit nicht/);
  assert.equal(s.world.requests.findLast((request) => request.startsWith('POST')), 'POST /containers/minecraft/start');
  s.world.running = true;
  await failing(s, { kind: 'nether', confirm: 'Nether' }, /startet damit nicht/);
  assert.ok(existsSync(s.at('world/dimensions/minecraft/the_nether')));
});

test('Absturz mitten im Tausch: beim nächsten Start ist alles wieder da', async () => {
  const kept = 'vorher-restore-20261212-120000.tmp';
  const entry = { kind: 'restore', items: ['world'], restore: true, running: true, kept };
  const stages = {
    'beim Auspacken': (s) => { mkdirSync(s.at('panel-neu.tmp/world'), { recursive: true }); writeFileSync(s.at('.paused'), ''); },
    'alte Welt weg, neue noch nicht da': (s) => { mkdirSync(s.at('panel-neu.tmp/world'), { recursive: true }); mkdirSync(s.at(kept)); renameSync(s.at('world'), s.at(kept, 'world')); s.world.running = false; },
    'neue Welt da': (s) => { mkdirSync(s.at(kept)); renameSync(s.at('world'), s.at(kept, 'world')); mkdirSync(s.at('world')); s.world.running = true; },
    'mitten im Zurücktauschen': (s) => { mkdirSync(s.at(kept)); renameSync(s.at('world'), s.at(kept, 'world')); mkdirSync(s.at('panel-weg.tmp/world'), { recursive: true }); s.world.running = false; },
  };
  for (const [name, prepare] of Object.entries(stages)) {
    const s = await setup();
    s.mark();
    prepare(s);
    writeFileSync(join(s.stateDir, 'welt.json'), JSON.stringify(entry));
    const panel = s.open();
    await assert.rejects(panel['POST action']({ name: 'start' }), { status: 409 }, name);
    const status = await s.finish(panel);
    assert.equal(status.state, 'online', name);
    assert.equal(readFileSync(s.at('world/marke.txt'), 'utf8'), 'alt', name);
    assert.deepEqual([s.leftovers(), s.kept()], [[], []], name);
  }
});

test('Einstellungen: lesen, ändern, feste Werte aus dem Stack', async () => {
  const s = await setup(), panel = s.open(), file = s.at('server.properties');
  const list = Object.fromEntries((await panel['GET settings']()).map((entry) => [entry.id, entry]));
  assert.deepEqual([list.motd.value, list['max-players'].fixed, list['view-distance'].value, list['allow-flight'].value, list['level-seed'].fixed], ['§aHomelab Vanilla', 'MAX_PLAYERS', 10, false, null]);
  assert.ok(!JSON.stringify(list).includes('geheim'));
  const before = readFileSync(file, 'utf8');
  for (const values of [{ 'max-players': 5 }, { 'view-distance': 2 }, { 'view-distance': '10' }, { 'view-distance': 12, 'rcon.password': 'x' }, { motd: '' }, { motd: 'a\nrcon.password=x' }, { motd: 'x'.repeat(101) }, { gamemode: 'gott' }, { 'allow-flight': 'true' }, { constructor: 1 }, {}, null]) {
    await assert.rejects(panel['POST settings']({ values }), (err) => [400, 409].includes(err.status), JSON.stringify(values));
    assert.equal(readFileSync(file, 'utf8'), before);
  }
  await panel['POST settings']({ values: { motd: 'Grüße: #1 = \\o/ 🎮', 'view-distance': 12, 'allow-flight': true, 'level-seed': '-42' } });
  const text = readFileSync(file, 'utf8');
  assert.match(text, /^[\x20-\x7e\n]*$/);
  const props = readProperties(text);
  assert.deepEqual([props.motd, props['view-distance'], props['allow-flight'], props['level-seed'], props['max-players'], text.split('\n').length], ['Grüße: #1 = \\o/ 🎮', '12', 'true', '-42', '10', before.split('\n').length]);
  s.world.env = ['OVERRIDE_SERVER_PROPERTIES=false', 'MAX_PLAYERS=10'];
  assert.ok((await panel['GET settings']()).every((entry) => entry.fixed === null));
  rmSync(file);
  await assert.rejects(panel['GET settings'](), { status: 409 });
  assert.equal(writeProperties('a=1\r\n#b=2', { b: ' x' }), 'a=1\n#b=2\nb=\\ x\n');
});

test('Eigene Welt: hochgeladen, getauscht, alte bleibt liegen; ohne level.dat und wenn sie nicht startet, bleibt die alte', async () => {
  const s = await setup(), panel = s.open(), body = { kind: 'upload', confirm: 'Ersetzen' };
  const upload = (file) => { mkdirSync(s.at('welt-upload.tmp', 'world'), { recursive: true }); s.mark(`welt-upload.tmp/world/${file}`); };
  s.mark();
  await assert.rejects(panel['POST reset'](body), { status: 409 });
  upload('region.txt');
  await assert.rejects(panel['POST reset'](body), { status: 409 });
  upload('level.dat');
  await assert.rejects(panel['POST reset']({ ...body, confirm: '' }), { status: 400 });
  await panel['POST reset'](body);
  assert.deepEqual((await s.finish(panel)).problems, []);
  assert.deepEqual(readdirSync(s.at('world')).sort(), ['level.dat', 'region.txt']);
  assert.ok(existsSync(s.at(s.kept()[0], 'world', 'marke.txt')) && !existsSync(s.at('welt-upload.tmp')));
  const [old] = await panel['GET old']();
  assert.equal(old.kind, 'upload');
  await panel['POST old']({ name: old.name, confirm: 'Löschen' });

  s.mark();
  upload('level.dat');
  s.world.breaksOnStart = true;
  await failing(s, body, /startet damit nicht/);
  assert.ok(existsSync(s.at('world', 'marke.txt')));
});

test('Welt löschen bei gestopptem Server: Kopie bleibt, Server bleibt aus, danach passt eine eigene hinein', async () => {
  const s = await setup(), panel = s.open();
  s.world.running = false;
  await panel['POST remove']({ path: 'world/level.dat' });
  s.mark('world/level.dat');
  await panel['POST reset']({ kind: 'world', remove: true, confirm: 'Löschen' });
  assert.deepEqual((await s.finish(panel)).problems, []);
  assert.deepEqual([existsSync(s.at('world')), s.kept().length, s.world.running], [false, 1, false]);
  for (const path of ['welt-upload.tmp', 'welt-upload.tmp/world']) await panel['POST folder']({ path });
  s.mark('welt-upload.tmp/world/level.dat');
  await panel['POST reset']({ kind: 'upload', confirm: 'Ersetzen' });
  assert.deepEqual((await s.finish(panel)).problems, []);
  assert.deepEqual([existsSync(s.at('world', 'level.dat')), s.world.running], [true, false]);
});
