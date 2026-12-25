import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { createAuth } from './auth.js';
import { UserError } from './errors.js';
import { createHome } from './modules/home.js';
import { createMinecraft } from './modules/minecraft.js';
import { RIGHTS, allowed } from './rights.js';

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
  '/i18n.js': asset('i18n.js', 'text/javascript; charset=utf-8'),
  '/items.js': asset('items.js', 'text/javascript; charset=utf-8'),
  '/map.js': asset('map.js', 'text/javascript; charset=utf-8'),
  '/scene.js': asset('scene.js', 'text/javascript; charset=utf-8'),
  '/style.css': asset('style.css', 'text/css; charset=utf-8'),
  '/icon.svg': asset('icon.svg', 'image/svg+xml'),
};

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
  // Offene Datenströme je Konto, damit sie enden, sobald sich die Rechte ändern.
  const open = new Map();

  const accounts = () => ({ rights: RIGHTS.map(({ id, group, label, hint, danger }) => ({ id, group, label, hint, danger })), accounts: auth.accounts() });
  async function changeAccount({ remove, ...change }) {
    const name = remove ?? await auth.saveAccount(change);
    if (remove !== undefined) auth.removeAccount(remove);
    for (const [res, account] of open) if (account === name) res.destroy();
    return accounts();
  }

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
      case 'GET /api/session': {
        const who = auth.who(req);
        return send({ needsSetup: auth.needsSetup(), loggedIn: Boolean(who), name: who?.name, rights: who?.rights });
      }
      case 'POST /api/setup': return send({ ok: true }, await auth.setup(await readJson(req)));
      case 'POST /api/login': return send({ ok: true }, await auth.login(await readJson(req)));
      case 'POST /api/logout': return send({ ok: true }, auth.logout(req));
    }

    const who = auth.who(req);
    if (!who) throw new UserError(401, 'Bitte anmelden.');
    if (who.owner && pathname === '/api/accounts') {
      if (req.method === 'GET') return send(accounts());
      if (req.method === 'POST') return send(await changeAccount(await readJson(req)));
    }
    const [, , name, route] = pathname.split('/');
    const module = Object.hasOwn(modules, name) ? modules[name] : {};
    const own = (key) => Object.hasOwn(module, key) && module[key];
    const may = (key, body) => {
      if (!who.owner && !(name === 'minecraft' && allowed(who.rights, key, body))) throw new UserError(403, 'Dafür hat dein Konto kein Recht.');
    };
    const stream = req.method === 'GET' && own(`STREAM ${route}`);
    if (stream) {
      may(`STREAM ${route}`);
      open.set(res, who.name);
      res.on('close', () => open.delete(res));
      return stream(req, res);
    }
    const upload = req.method === 'POST' && own(`UPLOAD ${route}`);
    if (upload) {
      may(`UPLOAD ${route}`);
      // Wie bei readJson: Diesen Typ dürfen andere Webseiten nicht ungefragt schicken (CSRF).
      if (req.headers['content-type'] !== 'application/octet-stream') throw new UserError(415, 'Datei erwartet.');
      return send(await upload(req));
    }
    const handler = own(`${req.method} ${route}`);
    if (!handler) throw new UserError(404, 'Nicht gefunden.');
    const body = req.method === 'POST' ? await readJson(req) : undefined;
    may(`${req.method} ${route}`, body);
    send(await handler(body));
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
