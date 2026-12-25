// Was jedes Konto darf. Was hier nirgends steht, geht nur mit dem Hauptpasswort. Neue Routen sind damit von selbst gesperrt.
const ALWAYS = ['GET status', 'GET stats'];
const PLACES = ['GET map', 'STREAM tile'];
const FILES = ['POST files', 'STREAM file'];

// Route mit "feld=wert" dahinter: gilt nur, wenn dieser Wert in der Anfrage steht.
const GROUPS = {
  Server: [
    { id: 'start', label: 'Server starten', routes: ['POST action name=start'] },
    { id: 'restart', label: 'Server neu starten', hint: 'Kann auch einen laufenden Countdown abbrechen.', routes: ['POST action name=restart', 'POST cancel'] },
    { id: 'shutdown', label: 'Server stoppen', hint: 'Kann auch einen laufenden Countdown abbrechen.', routes: ['POST action name=stop', 'POST cancel'] },
    { id: 'schedule', label: 'Täglichen Neustart einstellen', routes: ['POST schedule'] },
    { id: 'settings-read', label: 'Server-Einstellungen ansehen', routes: ['GET settings'] },
    { id: 'settings-edit', label: 'Server-Einstellungen ändern', danger: true, routes: ['GET settings', 'POST settings'] },
  ],
  'Konsole und Logs': [
    { id: 'console-start', label: 'Konsole nur beim Start lesen', hint: 'Zeigt, wie der Server hochfährt. Sobald er bereit ist, kommt nichts mehr dazu.', routes: ['STREAM startlog'] },
    { id: 'console-read', label: 'Konsole immer lesen', hint: 'Darin stehen auch die IP-Adressen der Spieler.', danger: true, routes: ['STREAM logs'] },
    { id: 'console-save', label: 'Welt speichern', hint: 'Nur diese eine Taste, keine anderen Befehle.', routes: ['POST command command=save-all'] },
    { id: 'console', label: 'Konsole lesen und Befehle ausführen', hint: 'Kann damit jeden Befehl ausführen, auch sich selbst Op geben.', danger: true, routes: ['STREAM logs', 'POST command'] },
    { id: 'logs', label: 'Alte Logs lesen und herunterladen', hint: 'Darin stehen auch die IP-Adressen der Spieler.', danger: true, routes: ['GET logfiles', 'STREAM logfile'] },
  ],
  Chat: [
    { id: 'chat-read', label: 'Chat lesen', routes: ['STREAM chat'] },
    { id: 'chat-write', label: 'Chat lesen und schreiben', routes: ['STREAM chat', 'POST message big=false'] },
    { id: 'chat-big', label: 'Große Ansagen auf dem Bildschirm', hint: 'Chat lesen und schreiben ist dabei.', routes: ['STREAM chat', 'POST message'] },
  ],
  Spieler: [
    { id: 'inventory', label: 'Inventare ansehen', hint: 'Zeigt auch, wo der Spieler ist.', routes: ['POST inspect'] },
    { id: 'heal', label: 'Spieler heilen', routes: ['POST control action=heal'] },
    { id: 'give', label: 'Items geben', routes: ['POST control action=give'] },
    { id: 'effects', label: 'Effekte geben und entfernen', routes: ['POST control action=effect', 'POST control action=clear-effects', 'GET catalog'] },
    { id: 'gamemode', label: 'Spielmodus ändern', routes: ['POST control action=gamemode'] },
    { id: 'teleport', label: 'Spieler teleportieren', hint: 'Orte zum Auswählen gibt es nur, wenn auch die Karte erlaubt ist.', routes: ['POST control action=teleport', 'POST control action=place', 'POST control action=spot', 'POST control action=death-spot'] },
    { id: 'whitelist-add', label: 'Auf die Whitelist setzen', routes: ['POST player action=whitelist-add'] },
    { id: 'whitelist-remove', label: 'Von der Whitelist nehmen', routes: ['POST player action=whitelist-remove'] },
    { id: 'player-kick', label: 'Spieler kicken', routes: ['POST player action=kick'] },
    { id: 'ban', label: 'Spieler sperren', routes: ['POST player action=ban'] },
    { id: 'pardon', label: 'Spieler entsperren', routes: ['POST player action=pardon'] },
    { id: 'op', label: 'Op geben und nehmen', hint: 'Ops dürfen im Spiel alle Befehle benutzen.', danger: true, routes: ['POST player action=op', 'POST player action=deop'] },
  ],
  'Karte und Welt': [
    { id: 'map', label: 'Karte ansehen', hint: 'Zeigt auch, wo die Spieler gerade sind.', routes: PLACES },
    { id: 'places', label: 'Orte speichern und löschen', hint: 'Die Karte ist dann auch sichtbar.', routes: [...PLACES, 'POST places'] },
    { id: 'time', label: 'Tageszeit ändern', routes: ['GET world', 'POST world set=time'] },
    { id: 'weather', label: 'Wetter ändern', routes: ['GET world', 'POST world set=weather'] },
    { id: 'difficulty', label: 'Schwierigkeit ändern', routes: ['GET world', 'POST world set=difficulty'] },
    { id: 'rules', label: 'Spielregeln ändern', routes: ['GET world', 'POST world set=rule', 'POST world set=reset-rules', 'GET catalog'] },
    { id: 'fireworks', label: 'Feuerwerk starten', routes: ['POST event name=fireworks'] },
    { id: 'games', label: 'Schatzsuche und Wettrennen starten', hint: 'Das Ziel für ein Wettrennen ist ein Ort auf der Karte, die muss dafür auch erlaubt sein.', routes: ['POST event name=treasure', 'POST event name=race', 'POST event name=cancel'] },
  ],
  'Backups und Zurücksetzen': [
    { id: 'backup', label: 'Backup machen', routes: ['POST backup'] },
    { id: 'restore', label: 'Backup zurückspielen', danger: true, routes: ['POST reset kind=restore'] },
    { id: 'reset-dimensions', label: 'Nether und Ende zurücksetzen', danger: true, routes: ['POST reset kind=nether', 'POST reset kind=end'] },
    { id: 'reset-player', label: 'Einzelne Spieler zurücksetzen', danger: true, routes: ['POST reset kind=player', 'GET saves'] },
    { id: 'reset-world', label: 'Welt löschen und ersetzen', hint: 'Auch alte Welten löschen. Eine eigene Welt hochladen geht nur zusammen mit den Rechten für Dateien.', danger: true, routes: ['POST reset kind=world', 'POST reset kind=upload', 'GET old', 'POST old'] },
  ],
  Dateien: [
    { id: 'files-read', label: 'Dateien ansehen und herunterladen', hint: 'Auch die Logs mit den IP-Adressen der Spieler. Passwörter sind verdeckt.', danger: true, routes: FILES },
    { id: 'files-write', label: 'Dateien ändern und hochladen', hint: 'Kann sich damit auch selbst Op geben.', danger: true, routes: [...FILES, 'POST folder', 'POST rename', 'UPLOAD file'] },
    { id: 'files-delete', label: 'Dateien löschen', danger: true, routes: [...FILES, 'POST remove'] },
  ],
};
export const RIGHTS = Object.entries(GROUPS).flatMap(([group, rights]) => rights.map((right) => ({ group, ...right })));

