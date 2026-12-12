import { chatEvent } from './chat.js';
import { blockHeading, createScene, faceCanvas, iconCanvas, paintGround } from './scene.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 5000;
const WORLD_MS = 30_000;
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
const COUNTDOWNS = { restart: 'Neustart in', stop: 'Stoppt in' };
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
let world = null;
let worldAsked = 0;
let countdownEnd = 0;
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
  loadCatalog();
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
  else if (Date.now() - worldAsked > WORLD_MS) loadWorld();
  renderWorld();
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
    if (online.includes(name)) {
      const button = element('button', 'Steuern', 'primary');
      button.disabled = !running;
      button.addEventListener('click', () => openControl(name));
      actions.append(button);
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
      element('span', `${(size / 2 ** 20).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`, 'muted'),
    );
    if (!index && backups.running) return item;
    const link = element('a', 'Laden', 'button');
    link.href = `/api/minecraft/download?file=${encodeURIComponent(name)}`;
    link.download = name;
    link.setAttribute('aria-label', `Backup vom ${item.firstChild.textContent} herunterladen`);
    item.append(link);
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

// Mit "delay" fragt der Dialog auch, wann es losgehen soll, und liefert die Sekunden.
function confirmAction(title, text, yes, delay) {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  $('confirm-delay').hidden = delay === undefined;
  $('delay').value = delay ?? 0;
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

async function loadCatalog() {
  if ($('rules').childElementCount) return;
  try {
    const { items, effects, rules } = await api('minecraft/catalog');
    const option = ([id, label]) => new Option(label, id);
    $('items').replaceChildren(...Object.entries(items).map(([label, list]) => {
      const group = document.createElement('optgroup');
      group.label = label;
      group.append(...list.map(option));
      return group;
    }));
    $('effects').replaceChildren(...effects.map(option));
    $('rules').replaceChildren(...rules.map(({ id, label, hint }) => {
      const row = element('label', '', 'switch'), input = document.createElement('input'), text = element('span', label);
      input.type = 'checkbox';
      input.setAttribute('role', 'switch');
      input.dataset.rule = id;
      input.addEventListener('change', () => changeWorld({ set: 'rule', value: id, on: input.checked }, `${label}: ${input.checked ? 'an' : 'aus'}.`));
      if (hint) text.append(element('small', hint));
      row.append(input, text);
      return row;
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
  const clock = (now?.time ?? 0) + 6000;
  $('world-time').textContent = now?.time == null ? '' : `Tag ${Math.floor(now.time / 24_000) + 1}, ${Math.floor(clock / 1000) % 24}:${String(Math.floor(clock % 1000 * .06)).padStart(2, '0')} Uhr`;
  for (const button of document.querySelectorAll('[data-set=difficulty]')) button.setAttribute('aria-pressed', now?.difficulty === button.dataset.value);
  for (const input of document.querySelectorAll('[data-rule]')) {
    input.checked = Boolean(now?.rules[input.dataset.rule]);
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

// Fenster zum Steuern eines Spielers
let controlled;
function openControl(name) {
  controlled = name;
  const others = status.players.filter((player) => player !== name);
  $('control-name').replaceChildren(faceCanvas(name), name);
  $('control-result').textContent = '';
  const form = document.querySelector('form[data-control=teleport]');
  form.hidden = !others.length;
  form.value.replaceChildren(...others.map((player) => new Option(`Zu ${player}`, player)));
  $('control').showModal();
}
$('control-close').addEventListener('click', () => $('control').close());

async function control(options, done) {
  const result = $('control-result');
  result.className = 'result';
  result.textContent = 'Einen Moment …';
  try {
    await api('minecraft/control', { name: controlled, ...options });
    result.textContent = done;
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
    const label = form.value.selectedOptions[0].textContent, { count, duration, value } = form;
    control({ action: form.dataset.control, value: value.value, count: count && Number(count.value), duration: duration?.value }, `${count ? `${count.value} × ` : ''}${label}: erledigt.`);
  });
}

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
  source.onopen = () => { $('log').replaceChildren(); $('chat').replaceChildren(); };
  source.onmessage = (event) => {
    addLine(event.data);
    const chat = chatEvent(event.data);
    if (chat) addChat(chat);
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

// Am Handy zeigt die untere Leiste immer einen Bereich.
function showTab(name) {
  document.querySelector('[data-tab]').dataset.tab = name;
  for (const button of document.querySelectorAll('[data-show]')) {
    if (button.dataset.show === name) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
  for (const id of ['log', 'chat']) $(id).scrollTop = $(id).scrollHeight;
}
for (const button of document.querySelectorAll('[data-show]')) {
  button.prepend(iconCanvas(button.dataset.show));
  button.addEventListener('click', () => {
    showTab(button.dataset.show);
    // Chat und Konsole brauchen am Handy die ganze Höhe.
    if (['chat', 'console'].includes(button.dataset.show)) document.querySelector(`[data-area=${button.dataset.show}]`).scrollIntoView();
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
