// Alles, was das Panel an Minecraft schicken darf. Namen aus Minecraft 26.4, der Workflow „Echter Server“ prüft jeden Eintrag.

// Ticks am Tag, 0 = 6 Uhr
export const TIMES = { morning: 1000, noon: 6000, evening: 12_000, night: 13_000 };
export const WEATHER = ['clear', 'rain', 'thunder'];
export const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'];
export const GAMEMODES = ['survival', 'creative', 'adventure', 'spectator'];
export const EFFECT_DURATIONS = ['60', '600', 'infinite'];
export const MAX_COUNT = 64;

// on/off: Wert in Minecraft, wenn der Schalter an oder aus ist. Manche Regeln sind dort andersherum gemeint.
export const RULES = {
  keep_inventory: { label: 'Inventar beim Tod behalten', on: 'true', off: 'false' },
  mob_griefing: { label: 'Monster zerstören nichts', hint: 'Creeper machen keine Löcher mehr. Dorfbewohner ernten dann aber auch nicht.', on: 'false', off: 'true' },
  players_sleeping_percentage: { label: 'Einer schläft reicht', hint: 'Die Nacht endet, sobald ein Spieler im Bett liegt.', on: '1', off: '100' },
  advance_time: { label: 'Tageszeit anhalten', on: 'false', off: 'true' },
  advance_weather: { label: 'Wetter anhalten', on: 'false', off: 'true' },
  fire_spread_radius_around_player: { label: 'Feuer breitet sich nicht aus', on: '0', off: '128' },
  spawn_phantoms: { label: 'Keine Phantome', on: 'false', off: 'true' },
  pvp: { label: 'Spieler können sich verletzen', on: 'true', off: 'false' },
};

export const EFFECTS = {
  night_vision: { label: 'Nachtsicht', level: 0 },
  speed: { label: 'Tempo', level: 1 },
  jump_boost: { label: 'Sprungkraft', level: 1 },
  haste: { label: 'Schneller abbauen', level: 1 },
  strength: { label: 'Stärke', level: 1 },
  resistance: { label: 'Widerstand', level: 1 },
  regeneration: { label: 'Regeneration', level: 1 },
  fire_resistance: { label: 'Feuerschutz', level: 0 },
  water_breathing: { label: 'Unter Wasser atmen', level: 0 },
  slow_falling: { label: 'Sanfter Fall', level: 0 },
  invisibility: { label: 'Unsichtbar', level: 0 },
  glowing: { label: 'Leuchten', level: 0 },
};

export const ITEMS = {
  Essen: {
    bread: 'Brot', cooked_beef: 'Steak', cooked_chicken: 'Gebratenes Hühnchen', baked_potato: 'Ofenkartoffel', apple: 'Apfel', cake: 'Kuchen',
    golden_carrot: 'Goldene Karotte', golden_apple: 'Goldener Apfel', enchanted_golden_apple: 'Verzauberter goldener Apfel',
  },
  Rohstoffe: {
    coal: 'Kohle', iron_ingot: 'Eisenbarren', copper_ingot: 'Kupferbarren', gold_ingot: 'Goldbarren', redstone: 'Redstone', lapis_lazuli: 'Lapislazuli',
    quartz: 'Quarz', emerald: 'Smaragd', diamond: 'Diamant', netherite_ingot: 'Netheritbarren', stick: 'Stock', string: 'Faden', leather: 'Leder',
    bone_meal: 'Knochenmehl', gunpowder: 'Schwarzpulver', slime_ball: 'Schleimball', blaze_rod: 'Lohenrute',
  },
  Bauen: {
    oak_log: 'Eichenstamm', oak_planks: 'Eichenbretter', cobblestone: 'Bruchstein', stone: 'Stein', stone_bricks: 'Steinziegel', bricks: 'Ziegelsteine',
    glass: 'Glas', obsidian: 'Obsidian', torch: 'Fackel', lantern: 'Laterne', ladder: 'Leiter', scaffolding: 'Gerüst', oak_door: 'Eichentür',
    chest: 'Truhe', barrel: 'Fass', crafting_table: 'Werkbank', furnace: 'Ofen', white_bed: 'Weißes Bett', bookshelf: 'Bücherregal',
    enchanting_table: 'Zaubertisch', anvil: 'Amboss', brewing_stand: 'Braustand', ender_chest: 'Endertruhe', shulker_box: 'Shulkerkiste', beacon: 'Leuchtfeuer',
  },
  Werkzeug: {
    iron_pickaxe: 'Eisenspitzhacke', diamond_pickaxe: 'Diamantspitzhacke', netherite_pickaxe: 'Netheritspitzhacke', diamond_axe: 'Diamantaxt', netherite_axe: 'Netheritaxt',
    diamond_shovel: 'Diamantschaufel', netherite_shovel: 'Netheritschaufel', diamond_hoe: 'Diamanthacke', shears: 'Schere', fishing_rod: 'Angel',
    flint_and_steel: 'Feuerzeug', bucket: 'Eimer', water_bucket: 'Wassereimer', lava_bucket: 'Lavaeimer', milk_bucket: 'Milcheimer',
  },
  'Waffen und Rüstung': {
    iron_sword: 'Eisenschwert', diamond_sword: 'Diamantschwert', netherite_sword: 'Netheritschwert', bow: 'Bogen', crossbow: 'Armbrust', arrow: 'Pfeil',
    shield: 'Schild', trident: 'Dreizack', mace: 'Streitkolben',
    iron_helmet: 'Eisenhelm', iron_chestplate: 'Eisenharnisch', iron_leggings: 'Eisenbeinschutz', iron_boots: 'Eisenstiefel',
    diamond_helmet: 'Diamanthelm', diamond_chestplate: 'Diamantharnisch', diamond_leggings: 'Diamantbeinschutz', diamond_boots: 'Diamantstiefel',
    netherite_helmet: 'Netherithelm', netherite_chestplate: 'Netheritharnisch', netherite_leggings: 'Netheritbeinschutz', netherite_boots: 'Netheritstiefel',
    totem_of_undying: 'Totem der Unsterblichkeit',
  },
  Reisen: {
    elytra: 'Elytren', firework_rocket: 'Feuerwerksrakete', ender_pearl: 'Enderperle', ender_eye: 'Enderauge', oak_boat: 'Eichenboot', minecart: 'Lore',
    rail: 'Schiene', powered_rail: 'Antriebsschiene', saddle: 'Sattel', lead: 'Leine', name_tag: 'Namensschild', compass: 'Kompass',
    map: 'Leere Karte', clock: 'Uhr', spyglass: 'Fernrohr', experience_bottle: 'Erfahrungsfläschchen',
  },
  Technik: {
    redstone_torch: 'Redstone-Fackel', repeater: 'Redstone-Verstärker', comparator: 'Redstone-Komparator', piston: 'Kolben', observer: 'Beobachter', hopper: 'Trichter', tnt: 'TNT',
  },
};
export const ITEM_LABELS = Object.assign({}, ...Object.values(ITEMS));
