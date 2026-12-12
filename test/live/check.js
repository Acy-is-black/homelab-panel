// Prüft ein laufendes Panel gegen ein echtes Minecraft: node test/live/check.js <Einmal-Code>
import assert from 'node:assert/strict';
import { chatEvent } from '../../public/chat.js';
import { EFFECTS, EFFECT_DURATIONS, GAMEMODES, ITEM_LABELS, RULES, TIMES, WEATHER } from '../../src/modules/catalog.js';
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
for (const id of Object.keys(RULES)) {
  for (const on of [true, false]) assert.equal((await post('minecraft/world', { set: 'rule', value: id, on })).rules[id], on, id);
}
for (const value of ['peaceful', 'hard', 'normal', 'normal', 'easy']) assert.equal((await post('minecraft/world', { set: 'difficulty', value })).difficulty, value);
for (const value of WEATHER) await post('minecraft/world', { set: 'weather', value });
for (const value of ['night', 'morning', 'evening', 'noon']) {
  const before = w.time;
  w = await post('minecraft/world', { set: 'time', value });
  assert.ok(w.time > before, 'Tage zählen weiter');
  assert.ok((w.time - TIMES[value]) % 24_000 < 200, `${value}: ${w.time}`);
}

// Ohne Spieler: Minecraft prüft erst die Namen, dann ob jemand da ist.
for (const value of Object.keys(ITEM_LABELS)) await post('minecraft/control', { name: 'Niemand', action: 'give', value, count: 1 }, 409);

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
for (const [name, bot] of [['jeb_', one], ['Dinnerbone', two]]) assert.ok(bot.saw(text), `${name} sieht die große Einblendung`);

// Countdown: erst abbrechen, dann wirklich neu starten
await post('minecraft/action', { name: 'restart', delay: 60 });
await chatHas('server|Server|Neustart in 1 Minute');
await post('minecraft/cancel', {});
await chatHas('server|Server|Abgebrochen, es geht weiter!');
one.leave();
two.leave();
await chatHas('left|jeb_|ist gegangen');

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

process.exit(0);
