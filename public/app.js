import { chatEvent } from './chat.js';
import { ITEM_IDS, ITEM_LABELS, itemCanvas, itemLabel } from './items.js';
import { createMapView, PLACE_COLORS } from './map.js';
import { blockHeading, createScene, faceCanvas, iconCanvas, paintGround, podiumCanvas } from './scene.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 5000;
const WORLD_MS = 30_000;
const RANKING_MS = 60_000;
// So lange nach dem Verbinden kommen noch alte Zeilen aus dem Log.
const REPLAY_MS = 2500;
const MAX_FOUND = 60;
const MAX_CHAT = 300;
const MAX_LINES = 1000;
const HISTORY_MS = 10 * 60_000;

// light: 0 = Nacht, 0.5 = Dämmerung, 1 = Tag
const STATES = {
  online: { label: 'Online', word: 'ONLINE', light: 1 },
  starting: { label: 'Startet …', word: 'STARTET', light: .5 },
  offline: { label: 'Gestoppt', word: 'GESTOPPT', light: 0 },
  unknown: { label: 'Nicht erreichbar', word: 'UNKLAR', light: .2 },
};
const ACTIONS = {
  start: { label: 'Wird gestartet …', word: 'STARTET', light: .5 },
  restart: { label: 'Wird neu gestartet …', word: 'NEUSTART', light: .5, title: 'Server neu starten?', yes: 'Neu starten' },
  stop: { label: 'Wird gestoppt …', word: 'STOPPT', light: .35, title: 'Server stoppen?', yes: 'Stoppen' },
};
// Schritte beim Zurückspielen und Zurücksetzen
const STEPS = {
  backup: 'Backup wird gemacht …', check: 'Backup wird geprüft …', unpack: 'Welt wird ausgepackt …', stop: 'Server stoppt …',
  swap: 'Welt wird getauscht …', start: 'Server startet …', undo: 'Alter Stand kommt zurück …',
};
const COUNTDOWNS = { restart: 'Neustart in', stop: 'Stoppt in' };
const PLAYER_RIGHTS = { 'whitelist-add': 'whitelist', 'whitelist-remove': 'whitelist', op: 'op', deop: 'op', kick: 'kick', ban: 'kick', pardon: 'kick' };
const PLAYER_ACTIONS = {
  'whitelist-add': { label: 'Auf die Whitelist' },
  'whitelist-remove': { label: 'Von der Whitelist nehmen', confirm: 'Der Spieler kann dann nicht mehr beitreten.' },
  op: { label: 'Op geben', confirm: 'Ops dürfen im Spiel alle Befehle benutzen. Gib das nur Leuten, denen du vertraust.' },
  deop: { label: 'Op nehmen' },
  kick: { label: 'Kicken', confirm: 'Der Spieler wird getrennt, kann aber sofort wieder beitreten.' },
  ban: { label: 'Sperren', confirm: 'Der Spieler wird getrennt und kann nicht mehr beitreten, bis du ihn entsperrst.', danger: true },
  pardon: { label: 'Entsperren' },
};

let needsSetup = false;
// Rechte dieses Kontos, null beim Besitzer: der darf alles.
let rights = null;
const can = (...ids) => !rights || ids.some((id) => rights.includes(id));
let pollTimer;
let logSource;
let status;
let world = null;
let worldAsked = 0;
let countdownEnd = 0;
const scene = createScene($('scene'), $('tags'), (name) => openControl(name));

async function request(path, options) {
  const res = await fetch(`/api/${path}`, options).catch(() => { throw new Error('Das Panel antwortet nicht. Es wird automatisch weiter versucht.'); });
  if (res.status === 401 && path.includes('/')) showLogin();
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Fehler ${res.status}`);
  return res;
}
const api = async (path, body) => (await request(path, body && {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})).json();

function showLogin() {
  clearTimeout(pollTimer);
  logSource?.close();
  $('panel').hidden = true;
  $('login').hidden = false;
  $('login-title').textContent = needsSetup ? 'Panel einrichten' : 'Anmelden';
  $('login-button').textContent = needsSetup ? 'Passwort festlegen' : 'Anmelden';
  $('login-hint').hidden = $('code-field').hidden = !needsSetup;
  $('name-field').hidden = needsSetup;
  scene({ word: needsSetup ? 'EINRICHTEN' : 'ANMELDEN', light: .5, busy: false, grass: false, players: [], form: $('login-form') });
  $('login-form').code.required = needsSetup;
  $('login-form').password.autocomplete = needsSetup ? 'new-password' : 'current-password';
  if (!isSecureContext) {
    $('login-button').disabled = true;
    $('login-error').textContent = 'Bitte öffne das Panel über https://, sonst ginge dein Passwort unverschlüsselt durchs Netz.';
  }
}

function showPanel() {
  $('login').hidden = true;
  $('panel').hidden = false;
  scene({ word: 'MOMENT', busy: true, form: null });
  for (const node of document.querySelectorAll('[data-right]')) node.classList.toggle('denied', !can(...node.dataset.right.split(' ')));
  poll();
  if (can('console', 'chat')) openLog();
  if (can('control', 'world')) loadCatalog();
  if (!rights) loadAccounts();
}

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = $('login-button'), label = button.textContent;
  $('login-error').textContent = '';
  button.disabled = true;
  button.textContent = 'Einen Moment …';
  try {
    await api(needsSetup ? 'setup' : 'login', { code: form.code.value, name: form.elements.name.value, password: form.password.value });
    // Neu laden statt umschalten: Nach einem Panel-Update wäre hier sonst noch die alte Oberfläche offen.
    location.reload();
  } catch (err) {
    $('login-error').textContent = err.message;
    button.disabled = false;
    button.textContent = label;
  }
});

$('logout').addEventListener('click', async () => {
  try {
    await api('logout', {});
    showLogin();
  } catch (err) {
    showProblems([err.message]);
  }
});

async function poll() {
  clearTimeout(pollTimer);
  try {
    const [next, now] = await Promise.all([api('minecraft/status'), rights && api('session')]);
    // Der Besitzer hat die Rechte dieses Kontos geändert.
    if (now?.rights && String(now.rights) !== String(rights)) return location.reload();
    status = next;
    render();
  } catch (err) {
    showProblems([err.message]);
  }
  if (!$('panel').hidden) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(poll, POLL_MS);
  }
}

function showProblems(list) {
  $('problems').hidden = !list.length;
  // Nur bei Änderung schreiben, sonst liest ein Screenreader es alle 5 Sekunden vor.
  if ($('problems').textContent !== list.join('\n')) $('problems').textContent = list.join('\n');
}

const megabytes = (bytes) => `${(bytes / 2 ** 20).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
const gigabytes = (bytes) => (bytes / 2 ** 30).toLocaleString('de-DE', { maximumFractionDigits: 1 });

function duration(since) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(since)) / 60000));
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
  return days ? `${days} T ${hours} Std` : hours ? `${hours} Std${minutes % 60 ? ` ${minutes % 60} Min` : ''}` : `${minutes} Min`;
}

function render() {
  const { state, busy, game, stats, startedAt, problems } = status;
  const { label, word, light } = status.job ? { label: STEPS[status.job.step], word: 'UMBAU', light: .35 } : busy ? ACTIONS[busy] : STATES[state];
  const working = Boolean(busy) || state === 'starting';
  showProblems(problems);
  // Solange der Server läuft, zeigt der Himmel die Uhrzeit und das Wetter im Spiel.
  if (state !== 'online' || busy) scene({ ticks: null, weather: 'clear' });
  scene({ word, light, busy: working, grass: word === 'ONLINE', players: status.players });
  if ($('state').textContent !== label) $('state').textContent = label;
  $('state').dataset.state = busy ? 'busy' : state;
  $('working').hidden = !working;
  $('uptime').textContent = startedAt && !busy ? `seit ${duration(startedAt)}` : '';
  $('motd').textContent = game ? [game.motd, `Version ${game.version}`].filter(Boolean).join(' · ') : '';

  $('count').textContent = game ? `${game.online} von ${game.max} online` : !can('whitelist', 'kick', 'op') ? '' : 'Verwalten geht, sobald der Server läuft.';
  samples.push({ time: Date.now(), cpu: stats?.cpuPercent, ram: stats?.memory, ramLimit: stats?.memoryLimit });
  while (samples[0].time < Date.now() - HISTORY_MS) samples.shift();
  for (const draw of charts) draw();
  renderPlayers();
  renderBackups();
  renderSchedule();
  renderCountdown();

  const running = state === 'online' || state === 'starting';
  for (const button of document.querySelectorAll('[data-action]')) {
    button.disabled = Boolean(busy);
    button.hidden = state === 'unknown' || Boolean(status.countdown) || (button.dataset.action === 'start') === running;
  }
  for (const button of document.querySelectorAll('[data-command], #player-form button, #message-form button')) button.disabled = state !== 'online';
  $('world').disabled = state !== 'online';
  if (state !== 'online') worldAsked = 0;
  else if (can('world') && Date.now() - worldAsked > WORLD_MS) loadWorld();
  renderWorld();
  renderTick();
  renderEvents();
  loadMap();
  if (Date.now() - rankingAsked > RANKING_MS) loadRanking();
  for (const button of document.querySelectorAll('#settings-save, [data-reset], #reset-player button, #backups button, #old-worlds button')) button.disabled = !ready();
  // Nach jedem Start, Stopp oder Reset kann sich hier etwas geändert haben.
  if (changed($('settings'), [state, busy])) {
    if (can('settings')) loadSettings();
    if (can('reset')) loadResets();
    if (entry?.entries) openPath(here, $('files-result').textContent);
  }
}

