const $ = (id) => document.getElementById(id);
const POLL_MS = 5000;
const MAX_LINES = 1000;

const STATES = { online: 'Online', starting: 'Startet …', offline: 'Gestoppt', unknown: 'Nicht erreichbar' };
const ACTIONS = {
  start: { busy: 'Wird gestartet …' },
  restart: { busy: 'Wird neu gestartet …', title: 'Server neu starten?', yes: 'Neu starten' },
  stop: { busy: 'Wird gestoppt …', title: 'Server stoppen?', yes: 'Stoppen' },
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

async function api(path, body) {
  const res = await fetch(`/api/${path}`, body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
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
  $('log').replaceChildren();
  poll();
  openLog();
}

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  $('login-error').textContent = '';
  try {
    await api(needsSetup ? 'setup' : 'login', { code: form.code.value, password: form.password.value });
    needsSetup = false;
    form.reset();
    showPanel();
  } catch (err) {
    $('login-error').textContent = err.message;
  }
});

$('logout').addEventListener('click', async () => {
  await api('logout', {});
  showLogin();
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
  return days ? `${days} T ${hours} Std` : hours ? `${hours} Std ${minutes % 60} Min` : `${minutes} Min`;
}

function render() {
  const { state, busy, game, stats, startedAt, problems } = status;
  showProblems(problems);
  const label = busy ? ACTIONS[busy].busy : STATES[state];
  if ($('state').textContent !== label) $('state').textContent = label;
  $('state').dataset.state = busy ? 'busy' : state;
  $('motd').textContent = game?.motd ?? '';
  $('version').textContent = game?.version ?? '–';
  $('uptime').textContent = startedAt ? duration(startedAt) : '–';
  $('cpu').textContent = stats ? `${Math.round(stats.cpuPercent)} %` : '–';
  $('cpu-bar').value = stats?.cpuPercent ?? 0;
  $('ram').textContent = stats ? `${gigabytes(stats.memory)} von ${gigabytes(stats.memoryLimit)} GB` : '–';
  $('ram-bar').value = stats ? stats.memory / stats.memoryLimit : 0;

  $('count').textContent = game ? `${game.online} von ${game.max}` : '';
  renderPlayers();
  renderBackups();

  const running = state === 'online' || state === 'starting';
  for (const button of document.querySelectorAll('[data-action]')) {
    button.disabled = Boolean(busy) || state === 'unknown' || (button.dataset.action === 'start') === running;
  }
}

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
  $('players').replaceChildren(...names.map((name) => {
    const row = element('details', '');
    row.dataset.name = name;
    row.open = open.has(name);
    const summary = element('summary', name);
    if (online.includes(name)) summary.append(element('span', 'online', 'badge online'));
    if (ops.includes(name)) summary.append(element('span', 'Op', 'badge'));
    if (banned.includes(name)) summary.append(element('span', 'gesperrt', 'badge ban'));
    if (!whitelist.includes(name)) summary.append(element('span', 'nicht auf der Whitelist', 'badge'));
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

function addLine(text, kind) {
  const log = $('log');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const line = document.createElement('div');
  line.textContent = text;
  line.className = kind ?? (/\/(ERROR|FATAL)\]/.test(text) ? 'fail' : /\/WARN\]/.test(text) ? 'warn' : '');
  log.append(line);
  if (log.childElementCount > MAX_LINES) log.firstChild.remove();
  if (atEnd) log.scrollTop = log.scrollHeight;
}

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

const history = [];
let position = 0;
$('command-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = event.target.command;
  const command = input.value.trim();
  if (!command) return;
  history.push(command);
  position = history.length;
  input.value = '';
  addLine(`> ${command}`, 'mine');
  try {
    const { answer } = await api('minecraft/command', { command });
    if (answer) addLine(answer, 'mine');
  } catch (err) {
    addLine(err.message, 'fail');
  }
});
$('command-form').command.addEventListener('keydown', (event) => {
  const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
  if (!step) return;
  event.preventDefault();
  position = Math.min(history.length, Math.max(0, position + step));
  event.target.value = history[position] ?? '';
});

const session = await api('session');
needsSetup = session.needsSetup;
if (session.loggedIn) showPanel();
else showLogin();
