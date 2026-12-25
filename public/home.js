import { locale, t } from './i18n.js';
import { mergeApps } from './apps.js';
import { faceCanvas } from './scene.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 5000;
const PULSE = 60;
const MAX_CROWD = 4;

let needsSetup = false, timer, sayTimer;
let home = null, mc = null, pausedUntil = 0, lost = '';
let open = null, ask = null, working = false, shown = '';
const pulse = [];

async function api(path, body) {
  const res = await fetch(`/api/${path}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error(t('Das Panel antwortet nicht. Es wird automatisch weiter versucht.')); });
  if (res.status === 401 && path.includes('/')) showLogin();
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(t(answer.error ?? `Fehler ${res.status}`));
  return answer;
}

// Texte von Diensten kommen nur als Text in die Seite, nie als HTML.
function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}
const button = (text, onclick, className = '', props) => el('button', { type: 'button', textContent: text, onclick, className, ...props });
const text = (value) => el('p', { textContent: value });
const gigabytes = (bytes) => (bytes / 2 ** 30).toLocaleString(locale, { maximumFractionDigits: 1 });
const number = (n) => n.toLocaleString(locale);
const set = (node, value) => { if (node.textContent !== value) node.textContent = value; };
// Nur neu zeichnen, wenn sich etwas geändert hat, sonst gehen Fokus und Klicks verloren.
const drawn = new Map();
function fill(id, key, build) {
  const now = JSON.stringify(key);
  if (drawn.get(id) === now) return;
  drawn.set(id, now);
  $(id).replaceChildren(...build().filter(Boolean));
}
function state(id, kind, label) {
  $(`${id}-state`).dataset.state = kind;
  set($(`${id}-state`), label);
}

const paused = () => pausedUntil > Date.now();
const left = () => { const s = Math.ceil(Math.max(0, pausedUntil - Date.now()) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const diskLow = () => home.pc.diskFree < home.pc.diskTotal * .1;
const players = () => mc.players.length ? mc.players.length === 1 ? t`${mc.players[0]} spielt gerade` : t`${new Intl.ListFormat(locale).format(mc.players)} spielen gerade` : t('niemand spielt gerade');
const ago = (time) => {
  const minutes = Math.round((Date.now() - time) / 60_000), format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  return minutes < 1 ? t('gerade eben') : minutes < 60 ? format.format(-minutes, 'minute') : minutes < 36 * 60 ? format.format(-Math.round(minutes / 60), 'hour') : format.format(-Math.round(minutes / 1440), 'day');
};
const merged = () => mergeApps(home.programs.error ? [] : home.programs, Array.isArray(home.addresses) ? home.addresses : [], location.hostname);

const NOT_CONNECTED = {
  ads: t('Noch nicht verbunden. In Portainer fehlen im Stack „panel“ die Werte ADGUARD_URL, ADGUARD_USER und ADGUARD_PASSWORD.'),
  addresses: t('Die Adressen sind noch nicht verbunden. In Portainer fehlen im Stack „panel“ die Werte NPM_URL, NPM_USER und NPM_PASSWORD.'),
};

function renderMinecraft() {
  const busy = mc.busy || mc.state === 'starting';
  const [kind, label] = mc.error || mc.state === 'unknown' ? ['bad', t('Nicht erreichbar')] : busy ? ['busy', t('Einen Moment …')] : mc.state === 'offline' ? ['off', t('Aus')] : ['on', t('Läuft')];
  $('mc').dataset.state = kind;
  state('mc', kind, label);
  fill('crowd', mc.players, () => mc.players.slice(0, MAX_CROWD).map((name) => el('div', {}, el('b', { textContent: name }), faceCanvas(name), el('i'))));

  const facts = kind !== 'on' ? [] : [
    [t('Spieler'), `${mc.players.length}${mc.game ? t` von ${mc.game.max}` : ''}`],
    mc.tickMs && [t('Tempo'), mc.tickMs < 35 ? t('Flüssig') : mc.tickMs < 50 ? t('Knapp') : t('Ruckelt')],
    mc.stats && [t('Speicher'), t`${gigabytes(mc.stats.memory)} von ${gigabytes(mc.stats.memoryLimit)} GB`],
    mc.backups?.files[0] && [t('Letztes Backup'), mc.backups.running ? t('Läuft gerade') : ago(mc.backups.files[0].time)],
  ].filter(Boolean);
  fill('mc-facts', facts, () => facts.map(([name, value]) => el('div', {}, el('dt', { textContent: name }), el('dd', { textContent: value }))));

  fill('mc-actions', [kind, mc.backups?.running], () => [
    kind === 'off' && button(t('Starten'), () => run('minecraft/action', { name: 'start' }, t('Minecraft startet, das dauert etwa eine Minute.')), 'go'),
    el('a', { className: kind === 'off' ? 'button' : 'button go', href: '/minecraft', textContent: t('Karte, Chat und mehr') }),
    kind === 'on' && button(t('Backup jetzt'), () => run('minecraft/backup', {}, t('Das Backup läuft.')), '', { disabled: !mc.backups || mc.backups.running }),
    kind === 'on' && button(t('Neu starten'), () => confirm('Minecraft', t`Minecraft neu starten? Im Moment: ${players()}. Wer spielt, fliegt kurz raus.`, t('Ja, neu starten'), 'minecraft/action', { name: 'restart' })),
    kind === 'on' && button(t('Stoppen'), () => confirm('Minecraft', t`Minecraft stoppen? Im Moment: ${players()}. Die Welt wird vorher gespeichert.`, t('Ja, stoppen'), 'minecraft/action', { name: 'stop' })),
  ]);
}

function renderAds() {
  const { ads } = home;
  if (ads.setup || ads.error) {
    state('ads', ads.setup ? 'off' : 'bad', ads.setup ? t('Nicht verbunden') : t('Keine Verbindung'));
    set($('ads-number'), '');
    set($('ads-text'), ads.setup ? NOT_CONNECTED.ads : t(ads.error));
    return fill('ads-actions', 0, () => []);
  }
  state('ads', ads.on ? 'on' : 'busy', ads.on ? t('An') : paused() ? t`Pause, noch ${left()}` : t('Ausgeschaltet'));
  set($('ads-number'), `${ads.queries ? Math.round(ads.blocked / ads.queries * 100) : 0} %`);
  set($('ads-text'), t`geblockt, ${number(ads.blocked)} von ${number(ads.queries)} Anfragen`);
  fill('ads-actions', ads.on, () => [
    ads.on ? button(t('10 Minuten aus'), () => run('home/protection', { on: false }, t('Der Werbeblocker macht 10 Minuten Pause.')))
      : button(t('Wieder einschalten'), () => run('home/protection', { on: true }, t('Der Werbeblocker ist wieder an.')), 'go'),
    button(t('Seite sperren'), () => show('sites')),
  ]);
}

function renderComputer() {
  const { pc } = home;
  if (pc.error) return state('pc', 'bad', t('Unklar'));
  const facts = [
    [t('Arbeit'), `${Math.round(pc.cpuPercent)} %`, pc.cpuPercent / 100],
    [t('Arbeitsspeicher'), t`${gigabytes(pc.memory)} von ${gigabytes(pc.memoryTotal)} GB`, pc.memory / pc.memoryTotal],
    [t('Festplatte'), t`${gigabytes(pc.diskFree)} GB frei`, 1 - pc.diskFree / pc.diskTotal],
  ];
  state('pc', diskLow() ? 'bad' : 'on', diskLow() ? t('Fast voll') : t('Alles gut'));
  fill('pc-facts', facts, () => facts.map(([name, value, part]) => el('div', { className: part > .9 ? 'fact full' : 'fact' }, el('b', { textContent: name }), el('span', { textContent: value }), el('progress', { max: 1, value: part, ariaLabel: name }))));
  if (pulse.length < 2) return;
  const line = pulse.map((value, i) => `${i ? 'L' : 'M'}${(i * 100 / (pulse.length - 1)).toFixed(2)} ${(29 - value * .28).toFixed(2)}`).join('');
  $('pulse').querySelector('.stroke').setAttribute('d', line);
  $('pulse').querySelector('.area').setAttribute('d', `${line}V30H0Z`);
}

// Eigene einfache Zeichen statt Logos aus dem Internet. Unbekannte Programme bekommen ihren Anfangsbuchstaben.
const ICONS = {
  adguardhome: ['#1f7a4d', 'M15 3 26 7v9c0 6-5 10-11 12C9 26 4 22 4 16V7zM9 15l5 5 8-9'],
  'nginx-proxy-manager': ['#b5602a', 'M15 3v25M8 6h15l4 4-4 4H8zM22 16H7l-4 4 4 4h15z'],
  vaultwarden: ['#3867b8', 'M7 14h16v13H7zM10 14V9a5 5 0 0 1 10 0v5M15 19v4'],
  portainer: ['#1d7fa8', 'M3 17h11v9H3zM16 17h11v9H16zM9 5h12v9H9z'],
};
const COLORS = ['#a8446b', '#7650b0', '#2f7d7a', '#a3622a', '#4a6fb5', '#6d7f2c', '#a34a3c'];
function icon({ kind, name }) {
  const [color, path] = ICONS[kind] ?? [COLORS[[...name].reduce((n, c) => n + c.codePointAt(0), 0) % COLORS.length]];
  const box = el('span', { className: 'icon', ariaHidden: 'true', textContent: path ? '' : name[0] });
  box.style.background = color;
  if (path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), line = document.createElementNS(svg.namespaceURI, 'path');
    for (const [key, value] of Object.entries({ viewBox: '0 0 30 30', fill: 'none', stroke: '#fff', 'stroke-width': 2.4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })) svg.setAttribute(key, value);
    line.setAttribute('d', path);
    svg.append(line);
    box.append(svg);
  }
  return box;
}

function tile(app) {
  const { program, addresses, name, role } = app;
  const link = addresses.find((a) => a.on);
  const up = program ? program.running : !!link;
  const hint = program?.sick ? t('Hat ein Problem') : !up ? t('Aus') : role ?? link?.domains[0] ?? t('Läuft');
  const inside = [icon(app), el('span', {}, el('b', { textContent: name }), el('small', { className: program?.sick ? 'bad' : '', textContent: hint }))];
  const dot = el('i', { className: 'dot', role: 'img', ariaLabel: program?.sick ? t('Problem') : up ? t('Läuft') : t('Aus') });
  dot.dataset.state = program?.sick ? 'bad' : up ? 'on' : 'off';
  // Läuft es und hat es eine Adresse, öffnet ein Tipp das Programm. Sonst zeigt er, was man tun kann.
  const main = up && link ? el('a', { className: 'main', href: `${link.https ? 'https' : 'http'}://${link.domains[0]}`, target: '_blank', rel: 'noreferrer' }, ...inside, dot)
    : el('button', { type: 'button', className: 'main', onclick: () => show(app.key) }, ...inside, dot);
  return el('div', { className: up ? 'tile' : 'tile off' }, main, button('⋯', () => show(app.key), 'more', { ariaLabel: t`${name} verwalten` }));
}

function renderApps() {
  const { apps, hidden } = merged();
  fill('tiles', apps, () => apps.map(tile));
  $('new-address').hidden = !Array.isArray(home.addresses);
  set($('hidden'), [hidden.length && t`Im Hintergrund: ${hidden.join(', ')}.`, home.addresses.setup && NOT_CONNECTED.addresses].filter(Boolean).join(' '));
}

function problems() {
  return [
    lost,
    ...(mc.error ? [`Minecraft: ${mc.error}`] : mc.problems.map(t)),
    ...[home.programs, home.ads, home.addresses].filter(({ error }) => error).map(({ error }) => t(error)),
    !home.pc.error && diskLow() && t`Es sind nur noch ${gigabytes(home.pc.diskFree)} GB frei. Lösche alte Backups oder vergrößere die Festplatte.`,
    ...merged().apps.filter((a) => a.program?.sick).map((a) => t`${a.name} hat ein Problem. Ein Neustart hilft oft.`),
  ].filter(Boolean);
}

function render() {
  if (!home) return;
  const list = problems(), now = new Date(), hour = now.getHours();
  set($('title'), list.length ? list.length === 1 ? t('Ein Problem') : t`${list.length} Probleme` : t('Alles in Ordnung'));
  set($('sub'), `${hour < 5 || hour >= 22 ? t('Gute Nacht') : hour < 11 ? t('Guten Morgen') : hour < 18 ? t('Guten Tag') : t('Guten Abend')}, ${now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}`);
  set($('clock'), now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }));
  $('problems').hidden = !list.length;
  fill('problems', list, () => list.map(text));
  renderMinecraft();
  renderAds();
  renderComputer();
  renderApps();
}

