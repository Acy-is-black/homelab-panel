# Homelab-Panel

Eine Oberfläche für das ganze Homelab. Die Startseite zeigt Minecraft, Werbeblocker (AdGuard Home), Mini-PC und alle Programme (Docker) mit ihren Adressen (Nginx Proxy Manager) auf einen Blick, die Tasten stehen direkt daneben. Ein Tipp auf ein Programm öffnet es, „⋯“ startet, stoppt oder schaltet die Adresse.

Unter `/minecraft` liegt die Oberfläche für einen Minecraft-Server in Docker (`itzg/minecraft-server`): Status, Spieler verwalten und steuern, Inventar ansehen, Karte mit Orten, Bestenliste, Events, Welt und alle Spielregeln einstellen, Chat, Live-Konsole, Logs durchsuchen, Dateien verwalten, Starten/Stoppen/Neustarten mit Countdown, täglicher Neustart, Server-Einstellungen, Backups machen und zurückspielen, Welt oder Spieler zurücksetzen.

## Einrichten

### 1. Vorher prüfen (Portainer)
- **Networks**: Gibt es `minecraft_default`? Heißt es anders, trage den Namen unten in `compose.yaml` ein.
- **Containers**: Der Minecraft-Container heißt `minecraft` und nutzt `tty: true`. Port 8090 ist noch frei.
- **Ordner**: Welt und Backups liegen unter `/opt/stacks/minecraft/data` und `/opt/stacks/minecraft/backups`. In den Ordner `data` schreibt das Panel bei Resets, beim Zurückspielen, bei Server-Einstellungen und im Reiter „Dateien“, `backups` darf es nur lesen. Dafür müssen im Minecraft-Stack `UID` und `GID` auf `1000` stehen (das ist auch der Standard).
- **Backup-Container**: Er heißt `minecraft-backup`. Im Minecraft-Stack steht bei ihm `INITIAL_DELAY: "10s"`, sonst startet „Backup jetzt“ erst nach der dort eingetragenen Zeit.

> ⚠️ Mit `VERSION: "LATEST"` kann jeder Neustart Minecraft aktualisieren. Eine aktualisierte Welt lässt sich nur per Backup zurücksetzen. Trage im Minecraft-Stack besser die Version ein, die gerade läuft.

### 2. Stack anlegen (Portainer)
1. **Stacks → Add stack**, Name: `panel`
2. **Web editor**: Inhalt von [compose.yaml](compose.yaml) einfügen
3. **Environment variables → Add an environment variable**: `RCON_PASSWORD`, Wert aus Vaultwarden („Minecraft RCON“)
4. Für Werbeblocker und Adressen die Werte aus der Tabelle unten eintragen. Ohne sie steht dort „Nicht verbunden“, der Rest geht trotzdem.
5. **Deploy the stack**

| Variable | Wert |
|---|---|
| `ADGUARD_URL` | Adresse von AdGuard Home mit IP und Port, zum Beispiel `http://192.168.1.20:3000` |
| `ADGUARD_USER`, `ADGUARD_PASSWORD` | deine Anmeldung bei AdGuard Home |
| `NPM_URL` | Adresse vom Nginx Proxy Manager, zum Beispiel `http://192.168.1.20:81` |
| `NPM_USER`, `NPM_PASSWORD` | ein eigener Nutzer nur für das Panel, siehe unten |

**Nutzer im Nginx Proxy Manager anlegen**: **Users → Add User**, kein Administrator, ohne zweiten Faktor. Bei den Rechten **Item Visibility: All Items** und **Proxy Hosts: Manage**, **Access Lists** und **Certificates** auf **View Only** (ausblenden geht dort nicht), alles andere auf **Hidden**. Das Passwort in Vaultwarden speichern.

### 3. Adresse (AdGuard Home)
**Filter → DNS-Umschreibungen → Hinzufügen**: `panel.home.arpa` → IP des Docker-Hosts. Nicht nötig, wenn es schon einen Eintrag `*.home.arpa` gibt.

### 4. HTTPS (Nginx Proxy Manager)
**Hosts → Proxy Hosts → Add Proxy Host**

| Feld | Wert |
|---|---|
| Domain Names | `panel.home.arpa` |
| Scheme | `http` |
| Forward Hostname / IP | IP des Docker-Hosts |
| Forward Port | `8090` |
| SSL-Tab | dein Zertifikat, **Force SSL**, **HTTP/2** |

WebSockets sind nicht nötig. Für den Port 8090 **keine** Portfreigabe im Router anlegen.

