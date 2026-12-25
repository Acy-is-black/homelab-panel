import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { stripVTControlCharacters } from 'node:util';
import { createGunzip } from 'node:zlib';
import { ITEM_IDS } from '../../public/items.js';
import { createDocker } from '../docker.js';
import { UserError } from '../errors.js';
import { createEvents } from '../events.js';
import { createFiles } from '../files.js';
import { createMap, DIMENSIONS } from '../map.js';
import { ping } from '../ping.js';
import { createPlayers, parsePlayer } from '../players.js';
import { createRcon } from '../rcon.js';
import { createRestarter } from '../restart.js';
import { createSettings } from '../settings.js';
import { createStore } from '../store.js';
import { createWorlds } from '../worlds.js';
import { chatEvent } from '../../public/chat.js';
import { DIFFICULTIES, EFFECTS, EFFECT_DURATIONS, GAMEMODES, MAX_COUNT, RULES, RULE_GROUPS, TIMES, WEATHER } from './catalog.js';

const ACTIONS = ['start', 'stop', 'restart'];

const PLAYER_COMMANDS = {
  'whitelist-add': 'whitelist add',
  'whitelist-remove': 'whitelist remove',
  op: 'op',
  deop: 'deop',
  kick: 'kick',
  ban: 'ban',
  pardon: 'pardon',
};
// So lange nach der letzten Änderung gilt eine Backup-Datei als noch nicht fertig.
const WRITING_MS = 15_000;
const BACKUP_TIMEOUT_MS = 8 * 60_000;
const DAY = 24_000;
const MAX_PLACES = 100;
const PLACE_COLORS = 6;
const LOG_FILE = /^[\w-][\w.-]*\.log(\.gz)?$/;
// Ab hier ist der Server bereit. Die Zeilen nach dem Oder kommen erst danach und fangen es ab, falls Minecraft „Done“ einmal anders schreibt.
const READY = /\]: Done \(|RCON Client|logged in with entity id|joined the game|lost connection/;
// Schon vor „Done“ kann jemand anklopfen, dann steht die IP-Adresse im Log. Passwörter schreibt der Container beim Einrichten.
const PRIVATE = /\d+(\.\d+){3}|\/\[?[\da-f]*:[\da-f:]+|UUID of player|passwor[dt]/i;
// So beginnen oder enden die Antworten von Minecraft, wenn ein Befehl nicht geklappt hat.
const FAILED = /^(No |Unable|Can't|Unknown|Incorrect|Invalid|Expected|Target has no|Time marker|Found no)|<--\[HERE\]/;

export function parsePlayers(answer) {
  const names = answer.slice(answer.indexOf(':') + 1).trim();
  return names ? names.split(/,\s*/) : [];
}

function pick(list, value) {
  if (!list.includes(value)) throw new UserError(400, 'Diese Auswahl gibt es nicht.');
  return value;
}

// Text, den jemand eintippt und der im Spiel landet
function plainText(text, max, message) {
  if (typeof text !== 'string' || !text.trim() || text.length > max || /[\p{Cc}\p{Cs}§]/u.test(text)) throw new UserError(400, message);
  return text.trim();
}

function coordinate(value) {
  if (!Number.isInteger(value) || Math.abs(value) > 29_999_984) throw new UserError(400, 'Diese Koordinaten gibt es nicht.');
  return value;
}

function playerName(name) {
  if (typeof name !== 'string' || !/^\w{1,16}$/.test(name)) throw new UserError(400, 'Das ist kein gültiger Minecraft-Name.');
  return name;
}

export function createMinecraft({ host, gamePort, rconPort, rconPassword, container, backupContainer, dockerUrl, dataDir, backupDir, stateDir, writingMs = WRITING_MS, worldOptions }) {
  const docker = createDocker(dockerUrl, container);
  const backupDocker = createDocker(dockerUrl, backupContainer);
  const rcon = createRcon({ host, port: rconPort, password: rconPassword });
  const worldDir = join(dataDir, 'world');
  const map = createMap({ worldDir, cacheDir: join(stateDir, 'map') });
  const files = createPlayers({ dataDir });
  const places = createStore(join(stateDir, 'places.json'), []);
  const address = createStore(join(stateDir, 'address.json'), '');
  const events = createEvents({
    run: async (command) => (await run(command)).answer,
    positions,
    announce,
    onError: (err) => console.error(err),
  });
  let busy = null;
  let lastError = null;
  let backupRequested = null;
  const settings = createSettings({
    dataDir,
    env: async () => Object.fromEntries((await docker.inspect()).Config.Env.map((entry) => [entry.slice(0, entry.indexOf('=')), entry.slice(entry.indexOf('=') + 1)])),
  });
  const folders = createFiles({
    dataDir,
    secret: rconPassword,
    level: async () => (await settings.properties().catch(() => ({})))['level-name'],
    stopped: async () => !(await docker.inspect()).State.Running,
    idle,
    free: worldOptions?.free,
  });
  const worlds = createWorlds({
    dataDir,
    backupDir,
    stateDir,
    docker,
    async backup() {
      const since = Date.now();
      startBackup();
      let found;
      do {
        await new Promise((resolve) => setTimeout(resolve, writingMs / 10));
        found = await backups();
      } while (found.running);
      if (!(found.files[0]?.time >= since)) throw new UserError(502, 'Das Backup vorher hat nicht geklappt. Schau in Portainer in die Logs von „minecraft-backup“.');
      return join(backupDir, found.files[0].name);
    },
    lastBackup: async () => (await backups()).files[0]?.size ?? 0,
    async isReady() {
      await ping({ host, port: gamePort });
      return (await rcon('list')).startsWith('There are');
    },
    async leave() {
      if (events.state()) await events.cancel().catch((err) => console.error(err));
      await announce('Der Server geht kurz aus, die Welt wird geändert.', true).catch((err) => console.error(err));
    },
    async changed(kind) {
      events.forget();
      newWeather = null;
      await map.clear();
      // In einer neuen Welt zeigen die alten Orte ins Nichts.
      if (kind === 'world' || kind === 'upload') places.set([]);
    },
    report(text) { lastError = text; },
    ...worldOptions,
  });
  const restarter = createRestarter({
    file: join(stateDir, 'restart.json'),
    async obstacle() {
      if (worlds.job()) return 'backup';
      if (!(await docker.inspect()).State.Running) return 'stopped';
      return (await backups().catch(() => null))?.running ? 'backup' : null;
    },
    announce: (text, big) => announce(text, big).catch((err) => console.error(err)),
    run: (name) => perform(name),
    onError(err) {
      console.error(err);
      lastError = `Der geplante Neustart oder Stopp hat nicht geklappt: ${err.message}`;
    },
  });

  // Minecraft kennt keinen Befehl für die Op-Liste, deshalb kommen alle drei Listen aus den Dateien.
  async function lists() {
    const names = async (file) => JSON.parse(await readFile(join(dataDir, file), 'utf8')).map((entry) => entry.name);
    const [whitelist, ops, banned] = await Promise.all(['whitelist.json', 'ops.json', 'banned-players.json'].map(names));
    return { whitelist, ops, banned };
  }

  async function backups() {
    const names = (await readdir(backupDir)).filter((name) => /\.(tar\.\w+|tgz)$/.test(name));
    const files = await Promise.all(names.map(async (name) => {
      const { size, mtimeMs } = await stat(join(backupDir, name));
      return { name, size, time: mtimeMs };
    }));
    files.sort((a, b) => b.time - a.time);
    if (backupRequested && files[0]?.time > backupRequested) backupRequested = null;
    if (backupRequested && Date.now() - backupRequested > BACKUP_TIMEOUT_MS) {
      backupRequested = null;
      lastError = 'Es ist kein neues Backup aufgetaucht. Schau in Portainer in die Logs von „minecraft-backup“.';
    }
    return { running: backupRequested !== null || Date.now() - (files[0]?.time ?? 0) < writingMs, files };
  }

  async function status() {
    const [inspect, game] = await Promise.allSettled([docker.inspect(), ping({ host, port: gamePort })]);
    const running = inspect.value?.State.Running;
    const online = game.status === 'fulfilled';
    if (inspect.value && !running) events.forget();
    const [stats, list, tick, known, saved] = await Promise.allSettled([
      running ? docker.stats() : null,
      online ? rcon('list') : null,
      online ? rcon('tick query') : null,
      lists(),
      backups(),
    ]);
    const problems = [];
    if (lastError) problems.push(lastError);
    if (!inspect.value) problems.push('Docker ist nicht erreichbar. Läuft der Container „panel-socket-proxy“?');
    if (list.status === 'rejected') problems.push(list.reason instanceof UserError ? list.reason.message : 'Die Spielerliste ist gerade nicht abrufbar (RCON).');

    if (!known.value) problems.push('Whitelist und Ops sind nicht lesbar. Ist der Ordner „data“ im Stack eingebunden?');
    if (!saved.value) problems.push('Die Backups sind nicht lesbar. Ist der Ordner „backups“ im Stack eingebunden?');

    return {
      state: online ? 'online' : running ? 'starting' : inspect.value ? 'offline' : 'unknown',
      busy: busy ?? (worlds.job() && 'world'),
      job: worlds.job(),
      problems,
      address: address.get(),
      startedAt: running ? inspect.value.State.StartedAt : null,
      game: game.value ?? null,
      stats: stats.value ?? null,
      tickMs: tick.value ? Number(tick.value.match(/per tick: ([\d.]+) ?ms/)?.[1] ?? NaN) || null : null,
      event: events.state(),
      players: list.value ? parsePlayers(list.value) : [],
      ...(known.value ?? { whitelist: [], ops: [], banned: [] }),
      backups: saved.value ?? null,
      ...restarter.state(),
    };
  }

  // Unter welchem Namen Freunde beitreten. Nur zum Anzeigen, leer blendet es aus.
  async function setAddress({ value }) {
    if (typeof value !== 'string' || (value && !/^[a-z\d]([a-z\d.-]{0,251}[a-z\d])?(:\d{1,5})?$/i.test(value))) throw new UserError(400, 'Das ist keine Adresse. So sieht sie aus: name.duckdns.org');
    address.set(value);
    return { ok: true };
  }

  async function action({ name, delay = 0 }) {
    if (!ACTIONS.includes(name)) throw new UserError(400, 'Unbekannte Aktion.');
    if (delay === 0) return perform(name);
    if (busy || worlds.job() || name === 'start') throw new UserError(409, 'Das geht gerade nicht. Bitte kurz warten.');
    await restarter.start(name, delay);
    return { ok: true };
  }

  function idle() {
    if (busy || worlds.job()) throw new UserError(409, 'Es läuft schon eine Aktion. Bitte kurz warten.');
  }

  function perform(name) {
    idle();
    restarter.cancel();
    busy = name;
    lastError = null;
    // Nicht abwarten: Stoppen kann 90 Sekunden dauern, so lange hält der Reverse Proxy keine Anfrage offen.
    docker.action(name)
      .catch((err) => {
        console.error(err);
        lastError = `Die letzte Aktion hat nicht geklappt: ${err.message}`;
      })
      .finally(() => { busy = null; });
    return { ok: true };
  }

  async function command({ command }) {
    if (typeof command !== 'string') throw new UserError(400, 'Befehl fehlt.');
    const text = command.trim().replace(/^\//, '');
    if (!text || /[\r\n\0]/.test(text) || Buffer.byteLength(text) > 1400) throw new UserError(400, 'Der Befehl ist leer oder zu lang.');
    return run(text);
  }

  function player({ name, action }) {
    if (!Object.hasOwn(PLAYER_COMMANDS, action)) throw new UserError(400, 'Unbekannte Aktion.');
    return run(`${PLAYER_COMMANDS[action]} ${playerName(name)}`);
  }

  // Für Spieler, die gerade online sind. "value" kommt immer aus einer festen Liste.
  const CONTROLS = {
    gamemode: (name, { value }) => must(`gamemode ${pick(GAMEMODES, value)} ${name}`),
    teleport: (name, { value }) => must(`tp ${name} ${playerName(value)}`),
    give(name, { value, count }) {
      if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) throw new UserError(400, `Die Anzahl muss zwischen 1 und ${MAX_COUNT} liegen.`);
      return must(`give ${name} minecraft:${pick(ITEM_IDS, value)} ${count}`);
    },
    effect: (name, { value, duration }) => must(`effect give ${name} minecraft:${pick(Object.keys(EFFECTS), value)} ${pick(EFFECT_DURATIONS, duration)} ${EFFECTS[value].level} true`),
    async heal(name) {
      await must(`effect give ${name} minecraft:instant_health 1 10 true`);
      await must(`effect give ${name} minecraft:saturation 1 20 true`);
    },
    async 'clear-effects'(name) {
      const { answer } = await run(`effect clear ${name}`);
      if (!answer.startsWith('Target has no effects')) check(answer);
    },
    async 'death-spot'(name) {
      const { answer } = await run(`data get entity ${name} LastDeathLocation`);
      if (answer.startsWith('Found no')) throw new UserError(409, `${name} ist in dieser Welt noch nie gestorben.`);
      check(answer);
      const [, x, y, z] = answer.match(/pos: \[I; (-?\d+), (-?\d+), (-?\d+)\]/) ?? [];
      const [, dimension] = answer.match(/dimension: "([a-z0-9_.:/-]+)"/) ?? [];
      if (!x || !dimension) throw new UserError(502, 'Der Todesort ließ sich nicht lesen.');
      if (Number(y) < (dimension === 'minecraft:overworld' ? -64 : 0)) throw new UserError(409, `${name} ist ins Leere gefallen. Dort ist kein Boden.`);
      await must(`execute in ${dimension} run tp ${name} ${Number(x) + .5} ${y} ${Number(z) + .5}`);
    },
  };

  const tp = (name, { dimension, x, y, z }) => must(`execute in minecraft:${dimension} run tp ${name} ${x + .5} ${y} ${z + .5}`);
  Object.assign(CONTROLS, {
    place: (name, { value }) => tp(name, findPlace(value)),
    spot: async (name, spot) => tp(name, await ground(spot)),
  });

  // Der oberste Block an dieser Stelle, auf dem man sicher stehen kann.
  async function ground({ dimension, x, z }) {
    const top = await map.surface(pick(DIMENSIONS, dimension), coordinate(x), coordinate(z));
    if (!top) throw new UserError(409, 'Dort war noch niemand, die Karte kennt den Boden nicht.');
    if (top.lava) throw new UserError(409, 'Dort ist Lava.');
    return { dimension, x, y: top.y + 1, z };
  }

  function findPlace(id) {
    const place = places.get().find((entry) => entry.id === id);
    if (!place) throw new UserError(404, 'Diesen Ort gibt es nicht mehr.');
    return place;
  }

  async function positions() {
    const online = parsePlayers((await run('list')).answer);
    const list = await Promise.all(online.map(async (name) => {
      const [position, dimension] = await Promise.all(['Pos', 'Dimension'].map(async (path) => (await run(`data get entity ${name} ${path}`)).answer));
      const [x, y, z] = position.match(/-?[\d.]+(?:E-?\d+)?(?=d)/g) ?? [];
      const [, where] = dimension.match(/"minecraft:(\w+)"$/) ?? [];
      return z && where ? { name, dimension: where, x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) } : null;
    }));
    return list.filter(Boolean);
  }

  async function getMap() {
    const online = await ping({ host, port: gamePort }).catch(() => null);
    const [regions, players] = await Promise.all([map.regions(), online ? positions().catch(() => []) : []]);
    return { regions, players, places: places.get(), event: events.state() };
  }

  async function tile(req, res) {
    const query = new URL(req.url, 'http://panel').searchParams;
    const [x, z] = ['x', 'z'].map((key) => coordinate(/^-?\d{1,5}$/.test(query.get(key)) ? Number(query.get(key)) : NaN));
    const image = await map.tile(pick(DIMENSIONS, query.get('dimension')), x, z);
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': image.length });
    res.end(image);
  }

  async function changePlaces({ remove, add }) {
    if (remove !== undefined) {
      const { id } = findPlace(remove);
      places.set(places.get().filter((entry) => entry.id !== id));
      return places.get();
    }
    if (!add || typeof add !== 'object') throw new UserError(400, 'Der Ort fehlt.');
    const name = plainText(add.name, 30, 'Der Name ist leer, länger als 30 Zeichen oder enthält Sonderzeichen.');
    if (!Number.isInteger(add.color) || add.color < 0 || add.color >= PLACE_COLORS) throw new UserError(400, 'Diese Farbe gibt es nicht.');
    let spot;
    if (add.player === undefined) {
      spot = await ground(add);
    } else {
      const player = playerName(add.player);
      spot = (await positions()).find((entry) => entry.name === player);
      if (!spot) throw new UserError(409, 'Der Spieler ist gerade nicht online.');
    }
    if (places.get().length >= MAX_PLACES) throw new UserError(409, `Mehr als ${MAX_PLACES} Orte gehen nicht.`);
    places.set([...places.get(), { id: randomUUID(), name, color: add.color, dimension: spot.dimension, x: spot.x, y: spot.y, z: spot.z }]);
    return places.get();
  }

  async function inspect({ name }) {
    const { answer } = await run(`data get entity ${playerName(name)}`).catch(() => ({ answer: '' }));
    if (answer.startsWith(`${name} has the following entity data: {`)) return { online: true, ...parsePlayer(answer) };
    return { online: false, ...await files.saved(name) };
  }

  async function event({ name, place }) {
    if (name === 'cancel') await events.cancel();
    else await events.start(pick(['fireworks', 'treasure', 'race'], name), name === 'race' ? findPlace(place) : undefined);
    return { ok: true };
  }

  async function logFiles() {
    const names = (await readdir(join(dataDir, 'logs')).catch(() => [])).filter((name) => LOG_FILE.test(name));
    const list = await Promise.all(names.map(async (name) => {
      const { size, mtimeMs } = await stat(join(dataDir, 'logs', name));
      return { name, size, time: mtimeMs };
    }));
    return list.sort((a, b) => b.time - a.time);
  }

  async function logFile(req, res) {
    const name = new URL(req.url, 'http://panel').searchParams.get('file');
    if (!(await logFiles()).some((file) => file.name === name)) throw new UserError(404, 'Dieses Log gibt es nicht mehr.');
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    const steps = [createReadStream(join(dataDir, 'logs', name)), ...(name.endsWith('.gz') ? [createGunzip()] : []), res];
    await pipeline(steps).catch((err) => {
      if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err;
    });
  }

  async function control({ name, action, ...options }) {
    if (!Object.hasOwn(CONTROLS, action)) throw new UserError(400, 'Unbekannte Aktion.');
    await CONTROLS[action](playerName(name), options);
    return { ok: true };
  }

  // Minecraft blendet das Wetter über Sekunden ein, ohne Spieler steht die Zeit sogar still. Bis dahin gilt das gewählte.
  let newWeather = null;
  const gameTime = async () => Number((await run('time query gametime')).answer.match(/\d+/)?.[0] ?? NaN);

  async function world() {
    const ask = async (command, pattern) => (await run(command)).answer.match(pattern)?.[1] ?? null;
    const passed = async (kind) => (await run(`execute if predicate {"condition":"minecraft:weather_check","${kind}":true}`)).answer.startsWith('Test passed');
    const rules = Object.fromEntries(await Promise.all(Object.entries(RULES).map(async ([id, { on }]) => {
      const value = await ask(`gamerule ${id}`, /set to (\S+)$/);
      return [id, value && (on ? value === on : Number(value))];
    })));
    const time = await ask('time query time', /at (\d+) tick/);
    if (newWeather && !(await gameTime() < newWeather.until)) newWeather = null;
    const weather = newWeather?.value ?? (await passed('thundering') ? 'thunder' : await passed('raining') ? 'rain' : 'clear');
    return { rules, weather, time: time && Number(time), difficulty: (await ask('difficulty', /is (\w+)$/))?.toLowerCase() ?? null };
  }

  const WORLD = {
    async time({ value }) {
      const target = TIMES[pick(Object.keys(TIMES), value)];
      const now = check((await run('time query minecraft:day')).answer).match(/at (\d+) tick/)?.[1];
      if (!now) throw new UserError(502, 'Die Uhrzeit im Spiel ließ sich nicht lesen.');
      // Vorspulen statt setzen, sonst finge die Zählung der Tage von vorn an.
      await must(`time add ${(target - now % DAY + DAY) % DAY}`);
    },
    async weather({ value }) {
      await must(`weather ${pick(WEATHER, value)}`);
      newWeather = { value, until: await gameTime() + 200 };
    },
    async difficulty({ value }) {
      const { answer } = await run(`difficulty ${pick(DIFFICULTIES, value)}`);
      if (!/already/.test(answer)) check(answer);
    },
    rule({ value, on, number }) {
      const rule = RULES[pick(Object.keys(RULES), value)];
      if (!rule.on) {
        if (!Number.isInteger(number) || number < rule.min || number > rule.max) throw new UserError(400, `Der Wert muss zwischen ${rule.min} und ${rule.max} liegen.`);
        return must(`gamerule ${value} ${number}`);
      }
      if (typeof on !== 'boolean') throw new UserError(400, 'An oder aus fehlt.');
      return must(`gamerule ${value} ${on ? rule.on : rule.off}`);
    },
    async 'reset-rules'() {
      for (const [id, { standard }] of Object.entries(RULES)) {
        const { answer } = await run(`gamerule ${id}`);
        // Regeln, die diese Version nicht kennt, überspringen.
        if (/set to \S+$/.test(answer) && !answer.endsWith(` ${standard}`)) await must(`gamerule ${id} ${standard}`);
      }
    },
  };

  async function changeWorld({ set, ...options }) {
    if (!Object.hasOwn(WORLD, set)) throw new UserError(400, 'Unbekannte Einstellung.');
    await WORLD[set](options);
    return world();
  }

  async function announce(text, big) {
    // "say" ersetzt @a, @e und so weiter durch Spielernamen. Das unsichtbare Zeichen dahinter verhindert das.
    await must(`say ${text.replaceAll('@', '@\u200c')}`);
    if (!big) return;
    // Große Schrift ist nach etwa 30 Zeichen breiter als der Bildschirm, dann die kleinere Zeile nehmen.
    const [large, small] = text.length > 30 ? ['', text] : [text, ''];
    await run('title @a times 10 70 20');
    await run(`title @a subtitle ${JSON.stringify({ text: small })}`);
    await run(`title @a title ${JSON.stringify({ text: large })}`);
  }

  async function message({ text, big }) {
    const max = big ? 80 : 200;
    const clean = plainText(text, max, `Die Nachricht ist leer, länger als ${max} Zeichen oder enthält Sonderzeichen, die Minecraft nicht kennt.`);
    await announce(clean, Boolean(big));
    return { ok: true };
  }

  async function cancel() {
    if (!restarter.cancel('Abgebrochen, es geht weiter!')) throw new UserError(409, 'Es läuft gerade kein Countdown.');
    return { ok: true };
  }

  function schedule(body) {
    restarter.save(body);
    return { ok: true };
  }

  // Was ein Reset wegnimmt, und was man zur Bestätigung eintippen muss
  const RESETS = {
    nether: async () => ({ word: 'Nether', items: ['world/dimensions/minecraft/the_nether'] }),
    end: async () => ({ word: 'Ende', items: ['world/dimensions/minecraft/the_end'] }),
    world: async ({ remove }) => ({ word: remove ? 'Löschen' : 'Neue Welt', items: ['world'] }),
    upload: async () => ({ word: 'Ersetzen', items: ['world'], uploaded: true }),
    async player({ player }) {
      const name = playerName(player), uuid = [...await files.names()].find(([, known]) => known === name)?.[0];
      if (!/^[0-9a-f-]{36}$/.test(uuid ?? '')) throw new UserError(404, `${name} war noch nie auf dem Server.`);
      return { word: name, items: ['data/ID.dat', 'data/ID.dat_old', 'stats/ID.json', 'advancements/ID.json'].map((file) => `world/players/${file.replace('ID', uuid)}`) };
    },
    async restore({ file }) {
      if (!(await backups()).files.some((entry) => entry.name === file)) throw new UserError(404, 'Dieses Backup gibt es nicht mehr.');
      return { word: 'Zurückspielen', items: ['world'], archive: file };
    },
  };

  function confirmed(typed, word) {
    if (typeof typed !== 'string' || typed.trim().toLowerCase() !== word.toLowerCase()) throw new UserError(400, `Tippe zur Bestätigung „${word}“ ein.`);
  }

  async function reset({ kind, confirm, ...options }) {
    const { word, ...change } = await RESETS[pick(Object.keys(RESETS), kind)](options);
    confirmed(confirm, word);
    const { 'level-name': folder = 'world' } = await settings.properties().catch(() => ({}));
    if (folder !== 'world') throw new UserError(409, `Die Welt liegt im Ordner „${folder}“, das Panel kennt nur „world“.`);
    if (restarter.state().countdown) throw new UserError(409, 'Der Server startet oder stoppt gleich. Warte das ab oder brich es ab.');
    if ((await backups()).running) throw new UserError(409, 'Es läuft gerade ein Backup. Versuch es gleich noch einmal.');
    idle();
    lastError = null;
    await worlds.start({ kind, ...change });
    return { ok: true };
  }

  async function removeOld({ name, confirm }) {
    confirmed(confirm, 'Löschen');
    idle();
    await worlds.remove(name);
    return worlds.old();
  }

  async function saveSettings({ values }) {
    idle();
    await settings.save(values);
    return settings.list();
  }

  const query = (req, key) => new URL(req.url, 'http://panel').searchParams.get(key);

  function startBackup() {
    backupRequested = Date.now();
    // Der Backup-Container sichert nach jedem Start. So braucht das Panel kein "exec", also keine fremden Befehle im Container.
    backupDocker.action('restart').catch((err) => {
      console.error(err);
      backupRequested = null;
      lastError = `Das Backup ließ sich nicht starten: ${err.message}`;
    });
  }

  async function backup() {
    idle();
    const online = await ping({ host, port: gamePort }).catch(() => null);
    if (!online) throw new UserError(409, 'Für ein Backup muss der Server laufen.');
    if (restarter.state().countdown) throw new UserError(409, 'Der Server startet oder stoppt gleich. Ein Backup geht danach wieder.');
    // Ein Neustart mitten im Backup würde eine kaputte Datei hinterlassen.
    if ((await backups()).running || backupRequested) throw new UserError(409, 'Es läuft schon ein Backup.');
    lastError = null;
    startBackup();
    return { ok: true };
  }

  async function download(req, res) {
    const name = new URL(req.url, 'http://panel').searchParams.get('file');
    const { files, running } = await backups();
    const file = files.find((entry) => entry.name === name);
    if (!file) throw new UserError(404, 'Dieses Backup gibt es nicht mehr.');
    if (running && file === files[0]) throw new UserError(409, 'Dieses Backup wird gerade noch geschrieben.');
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': file.size,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    });
    await pipeline(createReadStream(join(backupDir, name)), res).catch((err) => {
      // Abgebrochene Downloads sind kein Fehler.
      if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err;
    });
  }

  async function run(text) {
    try {
      return { answer: (await rcon(text)).replace(/§./g, '') };
    } catch (err) {
      if (err instanceof UserError) throw err;
      console.error(err);
      throw new UserError(502, 'Der Server nimmt gerade keine Befehle an. Läuft er schon?');
    }
  }

  function check(answer) {
    if (/^No (player|entity) was found/.test(answer)) throw new UserError(409, 'Der Spieler ist gerade nicht online.');
    if (FAILED.test(answer)) throw new UserError(502, `Minecraft sagt: ${answer}`);
    return answer;
  }
  const must = async (command) => check((await run(command)).answer);

  async function logs(req, res, { wanted = () => true, range, last = () => false } = {}) {
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    let source;
    try {
      source = await docker.logs(abort.signal, range);
    } catch (err) {
      if (abort.signal.aborted) return;
      throw err;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
    res.write('retry: 5000\n\n');
    const keepAlive = setInterval(() => res.write(':\n\n'), 25_000);
    const lines = createInterface({ input: source });
    // readline reicht Fehler der Quelle weiter, ohne Handler würde das Panel abstürzen.
    lines.on('error', () => lines.close());
    let over = false;
    lines.on('line', (raw) => {
      if (over) return;
      const line = stripVTControlCharacters(raw).replace(/\r/g, '');
      if (wanted(line)) res.write(`data: ${line}\n\n`);
      over = last(line);
    });
    lines.on('close', () => { clearInterval(keepAlive); res.end(); });
  }

  // Nur was seit dem letzten Start kam, bis der Server bereit ist. Danach bleibt die Verbindung offen, aber still, sonst verbindet sich der Browser endlos neu.
  // shortcut: Hat Docker den Anfang des Logs schon weggeworfen, endet es erst an der ersten Zeile aus READY oder dem Chat. Uhrzeiten vergleichen, falls das stört.
  async function startLog(req, res) {
    const { StartedAt } = (await docker.inspect()).State;
    if (res.destroyed) return;
    const ready = (line) => READY.test(line) || Boolean(chatEvent(line));
    // Auf den Bruchteil genau, sonst rutschen bei einem Neustart die letzten Zeilen von vorher mit hinein.
    const since = `${Math.max(0, Math.floor(Date.parse(StartedAt) / 1000))}.${(StartedAt.match(/\.(\d+)/)?.[1] ?? '').padEnd(9, '0')}`;
    await logs(req, res, { range: `since=${since}`, wanted: (line) => line.includes(']: Done (') || !(ready(line) || PRIVATE.test(line) || line.includes(rconPassword)), last: ready });
  }

  return {
    'GET status': status,
    'POST action': action,
    'POST address': setAddress,
    'POST command': command,
    'POST player': player,
    'POST control': control,
    'GET world': world,
    'POST world': changeWorld,
    'POST message': message,
    'POST cancel': cancel,
    'POST schedule': schedule,
    'POST backup': backup,
    'POST reset': reset,
    'GET old': worlds.old,
    'POST old': removeOld,
    'GET saves': files.saves,
    'GET settings': () => settings.list(),
    'POST settings': saveSettings,
    'GET catalog': () => ({
      effects: Object.entries(EFFECTS).map(([id, { label }]) => [id, label]),
      rules: Object.entries(RULE_GROUPS).map(([group, rules]) => [group, Object.entries(rules).map(([id, { label, hint, min, max }]) => ({ id, label, hint, min, max }))]),
    }),
    'GET map': getMap,
    'GET stats': files.stats,
    'GET logfiles': logFiles,
    'POST files': folders.open,
    'POST folder': folders.folder,
    'POST rename': folders.rename,
    'POST remove': folders.remove,
    'UPLOAD file': (req) => folders.save({ path: query(req, 'path'), time: query(req, 'time') }, req, Number(req.headers['content-length'])),
    'STREAM file': (req, res) => folders.download(query(req, 'path'), res),
    'POST places': changePlaces,
    'POST inspect': inspect,
    'POST event': event,
    'STREAM tile': tile,
    'STREAM logfile': logFile,
    'STREAM download': download,
    'STREAM logs': (req, res) => logs(req, res),
    'STREAM startlog': startLog,
    // Nur Chat-Zeilen: Im ganzen Log stehen auch IP-Adressen und Befehle.
    'STREAM chat': (req, res) => logs(req, res, { wanted: chatEvent }),
  };
}