// Bis zum 25.12.2026 gab es gröbere Rechte. Diese Namen nie wieder für etwas anderes benutzen, sonst bekämen alte Konten es geschenkt.
const FORMER = {
  stop: ['restart', 'shutdown'],
  settings: ['settings-edit', 'schedule'],
  chat: ['chat-big'],
  control: ['inventory', 'heal', 'give', 'effects', 'gamemode', 'teleport'],
  whitelist: ['whitelist-add', 'whitelist-remove'],
  kick: ['player-kick', 'ban', 'pardon'],
  world: ['time', 'weather', 'difficulty', 'rules'],
  events: ['fireworks', 'games'],
  reset: ['restore', 'reset-dimensions', 'reset-player', 'reset-world'],
  files: ['files-write', 'files-delete'],
};
export const upgrade = (rights) => {
  const now = rights.flatMap((id) => FORMER[id] ?? [id]);
  return RIGHTS.map(({ id }) => id).filter((id) => now.includes(id));
};

export function allowed(rights, key, body) {
  const routes = [...ALWAYS, ...RIGHTS.filter(({ id }) => rights.includes(id)).flatMap((right) => right.routes)];
  return routes.some((route) => {
    const [kind, name, only] = route.split(' ');
    const [field, value] = only?.split('=') ?? [];
    return key === `${kind} ${name}` && (!only || body?.[field] === (value === 'false' ? false : value));
  });
}