// Fenster für alles, was eine Eingabe oder eine Rückfrage braucht
function appBody({ name, program, addresses }) {
  const act = (action, done) => run('home/program', { name: program.name, action }, done);
  const can = (action) => program?.can.includes(action);
  return [
    program && text(program.sick ? t('Hat ein Problem. Ein Neustart hilft oft.') : program.running ? t('Läuft.') : t('Ist aus. Daten sind noch da.')),
    can('start') && button(t('Starten'), () => act('start', t`${name} startet.`), 'go'),
    (can('restart') || can('stop')) && el('div', { className: can('stop') ? 'pair' : '' },
      can('restart') && button(t('Neu starten'), () => confirm(name, t`${name} neu starten? Es ist dann kurz nicht erreichbar.`, t('Ja, neu starten'), 'home/program', { name: program.name, action: 'restart' })),
      can('stop') && button(t('Stoppen'), () => confirm(name, t`${name} stoppen? Es bleibt aus, bis du es wieder startest. Daten werden nicht gelöscht.`, t('Ja, stoppen'), 'home/program', { name: program.name, action: 'stop' }))),
    addresses.length && el('ul', {}, ...addresses.map((a) => el('li', {}, el('div', {}, a.domains.join(', '), el('small', { textContent: t`${a.on ? t('An') : t('Aus')}, führt zu ${a.target}` })),
      a.on ? button(t('Ausschalten'), () => confirm(name, t`${a.domains[0]} ausschalten? Die Adresse geht dann nicht mehr, bis du sie hier wieder einschaltest.`, t('Ja, ausschalten'), 'home/address', { id: a.id, on: false }))
        : button(t('Einschalten'), () => run('home/address', { id: a.id, on: true }, t`${a.domains[0]} ist wieder an.`), 'go')))),
  ];
}
const plain = { autocapitalize: 'off', autocomplete: 'off', spellcheck: false, required: true };
const BODIES = {
  sites() {
    if (!home.ads.sites) return [text(home.ads.error ? t(home.ads.error) : NOT_CONNECTED.ads)];
    const input = el('input', { ...plain, name: 'domain', placeholder: t('beispiel.de'), inputMode: 'url' });
    const rule = (name) => run('home/site', { domain: input.value, rule: name }, name === 'block' ? t('Die Seite ist gesperrt.') : t('Die Seite ist freigegeben.'));
    const form = el('form', { onsubmit: (e) => { e.preventDefault(); rule('block'); } }, el('label', {}, t('Adresse der Seite'), input),
      el('div', { className: 'pair' }, button(t('Sperren'), null, 'go', { type: 'submit' }), button(t('Freigeben'), () => { if (form.reportValidity()) rule('allow'); })));
    return [form, home.ads.sites.length && el('ul', {}, ...home.ads.sites.map((s) => el('li', {}, el('div', {}, s.domain, el('small', { textContent: s.allowed ? t('Freigegeben') : t('Gesperrt') })),
      button(t('Entfernen'), () => run('home/site', { domain: s.domain, rule: 'none' }, t`Die Regel für ${s.domain} ist weg.`), '', { ariaLabel: t`Regel für ${s.domain} entfernen` }))))];
  },
  address() {
    const field = (label, props) => el('label', {}, label, el('input', { ...plain, ...props }));
    const form = el('form', {
      onsubmit(e) {
        e.preventDefault();
        const { domain, host, port } = Object.fromEntries(new FormData(form));
        run('home/newaddress', { domain, host: host.trim(), port: Number(port) }, t`${domain} ist angelegt.`);
      },
    }, field('Name', { name: 'domain', placeholder: t('fotos.home.arpa') }),
    el('div', { className: 'pair target' }, field(t('Führt zu (IP)'), { name: 'host', placeholder: '192.168.1.20' }), field('Port', { name: 'port', type: 'number', min: 1, max: 65535, placeholder: '8080' })),
    button(t('Anlegen'), null, 'go', { type: 'submit' }));
    return [form];
  },
};
const TITLES = { sites: t('Seite sperren oder freigeben'), address: t('Neue Adresse') };