### 5. Passwort festlegen
1. Portainer → **Containers → panel → Logs**: Einmal-Code kopieren
2. `https://panel.home.arpa` öffnen, Code und neues Passwort eingeben (mindestens 12 Zeichen)
3. Passwort in Vaultwarden speichern

## Aktualisieren
Portainer → **Stacks → panel → Editor → Update the stack**, dabei **Re-pull image** einschalten.

Hat sich `compose.yaml` geändert, vorher auch den Text im Editor ersetzen.

## Gut zu wissen
- **Sprache**: Die Taste „EN“ oben (auf der Anmeldeseite „English“) stellt das Panel auf Englisch um, „DE“ zurück. Jeder Browser merkt sich seine Wahl. Ansagen im Spiel bleiben deutsch.
- **Werbeblocker**: Die Pause dauert 10 Minuten und endet von selbst. „Sperren“ und „Freigeben“ ändern die eigenen Filterregeln in AdGuard Home, andere Regeln dort bleiben.
- **Programme**: AdGuard Home, Nginx Proxy Manager und Portainer lassen sich nur neu starten, nicht stoppen, sonst käme man nicht mehr ins Panel. Minecraft und sein Backup bedienst du im Feld „Minecraft“.
- **Adressen**: Das Panel ordnet sie den Programmen über Port oder Containername zu. Eine neue Adresse übernimmt Zertifikat und Zugriffsliste einer vorhandenen mit derselben Endung. Löschen geht nur im Nginx Proxy Manager.
- **Passwörter**: Das Panel zeigt nur, ob Vaultwarden läuft. An den Inhalt kommt es nicht heran.
- **Mini-PC**: Die Festplatte ist die des Docker-Hosts (bei Proxmox die Bootdisk des Containers).
- **Backup jetzt** startet den Container `minecraft-backup` neu, der dann sofort sichert. Der Abstand bis zum nächsten automatischen Backup beginnt damit von vorn.
- Namen, die im Minecraft-Stack unter `WHITELIST` oder `OPS` stehen, kommen nach jedem Neustart zurück. Dauerhaft entfernen geht nur dort.
- **Karte**: zeichnet das Panel selbst aus den gespeicherten Weltdateien, ohne Zusatzprogramm und ohne fremde Server. Sie zeigt nur Gebiete, in denen schon jemand war, und Neues erst, wenn Minecraft gespeichert hat.
- **Bestenliste** und Inventare von Spielern, die nicht da sind, stammen vom letzten Speichern.
- **Events** (Feuerwerk, Schatzsuche, Wettrennen) verändern keine Bauten. Eine Schatztruhe landet nur in einem leeren Block und verschwindet, wenn sie niemand findet.
- **Steuern** (Heilen, Items, Teleportieren …) erscheint nur bei Spielern, die gerade online sind.
- **Täglicher Neustart**: gilt in der Zeitzone, die in `compose.yaml` unter `TZ` steht. Er fällt aus, wenn der Server gestoppt ist, und wartet, solange ein Backup läuft.
- **Backup zurückspielen** tauscht nur den Ordner `world`. Whitelist, Ops und Server-Einstellungen bleiben.
- **Vor jedem Zurückspielen und Zurücksetzen** macht das Panel ein Backup und prüft es. Klappt danach etwas nicht, kommt der alte Stand zurück, auch wenn das Panel mittendrin ausgeht. War der Server gestoppt, bleibt er es.
- **Alte Welten**: Was ersetzt wurde, bleibt als `vorher-….tmp` im Ordner `data`, bis du es unter „Zurücksetzen“ löschst. Es belegt Speicherplatz, steht aber nicht in den Backups (solange `EXCLUDES` im Backup-Container auf dem Standard steht).
- **Nur Backups mit der Endung `.tar.gz`** lassen sich zurückspielen, und nur wenn der Weltordner `world` heißt.
- **Einstellungen** gelten nach dem nächsten Neustart. Was im Minecraft-Stack steht (zum Beispiel `MOTD` oder `MAX_PLAYERS`), überschreibt Minecraft bei jedem Start. Das Panel zeigt diese Felder gesperrt an. Mit `OVERRIDE_SERVER_PROPERTIES: "false"` im Minecraft-Stack sind alle Felder frei. Dann wirken aber auch spätere Änderungen an `MOTD`, `RCON_PASSWORD` und ähnlichen Zeilen im Stack nicht mehr auf Minecraft.

