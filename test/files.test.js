import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { createFiles, MASK, MAX_TEXT, MAX_UPLOAD } from '../src/files.js';
import { createPanel } from '../src/server.js';

const PROPS = '#Minecraft\nmotd=Hallo\nmanagement-server-secret=abc\\=def\nrcon.password=sehr-geheim\n';

function setup(options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'panel-dateien-')), dataDir = join(root, 'data'), at = (...parts) => join(dataDir, ...parts);
  for (const dir of ['logs', 'world', 'leer', 'vorher-end-20261212-120000.tmp']) mkdirSync(at(dir), { recursive: true });
  writeFileSync(join(root, 'draussen.txt'), 'draussen');
  writeFileSync(at('server.properties'), PROPS);
  writeFileSync(at('.rcon-cli.yaml'), 'host: x\npassword: "sehr-geheim"\n');
  writeFileSync(at('rest.log'), 'x sehr-geheim y');
  writeFileSync(at('ops.json'), '[]');
  writeFileSync(at('server.jar'), Buffer.from([80, 75, 0, 1]));
  writeFileSync(at('world', 'level.dat'), 'welt');
  const files = createFiles({ dataDir, secret: 'sehr-geheim', level: async () => undefined, stopped: async () => false, idle() {}, ...options });
  const save = (path, text, time = null) => files.save({ path, time }, Readable.from([Buffer.from(text)]), Buffer.byteLength(text));
  return { root, dataDir, at, files, save, time: async (path) => String((await files.open({ path })).time) };
}
const refused = (promise, message) => assert.rejects(promise, (err) => [400, 404, 409, 413].includes(err.status), message);

test('Dateien: kein Weg führt aus dem Datenordner', async () => {
  const { root, at, files, save } = setup();
  const bad = ['..', '../draussen.txt', 'logs/../../draussen.txt', '/etc/passwd', 'C:/Windows', 'logs//x', './ops.json', 'logs\\..\\..\\draussen.txt', 'ops.json\0', 'ops.json/', 'ops.json/x', 'x'.repeat(2000), null, undefined, ['ops.json'], { length: 1 }];
  symlinkSync(root, at('raus'), 'junction');
  for (const path of [...bad, 'raus', 'raus/draussen.txt']) {
    await refused(files.open({ path }), `öffnen ${JSON.stringify(path)}`);
    await refused(files.download(path), `laden ${JSON.stringify(path)}`);
    await refused(files.remove({ path }), `löschen ${JSON.stringify(path)}`);
    await refused(files.rename({ path, name: 'neu' }), `umbenennen ${JSON.stringify(path)}`);
  }
  for (const path of [...bad, 'raus/neu.txt', 'gibtsnicht/neu.txt']) {
    await refused(save(path, 'böse'), `speichern ${JSON.stringify(path)}`);
    await refused(files.folder({ path }), `Ordner ${JSON.stringify(path)}`);
  }
  for (const name of ['..', '../x', 'logs/x', 'a\\b', '', 'a\nb', null]) await refused(files.rename({ path: 'ops.json', name }), `Name ${JSON.stringify(name)}`);
  assert.ok(!(await files.open({ path: '' })).entries.some(({ name }) => name === 'raus'));
  assert.deepEqual(readdirSync(root).sort(), ['data', 'draussen.txt']);
  assert.equal(readFileSync(join(root, 'draussen.txt'), 'utf8'), 'draussen');
});

