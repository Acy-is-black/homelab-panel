import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { createDocker } from '../docker.js';
import { UserError } from '../errors.js';
import { ping } from '../ping.js';
import { createRcon } from '../rcon.js';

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

export function parsePlayers(answer) {
  const names = answer.slice(answer.indexOf(':') + 1).trim();
  return names ? names.split(/,\s*/) : [];
}

export function createMinecraft({ host, gamePort, rconPort, rconPassword, container, backupContainer, dockerUrl, dataDir, backupDir }) {
  const docker = createDocker(dockerUrl, container);
  const backupDocker = createDocker(dockerUrl, backupContainer);
  const rcon = createRcon({ host, port: rconPort, password: rconPassword });
  let busy = null;
  let lastError = null;
  let backupRequested = null;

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
    return { running: backupRequested !== null || Date.now() - (files[0]?.time ?? 0) < WRITING_MS, files };
  }

  async function status() {
    const [inspect, game] = await Promise.allSettled([docker.inspect(), ping({ host, port: gamePort })]);
    const running = inspect.value?.State.Running;
    const online = game.status === 'fulfilled';
    const [stats, list, known, saved] = await Promise.allSettled([
      running ? docker.stats() : null,
      online ? rcon('list') : null,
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
      busy,
      problems,
      startedAt: running ? inspect.value.State.StartedAt : null,
      game: game.value ?? null,
      stats: stats.value ?? null,
      players: list.value ? parsePlayers(list.value) : [],
      ...(known.value ?? { whitelist: [], ops: [], banned: [] }),
      backups: saved.value ?? null,
    };
  }

  function action({ name }) {
    if (!ACTIONS.includes(name)) throw new UserError(400, 'Unbekannte Aktion.');
    if (busy) throw new UserError(409, 'Es läuft schon eine Aktion. Bitte kurz warten.');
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
    if (typeof name !== 'string' || !/^\w{1,16}$/.test(name)) throw new UserError(400, 'Das ist kein gültiger Minecraft-Name.');
    return run(`${PLAYER_COMMANDS[action]} ${name}`);
  }

  async function backup() {
    const online = await ping({ host, port: gamePort }).catch(() => null);
    if (!online) throw new UserError(409, 'Für ein Backup muss der Server laufen.');
    // Ein Neustart mitten im Backup würde eine kaputte Datei hinterlassen.
    if ((await backups()).running || backupRequested) throw new UserError(409, 'Es läuft schon ein Backup.');
    backupRequested = Date.now();
    lastError = null;
    // Der Backup-Container sichert nach jedem Start. So braucht das Panel kein "exec", also keine fremden Befehle im Container.
    backupDocker.action('restart').catch((err) => {
      console.error(err);
      backupRequested = null;
      lastError = `Das Backup ließ sich nicht starten: ${err.message}`;
    });
    return { ok: true };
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

  async function logs(req, res) {
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    let source;
    try {
      source = await docker.logs(abort.signal);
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
    lines.on('line', (line) => res.write(`data: ${stripVTControlCharacters(line).replace(/\r/g, '')}\n\n`));
    lines.on('close', () => { clearInterval(keepAlive); res.end(); });
  }

  return {
    'GET status': status,
    'POST action': action,
    'POST command': command,
    'POST player': player,
    'POST backup': backup,
    'STREAM logs': logs,
  };
}
