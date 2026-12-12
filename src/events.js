// Spiele für alle, die online sind: Feuerwerk, Schatzsuche, Wettrennen. Nichts davon ersetzt vorhandene Blöcke.
import { UserError } from './errors.js';

const TICK_MS = 3000;
const LIMIT_MS = 20 * 60_000;
const WIN_DISTANCE = 6;
const TRIES = 15;
const COLORS = [0xff3b30, 0xffcc00, 0x34c759, 0x32ade6, 0xaf52de, 0xff6fb5, 0xffffff];
const SHAPES = ['small_ball', 'large_ball', 'star', 'burst'];
const DIRECTIONS = ['Süden', 'Südwesten', 'Westen', 'Nordwesten', 'Norden', 'Nordosten', 'Osten', 'Südosten'];
const random = (list) => list[Math.floor(Math.random() * list.length)];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const distance = (a, b) => Math.round(Math.hypot(a.x - b.x, a.z - b.z));
// In Minecraft zeigt +z nach Süden und +x nach Osten.
export const direction = (from, to) => DIRECTIONS[(Math.round(Math.atan2(from.x - to.x, to.z - from.z) / (Math.PI / 4)) + 8) % 8];

export function heat(blocks) {
  return [[8, 'Kochend heiß!', 'dark_red'], [20, 'Heiß!', 'red'], [40, 'Warm', 'gold'], [80, 'Lauwarm', 'yellow'], [Infinity, 'Kalt', 'aqua']].find(([limit]) => blocks <= limit);
}