// Nichts läuft gerade, das sich mit einem Reset in die Quere käme.
const ready = () => !status.busy && !status.countdown && !status.backups?.running && ['online', 'offline'].includes(status.state);

// Verlauf der letzten Minuten, nur aus den Abfragen dieser offenen Seite.
const samples = [];

function createChart(id, name) {
  const chart = { cpu: { max: () => [10, 25, 50, 100].find((step) => step >= Math.max(...samples.map((s) => s.cpu ?? 0))) ?? 100, text: (v) => `${Math.round(v)} %` },
    ram: { max: () => samples.findLast((s) => s.ramLimit)?.ramLimit ?? 1, text: (v) => `${gigabytes(v)} GB` } }[id];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  const [grid, area, line, cursor] = ['grid', 'area', 'line', 'cursor'].map((className) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('class', className);
    svg.append(path);
    return path;
  });
  grid.setAttribute('d', 'M0 50H100');
  const value = element('b', '–'), when = element('small', '');
  const reading = element('p', '', 'reading'), plot = element('div', '', 'plot'), axis = element('p', '', 'axis');
  const top = element('span', '', 'top'), dot = element('i', ''), empty = element('em', '');
  reading.append(element('span', name), value);
  axis.append(element('span', 'vor 10 Min'), when, element('span', 'jetzt'));
  plot.append(svg, top, dot, empty);
  $(id).append(reading, plot, axis);
  plot.tabIndex = 0;
  plot.setAttribute('role', 'slider');
  plot.setAttribute('aria-label', `Verlauf ${name}, mit den Pfeiltasten ablesen`);
  plot.setAttribute('aria-valuemin', 0);
  let picked = null;

  function draw() {
    const now = Date.now(), max = chart.max(), known = samples.filter((s) => s[id] !== undefined);
    const x = (s) => 100 - (now - s.time) / HISTORY_MS * 100, y = (s) => 98 - Math.min(1, s[id] / max) * 92;
    if (!known.includes(picked)) picked = null;
    // Lücken (Server aus) bleiben Lücken.
    const runs = samples.reduce((list, s) => { if (s[id] === undefined) list.push([]); else list.at(-1).push(s); return list; }, [[]]).filter((run) => run.length);
    const path = (run) => run.map((s, i) => `${i ? 'L' : 'M'}${x(s).toFixed(2)} ${y(s).toFixed(2)}`).join('');
    line.setAttribute('d', runs.map(path).join(''));
    area.setAttribute('d', runs.map((run) => `${path(run)}V100H${x(run[0]).toFixed(2)}Z`).join(''));
    cursor.setAttribute('d', picked ? `M${x(picked)} 0V100` : '');
    const running = samples.at(-1)?.[id] !== undefined;
    const point = picked ?? (running ? samples.at(-1) : null);
    dot.hidden = !point;
    if (point) { dot.style.left = `${x(point)}%`; dot.style.top = `${y(point)}%`; }
    value.textContent = point ? chart.text(point[id]) : '–';
    if (id === 'ram' && point) value.append(element('small', ` von ${gigabytes(point.ramLimit)} GB`));
    when.textContent = picked ? `${new Date(picked.time).toLocaleTimeString('de-DE')} Uhr` : '';
    top.textContent = known.length ? chart.text(max) : '';
    empty.textContent = known.length > 1 ? '' : running ? 'Verlauf sammelt sich …' : 'Keine Werte, der Server läuft nicht.';
    plot.setAttribute('aria-valuemax', Math.max(0, known.length - 1));
    plot.setAttribute('aria-valuenow', Math.max(0, known.indexOf(point)));
    plot.setAttribute('aria-valuetext', point ? `${value.textContent} ${when.textContent}` : 'keine Werte');
  }
  plot.addEventListener('pointermove', (event) => {
    const { left, width } = plot.getBoundingClientRect();
    const time = Date.now() - (1 - (event.clientX - left) / width) * HISTORY_MS;
    picked = samples.filter((s) => s[id] !== undefined).reduce((best, s) => !best || Math.abs(s.time - time) < Math.abs(best.time - time) ? s : best, null);
    draw();
  });
  for (const type of ['pointerleave', 'blur']) plot.addEventListener(type, () => { picked = null; draw(); });
  plot.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const known = samples.filter((s) => s[id] !== undefined);
    picked = known[Math.min(known.length - 1, Math.max(0, (picked ? known.indexOf(picked) : known.length - 1) + step))] ?? null;
    draw();
  });
  return draw;
}
const charts = [createChart('cpu', 'Prozessor'), createChart('ram', 'Arbeitsspeicher')];

function element(tag, text, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

// Baut die Liste nur bei Änderungen neu, sonst geht alle 5 Sekunden der Fokus verloren.
function changed(node, data) {
  const key = JSON.stringify(data);
  if (node.dataset.key === key) return false;
  node.dataset.key = key;
  return true;
}

function renderPlayers() {
  const { players: online, whitelist, ops, banned } = status;
  const running = status.state === 'online';
  if (!changed($('players'), [online, whitelist, ops, banned, running])) return;
  const open = new Set([...$('players').querySelectorAll('details[open]')].map((row) => row.dataset.name));
  const names = [...new Set([...online, ...[...whitelist, ...ops, ...banned].sort((a, b) => a.localeCompare(b))])];
  $('no-players').hidden = names.length > 0;
  $('players').replaceChildren(...names.map((name) => {
    const actions = element('div', '', 'actions');
    const offered = [
      whitelist.includes(name) ? 'whitelist-remove' : 'whitelist-add',
      ops.includes(name) ? 'deop' : 'op',
      ...(online.includes(name) ? ['kick'] : []),
      banned.includes(name) ? 'pardon' : 'ban',
    ].filter((action) => can(PLAYER_RIGHTS[action]));
    const plain = !offered.length && !can('control', 'inventory');
    const row = element(plain ? 'div' : 'details', '', `${plain ? 'row ' : ''}${online.includes(name) ? '' : 'away'}`);
    row.dataset.name = name;
    row.open = open.has(name);
    const summary = element(plain ? 'div' : 'summary', ''), who = element('div', '', 'who');
    who.append(element('b', name));
    who.append(online.includes(name) ? element('span', 'Online', 'online') : element('span', 'Nicht da'));
    if (ops.includes(name)) who.append(element('span', 'Op'));
    if (banned.includes(name)) who.append(element('span', 'Gesperrt', 'ban'));
    else if (!whitelist.includes(name)) who.append(element('span', 'Nicht auf der Whitelist'));
    summary.append(faceCanvas(name), who);
    if (plain) {
      row.append(summary);
      return row;
    }
    if (can('control', 'inventory')) {
      const control = online.includes(name) && can('control') ? element('button', 'Steuern', 'primary') : element('button', 'Inventar ansehen');
      control.addEventListener('click', () => openControl(name));
      actions.append(control);
    }
    for (const action of offered) {
      const button = element('button', PLAYER_ACTIONS[action].label, PLAYER_ACTIONS[action].danger ? 'danger' : '');
      button.disabled = !running;
      button.addEventListener('click', () => playerAction(name, action));
      actions.append(button);
    }
    row.append(summary, actions);
    return row;
  }));
}

async function playerAction(name, action) {
  const { label, confirm } = PLAYER_ACTIONS[action];
  if (confirm && !await confirmAction(`${name}: ${label}?`, confirm, label)) return;
  try {
    $('player-result').textContent = (await api('minecraft/player', { name, action })).answer;
    poll();
    return true;
  } catch (err) {
    $('player-result').textContent = err.message;
  }
}

$('player-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  if (await playerAction(form.player.value, 'whitelist-add')) form.reset();
});

function renderBackups() {
  const { backups, state } = status;
  $('backup').disabled = !backups || backups.running || state !== 'online';
  $('backup').textContent = backups?.running ? 'Backup läuft …' : 'Backup jetzt';
  $('backup-working').hidden = !backups?.running;
  $('last-backup').textContent = backups?.files.length ? `Letztes Backup vor ${duration(backups.files[0].time)}` : '';
  $('no-backups').hidden = !backups || backups.files.length > 0;
  if (!changed($('backups'), backups)) return;
  $('backups').replaceChildren(...(backups?.files ?? []).map(({ name, size, time }, index) => {
    const item = document.createElement('li');
    item.append(
      element('span', new Date(time).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })),
      element('span', megabytes(size), 'muted'),
    );
    if (!index && backups.running) return item;
    const link = element('a', 'Laden', 'button');
    link.href = `/api/minecraft/download?file=${encodeURIComponent(name)}`;
    link.download = name;
    const when = item.firstChild.textContent, back = element('button', 'Zurückspielen');
    link.setAttribute('aria-label', `Backup vom ${when} herunterladen`);
    back.setAttribute('aria-label', `Backup vom ${when} zurückspielen`);
    back.disabled = !ready();
    back.addEventListener('click', () => reset('Backup zurückspielen?', `Die Welt wird wieder so wie am ${when}. Alles, was danach gebaut wurde, ist dann weg.`, 'Zurückspielen', { kind: 'restore', file: name }));
    // Im Backup stehen auch Passwörter, deshalb lädt es nur der Besitzer herunter.
    if (!rights) item.append(link);
    if (can('reset')) item.append(back);
    return item;
  }));
}

