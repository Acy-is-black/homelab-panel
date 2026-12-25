// Gezeichnete Block-Welt: Kopfbild, Untergrund, Blockschrift, Figuren. Alles selbst gemalt, keine Grafiken von Mojang.
import { t } from './i18n.js';

const BLOCK = 8;
const still = matchMedia('(prefers-reduced-motion: reduce)');

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const css = (color, alpha = 1) => `rgb(${color.map(Math.round).join(' ')} / ${alpha})`;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
// Immer gleiche „Zufallszahl“ je Stelle, damit die Welt beim Neuzeichnen nicht flackert.
const noise = (x, y = 0) => {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 2 ** 32;
};

// 5 × 7 Pixel je Buchstabe, jede Zahl ist eine Zeile.
const GLYPHS = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 14],
  H: [17, 17, 17, 31, 17, 17, 17], I: [7, 2, 2, 2, 2, 2, 7], K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31], M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17], Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31], Ü: [17, 0, 17, 17, 17, 17, 14],
};

function wordCells(word) {
  const cells = [];
  let left = 0;
  for (const letter of word) {
    const width = letter === 'I' ? 3 : 5;
    GLYPHS[letter].forEach((row, y) => {
      for (let x = 0; x < width; x++) {
        if (row >> (width - 1 - x) & 1) cells.push({ x: left + x, y });
      }
    });
    left += width + 1;
  }
  return { cells, width: left - 1 };
}

// Überschrift in Blockschrift, der echte Text bleibt für Screenreader erhalten.
export function blockHeading(heading) {
  const { cells, width } = wordCells(heading.textContent.toUpperCase());
  const canvas = document.createElement('canvas');
  canvas.width = width + 1;
  canvas.height = 8;
  canvas.style.width = `${(width + 1) * 3}px`;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#5d4426';
  for (const { x, y } of cells) ctx.fillRect(x + 1, y + 1, 1, 1);
  for (const { x, y } of cells) {
    ctx.fillStyle = y < 1 ? '#fffdf5' : '#f1dfbd';
    ctx.fillRect(x, y, 1, 1);
  }
  const text = document.createElement('span');
  text.className = 'sr';
  text.textContent = heading.textContent;
  heading.replaceChildren(canvas, text);
}

// Jeder Name bekommt immer dieselbe ausgedachte Figur.
function looks(name) {
  let seed = 7;
  for (const char of name) seed = Math.imul(seed, 31) + char.charCodeAt(0) | 0;
  const pick = (list, salt) => list[Math.floor(noise(seed, salt) * list.length)];
  return {
    skin: pick(['#f0c39a', '#d89b6c', '#a86b42', '#7a4a2c', '#f5d3b3'], 1),
    hair: pick(['#2d1b10', '#5b3419', '#c98a2d', '#a8371f', '#1d2230', '#d8d2c4', '#7d3f98'], 2),
    shirt: pick(['#2aa198', '#c8452f', '#3f6fd1', '#d9972b', '#7b4fb8', '#4c9a3f', '#d46a9a'], 3),
    long: noise(seed, 4) > .5,
    beard: noise(seed, 5) > .7,
  };
}

export function faceCanvas(name) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 8;
  canvas.className = 'face';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  const { skin, hair, long, beard } = looks(name);
  const box = (color, ...area) => { ctx.fillStyle = color; ctx.fillRect(...area); };
  box(skin, 0, 0, 8, 8);
  box(hair, 0, 0, 8, 2);
  box(hair, 0, 2, 1, long ? 5 : 1);
  box(hair, 7, 2, 1, long ? 5 : 1);
  if (beard) box(hair, 1, 6, 6, 2);
  box('#fff', 1, 4, 2, 1);
  box('#fff', 5, 4, 2, 1);
  box('#26315e', 2, 4, 1, 1);
  box('#26315e', 5, 4, 1, 1);
  box('#00000040', 3, 5, 2, 1);
  box(beard ? '#00000060' : '#7c3b2e', 3, 6, 2, 1);
  return canvas;
}

