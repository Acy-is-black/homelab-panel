// Prüft ein laufendes Panel gegen ein echtes Minecraft: node test/live/check.js <Einmal-Code>
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { chatEvent } from '../../public/chat.js';
import { ITEM_IDS } from '../../public/items.js';
import { EFFECTS, EFFECT_DURATIONS, GAMEMODES, RULES, TIMES, WEATHER } from '../../src/modules/catalog.js';
import { join } from './player.js';

const base = 'http://localhost:8090/api/';
let cookie = '';
const post = async (path, body, expected = 200) => {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) });
  const data = await res.json();
  console.log(path, JSON.stringify(body.password ? {} : body), '→', res.status, JSON.stringify(data));
  assert.equal(res.status, expected);
  cookie ||= res.headers.get('set-cookie').split(';')[0];
  return data;
};
const status = async () => (await fetch(`${base}minecraft/status`, { headers: { cookie } })).json();
async function until(what, test) {
  let s;
  for (let i = 0; i < 100; i++) {
    s = await status();
    if (test(s)) return console.log('✔', what) ?? s;
    await new Promise((r) => setTimeout(r, 3000));
  }
  assert.fail(`${what}: ${JSON.stringify(s)}`);
}

await post('setup', { code: process.argv[2], password: 'nur-fuer-diesen-test' });
const first = await until('online, ohne Probleme', (s) => s.state === 'online' && !s.problems.length);
console.log(JSON.stringify(first));
assert.deepEqual([first.whitelist, first.ops, first.banned], [['Notch'], ['Notch'], []]);
assert.ok(first.stats.memory > 0);

const player = (name, action) => post('minecraft/player', { name, action });
await player('jeb_', 'whitelist-add');
await player('jeb_', 'op');
await player('Notch', 'deop');
await player('Dinnerbone', 'ban');
await until('Listen geändert', (s) => s.whitelist.includes('jeb_') && s.ops.join() === 'jeb_' && s.banned.join() === 'Dinnerbone');
await player('Dinnerbone', 'pardon');
await until('entsperrt', (s) => !s.banned.length);
assert.ok((await post('minecraft/command', { command: 'help' })).answer.length > 1000);

// Die Schnellbefehle der Konsole
assert.doesNotMatch((await post('minecraft/command', { command: 'save-all' })).answer, /unknown|incorrect|<--/i);

// Der Mitschnitt vom Start endet mit „Done“, was danach kam, fehlt
const startlog = await fetch(`${base}minecraft/startlog`, { headers: { cookie }, signal: AbortSignal.timeout(5000) });
let boot = '';
try { for await (const part of startlog.body.pipeThrough(new TextDecoderStream())) boot += part; } catch { /* Zeit um */ }
const bootLines = boot.split('\n').filter((line) => line.startsWith('data: '));
assert.match(bootLines.at(-1), /\]: Done \(/);
assert.ok(bootLines.length > 5);
assert.doesNotMatch(boot, /RCON Client|passwor[dt]/i);

// Chat und Tode kommen aus dem Log
const chat = [];
const stream = await fetch(`${base}minecraft/logs`, { headers: { cookie } });
(async () => {
  let rest = '';
  for await (const part of stream.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + part).split('\n');
    rest = lines.pop();
    for (const line of lines) { const event = line.startsWith('data: ') && chatEvent(line.slice(6)); if (event) chat.push(`${event.kind}|${event.name}|${event.text}`); }
  }
})().catch(() => {});
const chatHas = async (entry) => {
  for (let i = 0; i < 50 && !chat.includes(entry); i++) await new Promise((r) => setTimeout(r, 200));
  assert.ok(chat.includes(entry), `${entry} fehlt in ${JSON.stringify(chat)}`);
  console.log('✔ Chat:', entry);
};

