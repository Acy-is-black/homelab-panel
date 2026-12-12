const $ = (id) => document.getElementById(id);
const POLL_MS = 5000;
const NAMES = { mc: 'Minecraft', ads: 'Werbeblocker', pc: 'Mini-PC', programs: 'Programme', addresses: 'Adressen', vault: 'Passwörter' };

let needsSetup = false, timer;
let home = null, mc = null, pausedUntil = 0, lost = '';
let open = null, ask = null, working = false, shown = '';

async function api(path, body) {
  const res = await fetch(`/api/${path}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('Das Panel antwortet nicht. Es wird automatisch weiter versucht.'); });
  if (res.status === 401 && path.includes('/')) showLogin();
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(answer.error ?? `Fehler ${res.status}`);
  return answer;
}

// Texte von Diensten kommen nur als Text in die Seite, nie als HTML.
function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}
const button = (text, onclick, className = '', props) => el('button', { type: 'button', textContent: text, onclick, className, disabled: working, ...props });
const text = (value) => el('p', { textContent: value });
const gigabytes = (bytes) => (bytes / 2 ** 30).toLocaleString('de-DE', { maximumFractionDigits: 1 });
const number = (n) => n.toLocaleString('de-DE');
const set = (node, value) => { if (node.textContent !== value) node.textContent = value; };

const paused = () => pausedUntil > Date.now();
const left = () => { const s = Math.ceil(Math.max(0, pausedUntil - Date.now()) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const diskLow = () => home.pc.diskFree < home.pc.diskTotal * .1;
const vault = () => Array.isArray(home.programs) && home.programs.find((p) => p.image.includes('vaultwarden'));
const players = () => mc.players.length ? `${new Intl.ListFormat('de').format(mc.players)} ${mc.players.length === 1 ? 'spielt' : 'spielen'} gerade` : 'niemand spielt gerade';

// Zustand eines Zimmers: [Licht, Text, Überschrift bei einem Problem]
const LOOKS = {
  mc() {
    if (mc.error) return ['bad', 'Nicht erreichbar', 'Minecraft antwortet nicht.'];
    if (mc.busy) return ['busy', 'Einen Moment …'];
    if (mc.state === 'starting') return ['busy', 'Startet …'];
    if (mc.state === 'offline') return ['off', 'Aus'];
    if (mc.state === 'unknown') return ['bad', 'Unklar', 'Minecraft antwortet nicht.'];
    return ['on', `Läuft, ${mc.players.length || 'niemand'} online`];
  },
  ads() {
    if (home.ads.on) return ['on', 'Blockt Werbung'];
    return ['off', paused() ? `Pause, noch ${left()}` : 'Ausgeschaltet'];
  },
  pc: () => diskLow() ? ['bad', 'Speicher fast voll', 'Der Speicher ist fast voll.'] : ['on', `${gigabytes(home.pc.diskFree)} GB frei`],
  programs() {
    const sick = home.programs.filter((p) => p.sick);
    if (sick.length) return ['bad', `${sick.length} mit Problem`, `${sick[0].name} hat ein Problem.`];
    return ['on', `${home.programs.filter((p) => p.running).length} von ${home.programs.length} laufen`];
  },
  addresses: () => ['on', `${home.addresses.filter((a) => a.on).length} aktiv`],
  vault: () => vault() ? vault().running ? ['on', 'Läuft'] : ['off', 'Aus'] : ['off', 'Nicht gefunden'],
};
function look(id) {
  const part = home[id];
  if (part?.setup) return ['off', 'Noch nicht verbunden'];
  if (part?.error) return ['bad', 'Nicht erreichbar', `${NAMES[id]}: keine Verbindung.`];
  return LOOKS[id]();
}

function render() {
  if (!home) return;
  let problem;
  for (const room of $('rooms').children) {
    const [light, label, title] = look(room.dataset.room);
    room.dataset.light = light;
    set(room.querySelector('small'), label);
    if (light === 'bad') problem ??= title;
  }
  set($('title'), lost ? 'Keine Verbindung.' : problem ?? 'Zuhause ist alles gut.');
  set($('sub'), lost || (problem ? 'Tippe auf das rote Zimmer, dort steht mehr.' : 'Licht an heißt: läuft. Tippe auf ein Zimmer.'));

  $('q-ads').hidden = home.ads.on === undefined;
  set($('q-ads'), home.ads.on ? 'Werbeblocker 10 Minuten aus' : paused() ? `Werbeblocker wieder an (${left()})` : 'Werbeblocker wieder an');
  $('q-mc').hidden = !['online', 'offline'].includes(mc.state) || !!mc.busy;
  set($('q-mc'), mc.state === 'online' ? 'Minecraft stoppen …' : 'Minecraft starten');
  $('q-ads').disabled = $('q-mc').disabled = working;
  const note = $('body').querySelector('[data-left]');
  if (note) set(note, look('ads')[1]);
}

const BODIES = {
  mc() {
    const more = el('a', { className: 'button', href: '/minecraft', textContent: 'Karte, Chat, Backups und mehr' });
    if (mc.error) return [text(mc.error), more];
    const notes = mc.problems.map(text);
    if (mc.busy || mc.state === 'starting') return [text('Minecraft arbeitet gerade. Das dauert meist etwa eine Minute.'), ...notes, more];
    if (mc.state === 'offline') return [text('Der Server ist aus. Deine Welt ist gespeichert.'), ...notes, button('Starten', () => run('minecraft/action', { name: 'start' }, 'Minecraft startet.'), 'go'), more];
    if (mc.state === 'unknown') return [...notes, more];
    return [text(`Der Server läuft, ${players()}.`), ...notes, more,
      el('div', { className: 'pair' },
        button('Neu starten …', () => confirm(`Minecraft neu starten? Im Moment: ${players()}. Wer spielt, fliegt kurz raus.`, 'Ja, neu starten', 'minecraft/action', { name: 'restart' })),
        button('Stoppen …', stopMinecraft))];
  },

  ads() {
    const { on, queries, blocked, sites } = home.ads;
    const input = el('input', { name: 'domain', placeholder: 'beispiel.de', required: true, autocapitalize: 'off', autocomplete: 'off', spellcheck: false, inputMode: 'url' });
    const form = el('form', { onsubmit: (e) => { e.preventDefault(); rule('block'); } }, el('label', {}, 'Einzelne Seite', input),
      el('div', { className: 'pair' }, button('Sperren', null, '', { type: 'submit' }), button('Freigeben', () => { if (form.reportValidity()) rule('allow'); })));
    const rule = (name) => run('home/site', { domain: input.value, rule: name }, name === 'block' ? 'Die Seite ist gesperrt.' : 'Die Seite ist freigegeben.', () => { input.value = ''; });
    const note = text(look('ads')[1]);
    note.dataset.left = '';
    return [note,
      on ? button('10 Minuten aus', () => run('home/protection', { on: false }, 'Der Werbeblocker macht Pause und geht von selbst wieder an.'), 'go')
        : button('Wieder einschalten', () => run('home/protection', { on: true }, 'Der Werbeblocker ist wieder an.'), 'go'),
      text(`${number(blocked)} von ${number(queries)} Anfragen geblockt.`),
      form,
      sites.length && el('ul', {}, ...sites.map((s) => el('li', {}, el('div', {}, s.domain, el('small', { textContent: s.allowed ? 'Freigegeben' : 'Gesperrt' })),
        button('Entfernen', () => run('home/site', { domain: s.domain, rule: 'none' }, `Die Regel für ${s.domain} ist weg.`), '', { ariaLabel: `Regel für ${s.domain} entfernen` }))))];
  },

  pc() {
    const { cpuPercent, memory, memoryTotal, diskFree, diskTotal } = home.pc;
    const fact = (name, value, part, bad) => el('div', { className: bad ? 'fact bad' : 'fact' }, el('b', { textContent: name }), el('span', { textContent: value }), el('progress', { max: 1, value: part, ariaLabel: name }));
    return [
      text(diskLow() ? 'Es ist kaum noch Platz frei. Lösche alte Backups oder vergrößere die Festplatte.' : 'Dein Server hat genug Platz.'),
      fact('Arbeit', `${Math.round(cpuPercent)} %`, cpuPercent / 100, cpuPercent > 90),
      fact('Arbeitsspeicher', `${gigabytes(memory)} von ${gigabytes(memoryTotal)} GB`, memory / memoryTotal, memory > memoryTotal * .9),
      fact('Festplatte', `${gigabytes(diskTotal - diskFree)} von ${gigabytes(diskTotal)} GB`, 1 - diskFree / diskTotal, diskLow()),
    ];
  },

  programs() {
    const act = (name, action, done) => run('home/program', { name, action }, done);
    const tasks = {
      start: (name) => button('Starten', () => act(name, 'start', `${name} startet.`), 'go', { ariaLabel: `${name} starten` }),
      restart: (name) => button('Neu starten', () => confirm(`„${name}“ neu starten? Es ist dann kurz nicht erreichbar.`, 'Ja, neu starten', 'home/program', { name, action: 'restart' }), '', { ariaLabel: `${name} neu starten` }),
      stop: (name) => button('Stoppen', () => confirm(`„${name}“ stoppen? Es bleibt aus, bis du es wieder startest. Daten werden nicht gelöscht.`, 'Ja, stoppen', 'home/program', { name, action: 'stop' }), '', { ariaLabel: `${name} stoppen` }),
    };
    return [el('ul', {}, ...home.programs.map((p) => el('li', {},
      el('div', {}, p.name, el('small', { className: p.sick ? 'bad' : '', textContent: p.sick ? 'Hat ein Problem' : p.running ? 'Läuft' : 'Aus' })),
      ...p.can.map((action) => tasks[action](p.name)))))];
  },

  addresses() {
    const field = (label, props) => el('label', {}, label, el('input', { required: true, autocapitalize: 'off', autocomplete: 'off', spellcheck: false, ...props }));
    const form = el('form', {
      onsubmit(e) {
        e.preventDefault();
        const { domain, host, port } = Object.fromEntries(new FormData(form));
        run('home/newaddress', { domain, host: host.trim(), port: Number(port) }, `${domain} ist angelegt.`, () => form.reset());
      },
    }, el('h3', { textContent: 'Neue Adresse' }), field('Name', { name: 'domain', placeholder: 'fotos.home.arpa' }),
    el('div', { className: 'pair target' }, field('Führt zu (IP)', { name: 'host', placeholder: '192.168.1.20' }), field('Port', { name: 'port', type: 'number', min: 1, max: 65535, placeholder: '8080' })),
    button('Anlegen', null, 'go', { type: 'submit' }));
    return [el('ul', {}, ...home.addresses.map((a) => {
      const name = a.domains[0];
      return el('li', {}, el('div', {}, a.domains.join(', '), el('small', { textContent: `${a.on ? 'An' : 'Aus'}, führt zu ${a.target}` })),
        !a.on ? button('Einschalten', () => run('home/address', { id: a.id, on: true }, `${name} ist wieder an.`), 'go', { ariaLabel: `${name} einschalten` })
          // Die eigene Adresse nicht: Danach käme man nicht mehr ins Panel.
          : !a.domains.includes(location.hostname) && button('Ausschalten', () => confirm(`${name} ausschalten? Die Adresse geht dann nicht mehr, bis du sie hier wieder einschaltest.`, 'Ja, ausschalten', 'home/address', { id: a.id, on: false }), '', { ariaLabel: `${name} ausschalten` }));
    })), form];
  },

  vault: () => [
    text(vault() ? vault().running ? 'Vaultwarden läuft.' : 'Vaultwarden ist aus. Starten kannst du es unter „Programme“.' : 'Vaultwarden wurde auf diesem Server nicht gefunden.'),
    text('Deine Passwörter siehst du nur in Vaultwarden selbst. Das ist Absicht: So kommt niemand an sie heran, der nur das Passwort für dieses Panel kennt.'),
  ],
};
const SETUP = {
  ads: 'Für AdGuard fehlen noch die Zugangsdaten (ADGUARD_URL, ADGUARD_USER, ADGUARD_PASSWORD) im Portainer-Stack „panel“.',
  addresses: 'Für den Nginx Proxy Manager fehlen noch die Zugangsdaten (NPM_URL, NPM_USER, NPM_PASSWORD) im Portainer-Stack „panel“.',
};

function sheet(force) {
  if (!open) return;
  const now = JSON.stringify([open, ask?.question, working, open === 'mc' ? mc : open === 'vault' ? home.programs : home[open]]);
  const typing = [...$('body').querySelectorAll('input')].some((i) => i.value);
  if (!force && (now === shown || typing)) return;
  shown = now;
  const items = () => [...$('body').querySelectorAll('button, input, a')];
  const at = items().indexOf(document.activeElement);
  $('name').textContent = NAMES[open];
  const part = home[open];
  $('body').replaceChildren(...(ask
    ? [text(ask.question), button(ask.yes, () => { const { path, body } = ask; ask = null; run(path, body, 'Erledigt.'); }, 'stop'), button('Abbrechen', () => { ask = null; sheet(true); })]
    : part?.setup ? [text(SETUP[open])] : part?.error ? [text(part.error)] : BODIES[open]()).filter(Boolean));
  if (at >= 0) (items()[at] ?? $('close')).focus();
}
function say(message, bad = false) {
  $('say').className = bad ? 'bad' : '';
  $('say').textContent = message;
}
function show(id) {
  open = id;
  ask = null;
  say('');
  sheet(true);
  if (!$('sheet').open) $('sheet').showModal();
}
function confirm(question, yes, path, body) {
  ask = { question, yes, path, body };
  say('');
  sheet(true);
}
function stopMinecraft() {
  show('mc');
  confirm(`Minecraft stoppen? Im Moment: ${players()}. Die Welt wird vorher gespeichert.`, 'Ja, stoppen', 'minecraft/action', { name: 'stop' });
}

// Eine Aktion auslösen, danach den echten Stand neu holen.
async function run(path, body, done, after) {
  if (working) return;
  working = true;
  // Nur sperren statt neu zeichnen, sonst wäre bei einem Fehler das Eingetippte weg.
  for (const b of $('body').querySelectorAll('button')) b.disabled = true;
  say('Einen Moment …');
  render();
  let failed;
  try {
    await api(path, body);
    after?.();
  } catch (err) {
    failed = err.message;
  }
  await load();
  working = false;
  for (const b of $('body').querySelectorAll('button')) b.disabled = false;
  render();
  sheet(!failed);
  // Ist kein Fenster offen, steht ein Fehler oben.
  if (failed && !open) set($('sub'), failed);
  say(failed ?? done, !!failed);
}

async function load() {
  clearTimeout(timer);
  try {
    const [h, m] = await Promise.all([api('home/status'), api('minecraft/status').catch((err) => ({ error: err.message, players: [], problems: [] }))]);
    home = h;
    mc = m;
    pausedUntil = Date.now() + (h.ads.pausedMs ?? 0);
    lost = '';
  } catch (err) {
    // Abgemeldet: Die Anmeldung steht schon da.
    if ($('rooms').hidden) return;
    lost = err.message;
    if (!home) { set($('title'), 'Keine Verbindung.'); set($('sub'), lost); }
  }
  clearTimeout(timer);
  if (!$('rooms').hidden) timer = setTimeout(poll, POLL_MS);
}
async function poll() {
  if (working) { timer = setTimeout(poll, POLL_MS); return; }
  await load();
  if (working) return;
  render();
  if (home) sheet();
}

function showLogin() {
  clearTimeout(timer);
  $('sheet').close();
  $('rooms').hidden = $('quick').hidden = $('logout').hidden = true;
  $('login').hidden = false;
  home = open = null;
  set($('title'), needsSetup ? 'Willkommen zuhause.' : 'Wer ist da?');
  set($('sub'), needsSetup ? 'Richte zuerst dein Panel ein.' : 'Melde dich an, dann geht das Licht an.');
  $('login-hint').hidden = $('code-field').hidden = !needsSetup;
  $('login').code.required = needsSetup;
  $('login').password.autocomplete = needsSetup ? 'new-password' : 'current-password';
  $('login-button').textContent = needsSetup ? 'Passwort festlegen' : 'Anmelden';
  if (!isSecureContext) {
    $('login-button').disabled = true;
    $('login-error').textContent = 'Bitte öffne das Panel über https://, sonst ginge dein Passwort unverschlüsselt durchs Netz.';
  }
}

$('login').onsubmit = async (event) => {
  event.preventDefault();
  $('login-error').textContent = '';
  $('login-button').disabled = true;
  try {
    await api(needsSetup ? 'setup' : 'login', { code: $('login').code.value, password: $('login').password.value });
    location.reload();
  } catch (err) {
    $('login-error').textContent = err.message;
    $('login-button').disabled = false;
  }
};
$('logout').onclick = () => api('logout', {}).then(() => location.reload(), (err) => set($('sub'), err.message));
$('rooms').onclick = (event) => { const room = event.target.closest('[data-room]'); if (room && home) show(room.dataset.room); };
$('q-ads').onclick = () => run('home/protection', { on: !home.ads.on }, '');
$('q-mc').onclick = () => mc.state === 'online' ? stopMinecraft() : run('minecraft/action', { name: 'start' }, '');
$('close').onclick = () => $('sheet').close();
$('sheet').onclick = (event) => { if (event.target === $('sheet')) $('sheet').close(); };
$('sheet').onclose = () => { open = ask = null; };
setInterval(() => { if (paused()) render(); }, 1000);

let session;
while (!session) {
  try {
    session = await api('session');
  } catch (err) {
    set($('title'), 'Keine Verbindung.');
    set($('sub'), err.message);
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}
needsSetup = session.needsSetup;
if (session.loggedIn) {
  $('rooms').hidden = $('quick').hidden = $('logout').hidden = false;
  poll();
} else showLogin();