- **Dateien**: ansehen, bearbeiten, hochladen (bis 100 MB), herunterladen, umbenennen, löschen und Ordner anlegen. Textdateien bis 1 MB lassen sich im Panel öffnen. Vor dem Überschreiben bleibt die letzte Fassung daneben liegen (Endung `.vorher`). Löschen geht direkt an jeder Zeile oder mit „Alles löschen“ für den ganzen Ordner. Gelöschtes kommt nur aus einem Backup zurück.
- **Eigene Welt hochladen**: im Reiter „Dateien“ den entpackten Welt-Ordner wählen (der mit `level.dat`, einzelne Dateien bis 100 MB). Das Panel macht ein Backup, tauscht die Welt und holt die alte zurück, falls der Server mit der neuen nicht startet.
- **Welt löschen**: im Reiter „Dateien“ bei `world` auf „Löschen“. Das Panel macht vorher ein Backup und hebt eine Kopie auf. War der Server gestoppt, bleibt er aus. Einzelne Dateien in der Welt lassen sich nur bei gestopptem Server löschen, ohne Backup davor.
- **Geschützte Dateien**: Die Welt (solange der Server läuft), Programmdateien (`.jar`) und die Sicherungen des Panels lassen sich ansehen und herunterladen, aber nicht ändern. Passwörter sind überall verdeckt, auch beim Herunterladen, und bleiben beim Speichern von `server.properties` erhalten.

- **Adresse zum Beitreten**: unter Einstellungen einmal eintragen (zum Beispiel den DuckDNS-Namen), dann steht sie oben für jedes Konto, mit Knopf zum Kopieren.
- **Konten**: unter Minecraft → Einstellungen → „Konten“ Konten mit Name und Passwort anlegen und für jedes einzeln einschalten, was es darf. Es gibt 42 Rechte in sieben Gruppen, zum Beispiel „Konsole nur beim Start lesen“ oder „Spieler heilen“. Änderungen gelten sofort, ein neues Passwort meldet das Konto überall ab. Die Übersicht mit den anderen Programmen, das Herunterladen von Backups und die Konten selbst gibt es nur mit dem Hauptpasswort (Name leer lassen).

## Passwort vergessen
Das löscht nur den Panel-Zugang, nicht die Minecraft-Welt:
1. **Stacks → panel → Stop this stack**, danach unter **Containers** den Container `panel` entfernen
2. **Volumes → `panel_panel-data`** entfernen
3. **Stacks → panel → Update the stack**, dann weiter mit Schritt 5

## Sicherheit
- Der Socket-Proxy erlaubt nur die Liste aller Container, Start/Stopp/Neustart und bei `minecraft` auch Status und Logs. Löschen, Anlegen und Befehle ausführen geht nicht. Das wird bei jedem Build geprüft.
- Wer das Hauptpasswort kennt, kann alle verbundenen Dienste bedienen. Eigene Konten erreichen nur, was in `src/rights.js` zu ihren Rechten gehört, der Server prüft das bei jeder Anfrage. Die Rechte „Konsole lesen und Befehle ausführen“, „Op geben und nehmen“ und „Dateien ändern und hochladen“ sind so stark, dass man sich damit im Spiel alle anderen holen kann. Die Zugangsdaten für AdGuard Home und Nginx Proxy Manager stehen nur als Umgebungsvariablen im Stack und kommen nie in den Browser.
- Die Passwörter liegen nur als scrypt-Hash im Volume. Nach 5 Fehlversuchen ist die Anmeldung eine Minute gesperrt.
- Das Panel darf in den Ordner `data` schreiben, sonst nirgends auf dem Host. Der Reiter „Dateien“ kommt aus diesem Ordner nicht heraus und folgt keinen Verknüpfungen. Wer das Hauptpasswort kennt, kann dort aber Dateien ändern, löschen und hochladen. Beim Auspacken landet nur der Ordner `world`, Archive mit Pfaden nach außen oder Verknüpfungen in der Welt lehnt es ab.
- RCON bleibt im Docker-Netz. Wer das Hauptpasswort kennt, kann in der Konsole alles, was ein Operator kann.

## Entwickeln
Node.js 24 oder neuer, keine weiteren Pakete.

```
npm test
npm run demo
```

Der Workflow „Echter Server“ (GitHub → Actions, von Hand starten) prüft das Panel gegen ein echtes Minecraft.

Neue Texte stehen auf Deutsch im Code (`t('Text')`), die englische Fassung kommt in `public/i18n.js`. Fehlt sie, schlägt `npm test` an.

Die Demo läuft mit einem nachgebauten Server auf http://localhost:8080. Jeder Dienst ist eine Datei in `src/modules/` und wird in `src/server.js` unter `modules` eingetragen.
