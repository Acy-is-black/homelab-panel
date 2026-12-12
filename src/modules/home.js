import { statfs } from 'node:fs/promises';
import { cpus, freemem, totalmem } from 'node:os';
import { createDocker } from '../docker.js';
import { UserError } from '../errors.js';

const PAUSE_MS = 10 * 60_000;
// AdGuard sperrt nach mehreren falschen Anmeldungen. Deshalb nach einer Ablehnung so lange gar nicht mehr fragen.
const DENIED_MS = 10 * 60_000;
const ACTIONS = ['start', 'stop', 'restart'];
// Diese Programme bedient das Minecraft-Panel, das auf laufende Backups und Resets achtet.
const MINECRAFT = ['minecraft', 'minecraft-backup'];
const SELF = ['panel', 'panel-socket-proxy'];
// Ohne diese kommt man nicht mehr ins Panel oder kann nichts mehr reparieren: nur neu starten.
const NEEDED = /nginx-proxy-manager|adguardhome|portainer/;
const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const SITE_RULE = /^(@@)?\|\|([a-z0-9.-]+)\^$/;

export function parseDomain(value) {
  let name = '';
  try {
    const text = String(value).trim();
    name = new URL(text.includes('://') ? text : `https://${text}`).hostname;
  } catch { /* unten abgelehnt */ }
  if (!DOMAIN.test(name)) throw new UserError(400, 'Das ist keine gültige Adresse. Beispiel: beispiel.de');
  return name;
}

function whole(value, min, max, message) {
  if (!Number.isInteger(value) || value < min || value > max) throw new UserError(400, message);
  return value;
}

