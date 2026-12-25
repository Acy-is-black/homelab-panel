// Interaktive Karte: verschieben, zoomen, Orte und Spieler anklicken. Die Kacheln zeichnet der Server aus der echten Welt.
import { t } from './i18n.js';
import { faceCanvas } from './scene.js';

const REGION = 512;
const MIN_SCALE = .2, MAX_SCALE = 10;
const MAX_TILES = 80;
export const PLACE_COLORS = ['#ff7a68', '#f2b84b', '#8fe052', '#5fc8e8', '#b98aea', '#f6eee0'];
const still = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// onPick(auswahl): { spot }, { place }, { player } oder null
export function createMapView(box, { onPick }) {
  const canvas = box.querySelector('canvas'), layer = box.querySelector('.markers'), readout = box.querySelector('output');
  const ctx = canvas.getContext('2d');
  const tiles = new Map(), shown = new Map(), markers = new Map();
  let data = { regions: {}, players: [], places: [], event: null }, dimension = 'overworld';
  let view = { x: 0, z: 0, scale: 2 }, picked = null, width = 0, height = 0, frame = 0, centred = false;

  const toScreen = (x, z) => [(x - view.x) * view.scale + width / 2, (z - view.z) * view.scale + height / 2];
  const toWorld = (px, py) => [(px - width / 2) / view.scale + view.x, (py - height / 2) / view.scale + view.z];
  const redraw = () => { frame ||= requestAnimationFrame(draw); };

  function tile([x, z, version]) {
    const key = `${dimension} ${x} ${z}`;
    let entry = tiles.get(key);
    if (!entry) tiles.set(key, entry = { image: null, version: 0 });
    if (entry.version !== version && !entry.loading) {
      entry.loading = true;
      const image = new Image();
      image.onload = () => { Object.assign(entry, { image, version, loading: false, since: entry.image ? 0 : performance.now() }); redraw(); };
      // Beim nächsten Abruf der Karte noch einmal versuchen.
      image.onerror = () => setTimeout(() => { entry.loading = false; }, 10_000);
      image.src = `/api/minecraft/tile?dimension=${dimension}&x=${x}&z=${z}&v=${version}`;
    }
    // Zuletzt benutzte nach hinten, damit vorn die ältesten stehen.
    tiles.delete(key);
    tiles.set(key, entry);
    return entry;
  }

  function draw(time) {
    frame = 0;
    if (!width) return;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.fillStyle = '#0d0b09';
    ctx.fillRect(0, 0, width, height);
    // Raster im Unbekannten, immer etwa gleich eng
    const step = 16 * 2 ** Math.ceil(Math.log2(3 / view.scale)), [left, top] = toWorld(0, 0);
    ctx.fillStyle = '#1c1712';
    for (let x = Math.ceil(left / step) * step; toScreen(x, 0)[0] < width; x += step) ctx.fillRect(Math.round(toScreen(x, 0)[0]), 0, 1, height);
    for (let z = Math.ceil(top / step) * step; toScreen(0, z)[1] < height; z += step) ctx.fillRect(0, Math.round(toScreen(0, z)[1]), width, 1);

    ctx.imageSmoothingEnabled = view.scale < 1;
    let moving = false;
    for (const region of data.regions[dimension] ?? []) {
      const [x, y] = toScreen(region[0] * REGION, region[1] * REGION), size = REGION * view.scale;
      if (x > width || y > height || x + size < 0 || y + size < 0) continue;
      const { image, since } = tile(region);
      if (!image) continue;
      const fade = still.matches ? 1 : clamp((time - since) / 350, 0, 1);
      if (fade < 1) moving = true;
      ctx.globalAlpha = fade;
      // Auf ganze Pixel runden, sonst gibt es helle Nähte.
      ctx.drawImage(image, Math.floor(x), Math.floor(y), Math.ceil(x + size) - Math.floor(x), Math.ceil(y + size) - Math.floor(y));
      ctx.globalAlpha = 1;
    }
    while (tiles.size > MAX_TILES) tiles.delete(tiles.keys().next().value);
    if (picked) {
      const [x, y] = toScreen(picked.x + .5, picked.z + .5), r = Math.max(6, view.scale / 2);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 5;
      ctx.strokeRect(x - r, y - r, 2 * r, 2 * r);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - r, y - r, 2 * r, 2 * r);
    }
    for (const [key, marker] of markers) {
      const { target, node } = marker;
      const now = shown.get(key) ?? { ...target };
      // Spieler gleiten zur neuen Stelle, weite Sprünge sind Teleports.
      const far = Math.hypot(target.x - now.x, target.z - now.z);
      const part = still.matches || far > 200 || far < .05 ? 1 : .07;
      now.x += (target.x - now.x) * part;
      now.z += (target.z - now.z) * part;
      if (part < 1) moving = true;
      shown.set(key, now);
      const [x, y] = toScreen(now.x + .5, now.z + .5);
      node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      node.hidden = x < -40 || y < -40 || x > width + 40 || y > height + 40;
    }
    if (moving) redraw();
  }

  function marker(key, target, build, select) {
    let entry = markers.get(key);
    if (!entry) {
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'marker';
      build(node);
      node.addEventListener('click', select);
      layer.append(node);
      markers.set(key, entry = { node });
    }
    entry.target = target;
    return key;
  }

  function renderMarkers() {
    const label = (node, text) => { const name = document.createElement('span'); name.textContent = text; node.append(name); };
    const keep = new Set([
      ...data.places.filter((place) => place.dimension === dimension).map((place) => marker(`place ${place.id}`, place, (node) => {
        node.classList.add('place');
        node.style.setProperty('--color', PLACE_COLORS[place.color]);
        node.append(document.createElement('i'));
        label(node, place.name);
      }, () => onPick({ place }))),
      ...data.players.filter((player) => player.dimension === dimension).map((player) => marker(`player ${player.name}`, player, (node) => {
        node.classList.add('player');
        node.append(faceCanvas(player.name));
        label(node, player.name);
      }, () => onPick({ player: player.name }))),
      ...(data.event?.goal && data.event.goal.dimension === dimension ? [marker('goal', data.event.goal, (node) => {
        node.classList.add('goal');
        node.append(document.createElement('i'));
        label(node, t('Ziel'));
      }, () => {})] : []),
    ]);
    for (const [key, { node }] of markers) {
      if (keep.has(key)) continue;
      node.remove();
      markers.delete(key);
      shown.delete(key);
    }
    redraw();
  }

  function zoom(factor, px = width / 2, py = height / 2) {
    const [x, z] = toWorld(px, py);
    view.scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
    view.x = x - (px - width / 2) / view.scale;
    view.z = z - (py - height / 2) / view.scale;
    redraw();
  }

  // Auf Spieler, sonst Orte, sonst die Mitte der bekannten Welt.
  function home() {
    const points = [data.players, data.places].map((list) => list.filter((entry) => entry.dimension === dimension)).find((list) => list.length);
    const regions = data.regions[dimension] ?? [];
    if (points) {
      view.x = points.reduce((sum, p) => sum + p.x, 0) / points.length;
      view.z = points.reduce((sum, p) => sum + p.z, 0) / points.length;
      const spread = Math.max(...points.map((p) => Math.max(Math.abs(p.x - view.x), Math.abs(p.z - view.z))), 60);
      view.scale = clamp(Math.min(width, height) / 2.6 / spread, MIN_SCALE, 3);
    } else if (regions.length) {
      view.x = regions.reduce((sum, [x]) => sum + x + .5, 0) / regions.length * REGION;
      view.z = regions.reduce((sum, [, z]) => sum + z + .5, 0) / regions.length * REGION;
      view.scale = 1;
    }
    redraw();
  }

  // Ein Finger oder die Maus verschiebt, zwei Finger zoomen.
  const fingers = new Map();
  let travelled = 0;
  const local = (event) => { const { left, top } = canvas.getBoundingClientRect(); return [event.clientX - left, event.clientY - top]; };
  canvas.addEventListener('pointerdown', (event) => {
    if (!fingers.size) travelled = 0;
    fingers.set(event.pointerId, local(event));
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    const [px, py] = local(event), before = fingers.get(event.pointerId);
    const [x, z] = toWorld(px, py).map(Math.floor);
    readout.textContent = `X ${x}, Z ${z}`;
    if (!before) return;
    const [other] = [...fingers].filter(([id]) => id !== event.pointerId).map(([, at]) => at);
    travelled += Math.hypot(px - before[0], py - before[1]);
    fingers.set(event.pointerId, [px, py]);
    if (other) {
      const gap = (at) => Math.max(10, Math.hypot(at[0] - other[0], at[1] - other[1]));
      zoom(gap([px, py]) / gap(before), other[0], other[1]);
      travelled = Infinity;
    } else {
      view.x -= (px - before[0]) / view.scale;
      view.z -= (py - before[1]) / view.scale;
      redraw();
    }
  });
  canvas.addEventListener('pointerup', (event) => {
    if (fingers.size !== 1 || travelled > 8) return;
    const [x, z] = toWorld(...local(event)).map(Math.floor);
    onPick({ spot: { dimension, x, z } });
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (event) => fingers.delete(event.pointerId));
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    zoom(Math.exp(-clamp(event.deltaY, -120, 120) / 350), ...local(event));
  }, { passive: false });
  canvas.addEventListener('keydown', (event) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (move) {
      view.x += move[0] * 60 / view.scale;
      view.z += move[1] * 60 / view.scale;
      readout.textContent = `X ${Math.floor(view.x)}, Z ${Math.floor(view.z)}`;
      redraw();
    } else if (event.key === '+') zoom(1.4);
    else if (event.key === '-') zoom(1 / 1.4);
    else if (event.key === 'Enter') onPick({ spot: { dimension, x: Math.floor(view.x), z: Math.floor(view.z) } });
    else return;
    event.preventDefault();
  });

  new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width) return;
    canvas.width = Math.round(width * devicePixelRatio);
    canvas.height = Math.round(height * devicePixelRatio);
    // Nicht auf den nächsten Frame warten, sonst blitzt die Fläche schwarz auf.
    if (!centred && Object.keys(data.regions).length) { centred = true; home(); }
    draw(performance.now());
  }).observe(canvas);

  return {
    visible: () => width > 0,
    dimension: () => dimension,
    home,
    zoom,
    update(next) {
      data = next;
      if (!centred && width) { centred = true; home(); }
      renderMarkers();
    },
    show(next, spot) {
      if (next !== dimension) {
        dimension = next;
        renderMarkers();
        if (!spot) home();
      }
      if (spot) Object.assign(view, { x: spot.x, z: spot.z, scale: Math.max(view.scale, 2) });
      redraw();
    },
    mark(spot) { picked = spot; redraw(); },
  };
}
