import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, mock, test } from 'node:test';
import { chatEvent } from '../public/chat.js';
import { createMinecraft, parsePlayers } from '../src/modules/minecraft.js';
import { nextRun } from '../src/restart.js';
import { createPanel } from '../src/server.js';
import { startFakes } from './fakes.js';

const password = 'ein-langes-testpasswort';
let fakes, panel, base, dataDir, cookie;

async function startPanel(dir, rconPassword = 'geheim') {
  const p = createPanel({ dataDir: dir, modules: { minecraft: createMinecraft({ ...fakes.config, rconPassword, stateDir: dir }) } });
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
  assert.equal(await run('/me hi'), 'OK: me hi');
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

test('Welt: Stand lesen, ändern, nur feste Werte', async () => {
  let w = await (await get('minecraft/world')).json();
  assert.equal(w.difficulty, 'easy');
  assert.deepEqual([w.rules.keep_inventory, w.rules.mob_griefing, w.rules.players_sleeping_percentage], [true, false, false]);
  const day = Math.floor(w.time / 24_000);
  const set = async (body) => (await post('minecraft/world', body)).json();
  w = await set({ set: 'rule', value: 'mob_griefing', on: true });
  assert.equal(w.rules.mob_griefing, true);
  assert.equal(fakes.world.rules.mob_griefing, 'false');
  assert.equal((await set({ set: 'difficulty', value: 'hard' })).difficulty, 'hard');
  w = await set({ set: 'time', value: 'night' });
  assert.equal(w.time, day * 24_000 + 13_000);
  w = await set({ set: 'time', value: 'noon' });
  assert.equal(w.time, (day + 1) * 24_000 + 6000, 'spult vor, statt die Tage zurückzusetzen');
  await set({ set: 'weather', value: 'thunder' });
  assert.ok(fakes.world.commands.includes('weather thunder'));
  const before = fakes.world.commands.length;
  for (const body of [{ set: 'time', value: '0\nop x' }, { set: 'weather', value: 'clear 5' }, { set: 'difficulty', value: 'toString' }, { set: 'rule', value: 'constructor', on: true },
    { set: 'rule', value: 'pvp', on: 'false' }, { set: 'rule', value: ['pvp'], on: true }, { set: 'constructor' }, {}]) {
    assert.equal((await post('minecraft/world', body)).status, 400, JSON.stringify(body));
  }
  assert.equal(fakes.world.commands.length, before);
});

test('Spieler steuern: richtige Befehle, nur feste Listen', async () => {
  const control = async (body) => (await post('minecraft/control', { name: 'Steve', ...body })).status;
  const sent = async (body) => {
    const before = fakes.world.commands.length;
    assert.equal(await control(body), 200, JSON.stringify(body));
    return fakes.world.commands.slice(before);
  };
  assert.deepEqual(await sent({ action: 'gamemode', value: 'creative' }), ['gamemode creative Steve']);
  assert.deepEqual(await sent({ action: 'teleport', value: 'Alex_01' }), ['tp Steve Alex_01']);
  assert.deepEqual(await sent({ action: 'give', value: 'diamond', count: 3 }), ['give Steve minecraft:diamond 3']);
  assert.deepEqual(await sent({ action: 'effect', value: 'speed', duration: '600' }), ['effect give Steve minecraft:speed 600 1 true']);
  assert.equal((await sent({ action: 'heal' })).length, 2);
  assert.deepEqual(await sent({ action: 'clear-effects' }), ['effect clear Steve']);
  assert.equal((await sent({ action: 'death-spot' }))[1], 'execute in minecraft:the_nether run tp Steve 12.5 64 -29.5');
  assert.equal(await control({ name: 'Alex_01', action: 'death-spot' }), 409);
  assert.equal(await control({ name: 'Weg', action: 'heal' }), 409);

  const before = fakes.world.commands.length;
  for (const body of [{ action: 'gamemode', value: 'creative @a' }, { action: 'teleport', value: '@e' }, { action: 'teleport', value: '0 0 0' }, { action: 'give', value: 'nix', count: 1 },
    { action: 'give', value: 'toString', count: 1 }, { action: 'give', value: 'diamond', count: 65 }, { action: 'give', value: 'diamond', count: 1.5 }, { action: 'give', value: 'diamond', count: '1' },
    { action: 'effect', value: 'speed', duration: '5' }, { action: 'effect', value: 'wither', duration: '60' }, { name: '@a', action: 'heal' }, { name: 'a b', action: 'heal' }, { action: 'constructor' }]) {
    assert.equal(await control(body), 400, JSON.stringify(body));
  }
  assert.equal(fakes.world.commands.length, before);
});

test('Nachrichten: kein anderer Befehl, keine Platzhalter', async () => {
  const before = fakes.world.commands.length;
  assert.equal((await post('minecraft/message', { text: ' Grüße @a "} /op x ', big: true })).status, 200);
  assert.deepEqual(fakes.world.commands.slice(before), ['say Grüße @\u200ca "} /op x', 'title @a times 10 70 20', 'title @a subtitle {"text":""}', 'title @a title {"text":"Grüße @a \\"} /op x"}']);
  for (const body of [{ text: '' }, { text: 'a\nop x' }, { text: 'x'.repeat(201) }, { text: 'x'.repeat(81), big: true }, { text: '§cRot' }, { text: ['x'] }, {}]) {
    assert.equal((await post('minecraft/message', body)).status, 400, JSON.stringify(body));
  }
});

test('Backup herunterladen: nur aus der Liste, nur angemeldet, vollständig', async () => {
  const load = (file, headers = { cookie }) => fetch(`${base}/api/minecraft/download?file=${encodeURIComponent(file)}`, { headers });
  const res = await load('world-alt.tar.gz');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''world-alt\.tar\.gz$/);
  assert.equal((await res.arrayBuffer()).byteLength, 3e6);
  assert.equal((await load('world-alt.tar.gz', {})).status, 401);
  for (const file of ['../data/ops.json', '..\\data\\ops.json', '.mc-backup-lock', '/etc/passwd', '']) assert.equal((await load(file)).status, 404, file);
  assert.equal((await load('world-jetzt.tar.gz')).status, 409, 'noch nicht fertig geschrieben');
});