function sheet(force) {
  if (!open) return;
  const app = merged().apps.find((a) => a.key === open);
  if (!ask && !BODIES[open] && !app) return $('sheet').close();
  const now = JSON.stringify([open, ask?.question, app ?? (open === 'sites' && home.ads.sites)]);
  if (!force && (now === shown || [...$('body').querySelectorAll('input')].some((i) => i.value))) return;
  shown = now;
  const items = () => [...$('body').querySelectorAll('button, input')];
  const at = items().indexOf(document.activeElement);
  $('name').textContent = ask?.title ?? TITLES[open] ?? app.name;
  $('body').replaceChildren(...(ask
    ? [text(ask.question), button(ask.yes, () => run(ask.path, ask.body, t('Erledigt.'), true), 'stop'), button(t('Abbrechen'), () => $('sheet').close())]
    : BODIES[open]?.() ?? appBody(app)).filter(Boolean));
  if (at >= 0) (items()[at] ?? $('close')).focus();
}
function show(id) {
  open = id;
  ask = null;
  say('');
  sheet(true);
  if (open && !$('sheet').open) $('sheet').showModal();
}
function confirm(title, question, yes, path, body) {
  ask = { title, question, yes, path, body };
  open = 'ask';
  say('');
  sheet(true);
  if (!$('sheet').open) $('sheet').showModal();
}
function say(message, bad = false) {
  clearTimeout(sayTimer);
  $('say').className = bad ? 'bad' : '';
  // Ein offenes Fenster verdeckt alles darunter, deshalb steht die Meldung dann darin.
  ($('sheet').open ? $('sheet') : document.body).append($('say'));
  $('say').textContent = message;
  if (message && !working) sayTimer = setTimeout(say, bad ? 12_000 : 5000, '');
}

