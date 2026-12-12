// Alles, was das Panel an Minecraft schicken darf. Namen aus Minecraft 26.4, der Workflow „Echter Server“ prüft jeden Eintrag.

// Ticks am Tag, 0 = 6 Uhr
export const TIMES = { morning: 1000, noon: 6000, evening: 12_000, night: 13_000 };
export const WEATHER = ['clear', 'rain', 'thunder'];
export const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'];
export const GAMEMODES = ['survival', 'creative', 'adventure', 'spectator'];
export const EFFECT_DURATIONS = ['60', '600', 'infinite'];
export const MAX_COUNT = 64;

// Alle Spielregeln aus Minecraft 26.4 (world/data/minecraft/game_rules.dat), standard ist der Wert einer neuen Welt.
// Schalter haben on/off: Wert in Minecraft, wenn der Schalter an oder aus ist. Manche Regeln sind dort andersherum gemeint. Zahlen haben min/max.
export const RULE_GROUPS = {
  Spieler: {
    keep_inventory: { label: 'Inventar beim Tod behalten', on: 'true', off: 'false', standard: 'false' },
    pvp: { label: 'Spieler können sich verletzen', on: 'true', off: 'false', standard: 'true' },
    natural_health_regeneration: { label: 'Leben heilt von selbst', on: 'true', off: 'false', standard: 'true' },
    fall_damage: { label: 'Fallschaden', on: 'true', off: 'false', standard: 'true' },
    fire_damage: { label: 'Feuerschaden', on: 'true', off: 'false', standard: 'true' },
    drowning_damage: { label: 'Schaden beim Ertrinken', on: 'true', off: 'false', standard: 'true' },
    freeze_damage: { label: 'Schaden durch Kälte', on: 'true', off: 'false', standard: 'true' },
    immediate_respawn: { label: 'Sofort wiederbeleben, ohne Todesbildschirm', on: 'true', off: 'false', standard: 'false' },
    locator_bar: { label: 'Leiste zeigt, wo andere Spieler sind', on: 'true', off: 'false', standard: 'true' },
    show_death_messages: { label: 'Todesmeldungen im Chat', on: 'true', off: 'false', standard: 'true' },
    show_advancement_messages: { label: 'Erfolge im Chat', on: 'true', off: 'false', standard: 'true' },
    ender_pearls_vanish_on_death: { label: 'Enderperlen verschwinden beim Tod', on: 'true', off: 'false', standard: 'true' },
    limited_crafting: { label: 'Nur freigeschaltete Rezepte', on: 'true', off: 'false', standard: 'false' },
    reduced_debug_info: { label: 'Koordinaten (F3) verstecken', on: 'true', off: 'false', standard: 'false' },
    spectators_generate_chunks: { label: 'Zuschauer laden neue Gebiete', on: 'true', off: 'false', standard: 'true' },
    respawn_radius: { label: 'Streuung am Startpunkt (Blöcke)', min: 0, max: 128, standard: '10' },
    players_nether_portal_default_delay: { label: 'Wartezeit im Netherportal (Ticks)', hint: '20 Ticks sind 1 Sekunde.', min: 0, max: 1200, standard: '80' },
    players_nether_portal_creative_delay: { label: 'Wartezeit im Netherportal, Kreativ (Ticks)', min: 0, max: 1200, standard: '0' },
  },
  'Monster und Tiere': {
    mob_griefing: { label: 'Monster zerstören nichts', hint: 'Creeper machen keine Löcher mehr. Dorfbewohner ernten dann aber auch nicht.', on: 'false', off: 'true', standard: 'true' },
    spawn_mobs: { label: 'Tiere und Monster erscheinen', on: 'true', off: 'false', standard: 'true' },
    spawn_monsters: { label: 'Monster erscheinen', on: 'true', off: 'false', standard: 'true' },
    spawn_phantoms: { label: 'Keine Phantome', on: 'false', off: 'true', standard: 'true' },
    spawn_patrols: { label: 'Plünderer-Patrouillen', on: 'true', off: 'false', standard: 'true' },
    raids: { label: 'Überfälle auf Dörfer', on: 'true', off: 'false', standard: 'true' },
    spawn_wardens: { label: 'Wärter erscheinen', on: 'true', off: 'false', standard: 'true' },
    spawn_wandering_traders: { label: 'Fahrende Händler', on: 'true', off: 'false', standard: 'true' },
    spawner_blocks_work: { label: 'Monsterspawner funktionieren', on: 'true', off: 'false', standard: 'true' },
    mob_drops: { label: 'Tiere und Monster lassen Beute fallen', on: 'true', off: 'false', standard: 'true' },
    forgive_dead_players: { label: 'Wütende Tiere beruhigen sich, wenn ihr Ziel stirbt', on: 'true', off: 'false', standard: 'true' },
    universal_anger: { label: 'Wütende Tiere greifen jeden an', on: 'true', off: 'false', standard: 'false' },
    max_entity_cramming: { label: 'Tiere auf einem Block, bevor sie sich erdrücken', min: 0, max: 1000, standard: '24' },
  },
  Welt: {
    advance_time: { label: 'Tageszeit anhalten', on: 'false', off: 'true', standard: 'true' },
    advance_weather: { label: 'Wetter anhalten', on: 'false', off: 'true', standard: 'true' },
    players_sleeping_percentage: { label: 'Einer schläft reicht', hint: 'Die Nacht endet, sobald ein Spieler im Bett liegt.', on: '1', off: '100', standard: '100' },
    fire_spread_radius_around_player: { label: 'Feuer breitet sich nicht aus', on: '0', off: '128', standard: '128' },
    allow_entering_nether_using_portals: { label: 'Nether ist erlaubt', on: 'true', off: 'false', standard: 'true' },
    tnt_explodes: { label: 'TNT explodiert', on: 'true', off: 'false', standard: 'true' },
    projectiles_can_break_blocks: { label: 'Geschosse können Blöcke zerstören', on: 'true', off: 'false', standard: 'true' },
    block_drops: { label: 'Abgebaute Blöcke lassen sich einsammeln', on: 'true', off: 'false', standard: 'true' },
    entity_drops: { label: 'Loren, Boote und Rahmen lassen sich einsammeln', on: 'true', off: 'false', standard: 'true' },
    block_explosion_drop_decay: { label: 'Bei Bett-Explosionen geht Beute verloren', on: 'true', off: 'false', standard: 'true' },
    mob_explosion_drop_decay: { label: 'Bei Creeper-Explosionen geht Beute verloren', on: 'true', off: 'false', standard: 'true' },
    tnt_explosion_drop_decay: { label: 'Bei TNT geht Beute verloren', on: 'true', off: 'false', standard: 'false' },
    spread_vines: { label: 'Ranken wachsen weiter', on: 'true', off: 'false', standard: 'true' },
    water_source_conversion: { label: 'Wasser wird zu neuen Quellen', on: 'true', off: 'false', standard: 'true' },
    lava_source_conversion: { label: 'Lava wird zu neuen Quellen', on: 'true', off: 'false', standard: 'false' },
    random_tick_speed: { label: 'Wachstum von Pflanzen', hint: '3 ist normal, höher geht schneller. Hohe Werte bremsen den Server.', min: 0, max: 100, standard: '3' },
    max_snow_accumulation_height: { label: 'Höchste Schneeschicht', min: 0, max: 8, standard: '1' },
  },
  Technik: {
    command_blocks_work: { label: 'Befehlsblöcke funktionieren', on: 'true', off: 'false', standard: 'true' },
    command_block_output: { label: 'Befehlsblöcke schreiben in den Chat', on: 'true', off: 'false', standard: 'true' },
    send_command_feedback: { label: 'Antworten auf Befehle anzeigen', on: 'true', off: 'false', standard: 'true' },
    log_admin_commands: { label: 'Befehle von Ops ins Log schreiben', on: 'true', off: 'false', standard: 'true' },
    global_sound_events: { label: 'Drachen und Wither sind überall zu hören', on: 'true', off: 'false', standard: 'true' },
    player_movement_check: { label: 'Zu schnelle Spieler zurücksetzen', on: 'true', off: 'false', standard: 'true' },
    elytra_movement_check: { label: 'Zu schnelle Elytren zurücksetzen', on: 'true', off: 'false', standard: 'true' },
    max_command_sequence_length: { label: 'Längste Befehlskette', min: 1, max: 1000000, standard: '65536' },
    max_command_forks: { label: 'Meiste Abzweigungen je Befehl', min: 1, max: 1000000, standard: '65536' },
    max_block_modifications: { label: 'Meiste Blöcke je Befehl', min: 1, max: 1000000, standard: '32768' },
  },
};
export const RULES = Object.assign({}, ...Object.values(RULE_GROUPS));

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
