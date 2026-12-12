// Nachgebaute Docker-Liste, AdGuard Home und Nginx Proxy Manager für Tests und "npm run demo".
import { createServer } from 'node:http';
import { json } from 'node:stream/consumers';

const listen = (handler) => new Promise((resolve) => {
  const server = createServer((req, res) => handler(req, res).catch((err) => { console.error(err); res.writeHead(500).end(); }));
  server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
});

export async function startHomeFakes() {
  const actions = [];
  const images = {
    adguard: 'adguard/adguardhome:latest', immich: 'ghcr.io/immich-app/immich-server', minecraft: 'itzg/minecraft-server', 'minecraft-backup': 'itzg/mc-backup',
    npm: 'jc21/nginx-proxy-manager:latest', panel: 'ghcr.io/acy-is-black/homelab-panel', 'panel-socket-proxy': 'wollomatic/socket-proxy:1.14.0',
    portainer: 'portainer/portainer-ce', vaultwarden: 'vaultwarden/server:latest',
  };
  const ports = { immich: 2283, panel: 8090, portainer: 9000, vaultwarden: 8222 };
  const containers = Object.fromEntries(Object.entries(images).map(([name, Image]) => [name, { Names: [`/${name}`], Image, State: 'running', Status: 'Up 3 hours', Labels: { key: 'streng-geheim' }, Command: 'run --token streng-geheim', Ports: ports[name] ? [{ PrivatePort: 80, PublicPort: ports[name], IP: '0.0.0.0' }, { PrivatePort: 80, PublicPort: ports[name], IP: '::' }] : [{ PrivatePort: 80 }] }]));

  const dockerUrl = await listen(async (req, res) => {
    if (req.url === '/containers/json?all=1') return res.end(JSON.stringify(Object.values(containers)));
    const [, , name, action] = req.url.split('/');
    actions.push(`${name}/${action}`);
    containers[name].State = action === 'stop' ? 'exited' : 'running';
    res.writeHead(204).end();
  });

  const adguard = { on: true, denied: 0, rules: ['# meine Regeln', '@@||spiel.example^', '/werbung[0-9]+/'] };
  const adguardUrl = await listen(async (req, res) => {
    if (req.headers.authorization !== `Basic ${btoa('admin:demo')}`) { adguard.denied++; return res.writeHead(401).end('Unauthorized'); }
    const send = (body) => res.end(JSON.stringify(body));
    switch (`${req.method} ${req.url}`) {
      case 'GET /control/status': return send({ protection_enabled: adguard.on, protection_disabled_duration: adguard.on ? 0 : adguard.duration, running: true });
      case 'GET /control/stats': return send({ num_dns_queries: 48_210, num_blocked_filtering: 7_934, time_units: 'hours' });
      case 'GET /control/filtering/status': return send({ user_rules: adguard.rules });
      case 'POST /control/protection': { const { enabled, duration = 0 } = await json(req); Object.assign(adguard, { on: enabled, duration }); return res.end('OK'); }
      case 'POST /control/filtering/set_rules': adguard.rules = (await json(req)).rules; return res.end('OK');
    }
    res.writeHead(404).end();
  });

  const host = (id, name, port, certificate_id) => ({ id, domain_names: [name], forward_scheme: 'http', forward_host: '192.168.1.20', forward_port: port, enabled: true, access_list_id: 0, certificate_id });
  const npm = { token: 'alt', logins: 0, hosts: [host(1, 'panel.home.arpa', 8090, 5), host(2, 'portainer.home.arpa', 9000, 7), host(3, 'vault.home.arpa', 8222, 7)] };
  const npmUrl = await listen(async (req, res) => {
    const send = (body, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (req.url === '/api/tokens') {
      npm.logins++;
      const { secret } = await json(req);
      return secret === 'demo' ? send({ token: npm.token, expires: '' }) : send({ error: { code: 400, message: 'Invalid email or password' } }, 400);
    }
    if (req.headers.authorization !== `Bearer ${npm.token}`) return send({}, 401);
    if (`${req.method} ${req.url}` === 'GET /api/nginx/proxy-hosts?expand=certificate') return send(npm.hosts.map((h) => ({ ...h, certificate: { domain_names: [h.certificate_id === 7 ? '*.home.arpa' : h.domain_names[0]] } })));
    if (`${req.method} ${req.url}` === 'POST /api/nginx/proxy-hosts') { npm.hosts.push({ id: npm.hosts.length + 1, enabled: true, ...await json(req) }); return send({}, 201); }
    const [, id, action] = req.url.match(/^\/api\/nginx\/proxy-hosts\/(\d+)\/(enable|disable)$/) ?? [];
    if (!id || req.method !== 'POST') return send({}, 404);
    npm.hosts.find((h) => h.id === Number(id)).enabled = action === 'enable';
    send(true);
  });

  return {
    actions, containers, adguard, npm,
    config: { dockerUrl, adguard: { url: adguardUrl, user: 'admin', password: 'demo' }, npm: { url: npmUrl, user: 'panel@example.com', password: 'demo' } },
  };
}
