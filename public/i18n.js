// Deutsch und Englisch. Der deutsche Text ist der Schlüssel, {} steht für eingesetzte Werte. Läuft auch auf dem Server, dort immer deutsch.
const page = typeof document !== 'undefined';
export const english = page && localStorage.getItem('language') === 'en';
export const locale = english ? 'en-GB' : 'de-DE';

export const TEXTS = {
  // Adresse
  'Adresse:': 'Address:', 'Kopieren': 'Copy', 'Kopiert': 'Copied', 'Adresse zum Beitreten': 'Address for joining', 'Steht oben im Panel, für jedes Konto. Leer lassen blendet sie aus.': 'Shown at the top of the panel for every account. Leave it empty to hide it.', 'Adresse speichern': 'Save address', 'Gespeichert.': 'Saved.', 'name.duckdns.org': 'name.duckdns.org',
  // Umschalter
  English: 'Deutsch', EN: 'DE', 'Switch to English': 'Auf Deutsch umstellen',

  // Anmelden und Einrichten
  Anmelden: 'Log in', Abmelden: 'Log out', Passwort: 'Password', 'Einmal-Code': 'One-time code', 'Mein Homelab': 'My homelab', 'Panel einrichten': 'Set up the panel', 'Passwort festlegen': 'Set password',
  'Lege dein Passwort fest (mindestens 12 Zeichen). Den Einmal-Code findest du in Portainer unter Containers → panel → Logs.': 'Choose your password (at least 12 characters). You can find the one-time code in Portainer under Containers → panel → Logs.',
  'Mit dem Hauptpasswort leer lassen.': 'Leave empty when using the main password.',
  'Bitte öffne das Panel über https://, sonst ginge dein Passwort unverschlüsselt durchs Netz.': 'Please open the panel via https://, otherwise your password would travel through the network unencrypted.',
  'Das Panel antwortet nicht. Es wird automatisch weiter versucht.': 'The panel is not responding. It keeps trying automatically.',
  'Einen Moment …': 'One moment …', 'Lade …': 'Loading …',

  // Tasten und Wörter, die mehrfach vorkommen
  Abbrechen: 'Cancel', Schließen: 'Close', Speichern: 'Save', Löschen: 'Delete', Ersetzen: 'Replace', Entfernen: 'Remove', Anlegen: 'Create', Ändern: 'Change', Zurück: 'Back', Senden: 'Send', Geben: 'Give', Hinzufügen: 'Add',
  Herunterladen: 'Download', Hochladen: 'Upload', Laden: 'Download', Umbenennen: 'Rename', Zurücksetzen: 'Reset', Zurückspielen: 'Restore', Verwerfen: 'Discard', Hinbringen: 'Take there',
  Starten: 'Start', Stoppen: 'Stop', 'Neu starten': 'Restart', Übersicht: 'Overview', 'Backup jetzt': 'Back up now', an: 'on', aus: 'off', An: 'On', Aus: 'Off',
  '{} Uhr': '{}', '{} Min': '{} min', '{} Std': '{} h', '{} Std{}': '{} h{}', '{} T {} Std': '{} d {} h', 'von {}': 'of {}', 'von {} GB': 'of {} GB', '{} von {} GB': '{} of {} GB', '{} GB frei': '{} GB free', '{} Byte': '{} bytes',
  '„{}“ löschen?': 'Delete “{}”?', '„{}“ löschen': 'Delete “{}”', '„{}“ ist gelöscht.': '“{}” has been deleted.', '{} ist gelöscht.': '{} has been deleted.',

  // Wörter aus Blöcken: Buchstaben dafür stehen in GLYPHS in scene.js
  STARTET: 'STARTING', GESTOPPT: 'STOPPED', UNKLAR: 'UNKNOWN', NEUSTART: 'RESTART', STOPPT: 'STOPPING', UMBAU: 'REBUILD', EINRICHTEN: 'SETUP', ANMELDEN: 'LOGIN', MOMENT: 'LOADING',

  // Status
  'Startet …': 'Starting …', Gestoppt: 'Stopped', 'Nicht erreichbar': 'Unreachable', 'Wird gestartet …': 'Starting …', 'Wird neu gestartet …': 'Restarting …', 'Wird gestoppt …': 'Stopping …',
  'Server neu starten?': 'Restart the server?', 'Server stoppen?': 'Stop the server?', 'Neustart in': 'Restart in', 'Stoppt in': 'Stopping in',
  'Backup wird gemacht …': 'Making a backup …', 'Backup wird geprüft …': 'Checking the backup …', 'Welt wird ausgepackt …': 'Unpacking the world …', 'Server stoppt …': 'Server is stopping …',
  'Welt wird getauscht …': 'Swapping the world …', 'Server startet …': 'Server is starting …', 'Alter Stand kommt zurück …': 'Bringing back the old state …',
  'seit {}': 'for {}', '{} von {} online': '{} of {} online', 'Verwalten geht, sobald der Server läuft.': 'You can manage players once the server is running.',
  'Gerade online: {}. Alle werden getrennt.': 'Online right now: {}. Everyone will be disconnected.', 'Gerade läuft ein Backup, das dabei kaputtgehen kann.': 'A backup is running and could be damaged by this.',
  '{}{}Die Welt wird vorher gespeichert.': '{}{}The world is saved first.', '{}{} Vorher wird ein Backup gemacht.': '{}{} A backup is made first.',
  'Wann?': 'When?', Sofort: 'Right away', 'In 1 Minute, mit Warnung im Spiel': 'In 1 minute, with a warning in the game', 'In 5 Minuten, mit Warnung im Spiel': 'In 5 minutes, with a warning in the game', 'In 10 Minuten, mit Warnung im Spiel': 'In 10 minutes, with a warning in the game',
  'Tippe zur Bestätigung „': 'Type “', '“ ein': '” to confirm',

  // Reiter
  Bereiche: 'Sections', Spieler: 'Players', Karte: 'Map', Welt: 'World', Konsole: 'Console', Dateien: 'Files', Einstellungen: 'Settings',

  // Auslastung
  Auslastung: 'Load', Prozessor: 'CPU', Arbeitsspeicher: 'Memory', 'vor 10 Min': '10 min ago', jetzt: 'now', 'Verlauf {}, mit den Pfeiltasten ablesen': '{} history, read it with the arrow keys',
  'Verlauf sammelt sich …': 'Collecting history …', 'Keine Werte, der Server läuft nicht.': 'No values, the server is not running.', 'keine Werte': 'no values',
  flüssig: 'smooth', knapp: 'tight', ruckelt: 'lagging', 'Spieltempo: {} ({} von 50 ms je Tick)': 'Game speed: {} ({} of 50 ms per tick)',

  // Spieler
  'Noch steht niemand auf der Whitelist. Trage unten den ersten Namen ein.': 'Nobody is on the whitelist yet. Enter the first name below.', 'Name für die Whitelist': 'Name for the whitelist', 'Minecraft-Name für die Whitelist': 'Minecraft name for the whitelist',
  'Nur Buchstaben, Zahlen und _, höchstens 16 Zeichen': 'Only letters, numbers and _, at most 16 characters',
  'Nicht da': 'Away', Gesperrt: 'Blocked', 'Nicht auf der Whitelist': 'Not on the whitelist', Steuern: 'Control', 'Inventar ansehen': 'View inventory',
  'Auf die Whitelist': 'Add to whitelist', 'Von der Whitelist nehmen': 'Remove from whitelist', 'Der Spieler kann dann nicht mehr beitreten.': 'The player will no longer be able to join.',
  'Op geben': 'Make op', 'Ops dürfen im Spiel alle Befehle benutzen. Gib das nur Leuten, denen du vertraust.': 'Ops can use every command in the game. Only give this to people you trust.', 'Op nehmen': 'Remove op',
  Kicken: 'Kick', 'Der Spieler wird getrennt, kann aber sofort wieder beitreten.': 'The player is disconnected but can rejoin right away.',
  Sperren: 'Block', 'Der Spieler wird getrennt und kann nicht mehr beitreten, bis du ihn entsperrst.': 'The player is disconnected and cannot rejoin until you unblock them.', Entsperren: 'Unblock',

  // Bestenliste
  Bestenliste: 'Leaderboard', 'Sortieren nach': 'Sort by', 'Minecraft schreibt die Zahlen alle paar Minuten und wenn jemand geht.': 'Minecraft updates these numbers every few minutes and when someone leaves.',
  Spielzeit: 'Play time', Monster: 'Monsters', Diamanten: 'Diamonds', Gelaufen: 'Distance', Abgebaut: 'Mined', Tode: 'Deaths', 'Sobald jemand gespielt hat, steht hier das Treppchen.': 'The podium appears here once someone has played.', '{}. Platz': 'Place {}',

  // Chat
  'Nachricht an alle': 'Message to everyone', 'Groß auf dem Bildschirm einblenden': 'Show in large text on screen', 'ist da': 'joined', 'ist gegangen': 'left',

  // Welt
  'Welt einstellen': 'World settings', Tageszeit: 'Time of day', Morgen: 'Morning', Mittag: 'Noon', Abend: 'Evening', Nacht: 'Night', Wetter: 'Weather', Sonne: 'Sun', Regen: 'Rain', Gewitter: 'Thunder',
  Schwierigkeit: 'Difficulty', Friedlich: 'Peaceful', Einfach: 'Easy', Schwer: 'Hard', Spielregeln: 'Game rules', 'Regel suchen': 'Search rules', 'Alle auf Standard zurücksetzen': 'Reset all to default',
  'Alle Spielregeln zurücksetzen?': 'Reset all game rules?', 'Jede Regel bekommt wieder den Wert, den eine neue Welt hat. An der Welt selbst ändert sich nichts.': 'Every rule goes back to the value a new world has. The world itself does not change.',
  'Alle Spielregeln stehen wieder auf Standard.': 'All game rules are back to default.', 'Tag {}, {}:{} Uhr': 'Day {}, {}:{}', '{} ist eingestellt.': 'Set to: {}.',

  // Events
  'Über allen, die online sind.': 'Above everyone who is online.', Feuerwerk: 'Fireworks', Schatzsuche: 'Treasure hunt', 'Versteckt eine Truhe. Alle sehen, ob es wärmer wird.': 'Hides a chest. Everyone sees whether they are getting warmer.',
  Wettrennen: 'Race', 'Wer zuerst am Ort ist, gewinnt.': 'First one to reach the place wins.', 'Ziel für das Wettrennen': 'Finish line for the race', 'Event beenden': 'End event',
  'Schatzsuche läuft': 'Treasure hunt running', 'Wettrennen läuft': 'Race running', '{}, noch {} Min': '{}, {} min left', 'Geht, sobald jemand online ist.': 'Available once someone is online.', 'Speichere zuerst einen Ort auf der Karte': 'Save a place on the map first',

  // Konsole und Logs
  'RCON-Verbindungen ausblenden': 'Hide RCON connections', 'Server-Log': 'Server log', Schnellbefehle: 'Quick commands', 'Welt speichern': 'Save world', 'Befehl, z. B. say Hallo': 'Command, e.g. say Hello', Befehl: 'Command',
  'Welches Log': 'Which log', 'Im Log suchen, z. B. Steve': 'Search the log, e.g. Steve', 'Im Log suchen': 'Search the log', 'Inhalt des Logs': 'Log contents', Treffer: 'matches', Zeilen: 'lines',
  '{}, hier stehen die letzten {}.': '{}, showing the last {}.', 'Noch keine Logs da.': 'No logs yet.',

  // Dateien
  'Wo du gerade bist': 'Where you are', 'Eigene Welt hochladen': 'Upload your own world', 'Neuer Ordner': 'New folder', 'Name für einen neuen Ordner': 'Name for a new folder', 'Alles löschen': 'Delete everything', 'Inhalt der Datei': 'File contents', 'Neuer Name': 'New name',
  Ordner: 'Folder', 'Dieser Ordner ist leer.': 'This folder is empty.', 'Änderungen verwerfen?': 'Discard changes?', 'Du hast diese Datei geändert, aber noch nicht gespeichert.': 'You changed this file but have not saved it yet.',
  'Gespeichert. Die Fassung davor liegt daneben mit der Endung „.vorher“. Der Server übernimmt die meisten Änderungen erst nach einem Neustart.': 'Saved. The previous version is next to it with the ending “.vorher”. The server only picks up most changes after a restart.',
  '„{}“ ersetzen?': 'Replace “{}”?', 'Die Datei gibt es hier schon. Die alte bleibt daneben mit der Endung „.vorher“.': 'This file already exists here. The old one stays next to it with the ending “.vorher”.', '{} wird hochgeladen …': 'Uploading {} …',
  '{} {} hochgeladen.': '{} {} uploaded.', Datei: 'file',
  'In diesem Ordner sind mehrere Welten. Wähle den Ordner von nur einer.': 'This folder contains several worlds. Choose the folder of just one.', 'Das ist kein Welt-Ordner, die Datei „level.dat“ fehlt. Eine ZIP-Datei musst du vorher entpacken.': 'This is not a world folder, the file “level.dat” is missing. Unpack a ZIP file first.',
  'Welt ersetzen?': 'Replace the world?', 'Die jetzige Welt wird durch deine ersetzt. Vorher wird ein Backup gemacht, und die alte Welt bleibt unter „Zurücksetzen“ liegen. Der Server geht kurz aus. Lass diese Seite offen, bis alles hochgeladen ist.': 'The current world is replaced by yours. A backup is made first, and the old world is kept under “Reset”. The server goes down briefly. Keep this page open until everything is uploaded.',
  'Welt wird hochgeladen: {} von {} Dateien …': 'Uploading the world: {} of {} files …', 'Hochgeladen. Die Welt wird jetzt getauscht, oben siehst du den Stand.': 'Uploaded. The world is being swapped now, you can follow it above.', 'Die Welt wurde nicht ersetzt. {}': 'The world was not replaced. {}',
  'Ordner „{}“ angelegt.': 'Folder “{}” created.', 'Umbenannt.': 'Renamed.', 'Welt löschen?': 'Delete the world?',
  'Die ganze Welt mit allen Bauten und Inventaren kommt weg. Eine Kopie bleibt unter „Backups“ bei „Alte Welten“. {}': 'The whole world with all builds and inventories is removed. A copy is kept under “Backups” in “Old worlds”. {}', 'Der Server bleibt aus.': 'The server stays off.', 'Danach startet der Server mit einer neuen Welt.': 'After that the server starts with a new world.',
  'Die Welt wird gesichert und dann gelöscht. Oben siehst du den Stand.': 'The world is backed up and then deleted. You can follow it above.', 'Diese alte Kopie der Welt wird endgültig gelöscht. Die jetzige Welt und die Backups bleiben.': 'This old copy of the world is deleted for good. The current world and the backups stay.',
  '{} dann weg. Zurück kommt das nur aus einem Backup.': '{} will be gone. Only a backup can bring it back.', 'Der Ordner und alles darin sind': 'The folder and everything in it', 'Die Datei ist': 'The file',
  'Alles hier löschen?': 'Delete everything here?', 'Weg ist dann: {}.{} Zurück kommt das nur aus einem Backup.': 'This will be gone: {}.{} Only a backup can bring it back.',
  'Darunter sind auch die Einstellungen, die Whitelist und die Ops. Die Welt, alte Kopien und Programmdateien bleiben.': 'That includes the settings, the whitelist and the ops. The world, old copies and program files stay.', '{} von {} gelöscht.': '{} of {} deleted.',

  // Backups und Zurücksetzen
  'Noch kein Backup. Mit „Backup jetzt“ legst du das erste an.': 'No backup yet. Use “Back up now” to make the first one.', 'Backup läuft …': 'Backup running …', 'Letztes Backup vor {}': 'Last backup {} ago', 'Backup vom {} herunterladen': 'Download backup from {}', 'Backup vom {} zurückspielen': 'Restore backup from {}',
  'Backup zurückspielen?': 'Restore backup?', 'Die Welt wird wieder so wie am {}. Alles, was danach gebaut wurde, ist dann weg.': 'The world goes back to how it was on {}. Everything built after that will be gone.',
  'Vorher wird immer ein Backup gemacht. Der Server geht dabei kurz aus.': 'A backup is always made first. The server goes down briefly.', 'Nether zurücksetzen': 'Reset the Nether', 'Wird neu erzeugt. Oberwelt und Ende bleiben.': 'Generated from scratch. The Overworld and the End stay.',
  'Ende zurücksetzen': 'Reset the End', 'Mit neuem Drachen und neuen Endstädten.': 'With a new dragon and new end cities.', 'Neue Welt': 'New world', 'Alles fängt von vorn an.': 'Everything starts over.', 'Einen Spieler zurücksetzen': 'Reset a player', 'Welcher Spieler': 'Which player',
  'Nether zurücksetzen?': 'Reset the Nether?', 'Alles, was im Nether gebaut wurde, verschwindet, auch Portale auf der Nether-Seite. Wer gerade dort ist, sollte vorher nach Hause gehen.': 'Everything built in the Nether disappears, including portals on the Nether side. Anyone there right now should go home first.',
  'Ende zurücksetzen?': 'Reset the End?', 'Alles, was im Ende gebaut wurde, verschwindet. Wer gerade dort ist, sollte vorher nach Hause gehen.': 'Everything built in the End disappears. Anyone there right now should go home first.',
  'Neue Welt anfangen?': 'Start a new world?', 'Alle Bauten, Inventare, Erfolge, Spielregeln und die Orte auf der Karte fangen von vorn an. Whitelist und Ops bleiben.': 'All builds, inventories, advancements, game rules and the places on the map start over. Whitelist and ops stay.',
  '{} zurücksetzen?': 'Reset {}?', '{} verliert Inventar, Endertruhe, Level, Erfolge und Statistik und fängt am Startpunkt an. Bauten bleiben.': '{} loses inventory, ender chest, levels, advancements and statistics and starts at the spawn point. Builds stay.',
  'Alte Welten': 'Old worlds', 'Was ersetzt wurde, bleibt hier zur Sicherheit liegen. Lösche es, wenn du es nicht mehr brauchst.': 'Whatever was replaced is kept here to be safe. Delete it when you no longer need it.',
  'Welt vor „Neue Welt“': 'World before “New world”', 'Welt vor dem Zurückspielen': 'World before the restore', 'Welt vor dem Hochladen': 'World before the upload', 'Diese alte Kopie wird endgültig gelöscht. Die jetzige Welt und die Backups bleiben.': 'This old copy is deleted for good. The current world and the backups stay.',

  // Einstellungen, Neustart, Konten
  'Gesperrte Felder freigeben: Ergänze in Portainer im Minecraft-Stack unter „environment“ die Zeile': 'To unlock the locked fields, open the Minecraft stack in Portainer and add this line under “environment”:', '. Danach gilt, was hier steht.': '. After that, the values here apply.',
  'Steht im Minecraft-Stack unter {}.': 'Set in the Minecraft stack as {}.', 'Gespeichert. Gilt ab dem nächsten Start.': 'Saved. Applies from the next start.', 'Gespeichert. Gilt, sobald du den Server neu startest.': 'Saved. Applies once you restart the server.',
  Neustart: 'Restart', 'Jeden Tag neu starten': 'Restart every day', 'Im Spiel wird 5 Minuten vorher gewarnt.': 'Players get a warning in the game 5 minutes before.', Uhrzeit: 'Time', 'Nächster Neustart: {} Uhr': 'Next restart: {}', 'Ausgeschaltet.': 'Turned off.',
  Konten: 'Accounts', 'Gib Freunden ein eigenes Konto und entscheide bei jedem, was es darf. Änderungen gelten sofort. Status, Spielerliste und Bestenliste sieht jedes Konto.': 'Give friends their own account and decide what each one may do. Changes apply right away. Every account can see the status, player list and leaderboard.',
  'Neues Konto': 'New account', 'Passwort, mindestens 12 Zeichen': 'Password, at least 12 characters', 'Konto anlegen': 'Create account', '{} von {} Rechten': '{} of {} permissions', 'Gespeichert für {}.': 'Saved for {}.', 'Alles an': 'All on', 'Alles aus': 'All off',
  '{} alles erlauben?': 'Allow {} everything?', 'Dann kann {} auch Dateien und die Welt löschen und sich im Spiel Op geben.': 'Then {} can also delete files and the world and become op in the game.', 'Alles erlauben': 'Allow everything',
  'Neues Passwort': 'New password', 'Neues Passwort für {}': 'New password for {}', 'Neues Passwort für {} gespeichert. Das Konto muss sich neu anmelden.': 'New password for {} saved. The account has to log in again.',
  'Konto löschen': 'Delete account', 'Konto „{}“ löschen?': 'Delete account “{}”?', 'Wer damit angemeldet ist, fliegt sofort raus.': 'Anyone logged in with it is logged out immediately.', Vorsicht: 'Careful', '{} ist angelegt. Stell oben ein, was das Konto darf.': '{} has been created. Set above what the account may do.',

  // Karte
  Oberwelt: 'Overworld', Ende: 'End', 'Karte der Welt. Pfeiltasten verschieben, Plus und Minus zoomen, Enter wählt die Mitte.': 'Map of the world. Arrow keys move, plus and minus zoom, Enter picks the center.', 'Näher heran': 'Zoom in', 'Weiter weg': 'Zoom out', 'Zu den Spielern': 'Go to the players',
  'Hier war noch niemand. Die Karte wächst mit jedem Gebiet, das ihr entdeckt.': 'Nobody has been here yet. The map grows with every area you explore.', Ziel: 'Finish', Orte: 'Places', 'Noch keine Orte gespeichert.': 'No places saved yet.',
  'Tippe auf die Karte, um einen Ort zu speichern oder jemanden hinzubringen.': 'Tap the map to save a place or take someone there.', 'Welchen Spieler hinbringen': 'Which player to take there', 'Spieler hierher bringen': 'Bring a player here', '{} ist jetzt dort.': '{} is there now.',
  'Name, z. B. Basis': 'Name, e.g. Base', 'Name des Ortes': 'Name of the place', Farbe: 'Color', 'Farbe {}': 'Color {}', 'Als Ort speichern': 'Save as a place', 'Ort speichern': 'Save place', 'Ort löschen': 'Delete place', 'Nur der Eintrag auf der Karte verschwindet, in der Welt ändert sich nichts.': 'Only the entry on the map disappears, nothing changes in the world.',

  // Spieler steuern
  'Heilen und satt machen': 'Heal and feed', 'Zum letzten Todesort': 'To last place of death', Spielmodus: 'Game mode', Überleben: 'Survival', Kreativ: 'Creative', Abenteuer: 'Adventure', Zuschauer: 'Spectator', Teleportieren: 'Teleport', 'Zu welchem Spieler': 'To which player',
  'Zu einem Ort': 'To a place', 'Zu welchem Ort': 'To which place', 'Zu {}': 'To {}', 'Item geben': 'Give item', 'Suchen, z. B. Eichentreppe': 'Search, e.g. oak stairs', 'Item suchen': 'Search items', 'Gefundene Items': 'Items found', Anzahl: 'Amount', Effekt: 'Effect', 'Wie lange': 'How long',
  '1 Minute': '1 minute', '10 Minuten': '10 minutes', Dauerhaft: 'Permanent', 'Alle Effekte entfernen': 'Remove all effects', '{}: erledigt.': '{}: done.', '{}{}: erledigt.': '{}{}: done.',
  'Nichts gefunden. Deutsche und englische Namen gehen beide.': 'Nothing found.', 'Inventar wird geladen …': 'Loading inventory …', 'Tippe auf ein Item, um mehr zu sehen.': 'Tap an item to see more.', '„{}“ ({})': '“{}” ({})', '{} Mal benutzt': 'used {} times', 'Platz {}': 'Slot {}',
  '{}: {} von 10': '{}: {} of 10', 'Auf der Karte zeigen': 'Show on map', Kopf: 'Head', Brust: 'Chest', Beine: 'Legs', Füße: 'Feet', 'Zweite Hand': 'Off hand', Leben: 'Health', 'Zuletzt:': 'Last seen:', Endertruhe: 'Ender chest',

  // Übersicht
  Werbeblocker: 'Ad blocker', 'Mini-PC': 'Mini PC', 'Arbeit der letzten Minuten': 'Load over the last few minutes', Programme: 'Apps', 'Neue Adresse': 'New address', '{} spielt gerade': '{} is playing right now', '{} spielen gerade': '{} are playing right now', 'niemand spielt gerade': 'nobody is playing right now', 'gerade eben': 'just now',
  'Noch nicht verbunden. In Portainer fehlen im Stack „panel“ die Werte ADGUARD_URL, ADGUARD_USER und ADGUARD_PASSWORD.': 'Not connected yet. In Portainer, the stack “panel” is missing the values ADGUARD_URL, ADGUARD_USER and ADGUARD_PASSWORD.',
  'Die Adressen sind noch nicht verbunden. In Portainer fehlen im Stack „panel“ die Werte NPM_URL, NPM_USER und NPM_PASSWORD.': 'The addresses are not connected yet. In Portainer, the stack “panel” is missing the values NPM_URL, NPM_USER and NPM_PASSWORD.',
  Läuft: 'Running', 'Läuft.': 'Running.', Tempo: 'Speed', Flüssig: 'Smooth', Knapp: 'Tight', Ruckelt: 'Lagging', Speicher: 'Memory', 'Letztes Backup': 'Last backup', 'Läuft gerade': 'Running now', 'Minecraft startet, das dauert etwa eine Minute.': 'Minecraft is starting, this takes about a minute.', 'Karte, Chat und mehr': 'Map, chat and more', 'Das Backup läuft.': 'The backup is running.',
  'Minecraft neu starten? Im Moment: {}. Wer spielt, fliegt kurz raus.': 'Restart Minecraft? At the moment, {}. Anyone playing is disconnected briefly.', 'Ja, neu starten': 'Yes, restart', 'Minecraft stoppen? Im Moment: {}. Die Welt wird vorher gespeichert.': 'Stop Minecraft? At the moment, {}. The world is saved first.', 'Ja, stoppen': 'Yes, stop',
  'Nicht verbunden': 'Not connected', 'Keine Verbindung': 'No connection', 'Pause, noch {}': 'Paused, {} left', Ausgeschaltet: 'Turned off', 'geblockt, {} von {} Anfragen': 'blocked, {} of {} requests', '10 Minuten aus': 'Off for 10 minutes', 'Der Werbeblocker macht 10 Minuten Pause.': 'The ad blocker is paused for 10 minutes.',
  'Wieder einschalten': 'Turn back on', 'Der Werbeblocker ist wieder an.': 'The ad blocker is back on.', 'Seite sperren': 'Block a site', Unklar: 'Unknown', Arbeit: 'CPU', Festplatte: 'Disk', 'Fast voll': 'Almost full', 'Alles gut': 'All good',
  'Hat ein Problem': 'Has a problem', Problem: 'Problem', '{} verwalten': 'Manage {}', 'Im Hintergrund: {}.': 'In the background: {}.', 'Es sind nur noch {} GB frei. Lösche alte Backups oder vergrößere die Festplatte.': 'Only {} GB left. Delete old backups or enlarge the disk.', '{} hat ein Problem. Ein Neustart hilft oft.': '{} has a problem. A restart often helps.',
  'Ein Problem': 'One problem', '{} Probleme': '{} problems', 'Alles in Ordnung': 'Everything is fine', 'Gute Nacht': 'Good night', 'Guten Morgen': 'Good morning', 'Guten Tag': 'Hello', 'Guten Abend': 'Good evening', 'Hat ein Problem. Ein Neustart hilft oft.': 'Has a problem. A restart often helps.', 'Ist aus. Daten sind noch da.': 'Turned off. The data is still there.', '{} startet.': '{} is starting.',
  '{} neu starten? Es ist dann kurz nicht erreichbar.': 'Restart {}? It will be unreachable for a moment.', '{} stoppen? Es bleibt aus, bis du es wieder startest. Daten werden nicht gelöscht.': 'Stop {}? It stays off until you start it again. No data is deleted.', '{}, führt zu {}': '{}, points to {}', Ausschalten: 'Turn off', Einschalten: 'Turn on',
  '{} ausschalten? Die Adresse geht dann nicht mehr, bis du sie hier wieder einschaltest.': 'Turn off {}? The address stops working until you turn it back on here.', 'Ja, ausschalten': 'Yes, turn off', '{} ist wieder an.': '{} is back on.', 'Die Seite ist gesperrt.': 'The site is blocked.', 'Die Seite ist freigegeben.': 'The site is allowed.', 'Adresse der Seite': 'Site address', 'beispiel.de': 'example.com',
  Freigeben: 'Allow', Freigegeben: 'Allowed', 'Die Regel für {} ist weg.': 'The rule for {} is gone.', 'Regel für {} entfernen': 'Remove rule for {}', '{} ist angelegt.': '{} has been created.', 'fotos.home.arpa': 'photos.home.arpa', 'Führt zu (IP)': 'Points to (IP)', 'Seite sperren oder freigeben': 'Block or allow a site', 'Erledigt.': 'Done.',
  Adressen: 'Addresses', Passwörter: 'Passwords', 'Docker verwalten': 'Manage Docker', Startseite: 'Home page', Fotos: 'Photos', 'Filme und Serien': 'Movies and series', 'Smart Home': 'Smart home', Überwachung: 'Monitoring', 'Minecraft-Backup': 'Minecraft backup', 'Dieses Panel': 'This panel', 'Verbindung zu Docker': 'Docker connection',
};

