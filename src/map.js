// Zeichnet eine Draufsicht der Welt aus den Region-Dateien von Minecraft 26.4. Eine Region sind 32 × 32 Chunks, also 512 × 512 Blöcke.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { crc32, deflate, gunzip, gzip, inflate } from 'node:zlib';
import { blockColor } from '../public/blocks.js';
import { UserError } from './errors.js';
import { parseNbt } from './nbt.js';

const [inflateAsync, deflateAsync, gunzipAsync, gzipAsync] = [inflate, deflate, gunzip, gzip].map(promisify);
export const DIMENSIONS = ['overworld', 'the_nether', 'the_end'];
const SIZE = 512;
const PIXELS = SIZE * SIZE;
const STAMPS = 4096;
const EMPTY = -32768;
// Höher zählen, wenn sich Farben oder Aufbau ändern, dann werden alle Kacheln neu gezeichnet.
const VERSION = 1;
// Die Decke des Nethers ist überall Grundgestein, deshalb wird dort erst unterhalb gesucht.
const NETHER_TOP = 120;
const MAX_CHUNK = 64 * 2 ** 20;

const rgb = (hex) => hex.length === 4 ? [...hex.slice(1)].map((c) => parseInt(c + c, 16)) : [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const LAVA = rgb(blockColor('lava'));
const colors = new Map();
function colorOf(entry) {
  // Block ohne Eigenschaften: Text oder { '': Text }, mit Eigenschaften: { id, properties }
  const id = (typeof entry === 'string' ? entry : entry[''] ?? entry.id ?? entry.Name ?? '').replace('minecraft:', '');
  if (!colors.has(id)) {
    const hex = blockColor(id);
    colors.set(id, hex && Object.assign(rgb(hex), { water: /^(water|bubble_column|kelp|kelp_plant|seagrass|tall_seagrass)$/.test(id) }));
  }
  // Pflanzen, die nur im Wasser wachsen, zählen als Wasser.
  return /^(bubble_column|kelp|kelp_plant|seagrass|tall_seagrass)$/.test(id) ? colorOf('water') : colors.get(id);
}

// Zahlen mit fester Bitzahl, je 64 Bit so viele wie ganz hineinpassen.
function bitsAt(data, bits, index) {
  const perLong = Math.floor(64 / bits), start = Math.floor(index / perLong) * 8, shift = index % perLong * bits;
  const high = data.readUInt32BE(start), low = data.readUInt32BE(start + 4), mask = 2 ** bits - 1;
  if (shift >= 32) return high >>> (shift - 32) & mask;
  return shift + bits <= 32 ? low >>> shift & mask : (low >>> shift | high << (32 - shift)) & mask;
}

// Ruft paint(x, z, [r, g, b], y) für jede Spalte auf, die etwas zu sehen hat.
export function drawChunk(chunk, nether, paint) {
  if (!(chunk.status ?? chunk.Status ?? '').endsWith('full')) return;
  const bottom = chunk.yPos * 16;
  const sections = new Map(chunk.sections.filter((s) => s.block_states?.palette).map(({ Y, block_states: { palette, data } }) =>
    [Y, { palette: palette.map(colorOf), data, bits: Math.max(4, Math.ceil(Math.log2(palette.length))) }]));
  const at = (x, y, z) => {
    const section = sections.get(y >> 4);
    if (!section) return null;
    return section.palette[section.data ? bitsAt(section.data, section.bits, (y & 15) * 256 + z * 16 + x) : 0];
  };
  const heights = chunk.Heightmaps?.WORLD_SURFACE;
  if (!heights) return;
  for (let z = 0; z < 16; z++) {
    for (let x = 0; x < 16; x++) {
      let y = bitsAt(heights, 9, z * 16 + x) + bottom - 1;
      if (nether) {
        y = Math.min(y, NETHER_TOP);
        while (y > bottom && at(x, y, z)) y--;
      }
      let color;
      while (y >= bottom && !(color = at(x, y, z))) y--;
      if (!color) continue;
      let depth = 0;
      if (color.water) {
        let ground;
        while (depth < 24 && y - depth >= bottom && (!(ground = at(x, y - depth, z)) || ground.water)) depth++;
        const clear = Math.max(.12, .62 - depth * .06), dark = 1 - Math.min(.35, depth * .015);
        color = color.map((v, i) => v * dark * (1 - clear) + (ground && !ground.water ? ground[i] : v * .8) * clear);
      }
      paint(x, z, color, y);
    }
  }
}

function chunkOf(type, data) {
  if (type === 1 || type === 2) return inflateAsync(data, { maxOutputLength: MAX_CHUNK });
  if (type === 3) return data;
  throw new Error(`Kompression ${type} wird nicht gelesen`);
}

// tile: { stamps, rgb, heights }, ergänzt nur Chunks, die sich seit dem letzten Mal geändert haben.
export async function drawRegion(region, tile, nether) {
  let drawn = 0;
  for (let index = 0; index < 1024 && region.length >= 8192; index++) {
    const start = (region.readUInt32BE(index * 4) >>> 8) * 4096, stamp = region.readUInt32BE(4096 + index * 4);
    if (!start || tile.stamps[index] === stamp) continue;
    try {
      const size = region.readUInt32BE(start);
      const left = (index & 31) * 16, top = (index >> 5) * 16;
      drawChunk(parseNbt(await chunkOf(region[start + 4], region.subarray(start + 5, start + 4 + size))), nether, (x, z, color, y) => {
        const pixel = (top + z) * SIZE + left + x;
        tile.heights[pixel] = y;
        for (let i = 0; i < 3; i++) tile.rgb[pixel * 3 + i] = color[i];
      });
      tile.stamps[index] = stamp;
      drawn++;
    } catch {
      // Minecraft schreibt diesen Chunk vielleicht gerade, beim nächsten Mal klappt es.
    }
  }
  return drawn;
}

const part = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};

