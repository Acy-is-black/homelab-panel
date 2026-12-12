// Farben der Blöcke, für die Karte und die Symbole. Selbst gewählt, geordnet nach Namensmustern.
export const DYES = {
  white: '#e6e9e9', orange: '#ee7a1c', magenta: '#bb4bb0', light_blue: '#45aeda', yellow: '#f5c52f', lime: '#76ba22', pink: '#eb90ad', gray: '#43494c',
  light_gray: '#90908a', cyan: '#1a8a92', purple: '#7a30ab', blue: '#383c9e', brown: '#74492a', green: '#566f1f', red: '#a32a25', black: '#18191d',
};
const WOODS = {
  dark_oak: '#4d341c', pale_oak: '#e0d8d2', oak: '#b48a54', spruce: '#7a5a36', birch: '#cdbd84', jungle: '#a77a56', acacia: '#ae5e37', mangrove: '#763a35',
  cherry: '#e2b3ac', bamboo: '#c6af52', crimson: '#703149', warped: '#317a78', poplar: '#d3c08c',
};
const LEAVES = { spruce: '#3d5f3d', birch: '#618a47', jungle: '#37862c', acacia: '#56802f', dark_oak: '#376729', cherry: '#ecb1ca', pale_oak: '#8c938a', azalea: '#5f8a3a', yellow: '#d9b23a', orange: '#d0782c', red: '#b5462c' };
// Nimmt den ersten Treffer, deshalb stehen Sonderfälle vor den allgemeinen Mustern.
const PATTERNS = [
  [/^(.*_)?air$|glass|torch|lantern|rail$|_button|lever|tripwire|redstone_wire|chain|_bars|ladder|^light$|barrier|_head|_skull|candle|item_frame|painting|_sign$|banner|end_rod|lightning_rod|structure_void|fire$|scaffolding|cobweb|pressure_plate/, null],
  [/tulip|dandelion|poppy|orchid|allium|bluet|daisy|cornflower|lily_of|wither_rose|eyeblossom|torchflower|pitcher|sapling|propagule|short_|tall_grass|^fern$|large_fern|dead_bush|^bush$|firefly_bush|rose_bush|lilac|peony|sunflower|sugar_cane|kelp|seagrass|_coral$|coral_fan|coral_wall|sea_pickle|(hanging|crimson|warped)_roots$|sprouts|_fungus|^(red|brown|shelf)_mushroom$|vines|^vine$|glow_lichen|sculk_vein|hanging_moss|wildflowers|petals|leaf_litter|frogspawn|dripleaf|cocoa|_stem$(?<!mushroom_stem|crimson_stem|warped_stem)|spore_blossom|bubble_column|^bamboo/, null],
  [/warped_(nylium|wart)/, '#23706a'], [/crimson_nylium/, '#8c2626'], [/mangrove_roots/, '#4d3b28'], [/^tnt$/, '#c33a25'], [/ancient_debris/, '#62463c'], [/^shulker_box/, '#8d638f'],
  [/water|^ice$|frosted_ice/, '#3f76c4'], [/^lava/, '#e2661c'], [/packed_ice|blue_ice|brittle_ice/, '#8db4ee'],
  [/^snow|powder_snow/, '#f2f6f8'], [/grass_block/, '#6fa544'], [/moss/, '#5d7a30'], [/podzol/, '#6d4a22'], [/mycelium/, '#77686d'],
  [/lily_pad|cactus|melon$/, '#4f8a2c'], [/pumpkin|jack_o/, '#cf7a1c'], [/hay_|wheat/, '#c9a722'], [/carrots|potatoes|beetroots|berry_bush|azalea/, '#5f8f35'],
  [/farmland/, '#6f4a2b'], [/dirt_path/, '#a08a4c'], [/dirt|mud/, '#85603f'], [/^sand$|^sandstone|_sandstone|suspicious_sand/, '#dccf9d'], [/^red_sand|red_sandstone/, '#bb6a28'],
  [/gravel/, '#847f7d'], [/clay$/, '#a0a6b3'], [/terracotta$(?<!_terracotta)/, '#985e44'], [/bookshelf|lectern|crafting|barrel|chest$|loom|table|composter|jukebox|note_block|beehive/, '#a37c48'],
  [/deepslate|basalt|blackstone|soulshale/, '#4d4d52'], [/nether_gold|netherrack|nether_wart|magma/, '#73302f'], [/nether_brick/, '#32191d'], [/soul_s/, '#54413a'],
  [/shroomlight|glowstone|froglight/, '#e8b45c'], [/end_stone/, '#dce0a4'], [/purpur|chorus/, '#a67ba5'], [/obsidian|portal/, '#1c1428'], [/bedrock/, '#555'],
  [/sea_lantern|quartz|calcite|bone_block|diorite/, '#dedcd6'], [/prismarine/, '#639c93'], [/granite|dripstone/, '#98694f'], [/tuff/, '#6c6d66'], [/sulfur/, '#d8cf5a'], [/cinnabar/, '#b23a34'],
  [/resin/, '#dd6a1f'], [/sculk/, '#0f2b33'], [/amethyst/, '#8661bd'], [/honey/, '#e3942a'], [/slime/, '#73bb5f'], [/sponge/, '#c3c24c'],
  [/oxidized/, '#53a184'], [/weathered/, '#6c9a70'], [/exposed/, '#a17d66'], [/copper/, '#c06c50'], [/gold/, '#f3ce41'], [/iron/, '#d5d5d5'], [/diamond/, '#5edcd2'], [/emerald/, '#35c965'],
  [/netherite/, '#474046'], [/lapis/, '#2450a4'], [/redstone/, '#a81c0c'], [/coal/, '#1d1d1f'], [/brick$|^bricks$|^brick_/, '#975f50'], [/mushroom_block/, '#b5504a'], [/mushroom_stem/, '#cdc7b9'],
];

const blend = (a, b) => `#${[1, 3, 5].map((i) => Math.round((parseInt(a.slice(i, i + 2), 16) + parseInt(b.slice(i, i + 2), 16)) / 2).toString(16).padStart(2, '0')).join('')}`;

// Farbe von oben gesehen, null für Luft und kleine Pflanzen, durch die man auf den Boden schaut.
export function blockColor(id) {
  if (/leaves$/.test(id)) return LEAVES[Object.keys(LEAVES).find((name) => id.startsWith(name))] ?? '#457e2e';
  const wood = Object.keys(WOODS).find((name) => new RegExp(`^(stripped_)?${name}_(log|wood|planks|stairs|slab|door|trapdoor|fence|fence_gate|stem|hyphae|shelf|block|mosaic)`).test(id));
  if (wood) return WOODS[wood];
  const dye = id.match(/^(light_blue|light_gray|[a-z]+)_(wool|carpet|concrete|terracotta|glazed|bed$|shulker|cushion)/)?.[1];
  if (DYES[dye]) return id === `${dye}_terracotta` ? blend(DYES[dye], '#985e44') : DYES[dye];
  const found = PATTERNS.find(([pattern]) => pattern.test(id));
  return found ? found[1] : '#7d7d80';
}
export const woodColor = (id) => WOODS[Object.keys(WOODS).find((name) => id.replace('stripped_', '').startsWith(`${name}_`))];
