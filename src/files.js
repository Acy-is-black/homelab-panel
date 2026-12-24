// Reiter „Dateien“: Ordner und Dateien des Minecraft-Servers. Alles bleibt im Datenordner, Verknüpfungen werden nie verfolgt.
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, readFile, realpath, rename, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { UserError } from './errors.js';
import { freeSpace, needSpace, UPLOAD } from './worlds.js';

export const MAX_TEXT = 2 ** 20;
export const MAX_UPLOAD = 100 * 2 ** 20;
export const MASK = '••••••••';
// Zeilen wie "rcon.password=…", "password: …" oder "management-server-secret=…", in jeder Datei
const SECRET = /^(.*?(?:password|passwort|secret|token)[\w.-]*["']?[ \t]*[=:][ \t]*)(\S.*)$/im;
const ALL_SECRETS = new RegExp(SECRET, 'gim');
const PROPERTIES = 'server.properties';

const REFUSED = {
  ENOSPC: 'Der Speicher auf dem Server ist voll.',
  ENOTEMPTY: 'Der Ordner ist nicht leer.',
  EEXIST: 'Den Namen gibt es hier schon.',
  ENAMETOOLONG: 'Der Name ist zu lang.',
  ENOENT: 'Das gibt es nicht mehr.',
  EACCES: 'Das Panel darf das nicht ändern.',
  EPERM: 'Das Panel darf das nicht ändern.',
  EROFS: 'Das Panel darf im Minecraft-Ordner nur lesen.',
};
async function change(work) {
  try {
    return await work();
  } catch (err) {
    if (err instanceof UserError || !Object.hasOwn(REFUSED, err.code)) throw err;
    console.error(err);
    throw new UserError(409, REFUSED[err.code]);
  }
}

function checkName(name) {
  if (typeof name !== 'string' || !name.trim() || name === '.' || name === '..' || Buffer.byteLength(name) > 200 || /[/\\\p{Cc}]/u.test(name)) throw new UserError(400, 'Dieser Name geht nicht.');
  return name;
}

function toText(content) {
  try {
    return content.includes(0) ? null : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content);
  } catch {
    return null;
  }
}

const secretKey = (line) => line.match(SECRET)?.[1].replace(/\s/g, '');

// Setzt die verdeckten Zeilen wieder ein. Passwörter lassen sich hier also weder lesen noch ändern.
export function keepSecrets(text, original) {
  const kept = new Map(original.split(/\r?\n/).filter(secretKey).map((line) => [secretKey(line), line])), used = new Set();
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/).map((line) => {
    const key = secretKey(line);
    if (!kept.has(key)) return line;
    used.add(key);
    return kept.get(key);
  });
  const result = [...lines, ...[...kept].filter(([key]) => !used.has(key)).map(([, line]) => line), ''].join('\n');
  if (result.includes(MASK)) throw new UserError(400, `Zeilen mit ${MASK} bitte nicht ändern.`);
  return result;
}