test('Dateien: Passwörter bleiben verdeckt und beim Speichern erhalten', async () => {
  const { at, files, save, time } = setup();
  const open = await files.open({ path: 'server.properties' });
  assert.equal(open.text, `#Minecraft\nmotd=Hallo\nmanagement-server-secret=${MASK}\nrcon.password=${MASK}\n`);
  assert.equal(open.editable, true);
  for (const path of ['.rcon-cli.yaml', 'rest.log']) {
    const { text, editable } = await files.open({ path });
    assert.ok(!text.includes('geheim') && !editable, path);
    await refused(save(path, 'neu', await time(path)));
  }
  const now = () => readFileSync(at('server.properties'), 'utf8');
  await save('server.properties', open.text.replace('Hallo', 'Neu'), await time('server.properties'));
  assert.equal(now(), PROPS.replace('Hallo', 'Neu'));
  assert.equal(readFileSync(at('server.properties.vorher'), 'utf8'), PROPS);
  assert.ok(!(await files.open({ path: 'server.properties.vorher' })).text.includes('geheim'));
  // Auch wer die Zeile ändert oder löscht, bekommt das alte Passwort zurück.
  await save('server.properties', 'motd=x\r\nrcon.password=anders\r\n', await time('server.properties'));
  assert.equal(now(), 'motd=x\nrcon.password=sehr-geheim\nmanagement-server-secret=abc\\=def\n');
  // Als Binärdatei oder in Übergröße käme sonst beim Laden das Passwort mit.
  for (const text of [`motd=${MASK}`, 'motd=\0', 'x'.repeat(MAX_TEXT - 5), 'x'.repeat(MAX_TEXT + 1)]) await refused(save('server.properties', text, await time('server.properties')));
  assert.ok(now().startsWith('motd=x\n'));
});

test('Dateien: Welt, Programme und Sicherungen des Panels sind geschützt', async () => {
  const { at, files, save, time } = setup({ level: async () => 'zweite' });
  mkdirSync(at('zweite'));
  for (const path of ['world', 'world/level.dat', 'WORLD', 'zweite', 'vorher-end-20261212-120000.tmp', 'server.jar', '']) {
    await refused(files.remove({ path }), path);
    await refused(files.rename({ path, name: 'weg' }), path);
  }
  for (const path of ['world/neu.txt', 'logs/session.lock', 'logs/Mod.JAR', '.paused', 'zweite/x', 'panel-neu.tmp']) await refused(save(path, 'x'), path);
  await refused(save('world/level.dat', 'x', await time('world/level.dat')));
  await refused(files.folder({ path: 'world/neu' }));
  await refused(files.rename({ path: 'ops.json', name: 'ops.jar' }));
  assert.equal((await files.open({ path: 'world/level.dat' })).editable, false);
  assert.ok((await files.open({ path: 'world' })).locked);
  assert.equal(readFileSync(at('world', 'level.dat'), 'utf8'), 'welt');
});

test('Dateien: Bei gestopptem Server lässt sich in der Welt löschen und hochladen, die ganze Welt nur per Reset', async () => {
  const { at, files, save } = setup({ stopped: async () => true });
  mkdirSync(at('world', 'region'));
  await save('world/region/r.0.0.mca', 'x');
  assert.equal((await files.open({ path: 'world' })).locked, null);
  await files.remove({ path: 'world/region' });
  await files.remove({ path: 'world/level.dat' });
  assert.deepEqual(readdirSync(at('world')), []);
  await refused(files.remove({ path: 'world' }));
  await refused(files.remove({ path: 'server.jar' }));
  const unknown = setup({ stopped: async () => { throw new Error('Docker weg'); } });
  await refused(unknown.files.remove({ path: 'world/level.dat' }), 'im Zweifel geschützt');
});

