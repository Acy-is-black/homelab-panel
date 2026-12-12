// Statistiken und Besitz der Spieler, aus den Dateien der Welt (Minecraft 26.4: world/players/…) oder aus "data get entity".
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { UserError } from './errors.js';
import { parseNbt, parseSnbt } from './nbt.js';

const gunzipAsync = promisify(gunzip);
const short = (id) => String(id).replace('minecraft:', '');
const sum = (stats, group, names) => names.reduce((total, name) => total + (stats[`minecraft:${group}`]?.[`minecraft:${name}`] ?? 0), 0);

export function readStats({ stats = {} }) {
  return {
    time: sum(stats, 'custom', ['play_time']) / 20,
    deaths: sum(stats, 'custom', ['deaths']),
    kills: sum(stats, 'custom', ['mob_kills']),
    diamonds: sum(stats, 'mined', ['diamond_ore', 'deepslate_diamond_ore']),
    distance: sum(stats, 'custom', ['walk_one_cm', 'sprint_one_cm', 'crouch_one_cm']) / 100,
    blocks: Object.values(stats['minecraft:mined'] ?? {}).reduce((total, count) => total + count, 0),
  };
}

function readItem({ id, count = 1, components = {} }) {
  const name = components['minecraft:custom_name'];
  const enchantments = components['minecraft:enchantments'] ?? components['minecraft:stored_enchantments'] ?? {};
  return {
    id: short(id),
    count,
    ...(components['minecraft:damage'] && { damage: components['minecraft:damage'] }),
    ...(name && { name: String(name.text ?? name) }),
    ...(Object.keys(enchantments).length && { enchantments: Object.entries(enchantments).map(([key, level]) => [short(key), level]) }),
  };
}

const slots = (list = []) => Object.fromEntries(list.filter((item) => item.id).map((item) => [item.Slot, readItem(item)]));

export function readPlayer(data) {
  return {
    health: Math.max(0, data.Health ?? 0),
    food: data.foodLevel ?? 0,
    level: data.XpLevel ?? 0,
    gamemode: ['survival', 'creative', 'adventure', 'spectator'][data.playerGameType] ?? null,
    dimension: short(data.Dimension ?? 'overworld'),
    position: (data.Pos ?? [0, 0, 0]).map(Math.floor),
    selected: data.SelectedItemSlot ?? 0,
    inventory: slots(data.Inventory),
    equipment: Object.fromEntries(Object.entries(data.equipment ?? {}).filter(([, item]) => item.id).map(([slot, item]) => [slot, readItem(item)])),
    ender: slots(data.EnderItems),
  };
}

export function parsePlayer(answer) {
  return readPlayer(parseSnbt(answer.slice(answer.indexOf('{'))));
}

export function createPlayers({ dataDir }) {
  const json = async (file) => JSON.parse(await readFile(join(dataDir, file), 'utf8'));

  // Das Panel kennt Namen nur aus diesen Listen, die Dateien der Welt heißen nach der UUID.
  async function names() {
    const lists = await Promise.all(['usercache.json', 'whitelist.json', 'ops.json', 'banned-players.json'].map((file) => json(file).catch(() => [])));
    return new Map(lists.flat().map(({ uuid, name }) => [uuid, name]));
  }

  return {
    names,

    // Namen aller Spieler, von denen es in der Welt gespeicherte Daten gibt
    async saves() {
      const known = await names();
      const files = await readdir(join(dataDir, 'world', 'players', 'data')).catch(() => []);
      return files.filter((file) => file.endsWith('.dat')).map((file) => known.get(file.slice(0, -4))).filter(Boolean).sort((a, b) => a.localeCompare(b));
    },

    async stats() {
      const dir = join(dataDir, 'world', 'players', 'stats');
      const known = await names();
      const files = (await readdir(dir).catch(() => [])).filter((file) => file.endsWith('.json'));
      const list = await Promise.all(files.map(async (file) => {
        const name = known.get(file.slice(0, -5));
        // Minecraft schreibt die Datei vielleicht gerade.
        const data = name && await json(join('world', 'players', 'stats', file)).catch(() => null);
        return data && { name, ...readStats(data) };
      }));
      return list.filter(Boolean);
    },

    async saved(name) {
      const uuid = [...await names()].find(([, known]) => known === name)?.[0];
      if (!/^[0-9a-f-]{36}$/.test(uuid ?? '')) throw new UserError(404, `${name} war noch nie auf dem Server.`);
      let file;
      try {
        file = await readFile(join(dataDir, 'world', 'players', 'data', `${uuid}.dat`));
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
        throw new UserError(404, `${name} war noch nie auf dem Server.`);
      }
      return readPlayer(parseNbt(await gunzipAsync(file)));
    },
  };
}
