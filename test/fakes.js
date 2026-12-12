// Nachgebauter Minecraft-Server (Ping + RCON) und Docker-API für Tests und "npm run demo".
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const varint = (n) => { const out = []; do { out.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return Buffer.from(out); };

export async function startFakes({ password }) {
  const world = { running: true, commands: [], requests: [], logClients: new Set(), actionDelay: 50, rconConnections: 0, ticks: 11 * 24_000 + 8500, difficulty: 'Easy', rules: { keep_inventory: 'true' }, deaths: { Steve: '{pos: [I; 12, 64, -30], dimension: "minecraft:the_nether"}' } };

  const root = mkdtempSync(join(tmpdir(), 'panel-welt-'));
  const dataDir = join(root, 'data'), backupDir = join(root, 'backups');
  mkdirSync(dataDir);
  mkdirSync(backupDir);
  const lists = { whitelist: new Set(['Alex_01', 'Steve']), ops: new Set(['Steve']), 'banned-players': new Set() };
  const save = () => { for (const [file, names] of Object.entries(lists)) writeFileSync(join(dataDir, `${file}.json`), JSON.stringify([...names].map((name) => ({ uuid: 'x', name })))); };
  save();
  const addBackup = (name, time) => {
    writeFileSync(join(backupDir, name), 'x'.repeat(3e6));
    utimesSync(join(backupDir, name), time, time);
  };
  addBackup('world-alt.tar.gz', new Date(Date.now() - 864e5));
  addBackup('world-neu.tar.gz', new Date(Date.now() - 36e5));
  writeFileSync(join(backupDir, '.mc-backup-lock'), '');
  const listCommands = {
    'whitelist add': ['whitelist', 'add'], 'whitelist remove': ['whitelist', 'delete'],
    op: ['ops', 'add'], deop: ['ops', 'delete'], ban: ['banned-players', 'add'], pardon: ['banned-players', 'delete'],
  };

  // Antworten wie das echte Minecraft 26.4
  const rules = { mob_griefing: 'true', players_sleeping_percentage: '100', advance_time: 'true', advance_weather: 'true', fire_spread_radius_around_player: '128', spawn_phantoms: 'true', pvp: 'true' };
  world.rules = { ...rules, ...world.rules };
  const log = (line) => { for (const client of world.logClients) client.write(`[${new Date().toLocaleTimeString('de-DE')}] [Server thread/INFO]: ${line}\r\n`); };
  function answerTo(text) {
    const [command, a, b, c] = text.split(' ');
    if (text === 'list') return 'There are 2 of a max of 10 players online: Alex_01, Steve';
    if (text === 'help') return 'h'.repeat(9000);
    if (command === 'say') { log(`[Not Secure] [Rcon] ${text.slice(4)}`); return ''; }
    if (command === 'gamerule' && !b) return `Game rule ${a} is currently set to ${world.rules[a]}`;
    if (command === 'gamerule') { world.rules[a] = b; return `Game rule ${a} is now set to ${b}`; }
    if (command === 'difficulty' && !a) return `The difficulty is ${world.difficulty}`;
    if (command === 'difficulty') { world.difficulty = a[0].toUpperCase() + a.slice(1); return `The difficulty has been set to ${world.difficulty}`; }
    if (text === 'time query time') return `Clock minecraft:overworld is at ${world.ticks} tick(s)`;
    if (text === 'time query minecraft:day') return `Timeline minecraft:day is at ${world.ticks % 24_000} tick(s)`;
    if (text.startsWith('time add')) { world.ticks += Number(b); return `Set minecraft:overworld to ${world.ticks} tick(s)`; }
    const target = { gamemode: b, tp: a, give: a, effect: b, data: c }[command];
    if (target && !['Alex_01', 'Steve'].includes(target)) return 'No player was found';
    if (command === 'data') return world.deaths[c] ? `${c} has the following entity data: ${world.deaths[c]}` : 'Found no elements matching LastDeathLocation';
    return `§aOK: ${text}`;
  }

  const game = net.createServer((socket) => {
    socket.on('error', () => {});
    if (!world.running) return socket.destroy();
    socket.once('data', () => {
      const json = Buffer.from(JSON.stringify({
        version: { name: '1.21.11' },
        description: { text: '§aHomelab ', extra: ['Vanilla'] },
        players: { online: 2, max: 10 },
        favicon: 'x'.repeat(5000),
      }));
      const body = Buffer.concat([varint(0), varint(json.length), json]);
      const all = Buffer.concat([varint(body.length), body]);
      socket.write(all.subarray(0, 1));
      setTimeout(() => socket.write(all.subarray(1)), 10);
    });
  });

  const rcon = net.createServer((socket) => {
    world.rconConnections++;
    socket.on('error', () => {});
    const send = (id, type, text) => {
      const body = Buffer.from(text);
      const buf = Buffer.alloc(14 + body.length);
      buf.writeInt32LE(10 + body.length, 0); buf.writeInt32LE(id, 4); buf.writeInt32LE(type, 8); body.copy(buf, 12);
      socket.write(buf);
    };
    // Wie das Original: pro Lesevorgang wird nur ein Paket beachtet.
    socket.on('data', (buf) => {
      const id = buf.readInt32LE(4), type = buf.readInt32LE(8), text = buf.subarray(12, 4 + buf.readInt32LE(0) - 2).toString();
      if (type === 3) return send(text === password ? id : -1, 2, '');
      if (type !== 2) return send(id, 0, `Unknown request ${type}`);
      world.commands.push(text);
      const at = text.lastIndexOf(' '), change = listCommands[text.slice(0, at)];
      if (change) { lists[change[0]][change[1]](text.slice(at + 1)); save(); }
      let answer = answerTo(text);
      do { send(id, 0, answer.slice(0, 4096)); answer = answer.slice(4096); } while (answer);
    });
  });

  const docker = createServer((req, res) => {
    world.requests.push(`${req.method} ${req.url}`);
    const path = req.url.replace('/containers/minecraft/', '');
    if (path === 'json') return res.end(JSON.stringify({ State: { Running: world.running, StartedAt: new Date(Date.now() - 5e6) } }));
    if (path.startsWith('stats')) {
      return res.end(JSON.stringify({
        cpu_stats: { cpu_usage: { total_usage: 300 }, system_cpu_usage: 2000 },
        precpu_stats: { cpu_usage: { total_usage: 100 }, system_cpu_usage: 1000 },
        memory_stats: { usage: 3.5 * 2 ** 30, limit: 5 * 2 ** 30, stats: { inactive_file: 0.5 * 2 ** 30 } },
      }));
    }
    if (path.startsWith('logs')) {
      res.write('[12:00:00] [Server thread/INFO]: \x1b[32mDone (4.2s)!\x1b[0m\r\n[12:00:01] [Server thread/WARN]: Can\'t keep up!\r\n[12:00:02] [Server thread/ERROR]: <b>Beispiel</b>\r\n[12:01:10] [Server thread/INFO]: System chat: Steve joined the game\r\n[12:02:31] [Server thread/INFO]: System chat: Alex_01 joined the game\r\n[12:03:05] [Server thread/INFO]: <Steve> Hat jemand Eisen übrig?\r\n[12:03:20] [Server thread/INFO]: [Not Secure] <Alex_01> ja, liegt in der Truhe\r\n[12:09:44] [Server thread/INFO]: System chat: Alex_01 has made the advancement [Stone Age]\r\n[12:15:02] [Server thread/INFO]: System chat: Steve was blown up by Creeper\r\n[12:15:09] [Server thread/INFO]: <Steve> <b>nein</b>\r\n[12:15:30] [RCON Listener #1/INFO]: Thread RCON Client /172.18.0.4 started\r\n[12:15:30] [RCON Client /172.18.0.4 #2/INFO]: Thread RCON Client /172.18.0.4 shutting down\r\n');
      world.logClients.add(res);
      res.on('close', () => world.logClients.delete(res));
      return;
    }
    if (req.method === 'POST' && ['start', 'stop', 'restart'].includes(path)) {
      return setTimeout(() => { world.running = path !== 'stop'; res.writeHead(204).end(); }, world.actionDelay);
    }
    if (req.url === '/containers/minecraft-backup/restart') {
      setTimeout(() => addBackup('world-jetzt.tar.gz', new Date()), world.actionDelay);
      return res.writeHead(204).end();
    }
    res.writeHead(403).end();
  });

  const [gamePort, rconPort, dockerPort] = await Promise.all([game, rcon, docker].map(listen));
  return { world, addBackup, removeBackup: (name) => rmSync(join(backupDir, name)), config: { host: '127.0.0.1', gamePort, rconPort, container: 'minecraft', backupContainer: 'minecraft-backup', dataDir, backupDir, dockerUrl: `http://127.0.0.1:${dockerPort}` } };
}