const getWorld = async () => (await fetch(`${base}minecraft/world`, { headers: { cookie } })).json();
let w = await getWorld();
console.log('Welt', JSON.stringify(w));
assert.ok(Number.isInteger(w.time) && w.difficulty);
assert.equal(w.weather, 'clear');
for (const [id, { on, min, max }] of Object.entries(RULES)) {
  assert.notEqual(w.rules[id], null, `${id} kennt der Server nicht`);
  for (const value of on ? [true, false] : [max, min]) assert.equal((await post('minecraft/world', { set: 'rule', value: id, ...(on ? { on: value } : { number: value }) })).rules[id], value, id);
}
const started = Date.now();
w = await post('minecraft/world', { set: 'reset-rules' });
console.log('Alle Regeln zurücksetzen und lesen:', Date.now() - started, 'ms');
for (const [id, { on, standard }] of Object.entries(RULES)) assert.equal(w.rules[id], on ? standard === on : Number(standard), id);

for (const value of ['peaceful', 'hard', 'normal', 'normal', 'easy']) assert.equal((await post('minecraft/world', { set: 'difficulty', value })).difficulty, value);
for (const value of WEATHER.toReversed()) assert.equal((await post('minecraft/world', { set: 'weather', value })).weather, value);
console.log('Spielzeit', (await post('minecraft/command', { command: 'time query gametime' })).answer);
for (const value of ['night', 'morning', 'evening', 'noon']) {
  const before = w.time;
  w = await post('minecraft/world', { set: 'time', value });
  assert.ok(w.time > before, 'Tage zählen weiter');
  assert.ok((w.time - TIMES[value]) % 24_000 < 200, `${value}: ${w.time}`);
}

// Ohne Spieler: Minecraft prüft erst die Namen, dann ob jemand da ist.
for (const value of ITEM_IDS) {
  const res = await fetch(`${base}minecraft/control`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ name: 'Niemand', action: 'give', value, count: 1 }) });
  assert.equal(res.status, 409, `${value}: ${JSON.stringify(await res.json())}`);
}
console.log('✔', ITEM_IDS.length, 'Items');

// Die Whitelist kennt nur echte Konten, die Testspieler haben keins.
await post('minecraft/command', { command: 'whitelist off' });
const one = await join('jeb_'), two = await join('Dinnerbone');
await until('zwei Spieler online', (s) => s.players.length === 2);
await chatHas('joined|jeb_|ist da');
one.say('Hallo, ist da jemand?');
await chatHas('say|jeb_|Hallo, ist da jemand?');
const control = (body, expected) => post('minecraft/control', { name: 'jeb_', ...body }, expected);
const data = async (path) => (await post('minecraft/command', { command: `data get entity jeb_ ${path}` })).answer;
for (const value of GAMEMODES.toReversed()) await control({ action: 'gamemode', value });
assert.match(await data('playerGameType'), /: 0$/);
await control({ action: 'death-spot' }, 409);
await control({ action: 'clear-effects' });
for (const value of Object.keys(EFFECTS)) await control({ action: 'effect', value, duration: EFFECT_DURATIONS[1] });
await control({ action: 'effect', value: 'speed', duration: 'infinite' });
assert.match(await data('active_effects'), /speed/);
await control({ action: 'clear-effects' });
await control({ action: 'heal' });
await control({ action: 'give', value: 'diamond', count: 64 });
assert.match(await data('Inventory'), /diamond/);
await control({ action: 'teleport', value: 'Dinnerbone' });

// Inventar, Karte, Orte, Events
const get = async (path) => (await fetch(base + path, { headers: { cookie } })).json();
await post('minecraft/command', { command: 'item replace entity jeb_ armor.head with diamond_helmet' });
await post('minecraft/command', { command: 'give jeb_ iron_sword[enchantments={"minecraft:sharpness":3},damage=7,custom_name="Alter Freund"]' });
const owned = await post('minecraft/inspect', { name: 'jeb_' });
assert.equal(owned.online, true);
assert.equal(owned.equipment.head.id, 'diamond_helmet');
assert.ok(Object.values(owned.inventory).some((item) => item.id === 'diamond' && item.count === 64));
assert.deepEqual(Object.values(owned.inventory).find((item) => item.id === 'iron_sword'), { id: 'iron_sword', count: 1, damage: 7, name: 'Alter Freund', enchantments: [['sharpness', 3]] });

