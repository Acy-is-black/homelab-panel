import { blockHeading, createScene, faceCanvas, iconCanvas, paintGround } from './scene.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 5000;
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
let pollTimer;
let logSource;
let status;
const scene = createScene($('scene'), $('tags'));

async function api(path, body) {
  const res = await fetch(`/api/${path}`, body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => { throw new Error('Das Panel antwortet nicht. Es wird automatisch weiter versucht.'); });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path.includes('/')) showLogin();
  if (!res.ok) throw new Error(data.error ?? `Fehler ${res.status}`);
  return data;
}

function showLogin() {
  clearTimeout(pollTimer);
  logSource?.close();
  $('panel').hidden = true;
  $('login').hidden = false;
  $('login-title').textContent = needsSetup ? 'Panel einrichten' : 'Anmelden';
  $('login-button').textContent = needsSetup ? 'Passwort festlegen' : 'Anmelden';
  $('login-hint').hidden = $('code-field').hidden = !needsSetup;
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
  poll();
  openLog();
}

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = $('login-button'), label = button.textContent;
  $('login-error').textContent = '';
  button.disabled = true;
  button.textContent = 'Einen Moment …';
  try {
    await api(needsSetup ? 'setup' : 'login', { code: form.code.value, password: form.password.value });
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
    status = await api('minecraft/status');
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

const gigabytes = (bytes) => (bytes / 2 ** 30).toLocaleString('de-DE', { maximumFractionDigits: 1 });

function duration(since) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(since)) / 60000));
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
  return days ? `${days} T ${hours} Std` : hours ? `${hours} Std${minutes % 60 ? ` ${minutes % 60} Min` : ''}` : `${minutes} Min`;
}

function render() {
  const { state, busy, game, stats, startedAt, problems } = status;
  const { label, word, light } = busy ? ACTIONS[busy] : STATES[state];
  const working = Boolean(busy) || state === 'starting';
  showProblems(problems);
  scene({ word, light, busy: working, grass: word === 'ONLINE', players: status.players });
  if ($('state').textContent !== label) $('state').textContent = label;
  $('state').dataset.state = busy ? 'busy' : state;
  $('working').hidden = !working;
  $('uptime').textContent = startedAt && !busy ? `seit ${duration(startedAt)}` : '';
  $('motd').textContent = game ? [game.motd, `Version ${game.version}`].filter(Boolean).join(' · ') : '';

  $('count').textContent = game ? `${game.online} von ${game.max} online` : 'Verwalten geht, sobald der Server läuft.';
  samples.push({ time: Date.now(), cpu: stats?.cpuPercent, ram: stats?.memory, ramLimit: stats?.memoryLimit });
  while (samples[0].time < Date.now() - HISTORY_MS) samples.shift();
  for (const draw of charts) draw();
  renderPlayers();
  renderBackups();

  const running = state === 'online' || state === 'starting';
  for (const button of document.querySelectorAll('[data-action]')) {
    button.disabled = Boolean(busy);
    button.hidden = state === 'unknown' || (button.dataset.action === 'start') === running;
  }
  for (const button of document.querySelectorAll('[data-command], #player-form button')) button.disabled = state !== 'online';
}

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
    const row = element('details', '', online.includes(name) ? '' : 'away');
    row.dataset.name = name;
    row.open = open.has(name);
    const summary = element('summary', ''), who = element('div', '', 'who');
    who.append(element('b', name));
    who.append(online.includes(name) ? element('span', 'Online', 'online') : element('span', 'Nicht da'));
    if (ops.includes(name)) who.append(element('span', 'Op'));
    if (banned.includes(name)) who.append(element('span', 'Gesperrt', 'ban'));
    else if (!whitelist.includes(name)) who.append(element('span', 'Nicht auf der Whitelist'));
    summary.append(faceCanvas(name), who);
    const actions = element('div', '', 'actions');
    const offered = [
      whitelist.includes(name) ? 'whitelist-remove' : 'whitelist-add',
      ops.includes(name) ? 'deop' : 'op',
      ...(online.includes(name) ? ['kick'] : []),
      banned.includes(name) ? 'pardon' : 'ban',
    ];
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
  $('backups').replaceChildren(...(backups?.files ?? []).map(({ size, time }) => {
    const item = document.createElement('li');
    item.append(
      element('span', new Date(time).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })),
      element('span', `${(size / 2 ** 20).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`, 'muted'),
    );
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

function confirmAction(title, text, yes) {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  const dialog = $('confirm');
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true }));
}

for (const button of document.querySelectorAll('[data-action]')) {
  button.disabled = true;
  button.addEventListener('click', async () => {
    const name = button.dataset.action;
    const { title, yes } = ACTIONS[name];
    const online = status.players.length ? `Gerade online: ${status.players.join(', ')}. Alle werden getrennt. ` : '';
    if (title && !await confirmAction(title, `${online}Die Welt wird vorher gespeichert.`, yes)) return;
    try {
      await api('minecraft/action', { name });
      poll();
    } catch (err) {
      showProblems([err.message]);
    }
  });
}

const RCON_NOISE = /^\[[\d:]+\] \[[^\]]*\]: Thread RCON Client \S+ (started|shutting down|stopped)$/;

function addLine(text, kind) {
  const log = $('log');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const line = document.createElement('div');
  const [, time, level, message] = (!kind && text.match(/^\[([\d:]+)\] \[[^\]]*\/(\w+)\]: (.*)$/)) || [];
  if (time) {
    line.append(element('time', time), level === 'INFO' ? message : `${level}: ${message}`);
    line.title = text;
  } else {
    line.textContent = text;
  }
  line.className = kind ?? (/^(ERROR|FATAL)$/.test(level) ? 'fail' : level === 'WARN' ? 'warn' : RCON_NOISE.test(text) ? 'rcon' : '');
  log.append(line);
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
  const source = logSource = new EventSource('/api/minecraft/logs');
  // Nach jedem Verbinden schickt der Server die letzten Zeilen neu.
  source.onopen = () => $('log').replaceChildren();
  source.onmessage = (event) => addLine(event.data);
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

// Am Handy zeigt die untere Leiste immer einen Bereich.
function showTab(name) {
  document.querySelector('[data-tab]').dataset.tab = name;
  for (const button of document.querySelectorAll('[data-show]')) {
    if (button.dataset.show === name) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
  $('log').scrollTop = $('log').scrollHeight;
}
for (const button of document.querySelectorAll('[data-show]')) {
  button.prepend(iconCanvas(button.dataset.show));
  button.addEventListener('click', () => {
    showTab(button.dataset.show);
    // Die Konsole braucht am Handy die ganze Höhe.
    if (button.dataset.show === 'console') document.querySelector('[data-area=console]').scrollIntoView();
    else scrollTo(0, 0);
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
if (session.loggedIn) showPanel();
else showLogin();
