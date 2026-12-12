import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { createDocker } from '../docker.js';
import { UserError } from '../errors.js';
import { ping } from '../ping.js';
import { createRcon } from '../rcon.js';

const ACTIONS = ['start', 'stop', 'restart'];

export function parsePlayers(answer) {
  const names = answer.slice(answer.indexOf(':') + 1).trim();
  return names ? names.split(/,\s*/) : [];
}

export function createMinecraft({ host, gamePort, rconPort, rconPassword, container, dockerUrl }) {
  const docker = createDocker(dockerUrl, container);
  const rcon = createRcon({ host, port: rconPort, password: rconPassword });
  let busy = null;
  let lastError = null;

  async function status() {
    const [inspect, game] = await Promise.allSettled([docker.inspect(), ping({ host, port: gamePort })]);
    const running = inspect.value?.State.Running;
    const online = game.status === 'fulfilled';
    const [stats, list] = await Promise.allSettled([
      running ? docker.stats() : null,
      online ? rcon('list') : null,
    ]);
    const problems = [];
    if (lastError) problems.push(lastError);
    if (!inspect.value) problems.push('Docker ist nicht erreichbar. Läuft der Container „panel-socket-proxy“?');
    if (list.status === 'rejected') problems.push(list.reason instanceof UserError ? list.reason.message : 'Die Spielerliste ist gerade nicht abrufbar (RCON).');

    return {
      state: online ? 'online' : running ? 'starting' : inspect.value ? 'offline' : 'unknown',
      busy,
      problems,
      startedAt: running ? inspect.value.State.StartedAt : null,
      game: game.value ?? null,
      stats: stats.value ?? null,
      players: list.value ? parsePlayers(list.value) : [],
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
    'STREAM logs': logs,
  };
}