// secret: RCON-Passwort; level() → Name des Weltordners; stopped() → Server ist aus; idle() wirft, solange der Server gerade umgebaut oder geschaltet wird
export function createFiles({ dataDir, secret, level, stopped, idle, free = freeSpace }) {
  const mask = (text) => text.replace(ALL_SECRETS, `$1${MASK}`).replaceAll(secret, MASK);

  async function locate(path) {
    if (typeof path !== 'string' || path.length > 1000) throw new UserError(400, 'Dieser Pfad geht nicht.');
    const names = path ? path.split('/').map(checkName) : [];
    const root = await realpath(dataDir), target = join(root, ...names);
    const missing = (err) => {
      if (err.code === 'ENOENT') return null;
      // Ein Teil des Wegs ist eine Datei.
      if (['ENOTDIR', 'ELOOP'].includes(err.code)) throw new UserError(404, 'Das gibt es hier nicht.');
      throw err;
    };
    const info = await lstat(target).catch(missing);
    // Liegt irgendwo auf dem Weg eine Verknüpfung, kommt hier ein anderer Pfad heraus.
    const checked = info || !names.length ? target : dirname(target);
    if (await realpath(checked).catch(missing) !== checked || (info && !info.isFile() && !info.isDirectory())) throw new UserError(404, 'Das gibt es hier nicht.');
    return { names, target, info };
  }

  async function existing(path) {
    const found = await locate(path);
    if (!found.info) throw new UserError(404, 'Das gibt es nicht mehr.');
    return found;
  }

  // Grund, warum hier nichts geändert werden darf, sonst null
  async function guard() {
    const worlds = ['world', (await level())?.split('/')[0].toLowerCase()].filter(Boolean);
    const off = await stopped().catch(() => false);
    return (names) => {
      const top = names[0]?.toLowerCase(), last = names.at(-1)?.toLowerCase();
      if (!off && (worlds.includes(top) || last === 'session.lock')) return 'Solange der Server läuft, ist die Welt geschützt. Stoppe ihn, dann kannst du hier löschen und hochladen.';
      if (/^(vorher|panel)-.*\.tmp$/.test(top) || top === '.paused') return 'Das gehört dem Panel.';
      if (last?.endsWith('.jar')) return 'Programmdateien (.jar) sind geschützt.';
      return null;
    };
  }

  async function needFree(names) {
    const reason = (await guard())(names);
    if (reason || !names.length) throw new UserError(409, reason ?? 'Der oberste Ordner bleibt, wie er ist.');
    idle();
  }

  // Ordner in der Welt gehen samt Inhalt weg, alle anderen nur leer. Die ganze Welt löscht ein Reset, der vorher sichert.
  const isWorld = async ([top]) => ['world', (await level())?.split('/')[0].toLowerCase()].includes(top?.toLowerCase());
  const withContent = async (names) => names[0] === UPLOAD || (names.length > 1 && await isWorld(names));

  async function small({ target, info }) {
    const text = info.isFile() && info.size <= MAX_TEXT ? toText(await readFile(target)) : null;
    return { text, hasSecret: text !== null && mask(text) !== text };
  }

  return {
    async open({ path }) {
      const found = await existing(path), { names, target, info } = found, lockedBy = await guard();
      const locked = lockedBy(names);
      if (info.isDirectory()) {
        const entries = await Promise.all((await readdir(target, { withFileTypes: true })).filter((entry) => entry.isFile() || entry.isDirectory()).map(async (entry) => {
          const about = await lstat(join(target, entry.name)).catch(() => null);
          return about && { name: entry.name, folder: entry.isDirectory(), size: about.size, time: about.mtimeMs, locked: Boolean(lockedBy([...names, entry.name])) };
        }));
        return { entries: entries.filter(Boolean).sort((a, b) => b.folder - a.folder || a.name.localeCompare(b.name)), locked, withContent: await withContent(names), free: await free(target) };
      }
      const { text, hasSecret } = await small(found);
      return {
        size: info.size,
        time: info.mtimeMs,
        locked,
        text: text === null ? null : mask(text),
        note: text === null ? info.size > MAX_TEXT ? 'Zu groß zum Anzeigen. Du kannst die Datei herunterladen.' : 'Das ist keine Textdatei. Du kannst sie herunterladen.'
          : hasSecret ? 'Passwörter sind verdeckt und bleiben, wie sie sind.' : null,
        editable: text !== null && !locked && (!hasSecret || names.join('/') === PROPERTIES),
      };
    },

    async download(path, res) {
      const found = await existing(path), { target, info } = found;
      if (!info.isFile()) throw new UserError(400, 'Das ist ein Ordner.');
      const { text, hasSecret } = await small(found);
      const masked = hasSecret ? Buffer.from(mask(text)) : null, size = masked?.length ?? info.size;
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': size,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(basename(target))}`,
      });
      if (masked || !size) return res.end(masked);
      // Nur so viel wie angekündigt: Das Log wächst, während es geladen wird.
      await pipeline(createReadStream(target, { end: size - 1 }), res).catch((err) => {
        if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err;
      });
    },

    // time: Stand der Datei, die ersetzt werden soll. Ohne time darf es sie noch nicht geben.
    async save({ path, time }, source, size) {
      if (!(size <= MAX_UPLOAD)) throw new UserError(413, `Zu groß, erlaubt sind ${MAX_UPLOAD / 2 ** 20} MB.`);
      async function check() {
        const found = await locate(path);
        await needFree(found.names);
        if (found.info?.isDirectory()) throw new UserError(409, 'So heißt hier schon ein Ordner.');
        if (found.info && time === null) throw new UserError(409, 'Diese Datei gibt es hier schon.');
        if (time !== null && String(found.info?.mtimeMs) !== time) throw new UserError(409, 'Die Datei hat sich inzwischen geändert. Öffne sie noch einmal.');
        return found;
      }
      const found = await check(), { names, target, info } = found;
      let content = source;
      if (names.join('/') === PROPERTIES) {
        const text = size <= MAX_TEXT ? toText(await buffer(source)) : null;
        if (text === null) throw new UserError(400, 'Das muss eine Textdatei sein.');
        const full = keepSecrets(text, info ? await readFile(target, 'utf8') : '');
        // Größere Dateien durchsucht niemand mehr nach Passwörtern.
        if (Buffer.byteLength(full) > MAX_TEXT) throw new UserError(413, 'Diese Datei ist zu groß.');
        content = Readable.from([full]);
      } else if (info && (await small(found)).hasSecret) {
        throw new UserError(409, 'In dieser Datei steht ein Passwort, sie lässt sich hier nicht ändern.');
      }
      if (size > MAX_TEXT) await needSpace(dirname(target), size + (info?.size ?? 0), free);
      const temporary = join(dirname(target), `${randomUUID()}.tmp`);
      try {
        await change(async () => {
          await pipeline(content, createWriteStream(temporary, { flags: 'wx', mode: (info?.mode ?? 0o644) & 0o777 }));
          // Hochladen dauert. Inzwischen kann ein Reset laufen oder Minecraft die Datei geändert haben.
          await check();
          if (info) {
            await rm(`${target}.vorher`, { force: true });
            await copyFile(target, `${target}.vorher`);
          }
          await rename(temporary, target);
        });
      } finally {
        await rm(temporary, { force: true });
      }
      return { ok: true };
    },

    async folder({ path }) {
      const { names, target } = await locate(path);
      await needFree(names);
      await change(() => mkdir(target));
      return { ok: true };
    },

    async rename({ path, name }) {
      const { names, target } = await existing(path);
      await needFree(names);
      const next = await locate([...names.slice(0, -1), checkName(name)].join('/'));
      await needFree(next.names);
      if (next.info) throw new UserError(409, REFUSED.EEXIST);
      await change(() => rename(target, next.target));
      return { ok: true };
    },

    async remove({ path }) {
      const { names, target, info } = await existing(path);
      await needFree(names);
      if (names.length === 1 && info.isDirectory() && await isWorld(names)) throw new UserError(409, 'Die ganze Welt löschst du unter „Zurücksetzen“ mit „Neue Welt“.');
      const recursive = await withContent(names);
      await change(() => info.isDirectory() && !recursive ? rmdir(target) : rm(target, { recursive }));
      return { ok: true };
    },
  };
}
