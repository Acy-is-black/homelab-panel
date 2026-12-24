// Backup zurückspielen und Resets. Gelöscht wird dabei nichts: Was weichen muss, wird in einen Ordner "vorher-…" verschoben.
// Alle Ordner enden auf .tmp, denn solche Namen nimmt der Backup-Container nicht mit.
import { existsSync } from 'node:fs';
import { access, constants, mkdir, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readArchive } from './archive.js';
import { UserError } from './errors.js';
import { createStore } from './store.js';

const NEW = 'panel-neu.tmp';
// Hierhin lädt der Browser eine eigene Welt, als Unterordner "world".
export const UPLOAD = 'welt-upload.tmp';
const TRASH = 'panel-weg.tmp';
// Liegt diese Datei im Datenordner, sichert der Backup-Container, ohne vorher den (gestoppten) Server zu fragen.
const PAUSED = '.paused';
const KEPT = /^vorher-(nether|end|world|player|restore|upload)-\d{8}-\d{6}\.tmp$/;
const RESERVE = 512 * 2 ** 20;
const STOP_MS = 3 * 60_000;
const START_MS = 10 * 60_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const freeSpace = async (dir) => { const { bavail, bsize } = await statfs(dir); return bavail * bsize; };
const gigabytes = (bytes) => `${(bytes / 2 ** 30).toLocaleString('de-DE', { maximumFractionDigits: 1 })} GB`;

export async function needSpace(dir, size, free) {
  const left = await free(dir);
  if (left < size + RESERVE) throw new UserError(409, `Es ist zu wenig Speicher frei: ${gigabytes(left)}, nötig sind etwa ${gigabytes(size + RESERVE)}.`);
}

async function folderSize(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const sizes = await Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => (await stat(join(entry.parentPath, entry.name))).size));
  return sizes.reduce((sum, size) => sum + size, 0);
}