test('Dateien: speichern, anlegen, umbenennen, löschen', async () => {
  const { at, files, save, time } = setup();
  await save('neu.txt', 'Grüße');
  await refused(save('neu.txt', 'nochmal'));
  const before = await time('neu.txt');
  await save('neu.txt', 'zwei', before);
  await refused(save('neu.txt', 'drei', before), 'inzwischen geändert');
  await refused(save('logs', 'x'));
  await refused(save('fehlt.txt', 'x', '123'));
  assert.equal(readFileSync(at('neu.txt'), 'utf8'), 'zwei');
  assert.equal(readFileSync(at('neu.txt.vorher'), 'utf8'), 'Grüße');
  await save('voll', '');
  await files.folder({ path: 'ordner' });
  await refused(files.folder({ path: 'ordner' }));
  await refused(files.rename({ path: 'neu.txt', name: 'ops.json' }));
  await files.rename({ path: 'neu.txt', name: 'alt.txt' });
  await save('ordner/x', 'x');
  await save('ordner/Mod.txt', 'x');
  writeFileSync(at('ordner', 'mod.jar'), 'x');
  await refused(files.remove({ path: 'ordner' }), 'geschützte Datei im Ordner');
  assert.ok(existsSync(at('ordner', 'x')));
  rmSync(at('ordner', 'mod.jar'));
  await files.remove({ path: 'ordner' });
  await files.remove({ path: 'alt.txt' });
  assert.ok(!existsSync(at('ordner')) && !existsSync(at('alt.txt')));
  assert.ok(!readdirSync(at()).some((name) => /^[0-9a-f-]{36}\.tmp$/.test(name)));
});

test('Dateien: Grenzen, voller Speicher, Umbau mitten im Hochladen', async () => {
  const { at, files } = setup({ free: async () => 2 ** 29 });
  const body = () => Readable.from(['x']);
  for (const size of [MAX_UPLOAD + 1, NaN]) await assert.rejects(files.save({ path: 'x', time: null }, body(), size), { status: 413 });
  await assert.rejects(files.save({ path: 'x', time: null }, body(), MAX_TEXT + 1), { status: 409 });
  writeFileSync(at('gross.txt'), 'x'.repeat(MAX_TEXT + 1));
  assert.deepEqual([(await files.open({ path: 'gross.txt' })).text, (await files.open({ path: 'server.jar' })).text], [null, null]);
  let calls = 0;
  const other = setup({ idle() { if (calls++) throw Object.assign(new Error('Umbau'), { status: 409 }); } });
  await assert.rejects(other.save('x.txt', 'x'), { message: 'Umbau' });
  assert.ok(!readdirSync(other.dataDir).some((name) => name === 'x.txt' || name.length === 40));
});

test('Dateien über HTTP: nur angemeldet, nur mit dem richtigen Typ, Passwort auch beim Laden verdeckt', async () => {
  const { dataDir, files } = setup(), stateDir = mkdtempSync(join(tmpdir(), 'panel-test-'));
  const { server, auth } = createPanel({ dataDir: stateDir, modules: { m: { 'UPLOAD file': async (req) => files.save({ path: 'neu.txt', time: null }, req, Number(req.headers['content-length'])), 'STREAM file': (req, res) => files.download(new URL(req.url, 'http://x').searchParams.get('path'), res) } } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/`;
  const send = (cookie, type) => fetch(`${url}m/file`, { method: 'POST', headers: { cookie, 'Content-Type': type }, body: 'Hallo' });
  assert.equal((await send('', 'application/octet-stream')).status, 401);
  assert.equal((await fetch(`${url}m/file?path=ops.json`)).status, 401);
  const setupRes = await fetch(`${url}setup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: auth.setupCode, password: 'ein-langes-testpasswort' }) });
  const cookie = setupRes.headers.get('set-cookie').split(';')[0];
  assert.equal((await send(cookie, 'text/plain')).status, 415);
  assert.equal((await send(cookie, 'application/octet-stream')).status, 200);
  assert.equal(readFileSync(join(dataDir, 'neu.txt'), 'utf8'), 'Hallo');
  const load = async (path) => (await fetch(`${url}m/file?path=${path}`, { headers: { cookie } })).text();
  assert.ok((await load('server.properties')).includes(`rcon.password=${MASK}`));
  assert.ok(!(await load('.rcon-cli.yaml')).includes('geheim'));
  assert.equal(await load('neu.txt'), 'Hallo');
  server.close();
});
