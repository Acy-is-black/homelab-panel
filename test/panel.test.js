import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, mock, test } from 'node:test';
import { chatEvent } from '../public/chat.js';
import { blockColor } from '../public/blocks.js';
import { ITEM_IDS, ITEM_LABELS, itemLabel } from '../public/items.js';
import { createAuth } from '../src/auth.js';
import { createEvents, direction, heat } from '../src/events.js';
import { createMap } from '../src/map.js';
import { parseNbt, parseSnbt } from '../src/nbt.js';
import { RULES } from '../src/modules/catalog.js';
import { createMinecraft, parsePlayers } from '../src/modules/minecraft.js';
import { nextRun } from '../src/restart.js';
import { RIGHTS, upgrade } from '../src/rights.js';
import { createPanel } from '../src/server.js';
import { startFakes } from './fakes.js';
import { chunk, nbt, region } from './world.js';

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
  assert.equal((await set({ set: 'weather', value: 'thunder' })).weather, 'thunder', 'gilt sofort, auch wenn es erst aufzieht');
  while (fakes.world.weather !== 'thunder') await new Promise((r) => setTimeout(r, 20));
  fakes.world.weather = 'rain';
  assert.equal((await (await get('minecraft/world')).json()).weather, 'rain', 'danach zählt wieder das Spiel');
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

test('Spielregeln: Zahlen nur in Grenzen, alle auf Standard', async () => {
  const set = async (body) => (await post('minecraft/world', body)).json();
  assert.equal((await set({ set: 'rule', value: 'random_tick_speed', number: 10 })).rules.random_tick_speed, 10);
  for (const number of [-1, 101, 1.5, '3', undefined]) assert.equal((await post('minecraft/world', { set: 'rule', value: 'random_tick_speed', number })).status, 400, String(number));
  fakes.world.rules.pvp = 'false';
  const { rules } = await set({ set: 'reset-rules' });
  assert.equal(rules.random_tick_speed, 3);
  for (const [id, { standard }] of Object.entries(RULES)) assert.equal(fakes.world.rules[id], standard, id);
});

test('Items: jede Auswahl gibt es, Namen sind eindeutig', () => {
  for (const id of Object.keys(ITEM_LABELS)) assert.ok(ITEM_IDS.includes(id), id);
  assert.equal(new Set(ITEM_IDS.map(itemLabel)).size, ITEM_IDS.length);
  assert.equal(itemLabel('oak_stairs'), 'Eichentreppe');
  assert.equal(itemLabel('white_wool'), 'Wolle (weiß)');
});

test('NBT und SNBT: Werte, Listen, Zeichen, kaputte Daten', () => {
  const data = { name: 'Grüße "x"', count: 3, pos: [1.5, -2.25], list: [{ id: 'a' }], empty: [] };
  assert.deepEqual(parseNbt(nbt(data)), data);
  assert.throws(() => parseNbt(nbt(data).subarray(0, 20)));
  assert.deepEqual(parseSnbt('{a: 1b, "minecraft:x": [I; 1, -2], s: "q\\"x", t: \'{"z"}\', d: -1.5E-4d, e: [], f: {}, b: true}'), { a: 1, 'minecraft:x': [1, -2], s: 'q"x', t: '{"z"}', d: -1.5e-4, e: [], f: {}, b: 1 }) ;
  for (const broken of ['{a: ', '{a 1}', '[1, 2', '']) assert.throws(() => parseSnbt(broken), undefined, broken);
});

const pixel = (tile, x, z) => [...tile.rgb.subarray((z * 512 + x) * 3, (z * 512 + x) * 3 + 3)];
test('Karte: Höhe, Wasser, Lava, nur geänderte Chunks, kaputte Chunks stören nicht', async () => {
  const { drawRegion, emptyTile } = await import('../src/map.js');
  const hex = (id) => [1, 3, 5].map((i) => parseInt(blockColor(id).slice(i, i + 2), 16));
  const tile = emptyTile();
  const data = region([[1, 1, chunk(1, 1)], [2, 2, chunk(2, 2)]]);
  assert.equal(await drawRegion(data, tile, false), 2);
  assert.equal(tile.heights[20 * 512 + 20], 70);
  assert.deepEqual(pixel(tile, 20, 20), hex('oak_planks'));
  assert.deepEqual(pixel(tile, 42, 42), hex('lava'));
  assert.equal(tile.heights[0], -32768, 'nie besucht');
  assert.equal(await drawRegion(data, tile, false), 0, 'nichts geändert');

  const broken = region([[1, 1, chunk(1, 1)], [2, 2, chunk(2, 2)]], 2);
  broken.fill(0xff, 2 * 4096 + 5, 2 * 4096 + 60);
  assert.equal(await drawRegion(broken, tile, false), 1);
  assert.equal(tile.heights[20 * 512 + 20], 70, 'altes Bild bleibt');
  assert.equal(await drawRegion(Buffer.alloc(0), tile, false), 0);
});