await post('minecraft/command', { command: 'save-all flush' });
const atlas = await get('minecraft/map');
console.log('Karte', JSON.stringify(atlas));
assert.equal(atlas.players.length, 2);
for (const [x, z] of atlas.regions.overworld) {
  const begin = Date.now(), tile = await fetch(`${base}minecraft/tile?dimension=overworld&x=${x}&z=${z}`, { headers: { cookie } });
  console.log('Kachel', x, z, tile.status, (await tile.arrayBuffer()).byteLength, 'Bytes', Date.now() - begin, 'ms');
  assert.equal(tile.status, 200);
}
const here = atlas.players.find((player) => player.name === 'jeb_');
const [place] = await post('minecraft/places', { add: { name: 'Testort', color: 2, player: 'jeb_' } });
const [, corner] = await post('minecraft/places', { add: { name: 'Nebenan', color: 1, dimension: here.dimension, x: here.x + 12, z: here.z + 12 } });
await control({ action: 'place', value: corner.id });
assert.ok((await get('minecraft/map')).players.some((player) => player.name === 'jeb_' && player.x === here.x + 12 && Math.abs(player.y - corner.y) < 3));
await control({ action: 'place', value: place.id });
await control({ action: 'spot', dimension: here.dimension, x: here.x + 5, z: here.z });

assert.ok((await status()).tickMs > 0);
await post('minecraft/event', { name: 'fireworks' });
await post('minecraft/event', { name: 'treasure' });
const { event: hunt } = await status();
assert.equal(hunt.name, 'treasure');
const chestAt = `execute in minecraft:overworld positioned ${hunt.goal.x} ${hunt.goal.y} ${hunt.goal.z}`;
assert.match((await post('minecraft/command', { command: `${chestAt} run data get block ~ ~ ~` })).answer, /LootTable: "minecraft:chests\/buried_treasure"/);
for (let i = 0; i < 20 && !/Kalt|arm|Heiß|heiß/.test(one.saw('Kalt') ? 'Kalt' : one.saw('arm') ? 'arm' : ''); i++) await new Promise((r) => setTimeout(r, 500));
assert.ok(one.saw('Kalt') || one.saw('arm'), 'Hinweis unten im Bild');
// Wie beim Öffnen: Die Beuteliste ist weg und ein Spieler steht daneben.
await post('minecraft/command', { command: `${chestAt} run tp jeb_ ~1.5 ~ ~.5` });
await post('minecraft/command', { command: `${chestAt} run data remove block ~ ~ ~ LootTable` });
await chatHas('server|Server|jeb_ hat den Schatz gefunden!');
await post('minecraft/event', { name: 'treasure' });
const { event: second } = await status();
await post('minecraft/event', { name: 'cancel' });
assert.match((await post('minecraft/command', { command: `execute in minecraft:overworld if block ${second.goal.x} ${second.goal.y} ${second.goal.z} minecraft:air` })).answer, /passed/);
await post('minecraft/event', { name: 'race', place: place.id });
await control({ action: 'place', value: place.id });
await chatHas('server|Server|jeb_ gewinnt das Wettrennen!');

await post('minecraft/command', { command: 'execute in minecraft:overworld run tp jeb_ 40 120 -40' });
await post('minecraft/command', { command: 'kill jeb_' });
await chatHas('death|jeb_|was killed');
one.respawn();
await new Promise((r) => setTimeout(r, 3000));
await control({ action: 'death-spot' });
const [x, , z] = (await data('Pos')).match(/-?[\d.]+(?=d)/g).map(Number);
assert.ok(Math.abs(x - 40.5) < 2 && Math.abs(z + 39.5) < 2, `${x} ${z}`);

