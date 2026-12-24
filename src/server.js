import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { createAuth } from './auth.js';
import { UserError } from './errors.js';
import { createHome } from './modules/home.js';
import { createMinecraft } from './modules/minecraft.js';

const asset = (file, type) => ({ type, body: readFileSync(new URL(`../public/${file}`, import.meta.url)) });
const assets = {
  '/': asset('home.html', 'text/html; charset=utf-8'),
  '/apps.js': asset('apps.js', 'text/javascript; charset=utf-8'),
  '/home.js': asset('home.js', 'text/javascript; charset=utf-8'),
  '/home.css': asset('home.css', 'text/css; charset=utf-8'),
  '/minecraft': asset('index.html', 'text/html; charset=utf-8'),
  '/app.js': asset('app.js', 'text/javascript; charset=utf-8'),
  '/blocks.js': asset('blocks.js', 'text/javascript; charset=utf-8'),
  '/chat.js': asset('chat.js', 'text/javascript; charset=utf-8'),
  '/items.js': asset('items.js', 'text/javascript; charset=utf-8'),
  '/map.js': asset('map.js', 'text/javascript; charset=utf-8'),
  '/scene.js': asset('scene.js', 'text/javascript; charset=utf-8'),
  '/style.css': asset('style.css', 'text/css; charset=utf-8'),
  '/icon.svg': asset('icon.svg', 'image/svg+xml'),
};

// Mehr darf ein Gast nicht. Neue Routen sind damit von selbst gesperrt.
const GUEST = ['GET status', 'GET map', 'GET stats', 'STREAM tile', 'POST action', 'POST cancel'];

async function readJson(req) {
  // Andere Webseiten dürfen diesen Typ nicht ungefragt schicken, das schützt vor fremd ausgelösten Aktionen (CSRF).
  if (!req.headers['content-type']?.startsWith('application/json')) throw new UserError(415, 'JSON erwartet.');
  if (!(Number(req.headers['content-length']) <= 10_000)) throw new UserError(413, 'Anfrage zu groß.');
  let body;
  try {
    body = JSON.parse(await text(req));
  } catch {
    throw new UserError(400, 'Ungültiges JSON.');
  }
  if (!body || typeof body !== 'object') throw new UserError(400, 'Ungültiges JSON.');
  return body;
}

// modules: { name: { 'GET x': fn, 'POST y': fn(body), 'STREAM z': fn(req, res), 'UPLOAD z': fn(req) } } → /api/<name>/x
export function createPanel({ dataDir, modules }) {
  const auth = createAuth(dataDir);

  async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://panel');
    const send = (body, cookie) => {
      res.writeHead(200, { 'Content-Type': 'application/json', ...(cookie && { 'Set-Cookie': cookie }) });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'GET' && Object.hasOwn(assets, pathname)) {
      res.writeHead(200, { 'Content-Type': assets[pathname].type });
      return res.end(assets[pathname].body);
    }
    switch (`${req.method} ${pathname}`) {
      case 'GET /api/session': return send({ needsSetup: auth.needsSetup(), loggedIn: auth.isLoggedIn(req), guest: auth.isGuest(req) });
      case 'POST /api/setup': return send({ ok: true }, await auth.setup(await readJson(req)));
      case 'POST /api/login': return send({ ok: true }, await auth.login(await readJson(req)));
      case 'POST /api/logout': return send({ ok: true }, auth.logout(req));
    }

    if (!auth.isLoggedIn(req)) throw new UserError(401, 'Bitte anmelden.');
    const guest = auth.isGuest(req);
    if (!guest && pathname === '/api/guest') {
      if (req.method === 'GET') return send(auth.guest());
      if (req.method === 'POST') return send(await auth.setGuest(await readJson(req)));
    }
    const [, , name, route] = pathname.split('/');
    const module = Object.hasOwn(modules, name) ? modules[name] : {};
    const own = (key) => {
      if (!Object.hasOwn(module, key)) return;
      if (guest && !(name === 'minecraft' && GUEST.includes(key))) throw new UserError(403, 'Das dürfen Gäste nicht.');
      return module[key];
    };
    const stream = req.method === 'GET' && own(`STREAM ${route}`);
    if (stream) return stream(req, res);
    const upload = req.method === 'POST' && own(`UPLOAD ${route}`);
    if (upload) {
      // Wie bei readJson: Diesen Typ dürfen andere Webseiten nicht ungefragt schicken (CSRF).
      if (req.headers['content-type'] !== 'application/octet-stream') throw new UserError(415, 'Datei erwartet.');
      return send(await upload(req));
    }
    const handler = own(`${req.method} ${route}`);
    if (!handler) throw new UserError(404, 'Nicht gefunden.');
    send(await handler(req.method === 'POST' ? await readJson(req) : undefined));
  }

  const server = createServer((req, res) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    handle(req, res).catch((err) => {
      if (!(err instanceof UserError)) console.error(err);
      if (res.headersSent) return res.destroy();
      res.writeHead(err instanceof UserError ? err.status : 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof UserError ? err.message : 'Interner Fehler, Details stehen im Panel-Log.' }));
    });
  });
  return { server, auth };
}

if (import.meta.main) {
  const { RCON_PASSWORD, ADGUARD_URL, ADGUARD_USER, ADGUARD_PASSWORD, NPM_URL, NPM_USER, NPM_PASSWORD } = process.env;
  const dockerUrl = 'http://panel-socket-proxy:2375';
  if (!RCON_PASSWORD) {
    console.error('RCON_PASSWORD fehlt. Trage die Variable im Portainer-Stack ein.');
    process.exit(1);
  }
  const { server } = createPanel({
    dataDir: '/data',
    modules: {
      minecraft: createMinecraft({
        host: 'minecraft',
        gamePort: 25565,
        rconPort: 25575,
        rconPassword: RCON_PASSWORD,
        container: 'minecraft',
        backupContainer: 'minecraft-backup',
        dataDir: '/minecraft/data',
        backupDir: '/minecraft/backups',
        stateDir: '/data',
        dockerUrl,
      }),
      home: createHome({
        dockerUrl,
        dataDir: '/data',
        adguard: { url: ADGUARD_URL, user: ADGUARD_USER, password: ADGUARD_PASSWORD },
        npm: { url: NPM_URL, user: NPM_USER, password: NPM_PASSWORD },
      }),
    },
  });
  server.listen(8080, () => console.log('Panel läuft auf Port 8080'));
  process.on('SIGTERM', () => process.exit(0));
}
