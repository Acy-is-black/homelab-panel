import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { UserError } from './errors.js';

const WARN_MS = 5 * 60_000;
const DELAYS = [60, 300, 600];
// Bei so vielen Sekunden Rest gibt es eine Nachricht im Spiel.
const STEPS = [600, 300, 120, 60, 30, 10, 5, 4, 3, 2, 1];
const WORD = { restart: 'Neustart', stop: 'Server stoppt' };

const inWords = (seconds) => {
  const [count, word] = seconds < 60 ? [seconds, 'Sekunde'] : [seconds / 60, 'Minute'];
  return `${count} ${word}${count === 1 ? '' : 'n'}`;
};

// Über Datumsfelder statt "+ 24 Stunden", damit die Uhrzeit bei Sommer- und Winterzeit stimmt. Zeitzone: TZ aus compose.yaml.
export function nextRun(time, after) {
  const [hours, minutes] = time.split(':').map(Number);
  const next = new Date(after);
  next.setHours(hours, minutes, 0, 0);
  if (next <= after) {
    next.setDate(next.getDate() + 1);
    next.setHours(hours, minutes, 0, 0);
  }
  return next.getTime();
}

// Countdown mit Warnung im Spiel und täglicher Neustart.
// obstacle() → 'stopped', 'backup' oder null; announce(text, big); run(name) führt die Aktion aus.
export function createRestarter({ file, obstacle, announce, run, onError }) {
  let schedule = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { enabled: false, time: '04:00' };
  let next = nextRun(schedule.time, Date.now());
  let countdown = null;
  let finishing = false;

  const begin = (name, at) => { countdown = { name, at, last: Infinity }; };

  async function beginDaily(at) {
    if (countdown || await obstacle() === 'stopped' || countdown || !schedule.enabled) return;
    begin('restart', at);
  }

  async function finish() {
    const current = countdown;
    const reason = await obstacle();
    if (countdown !== current) return; // inzwischen abgebrochen
    if (reason === 'backup') {
      begin(current.name, Date.now() + 60_000);
      return announce('Ein Backup läuft noch. Es geht danach weiter.');
    }
    countdown = null;
    if (reason !== 'stopped') await run(current.name);
  }

  function tick() {
    const now = Date.now();
    if (schedule.enabled && now >= next - WARN_MS) {
      const at = next;
      next = nextRun(schedule.time, at);
      // Nach dem Aufwachen aus dem Ruhezustand nichts nachholen.
      if (now < at) beginDaily(at).catch(onError);
    }
    if (!countdown || finishing) return;
    const left = Math.ceil((countdown.at - now) / 1000);
    if (left <= 0) {
      finishing = true;
      finish().catch((err) => { countdown = null; onError(err); }).finally(() => { finishing = false; });
      return;
    }
    const step = STEPS.findLast((s) => s >= left && s < countdown.last);
    if (step === undefined) return;
    countdown.last = step;
    // Beim Einstieg mitten in einem Countdown keine falsche Zeit ansagen.
    if (step - left <= (step >= 60 ? 10 : 1)) announce(`${WORD[countdown.name]} in ${inWords(step)}`, step <= 60);
  }
  setInterval(tick, 1000).unref();

  return {
    state: () => ({
      countdown: countdown && { name: countdown.name, left: Math.max(0, countdown.at - Date.now()) },
      schedule: { ...schedule, next: schedule.enabled ? next : null, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    }),

    async start(name, seconds) {
      if (!DELAYS.includes(seconds)) throw new UserError(400, 'Diese Wartezeit gibt es nicht.');
      if (await obstacle() === 'stopped') throw new UserError(409, 'Der Server läuft gerade nicht.');
      if (countdown) throw new UserError(409, 'Es läuft schon ein Countdown.');
      begin(name, Date.now() + seconds * 1000);
    },

    cancel(text) {
      if (!countdown) return false;
      countdown = null;
      if (text) announce(text, true);
      return true;
    },

    save({ enabled, time }) {
      if (typeof enabled !== 'boolean' || typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new UserError(400, 'Bitte eine Uhrzeit wie 04:00 eintragen.');
      const changed = { enabled, time };
      writeFileSync(`${file}.tmp`, JSON.stringify(changed));
      renameSync(`${file}.tmp`, file);
      schedule = changed;
      next = nextRun(time, Date.now());
    },
  };
}
