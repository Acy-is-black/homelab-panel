// Was jedes Konto darf. Was hier nirgends steht, geht nur mit dem Hauptpasswort. Neue Routen sind damit von selbst gesperrt.
const ALWAYS = ['GET status', 'GET stats'];

// Route mit "feld=wert" dahinter: gilt nur, wenn dieser Wert in der Anfrage steht.
export const RIGHTS = [
  { id: 'start', label: 'Server starten', routes: ['POST action name=start'] },
  { id: 'stop', label: 'Server stoppen und neu starten', routes: ['POST action name=stop', 'POST action name=restart', 'POST cancel'] },
  { id: 'map', label: 'Karte ansehen', hint: 'Zeigt auch, wo die Spieler gerade sind.', routes: ['GET map', 'STREAM tile'] },
  { id: 'places', label: 'Orte speichern und löschen', hint: 'Die Karte ist dann auch sichtbar.', routes: ['GET map', 'STREAM tile', 'POST places'] },
  { id: 'chat', label: 'Chat lesen und schreiben', routes: ['STREAM chat', 'POST message'] },
  { id: 'inventory', label: 'Inventare ansehen', routes: ['POST inspect'] },
  { id: 'control', label: 'Spieler steuern', hint: 'Items geben, heilen, teleportieren, Spielmodus.', routes: ['POST control', 'POST inspect', 'GET catalog'] },
  { id: 'whitelist', label: 'Whitelist verwalten', routes: ['POST player action=whitelist-add', 'POST player action=whitelist-remove'] },
  { id: 'kick', label: 'Spieler kicken und sperren', routes: ['POST player action=kick', 'POST player action=ban', 'POST player action=pardon'] },
  { id: 'world', label: 'Welt einstellen', hint: 'Zeit, Wetter, Schwierigkeit, Spielregeln.', routes: ['GET world', 'POST world', 'GET catalog'] },
  { id: 'events', label: 'Events starten', routes: ['POST event'] },
  { id: 'backup', label: 'Backup machen', routes: ['POST backup'] },
  { id: 'settings', label: 'Server-Einstellungen ändern', hint: 'Auch den täglichen Neustart.', danger: true, routes: ['GET settings', 'POST settings', 'POST schedule'] },
  { id: 'logs', label: 'Logs lesen', hint: 'Darin stehen auch die IP-Adressen der Spieler.', danger: true, routes: ['GET logfiles', 'STREAM logfile'] },
  { id: 'op', label: 'Op geben und nehmen', hint: 'Ops dürfen im Spiel alle Befehle benutzen.', danger: true, routes: ['POST player action=op', 'POST player action=deop'] },
  { id: 'console', label: 'Konsole', hint: 'Kann damit jeden Befehl ausführen, auch sich selbst Op geben.', danger: true, routes: ['STREAM logs', 'POST command'] },
  { id: 'files', label: 'Dateien', hint: 'Alles ansehen, ändern, hochladen und löschen.', danger: true, routes: ['POST files', 'POST folder', 'POST rename', 'POST remove', 'UPLOAD file', 'STREAM file'] },
  { id: 'reset', label: 'Welt zurücksetzen und ersetzen', hint: 'Auch Backups zurückspielen und alte Welten löschen.', danger: true, routes: ['POST reset', 'GET old', 'POST old', 'GET saves'] },
];

export function allowed(rights, key, body) {
  const routes = [...ALWAYS, ...RIGHTS.filter(({ id }) => rights.includes(id)).flatMap((right) => right.routes)];
  return routes.some((route) => {
    const [kind, name, only] = route.split(' ');
    const [field, value] = only?.split('=') ?? [];
    return key === `${kind} ${name}` && (!only || body?.[field] === value);
  });
}