// Texte, die der Server schickt. Hier werden auch Sätze mit eingesetzten Werten erkannt.
export const SERVER = {
  'Fehler {}': 'Error {}', 'Fehler: {}': 'Error: {}', '{},{} GB': '{}.{} GB', 'hat einen Erfolg: {}': 'earned an advancement: {}',
  'JSON erwartet.': 'JSON expected.', 'Anfrage zu groß.': 'Request too large.', 'Ungültiges JSON.': 'Invalid JSON.', 'Bitte anmelden.': 'Please log in.', 'Dafür hat dein Konto kein Recht.': 'Your account does not have permission for this.', 'Datei erwartet.': 'File expected.', 'Nicht gefunden.': 'Not found.',
  'Interner Fehler, Details stehen im Panel-Log.': 'Internal error, details are in the panel log.', 'Das hat nicht geklappt, Details stehen im Panel-Log.': 'That did not work, details are in the panel log.',

  // Konten
  'Zu viele Versuche. Bitte eine Minute warten.': 'Too many attempts. Please wait a minute.', 'Das Passwort braucht mindestens 12 Zeichen.': 'The password needs at least 12 characters.', 'Das Panel ist schon eingerichtet.': 'The panel is already set up.', 'Der Einmal-Code stimmt nicht.': 'The one-time code is wrong.', 'Das Panel ist noch nicht eingerichtet.': 'The panel is not set up yet.',
  'Name oder Passwort stimmt nicht.': 'Wrong name or password.', 'Der Name braucht 1 bis 20 Buchstaben oder Zahlen.': 'The name needs 1 to 20 letters or numbers.', 'Dieses Recht gibt es nicht.': 'This permission does not exist.', 'Nimm ein anderes Passwort als dein eigenes.': 'Choose a different password than your own.', 'Diesen Namen gibt es schon.': 'This name is already taken.', 'Dieses Konto gibt es nicht mehr.': 'This account no longer exists.', 'Mehr als {} Konten gehen nicht.': 'No more than {} accounts are possible.',

  // Dateien
  'Der Speicher auf dem Server ist voll.': 'The server is out of disk space.', 'Den Namen gibt es hier schon.': 'That name already exists here.', 'Der Name ist zu lang.': 'The name is too long.', 'Das gibt es nicht mehr.': 'This no longer exists.', 'Das Panel darf das nicht ändern.': 'The panel is not allowed to change this.', 'Das Panel darf im Minecraft-Ordner nur lesen.': 'The panel can only read the Minecraft folder.',
  'Dieser Name geht nicht.': 'This name does not work.', 'Zeilen mit {} bitte nicht ändern.': 'Please do not change lines with {}.', 'Dieser Pfad geht nicht.': 'This path does not work.', 'Das gibt es hier nicht.': 'This does not exist here.', 'Solange der Server läuft, ist die Welt geschützt. Stoppe ihn, dann kannst du hier löschen und hochladen.': 'The world is protected while the server is running. Stop it, then you can delete and upload here.',
  'Das gehört dem Panel.': 'This belongs to the panel.', 'Programmdateien (.jar) sind geschützt.': 'Program files (.jar) are protected.', 'Der oberste Ordner bleibt, wie er ist.': 'The top folder stays as it is.', 'Zu groß zum Anzeigen. Du kannst die Datei herunterladen.': 'Too large to display. You can download the file.', 'Das ist keine Textdatei. Du kannst sie herunterladen.': 'This is not a text file. You can download it.', 'Passwörter sind verdeckt und bleiben, wie sie sind.': 'Passwords are hidden and stay as they are.',
  'Das ist ein Ordner.': 'This is a folder.', 'Zu groß, erlaubt sind {} MB.': 'Too large, the limit is {} MB.', 'So heißt hier schon ein Ordner.': 'A folder here already has that name.', 'Diese Datei gibt es hier schon.': 'This file already exists here.', 'Die Datei hat sich inzwischen geändert. Öffne sie noch einmal.': 'The file has changed in the meantime. Open it again.', 'Das muss eine Textdatei sein.': 'This has to be a text file.', 'Diese Datei ist zu groß.': 'This file is too large.',
  'In dieser Datei steht ein Passwort, sie lässt sich hier nicht ändern.': 'This file contains a password and cannot be changed here.', 'Die ganze Welt löschst du unter „Zurücksetzen“ mit „Neue Welt“.': 'To delete the whole world, use “New world” under “Reset”.', 'In diesem Ordner liegen geschützte Dateien.': 'This folder contains protected files.',

  // Backups und Welten
  'Es ist zu wenig Speicher frei: {}, nötig sind etwa {}.': 'Not enough disk space: {} free, about {} needed.', 'Das Panel darf im Minecraft-Ordner nur lesen. Im Stack „panel“ muss hinter „/minecraft/data“ das „:ro“ weg.': 'The panel can only read the Minecraft folder. In the stack “panel”, remove “:ro” after “/minecraft/data”.',
  'Das Panel darf im Minecraft-Ordner nicht schreiben. Er muss dem Benutzer 1000 gehören (im Minecraft-Stack: UID und GID 1000).': 'The panel cannot write to the Minecraft folder. It has to belong to user 1000 (in the Minecraft stack: UID and GID 1000).', 'Der Server ließ sich nicht stoppen.': 'The server could not be stopped.', 'Das Aufräumen klappt noch nicht, es wird weiter versucht: {}': 'Cleaning up does not work yet, still trying: {}',
  'Im neuen Backup fehlt die Welt.': 'The new backup does not contain the world.', 'In diesem Backup ist keine Welt.': 'There is no world in this backup.', 'Der Server wurde inzwischen gestartet.': 'The server was started in the meantime.', 'Der Server startet damit nicht.': 'The server does not start with it.', 'Das hat nicht geklappt, alles ist wieder wie vorher. {}': 'That did not work, everything is back to how it was. {}',
  'Das Panel wurde mittendrin unterbrochen. Die Welt ist wieder die alte.': 'The panel was interrupted halfway through. The old world is back.', 'In der hochgeladenen Welt fehlt die Datei „level.dat“.': 'The uploaded world is missing the file “level.dat”.', 'Da gibt es noch nichts zum Zurücksetzen.': 'There is nothing to reset yet.', 'Nur Backups mit der Endung .tar.gz lassen sich zurückspielen.': 'Only backups ending in .tar.gz can be restored.', 'Diese alte Welt gibt es nicht mehr.': 'This old world no longer exists.',
  'Dieses Backup ist kaputt oder unvollständig ({}).': 'This backup is damaged or incomplete ({}).', 'falsche Prüfsumme': 'wrong checksum', 'unerlaubter Pfad': 'forbidden path', 'unlesbarer Eintrag': 'unreadable entry', 'unbekanntes Format': 'unknown format', abgeschnitten: 'cut off', 'Verknüpfung oder unbekannter Eintrag': 'link or unknown entry', '„world“ ist kein Ordner': '“world” is not a folder', 'nicht vollständig lesbar': 'not fully readable',
  'Das Backup vorher hat nicht geklappt. Schau in Portainer in die Logs von „minecraft-backup“.': 'The backup beforehand did not work. Check the logs of “minecraft-backup” in Portainer.', 'Es ist kein neues Backup aufgetaucht. Schau in Portainer in die Logs von „minecraft-backup“.': 'No new backup has appeared. Check the logs of “minecraft-backup” in Portainer.', 'Dieses Backup gibt es nicht mehr.': 'This backup no longer exists.', 'Dieses Backup wird gerade noch geschrieben.': 'This backup is still being written.',
  'Tippe zur Bestätigung „{}“ ein.': 'Type “{}” to confirm.', 'Die Welt liegt im Ordner „{}“, das Panel kennt nur „world“.': 'The world is in the folder “{}”, the panel only knows “world”.', 'Der Server startet oder stoppt gleich. Warte das ab oder brich es ab.': 'The server is about to start or stop. Wait for it or cancel it.', 'Es läuft gerade ein Backup. Versuch es gleich noch einmal.': 'A backup is running. Try again in a moment.',
  'Das Backup ließ sich nicht starten: {}': 'The backup could not be started: {}', 'Für ein Backup muss der Server laufen.': 'The server has to be running for a backup.', 'Der Server startet oder stoppt gleich. Ein Backup geht danach wieder.': 'The server is about to start or stop. You can make a backup after that.', 'Es läuft schon ein Backup.': 'A backup is already running.',

  // Events, Neustart, Karte
  'In der Nähe der Spieler war kein guter Platz für eine Truhe. Versuch es noch einmal.': 'There was no good spot for a chest near the players. Try again.', 'Es läuft schon ein Event.': 'An event is already running.', 'Dafür muss jemand online sein.': 'Someone has to be online for this.', 'Es startet gerade schon ein Event.': 'An event is already starting.', 'Dafür muss jemand in der Oberwelt sein.': 'Someone has to be in the Overworld for this.', 'Es läuft gerade kein Event.': 'No event is running.',
  'Diese Wartezeit gibt es nicht.': 'This waiting time does not exist.', 'Der Server läuft gerade nicht.': 'The server is not running.', 'Es läuft schon ein Countdown.': 'A countdown is already running.', 'Es läuft gerade kein Countdown.': 'No countdown is running.', 'Bitte eine Uhrzeit wie 04:00 eintragen.': 'Please enter a time like 04:00.', 'Dieses Stück der Karte gibt es nicht.': 'This part of the map does not exist.',

  // Minecraft
  '{} war noch nie auf dem Server.': '{} has never been on the server.', 'Docker antwortet mit {} auf {} {}': 'Docker answers {} to {} {}', 'RCON-Verbindung getrennt': 'RCON connection closed', 'RCON antwortet nicht': 'RCON is not responding', 'Das RCON-Passwort stimmt nicht. Prüfe RCON_PASSWORD im Stack.': 'The RCON password is wrong. Check RCON_PASSWORD in the stack.',
  'Diese Auswahl gibt es nicht.': 'This choice does not exist.', 'Diese Koordinaten gibt es nicht.': 'These coordinates do not exist.', 'Das ist kein gültiger Minecraft-Name.': 'This is not a valid Minecraft name.', 'Der geplante Neustart oder Stopp hat nicht geklappt: {}': 'The scheduled restart or stop did not work: {}', 'Docker ist nicht erreichbar. Läuft der Container „panel-socket-proxy“?': 'Docker is unreachable. Is the container “panel-socket-proxy” running?',
  'Die Spielerliste ist gerade nicht abrufbar (RCON).': 'The player list is not available right now (RCON).', 'Whitelist und Ops sind nicht lesbar. Ist der Ordner „data“ im Stack eingebunden?': 'Whitelist and ops cannot be read. Is the folder “data” mounted in the stack?', 'Die Backups sind nicht lesbar. Ist der Ordner „backups“ im Stack eingebunden?': 'The backups cannot be read. Is the folder “backups” mounted in the stack?',
  'Unbekannte Aktion.': 'Unknown action.', 'Das geht gerade nicht. Bitte kurz warten.': 'Not possible right now. Please wait a moment.', 'Es läuft schon eine Aktion. Bitte kurz warten.': 'An action is already running. Please wait a moment.', 'Die letzte Aktion hat nicht geklappt: {}': 'The last action did not work: {}', 'Befehl fehlt.': 'Command missing.', 'Der Befehl ist leer oder zu lang.': 'The command is empty or too long.',
  'Die Anzahl muss zwischen 1 und {} liegen.': 'The amount has to be between 1 and {}.', '{} ist in dieser Welt noch nie gestorben.': '{} has never died in this world.', 'Der Todesort ließ sich nicht lesen.': 'The place of death could not be read.', '{} ist ins Leere gefallen. Dort ist kein Boden.': '{} fell into the void. There is no ground there.', 'Dort war noch niemand, die Karte kennt den Boden nicht.': 'Nobody has been there yet, the map does not know the ground.', 'Dort ist Lava.': 'There is lava there.',
  'Diesen Ort gibt es nicht mehr.': 'This place no longer exists.', 'Der Ort fehlt.': 'The place is missing.', 'Der Name ist leer, länger als 30 Zeichen oder enthält Sonderzeichen.': 'The name is empty, longer than 30 characters or contains special characters.', 'Diese Farbe gibt es nicht.': 'This color does not exist.', 'Der Spieler ist gerade nicht online.': 'The player is not online right now.', 'Mehr als {} Orte gehen nicht.': 'No more than {} places are possible.', 'Dieses Log gibt es nicht mehr.': 'This log no longer exists.',
  'Die Uhrzeit im Spiel ließ sich nicht lesen.': 'The time in the game could not be read.', 'Der Wert muss zwischen {} und {} liegen.': 'The value has to be between {} and {}.', 'An oder aus fehlt.': 'On or off is missing.', 'Unbekannte Einstellung.': 'Unknown setting.', 'Die Nachricht ist leer, länger als {} Zeichen oder enthält Sonderzeichen, die Minecraft nicht kennt.': 'The message is empty, longer than {} characters or contains special characters Minecraft does not know.',
  'Der Server nimmt gerade keine Befehle an. Läuft er schon?': 'The server is not accepting commands right now. Is it running yet?', 'Minecraft sagt: {}': 'Minecraft says: {}',

  // Einstellungen
  '{}: Dieser Wert geht nicht{}.': '{}: This value does not work{}.', ', erlaubt ist {} bis {}': ', allowed is {} to {}', 'Die Datei „server.properties“ fehlt. Starte den Server einmal.': 'The file “server.properties” is missing. Start the server once.', 'Es hat sich nichts geändert.': 'Nothing has changed.', 'Diese Einstellung gibt es nicht.': 'This setting does not exist.', '{}: Das ist im Minecraft-Stack unter {} festgelegt.': '{}: This is set in the Minecraft stack as {}.',
  'Beschreibung in der Serverliste': 'Description in the server list', 'Maximale Spieler': 'Maximum players', 'Sichtweite (Chunks)': 'View distance (chunks)', 'Höher heißt weiter sehen, kostet aber Leistung. 10 ist normal.': 'Higher means seeing further but costs performance. 10 is normal.', 'Aktiver Bereich (Chunks)': 'Active area (chunks)', 'So weit um Spieler herum bewegen sich Tiere und wachsen Pflanzen.': 'How far around players animals move and plants grow.',
  'Spielmodus für neue Spieler': 'Game mode for new players', 'Geschützter Startpunkt (Blöcke)': 'Protected spawn point (blocks)', 'Dort können nur Ops bauen. 0 schaltet es aus.': 'Only ops can build there. 0 turns it off.', 'Untätige Spieler trennen (Minuten)': 'Disconnect idle players (minutes)', '0 heißt nie.': '0 means never.', 'Fliegen nicht als Schummeln werten': 'Do not treat flying as cheating', 'Startwert (Seed) für die nächste neue Welt': 'Seed for the next new world', 'Leer heißt zufällig. Die jetzige Welt ändert sich nicht.': 'Empty means random. The current world does not change.',

  // Rechte
  'Das ist keine Adresse. So sieht sie aus: name.duckdns.org': 'This is not an address. It looks like this: name.duckdns.org',
  'Konsole und Logs': 'Console and logs', 'Karte und Welt': 'Map and world', 'Backups und Zurücksetzen': 'Backups and resetting', 'Server starten': 'Start the server', 'Server neu starten': 'Restart the server', 'Server stoppen': 'Stop the server',
  'Täglichen Neustart einstellen': 'Set the daily restart', 'Server-Einstellungen ansehen': 'View server settings', 'Server-Einstellungen ändern': 'Change server settings', 'Konsole nur beim Start lesen': 'Read the console only during startup', 'Zeigt, wie der Server hochfährt. Sobald er bereit ist, kommt nichts mehr dazu.': 'Shows the server starting up. Once it is ready, nothing more is added.', 'Konsole immer lesen': 'Always read the console',
  'Darin stehen auch die IP-Adressen der Spieler.': 'It also contains the IP addresses of the players.', 'Nur diese eine Taste, keine anderen Befehle.': 'Only this one button, no other commands.', 'Konsole lesen und Befehle ausführen': 'Read the console and run commands', 'Kann damit jeden Befehl ausführen, auch sich selbst Op geben.': 'Can run any command, including making themselves op.', 'Alte Logs lesen und herunterladen': 'Read and download old logs', 'Chat lesen': 'Read chat',
  'Chat lesen und schreiben': 'Read and write chat', 'Große Ansagen auf dem Bildschirm': 'Large announcements on screen', 'Chat lesen und schreiben ist dabei.': 'Includes reading and writing chat.', 'Inventare ansehen': 'View inventories', 'Spieler heilen': 'Heal players', 'Items geben': 'Give items',
  'Effekte geben und entfernen': 'Give and remove effects', 'Spielmodus ändern': 'Change game mode', 'Spieler teleportieren': 'Teleport players', 'Orte zum Auswählen gibt es nur, wenn auch die Karte erlaubt ist.': 'Places to choose from only appear if the map is allowed too.', 'Zeigt auch, wo der Spieler ist.': 'Also shows where the player is.', 'Kann auch einen laufenden Countdown abbrechen.': 'Can also cancel a running countdown.', 'Auf die Whitelist setzen': 'Add to the whitelist', 'Spieler kicken': 'Kick players',
  'Spieler sperren': 'Block players', 'Spieler entsperren': 'Unblock players', 'Op geben und nehmen': 'Give and remove op', 'Ops dürfen im Spiel alle Befehle benutzen.': 'Ops can use every command in the game.', 'Karte ansehen': 'View the map', 'Zeigt auch, wo die Spieler gerade sind.': 'Also shows where the players are right now.',
  'Orte speichern und löschen': 'Save and delete places', 'Die Karte ist dann auch sichtbar.': 'This also makes the map visible.', 'Tageszeit ändern': 'Change the time of day', 'Wetter ändern': 'Change the weather', 'Schwierigkeit ändern': 'Change the difficulty', 'Spielregeln ändern': 'Change game rules',
  'Feuerwerk starten': 'Start fireworks', 'Schatzsuche und Wettrennen starten': 'Start treasure hunts and races', 'Das Ziel für ein Wettrennen ist ein Ort auf der Karte, die muss dafür auch erlaubt sein.': 'A race ends at a place on the map, so the map must be allowed too.', 'Backup machen': 'Make backups', 'Backup zurückspielen': 'Restore a backup', 'Nether und Ende zurücksetzen': 'Reset the Nether and the End',
  'Einzelne Spieler zurücksetzen': 'Reset single players', 'Welt löschen und ersetzen': 'Delete and replace the world', 'Auch alte Welten löschen. Eine eigene Welt hochladen geht nur zusammen mit den Rechten für Dateien.': 'Also delete old worlds. Uploading a world also needs the rights for files.', 'Dateien ansehen und herunterladen': 'View and download files', 'Auch die Logs mit den IP-Adressen der Spieler. Passwörter sind verdeckt.': 'Includes the logs with the IP addresses of the players. Passwords are hidden.', 'Dateien ändern und hochladen': 'Change and upload files',
  'Kann sich damit auch selbst Op geben.': 'Can also make themselves op this way.', 'Dateien löschen': 'Delete files',

  // Spielregeln und Effekte
  Spieler: 'Players', 'Monster und Tiere': 'Monsters and animals', Welt: 'World', Technik: 'Technical',
  'Inventar beim Tod behalten': 'Keep inventory on death', 'Spieler können sich verletzen': 'Players can hurt each other', 'Leben heilt von selbst': 'Health regenerates by itself', Fallschaden: 'Fall damage', Feuerschaden: 'Fire damage', 'Schaden beim Ertrinken': 'Drowning damage', 'Schaden durch Kälte': 'Freeze damage', 'Sofort wiederbeleben, ohne Todesbildschirm': 'Respawn right away, without the death screen',
  'Leiste zeigt, wo andere Spieler sind': 'Bar shows where other players are', 'Todesmeldungen im Chat': 'Death messages in chat', 'Erfolge im Chat': 'Advancements in chat', 'Enderperlen verschwinden beim Tod': 'Ender pearls vanish on death', 'Nur freigeschaltete Rezepte': 'Only unlocked recipes', 'Koordinaten (F3) verstecken': 'Hide coordinates (F3)', 'Zuschauer laden neue Gebiete': 'Spectators load new areas', 'Streuung am Startpunkt (Blöcke)': 'Spread around the spawn point (blocks)',
  'Wartezeit im Netherportal (Ticks)': 'Waiting time in the Nether portal (ticks)', '20 Ticks sind 1 Sekunde.': '20 ticks are 1 second.', 'Wartezeit im Netherportal, Kreativ (Ticks)': 'Waiting time in the Nether portal, creative (ticks)',
  'Monster zerstören nichts': 'Monsters destroy nothing', 'Creeper machen keine Löcher mehr. Dorfbewohner ernten dann aber auch nicht.': 'Creepers no longer make holes. But villagers do not harvest either.', 'Tiere und Monster erscheinen': 'Animals and monsters spawn', 'Monster erscheinen': 'Monsters spawn', 'Keine Phantome': 'No phantoms', 'Plünderer-Patrouillen': 'Pillager patrols', 'Überfälle auf Dörfer': 'Village raids', 'Wärter erscheinen': 'Wardens spawn', 'Fahrende Händler': 'Wandering traders', 'Monsterspawner funktionieren': 'Monster spawners work',
  'Tiere und Monster lassen Beute fallen': 'Animals and monsters drop loot', 'Wütende Tiere beruhigen sich, wenn ihr Ziel stirbt': 'Angry animals calm down when their target dies', 'Wütende Tiere greifen jeden an': 'Angry animals attack everyone', 'Tiere auf einem Block, bevor sie sich erdrücken': 'Animals on one block before they crush each other',
  'Tageszeit anhalten': 'Stop the time of day', 'Wetter anhalten': 'Stop the weather', 'Einer schläft reicht': 'One sleeper is enough', 'Die Nacht endet, sobald ein Spieler im Bett liegt.': 'The night ends as soon as one player is in bed.', 'Feuer breitet sich nicht aus': 'Fire does not spread', 'Nether ist erlaubt': 'Nether is allowed', 'TNT explodiert': 'TNT explodes', 'Geschosse können Blöcke zerstören': 'Projectiles can break blocks', 'Abgebaute Blöcke lassen sich einsammeln': 'Mined blocks can be picked up', 'Loren, Boote und Rahmen lassen sich einsammeln': 'Minecarts, boats and frames can be picked up',
  'Bei Bett-Explosionen geht Beute verloren': 'Loot is lost in bed explosions', 'Bei Creeper-Explosionen geht Beute verloren': 'Loot is lost in creeper explosions', 'Bei TNT geht Beute verloren': 'Loot is lost with TNT', 'Ranken wachsen weiter': 'Vines keep growing', 'Wasser wird zu neuen Quellen': 'Water forms new sources', 'Lava wird zu neuen Quellen': 'Lava forms new sources', 'Wachstum von Pflanzen': 'Plant growth', '3 ist normal, höher geht schneller. Hohe Werte bremsen den Server.': '3 is normal, higher is faster. High values slow down the server.', 'Höchste Schneeschicht': 'Maximum snow layer',
  'Befehlsblöcke funktionieren': 'Command blocks work', 'Befehlsblöcke schreiben in den Chat': 'Command blocks write to chat', 'Antworten auf Befehle anzeigen': 'Show answers to commands', 'Befehle von Ops ins Log schreiben': 'Write op commands to the log', 'Drachen und Wither sind überall zu hören': 'Dragons and withers can be heard everywhere', 'Zu schnelle Spieler zurücksetzen': 'Pull back players who move too fast', 'Zu schnelle Elytren zurücksetzen': 'Pull back elytra that fly too fast', 'Längste Befehlskette': 'Longest command chain', 'Meiste Abzweigungen je Befehl': 'Most forks per command', 'Meiste Blöcke je Befehl': 'Most blocks per command',
  Nachtsicht: 'Night Vision', Tempo: 'Speed', Sprungkraft: 'Jump Boost', 'Schneller abbauen': 'Haste', Stärke: 'Strength', Widerstand: 'Resistance', Feuerschutz: 'Fire Resistance', 'Unter Wasser atmen': 'Water Breathing', 'Sanfter Fall': 'Slow Falling', Unsichtbar: 'Invisibility', Leuchten: 'Glowing',

  // Übersicht
  'Das ist keine gültige Adresse. Beispiel: beispiel.de': 'This is not a valid address. Example: example.com', '{} ist nicht erreichbar.': '{} is unreachable.', '{} hat das abgelehnt ({}).': '{} rejected this ({}).', '{} lehnt die Anmeldung ab. Prüfe Name und Passwort im Portainer-Stack „panel“.': '{} rejects the login. Check the name and password in the Portainer stack “panel”.', 'Nginx Proxy Manager verlangt einen zweiten Faktor. Nimm dafür einen eigenen Nutzer ohne 2FA.': 'Nginx Proxy Manager requires a second factor. Use a separate user without 2FA for this.',
  '{} ist noch nicht verbunden.': '{} is not connected yet.', 'Dieses Programm gibt es nicht.': 'This app does not exist.', 'Das geht bei diesem Programm hier nicht.': 'This is not possible for this app here.', '„{}“ hat nicht reagiert. Schau gleich noch einmal nach.': '“{}” did not respond. Check again in a moment.', 'Adressen aus deinem Heimnetz lassen sich hier nicht sperren.': 'Addresses from your home network cannot be blocked here.', 'AdGuard hat unerwartet geantwortet. Es wurde nichts geändert.': 'AdGuard gave an unexpected answer. Nothing was changed.',
  'Unbekannte Adresse.': 'Unknown address.', 'Das Ziel ist ungültig. Beispiel: 192.168.1.20': 'The target is invalid. Example: 192.168.1.20', 'Der Port muss zwischen 1 und 65535 liegen.': 'The port has to be between 1 and 65535.', 'Für Adressen mit {} gibt es noch kein Zertifikat. Lege die erste im Nginx Proxy Manager an.': 'There is no certificate for addresses with {} yet. Create the first one in Nginx Proxy Manager.',
};

