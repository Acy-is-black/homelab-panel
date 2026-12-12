// Prüft ein laufendes Panel gegen ein echtes Minecraft: node test/live/check.js <Einmal-Code>
import assert from 'node:assert/strict';

const base = 'http://localhost:8090/api/';
let cookie = '';
const post = async (path, body) => {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) });
  const data = await res.json();
  console.log(path, JSON.stringify(body.password ? {} : body), '→', res.status, JSON.stringify(data));
  assert.equal(res.status, 200);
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
for (const command of ['time set day', 'time set night', 'weather clear', 'save-all']) {
  assert.doesNotMatch((await post('minecraft/command', { command })).answer, /unknown|incorrect|<--/i);
}

await until('erstes automatisches Backup fertig', (s) => s.backups.files.length && !s.backups.running);
const before = (await status()).backups.files.length;
await post('minecraft/backup', {});
await until('Backup auf Knopfdruck', (s) => s.backups.files.length > before && !s.backups.running);

await post('minecraft/action', { name: 'restart' });
await until('Neustart beginnt', (s) => s.busy === 'restart' || s.state !== 'online');
const again = await until('wieder online', (s) => !s.busy && s.state === 'online' && !s.problems.length);
assert.ok(again.whitelist.includes('jeb_'), 'Whitelist übersteht den Neustart');
console.log('Nach dem Neustart:', again.whitelist, again.ops);

await post('minecraft/action', { name: 'stop' });
await until('gestoppt', (s) => !s.busy && s.state === 'offline');
await post('minecraft/action', { name: 'start' });
await until('gestartet', (s) => !s.busy && s.state === 'online');
