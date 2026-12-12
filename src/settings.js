// Einstellungen in server.properties. Minecraft liest die Datei nur beim Start.
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { UserError } from './errors.js';
import { GAMEMODES } from './modules/catalog.js';

// env: So heißt die Einstellung im Minecraft-Stack (itzg/minecraft-server). Steht sie dort, überschreibt sie die Datei bei jedem Start.
export const SETTINGS = {
  motd: { label: 'Beschreibung in der Serverliste', env: 'MOTD', text: 100 },
  'max-players': { label: 'Maximale Spieler', env: 'MAX_PLAYERS', min: 1, max: 100 },
  'view-distance': { label: 'Sichtweite (Chunks)', hint: 'Höher heißt weiter sehen, kostet aber Leistung. 10 ist normal.', env: 'VIEW_DISTANCE', min: 3, max: 32 },
  'simulation-distance': { label: 'Aktiver Bereich (Chunks)', hint: 'So weit um Spieler herum bewegen sich Tiere und wachsen Pflanzen.', env: 'SIMULATION_DISTANCE', min: 3, max: 32 },
  gamemode: { label: 'Spielmodus für neue Spieler', env: 'MODE', options: GAMEMODES },
  'spawn-protection': { label: 'Geschützter Startpunkt (Blöcke)', hint: 'Dort können nur Ops bauen. 0 schaltet es aus.', env: 'SPAWN_PROTECTION', min: 0, max: 1000 },
  'player-idle-timeout': { label: 'Untätige Spieler trennen (Minuten)', hint: '0 heißt nie.', env: 'PLAYER_IDLE_TIMEOUT', min: 0, max: 1440 },
  'allow-flight': { label: 'Fliegen nicht als Schummeln werten', env: 'ALLOW_FLIGHT', toggle: true },
  'level-seed': { label: 'Startwert (Seed) für die nächste neue Welt', hint: 'Leer heißt zufällig. Die jetzige Welt ändert sich nicht.', env: 'SEED', text: 64, empty: true },
};

const unescape = (text) => text.replace(/\\(?:u([0-9a-f]{4})|(.))/gi, (_, code, char) => code ? String.fromCharCode(parseInt(code, 16)) : { n: '\n', t: '\t', r: '\r', f: '\f' }[char] ?? char);
// Alles außer ASCII als \uXXXX, das liest jede Version richtig.
const escape = (text) => text.replace(/^ |[\\=:#!]|[^\x20-\x7e]/g, (char) => char > '~' ? `\\u${char.charCodeAt().toString(16).padStart(4, '0')}` : `\\${char}`);
const keyOf = (line) => /^\s*[#!]/.test(line) ? null : line.match(/^\s*([^=:\s]+)\s*[=: ]/)?.[1] ?? null;

export const readProperties = (source) => Object.fromEntries(source.split(/\r?\n/).filter(keyOf).map((line) => [keyOf(line), unescape(line.replace(/^\s*[^=:\s]+\s*[=: ]\s*/, ''))]));

export function writeProperties(source, values) {
  const left = new Map(Object.entries(values));
  const lines = source.replace(/\r?\n$/, '').split(/\r?\n/).map((line) => {
    const key = keyOf(line);
    if (!left.has(key)) return line;
    const value = left.get(key);
    left.delete(key);
    return `${key}=${escape(value)}`;
  });
  return [...lines, ...[...left].map(([key, value]) => `${key}=${escape(value)}`), ''].join('\n');
}

function checked(id, value) {
  const { text, empty, min, max, options, toggle, label } = SETTINGS[id];
  const ok = text ? typeof value === 'string' && value.length <= text && (empty || value.trim()) && !/[\p{Cc}\p{Cs}]/u.test(value.replace(/[\u{10000}-\u{10ffff}]/gu, ''))
    : options ? options.includes(value) : toggle ? typeof value === 'boolean' : Number.isInteger(value) && value >= min && value <= max;
  if (!ok) throw new UserError(400, `${label}: Dieser Wert geht nicht${min === undefined ? '' : `, erlaubt ist ${min} bis ${max}`}.`);
  return text ? value.trim() : String(value);
}

// env() → Umgebungsvariablen des Minecraft-Containers als Objekt
export function createSettings({ dataDir, env }) {
  const file = join(dataDir, 'server.properties');
  const read = () => readFile(file, 'utf8').catch((err) => {
    if (err.code === 'ENOENT') throw new UserError(409, 'Die Datei „server.properties“ fehlt. Starte den Server einmal.');
    throw err;
  });

  async function fixed() {
    const set = await env();
    if (/^true$/i.test(set.SKIP_SERVER_PROPERTIES) || /^false$/i.test(set.OVERRIDE_SERVER_PROPERTIES)) return () => null;
    const custom = readProperties(set.CUSTOM_SERVER_PROPERTIES ?? '');
    return (id) => Object.hasOwn(custom, id) ? 'CUSTOM_SERVER_PROPERTIES' : SETTINGS[id].env in set ? SETTINGS[id].env : null;
  }

  return {
    properties: async () => readProperties(await read()),

    async list() {
      const [values, by] = await Promise.all([this.properties(), fixed()]);
      return Object.entries(SETTINGS).map(([id, { env: _, toggle, ...rest }]) => {
        const value = values[id];
        return { id, ...rest, toggle, fixed: by(id), value: value === undefined ? null : toggle ? value === 'true' : rest.min === undefined ? value : Number(value) };
      });
    },

    async save(values) {
      if (!values || typeof values !== 'object' || !Object.keys(values).length) throw new UserError(400, 'Es hat sich nichts geändert.');
      const by = await fixed(), clean = {};
      for (const [id, value] of Object.entries(values)) {
        if (!Object.hasOwn(SETTINGS, id)) throw new UserError(400, 'Diese Einstellung gibt es nicht.');
        if (by(id)) throw new UserError(409, `${SETTINGS[id].label}: Das ist im Minecraft-Stack unter ${by(id)} festgelegt.`);
        clean[id] = checked(id, value);
      }
      // Erst daneben schreiben, dann umbenennen, so bleibt die Datei bei einem Absturz ganz.
      await writeFile(`${file}.tmp`, writeProperties(await read(), clean));
      await rename(`${file}.tmp`, file);
    },
  };
}