test('Uhrzeit des täglichen Neustarts bei Sommer- und Winterzeit', () => {
  const zone = process.env.TZ;
  process.env.TZ = 'Europe/Berlin';
  try {
    const next = (time, after) => new Date(nextRun(time, Date.parse(after))).toISOString();
    assert.equal(next('04:00', '2026-12-12T02:59:00Z'), '2026-12-12T03:00:00.000Z');
    assert.equal(next('04:00', '2026-12-12T03:00:00Z'), '2026-12-13T03:00:00.000Z');
    assert.equal(next('04:00', '2027-03-27T03:00:00Z'), '2027-03-28T02:00:00.000Z', 'Sommerzeit beginnt');
    assert.equal(next('04:00', '2027-10-30T02:00:00Z'), '2027-10-31T03:00:00.000Z', 'Winterzeit beginnt');
    assert.equal(next('02:30', '2027-03-27T01:30:00Z'), '2027-03-28T01:30:00.000Z', 'die Stunde gibt es nicht, also 03:30');
  } finally {
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  }
});

// Eigenes Panel mit angehaltener Uhr, nur setInterval und Date sind nachgebaut.
async function withClock(start, work) {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: start });
  try {
    const dir = tmp();
    const open = async () => {
      const p = createMinecraft({ ...fakes.config, rconPassword: 'geheim', stateDir: dir });
      return { ...p, state: async () => p['GET status']() };
    };
    const settle = () => new Promise((r) => setTimeout(r, 150));
    const run = async (seconds) => { for (let i = 0; i < seconds; i++) mock.timers.tick(1000); await settle(); };
    const restarts = () => fakes.world.requests.filter((r) => r === 'POST /containers/minecraft/restart').length;
    await work({ open, run, restarts, says: (from) => fakes.world.commands.slice(from).filter((c) => c.startsWith('say')) });
  } finally {
    mock.timers.reset();
  }
}