test('Karte: Kachel kommt als Bild, wird gespeichert und bei Änderung neu gezeichnet', async () => {
  const worldDir = tmp(), cacheDir = join(tmp(), 'map'), dir = join(worldDir, 'dimensions', 'minecraft', 'overworld', 'region');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'r.0.0.mca');
  writeFileSync(file, region([[1, 1, chunk(1, 1)]]));
  const map = createMap({ worldDir, cacheDir });
  const first = await map.tile('overworld', 0, 0);
  assert.equal(first.subarray(1, 4).toString(), 'PNG');
  assert.equal(first.readUInt32BE(16), 512);
  assert.deepEqual(await map.tile('overworld', 0, 0), first);
  assert.equal(await map.surface('overworld', 40, 40), null);
  writeFileSync(file, region([[1, 1, chunk(1, 1)], [2, 2, chunk(2, 2)]]));
  utimesSync(file, new Date(), new Date(Date.now() + 60_000));
  assert.notDeepEqual(await map.tile('overworld', 0, 0), first);
  assert.deepEqual(await map.surface('overworld', 20, 20), { y: 70, lava: false });
  assert.equal((await map.surface('overworld', 42, 42)).lava, true);
  assert.equal(await map.surface('overworld', -5000, 0), null);
  await assert.rejects(map.tile('overworld', 9, 9), { status: 404 });
});

