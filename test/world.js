// Schreibt eine ausgedachte Welt im Format von Minecraft 26.4, für Tests und "npm run demo".
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, gzipSync } from 'node:zlib';

const int = (n) => { const buf = Buffer.alloc(4); buf.writeInt32BE(n); return buf; };
const text = (s) => { const body = Buffer.from(s), head = Buffer.alloc(2); head.writeUInt16BE(body.length); return Buffer.concat([head, body]); };
// Text → String, Zahl → Int oder Double, Buffer → Zahlenfeld mit 64 Bit, Liste, Objekt → Compound
const type = (v) => typeof v === 'string' ? 8 : typeof v === 'number' ? Number.isInteger(v) ? 3 : 6 : Buffer.isBuffer(v) ? 12 : Array.isArray(v) ? 9 : 10;
function body(v) {
  switch (type(v)) {
    case 8: return text(v);
    case 3: return int(v);
    case 6: { const buf = Buffer.alloc(8); buf.writeDoubleBE(v); return buf; }
    case 12: return Buffer.concat([int(v.length / 8), v]);
    case 9: return Buffer.concat([Buffer.from([v.length ? type(v[0]) : 0]), int(v.length), ...v.map(body)]);
    default: return Buffer.concat([...Object.entries(v).flatMap(([name, value]) => [Buffer.from([type(value)]), text(name), body(value)]), Buffer.alloc(1)]);
  }
}
export const nbt = (root) => Buffer.concat([Buffer.from([10, 0, 0]), body(root)]);

const wave = (x, z) => Math.sin(x / 61) * 9 + Math.cos(z / 47) * 8 + Math.sin((x + z) / 23) * 4 + Math.cos((x - z * 2) / 130) * 14;
const PALETTE = ['air', 'stone', 'dirt', 'grass_block', 'sand', 'water', 'snow_block', 'oak_leaves', 'oak_planks', 'lava'].map((name) => `minecraft:${name}`);

// Was oben zu sehen ist: [Höhe des Bodens, Block, Höhe des obersten Blocks, oberster Block]
function column(x, z) {
  const ground = Math.round(66 + wave(x, z));
  if (x >= 20 && x < 28 && z >= 20 && z < 28) return [70, 8, 70, 8];
  if (x >= 40 && x < 46 && z >= 40 && z < 46) return [70, 9, 70, 9];
  if (ground < 60) return [ground, 4, 60, 5];
  if (ground < 63) return [ground, 4, ground, 4];
  if (ground > 88) return [ground, 6, ground, 6];
  return Math.sin(x * 1.7) * Math.cos(z * 1.3) > .55 ? [ground, 3, ground + 4, 7] : [ground, 3, ground, 3];
}

export function chunk(cx, cz) {
  const sections = new Map();
  const put = (x, y, z, block) => {
    if (!sections.has(y >> 4)) sections.set(y >> 4, Buffer.alloc(2048));
    const index = (y & 15) * 256 + z * 16 + x;
    sections.get(y >> 4)[(index >> 4) * 8 + 7 - ((index & 15) >> 1)] |= block << (index & 1) * 4;
  };
  const longs = Array(37).fill(0n);
  for (let z = 0; z < 16; z++) {
    for (let x = 0; x < 16; x++) {
      const [ground, block, top, cover] = column(cx * 16 + x, cz * 16 + z), index = z * 16 + x;
      for (let y = ground - 4; y < ground; y++) put(x, y, z, 1);
      put(x, ground, z, block);
      for (let y = ground + 1; y <= top; y++) if (cover === 5 || y > ground + 2) put(x, y, z, cover);
      longs[Math.floor(index / 7)] |= BigInt(top + 1 + 64) << BigInt(index % 7 * 9);
    }
  }
  const heights = Buffer.alloc(37 * 8);
  longs.forEach((value, i) => heights.writeBigUInt64BE(value, i * 8));
  return {
    DataVersion: 5136, xPos: cx, zPos: cz, yPos: -4, status: 'minecraft:full', Heightmaps: { WORLD_SURFACE: heights },
    sections: [{ Y: -4, block_states: { palette: ['minecraft:bedrock'] } }, ...[...sections].map(([Y, data]) => ({ Y, block_states: { palette: PALETTE, data } }))],
  };
}

// chunks: { 'x z': Daten }, Zeitstempel für alle gleich
export function region(chunks, stamp = 1) {
  const head = Buffer.alloc(8192), parts = [head];
  let at = 2;
  for (const [x, z, data] of chunks) {
    const packed = deflateSync(nbt(data)), size = Math.ceil((packed.length + 5) / 4096), part = Buffer.alloc(size * 4096);
    part.writeUInt32BE(packed.length + 1);
    part[4] = 2;
    packed.copy(part, 5);
    const index = ((z & 31) * 32 + (x & 31)) * 4;
    head.writeUInt32BE(at << 8 | size, index);
    head.writeUInt32BE(stamp, 4096 + index);
    parts.push(part);
    at += size;
  }
  return Buffer.concat(parts);
}