// Ein Dienst mit eigener Anmeldung. login(raw) liefert die Header dafür, loginCodes heißen „nicht angemeldet“.
function createService(name, url, loginCodes, login) {
  let headers, deniedUntil = 0;

  async function raw(path, body, method = body ? 'POST' : 'GET', extra) {
    const res = await fetch(new URL(path, url), {
      method, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { ...extra, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    }).catch((err) => {
      console.error(`${name}: ${err.cause?.message ?? err.message}`);
      throw new UserError(502, `${name} ist nicht erreichbar.`);
    });
    const text = await res.text();
    if (res.ok) return /^[[{]/.test(text) ? JSON.parse(text) : text;
    console.error(`${name}: ${res.status} auf ${method} ${path}`);
    throw Object.assign(new UserError(502, `${name} hat das abgelehnt (${res.status}).`), { code: res.status });
  }

  return async function call(path, body, method, again = false) {
    if (Date.now() < deniedUntil) throw new UserError(502, `${name} lehnt die Anmeldung ab. Prüfe Name und Passwort im Portainer-Stack „panel“.`);
    const mine = headers ??= Promise.resolve(login(raw)).catch((err) => {
      headers = null;
      if (err.code < 500) deniedUntil = Date.now() + DENIED_MS;
      throw err;
    });
    const extra = await mine;
    try {
      return await raw(path, body, method, extra);
    } catch (err) {
      if (!loginCodes.includes(err.code)) throw err;
      // Eine abgelaufene Anmeldung einmal erneuern.
      if (headers === mine) headers = null;
      if (again) deniedUntil = Date.now() + DENIED_MS;
      return call(path, body, method, true);
    }
  };
}

// adguard, npm: { url, user, password }, ohne url gilt der Dienst als noch nicht verbunden.
export function createHome({ dockerUrl, dataDir, adguard, npm }) {
  const ads = adguard?.url && createService('AdGuard', adguard.url, [401, 403], () => ({ Authorization: `Basic ${Buffer.from(`${adguard.user}:${adguard.password}`).toString('base64')}` }));
  const proxy = npm?.url && createService('Nginx Proxy Manager', npm.url, [401], async (raw) => {
    const { token } = await raw('/api/tokens', { identity: npm.user, secret: npm.password }, 'POST');
    if (!token) throw new UserError(502, 'Nginx Proxy Manager verlangt einen zweiten Faktor. Nimm dafür einen eigenen Nutzer ohne 2FA.');
    return { Authorization: `Bearer ${token}` };
  });
  const need = (service, name) => service || (() => { throw new UserError(409, `${name} ist noch nicht verbunden.`); })();

  async function programs() {
    const res = await fetch(new URL('/containers/json?all=1', dockerUrl), { signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (!res?.ok) throw new UserError(502, 'Docker ist nicht erreichbar. Läuft der Container „panel-socket-proxy“?');
    // Nur das Nötigste weitergeben: Labels und Startbefehle können Geheimnisse enthalten.
    return (await res.json()).map(({ Names, Image, State, Status, Ports }) => {
      const name = Names[0].slice(1);
      const can = MINECRAFT.includes(name) || SELF.includes(name) ? []
        : State !== 'running' ? ['start']
        : NEEDED.test(Image) ? ['restart'] : ['restart', 'stop'];
      return { name, image: Image, running: State === 'running', sick: State === 'restarting' || /unhealthy/.test(Status), can, ports: [...new Set((Ports ?? []).flatMap((p) => p.PublicPort ?? []))] };
    }).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  async function program({ name, action }) {
    if (!ACTIONS.includes(action)) throw new UserError(400, 'Unbekannte Aktion.');
    const found = (await programs()).find((p) => p.name === name);
    if (!found) throw new UserError(404, 'Dieses Programm gibt es nicht.');
    if (!found.can.includes(action)) throw new UserError(409, 'Das geht bei diesem Programm hier nicht.');
    await createDocker(dockerUrl, name).action(action).catch((err) => {
      console.error(err);
      throw new UserError(502, `„${name}“ hat nicht reagiert. Schau gleich noch einmal nach.`);
    });
    return { ok: true };
  }

  async function adStatus() {
    // Erst eine Anfrage allein: Bei falschem Passwort würden drei auf einmal die Sperre von AdGuard auslösen.
    const status = await ads('/control/status');
    const [stats, filtering] = await Promise.all([ads('/control/stats'), ads('/control/filtering/status')]);
    return {
      on: status.protection_enabled,
      pausedMs: status.protection_enabled ? 0 : status.protection_disabled_duration ?? 0,
      queries: stats.num_dns_queries,
      blocked: stats.num_blocked_filtering,
      sites: (filtering.user_rules ?? []).flatMap((rule) => { const m = rule.match(SITE_RULE); return m ? [{ domain: m[2], allowed: !!m[1] }] : []; }),
    };
  }

  async function protection({ on }) {
    await need(ads, 'AdGuard')('/control/protection', on === true ? { enabled: true } : { enabled: false, duration: PAUSE_MS });
    return { ok: true };
  }

  // Nacheinander, weil AdGuard nur die ganze Liste auf einmal annimmt.
  let writing = Promise.resolve();
  function site(body) {
    const run = writing.then(() => changeSite(body));
    writing = run.catch(() => {});
    return run;
  }
  async function changeSite({ domain: value, rule }) {
    const call = need(ads, 'AdGuard');
    if (!['block', 'allow', 'none'].includes(rule)) throw new UserError(400, 'Unbekannte Aktion.');
    const domain = parseDomain(value).replace(/^www\./, '');
    if (rule === 'block' && /(^|\.)(home\.arpa|lan|local|internal)$/.test(domain)) throw new UserError(400, 'Adressen aus deinem Heimnetz lassen sich hier nicht sperren.');
    const { user_rules } = await call('/control/filtering/status');
    if (!Array.isArray(user_rules) && user_rules !== null) throw new UserError(502, 'AdGuard hat unerwartet geantwortet. Es wurde nichts geändert.');
    const rules = (user_rules ?? []).filter((r) => r.match(SITE_RULE)?.[2] !== domain);
    if (rule !== 'none') rules.push(`${rule === 'allow' ? '@@' : ''}||${domain}^`);
    await call('/control/filtering/set_rules', { rules });
    return { ok: true };
  }

  const hosts = () => proxy('/api/nginx/proxy-hosts?expand=certificate');
  const addressList = async () => (await hosts()).map((h) => ({
    id: h.id, domains: h.domain_names, target: `${h.forward_host}:${h.forward_port}`, on: !!h.enabled, https: !!h.certificate_id,
  })).sort((a, b) => a.domains[0].localeCompare(b.domains[0], 'de'));

  async function address({ id, on }) {
    const call = need(proxy, 'Nginx Proxy Manager');
    whole(id, 1, 1e9, 'Unbekannte Adresse.');
    await call(`/api/nginx/proxy-hosts/${id}/${on === true ? 'enable' : 'disable'}`, undefined, 'POST');
    return { ok: true };
  }

  async function newAddress({ domain: value, host, port }) {
    const call = need(proxy, 'Nginx Proxy Manager');
    const domain = parseDomain(value);
    if (typeof host !== 'string' || !/^[a-z0-9]([a-z0-9._-]{0,251}[a-z0-9])?$/i.test(host)) throw new UserError(400, 'Das Ziel ist ungültig. Beispiel: 192.168.1.20');
    whole(port, 1, 65_535, 'Der Port muss zwischen 1 und 65535 liegen.');
    // Dasselbe Zertifikat wie die Nachbar-Adressen, am liebsten eins, das für alle gilt (*.home.arpa).
    const parent = domain.slice(domain.indexOf('.'));
    const near = (await hosts()).filter((h) => h.certificate_id && h.domain_names.some((d) => d.slice(d.indexOf('.')) === parent));
    const like = near.find((h) => h.certificate?.domain_names?.includes(`*${parent}`)) ?? near[0];
    if (!like) throw new UserError(409, `Für Adressen mit ${parent} gibt es noch kein Zertifikat. Lege die erste im Nginx Proxy Manager an.`);
    await call('/api/nginx/proxy-hosts', {
      domain_names: [domain], forward_scheme: 'http', forward_host: host, forward_port: port,
      certificate_id: like.certificate_id, ssl_forced: true, http2_support: true, block_exploits: true, allow_websocket_upgrade: true,
      access_list_id: like.access_list_id ?? 0,
    });
    return { ok: true };
  }

  let last = cpus();
  async function computer() {
    const now = cpus(), sum = (list, pick) => list.reduce((n, { times }) => n + pick(times), 0);
    const all = (t) => t.user + t.nice + t.sys + t.idle + t.irq;
    const total = sum(now, all) - sum(last, all), idle = sum(now, (t) => t.idle) - sum(last, (t) => t.idle);
    // Bei zwei Abfragen kurz nacheinander den alten Messpunkt behalten, sonst springt der Wert.
    if (total > 4000) last = now;
    const { blocks, bavail, bsize } = await statfs(dataDir);
    return {
      cpuPercent: total > 0 ? (1 - idle / total) * 100 : 0,
      memory: totalmem() - freemem(), memoryTotal: totalmem(),
      diskFree: bavail * bsize, diskTotal: blocks * bsize,
    };
  }

  async function status() {
    const part = (service, read) => service
      ? read().catch((err) => { if (!(err instanceof UserError)) console.error(err); return { error: err instanceof UserError ? err.message : 'Das hat nicht geklappt, Details stehen im Panel-Log.' }; })
      : { setup: true };
    const [list, blocker, addresses, pc] = await Promise.all([part(true, programs), part(ads, adStatus), part(proxy, addressList), part(true, computer)]);
    return { programs: list, ads: blocker, addresses, pc };
  }

  return {
    'GET status': status,
    'POST program': program,
    'POST protection': protection,
    'POST site': site,
    'POST address': address,
    'POST newaddress': newAddress,
  };
}