export async function encodePng({ rgb: base, heights }) {
  const rows = Buffer.alloc(SIZE * (SIZE * 4 + 1));
  for (let z = 0, to = 0; z < SIZE; z++) {
    to++;
    for (let x = 0; x < SIZE; x++, to += 4) {
      const pixel = z * SIZE + x, y = heights[pixel];
      if (y === EMPTY) continue;
      // Licht von Norden: Hänge werden heller oder dunkler, so sieht man Berge.
      const north = z ? heights[pixel - SIZE] : y;
      const light = north === EMPTY ? 1 : 1 + Math.max(-.28, Math.min(.2, (y - north) * .09)) + Math.max(-.12, Math.min(.14, (y - 70) / 900));
      for (let i = 0; i < 3; i++) rows[to + i] = Math.min(255, base[pixel * 3 + i] * light);
      rows[to + 3] = 255;
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(SIZE, 0);
  head.writeUInt32BE(SIZE, 4);
  head.set([8, 6], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', head), part('IDAT', await deflateAsync(rows, { level: 5 })), part('IEND', Buffer.alloc(0))]);
}

export const emptyTile = () => {
  const bytes = Buffer.alloc(STAMPS + PIXELS * 2 + PIXELS * 3), { buffer, byteOffset } = bytes;
  const tile = { bytes, stamps: new Uint32Array(buffer, byteOffset, 1024), heights: new Int16Array(buffer, byteOffset + STAMPS, PIXELS), rgb: bytes.subarray(STAMPS + PIXELS * 2) };
  tile.heights.fill(EMPTY);
  return tile;
};

export function createMap({ worldDir, cacheDir }) {
  const regionDir = (dimension) => join(worldDir, 'dimensions', 'minecraft', dimension, 'region');
  const cacheFile = (dimension, x, z, type) => join(cacheDir, `${dimension}.${x}.${z}.v${VERSION}.${type}`);
  let last = Promise.resolve();

  async function load(dimension, x, z) {
    const tile = emptyTile();
    try {
      (await gunzipAsync(await readFile(cacheFile(dimension, x, z, 'raw')))).copy(tile.bytes);
    } catch { /* noch nie gezeichnet */ }
    return tile;
  }

  async function save(file, data) {
    await writeFile(`${file}.tmp`, data);
    await rename(`${file}.tmp`, file);
  }

  async function render(dimension, x, z) {
    const source = join(regionDir(dimension), `r.${x}.${z}.mca`), png = cacheFile(dimension, x, z, 'png');
    const changed = await stat(source).catch(() => { throw new UserError(404, 'Dieses Stück der Karte gibt es nicht.'); });
    const drawn = await stat(png).catch(() => null);
    if (drawn && drawn.mtimeMs > changed.mtimeMs) return readFile(png);
    const tile = await load(dimension, x, z);
    const count = await drawRegion(await readFile(source), tile, dimension === 'the_nether');
    if (drawn && !count) return readFile(png);
    const image = await encodePng(tile);
    await mkdir(cacheDir, { recursive: true });
    await save(cacheFile(dimension, x, z, 'raw'), await gzipAsync(tile.bytes, { level: 1 }));
    await save(png, image);
    return image;
  }

  return {
    // Nach einem Tausch der Welt: Chunks, die es nicht mehr gibt, blieben sonst auf der Karte stehen.
    clear() {
      last = last.then(() => rm(cacheDir, { recursive: true, force: true }));
      return last;
    },

    // Immer nur eine Kachel gleichzeitig, damit höchstens ein Prozessorkern beschäftigt ist.
    tile(dimension, x, z) {
      const work = last.then(() => render(dimension, x, z));
      last = work.catch(() => {});
      return work;
    },

    async regions() {
      const result = {};
      for (const dimension of DIMENSIONS) {
        const names = await readdir(regionDir(dimension)).catch(() => []);
        const list = await Promise.all(names.map(async (name) => {
          const [, x, z] = name.match(/^r\.(-?\d+)\.(-?\d+)\.mca$/) ?? [];
          if (!x) return null;
          const { size, mtimeMs } = await stat(join(regionDir(dimension), name)).catch(() => ({ size: 0 }));
          return size > 8192 ? [Number(x), Number(z), Math.floor(mtimeMs)] : null;
        }));
        result[dimension] = list.filter(Boolean);
      }
      return result;
    },

    // Oberster Block, oder null, wenn dort noch niemand war.
    async surface(dimension, x, z) {
      const region = [x >> 9, z >> 9];
      if (!existsSync(join(regionDir(dimension), `r.${region[0]}.${region[1]}.mca`))) return null;
      await this.tile(dimension, ...region);
      const { heights, rgb: pixels } = await load(dimension, ...region), pixel = (z & 511) * SIZE + (x & 511);
      // Die Farbe von Lava hat kein anderer Block.
      return heights[pixel] === EMPTY ? null : { y: heights[pixel], lava: LAVA.every((v, i) => pixels[pixel * 3 + i] === v) };
    },
  };
}