// run(command) → Antwort, positions() → [{ name, dimension, x, y, z }], announce(text, big)
export function createEvents({ run, positions, announce, onError }) {
  let game = null;
  let timer;

  function rocket() {
    const explosion = () => `{shape:"${random(SHAPES)}",colors:[I;${random(COLORS)},${random(COLORS)}],fade_colors:[I;${random(COLORS)}],has_trail:true,has_twinkle:true}`;
    return `{LifeTime:${18 + Math.floor(Math.random() * 12)},FireworksItem:{id:"minecraft:firework_rocket",count:1,components:{"minecraft:fireworks":{flight_duration:1,explosions:[${explosion()},${explosion()}]}}}}`;
  }

  // Immer über dem höchsten Block, damit in Häusern nichts explodiert. Raketen können sonst verletzen.
  async function fireworks(rounds = 8, where = 'execute at @a') {
    for (let i = 0; i < rounds; i++) {
      const offset = () => `~${Math.floor(Math.random() * 13) - 6}`;
      await run(`${where} positioned ${offset()} ~ ${offset()} positioned over motion_blocking run summon minecraft:firework_rocket ~ ~6 ~ ${rocket()}`);
      await pause(600);
    }
  }

  const at = ({ dimension, x, y, z }) => `execute in minecraft:${dimension} positioned ${x} ${y} ${z}`;
  const bar = (name, text, color) => run(`title ${name} actionbar ${JSON.stringify({ text, color })}`);

  async function end(text) {
    clearInterval(timer);
    const { chest } = game;
    game = null;
    // Nur eine Truhe entfernen, die noch niemand geöffnet hat.
    if (chest) await run(`${at(chest)} if data block ~ ~ ~ LootTable run setblock ~ ~ ~ minecraft:air`);
    if (text) await announce(text, true);
  }

  async function tick() {
    const current = game;
    const players = (await positions()).filter((player) => player.dimension === current.goal.dimension);
    if (game !== current) return;
    const near = players.map((player) => ({ ...player, away: distance(player, current.goal) })).sort((a, b) => a.away - b.away);
    let winner;
    if (current.name === 'treasure') {
      const answer = await run(`${at(current.chest)} run data get block ~ ~ ~ LootTable`);
      // Beim Öffnen füllt Minecraft die Truhe und vergisst dabei die Beuteliste.
      if (/^Found no elements|not a block entity/.test(answer)) {
        if (!near.length || near[0].away > 12) return end('Die Schatztruhe ist verschwunden.');
        [winner] = near;
      }
    } else if (near[0]?.away <= WIN_DISTANCE) {
      [winner] = near;
    }
    if (game !== current) return;
    if (winner) {
      const { goal } = current;
      await end(`${winner.name} ${current.name === 'treasure' ? 'hat den Schatz gefunden!' : 'gewinnt das Wettrennen!'}`);
      return fireworks(6, at({ ...goal, y: goal.y ?? 0 }));
    }
    if (Date.now() > current.until) return end(current.name === 'treasure' ? 'Niemand hat den Schatz gefunden. Er ist wieder weg.' : 'Das Wettrennen ist vorbei, niemand kam an.');
    for (const player of near) {
      if (current.name === 'treasure') {
        const [, text, color] = heat(player.away);
        await bar(player.name, text, color);
      } else {
        await bar(player.name, `Noch ${player.away} Blöcke Richtung ${direction(player, current.goal)}`, 'gold');
      }
    }
  }

  function begin(next) {
    game = { ...next, until: Date.now() + LIMIT_MS };
    let working = false;
    timer = setInterval(() => {
      if (working) return;
      working = true;
      tick().catch(onError).finally(() => { working = false; });
    }, TICK_MS);
    timer.unref();
  }

  async function hideChest(players) {
    for (let i = 0; i < TRIES; i++) {
      const start = random(players), angle = Math.random() * 2 * Math.PI, away = 50 + Math.random() * 70;
      const x = Math.floor(start.x + Math.cos(angle) * away), z = Math.floor(start.z + Math.sin(angle) * away);
      const spot = `execute in minecraft:overworld positioned ${x} 0 ${z} positioned over motion_blocking_no_leaves`;
      // Nicht auf Wasser, Lava oder Laub, und nur wo gerade Luft ist.
      const answer = await run(`${spot} if block ~ ~ ~ minecraft:air unless block ~ ~-1 ~ minecraft:water unless block ~ ~-1 ~ minecraft:lava run setblock ~ ~ ~ minecraft:chest{LootTable:"minecraft:chests/buried_treasure"} keep`);
      const [, y] = answer.match(/^Changed the block at -?\d+, (-?\d+), -?\d+/) ?? [];
      if (y) return { dimension: 'overworld', x, y: Number(y), z };
    }
    throw new UserError(409, 'In der Nähe der Spieler war kein guter Platz für eine Truhe. Versuch es noch einmal.');
  }

  async function ready() {
    if (game) throw new UserError(409, 'Es läuft schon ein Event.');
    const players = await positions();
    if (!players.length) throw new UserError(409, 'Dafür muss jemand online sein.');
    return players;
  }

  let starting = false;
  async function start(name, goal) {
    if (starting) throw new UserError(409, 'Es startet gerade schon ein Event.');
    starting = true;
    try {
      const players = await ready();
      if (name === 'fireworks') {
        fireworks().catch(onError);
      } else if (name === 'treasure') {
        const outside = players.filter((player) => player.dimension === 'overworld');
        if (!outside.length) throw new UserError(409, 'Dafür muss jemand in der Oberwelt sein.');
        const chest = await hideChest(outside);
        begin({ name, goal: chest, chest });
        const blur = (value) => Math.round(value / 50) * 50;
        await announce('Schatzsuche!', true);
        await announce(`Irgendwo um X ${blur(chest.x)}, Z ${blur(chest.z)} steht eine Truhe. Unten im Bild siehst du, ob es wärmer wird.`);
      } else {
        begin({ name, goal });
        await announce(`Wettrennen zu: ${goal.name}`, true);
        await announce(`Wer zuerst bei X ${goal.x}, Z ${goal.z} ist, gewinnt. Los!`);
      }
    } finally {
      starting = false;
    }
  }

  return {
    start,
    state: () => game && { name: game.name, goal: game.goal, left: Math.max(0, game.until - Date.now()) },
    async cancel() {
      if (!game) throw new UserError(409, 'Es läuft gerade kein Event.');
      await end('Das Event ist abgebrochen.');
    },
    // Wenn der Server stoppt, ist das Event vorbei.
    forget() { clearInterval(timer); game = null; },
  };
}