// 8 × 8 Pixel für die Reiter, jede Zahl ist eine Zeile.
const ICONS = {
  players: [126, 255, 255, 153, 255, 231, 195, 126],
  chat: [255, 255, 129, 255, 135, 255, 48, 32],
  world: [60, 110, 223, 143, 199, 227, 102, 60],
  target: [24, 126, 66, 219, 219, 66, 126, 24],
  logs: [254, 130, 186, 130, 186, 130, 178, 254],
  files: [0, 240, 255, 129, 129, 129, 255, 0],
  backups: [0, 126, 255, 255, 231, 255, 255, 126],
  settings: [24, 90, 126, 231, 231, 126, 90, 24],
  map: [195, 231, 189, 165, 165, 189, 231, 195],
  console: [0, 192, 96, 48, 96, 192, 15, 15],
};

export function iconCanvas(name) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 8;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f1dfbd';
  ICONS[name].forEach((row, y) => { for (let x = 0; x < 8; x++) if (row >> (7 - x) & 1) ctx.fillRect(x, y, 1, 1); });
  return canvas;
}

const BLOCKS = {
  dirt: ['#7a5233', '#6b462b', '#8b6040', '#5d3c25'],
  grass: ['#6cb23e', '#5da034', '#7cc24a', '#4f8d2c'],
  stone: ['#74767c', '#696b71', '#808288', '#5d5f66'],
  deep: ['#43434d', '#3b3b45', '#4c4c57', '#33333c'],
  wood: ['#5f4325', '#533a1f', '#6c4d2c', '#472f18'],
  leaves: ['#3f8a35', '#35782d', '#4b9a3e', '#2b6626'],
  planks: ['#b98d55', '#ab8049', '#c59a62', '#9a713e'],
  gold: ['#f3ce41', '#e0b52c', '#ffe47a', '#c5961c'],
  iron: ['#d3d5d8', '#bfc2c6', '#e8eaec', '#a4a8ae'],
  copper: ['#c87653', '#b56543', '#dd8f6b', '#97502f'],
};
const ORES = ['#f2b84b', '#e0523f', '#4fd0c5', '#24242a'];

function drawBlock(ctx, type, x, y) {
  const colors = BLOCKS[type];
  const column = x / BLOCK, row = y / BLOCK;
  ctx.fillStyle = colors[0];
  ctx.fillRect(x, y, BLOCK, BLOCK);
  for (let i = 0; i < 13; i++) {
    const a = noise(column * 31 + i, row * 17), b = noise(column * 13, row * 37 + i);
    ctx.fillStyle = colors[1 + i % 3];
    ctx.fillRect(x + Math.floor(a * 7), y + Math.floor(b * 8), 1 + (i & 1), 1);
  }
}

function drawGrass(ctx, x, y) {
  drawBlock(ctx, 'dirt', x, y);
  for (let i = 0; i < BLOCK; i++) {
    const depth = 2 + Math.floor(noise(x + i, y) * 3);
    ctx.fillStyle = BLOCKS.grass[Math.floor(noise(x + i, y + 9) * 3)];
    ctx.fillRect(x + i, y, 1, depth);
    ctx.fillStyle = '#95d862';
    ctx.fillRect(x + i, y, 1, 1);
  }
}

// Figur mit den Füßen auf "foot". look: { step, hop, light, hurt }
function drawFigure(ctx, name, x, foot, { step = 0, hop = 0, light = 1, hurt = 0 } = {}) {
  const { skin, hair, shirt, long } = looks(name);
  const box = (color, dx, dy, w, h) => { ctx.fillStyle = css(mix(mix(rgb(color), [20, 22, 60], (1 - light) * .45), [255, 40, 30], hurt)); ctx.fillRect(x + dx, foot - hop - dy, w, h); };
  ctx.fillStyle = '#0003';
  ctx.fillRect(x - 1, foot, 8, 1);
  box('#2f3a66', 1, 4, 2, 4 - step);
  box('#26305a', 3, 4, 2, 3 + step);
  box(shirt, 0, 9, 6, 5);
  box(skin, -1, 8, 1, 3);
  box(skin, 6, 8, 1, 3);
  box(skin, 0, 15, 6, 6);
  box(hair, 0, 16, 6, 2);
  if (long) box(hair, 0, 14, 1, 4);
  box('#26315e', 2, 13, 1, 1);
  box('#26315e', 4, 13, 1, 1);
}