const EXACT = { ...SERVER, ...TEXTS };
// Nur hier steckt im Wert wieder ein Text, etwa ein Grund oder der Name einer Einstellung. Sonst sind es Namen, und die bleiben.
const NESTED = /^\{\}: |[:.] \{\}$|\(\{\}\)\.$|Speicher frei/;
const PATTERNS = Object.keys(SERVER).filter((key) => key.includes('{}')).map((key) => [new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replaceAll('{}', '(.*?)')}$`, 's'), SERVER[key], NESTED.test(key)]);
const fill = (text, values) => text.split('{}').map((part, index) => `${part}${values[index] ?? ''}`).join('');

export function translate(text) {
  // Leerzeichen am Rand trennen Satzteile und stehen nicht im Schlüssel.
  const key = text.trim(), space = text.split(key);
  if (!key) return text;
  if (Object.hasOwn(EXACT, key)) return `${space[0]}${EXACT[key]}${space.at(-1)}`;
  const [pattern, wanted, nested] = PATTERNS.find(([test]) => test.test(key)) ?? [];
  if (!pattern) return text;
  const values = key.match(pattern).slice(1);
  return fill(wanted, nested ? values.map(translate) : values);
}

// t('Text') oder t`Text mit ${wert}`. Fehlt eine Übersetzung, bleibt der Text deutsch.
export function t(text, ...values) {
  if (typeof text === 'string') return english ? translate(text) : text;
  const key = text.join('{}');
  // Erst übersetzen, dann einsetzen, damit nie ein Name aus dem Spiel übersetzt wird.
  return fill(english ? translate(key) : key, values);
}

if (page) {
  if (english) {
    document.documentElement.lang = 'en';
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (walker.currentNode.data.trim()) walker.currentNode.data = translate(walker.currentNode.data);
    for (const name of ['placeholder', 'aria-label', 'title']) for (const node of document.querySelectorAll(`[${name}]`)) node.setAttribute(name, translate(node.getAttribute(name)));
  }
  for (const button of document.querySelectorAll('.language')) {
    button.lang = english ? 'de' : 'en';
    button.addEventListener('click', () => {
      localStorage.setItem('language', english ? 'de' : 'en');
      location.reload();
    });
  }
}