test('Countdown: warnt, lässt sich abbrechen, führt sonst aus', () => withClock(Date.now() + 864e5, async ({ open, run, restarts, says }) => {
  const panel = await open();
  const from = fakes.world.commands.length, before = restarts();
  await assert.rejects(panel['POST action']({ name: 'restart', delay: 7 }), { status: 400 });
  await panel['POST action']({ name: 'restart', delay: 60 });
  await assert.rejects(panel['POST action']({ name: 'stop', delay: 60 }), { status: 409 });
  await assert.rejects(panel['POST backup'](), { status: 409 });
  await run(32);
  assert.equal((await panel.state()).countdown.name, 'restart');
  await panel['POST cancel']();
  await assert.rejects(panel['POST cancel'](), { status: 409 });
  await run(60);
  assert.equal(restarts(), before);
  assert.deepEqual(says(from), ['say Neustart in 1 Minute', 'say Neustart in 30 Sekunden', 'say Abgebrochen, es geht weiter!']);

  await panel['POST action']({ name: 'restart', delay: 60 });
  await run(61);
  assert.equal(restarts(), before + 1);
  assert.equal(says(from).at(-1), 'say Neustart in 1 Sekunde');
  assert.equal((await panel.state()).countdown, null);
}));

test('Täglicher Neustart: übersteht Panel-Neustart, wartet auf Backup, lässt gestoppten Server in Ruhe', () => withClock(new Date(2027, 0, 10, 3, 0).getTime(), async ({ open, run, restarts, says }) => {
  const first = await open();
  for (const body of [{ enabled: true, time: '24:00' }, { enabled: true, time: '4:00' }, { enabled: 1, time: '04:00' }, {}]) {
    assert.throws(() => first['POST schedule'](body), { status: 400 });
  }
  await first['POST schedule']({ enabled: true, time: '04:00' });
  const second = await open();
  const { enabled, time, next } = (await second.state()).schedule;
  assert.deepEqual([enabled, time, next], [true, '04:00', new Date(2027, 0, 10, 4, 0).getTime()]);
  // Das alte Panel abschalten, nur das neue darf neu starten.
  first['POST schedule']({ enabled: false, time: '04:00' });

  const from = fakes.world.commands.length, before = restarts();
  await run(55 * 60 + 1);
  assert.equal((await second.state()).countdown.name, 'restart');
  await run(1);
  assert.deepEqual(says(from), ['say Neustart in 5 Minuten']);

  fakes.addBackup('world-lang.tar.gz', new Date(2027, 0, 10, 4, 0));
  await run(5 * 60 - 1);
  assert.equal(restarts(), before, 'Backup läuft noch');
  await run(61);
  assert.equal(restarts(), before + 1);

  fakes.world.running = false;
  await run(24 * 3600);
  assert.equal(restarts(), before + 1, 'gestoppter Server bleibt gestoppt');
  fakes.world.running = true;
  fakes.removeBackup('world-lang.tar.gz');
}));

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

test('Chat aus dem Log: nur Nachrichten, Beitritte, Erfolge und Tode', () => {
  const read = (text, thread = 'Server thread') => {
    const event = chatEvent(`[12:00:00] [${thread}/INFO]: ${text}`);
    return event && `${event.kind}|${event.name}|${event.text}`;
  };
  assert.equal(read('<Steve> hi <b>'), 'say|Steve|hi <b>');
  assert.equal(read('[Not Secure] <Steve> Alex left the game'), 'say|Steve|Alex left the game');
  assert.equal(read('[Not Secure] [Rcon] Hallo'), 'server|Server|Hallo');
  assert.equal(read('Steve joined the game'), 'joined|Steve|ist da');
  assert.equal(read('System chat: Steve left the game'), 'left|Steve|ist gegangen');
  assert.equal(read('System chat: Steve has made the advancement [Stone Age]'), 'advancement|Steve|hat einen Erfolg: Stone Age');
  assert.equal(read('System chat: Steve fell from a high place'), 'death|Steve|fell from a high place');
  assert.equal(read('Steve drowned'), 'death|Steve|drowned');
  for (const line of ['Steve[/1.2.3.4:5] logged in with entity id 1 at (0, 0, 0)', 'Steve lost connection: Disconnected', 'Steve moved too quickly! 1,2,3', 'System chat: [Rcon: Set the weather to clear]',
    "Villager Villager['Villager'/12, l='world'] died, message: 'Villager was slain by Zombie'", 'Saving the game', 'UUID of player Steve is x']) assert.equal(read(line), null, line);
});