// Siegertreppchen: names[0] steht in der Mitte auf Gold.
export function podiumCanvas(names) {
  const canvas = document.createElement('canvas');
  canvas.width = 120;
  canvas.height = 46;
  canvas.className = 'podium';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  for (const [place, left, rows, type] of [[1, 8, 2, 'iron'], [2, 88, 1, 'copper'], [0, 48, 3, 'gold']]) {
    const top = 46 - rows * BLOCK;
    for (let row = 0; row < rows; row++) for (let i = 0; i < 3; i++) drawBlock(ctx, type, left + i * BLOCK, top + row * BLOCK);
    ctx.fillStyle = '#fff6';
    ctx.fillRect(left, top, 24, 1);
    if (!names[place]) continue;
    drawFigure(ctx, names[place], left + 9, top);
    if (place) continue;
    // Krone
    ctx.fillStyle = '#ffd84d';
    ctx.fillRect(left + 9, top - 18, 6, 2);
    for (const dx of [0, 2, 5]) ctx.fillRect(left + 9 + dx, top - 20, 1, 2);
  }
  return canvas;
}

const pixelSize = () => innerWidth < 760 ? 3 : 4;

// Untergrund hinter der Seite: Erde, dann Stein, dann Tiefengestein mit Erzen.
export function paintGround(canvas) {
  const size = pixelSize();
  const width = Math.ceil(canvas.clientWidth / size), height = Math.ceil(canvas.clientHeight / size);
  if (!width || !height || (canvas.width === width && canvas.height === height)) return;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  for (let y = 0; y < height; y += BLOCK) {
    for (let x = 0; x < width; x += BLOCK) {
      const row = y / BLOCK, wobble = Math.floor(noise(x >> 4, 3) * 3 + noise(x >> 3, 8) * 2);
      const type = row < 4 + wobble ? 'dirt' : row < 17 + wobble * 2 ? 'stone' : 'deep';
      drawBlock(ctx, type, x, y);
      const vein = noise(x >> 4, (y >> 4) + 99);
      if (type === 'dirt' || vein < .87) continue;
      ctx.fillStyle = ORES[Math.floor(noise(x >> 4, (y >> 4) + 7) * ORES.length)];
      for (let i = 0; i < 5; i++) ctx.fillRect(x + 1 + Math.floor(noise(x + i, y) * 5), y + 1 + Math.floor(noise(x, y + i) * 5), 2, 1 + (i & 1));
    }
  }
  // Nach unten dunkler, damit die Bedienfelder im Vordergrund bleiben.
  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, '#1a0f08a0');
  shade.addColorStop(.35, '#14110fc4');
  shade.addColorStop(1, '#0d0c11d0');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
}

// light: 0 = Nacht, 0.5 = Dämmerung, 1 = Tag
const SKY = { top: ['#0a0e2a', '#3a2a6b', '#3f93e6'], low: ['#2b3478', '#f2935f', '#c4ebff'], word: ['#aab3ea', '#ffe0b0', '#fffaf0'] };
const shade = (name, light) => {
  const [night, dusk, day] = SKY[name].map(rgb);
  return light < .5 ? mix(night, dusk, light * 2) : mix(dusk, day, light * 2 - 1);
};

// Helligkeit zur Spielzeit: Minecraft geht um 12000 unter und um 23000 wieder auf.
const daylight = (ticks) => ticks < 12_000 ? 1 : ticks < 13_500 ? 1 - (ticks - 12_000) / 1500 : ticks < 22_300 ? 0 : (ticks - 22_300) / 1700;

