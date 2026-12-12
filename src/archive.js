// Liest Backups (tar.gz) Stück für Stück, ohne sie ganz in den Speicher zu laden, und packt nur den Ordner "world" aus.
import { createReadStream } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { UserError } from './errors.js';

const BLOCK = 512;
const MAX_NAME = 65_536;
const broken = (why) => new UserError(409, `Dieses Backup ist kaputt oder unvollständig (${why}).`);
const text = (buf) => buf.toString('utf8').replace(/\0.*$/s, '');
// Große Zahlen schreibt GNU tar binär, das oberste Bit zeigt das an.
const number = (buf) => buf[0] & 0x80 ? Number(buf.readBigUInt64BE(buf.length - 8)) : parseInt(text(buf).trim() || '0', 8);

function checkHeader(head) {
  let sum = 256;
  for (let i = 0; i < BLOCK; i++) if (i < 148 || i >= 156) sum += head[i];
  if (sum !== number(head.subarray(148, 156))) throw broken('falsche Prüfsumme');
}

// Ein Eintrag, der aus dem Zielordner herausführen könnte, macht das ganze Archiv ungültig.
function safePath(name) {
  const parts = name.split('/').filter((part) => part && part !== '.');
  if (/^\/|^[a-z]:|[\\\0]/i.test(name) || parts.includes('..')) throw broken('unerlaubter Pfad');
  return parts.join('/');
}

function paxPath(body) {
  // Einträge haben die Form "Länge Schlüssel=Wert\n"
  let path;
  for (let at = 0; at < body.length;) {
    const size = parseInt(body.toString('latin1', at, at + 12), 10);
    if (!(size > 0)) throw broken('unlesbarer Eintrag');
    const [, key, value] = body.toString('utf8', at, at + size - 1).match(/^\d+ ([^=]*)=(.*)$/s) ?? [];
    if (key === 'size') throw broken('unbekanntes Format');
    if (key === 'path') path = value;
    at += size;
  }
  return path;
}

// Prüft das Archiv bis zum letzten Byte. Mit "target" landet der Ordner "world" dort, sonst wird nur gelesen.
export async function readArchive(file, target) {
  const found = { size: 0, level: false };
  async function read(stream) {
    const chunks = stream[Symbol.asyncIterator]();
    let rest = Buffer.alloc(0);
    async function take(size, use) {
      while (size > 0) {
        if (!rest.length) {
          const { done, value } = await chunks.next();
          if (done) throw broken('abgeschnitten');
          rest = value;
        }
        const part = rest.subarray(0, size);
        rest = rest.subarray(part.length);
        size -= part.length;
        await use?.(part);
      }
    }
    async function bytes(size) {
      const parts = [];
      await take(size, (part) => { parts.push(part); });
      return Buffer.concat(parts);
    }
    let longName;
    for (;;) {
      const head = await bytes(BLOCK);
      if (head.every((byte) => !byte)) break;
      checkHeader(head);
      const size = number(head.subarray(124, 136)), type = String.fromCharCode(head[156] || 48), padding = (BLOCK - size % BLOCK) % BLOCK;
      if (!Number.isSafeInteger(size) || size < 0) throw broken('unlesbarer Eintrag');
      if ('LKxg'.includes(type)) {
        if (size > MAX_NAME) throw broken('unlesbarer Eintrag');
        const body = await bytes(size);
        await take(padding);
        if (type === 'L') longName = text(body);
        if (type === 'x') longName = paxPath(body) ?? longName;
        continue;
      }
      const prefix = head.toString('latin1', 257, 263) === 'ustar\0' ? text(head.subarray(345, 500)) : '';
      const path = safePath(longName ?? (prefix ? `${prefix}/` : '') + text(head.subarray(0, 100)));
      longName = undefined;
      const inWorld = path === 'world' || path.startsWith('world/');
      if (inWorld && type !== '0' && type !== '5') throw broken('Verknüpfung oder unbekannter Eintrag');
      if (path === 'world' && type === '0') throw broken('„world“ ist kein Ordner');
      if (inWorld && type === '5' && target) await mkdir(join(target, path), { recursive: true });
      if (inWorld && type === '0') {
        found.size += size;
        found.level ||= path === 'world/level.dat' && size > 0;
      }
      if (inWorld && type === '0' && target) {
        await mkdir(dirname(join(target, path)), { recursive: true });
        const out = await open(join(target, path), 'wx');
        try {
          await take(size, (part) => out.writeFile(part));
        } finally {
          await out.close();
        }
      } else {
        await take(size);
      }
      await take(padding);
    }
    // Bis zum Ende lesen, erst dort steht die Prüfsumme von gzip.
    while (!(await chunks.next()).done);
  }
  try {
    await pipeline(createReadStream(file), createGunzip(), read);
  } catch (err) {
    if (err.code?.startsWith('Z_')) throw broken('nicht vollständig lesbar');
    throw err;
  }
  return found;
}
