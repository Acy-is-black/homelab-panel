import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SERVER, TEXTS, translate } from '../public/i18n.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const known = (text) => Object.hasOwn(TEXTS, text.trim()) || Object.hasOwn(SERVER, text.trim());

// Alle Zeichenketten einer Datei. Aus `a ${b} c` wird "a {} c".
function strings(source) {
  const found = [];
  let i = 0;
  function code(nested) {
    let last = '';
    for (; i < source.length; i++) {
      const char = source[i];
      if (source.startsWith('//', i)) { i = source.indexOf('\n', i); continue; }
      if (source.startsWith('/*', i)) { i = source.indexOf('*/', i) + 1; continue; }
      if (char === '/' && /[(,=:[!&|?{};>]/.test(last)) {
        for (let set = false; source[++i] !== '/' || set;) {
          if (source[i] === '\\') i++;
          else if (source[i] === '[') set = true;
          else if (source[i] === ']') set = false;
        }
      } else if (char === "'" || char === '"') {
        const start = i;
        while (source[++i] !== char) if (source[i] === '\\') i++;
        found.push({ text: source.slice(start + 1, i), marked: /\Wt\($/.test(source.slice(start - 3, start)) });
      } else if (char === '`') {
        const entry = { text: '', marked: /(^|\W)t$/.test(source.slice(Math.max(0, i - 2), i)) };
        found.push(entry);
        while (source[++i] !== '`') {
          if (source.startsWith('${', i)) { i += 2; code(true); entry.text += '{}'; } else entry.text += source[i] === '\\' ? source[i] + source[++i] : source[i];
        }
      } else if (char === '{') { i++; code(true); } else if (char === '}' && nested) return;
      if (!/\s/.test(char)) last = char;
    }
  }
  code(false);
  return found;
}

test('Sprache: jeder markierte Text der Oberfläche hat eine englische Fassung', () => {
  for (const file of ['app.js', 'home.js', 'map.js', 'scene.js']) {
    const marked = strings(read(`public/${file}`)).filter((entry) => entry.marked);
    assert.ok(marked.length, file);
    assert.match(read(`public/${file}`), /import \{[^}]*\bt\b[^}]*\} from '\.\/i18n\.js'/, file);
    assert.deepEqual(marked.map(({ text }) => text).filter((text) => !known(text)), [], file);
  }
});

test('Sprache: jeder feste Text der Seiten hat eine englische Fassung', () => {
  const same = ['Minecraft', 'Minecraft-Panel', 'Server', 'Nether', 'Chat', 'Logs', 'Backups', 'Events', 'Dimension', 'Normal', 'Name', 'OVERRIDE_SERVER_PROPERTIES: "false"', '+', '−'];
  for (const file of ['index.html', 'home.html']) {
    const html = read(`public/${file}`);
    const texts = [...html.matchAll(/>([^<>]+)</g), ...html.matchAll(/ (?:placeholder|aria-label|title)="([^"]+)"/g)].map(([, text]) => text.trim()).filter(Boolean);
    assert.deepEqual(texts.filter((text) => !known(text) && !same.includes(text)), [], file);
  }
});

test('Sprache: jede Meldung vom Server hat eine englische Fassung', () => {
  // Steht im Spiel oder im Container-Log, nicht im Panel.
  const elsewhere = /^(Süd|Kochend|Heiß|Die Schatztruhe|hat den Schatz|Niemand hat|Das Wettrennen|Noch \{\}|Irgendwo|Wettrennen zu|Wer zuerst|Das Event|Server stoppt|Ein Backup läuft noch|Der Server geht kurz|Abgebrochen|RCON_PASSWORD|Panel läuft|\\n===|There are|Found no|Target has|Test passed|Nginx Proxy Manager$|\{\} if data)|Ping|SNBT/;
  for (const file of readdirSync(new URL('../src', import.meta.url), { recursive: true }).filter((name) => name.endsWith('.js'))) {
    const german = strings(read(`src/${file}`)).map(({ text }) => text).filter((text) => /[äöüß„…]|[A-ZÄÖÜ][a-zäöü]+ [a-zäöüA-Z]|[a-zäöü]\.$/.test(text) && !elsewhere.test(text));
    assert.deepEqual(german.filter((text) => !known(text)), [], file);
  }
});

test('Sprache: Platzhalter stimmen, eingesetzte Werte werden erkannt', () => {
  const count = (text) => text.split('{}').length;
  for (const [german, english] of [...Object.entries(TEXTS), ...Object.entries(SERVER)]) if (german !== '{},{} GB') assert.equal(count(english), count(german), german);
  assert.equal(translate('Maximale Spieler: Dieser Wert geht nicht, erlaubt ist 1 bis 100.'), 'Maximum players: This value does not work, allowed is 1 to 100.');
  assert.equal(translate('Es ist zu wenig Speicher frei: 0,9 GB, nötig sind etwa 2 GB.'), 'Not enough disk space: 0.9 GB free, about 2 GB needed.');
  assert.equal(translate('Das hat nicht geklappt, alles ist wieder wie vorher. In diesem Backup ist keine Welt.'), 'That did not work, everything is back to how it was. There is no world in this backup.');
  assert.equal(translate('Dieses Backup ist kaputt oder unvollständig (falsche Prüfsumme).'), 'This backup is damaged or incomplete (wrong checksum).');
  assert.equal(translate('Die Welt liegt im Ordner „Welt“, das Panel kennt nur „world“.'), 'The world is in the folder “Welt”, the panel only knows “world”.');
  assert.equal(translate('Monster war noch nie auf dem Server.'), 'Monster has never been on the server.');
  assert.equal(translate(' von {} GB'), ' of {} GB');
  assert.equal(translate('Steve_99'), 'Steve_99');
});

test('Sprache: für jedes Wort aus Blöcken gibt es alle Buchstaben', () => {
  const letters = new Set([...read('public/scene.js').split('const GLYPHS = {')[1].split('};')[0].matchAll(/([A-ZÜ]): \[/g)].map(([, letter]) => letter));
  const headings = [...read('public/index.html').matchAll(/<h2>([^<]+)</g)].map(([, text]) => text);
  const words = [...headings, ...headings.map(translate), ...Object.entries(TEXTS).filter(([key]) => /^[A-ZÜ]{5,}$/.test(key)).flat()];
  for (const letter of new Set(words.join('').toUpperCase())) assert.ok(letters.has(letter), letter);
});