test('Karte und Orte: nur gültige Eingaben, Orte bleiben gespeichert', async () => {
  const data = await (await get('minecraft/map')).json();
  assert.equal(data.regions.overworld.length, 4);
  assert.deepEqual(data.players.find(({ name }) => name === 'Steve'), { name: 'Steve', dimension: 'overworld', x: -13, y: 72, z: 18 });
  assert.equal((await get('minecraft/tile?dimension=overworld&x=0&z=0')).headers.get('content-type'), 'image/png');
  for (const query of ['dimension=../..&x=0&z=0', 'dimension=overworld&x=../0&z=0', 'dimension=overworld&x=0', 'dimension=constructor&x=0&z=0', '']) assert.equal((await get(`minecraft/tile?${query}`)).status, 400, query);

  const add = (place) => post('minecraft/places', { add: { name: 'Haus', color: 1, dimension: 'overworld', x: 20, z: 20, ...place } });
  let places = await (await add({})).json();
  assert.equal(places[0].y, 71);
  places = await (await add({ name: 'Bei Steve', player: 'Steve' })).json();
  assert.deepEqual([places[1].x, places[1].y, places[1].z], [-13, 72, 18]);
  assert.equal((await add({ x: 42, z: 42 })).status, 409, 'Lava');
  assert.equal((await add({ x: 4000 })).status, 409, 'unbekannt');
  assert.equal((await add({ player: 'Weg' })).status, 409);
  for (const bad of [{ name: '' }, { name: 'x'.repeat(31) }, { name: 'a\nb' }, { color: 6 }, { color: '1' }, { x: 1.5 }, { x: 1e9 }, { x: '1' }, { dimension: 'x' }, { player: '@a' }]) assert.equal((await add(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await post('minecraft/places', {})).status, 400);

  const from = fakes.world.commands.length;
  assert.equal((await post('minecraft/control', { name: 'Steve', action: 'place', value: places[0].id })).status, 200);
  assert.equal((await post('minecraft/control', { name: 'Steve', action: 'spot', dimension: 'overworld', x: 20, z: 21 })).status, 200);
  assert.deepEqual(fakes.world.commands.slice(from).filter((c) => c.startsWith('execute in')), ['execute in minecraft:overworld run tp Steve 20.5 71 20.5', 'execute in minecraft:overworld run tp Steve 20.5 71 21.5']);
  assert.equal((await post('minecraft/control', { name: 'Steve', action: 'place', value: 'x' })).status, 404);

  assert.equal(JSON.parse(readFileSync(join(dataDir, 'places.json'), 'utf8')).length, 2);
  places = await (await post('minecraft/places', { remove: places[0].id })).json();
  assert.deepEqual(places.map(({ name }) => name), ['Bei Steve']);
});

test('Inventar: online über den Server, offline aus der Datei', async () => {
  const inspect = (name) => post('minecraft/inspect', { name });
  const steve = await (await inspect('Steve')).json();
  assert.deepEqual([steve.online, steve.health, steve.food, steve.level, steve.position], [true, 17, 18, 23, [-13, 72, 18]]);
  assert.deepEqual(steve.inventory[0], { id: 'diamond_sword', count: 1, name: 'Drachen"töter', enchantments: [['sharpness', 5], ['unbreaking', 3]] });
  assert.equal(steve.equipment.head.id, 'diamond_helmet');
  assert.equal(steve.ender[4].count, 9);
  const mia = await (await inspect('Mia')).json();
  assert.deepEqual([mia.online, mia.health, mia.position, mia.inventory[0]], [false, 13.5, [-41, 70, 33], { id: 'iron_pickaxe', count: 1, damage: 50 }]);
  assert.equal((await inspect('Niemand')).status, 404);
  for (const name of ['../ops', '@a', '', null]) assert.equal((await inspect(name)).status, 400);
});

test('Bestenliste und ältere Logs', async () => {
  const stats = await (await get('minecraft/stats')).json();
  assert.deepEqual(stats.find(({ name }) => name === 'Steve'), { name: 'Steve', time: 410_000, deaths: 37, kills: 875, diamonds: 12, distance: 198_600, blocks: 48_512 });
  const logs = await (await get('minecraft/logfiles')).json();
  assert.deepEqual(logs.map(({ name }) => name).sort(), ['2026-12-11-1.log.gz', 'latest.log']);
  const old = await get('minecraft/logfile?file=2026-12-11-1.log.gz');
  assert.match(old.headers.get('content-type'), /^text\/plain/);
  assert.match(await old.text(), /Guten Morgen/);
  for (const file of ['../ops.json', '..%2Fserver.properties', '']) assert.equal((await get(`minecraft/logfile?file=${file}`)).status, 404, file);
});

test('Events: nur mit Spielern, Sieger steht fest, übrige Truhe verschwindet', async () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() });
  try {
    const sent = [], said = [];
    let players = [], chest = true;
    const events = createEvents({
      run: async (command) => {
        sent.push(command);
        if (command.includes('minecraft:chest{')) return `Changed the block at ${command.match(/positioned (-?\d+) 0/)[1]}, 64, ${command.match(/ 0 (-?\d+)/)[1]}`;
        return command.endsWith('LootTable') ? chest ? 'has the following block data: "x"' : 'Found no elements matching LootTable' : '';
      },
      positions: async () => players,
      announce: async (text) => { said.push(text); },
      onError: assert.fail,
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
    const tick = async () => { mock.timers.tick(3000); await settle(); };
    await assert.rejects(events.start('treasure'), { status: 409 });
    players = [{ name: 'Steve', dimension: 'the_nether', x: 0, y: 64, z: 0 }];
    await assert.rejects(events.start('treasure'), { status: 409 });

    players = [{ name: 'Steve', dimension: 'overworld', x: 0, y: 64, z: 0 }, { name: 'Mia', dimension: 'overworld', x: 500, y: 64, z: 0 }];
    await events.start('treasure');
    await assert.rejects(events.start('race', { name: 'Ziel', dimension: 'overworld', x: 0, y: 64, z: 0 }), { status: 409 });
    const { goal } = events.state();
    await tick();
    assert.ok(sent.some((command) => command.startsWith('title Steve actionbar')));
    Object.assign(players[0], { x: goal.x + 2, z: goal.z });
    chest = false;
    await tick();
    assert.equal(events.state(), null);
    assert.equal(said.at(-1), 'Steve hat den Schatz gefunden!');

    chest = true;
    await events.start('treasure');
    await events.cancel();
    assert.match(sent.at(-1), /if data block ~ ~ ~ LootTable run setblock ~ ~ ~ minecraft:air$/);
    await assert.rejects(events.cancel(), { status: 409 });

    await events.start('race', { name: 'Turm', dimension: 'overworld', x: 500, y: 64, z: 3 });
    await tick();
    assert.equal(said.at(-1), 'Mia gewinnt das Wettrennen!');
    await events.start('race', { name: 'Turm', dimension: 'overworld', x: 9000, y: 64, z: 0 });
    mock.timers.tick(21 * 60_000);
    await settle();
    assert.equal(events.state(), null, 'nach 20 Minuten ist Schluss');
  } finally {
    mock.timers.reset();
  }
  assert.equal(direction({ x: 0, z: 0 }, { x: 0, z: -10 }), 'Norden');
  assert.equal(direction({ x: 0, z: 0 }, { x: 10, z: 10 }), 'Südosten');
  assert.equal(heat(5)[1], 'Kochend heiß!');
  for (const body of [{ name: 'tnt' }, { name: 'race', place: 'x' }, {}]) assert.ok([400, 404].includes((await post('minecraft/event', body)).status));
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
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), readFileSync(join(fakes.config.backupDir, 'world-alt.tar.gz')));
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