// docker: inspect/action; backup() → Pfad des fertigen Backups; lastBackup() → Größe; isReady() → nimmt Befehle an;
// leave(): vor dem Stoppen; changed(kind): nach jedem Tausch; report(text): Fehler zeigen
export function createWorlds({ dataDir, backupDir, stateDir, docker, backup, lastBackup, isReady, leave, changed, report, free = freeSpace, pollMs = 2000, stopMs = STOP_MS, startMs = START_MS }) {
  // Steht auf der Platte, solange etwas halb fertig ist. Nach einem Absturz räumt das Panel damit auf.
  const journal = createStore(join(stateDir, 'welt.json'), null);
  const at = (...parts) => join(dataDir, ...parts);
  let job = null;

  const isRunning = async () => (await docker.inspect()).State.Running;
  async function until(ms, test) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(pollMs)) if (await test().catch(() => false)) return true;
    return false;
  }

  async function needWrite() {
    try {
      await rm(at(NEW), { recursive: true, force: true });
      await writeFile(at(NEW), '');
      await rm(at(NEW));
      if (existsSync(at('world'))) await access(at('world'), constants.W_OK);
    } catch (err) {
      console.error(err);
      throw new UserError(409, err.code === 'EROFS'
        ? 'Das Panel darf im Minecraft-Ordner nur lesen. Im Stack „panel“ muss hinter „/minecraft/data“ das „:ro“ weg.'
        : 'Das Panel darf im Minecraft-Ordner nicht schreiben. Er muss dem Benutzer 1000 gehören (im Minecraft-Stack: UID und GID 1000).');
    }
  }

  async function stop() {
    let reason;
    await docker.action('stop').catch((err) => { reason = err; });
    if (!await until(stopMs, async () => !await isRunning())) throw new UserError(502, 'Der Server ließ sich nicht stoppen.', { cause: reason });
  }

  async function swap({ kept, items, restore }) {
    for (const item of items) {
      if (existsSync(at(item))) {
        await mkdir(dirname(at(kept, item)), { recursive: true });
        await rename(at(item), at(kept, item));
      }
      if (restore) await rename(at(NEW, item), at(item));
    }
  }

  async function tidy({ kept, items }) {
    for (const name of [NEW, TRASH, PAUSED, UPLOAD]) await rm(at(name), { recursive: true, force: true });
    // Nur leere Ordner: Es liegt nichts mehr darin, weil nie etwas verschoben wurde oder alles zurück ist.
    if (!items.some((item) => existsSync(at(kept, item)))) await rm(at(kept), { recursive: true, force: true });
  }

  // Darf an jeder Stelle abbrechen und noch einmal von vorn laufen.
  async function undo(entry) {
    const moved = entry.items.filter((item) => existsSync(at(entry.kept, item)));
    if (moved.length) {
      if (await isRunning()) await stop();
      await rm(at(TRASH), { recursive: true, force: true });
      for (const item of moved) {
        if (existsSync(at(item))) {
          await mkdir(dirname(at(TRASH, item)), { recursive: true });
          await rename(at(item), at(TRASH, item));
        }
        await rename(at(entry.kept, item), at(item));
      }
      await changed(null);
    }
    await tidy(entry);
    if (entry.running) await docker.action('start');
    journal.set(null);
  }

  // Solange nicht alles wieder an seinem Platz ist, bleibt das Panel gesperrt. Sonst könnte jemand den Server ohne Welt starten.
  async function undoUntilDone(entry) {
    job = { kind: entry.kind, step: 'undo' };
    for (;;) {
      try {
        await undo(entry);
        break;
      } catch (err) {
        console.error(err);
        report(`Das Aufräumen klappt noch nicht, es wird weiter versucht: ${err.message}`);
        await sleep(pollMs * 5);
      }
    }
    job = null;
  }

  async function work(entry, archive) {
    const step = (name) => { job = { kind: entry.kind, step: name }; };
    try {
      if (existsSync(at('world'))) {
        step('backup');
        if (!entry.running) await writeFile(at(PAUSED), '');
        const saved = await backup();
        await rm(at(PAUSED), { force: true });
        step('check');
        if (!(await readArchive(saved)).level && existsSync(at('world', 'level.dat'))) throw new UserError(409, 'Im neuen Backup fehlt die Welt.');
      }
      if (archive) {
        step('check');
        const { size, level } = await readArchive(archive);
        if (!level) throw new UserError(409, 'In diesem Backup ist keine Welt.');
        await needSpace(dataDir, size, free);
        step('unpack');
        await mkdir(at(NEW));
        await readArchive(archive, at(NEW));
      } else if (entry.restore) {
        await rename(at(UPLOAD), at(NEW));
      }
      if (entry.running) {
        step('stop');
        await leave();
        await stop();
      } else if (await isRunning()) {
        throw new UserError(409, 'Der Server wurde inzwischen gestartet.');
      }
      step('swap');
      await swap(entry);
      await changed(entry.kind);
      if (entry.running) {
        step('start');
        await docker.action('start');
        if (!await until(startMs, isReady)) throw new UserError(502, 'Der Server startet damit nicht.');
      }
      journal.set(null);
    } catch (err) {
      console.error(err);
      await undoUntilDone(entry);
      report(`Das hat nicht geklappt, alles ist wieder wie vorher. ${err instanceof UserError ? err.message : `Fehler: ${err.message}`}`);
      return;
    }
    await tidy(entry).catch((err) => console.error(err));
    job = null;
  }

  async function old() {
    const names = (await readdir(dataDir)).filter((name) => KEPT.test(name));
    const list = await Promise.all(names.map(async (name) => ({ name, kind: name.match(KEPT)[1], time: (await stat(at(name))).mtimeMs, size: await folderSize(at(name)).catch(() => 0) })));
    return list.sort((a, b) => b.time - a.time);
  }

  if (journal.get()) {
    undoUntilDone(journal.get()).then(() => report('Das Panel wurde mittendrin unterbrochen. Die Welt ist wieder die alte.'));
  }

  return {
    job: () => job,
    old,

    // items: Pfade im Datenordner, die weichen. archive: Name des Backups, aus dem sie neu kommen. uploaded: Sie kommen aus UPLOAD.
    async start({ kind, items, archive, uploaded }) {
      job = { kind, step: 'backup' };
      try {
        if (uploaded && !existsSync(at(UPLOAD, 'world', 'level.dat'))) throw new UserError(409, 'In der hochgeladenen Welt fehlt die Datei „level.dat“.');
        if (!archive && !uploaded && !items.some((item) => existsSync(at(item)))) throw new UserError(409, 'Da gibt es noch nichts zum Zurücksetzen.');
        if (archive && !/\.(tar\.gz|tgz)$/.test(archive)) throw new UserError(409, 'Nur Backups mit der Endung .tar.gz lassen sich zurückspielen.');
        await needWrite();
        await needSpace(backupDir, await lastBackup(), free);
        const stamp = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().replace(/\D/g, '').slice(0, 14);
        const entry = { kind, items, restore: Boolean(archive || uploaded), running: await isRunning(), kept: `vorher-${kind}-${stamp.slice(0, 8)}-${stamp.slice(8)}.tmp` };
        journal.set(entry);
        work(entry, archive && join(backupDir, archive));
      } catch (err) {
        job = null;
        throw err;
      }
    },

    async remove(name) {
      if (!(await old()).some((entry) => entry.name === name)) throw new UserError(404, 'Diese alte Welt gibt es nicht mehr.');
      await rm(at(name), { recursive: true, force: true });
    },
  };
}