// Eine Aktion auslösen, danach den echten Stand neu holen.
async function run(path, body, done, close) {
  if (working) return;
  working = true;
  say(t('Einen Moment …'));
  let failed;
  try {
    await api(path, body);
  } catch (err) {
    failed = err.message;
  }
  await load();
  working = false;
  if (!home) return say('');
  render();
  if (close && !failed) $('sheet').close();
  else sheet(!failed);
  say(failed ?? done, !!failed);
}

async function load() {
  clearTimeout(timer);
  try {
    const [h, m] = await Promise.all([api('home/status'), api('minecraft/status').catch((err) => ({ error: err.message, players: [], problems: [] }))]);
    home = h;
    mc = m;
    pausedUntil = Date.now() + (h.ads.pausedMs ?? 0);
    if (!h.pc.error) pulse.push(h.pc.cpuPercent);
    if (pulse.length > PULSE) pulse.shift();
    lost = '';
  } catch (err) {
    // Abgemeldet: Die Anmeldung steht schon da.
    if ($('home').hidden) return;
    lost = err.message;
    if (!home) { set($('title'), t('Keine Verbindung')); set($('sub'), lost); }
  }
  clearTimeout(timer);
  if (!$('home').hidden) timer = setTimeout(poll, POLL_MS);
}
async function poll() {
  if (working) { timer = setTimeout(poll, POLL_MS); return; }
  await load();
  if (working || !home) return;
  render();
  sheet();
}