test('Konten: jedes darf nur, was eingeschaltet ist', async () => {
  const save = (body) => post('accounts', body);
  const lena = 'ein-passwort-fuer-lena';
  assert.deepEqual((await (await get('accounts')).json()).accounts, []);
  assert.equal((await save({ create: true, name: 'Lena', password: 'kurz' })).status, 400);
  assert.equal((await save({ create: true, name: 'Lena' })).status, 400);
  assert.equal((await save({ create: true, name: 'Lena', password })).status, 400);
  assert.equal((await save({ create: true, name: '__proto__', password: lena })).status, 400);
  assert.equal((await save({ create: true, name: 'Lena', password: lena, rights: ['alles'] })).status, 400);
  assert.equal((await save({ name: 'Lena', rights: [] })).status, 404);
  assert.equal((await save({ create: true, name: 'Lena', password: lena, rights: [] })).status, 200);
  assert.equal((await save({ create: true, name: 'lena', password: lena })).status, 409);
  assert.equal((await save({ create: true, name: 'Tom', password: 'ein-passwort-fuer-tom', rights: ['chat-read'] })).status, 200);
  assert.ok(!readFileSync(join(dataDir, 'users.json'), 'utf8').includes(lena));

  assert.equal((await post('login', { name: 'Tom', password: lena })).status, 401);
  assert.equal((await post('login', { name: 'Niemand', password })).status, 401);
  assert.equal((await post('login', { password: lena })).status, 401);
  assert.equal((await post('login', { password })).status, 200);
  const enter = async (name, password) => ({ cookie: (await post('login', { name, password })).headers.get('set-cookie').split(';')[0] });
  let own = await enter('lena ', lena);
  const ask = async (route, body = {}) => {
    const [kind, name] = route.split(' '), sending = kind === 'POST' || kind === 'UPLOAD';
    const res = await fetch(`${base}/api/minecraft/${name}`, { headers: { ...own, ...(sending && { 'Content-Type': kind === 'POST' ? 'application/json' : 'application/octet-stream' }) }, ...(sending && { method: 'POST', body: JSON.stringify(body) }) });
    await res.body?.cancel();
    return res.status;
  };
  assert.deepEqual(await (await fetch(`${base}/api/session`, { headers: own })).json(), { needsSetup: false, loggedIn: true, name: 'Lena', rights: [] });

  // Ohne Rechte ist jede Route zu, außer Status und Bestenliste.
  const routes = Object.keys(createMinecraft({ ...fakes.config, rconPassword: 'geheim', stateDir: tmp() }));
  assert.ok(routes.length > 25);
  for (const route of routes) assert.equal(await ask(route), ['GET status', 'GET stats'].includes(route) ? 200 : 403, route);
  // Jede Route, die ein Recht nennt, gibt es wirklich, und nur die Adresse und das Herunterladen von Backups gehören zu keinem.
  const named = RIGHTS.flatMap((right) => right.routes.map((route) => route.split(' ').slice(0, 2).join(' ')));
  assert.deepEqual(routes.filter((route) => !named.includes(route)), ['GET status', 'POST address', 'GET stats', 'STREAM download']);
  assert.deepEqual(named.filter((route) => !routes.includes(route)), []);

  // Rechte gelten sofort, ohne neue Anmeldung. Der Wert zählt, nicht nur die Route.
  await save({ name: 'Lena', rights: ['start', 'whitelist-add'] });
  assert.equal(await ask('POST action', { name: 'stop' }), 403);
  assert.equal(await ask('POST action', { name: 'stop', action: 'start' }), 403);
  assert.equal(await ask('POST action', { name: ['start'] }), 403);
  assert.equal(await ask('POST player', { name: 'Alex_01', action: 'whitelist-add' }), 200);
  assert.equal(await ask('POST player', { name: 'Alex_01', action: 'op' }), 403);
  for (const path of ['accounts', 'home/status']) assert.notEqual((await fetch(`${base}/api/${path}`, { headers: own })).status, 200);
  assert.equal((await post('accounts', { name: 'Lena', rights: ['files-write'] }, own)).status, 404);

  // Ein neues Passwort meldet ab, die Rechte bleiben.
  await save({ name: 'Lena', password: 'noch-ein-passwort' });
  assert.equal(await ask('GET status'), 401);
  own = await enter('Lena', 'noch-ein-passwort');
  assert.deepEqual((await (await get('accounts')).json()).accounts, [{ name: 'Lena', rights: ['start', 'whitelist-add'] }, { name: 'Tom', rights: ['chat-read'] }]);

  // Der Chat zeigt nicht das ganze Log und endet, sobald das Recht weg ist.
  own = await enter('Tom', 'ein-passwort-fuer-tom');
  assert.equal(await ask('STREAM logs'), 403);
  const chat = await fetch(`${base}/api/minecraft/chat`, { headers: own });
  assert.equal(chat.status, 200);
  const all = (async () => { let text = ''; try { for await (const part of chat.body) text += Buffer.from(part); } catch { /* abgebrochen */ } return text; })();
  await new Promise((r) => setTimeout(r, 200));
  await save({ name: 'Tom', rights: [] });
  for (const line of (await all).split('\n').filter((line) => line.startsWith('data: '))) assert.ok(chatEvent(line.slice(6)), line);

  // „Nur beim Start“ zeigt nichts, was danach kommt, und fragt Docker nur ab dem letzten Start.
  await save({ name: 'Tom', rights: ['console-start'] });
  assert.equal(await ask('STREAM logs'), 403);
  assert.equal(await ask('STREAM chat'), 403);
  assert.equal(await ask('POST command', { command: 'save-all' }), 403);
  fakes.world.boot = ['Preparing spawn area', 'Disconnecting Steve (/203.0.113.9:51000): Failed to verify username!', 'Disconnecting Steve (/[2001:db8:0:0:0:0:0:1]:51000): x', 'UUID of player Steve is 1', 'Setting rcon.password', 'token geheim'].map((text) => `[11:59:00] [Server thread/INFO]: ${text}\r\n`).join('');
  const start = await fetch(`${base}/api/minecraft/startlog`, { headers: own });
  const seen = (async () => { let text = ''; try { for await (const part of start.body) text += Buffer.from(part); } catch { /* abgebrochen */ } return text; })();
  await new Promise((r) => setTimeout(r, 200));
  const since = `since=${Math.floor(fakes.world.startedAt / 1000)}.${String(fakes.world.startedAt % 1000).padStart(3, '0')}000000`;
  assert.ok(fakes.world.requests.some((r) => r.endsWith(since)), since);
  for (const client of fakes.world.logClients) client.write('[12:20:00] [Server thread/INFO]: Alex_01[/1.2.3.4:5] logged in with entity id 7\r\n');
  await new Promise((r) => setTimeout(r, 100));
  await save({ name: 'Tom', rights: [] });
  assert.deepEqual((await seen).split('\n').filter((line) => line.startsWith('data: ')), ['data: [11:59:00] [Server thread/INFO]: Preparing spawn area', 'data: [12:00:00] [Server thread/INFO]: Done (4.2s)!']);
  fakes.world.boot = '';

  // Einzelne Werte: eine Taste, nur kleine Nachrichten, nur Heilen.
  await save({ name: 'Tom', rights: ['console-save', 'chat-write', 'heal', 'time', 'restart'] });
  assert.equal(await ask('POST command', { command: 'save-all' }), 200);
  for (const command of ['op Tom', 'save-all flush', ' save-all', ['save-all']]) assert.equal(await ask('POST command', { command }), 403);
  assert.equal(await ask('POST message', { text: 'Hallo', big: false }), 200);
  for (const big of [true, 1, 'false', undefined]) assert.equal(await ask('POST message', { text: 'Hallo', big }), 403);
  assert.equal(await ask('POST control', { name: 'Steve', action: 'heal' }), 200);
  assert.equal(await ask('POST control', { name: 'Steve', action: 'give', value: 'diamond', count: 1 }), 403);
  assert.equal(await ask('POST world', { set: 'time', value: 'noon' }), 200);
  assert.equal(await ask('POST world', { set: 'difficulty', value: 'hard' }), 403);
  assert.equal(await ask('POST action', { name: 'stop' }), 403);
  await save({ name: 'Tom', rights: [] });

  // Die Anmeldung mit einem Konto setzt die Sperre nicht zurück.
  await post('login', { password });
  for (let i = 0; i < 3; i++) assert.equal((await post('login', { password: 'x' })).status, 401);
  await enter('Tom', 'ein-passwort-fuer-tom');
  for (let i = 0; i < 2; i++) assert.equal((await post('login', { password: 'x' })).status, 401);
  assert.equal((await post('login', { name: 'Tom', password: 'ein-passwort-fuer-tom' })).status, 429);

  await save({ remove: 'Tom' });
  assert.equal(await ask('GET status'), 401);
  assert.equal((await get('minecraft/status')).status, 200);
});

