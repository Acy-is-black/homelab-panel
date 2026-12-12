// Nachgebauter Minecraft-Server (Ping + RCON) und Docker-API für Tests und "npm run demo".
import { createServer } from 'node:http';
import net from 'node:net';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const varint = (n) => { const out = []; do { out.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return Buffer.from(out); };

export async function startFakes({ password }) {
  const world = { running: true, commands: [], requests: [], logClients: new Set(), actionDelay: 50, rconConnections: 0 };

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
      let answer = text === 'list' ? 'There are 2 of a max of 10 players online: Alex_01, Steve' : text === 'help' ? 'h'.repeat(9000) : `§aOK: ${text}`;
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
      res.write('[12:00:00] [Server thread/INFO]: \x1b[32mDone (4.2s)!\x1b[0m\r\n[12:00:01] [Server thread/WARN]: Can\'t keep up!\r\n[12:00:02] [Server thread/ERROR]: <b>Beispiel</b>\r\n');
      world.logClients.add(res);
      res.on('close', () => world.logClients.delete(res));
      return;
    }
    if (req.method === 'POST' && ['start', 'stop', 'restart'].includes(path)) {
      return setTimeout(() => { world.running = path !== 'stop'; res.writeHead(204).end(); }, world.actionDelay);
    }
    res.writeHead(403).end();
  });

  const [gamePort, rconPort, dockerPort] = await Promise.all([game, rcon, docker].map(listen));
  return { world, config: { host: '127.0.0.1', gamePort, rconPort, container: 'minecraft', dockerUrl: `http://127.0.0.1:${dockerPort}` } };
}