function showLogin() {
  clearTimeout(timer);
  $('sheet').close();
  home = open = null;
  $('home').hidden = true;
  $('login').hidden = false;
  const form = $('login-form');
  $('login-title').textContent = needsSetup ? t('Panel einrichten') : t('Mein Homelab');
  $('login-hint').hidden = $('code-field').hidden = !needsSetup;
  $('name-field').hidden = needsSetup;
  form.code.required = needsSetup;
  form.password.autocomplete = needsSetup ? 'new-password' : 'current-password';
  $('login-button').textContent = needsSetup ? t('Passwort festlegen') : t('Anmelden');
  if (!isSecureContext) {
    $('login-button').disabled = true;
    $('login-error').textContent = t('Bitte öffne das Panel über https://, sonst ginge dein Passwort unverschlüsselt durchs Netz.');
  }
}

$('login-form').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target;
  $('login-error').textContent = '';
  $('login-button').disabled = true;
  try {
    await api(needsSetup ? 'setup' : 'login', { code: form.code.value, name: form.elements.name.value, password: form.password.value });
    location.reload();
  } catch (err) {
    $('login-error').textContent = err.message;
    $('login-button').disabled = false;
  }
};
$('logout').onclick = () => api('logout', {}).then(() => location.reload(), (err) => say(err.message, true));
$('new-address').onclick = () => show('address');
$('close').onclick = () => $('sheet').close();
$('sheet').onclick = (event) => { if (event.target === $('sheet')) $('sheet').close(); };
$('sheet').onclose = () => {
  // Wurde inzwischen schon das nächste Fenster geöffnet, gehört der Zustand dem.
  if ($('sheet').open) return;
  open = ask = null;
  document.body.append($('say'));
};
setInterval(() => { if (paused()) renderAds(); }, 1000);

let session;
while (!session) {
  try {
    session = await api('session');
  } catch (err) {
    say(err.message, true);
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}
needsSetup = session.needsSetup;
if (session.rights) location.replace('/minecraft');
else if (session.loggedIn) {
  $('home').hidden = false;
  poll();
} else showLogin();