test('Adresse zum Beitreten: speichern, zeigen, nur Adressen', async () => {
  const now = async () => (await (await get('minecraft/status')).json()).address;
  assert.equal(await now(), '');
  for (const value of ['freunde.duckdns.org', '203.0.113.7:25565']) {
    assert.equal((await post('minecraft/address', { value })).status, 200);
    assert.equal(await now(), value);
  }
  for (const value of ['zwei worte', '<b>x</b>', 'https://x.de', 5, undefined]) assert.equal((await post('minecraft/address', { value })).status, 400);
  assert.equal((await post('minecraft/address', { value: '' })).status, 200);
});

test('Alte, gröbere Rechte werden ohne Verlust und ohne Zugewinn übernommen', () => {
  // Stand der Rechteliste vor dem 25.12.2026
  const player = (...names) => names.map((name) => `POST player action=${name}`);
  const before = {
    start: ['POST action name=start'], stop: ['POST action name=stop', 'POST action name=restart', 'POST cancel'], map: ['GET map', 'STREAM tile'], places: ['GET map', 'STREAM tile', 'POST places'],
    inventory: ['POST inspect'], whitelist: player('whitelist-add', 'whitelist-remove'), kick: player('kick', 'ban', 'pardon'), op: player('op', 'deop'), backup: ['POST backup'],
    settings: ['GET settings', 'POST settings', 'POST schedule'], logs: ['GET logfiles', 'STREAM logfile'], console: ['STREAM logs', 'POST command'], chat: ['STREAM chat', 'POST message'],
    files: ['POST files', 'POST folder', 'POST rename', 'POST remove', 'UPLOAD file', 'STREAM file'],
    control: ['POST inspect', 'GET catalog', ...['gamemode', 'teleport', 'give', 'effect', 'heal', 'clear-effects', 'death-spot', 'place', 'spot'].map((name) => `POST control action=${name}`)],
    world: ['GET world', 'GET catalog', ...['time', 'weather', 'difficulty', 'rule', 'reset-rules'].map((name) => `POST world set=${name}`)],
    events: ['fireworks', 'treasure', 'race', 'cancel'].map((name) => `POST event name=${name}`),
    reset: ['GET old', 'POST old', 'GET saves', ...['nether', 'end', 'world', 'upload', 'player', 'restore'].map((name) => `POST reset kind=${name}`)],
  };
  for (const [id, routes] of Object.entries(before)) {
    const now = upgrade([id]);
    assert.deepEqual([...new Set(RIGHTS.filter((right) => now.includes(right.id)).flatMap((right) => right.routes))].sort(), [...routes].sort(), id);
    assert.deepEqual(upgrade(now), now, id);
  }
});

test('Der Gast von früher bleibt als Konto erhalten', () => {
  const dir = tmp();
  writeFileSync(join(dir, 'users.json'), JSON.stringify({ admin: { salt: '', hash: '' }, guest: { salt: '', hash: '' } }));
  assert.deepEqual(createAuth(dir).accounts(), [{ name: 'Gast', rights: ['start', 'restart', 'shutdown', 'map'] }]);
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