$('backup').addEventListener('click', async () => {
  try {
    await api('minecraft/backup', {});
    poll();
  } catch (err) {
    showProblems([err.message]);
  }
});

// Mit "delay" fragt der Dialog auch, wann es losgehen soll. Mit "word" muss man dieses Wort eintippen.
function confirmAction(title, text, yes, delay, word) {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  $('confirm-delay').hidden = delay === undefined;
  $('delay').value = delay ?? 0;
  $('confirm-typed').hidden = !word;
  $('confirm-word').textContent = word ?? '';
  $('confirm-input').value = '';
  $('confirm-yes').disabled = Boolean(word);
  const dialog = $('confirm');
  dialog.returnValue = '';
  dialog.showModal();
  if (word) $('confirm-input').focus();
  return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true }));
}

const typedRight = () => $('confirm-input').value.trim().toLowerCase() === $('confirm-word').textContent.toLowerCase();
$('confirm-input').addEventListener('input', () => { $('confirm-yes').disabled = !typedRight(); });
// Enter würde sonst auf „Abbrechen“ drücken, die erste Taste.
$('confirm-input').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  $('confirm-yes').click();
});

// Zurückspielen und Zurücksetzen
async function reset(title, text, word, body) {
  const online = status.state === 'online' && status.players.length ? `Gerade online: ${status.players.join(', ')}. Alle werden getrennt. ` : '';
  if (!await confirmAction(title, `${online}${text} Vorher wird ein Backup gemacht.`, title.replace('?', ''), undefined, word)) return false;
  $('reset-result').textContent = '';
  try {
    await api('minecraft/reset', { ...body, confirm: $('confirm-input').value });
    scrollTo({ top: 0 });
  } catch (err) {
    $('reset-result').textContent = err.message;
    showProblems([err.message]);
    return false;
  }
  poll();
  return true;
}
const RESETS = {
  nether: ['Nether zurücksetzen?', 'Alles, was im Nether gebaut wurde, verschwindet, auch Portale auf der Nether-Seite. Wer gerade dort ist, sollte vorher nach Hause gehen.', 'Nether'],
  end: ['Ende zurücksetzen?', 'Alles, was im Ende gebaut wurde, verschwindet. Wer gerade dort ist, sollte vorher nach Hause gehen.', 'Ende'],
  world: ['Neue Welt anfangen?', 'Alle Bauten, Inventare, Erfolge, Spielregeln und die Orte auf der Karte fangen von vorn an. Whitelist und Ops bleiben.', 'Neue Welt'],
};
for (const button of document.querySelectorAll('[data-reset]')) {
  button.addEventListener('click', () => reset(...RESETS[button.dataset.reset], { kind: button.dataset.reset }));
}
$('reset-player').addEventListener('submit', (event) => {
  event.preventDefault();
  const player = event.target.player.value;
  reset(`${player} zurücksetzen?`, `${player} verliert Inventar, Endertruhe, Level, Erfolge und Statistik und fängt am Startpunkt an. Bauten bleiben.`, player, { kind: 'player', player });
});

const OLD = { nether: 'Nether', end: 'Ende', world: 'Welt vor „Neue Welt“', player: 'Spieler', restore: 'Welt vor dem Zurückspielen', upload: 'Welt vor dem Hochladen' };
function renderOld(list) {
  $('old-worlds').hidden = !list.length;
  $('old-worlds').querySelector('ul').replaceChildren(...list.map(({ name, kind, time, size }) => {
    const row = element('li', ''), text = element('span', OLD[kind]), remove = element('button', 'Löschen', 'danger');
    text.append(element('small', `${new Date(time).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}, ${megabytes(size)}`));
    remove.disabled = !ready();
    remove.addEventListener('click', async () => {
      if (!await confirmAction(`„${OLD[kind]}“ löschen?`, 'Diese alte Kopie wird endgültig gelöscht. Die jetzige Welt und die Backups bleiben.', 'Löschen', undefined, 'Löschen')) return;
      try {
        renderOld(await api('minecraft/old', { name, confirm: $('confirm-input').value }));
      } catch (err) {
        $('reset-result').textContent = err.message;
      }
    });
    row.append(text, remove);
    return row;
  }));
}

async function loadResets() {
  try {
    const [old, saves] = await Promise.all([api('minecraft/old'), api('minecraft/saves')]);
    renderOld(old);
    $('reset-player').hidden = !saves.length;
    if (changed($('reset-player'), saves)) $('reset-player').player.replaceChildren(...saves.map((name) => new Option(name, name)));
  } catch (err) {
    $('reset-result').textContent = err.message;
  }
}

// Server-Einstellungen
let settings = [];
const settingValue = ({ id, toggle, min }) => {
  const input = $('settings-form').elements[id];
  return toggle ? input.checked : min === undefined ? input.value.trim() : Number(input.value);
};
function settingRow({ id, label, hint, env, min, max, text, empty, options, toggle, fixed, value }) {
  const row = element('label', '', toggle ? 'switch' : 'setting'), name = element('span', label), input = document.createElement(options ? 'select' : 'input');
  if (options) input.append(...options.map((option) => new Option(MODES[option], option)));
  else if (toggle) Object.assign(input, { type: 'checkbox', checked: value });
  else if (text) Object.assign(input, { type: 'text', maxLength: text, required: !empty, autocomplete: 'off' });
  else Object.assign(input, { type: 'number', min, max, required: true });
  if (toggle) input.setAttribute('role', 'switch');
  else input.value = value ?? '';
  input.name = id;
  input.disabled = Boolean(fixed);
  if (fixed || hint) name.append(element('small', fixed ? `Steht im Minecraft-Stack unter ${fixed}.` : hint));
  row.append(...(toggle ? [input, name] : [name, input]));
  return row;
}
function renderSettings() {
  $('settings').replaceChildren(...settings.map(settingRow));
  $('settings-locked').hidden = !settings.some(({ fixed }) => fixed);
}
async function loadSettings() {
  // Nicht überschreiben, was gerade eingetippt wird.
  if (settings.some((setting) => !setting.fixed && settingValue(setting) !== (setting.value ?? ''))) return;
  try {
    settings = await api('minecraft/settings');
    renderSettings();
    $('settings-save').hidden = false;
  } catch (err) {
    $('settings-save').hidden = !settings.length;
    $('settings-result').textContent = err.message;
  }
}
$('settings-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(settings.filter((setting) => !setting.fixed && settingValue(setting) !== (setting.value ?? '')).map((setting) => [setting.id, settingValue(setting)]));
  try {
    settings = await api('minecraft/settings', { values });
    renderSettings();
    $('settings-result').textContent = status.state === 'offline' ? 'Gespeichert. Gilt ab dem nächsten Start.' : 'Gespeichert. Gilt, sobald du den Server neu startest.';
  } catch (err) {
    $('settings-result').textContent = err.message;
  }
});

for (const button of document.querySelectorAll('[data-action]')) {
  button.disabled = true;
  button.addEventListener('click', async () => {
    const name = button.dataset.action;
    const { title, yes } = ACTIONS[name];
    const online = status.players.length ? `Gerade online: ${status.players.join(', ')}. Alle werden getrennt. ` : '';
    const backup = status.backups?.running ? 'Gerade läuft ein Backup, das dabei kaputtgehen kann. ' : '';
    if (title && !await confirmAction(title, `${online}${backup}Die Welt wird vorher gespeichert.`, yes, status.state === 'online' && status.players.length ? 60 : 0)) return;
    try {
      await api('minecraft/action', { name, delay: title ? Number($('delay').value) : 0 });
      poll();
    } catch (err) {
      showProblems([err.message]);
    }
  });
}

$('cancel').addEventListener('click', async () => {
  try {
    await api('minecraft/cancel', {});
    poll();
  } catch (err) {
    showProblems([err.message]);
  }
});

function renderCountdown() {
  const { countdown } = status;
  countdownEnd = countdown ? Date.now() + countdown.left : 0;
  $('countdown').hidden = $('cancel').hidden = !countdown;
  drawCountdown();
}