const text = 'Grüße @a "} \\ /op jeb_';
await post('minecraft/message', { text, big: true });
await chatHas(`server|Server|${text.replace('@', '@\u200c')}`);
for (const [name, bot] of [['jeb_', one], ['Dinnerbone', two]]) {
  // Die Einblendung kommt einen Moment nach der Chat-Zeile.
  for (let i = 0; i < 50 && !bot.saw(text); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(bot.saw(text), `${name} sieht die große Einblendung`);
}

// Countdown: erst abbrechen, dann wirklich neu starten
await post('minecraft/action', { name: 'restart', delay: 60 });
await chatHas('server|Server|Neustart in 1 Minute');
await post('minecraft/cancel', {});
await chatHas('server|Server|Abgebrochen, es geht weiter!');
one.leave();
two.leave();
await chatHas('left|jeb_|ist gegangen');
await new Promise((r) => setTimeout(r, 2000));
const away = await post('minecraft/inspect', { name: 'jeb_' });
assert.equal(away.online, false);
const best = await get('minecraft/stats');
console.log('Bestenliste', JSON.stringify(best));
assert.ok(best.find((entry) => entry.name === 'jeb_').deaths >= 1);
const oldLogs = await get('minecraft/logfiles');
assert.ok(oldLogs.some(({ name }) => name === 'latest.log'));
assert.match(await (await fetch(`${base}minecraft/logfile?file=latest.log`, { headers: { cookie } })).text(), /joined the game/);

await until('erstes automatisches Backup fertig', (s) => s.backups.files.length && !s.backups.running);
const before = (await status()).backups.files.length;
await post('minecraft/backup', {});
await until('Backup auf Knopfdruck', (s) => s.backups.files.length > before && !s.backups.running);

const { files } = (await status()).backups;
const file = await fetch(`${base}minecraft/download?file=${encodeURIComponent(files[0].name)}`, { headers: { cookie } });
assert.equal((await file.arrayBuffer()).byteLength, files[0].size);

// Täglicher Neustart in zwei Minuten, in der Zeitzone des Panels
const soon = new Date(Date.now() + 120_000).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
await post('minecraft/schedule', { enabled: true, time: soon });
const { schedule } = await status();
assert.equal(schedule.timeZone, 'Europe/Berlin');
assert.ok(schedule.next === null || schedule.next - Date.now() < 125_000 || schedule.next - Date.now() > 86_000_000);
await until('Neustart beginnt', (s) => s.busy === 'restart' || s.state !== 'online');
const again = await until('wieder online', (s) => !s.busy && s.state === 'online' && !s.problems.length);
assert.ok(again.whitelist.includes('jeb_'), 'Whitelist übersteht den Neustart');
console.log('Nach dem Neustart:', again.whitelist, again.ops);

await post('minecraft/schedule', { enabled: false, time: soon });

await post('minecraft/action', { name: 'stop' });
await until('gestoppt', (s) => !s.busy && s.state === 'offline');
await post('minecraft/action', { name: 'start' });
await until('gestartet', (s) => !s.busy && s.state === 'online');

// Server-Einstellungen: gelten nach einem Neustart, außer der Stack legt sie fest
const inContainer = (command) => execSync(`docker exec minecraft ${command}`, { encoding: 'utf8' });
const setting = async (id) => (await get('minecraft/settings')).find((entry) => entry.id === id);
console.log('Einstellungen', JSON.stringify(await get('minecraft/settings')));
assert.ok((await get('minecraft/settings')).every(({ value, id }) => value !== null || assert.fail(`${id} fehlt in server.properties`)));
assert.equal((await setting('motd')).fixed, 'MOTD');
await post('minecraft/settings', { values: { motd: 'anders' } }, 409);
await post('minecraft/settings', { values: { 'max-players': 7, 'view-distance': 8, 'spawn-protection': 0, 'player-idle-timeout': 30, 'allow-flight': true, gamemode: 'adventure' } });
await post('minecraft/action', { name: 'restart' });
await until('Einstellung gilt', (s) => !s.busy && s.state === 'online' && s.game.max === 7 && s.game.motd === 'Testserver');
assert.deepEqual([(await setting('view-distance')).value, (await setting('allow-flight')).value, (await setting('gamemode')).value], [8, true, 'adventure']);

// Dateien: Das Passwort kommt nie im Klartext an und bleibt beim Speichern erhalten.
const secret = 'nur-fuer-diesen-test';
const send = async (path, text, time) => (await fetch(`${base}minecraft/file?path=${encodeURIComponent(path)}${time === undefined ? '' : `&time=${time}`}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', cookie }, body: text })).status;
const folder = await post('minecraft/files', { path: '' });
console.log('Versteckte Dateien', folder.entries.map(({ name }) => name).filter((name) => name.startsWith('.')));
for (const { name } of folder.entries.filter((entry) => !entry.folder && entry.size < 2 ** 20)) {
  const { text } = await post('minecraft/files', { path: name });
  const loaded = await (await fetch(`${base}minecraft/file?path=${encodeURIComponent(name)}`, { headers: { cookie } })).text();
  assert.ok(!text?.includes(secret) && !loaded.includes(secret), `Passwort in ${name}`);
}
const props = await post('minecraft/files', { path: 'server.properties' });
assert.equal(props.editable, true);
assert.equal(await send('server.properties', props.text.replace(/^max-players=.*$/m, 'max-players=8'), props.time), 200);
assert.match(inContainer('cat /data/server.properties'), new RegExp(`^rcon.password=${secret}$`, 'm'));
assert.match(inContainer('cat /data/server.properties.vorher'), /^max-players=7$/m);
await post('minecraft/remove', { path: 'server.properties.vorher' });
assert.equal(await send('notiz.txt', 'Grüße'), 200);
assert.equal(inContainer('cat /data/notiz.txt'), 'Grüße');
await post('minecraft/remove', { path: 'notiz.txt' });
assert.equal(await send('world/level.dat', 'kaputt'), 409);
await post('minecraft/remove', { path: folder.entries.find(({ name }) => name.endsWith('.jar')).name }, 409);
inContainer('ln -s /etc /data/etc');
await post('minecraft/files', { path: 'etc/passwd' }, 404);
inContainer('rm /data/etc');
await post('minecraft/action', { name: 'restart' });
await until('Geänderte Datei gilt', (s) => !s.busy && s.state === 'online' && !s.problems.length && s.game.max === 8);

// Resets und Zurückspielen. Ein Block zeigt, welche Welt gerade da ist. Obsidian zerstört der Drache nicht, und bei 0 0 entsteht sein Portal.
const say = async (command) => (await post('minecraft/command', { command })).answer;
const there = async (dimension) => /passed/.test(await say(`execute in minecraft:${dimension} if block 12 100 12 minecraft:obsidian`));
const mark = async (dimension) => {
  await say(`execute in minecraft:${dimension} run forceload add 0 0`);
  await new Promise((r) => setTimeout(r, 5000));
  assert.match(await say(`execute in minecraft:${dimension} run setblock 12 100 12 minecraft:obsidian`), /Changed/);
};
const reload = async (dimension) => { await say(`execute in minecraft:${dimension} run forceload add 0 0`); await new Promise((r) => setTimeout(r, 5000)); };
const reset = async (kind, confirm, options = {}) => {
  await post('minecraft/reset', { kind, confirm, ...options });
  const steps = new Set();
  const begin = Date.now();
  const s = await until(`${kind} fertig`, (next) => { if (next.job) steps.add(next.job.step); return !next.busy && (next.state === 'online' || next.state === 'offline'); });
  console.log(kind, [...steps], Math.round((Date.now() - begin) / 1000), 's');
  assert.deepEqual(s.problems.filter((text) => !/Spielerliste/.test(text)), []);
};
await say('whitelist off');
for (const dimension of ['overworld', 'the_nether', 'the_end']) await mark(dimension);
const dragon = async () => Number((await say('execute in minecraft:the_end if entity @e[type=minecraft:ender_dragon]')).match(/count: (\d+)/i)?.[1] ?? 0);
const hero = await join('jeb_');
await until('jeb_ ist da', (s) => s.players.includes('jeb_'));
await say('gamemode spectator jeb_');
await say('execute in minecraft:the_end run tp jeb_ 10 110 10');
for (let i = 0; i < 30 && !await dragon(); i++) await new Promise((r) => setTimeout(r, 1000));
assert.equal(await dragon(), 1, 'Drache ist da');
await say('execute in minecraft:the_end run kill @e[type=minecraft:ender_dragon]');
for (let i = 0; i < 40 && await dragon(); i++) await new Promise((r) => setTimeout(r, 1000));
assert.equal(await dragon(), 0, 'Drache ist besiegt');
await say('execute in minecraft:overworld run tp jeb_ 0 110 0');
await new Promise((r) => setTimeout(r, 2000));
hero.leave();
await say('save-all flush');
console.log(inContainer('find /data/world -type f -not -name "*.mca"'));
console.log('Drachenkampf steht in:', inContainer("sh -c 'for f in $(find /data/world -name \"*.dat\"); do (zcat $f 2>/dev/null || cat $f) | tr -d \"\\000\" | grep -qai dragon && echo $f; done; true'"));

await reset('nether', 'Nether');
for (const dimension of ['overworld', 'the_nether', 'the_end']) await reload(dimension);
assert.deepEqual([await there('overworld'), await there('the_nether'), await there('the_end')], [true, false, true]);
await reset('end', 'Ende');
await reload('the_end');
assert.deepEqual([await there('overworld'), await there('the_end')], [true, false]);
// Nach jedem Neustart schaltet der Stack die Whitelist wieder ein.
await say('whitelist off');
const again2 = await join('jeb_');
await until('jeb_ ist wieder da', (s) => s.players.includes('jeb_'));
await say('execute in minecraft:the_end run tp jeb_ 10 110 10');
for (let i = 0; i < 30 && !await dragon(); i++) await new Promise((r) => setTimeout(r, 1000));
assert.equal(await dragon(), 1, 'Nach dem Reset gibt es wieder einen Drachen');
again2.leave();
await new Promise((r) => setTimeout(r, 2000));

assert.ok((await get('minecraft/saves')).includes('jeb_'));
await reset('player', 'jeb_', { player: 'jeb_' });
assert.ok(!(await get('minecraft/saves')).includes('jeb_'));
assert.ok(!(await get('minecraft/stats')).some((entry) => entry.name === 'jeb_'));

await reset('world', 'Neue Welt');
await reload('overworld');
assert.equal(await there('overworld'), false);
// Das Backup direkt vor "Neue Welt" ist das neueste, darin steht der Block noch.
const [beforeReset] = (await status()).backups.files;
await post('minecraft/action', { name: 'stop' });
await until('gestoppt', (s) => !s.busy && s.state === 'offline');
await reset('restore', 'Zurückspielen', { file: beforeReset.name });
assert.equal((await status()).state, 'offline', 'bleibt gestoppt');
const [saved] = (await status()).backups.files;
assert.notEqual(saved.name, beforeReset.name, 'auch gestoppt wird vorher gesichert');
await post('minecraft/action', { name: 'start' });
await until('gestartet', (s) => !s.busy && s.state === 'online' && !s.problems.length);
await reload('overworld');
assert.equal(await there('overworld'), true, 'die alte Welt ist zurück');
await until('kein Backup läuft', (s) => !s.backups.running);
await reset('restore', 'Zurückspielen', { file: saved.name });
await reload('overworld');
assert.equal(await there('overworld'), false, 'und wieder die neue');

const kept = await get('minecraft/old');
console.log('Alte Welten', JSON.stringify(kept));
assert.deepEqual(kept.map((entry) => entry.kind), ['restore', 'restore', 'world', 'player', 'end', 'nether']);
const inBackups = execSync(`tar -tzf /opt/stacks/minecraft/backups/${(await status()).backups.files[0].name}`, { encoding: 'utf8', maxBuffer: 2 ** 28 });
assert.ok(inBackups.includes('./world/level.dat') && !inBackups.includes('vorher-'), 'alte Welten landen nicht im Backup');
for (const { name } of kept) await post('minecraft/old', { name, confirm: 'Löschen' });
assert.doesNotMatch(inContainer('ls -a /data'), /vorher-|panel-|\.paused/);

// Mit OVERRIDE_SERVER_PROPERTIES: "false" gehören alle Einstellungen dem Panel, RCON und Whitelist bleiben.
execSync('docker compose -p minecraft -f test/live/minecraft.yaml up -d mc', { env: { ...process.env, OVERRIDE: 'false' } });
await until('neuer Container läuft', (s) => s.state === 'online' && !s.problems.length);
assert.ok((await get('minecraft/settings')).every(({ fixed }) => fixed === null));
await post('minecraft/settings', { values: { motd: '§aVom Panel', 'max-players': 9 } });
await post('minecraft/action', { name: 'restart' });
await until('Beschreibung kommt vom Panel', (s) => !s.busy && s.state === 'online' && !s.problems.length && s.game.motd === 'Vom Panel' && s.game.max === 9);
assert.match(inContainer('cat /data/server.properties'), /^white-list=true$/m);
assert.ok((await status()).whitelist.includes('Notch'));

process.exit(0);