// entries: [Name, Inhalt oder null für Ordner, Typ], wie "tar -C /data ." von GNU tar
export function tar(entries) {
  const blocks = entries.flatMap(([name, content, type = content === null ? '5' : '0']) => {
    const body = Buffer.from(content ?? ''), head = Buffer.alloc(512);
    if (Buffer.byteLength(name) > 100) return [tar([['././@LongLink', `${name}\0`, 'L'], [name.slice(0, 100), content, type]]).subarray(0, -1024)];
    head.write(name, 0);
    head.write('0000644\0' + '0001750\0' + '0001750\0' + body.length.toString(8).padStart(11, '0') + '\0' + '00000000000\0' + '        ' + type, 100);
    head.write('ustar  \0', 257);
    head.write(head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0') + '\0 ', 148);
    return [head, body, Buffer.alloc((512 - body.length % 512) % 512)];
  });
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

export const PLAYER_IDS = { Alex_01: '11111111-1111-4111-8111-111111111111', Steve: '22222222-2222-4222-8222-222222222222', Mia: '33333333-3333-4333-8333-333333333333' };

// radius in Chunks um den Nullpunkt
export function writeWorld(dataDir, radius = 4) {
  const world = join(dataDir, 'world');
  const groups = new Map();
  for (let z = -radius; z < radius; z++) {
    for (let x = -radius; x < radius; x++) {
      if (Math.hypot(x, z) > radius * (1 + Math.sin(Math.atan2(z, x) * 5) * .12)) continue;
      const key = `${x >> 5}.${z >> 5}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push([x, z, chunk(x, z)]);
    }
  }
  for (const dimension of ['overworld', 'the_nether', 'the_end']) mkdirSync(join(world, 'dimensions', 'minecraft', dimension, 'region'), { recursive: true });
  for (const [key, chunks] of groups) writeFileSync(join(world, 'dimensions', 'minecraft', 'overworld', 'region', `r.${key}.mca`), region(chunks));
  for (const folder of ['stats', 'data']) mkdirSync(join(world, 'players', folder), { recursive: true });
  const stats = [
    ['Alex_01', 190_000, 14, 320, 41, 5_120_000, 21_000], ['Steve', 410_000, 37, 875, 12, 9_930_000, 48_500], ['Mia', 96_000, 3, 64, 7, 1_250_000, 9100],
  ];
  for (const [name, seconds, deaths, kills, diamonds, walked, blocks] of stats) {
    writeFileSync(join(world, 'players', 'stats', `${PLAYER_IDS[name]}.json`), JSON.stringify({
      stats: {
        'minecraft:custom': { 'minecraft:play_time': seconds * 20, 'minecraft:deaths': deaths, 'minecraft:mob_kills': kills, 'minecraft:walk_one_cm': walked, 'minecraft:sprint_one_cm': walked },
        'minecraft:mined': { 'minecraft:diamond_ore': diamonds - 2, 'minecraft:deepslate_diamond_ore': 2, 'minecraft:stone': blocks },
      }, DataVersion: 5136,
    }));
  }
  writeFileSync(join(world, 'players', 'data', `${PLAYER_IDS.Mia}.dat`), gzipSync(nbt({
    Health: 13.5, foodLevel: 15, XpLevel: 7, playerGameType: 0, Dimension: 'minecraft:overworld', Pos: [-40.5, 70.0001, 33.5], SelectedItemSlot: 2,
    Inventory: [{ Slot: 0, id: 'minecraft:iron_pickaxe', count: 1, components: { 'minecraft:damage': 50 } }, { Slot: 9, id: 'minecraft:bread', count: 12 }],
  })));
  writeFileSync(join(dataDir, 'usercache.json'), JSON.stringify(Object.entries(PLAYER_IDS).map(([name, uuid]) => ({ name, uuid, expiresOn: '2027-01-12 14:59:47 +0000' }))));
  writeFileSync(join(world, 'level.dat'), gzipSync(nbt({ Data: { version: 19133 } })));
  mkdirSync(join(dataDir, 'logs'), { recursive: true });
  writeFileSync(join(dataDir, 'logs', 'latest.log'), '[12:00:00] [Server thread/INFO]: Done (4.2s)!\n');
  writeFileSync(join(dataDir, 'logs', '2026-12-11-1.log.gz'), gzipSync('[09:00:00] [Server thread/INFO]: <Steve> Guten Morgen\n'));
}