export function createScene(canvas, tags, onPlayer) {
  const ctx = canvas.getContext('2d');
  const land = document.createElement('canvas');
  const landCtx = land.getContext('2d');
  let width = 0, height = 0, size = 4, light = .5, landLight = -1, visible = true, lastFrame = 0, frames = 0;
  let view = { word: t('MOMENT'), light: .5, busy: true, grass: false, players: [], form: null, ticks: null, flows: false, weather: 'clear' };
  let ticksAt = 0, wet = 0;
  const effects = [];
  let word = wordCells(view.word), wordSince = performance.now();

  // Höhe des Bodens in Blöcken: vorne flach, an den Rändern Hügel.
  const hill = (column) => {
    const columns = Math.ceil(width / BLOCK), edge = Math.min(column, columns - 1 - column);
    const rise = columns > 24 ? clamp(5 - edge * .55, 0, 4) : 0;
    return 2 + Math.round(rise * (.75 + noise(column >> 1, 5) * .3));
  };
  const surface = (column) => height - hill(column) * BLOCK;

  function paintLand() {
    land.width = width;
    land.height = height;
    const columns = Math.ceil(width / BLOCK);
    // Unterkante auf das Blockraster legen, sonst reißen die Muster.
    landCtx.setTransform(1, 0, 0, 1, 0, height % BLOCK);
    const bottom = height - height % BLOCK;
    const tree = (column, trunk) => {
      const x = column * BLOCK, y = bottom - hill(column) * BLOCK;
      for (let i = 1; i <= trunk; i++) drawBlock(landCtx, 'wood', x, y - i * BLOCK);
      for (const [dx, dy] of [[-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1], [0, 2]]) drawBlock(landCtx, 'leaves', x + dx * BLOCK, y - (trunk + dy) * BLOCK);
    };
    for (let column = 0; column < columns; column++) {
      const top = hill(column);
      for (let row = 1; row <= top; row++) {
        const x = column * BLOCK, y = bottom - row * BLOCK;
        if (row === top) drawGrass(landCtx, x, y);
        else drawBlock(landCtx, row < top - 2 ? 'stone' : 'dirt', x, y);
      }
      // Gräser und Blumen
      const x = column * BLOCK + Math.floor(noise(column, 21) * 6), y = bottom - top * BLOCK;
      if (noise(column, 20) > .45) {
        landCtx.fillStyle = '#5da034';
        landCtx.fillRect(x, y - 2, 1, 2);
        landCtx.fillRect(x + 2, y - 1, 1, 1);
        if (noise(column, 22) > .6) {
          landCtx.fillStyle = noise(column, 23) > .5 ? '#ffd84d' : '#ff7a6b';
          landCtx.fillRect(x, y - 3, 1, 1);
        }
      }
    }
    if (columns > 24) {
      tree(2, 3);
      tree(6, 2);
      tree(columns - 3, 3);
      const x = (columns - 11) * BLOCK, y = bottom - 2 * BLOCK;
      // Haus auf ebenem Boden
      for (let column = 0; column < 4; column++) for (let row = 1; row <= 3; row++) drawBlock(landCtx, column % 3 ? 'planks' : 'wood', x + column * BLOCK, y - row * BLOCK);
      for (let step = 0; step < 3; step++) for (let column = step - 1; column < 5 - step; column++) drawBlock(landCtx, 'wood', x + column * BLOCK, y - (4 + step) * BLOCK);
      landCtx.fillStyle = '#3b2613';
      landCtx.fillRect(x + 9, y - 14, 6, 14);
      landCtx.fillStyle = '#e3bd62';
      landCtx.fillRect(x + 13, y - 7, 1, 1);
    }
    landCtx.setTransform(1, 0, 0, 1, 0, 0);
    landCtx.globalCompositeOperation = 'source-atop';
    landCtx.fillStyle = light < .5 ? css(mix([10, 14, 52], [72, 30, 70], light * 2), .66 - light * .7) : css([72, 30, 70], (1 - light) * .6);
    landCtx.fillRect(0, 0, width, height);
    landCtx.globalCompositeOperation = 'source-over';
    if (columns > 24) {
      // Fenster leuchtet, sobald es dunkel wird.
      const x = (columns - 11) * BLOCK + 18, y = bottom - 2 * BLOCK - 15 + height % BLOCK;
      landCtx.fillStyle = light < .8 ? '#ffcf5c' : '#a9d9ec';
      landCtx.fillRect(x, y, 6, 6);
      if (light < .8) { landCtx.fillStyle = '#ffcf5c22'; landCtx.fillRect(x - 4, y - 4, 14, 14); }
      landCtx.fillStyle = '#5f4325';
      landCtx.fillRect(x + 3, y, 1, 6);
      landCtx.fillRect(x, y + 3, 6, 1);
    }
    landLight = light;
  }

  // Läuft zwischen den Abfragen weiter, 20 Ticks je Sekunde.
  const dayTicks = () => (view.ticks + (view.flows ? (performance.now() - ticksAt) / 50 : 0)) % 24_000;
  const targetLight = () => view.ticks === null ? view.light : daylight(dayTicks()) * (view.weather === 'clear' ? 1 : .8);

  function drawSky(time) {
    const grey = [88, 98, 112].map((v) => v * (.25 + light * .75));
    const top = mix(shade('top', light), grey, wet * .6), low = mix(shade('low', light), grey, wet * .5), bands = 14, step = Math.ceil(height / bands);
    for (let i = 0; i < bands; i++) {
      ctx.fillStyle = css(mix(top, low, (i / (bands - 1)) ** 1.3));
      ctx.fillRect(0, i * step, width, step);
    }
    const dark = clamp(1 - light * 1.7);
    if (dark) {
      for (let i = 0; i < width / 5; i++) {
        const twinkle = .55 + .45 * Math.sin(time / 900 + i * 2.1);
        ctx.fillStyle = css([255, 255, 255], dark * twinkle * (.35 + noise(i, 44) * .65));
        ctx.fillRect(Math.floor(noise(i, 41) * width), Math.floor(noise(i, 42) * height * .7), 1, 1);
      }
    }
    const narrow = width < 200;
    let x = Math.round(width * (narrow ? .54 : .84));
    const rest = Math.round(height * (narrow ? .12 : .2));
    const disc = (y, color, inner, r) => {
      for (const [grow, alpha] of [[12, .07], [7, .12], [3, .18]]) {
        ctx.fillStyle = css(color, alpha);
        ctx.fillRect(x - r - grow, y - r - grow, 2 * (r + grow), 2 * (r + grow));
      }
      ctx.fillStyle = css(color);
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      ctx.fillStyle = css(inner);
      ctx.fillRect(x - r + 2, y - r + 2, 2 * r - 4, 2 * r - 4);
    };
    const real = view.ticks !== null, hour = real ? dayTicks() : 0;
    // Mit echter Spielzeit wandern Sonne und Mond in einem Bogen von links nach rechts.
    const arc = (part) => { x = Math.round(width * (.04 + part * .92)); return Math.round(rest + (1 - Math.sin(Math.PI * clamp(part))) * height * .62); };
    const sun = real ? arc(((hour + 1200) % 24_000) / 14_400) : Math.round(rest + (1 - light) * height * .95);
    if (sun < height && wet < .9) disc(sun, rgb('#ffd65a'), rgb('#fff3b8'), 8);
    const moon = real ? hour > 12_300 || hour < 400 ? arc(((hour + 24_000 - 12_300) % 24_000) / 12_100) : height : Math.round(rest + light * height * 1.6);
    if (moon < height) {
      disc(moon, rgb('#c9d2f5'), rgb('#eef1ff'), 7);
      ctx.fillStyle = '#b4bee8';
      ctx.fillRect(x - 3, moon - 3, 3, 2);
      ctx.fillRect(x + 1, moon + 1, 2, 2);
    }
    // Zwei Bergketten, die im Dunst verschwinden
    for (const [scale, base, seed, haze] of [[9, .52, 60, .28], [6, .36, 80, .5]]) {
      ctx.fillStyle = css(mix(low, mix([38, 62, 92], [14, 18, 48], 1 - light), haze));
      for (let i = 0; i * 4 < width; i++) {
        const a = i / scale, left = Math.floor(a), t = a - left, smooth = t * t * (3 - 2 * t);
        const rise = noise(left, seed) + (noise(left + 1, seed) - noise(left, seed)) * smooth;
        const h = Math.round((base * .45 + rise * base * .55) * Math.min(height, 110) / 4) * 4;
        ctx.fillRect(i * 4, height - 16 - h, 4, h + 16);
      }
    }
    // Wolken aus flachen Blöcken
    const span = width + 80;
    for (let i = 0; i < Math.max(3, span / 75); i++) {
      const cx = Math.floor((noise(i, 70) * span + time * (.0012 + noise(i, 71) * .0014)) % span) - 50;
      const cy = Math.floor(noise(i, 72) * Math.min(height, 110) * .42) + 3, w = 18 + Math.floor(noise(i, 73) * 20);
      ctx.fillStyle = css(mix(low, [255, 255, 255], .25 + light * .6), .25 + light * .5);
      ctx.fillRect(cx, cy, w, 4);
      ctx.fillRect(cx + 5, cy - 3, w - 14, 3);
    }
  }

  function wordBox() {
    const limit = width * (width < 200 ? .84 : .56);
    let cell = clamp(Math.floor(Math.min(limit / word.width, height * .3 / 7)), 1, 5);
    let x = Math.floor((width - word.width * cell) / 2), y = height - 2 * BLOCK - (width < 200 ? 22 : 27) - 7 * cell;
    if (view.form) {
      const box = view.form.getBoundingClientRect();
      cell = clamp(Math.floor(Math.min(width * .86 / word.width, box.top / size / 10)), 1, 4);
      x = Math.floor((width - word.width * cell) / 2);
      y = Math.max(2, Math.floor(box.top / size - 7 * cell - 5));
    }
    return { x, y, cell };
  }

  function drawWord(time) {
    const { x: left, y: top, cell } = wordBox();
    const age = still.matches ? Infinity : time - wordSince;
    const face = shade('word', light), side = mix([38, 24, 66], [62, 50, 92], light);
    const depth = Math.max(1, Math.round(cell * .55));
    const drawn = word.cells.flatMap((c) => {
      const progress = clamp((age - (c.x * 14 + (6 - c.y) * 22)) / 180);
      return progress ? [{ ...c, px: left + c.x * cell, py: Math.round(top + c.y * cell - (1 - progress) * 14) }] : [];
    });
    ctx.fillStyle = css(side);
    for (const { px, py } of drawn) for (let i = 1; i <= depth; i++) ctx.fillRect(px + i, py + i, cell, cell);
    for (const c of drawn) {
      // Solange der Server arbeitet, läuft ein Lichtstreifen durch das Wort.
      const sweep = view.busy && !still.matches ? clamp(1 - Math.abs((time / 45) % (word.width + 24) - 12 - c.x - c.y) / 5) : 0;
      const tint = .93 + noise(c.x, c.y) * .07;
      ctx.fillStyle = css(mix(face.map((v) => v * tint), [255, 190, 70], sweep * .75));
      ctx.fillRect(c.px, c.py, cell, cell);
      if (view.grass && c.y === 0 && cell > 1) {
        ctx.fillStyle = BLOCKS.grass[Math.floor(noise(c.x, 3) * 3)];
        ctx.fillRect(c.px, c.py, cell, Math.ceil(cell / 3));
        ctx.fillRect(c.px + Math.floor(noise(c.x, 4) * cell), c.py, 1, Math.ceil(cell / 3) + 1);
      }
    }
  }

  const shown = () => view.players.slice(0, Math.max(3, Math.floor(width / 40)));
  function playerSpot(index, time) {
    const count = shown().length;
    // Auf der Wiese zwischen Bäumen und Haus
    const from = width > 24 * BLOCK ? 8 * BLOCK : 8, to = width > 24 * BLOCK ? width - 12 * BLOCK : width - 8;
    const stroll = still.matches ? 0 : Math.round(Math.sin(time / 2600 + index * 1.9) * 3);
    return Math.round(from + (to - from) * (index + .5) / count) - 3 + stroll;
  }

  function drawPlayers(time) {
    for (let i = 0; i < tags.children.length; i++) tags.children[i].hidden = i >= shown().length;
    shown().forEach((name, index) => {
      const x = playerSpot(index, time), foot = surface(Math.floor((x + 3) / BLOCK));
      const age = (kind) => { const effect = effects.findLast((e) => e.name === name && e.kind === kind); return effect && !still.matches ? time - effect.since : Infinity; };
      const falling = clamp(1 - age('joined') / 700) ** 2 * foot;
      const jump = age('advancement') < 1600 ? Math.abs(Math.sin(age('advancement') / 130)) * 5 : 0;
      const hop = !still.matches && noise(Math.floor(time / 450), index + 300) > .93 ? 2 : 0;
      drawFigure(ctx, name, x, foot, { light, hop: Math.round(falling + jump) || hop, step: still.matches ? 0 : Math.floor(time / 260 + index) % 2, hurt: age('death') < 1200 ? .65 : 0 });
      // Teilchen: lila beim Beitreten, grau beim Sterben, gold bei einem Erfolg
      for (const [kind, color] of [['joined', [190, 110, 255]], ['death', [225, 225, 235]], ['advancement', [255, 216, 77]]]) {
        const t = age(kind) / 1600;
        if (t >= 1) continue;
        for (let i = 0; i < 16; i++) {
          ctx.fillStyle = css(color, 1 - t);
          ctx.fillRect(Math.round(x + 3 + (noise(i, 401) - .5) * (10 + t * 26)), Math.round(foot - noise(i, 402) * 16 - t * 16 * noise(i, 403)), 1 + (i & 1), 1 + (i & 1));
        }
      }
      const tag = tags.children[index];
      if (tag) tag.style.transform = `translate(${(x + 3) * size}px, ${(foot - 17) * size}px) translate(-50%, -100%)`;
    });
  }

  function drawRain(time) {
    if (wet < .05) return;
    ctx.fillStyle = css([170, 195, 235], .5 * wet);
    for (let i = 0; i < width / 2.5; i++) {
      const speed = .09 + noise(i, 501) * .05, y = still.matches ? noise(i, 502) * height : (noise(i, 502) * height + time * speed) % height;
      ctx.fillRect(Math.floor(noise(i, 503) * width), Math.floor(y), 1, 3 + (i & 1));
    }
  }

  function drawFireworks(time) {
    for (const { kind, since, seed } of effects) {
      if (kind !== 'fireworks' || still.matches) continue;
      for (let shot = 0; shot < 9; shot++) {
        const t = (time - since - shot * 420) / 1500;
        if (t < 0 || t > 1) continue;
        const x = width * (.12 + noise(shot, seed) * .76), y = height * (.12 + noise(shot, seed + 1) * .3);
        const color = [[255, 90, 80], [255, 210, 70], [110, 230, 120], [90, 190, 255], [215, 130, 255]][Math.floor(noise(shot, seed + 2) * 5)];
        if (t < .3) { ctx.fillStyle = css(color); ctx.fillRect(Math.round(x), Math.round(height - (height - y) * t / .3), 1, 3); continue; }
        const open = (t - .3) / .7;
        ctx.fillStyle = css(mix([255, 255, 255], color, clamp(open * 3)), 1 - open);
        for (let i = 0; i < 28; i++) {
          const angle = i / 28 * Math.PI * 2, reach = (1 - (1 - open) ** 3) * (i % 2 ? 20 : 13);
          ctx.fillRect(Math.round(x + Math.cos(angle) * reach), Math.round(y + Math.sin(angle) * reach + open * open * 8), 1, 1);
        }
      }
    }
    while (effects.length && time - effects[0].since > 6000) effects.shift();
  }

  function drawNight(time) {
    if (light > .6 || !visible) return;
    for (let i = 0; i < width / 28; i++) {
      const glow = Math.sin(time / 700 + i * 3) * .5 + .5;
      ctx.fillStyle = `rgb(255 226 110 / ${glow * (1 - light * 1.6)})`;
      ctx.fillRect(Math.round(noise(i, 90) * width + Math.sin(time / 1900 + i) * 6), Math.round(height - 18 - noise(i, 91) * 16 + Math.cos(time / 1500 + i) * 3), 1, 1);
    }
  }

  function draw(time) {
    if (Math.abs(landLight - light) > .012 || landLight < 0 || (landLight !== light && light === targetLight())) paintLand();
    drawSky(time);
    ctx.drawImage(land, 0, 0);
    drawWord(time);
    drawPlayers(time);
    drawNight(time);
    drawFireworks(time);
    drawRain(time);
  }

  function frame(time) {
    frames = requestAnimationFrame(frame);
    if (time - lastFrame < 45) return;
    const passed = Math.min(100, time - lastFrame);
    lastFrame = time;
    const target = targetLight();
    light += clamp(target - light, -passed / 2400, passed / 2400);
    wet += clamp((view.weather === 'clear' ? 0 : 1) - wet, -passed / 2000, passed / 2000);
    draw(time);
  }

  function refresh() {
    cancelAnimationFrame(frames);
    if (!width || !visible) return;
    if (still.matches) {
      light = targetLight();
      wet = view.weather === 'clear' ? 0 : 1;
      draw(0);
    } else {
      frames = requestAnimationFrame(frame);
    }
  }

  new ResizeObserver(() => {
    size = pixelSize();
    width = Math.ceil(canvas.clientWidth / size);
    height = Math.ceil(canvas.clientHeight / size);
    if (!width || !height) return;
    canvas.width = width;
    canvas.height = height;
    landLight = -1;
    draw(still.matches ? 0 : performance.now());
    refresh();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; refresh(); }).observe(canvas);
  still.addEventListener('change', refresh);

  // Figur unter dem Zeiger oder Finger, mit Rand, damit man sie auch am Handy trifft.
  const playerAt = ({ offsetX, offsetY }) => shown()
    .map((name, index) => { const x = playerSpot(index, lastFrame) + 3; return { name, gap: Math.abs(x * size - offsetX), above: surface(Math.floor(x / BLOCK)) * size - offsetY }; })
    .filter(({ gap, above }) => gap < 28 && above > -14 && above < 24 * size).sort((a, b) => a.gap - b.gap)[0]?.name;
  canvas.addEventListener('pointermove', (event) => { canvas.style.cursor = playerAt(event) ? 'pointer' : ''; });
  canvas.addEventListener('click', (event) => { const name = playerAt(event); if (name) onPlayer(name); });

  // Reaktion auf etwas, das im Spiel passiert ist. Dieselbe Uhr wie requestAnimationFrame.
  function react({ kind, name, text }) {
    effects.push({ kind, name, since: performance.now(), seed: Math.floor(Math.random() * 1000) });
    const tag = kind === 'say' && [...tags.children].find((node) => node.firstChild.textContent === name);
    if (!tag) return;
    tag.querySelector('i')?.remove();
    const bubble = Object.assign(document.createElement('i'), { textContent: text.length > 60 ? `${text.slice(0, 60)}…` : text });
    tag.append(bubble);
    setTimeout(() => bubble.remove(), 7000);
  }

  return Object.assign((next) => {
    const players = view.players.join();
    if (next.ticks !== undefined && next.ticks !== view.ticks) ticksAt = performance.now();
    view = { ...view, ...next };
    if (next.word && next.word !== word.name) {
      word = { ...wordCells(next.word), name: next.word };
      wordSince = performance.now();
    }
    if (view.players.join() !== players) {
      tags.replaceChildren(...view.players.map((name) => {
        const tag = document.createElement('span');
        tag.append(Object.assign(document.createElement('b'), { textContent: name }));
        return tag;
      }));
    }
    if (still.matches) refresh();
  }, { react });
}