function drawCountdown() {
  if (!countdownEnd) return;
  const left = Math.max(0, Math.ceil((countdownEnd - Date.now()) / 1000));
  $('countdown').textContent = `${COUNTDOWNS[status.countdown.name]} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}
setInterval(drawCountdown, 1000);

function renderSchedule() {
  const { enabled, time, next, timeZone } = status.schedule;
  // Nur bei Änderung, sonst überschreibt die Abfrage, was gerade eingetippt wird.
  if (!changed($('schedule-form'), [enabled, time, next])) return;
  $('schedule-form').enabled.checked = enabled;
  $('schedule-form').time.value = time;
  $('schedule-result').textContent = enabled ? `Nächster Neustart: ${new Date(next).toLocaleString('de-DE', { timeZone, weekday: 'long', hour: '2-digit', minute: '2-digit' })} Uhr` : 'Ausgeschaltet.';
}

$('schedule-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    await api('minecraft/schedule', { enabled: form.enabled.checked, time: form.time.value });
    poll();
  } catch (err) {
    $('schedule-result').textContent = err.message;
  }
});
$('schedule-form').enabled.addEventListener('change', () => $('schedule-form').requestSubmit());

// Konten
async function loadAccounts() {
  try {
    renderAccounts(await api('accounts'));
  } catch (err) {
    $('account-result').textContent = err.message;
  }
}
async function changeAccount(change, text) {
  try {
    renderAccounts(await api('accounts', change));
    $('account-result').textContent = text;
    return true;
  } catch (err) {
    $('account-result').textContent = err.message;
    // Schalter wieder so zeigen, wie es wirklich ist.
    $('accounts').dataset.key = '';
    loadAccounts();
  }
}
function accountRow(list, { name, rights: own }, open) {
  const row = element('details', '', 'fold'), summary = element('summary', name), body = element('div', '');
  row.dataset.name = name;
  row.open = open;
  summary.append(element('small', `${own.length} von ${list.length} Rechten`));
  const set = (next) => changeAccount({ name, rights: next }, `Gespeichert für ${name}.`);
  const rightRow = ({ id, label, hint }) => {
    const line = element('label', '', 'switch'), input = document.createElement('input'), text = element('span', label);
    Object.assign(input, { type: 'checkbox', checked: own.includes(id) });
    input.setAttribute('role', 'switch');
    input.dataset.id = id;
    input.addEventListener('change', () => set([...body.querySelectorAll('[role=switch]:checked')].map((node) => node.dataset.id)));
    if (hint) text.append(element('small', hint));
    line.append(input, text);
    return line;
  };
  const all = element('button', 'Alles an'), none = element('button', 'Alles aus'), quick = element('div', '', 'actions');
  all.addEventListener('click', async () => {
    if (await confirmAction(`${name} alles erlauben?`, `Dann kann ${name} auch Dateien und die Welt löschen und sich im Spiel Op geben.`, 'Alles erlauben')) set(list.map(({ id }) => id));
  });
  none.addEventListener('click', () => set([]));
  quick.append(all, none);
  const form = element('form', '', 'command'), password = document.createElement('input');
  Object.assign(password, { placeholder: 'Neues Passwort', minLength: 12, required: true, autocomplete: 'off', spellcheck: false });
  password.setAttribute('aria-label', `Neues Passwort für ${name}`);
  form.append(password, element('button', 'Ändern'));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (await changeAccount({ name, password: password.value }, `Neues Passwort für ${name} gespeichert. Das Konto muss sich neu anmelden.`)) password.value = '';
  });
  const remove = element('button', 'Konto löschen', 'danger'), end = element('div', '', 'actions');
  remove.addEventListener('click', async () => {
    if (await confirmAction(`Konto „${name}“ löschen?`, 'Wer damit angemeldet ist, fliegt sofort raus.', 'Löschen')) changeAccount({ remove: name }, `${name} ist gelöscht.`);
  });
  end.append(remove);
  body.append(quick, ...list.filter(({ danger }) => !danger).map(rightRow), element('h3', 'Vorsicht, damit geht viel kaputt'), ...list.filter(({ danger }) => danger).map(rightRow), form, end);
  row.append(summary, body);
  return row;
}
function renderAccounts({ rights: list, accounts }) {
  const box = $('accounts');
  if (!changed(box, accounts)) return;
  const open = new Set([...box.querySelectorAll('details[open]')].map((row) => row.dataset.name)), at = document.activeElement?.dataset.id;
  const known = [...box.children].map((row) => row.dataset.name);
  const focused = document.activeElement?.closest?.('#accounts details')?.dataset.name;
  // Ein gerade angelegtes Konto gleich aufklappen.
  box.replaceChildren(...accounts.map((account) => accountRow(list, account, open.has(account.name) || Boolean(fresh && !known.includes(account.name)))));
  if (at && focused) [...box.children].find((row) => row.dataset.name === focused)?.querySelector(`[data-id=${at}]`)?.focus();
}
let fresh = false;
$('account-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target, name = form.elements.name.value.trim();
  fresh = true;
  if (await changeAccount({ create: true, name, password: form.elements.password.value, rights: ['start', 'stop', 'map'] }, `${name} ist angelegt. Stell oben ein, was das Konto darf.`)) form.reset();
  fresh = false;
});

function ruleRow({ id, label, hint, min, max }) {
  const row = element('label', '', 'switch'), input = document.createElement('input'), text = element('span', label);
  input.dataset.rule = id;
  if (min === undefined) {
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.addEventListener('change', () => changeWorld({ set: 'rule', value: id, on: input.checked }, `${label}: ${input.checked ? 'an' : 'aus'}.`));
  } else {
    Object.assign(input, { type: 'number', min, max, required: true });
    input.addEventListener('change', () => { if (input.reportValidity()) changeWorld({ set: 'rule', value: id, number: Number(input.value) }, `${label}: ${input.value}.`); });
  }
  if (hint) text.append(element('small', hint));
  row.append(input, text);
  return row;
}

$('rule-search').addEventListener('input', () => {
  const wanted = $('rule-search').value.trim().toLowerCase();
  for (const row of $('rules').querySelectorAll('.switch')) row.classList.toggle('filtered', !`${row.textContent} ${row.firstChild.dataset.rule}`.toLowerCase().includes(wanted));
});
$('reset-rules').addEventListener('click', async () => {
  if (await confirmAction('Alle Spielregeln zurücksetzen?', 'Jede Regel bekommt wieder den Wert, den eine neue Welt hat. An der Welt selbst ändert sich nichts.', 'Zurücksetzen')) changeWorld({ set: 'reset-rules' }, 'Alle Spielregeln stehen wieder auf Standard.');
});

async function loadCatalog() {
  if ($('rules').childElementCount) return;
  try {
    const { effects, rules } = await api('minecraft/catalog');
    $('effects').replaceChildren(...effects.map(([id, label]) => new Option(label, id)));
    $('rules').replaceChildren(...rules.map(([group, list]) => {
      const box = element('div', '', 'rule-group');
      box.append(element('h3', group), ...list.map(ruleRow));
      return box;
    }));
    renderWorld();
  } catch (err) {
    showProblems([err.message]);
  }
}

async function loadWorld() {
  worldAsked = Date.now();
  try {
    world = await api('minecraft/world');
    renderWorld();
  } catch { /* Der Status meldet RCON-Probleme schon selbst. */ }
}

function renderWorld() {
  const now = $('world').disabled ? null : world;
  if (now && !status.busy) scene({ ticks: now.time, weather: now.weather, flows: status.players.length > 0 && !now.rules.advance_time });
  const clock = (now?.time ?? 0) + 6000;
  $('world-time').textContent = now?.time == null ? '' : `Tag ${Math.floor(now.time / 24_000) + 1}, ${Math.floor(clock / 1000) % 24}:${String(Math.floor(clock % 1000 * .06)).padStart(2, '0')} Uhr`;
  for (const button of document.querySelectorAll('[data-set=difficulty]')) button.setAttribute('aria-pressed', now?.difficulty === button.dataset.value);
  for (const input of document.querySelectorAll('[data-rule]')) {
    const value = now?.rules[input.dataset.rule];
    if (input.type === 'checkbox') input.checked = Boolean(value);
    else if (input !== document.activeElement) input.value = value ?? '';
    // Regeln, die diese Minecraft-Version nicht kennt, gar nicht erst anbieten.
    input.parentElement.hidden = now?.rules[input.dataset.rule] === null;
  }
}

async function changeWorld(change, done) {
  $('world-result').textContent = 'Einen Moment …';
  try {
    world = await api('minecraft/world', change);
    worldAsked = Date.now();
    $('world-result').textContent = done;
  } catch (err) {
    $('world-result').textContent = err.message;
  }
  renderWorld();
}
for (const button of document.querySelectorAll('[data-set]')) {
  button.addEventListener('click', () => changeWorld({ set: button.dataset.set, value: button.dataset.value }, `${button.textContent} ist eingestellt.`));
}

// Karte
let mapData = { regions: {}, players: [], places: [], event: null };
let selection = null;
const map = createMapView($('map'), { onPick: (next) => { selection = next; renderSide(); } });

async function loadMap() {
  if (!can('map', 'places')) return;
  // Verborgene Karte (anderer Reiter) nicht abfragen, außer beim ersten Mal wegen der Orte.
  if (mapData.loaded && (!map.visible() || document.hidden)) return;
  try {
    mapData = { ...await api('minecraft/map'), loaded: true };
    map.update(mapData);
    $('map-empty').hidden = Boolean(mapData.regions[map.dimension()]?.length);
    renderSide();
    renderRaceGoals();
  } catch (err) {
    showProblems([err.message]);
  }
}

function setDimension(dimension, spot) {
  map.show(dimension, spot);
  for (const button of document.querySelectorAll('[data-dimension]')) button.setAttribute('aria-pressed', button.dataset.dimension === dimension);
  $('map-empty').hidden = Boolean(mapData.regions[dimension]?.length);
}

function showOnMap({ dimension, x, z }) {
  showTab('map');
  setDimension(dimension, { x, z });
  selection = null;
  renderSide();
  map.mark({ x, z });
  document.querySelector('[data-area=map]').scrollIntoView();
}
for (const button of document.querySelectorAll('[data-dimension]')) {
  button.addEventListener('click', () => { setDimension(button.dataset.dimension); selection = null; renderSide(); });
}
$('zoom-in').addEventListener('click', () => map.zoom(1.6));
$('zoom-out').addEventListener('click', () => map.zoom(1 / 1.6));
$('map-home').append(iconCanvas('target'));
$('map-home').addEventListener('click', map.home);

async function changePlaces(change, result) {
  try {
    mapData.places = await api('minecraft/places', change);
    selection = null;
    map.update(mapData);
    renderSide();
    renderRaceGoals();
  } catch (err) {
    result.textContent = err.message;
  }
}

// Formular: einen Spieler, der online ist, an die ausgewählte Stelle bringen
function bringForm(online, action, result) {
  const form = element('form', ''), row = element('div', '', 'command'), select = document.createElement('select');
  select.setAttribute('aria-label', 'Welchen Spieler hinbringen');
  select.append(...online.map((name) => new Option(name, name)));
  row.append(select, element('button', 'Hinbringen', 'primary'));
  form.append(element('h3', 'Spieler hierher bringen'), row);
  form.hidden = !online.length;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    result.className = 'result error';
    result.textContent = 'Einen Moment …';
    try {
      await api('minecraft/control', { name: select.value, ...action });
      result.className = 'result';
      result.textContent = `${select.value} ist jetzt dort.`;
      loadMap();
    } catch (err) {
      result.textContent = err.message;
    }
  });
  return form;
}

function saveForm(where, result) {
  const form = element('form', ''), name = document.createElement('input'), colors = element('div', '', 'colors');
  Object.assign(name, { name: 'name', placeholder: 'Name, z. B. Basis', maxLength: 30, required: true, autocomplete: 'off' });
  name.setAttribute('aria-label', 'Name des Ortes');
  colors.setAttribute('role', 'radiogroup');
  colors.setAttribute('aria-label', 'Farbe');
  colors.append(...PLACE_COLORS.map((color, index) => {
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'color', value: index, checked: !index });
    input.style.setProperty('--color', color);
    input.setAttribute('aria-label', `Farbe ${index + 1}`);
    return input;
  }));
  form.append(element('h3', 'Als Ort speichern'), name, colors, element('button', 'Ort speichern', 'primary'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    changePlaces({ add: { name: name.value, color: Number(new FormData(form).get('color')), ...where } }, result);
  });
  return form;
}

function placeList() {
  const list = element('ul', '');
  list.append(...mapData.places.map((place) => {
    const row = element('li', ''), button = element('button', '', 'place-row'), text = element('span', place.name);
    text.append(element('small', `${DIMENSIONS[place.dimension]}, X ${place.x}, Z ${place.z}`));
    button.style.setProperty('--color', PLACE_COLORS[place.color]);
    button.append(element('i', ''), text);
    button.addEventListener('click', () => { setDimension(place.dimension, place); selection = { place }; renderSide(); });
    row.append(button);
    return row;
  }));
  return list;
}

// Neben der Karte: Liste der Orte, oder was gerade ausgewählt ist
function renderSide() {
  const side = $('map-side'), online = status?.state === 'online' ? status.players : [];
  if (selection?.player && !online.includes(selection.player)) selection = null;
  const { spot, place, player } = selection ?? {};
  if (!changed(side, [selection, online, mapData.places])) return;
  map.mark(spot ?? null);
  const result = element('p', '', 'result error'), actions = element('div', '', 'actions'), back = element('button', 'Zurück');
  result.setAttribute('role', 'alert');
  back.addEventListener('click', () => { selection = null; renderSide(); });
  actions.append(back);

  const saving = (where) => can('places') ? [saveForm(where, result)] : [], bringing = (action) => can('control') ? [bringForm(online, action, result)] : [];
  if (spot) {
    side.replaceChildren(element('p', `X ${spot.x}, Z ${spot.z}`, 'title'), ...saving(spot), ...bringing({ action: 'spot', ...spot }), result, actions);
  } else if (place) {
    const remove = element('button', 'Ort löschen', 'danger');
    remove.addEventListener('click', async () => {
      if (await confirmAction(`„${place.name}“ löschen?`, 'Nur der Eintrag auf der Karte verschwindet, in der Welt ändert sich nichts.', 'Löschen')) changePlaces({ remove: place.id }, result);
    });
    if (can('places')) actions.append(remove);
    side.replaceChildren(element('p', place.name, 'title'), element('p', `${DIMENSIONS[place.dimension]}, X ${place.x}, Y ${place.y}, Z ${place.z}`, 'muted'), ...bringing({ action: 'place', value: place.id }), result, actions);
  } else if (player) {
    const open = element('button', can('control') ? 'Steuern' : 'Inventar ansehen', 'primary'), title = element('p', '', 'title');
    title.append(faceCanvas(player), player);
    open.addEventListener('click', () => openControl(player));
    if (can('control', 'inventory')) actions.prepend(open);
    side.replaceChildren(title, actions, ...saving({ player }), result);
  } else {
    side.replaceChildren(
      element('p', 'Orte', 'title'),
      mapData.places.length ? placeList() : element('p', 'Noch keine Orte gespeichert.', 'muted'),
      !can('places', 'control') ? '' : element('p', 'Tippe auf die Karte, um einen Ort zu speichern oder jemanden hinzubringen.', 'muted'),
    );
  }
}

// Fenster zum Steuern eines Spielers, für Abwesende nur mit dem Inventar
let controlled;
function openControl(name) {
  if (!can('control', 'inventory')) return;
  controlled = name;
  const others = status.players.filter((player) => player !== name);
  $('control-name').replaceChildren(faceCanvas(name), name);
  $('control-result').textContent = '';
  $('online-only').hidden = !can('control') || !status.players.includes(name) || status.state !== 'online';
  const fill = (kind, options) => {
    const form = document.querySelector(`form[data-control=${kind}]`);
    form.hidden = !options.length;
    form.value.replaceChildren(...options);
  };
  fill('teleport', others.map((player) => new Option(`Zu ${player}`, player)));
  fill('place', mapData.places.map((place) => new Option(place.name, place.id)));
  $('inventory').replaceChildren(element('p', 'Inventar wird geladen …', 'muted'));
  if (!$('control').open) $('control').showModal();
  loadInventory(name);
}

const DIMENSIONS = { overworld: 'Oberwelt', the_nether: 'Nether', the_end: 'Ende' };
const MODES = { survival: 'Überleben', creative: 'Kreativ', adventure: 'Abenteuer', spectator: 'Zuschauer' };
const ENCHANTMENTS = {
  sharpness: 'Schärfe', smite: 'Bann', bane_of_arthropods: 'Nemesis der Gliederfüßer', knockback: 'Rückstoß', fire_aspect: 'Verbrennung', looting: 'Plünderung', sweeping_edge: 'Schwungkraft', efficiency: 'Effizienz', silk_touch: 'Behutsamkeit',
  fortune: 'Glück', unbreaking: 'Haltbarkeit', mending: 'Reparatur', protection: 'Schutz', fire_protection: 'Feuerschutz', blast_protection: 'Explosionsschutz', projectile_protection: 'Schusssicher', feather_falling: 'Federfall', thorns: 'Dornen',
  respiration: 'Atmung', aqua_affinity: 'Wasseraffinität', depth_strider: 'Wasserläufer', frost_walker: 'Eisläufer', soul_speed: 'Seelenläufer', swift_sneak: 'Huschen', power: 'Stärke', punch: 'Schlag', flame: 'Flamme', infinity: 'Unendlichkeit',
  multishot: 'Mehrfachschuss', piercing: 'Durchschuss', quick_charge: 'Schnellladen', loyalty: 'Treue', impaling: 'Harpune', riptide: 'Sog', channeling: 'Entladung', luck_of_the_sea: 'Glück des Meeres', lure: 'Köder',
  binding_curse: 'Fluch der Bindung', vanishing_curse: 'Fluch des Verschwindens', density: 'Dichte', breach: 'Durchbruch', wind_burst: 'Windstoß',
};
const describe = ({ id, count, name, damage, enchantments = [] }) => [
  `${count > 1 ? `${count} × ` : ''}${name ? `„${name}“ (${itemLabel(id)})` : itemLabel(id)}`,
  ...enchantments.map(([key, level]) => `${ENCHANTMENTS[key] ?? key} ${level}`),
  ...(damage ? [`${damage} Mal benutzt`] : []),
].join(', ');

async function loadInventory(name) {
  const box = $('inventory');
  let data;
  try {
    data = await api('minecraft/inspect', { name });
  } catch (err) {
    if (controlled === name) box.replaceChildren(element('p', err.message, 'empty'));
    return;
  }
  if (controlled !== name) return;
  const detail = element('p', 'Tippe auf ein Item, um mehr zu sehen.', 'muted item-detail');
  detail.setAttribute('role', 'status');
  const slot = (item, label, active) => {
    if (!item) return element('div', '', active ? 'slot active' : 'slot');
    const button = element('button', '', `slot${active ? ' active' : ''}${item.enchantments ? ' magic' : ''}`);
    button.type = 'button';
    button.setAttribute('aria-label', `${label}: ${describe(item)}`);
    button.append(itemCanvas(item.id));
    if (item.count > 1) button.append(element('span', item.count));
    for (const type of ['click', 'pointerenter', 'focus']) button.addEventListener(type, () => { detail.textContent = describe(item); });
    return button;
  };
  const grid = (from, to, source) => {
    const node = element('div', '', 'slots');
    for (let i = from; i <= to; i++) node.append(slot(source[i], `Platz ${i + 1}`, source === data.inventory && i === data.selected));
    return node;
  };
  const meter = (value, kind, label) => {
    const node = element('div', '', `meter ${kind}`);
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', `${label}: ${(Math.ceil(value) / 2).toLocaleString('de-DE')} von 10`);
    for (let i = 0; i < 10; i++) node.append(element('i', '', value >= i * 2 + 2 ? 'full' : value > i * 2 ? 'half' : ''));
    return node;
  };
  const [x, y, z] = data.position;
  const place = element('button', 'Auf der Karte zeigen');
  place.addEventListener('click', () => { $('control').close(); showOnMap({ dimension: data.dimension, x, z }); });
  const gear = element('div', '', 'slots gear');
  gear.append(...[['head', 'Kopf'], ['chest', 'Brust'], ['legs', 'Beine'], ['feet', 'Füße'], ['offhand', 'Zweite Hand']].map(([key, label]) => slot(data.equipment[key], label)));
  const meters = element('div', '', 'meters');
  meters.append(meter(data.health, 'hearts', 'Leben'), meter(data.food, 'hunger', 'Hunger'));
  const facts = element('p', `${data.online ? '' : 'Zuletzt: '}${DIMENSIONS[data.dimension] ?? data.dimension}, X ${x}, Y ${y}, Z ${z} · Level ${data.level}${MODES[data.gamemode] ? ` · ${MODES[data.gamemode]}` : ''}`);
  const ender = element('details', '', 'fold'), chest = element('div', '');
  chest.append(grid(0, 26, data.ender));
  ender.append(element('summary', 'Endertruhe'), chest);
  box.replaceChildren(meters, facts, gear, grid(9, 35, data.inventory), grid(0, 8, data.inventory), detail, ender, place);
}

// Item-Auswahl mit Suche
let item = 'diamond';
function pickItem(id) {
  item = id;
  $('item-picked').replaceChildren(itemCanvas(id), itemLabel(id));
  for (const button of $('items').children) button.setAttribute('aria-pressed', button.dataset.item === id);
}
const searchable = ITEM_IDS.map((id) => ({ id, label: itemLabel(id).toLowerCase(), words: id.replaceAll('_', ' ') }));
function findItems() {
  const wanted = $('item-search').value.trim().toLowerCase(), parts = wanted.split(/\s+/);
  // Treffer am Wortanfang zuerst, dann kurze Namen
  const rank = ({ label, words }) => (label.startsWith(wanted) || words.startsWith(wanted) ? 0 : 100) + label.length;
  const found = !wanted ? Object.keys(ITEM_LABELS) : searchable
    .filter(({ label, words }) => parts.every((part) => label.includes(part) || words.includes(part)))
    .sort((a, b) => rank(a) - rank(b)).slice(0, MAX_FOUND).map(({ id }) => id);
  $('items').replaceChildren(...found.map((id) => {
    const button = element('button', itemLabel(id));
    button.type = 'button';
    button.dataset.item = id;
    button.prepend(itemCanvas(id));
    button.addEventListener('click', () => pickItem(id));
    return button;
  }));
  if (!found.length) $('items').append(element('p', 'Nichts gefunden. Deutsche und englische Namen gehen beide.', 'muted'));
  $('items').scrollTop = 0;
  pickItem(wanted && found.length ? found[0] : item);
}
$('item-search').addEventListener('input', findItems);
// Enter in der Suche soll auswählen, nicht gleich verschenken.
$('item-search').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  document.querySelector('form[data-control=give]').count.focus();
});
findItems();

$('control-close').addEventListener('click', () => $('control').close());

async function control(options, done) {
  const result = $('control-result');
  result.className = 'result';
  result.textContent = 'Einen Moment …';
  try {
    await api('minecraft/control', { name: controlled, ...options });
    result.textContent = done;
    loadInventory(controlled);
  } catch (err) {
    result.className = 'result error';
    result.textContent = err.message;
  }
}
for (const button of document.querySelectorAll('button[data-control]')) {
  button.addEventListener('click', () => control({ action: button.dataset.control, value: button.dataset.value }, `${button.textContent}: erledigt.`));
}
for (const form of document.querySelectorAll('form[data-control]')) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const { count, duration, value } = form, give = form.dataset.control === 'give';
    const label = give ? itemLabel(item) : value.selectedOptions[0].textContent;
    control({ action: form.dataset.control, value: give ? item : value.value, count: count && Number(count.value), duration: duration?.value }, `${count ? `${count.value} × ` : ''}${label}: erledigt.`);
  });
}

// Bestenliste
const RANKINGS = {
  time: { label: 'Spielzeit', text: (v) => v < 3600 ? `${Math.round(v / 60)} Min` : `${Math.round(v / 3600).toLocaleString('de-DE')} Std` },
  kills: { label: 'Monster', text: (v) => v.toLocaleString('de-DE') },
  diamonds: { label: 'Diamanten', text: (v) => v.toLocaleString('de-DE') },
  distance: { label: 'Gelaufen', text: (v) => v < 1000 ? `${Math.round(v)} m` : `${(v / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km` },
  blocks: { label: 'Abgebaut', text: (v) => v.toLocaleString('de-DE') },
  deaths: { label: 'Tode', text: (v) => v.toLocaleString('de-DE') },
};
let ranking = [], rankingKind = 'time', rankingAsked = 0;
for (const [kind, { label }] of Object.entries(RANKINGS)) {
  const button = element('button', label);
  button.setAttribute('aria-pressed', kind === rankingKind);
  button.addEventListener('click', () => {
    rankingKind = kind;
    for (const other of $('ranking-kind').children) other.setAttribute('aria-pressed', other === button);
    renderRanking();
  });
  $('ranking-kind').append(button);
}

async function loadRanking() {
  rankingAsked = Date.now();
  try {
    ranking = await api('minecraft/stats');
    renderRanking();
  } catch (err) {
    showProblems([err.message]);
  }
}

function renderRanking() {
  const { text } = RANKINGS[rankingKind], box = $('ranking');
  const sorted = ranking.toSorted((a, b) => b[rankingKind] - a[rankingKind] || a.name.localeCompare(b.name));
  if (!changed(box, [rankingKind, sorted])) return;
  if (!sorted.length) return box.replaceChildren(element('p', 'Sobald jemand gespielt hat, steht hier das Treppchen.', 'empty'));
  const names = element('div', '', 'podium-names');
  // Reihenfolge wie auf dem Treppchen
  for (const place of [1, 0, 2]) {
    const entry = sorted[place], cell = element('p', '');
    if (entry) cell.append(element('span', `${place + 1}. Platz`, 'sr'), element('b', entry.name), element('span', text(entry[rankingKind])));
    names.append(cell);
  }
  const rest = element('ol', ''), best = sorted[0][rankingKind] || 1;
  rest.start = 4;
  rest.append(...sorted.slice(3).map((entry) => {
    const row = element('li', ''), bar = element('i', '');
    bar.style.width = `${entry[rankingKind] / best * 100}%`;
    row.append(faceCanvas(entry.name), element('b', entry.name), element('span', text(entry[rankingKind])), bar);
    return row;
  }));
  box.replaceChildren(podiumCanvas(sorted.slice(0, 3).map(({ name }) => name)), names, ...(sorted.length > 3 ? [rest] : []));
}

// Events
const EVENTS = { treasure: 'Schatzsuche läuft', race: 'Wettrennen läuft' };
const raceGoal = $('race-goal').querySelector('select');
async function sendEvent(name) {
  $('event-result').textContent = '';
  try {
    await api('minecraft/event', { name, ...(name === 'race' && { place: raceGoal.value }) });
    if (name !== 'cancel') scene.react({ kind: 'fireworks' });
  } catch (err) {
    $('event-result').textContent = err.message;
  }
  poll();
}
for (const button of document.querySelectorAll('[data-event]')) {
  button.prepend(itemCanvas(button.dataset.icon));
  button.addEventListener('click', () => { button.disabled = true; sendEvent(button.dataset.event); });
}
$('event-cancel').addEventListener('click', () => sendEvent('cancel'));

function renderEvents() {
  const { event, players, state } = status, possible = state === 'online' && players.length > 0 && !event;
  for (const button of document.querySelectorAll('[data-event]')) button.disabled = !possible || (button.dataset.event === 'race' && !mapData.places.length);
  const text = event ? `${EVENTS[event.name]}, noch ${Math.ceil(event.left / 60_000)} Min` : state === 'online' && !players.length ? 'Geht, sobald jemand online ist.' : '';
  if ($('event-state').textContent !== text) $('event-state').textContent = text;
  $('event-cancel').hidden = !event;
}

function renderRaceGoals() {
  if (!changed(raceGoal, mapData.places)) return;
  const before = raceGoal.value;
  raceGoal.replaceChildren(...(mapData.places.length ? mapData.places.map((place) => new Option(place.name, place.id)) : [new Option('Speichere zuerst einen Ort auf der Karte', '')]));
  if (mapData.places.some((place) => place.id === before)) raceGoal.value = before;
  renderEvents();
}

function renderTick() {
  const { tickMs } = status;
  // Ab 50 ms je Tick schafft der Server seine 20 Ticks pro Sekunde nicht mehr.
  const [load, word] = tickMs < 35 ? ['good', 'flüssig'] : tickMs < 50 ? ['warn', 'knapp'] : ['bad', 'ruckelt'];
  const text = tickMs === null ? '' : `Spieltempo: ${word} (${tickMs.toLocaleString('de-DE')} von 50 ms je Tick)`;
  if ($('tick').textContent !== text) $('tick').textContent = text;
  $('tick').dataset.load = load;
}

// Logs
const MAX_FOUND_LINES = 2000;
let logLines = [];
const logPath = () => `minecraft/logfile?file=${encodeURIComponent($('log-file').value)}`;
function renderLogFile() {
  const wanted = $('log-search').value.trim().toLowerCase(), box = $('log-old');
  const found = logLines.filter((line) => line.toLowerCase().includes(wanted));
  box.replaceChildren(...found.slice(-MAX_FOUND_LINES).map((line) => logLine(line)));
  box.scrollTop = box.scrollHeight;
  const count = `${found.length.toLocaleString('de-DE')} ${wanted ? 'Treffer' : 'Zeilen'}`;
  $('log-result').textContent = found.length > MAX_FOUND_LINES ? `${count}, hier stehen die letzten ${MAX_FOUND_LINES.toLocaleString('de-DE')}.` : `${count}.`;
}
async function loadLogFile() {
  const file = $('log-file').value;
  if (!file) return;
  $('log-result').textContent = 'Einen Moment …';
  $('log-download').href = `/api/${logPath()}`;
  $('log-download').download = file.replace(/\.gz$/, '');
  $('log-download').hidden = false;
  try {
    const text = await (await request(logPath())).text();
    if (file !== $('log-file').value) return;
    // Die Verbindungen des Panels selbst stehen alle paar Sekunden im Log und stören nur.
    logLines = text.split(/\r?\n/).filter((line) => line && !RCON_NOISE.test(line));
    renderLogFile();
  } catch (err) {
    logLines = [];
    $('log-old').replaceChildren();
    $('log-result').textContent = err.message;
  }
}
async function loadLogFiles() {
  try {
    const before = $('log-file').value, list = await api('minecraft/logfiles');
    $('log-file').replaceChildren(...list.map(({ name, size, time }) => new Option(`${name} (${new Date(time).toLocaleDateString('de-DE')}, ${Math.ceil(size / 1024).toLocaleString('de-DE')} KB)`, name)));
    if (list.some(({ name }) => name === before)) $('log-file').value = before;
    if (!list.length) $('log-result').textContent = 'Noch keine Logs da.';
    loadLogFile();
  } catch (err) {
    $('log-result').textContent = err.message;
  }
}
$('log-file').addEventListener('change', loadLogFile);
$('log-search').addEventListener('input', renderLogFile);

// Dateien
const editor = $('editor').querySelector('textarea');
let here = '', entry = null;
const inside = (folder, name) => folder ? `${folder}/${name}` : name;
const parent = (path) => path.split('/').slice(0, -1).join('/');
const fileUrl = (path, time) => `minecraft/file?path=${encodeURIComponent(path)}${time === undefined ? '' : `&time=${time}`}`;
// Das Textfeld macht aus jedem Zeilenende ein \n.
const unsaved = () => Boolean(entry?.editable) && editor.value !== entry.text.replace(/\r\n?/g, '\n');
const leaveFile = async () => !unsaved() || confirmAction('Änderungen verwerfen?', 'Du hast diese Datei geändert, aber noch nicht gespeichert.', 'Verwerfen');
addEventListener('beforeunload', (event) => { if (unsaved()) event.preventDefault(); });

async function openPath(path, done = '') {
  try {
    entry = await api('minecraft/files', { path });
    here = path;
    renderEntry();
    $('files-result').textContent = done;
  } catch (err) {
    $('files-result').textContent = err.message;
  }
}
function renderEntry() {
  const { entries, locked, free, text, note, editable } = entry, names = here ? here.split('/') : [];
  $('crumbs').replaceChildren(...['Server', ...names].map((name, index) => {
    const button = element('button', name), path = names.slice(0, index).join('/');
    if (index === names.length) button.setAttribute('aria-current', 'location');
    button.addEventListener('click', async () => { if (await leaveFile()) openPath(path); });
    return button;
  }));
  if (entries) $('files-free').textContent = `${gigabytes(free)} GB frei`;
  $('files-note').textContent = [locked, note].filter(Boolean).join(' ');
  $('folder').hidden = !entries;
  $('folder-tools').hidden = Boolean(locked);
  $('world-upload').hidden = Boolean(here);
  $('remove-all').hidden = !entries?.some(removable);
  $('editor').hidden = Boolean(entries);
  $('entry-tools').hidden = !here || Boolean(locked);
  $('entry-tools').open = false;
  $('rename-form').elements.name.value = names.at(-1) ?? '';
  if (entries) {
    $('entries').replaceChildren(...entries.map((item) => {
      const { name, folder, size, time, locked: fixed } = item;
      const row = element('li', ''), button = element('button', '');
      button.append(iconCanvas(folder ? 'files' : 'logs'), element('b', name), element('small', folder ? 'Ordner' : `${size < 1024 ? `${size} Byte` : size < 2 ** 20 ? `${Math.ceil(size / 1024)} KB` : megabytes(size)}, ${new Date(time).toLocaleDateString('de-DE')}`));
      button.addEventListener('click', () => openPath(inside(here, name)));
      row.append(button);
      if (!fixed || (!here && (name === 'world' || name.startsWith('vorher-')))) {
        const remove = element('button', 'Löschen', 'danger');
        remove.setAttribute('aria-label', `„${name}“ löschen`);
        remove.addEventListener('click', () => removeEntry(item));
        row.append(remove);
      }
      return row;
    }));
    if (!entries.length) $('entries').append(element('li', 'Dieser Ordner ist leer.', 'empty'));
    return;
  }
  editor.hidden = text === null;
  editor.value = text ?? '';
  editor.readOnly = !editable;
  editor.scrollTop = 0;
  $('file-save').hidden = !editable;
  $('file-download').href = `/api/${fileUrl(here)}`;
  $('file-download').download = names.at(-1);
}
const sendFile = (path, time, body) => request(fileUrl(path, time), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body });

$('editor').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('file-save').disabled = true;
  try {
    const text = entry.text.includes('\r\n') ? editor.value.replaceAll('\n', '\r\n') : editor.value;
    await sendFile(here, entry.time, text);
    const scroll = editor.scrollTop;
    await openPath(here, 'Gespeichert. Die Fassung davor liegt daneben mit der Endung „.vorher“. Der Server übernimmt die meisten Änderungen erst nach einem Neustart.');
    editor.scrollTop = scroll;
  } catch (err) {
    $('files-result').textContent = err.message;
  }
  $('file-save').disabled = false;
});
$('upload').addEventListener('click', () => $('upload-file').click());
$('upload-file').addEventListener('change', async () => {
  const folder = here, known = entry.entries, files = [...$('upload-file').files], failed = [];
  $('upload-file').value = '';
  $('upload').disabled = true;
  let sent = 0;
  for (const file of files) {
    const old = known.find(({ name }) => name === file.name);
    if (old && !await confirmAction(`„${file.name}“ ersetzen?`, 'Die Datei gibt es hier schon. Die alte bleibt daneben mit der Endung „.vorher“.', 'Ersetzen')) continue;
    $('files-result').textContent = `${file.name} wird hochgeladen …`;
    try {
      await sendFile(inside(folder, file.name), old?.time, file);
      sent++;
    } catch (err) {
      failed.push(`${file.name}: ${err.message}`);
    }
  }
  $('upload').disabled = false;
  const result = [...(sent ? [`${sent} ${sent === 1 ? 'Datei' : 'Dateien'} hochgeladen.`] : []), ...failed].join(' ');
  if (here === folder && entry.entries) openPath(folder, result);
  else $('files-result').textContent = result;
});
// Eine ganze Welt: erst alles in einen Zwischenordner laden, dann tauscht das Panel sie in einem Zug.
const UPLOAD = 'welt-upload.tmp';
$('world-upload').addEventListener('click', () => $('world-folder').click());
$('world-folder').addEventListener('change', async () => {
  const say = (text) => { $('files-result').textContent = text; }, all = [...$('world-folder').files];
  $('world-folder').value = '';
  const levels = all.filter(({ name }) => name === 'level.dat');
  if (levels.length !== 1) return say(levels.length ? 'In diesem Ordner sind mehrere Welten. Wähle den Ordner von nur einer.' : 'Das ist kein Welt-Ordner, die Datei „level.dat“ fehlt. Eine ZIP-Datei musst du vorher entpacken.');
  const root = levels[0].webkitRelativePath.slice(0, -'level.dat'.length);
  const files = all.filter((file) => file.webkitRelativePath.startsWith(root) && file.name !== 'session.lock').map((file) => [`${UPLOAD}/world/${file.webkitRelativePath.slice(root.length)}`, file]);
  if (!await confirmAction('Welt ersetzen?', 'Die jetzige Welt wird durch deine ersetzt. Vorher wird ein Backup gemacht, und die alte Welt bleibt unter „Zurücksetzen“ liegen. Der Server geht kurz aus. Lass diese Seite offen, bis alles hochgeladen ist.', 'Ersetzen', undefined, 'Ersetzen')) return;
  $('world-upload').disabled = true;
  const clear = async () => { if ((await api('minecraft/files', { path: '' })).entries.some(({ name }) => name === UPLOAD)) await api('minecraft/remove', { path: UPLOAD }); };
  try {
    await clear();
    const folders = new Set(files.flatMap(([path]) => path.split('/').slice(0, -1).map((_, index, names) => names.slice(0, index + 1).join('/'))));
    for (const path of folders) await api('minecraft/folder', { path });
    for (const [index, [path, file]] of files.entries()) {
      say(`Welt wird hochgeladen: ${index + 1} von ${files.length} Dateien …`);
      await sendFile(path, undefined, file).catch((err) => { throw new Error(`${file.name}: ${err.message}`); });
    }
    await api('minecraft/reset', { kind: 'upload', confirm: 'Ersetzen' });
    say('Hochgeladen. Die Welt wird jetzt getauscht, oben siehst du den Stand.');
    poll();
  } catch (err) {
    await clear().catch(() => {});
    say(`Die Welt wurde nicht ersetzt. ${err.message}`);
  }
  $('world-upload').disabled = false;
});
async function changeEntry(route, body, next, done) {
  try {
    await api(`minecraft/${route}`, body);
    await openPath(next, done);
  } catch (err) {
    $('files-result').textContent = err.message;
  }
}
$('folder-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target, name = form.elements.name.value.trim();
  form.reset();
  changeEntry('folder', { path: inside(here, name) }, here, `Ordner „${name}“ angelegt.`);
});
$('rename-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = event.target.elements.name.value.trim();
  if (await leaveFile()) changeEntry('rename', { path: here, name }, inside(parent(here), name), 'Umbenannt.');
});
// Die Welt und die alten Kopien räumt das Panel selbst weg, alles andere geht direkt.
async function removeEntry({ name, folder }) {
  const path = inside(here, name);
  if (path === 'world') {
    const off = status.state === 'offline';
    if (await reset('Welt löschen?', `Die ganze Welt mit allen Bauten und Inventaren kommt weg. Eine Kopie bleibt unter „Backups“ bei „Alte Welten“. ${off ? 'Der Server bleibt aus.' : 'Danach startet der Server mit einer neuen Welt.'}`, off ? 'Löschen' : 'Neue Welt', { kind: 'world', remove: off })) $('files-result').textContent = 'Die Welt wird gesichert und dann gelöscht. Oben siehst du den Stand.';
    return;
  }
  const old = !here && name.startsWith('vorher-');
  if (!await confirmAction(`„${name}“ löschen?`, old ? 'Diese alte Kopie der Welt wird endgültig gelöscht. Die jetzige Welt und die Backups bleiben.' : `${folder ? 'Der Ordner und alles darin sind' : 'Die Datei ist'} dann weg. Zurück kommt das nur aus einem Backup.`, 'Löschen')) return;
  await changeEntry(...(old ? ['old', { name, confirm: 'Löschen' }] : ['remove', { path }]), here, `„${name}“ ist gelöscht.`);
  if (old) loadResets();
}
const removable = ({ name, locked }) => !locked && inside(here, name) !== 'world';
$('remove-all').addEventListener('click', async () => {
  const folder = here, names = entry.entries.filter(removable).map(({ name }) => name), failed = [];
  const warning = folder ? '' : ' Darunter sind auch die Einstellungen, die Whitelist und die Ops. Die Welt, alte Kopien und Programmdateien bleiben.';
  if (!await confirmAction('Alles hier löschen?', `Weg ist dann: ${names.join(', ')}.${warning} Zurück kommt das nur aus einem Backup.`, 'Alles löschen', undefined, 'Löschen')) return;
  $('remove-all').disabled = true;
  for (const name of names) await api('minecraft/remove', { path: inside(folder, name) }).catch((err) => failed.push(`${name}: ${err.message}`));
  $('remove-all').disabled = false;
  openPath(folder, [`${names.length - failed.length} von ${names.length} gelöscht.`, ...failed].join(' '));
});

function addChat(event) {
  const chat = $('chat');
  const atEnd = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 40;
  const row = element('p', '', event.kind), text = element('span', '');
  text.append(element('b', event.name), ` ${event.text}`);
  row.append(event.kind === 'server' ? element('i', '') : faceCanvas(event.name), text, element('time', event.time.slice(0, 5)));
  chat.append(row);
  if (chat.childElementCount > MAX_CHAT) chat.firstChild.remove();
  if (atEnd) chat.scrollTop = chat.scrollHeight;
}

$('big').addEventListener('change', () => { $('message-form').text.maxLength = $('big').checked ? 80 : 200; });
$('message-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  $('message-result').textContent = '';
  try {
    await api('minecraft/message', { text: form.text.value, big: $('big').checked });
    form.reset();
    $('big').checked = false;
    $('big').dispatchEvent(new Event('change'));
  } catch (err) {
    $('message-result').textContent = err.message;
  }
});

const RCON_NOISE = /^\[[\d:]+\] \[[^\]]*\]: Thread RCON Client \S+ (started|shutting down|stopped)$/;

function logLine(text, kind) {
  const line = document.createElement('div');
  const [, time, level, message] = (!kind && text.match(/^\[([\d:]+)\] \[[^\]]*\/(\w+)\]: (.*)$/)) || [];
  if (time) {
    line.append(element('time', time), level === 'INFO' ? message : `${level}: ${message}`);
    line.title = text;
  } else {
    line.textContent = text;
  }
  line.className = kind ?? (/^(ERROR|FATAL)$/.test(level) ? 'fail' : level === 'WARN' ? 'warn' : RCON_NOISE.test(text) ? 'rcon' : '');
  return line;
}

function addLine(text, kind) {
  const log = $('log');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  log.append(logLine(text, kind));
  // Zuerst RCON-Zeilen wegwerfen, sonst verdrängen sie die wichtigen.
  if (log.childElementCount > MAX_LINES) (log.querySelector('.rcon') ?? log.firstChild).remove();
  if (atEnd) log.scrollTop = log.scrollHeight;
}

function toggleRcon() {
  const log = $('log');
  log.classList.toggle('hide-rcon', $('hide-rcon').checked);
  log.scrollTop = log.scrollHeight;
}
$('hide-rcon').addEventListener('change', toggleRcon);
toggleRcon();

function openLog() {
  logSource?.close();
  const source = logSource = new EventSource(`/api/minecraft/${can('console') ? 'logs' : 'chat'}`);
  // Nach jedem Verbinden schickt der Server die letzten Zeilen neu.
  let connected = Infinity;
  source.onopen = () => { connected = Date.now(); $('log').replaceChildren(); $('chat').replaceChildren(); };
  source.onmessage = (event) => {
    addLine(event.data);
    const chat = chatEvent(event.data);
    if (!chat) return;
    addChat(chat);
    if (Date.now() - connected < REPLAY_MS) return;
    if (['joined', 'left'].includes(chat.kind)) poll().then(() => scene.react(chat));
    else scene.react(chat);
  };
  source.onerror = () => {
    if (source.readyState !== EventSource.CLOSED) return;
    setTimeout(() => { if (source === logSource && !$('panel').hidden) openLog(); }, POLL_MS);
  };
}

async function runCommand(command) {
  addLine(`> ${command}`, 'mine');
  try {
    const { answer } = await api('minecraft/command', { command });
    if (answer) addLine(answer, 'mine');
  } catch (err) {
    addLine(err.message, 'fail');
  }
}

for (const button of document.querySelectorAll('[data-command]')) {
  button.disabled = true;
  button.addEventListener('click', () => runCommand(button.dataset.command));
}

const history = [];
let position = 0;
$('command-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = event.target.command;
  const command = input.value.trim();
  if (!command) return;
  history.push(command);
  position = history.length;
  input.value = '';
  runCommand(command);
});
$('command-form').command.addEventListener('keydown', (event) => {
  const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
  if (!step) return;
  event.preventDefault();
  position = Math.min(history.length, Math.max(0, position + step));
  event.target.value = history[position] ?? '';
});

for (const heading of document.querySelectorAll('#panel h2')) blockHeading(heading);

function showTab(name) {
  document.querySelector('[data-tab]').dataset.tab = name;
  for (const button of document.querySelectorAll('[data-show]')) {
    if (button.dataset.show === name) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
  document.querySelector('[aria-current=true]').scrollIntoView({ block: 'nearest', inline: 'center' });
  if (name === 'logs') loadLogFiles();
  // Wer gerade eine Datei offen hat, findet sie unverändert wieder.
  if (name === 'files' && (!entry || entry.entries)) openPath(here);
  for (const id of ['log', 'chat']) $(id).scrollTop = $(id).scrollHeight;
}
for (const button of document.querySelectorAll('[data-show]')) {
  button.prepend(iconCanvas(button.dataset.show));
  button.addEventListener('click', () => {
    const stuck = document.querySelector('nav').getBoundingClientRect().top <= 0;
    showTab(button.dataset.show);
    // Am Handy brauchen manche Bereiche die ganze Höhe. Am PC nur nach oben, wenn die Reiter schon am Rand kleben.
    const phone = matchMedia('(max-width: 759px)').matches;
    if (phone ? ['map', 'chat', 'console', 'logs', 'files'].includes(button.dataset.show) : stuck) document.querySelector(`[data-area=${button.dataset.show}]`).scrollIntoView();
    else if (phone) scrollTo(0, 0);
  });
}
showTab('players');
new ResizeObserver(() => paintGround($('ground'))).observe($('ground'));

let session;
while (!session) {
  try {
    session = await api('session');
  } catch {
    scene({ word: 'UNKLAR', light: .2 });
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}
needsSetup = session.needsSetup;
rights = session.rights ?? null;
if (session.loggedIn) showPanel();
else showLogin();
