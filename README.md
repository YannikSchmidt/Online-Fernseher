# Online-Fernseher

Eine Fernseh-App für Hisense-Fernseher (VIDAA) und andere Smart-TVs. Sie bündelt alle frei und legal empfangbaren Live-Sender aus dem Internet in **einer** App und bedient sich wie Satellitenfernsehen: einschalten, Bild läuft, mit ▲▼ oder den Zifferntasten umschalten. Gebaut für Menschen, die keine Menüs, Mediatheken und Logins wollen. In unserem Fall für Oma.

<p align="center"><img src="docs/bilder/infoleiste.png" width="720" alt="Infoleiste der App mit Senderplatz, Sendung, Fortschritt und nächster Sendung"></p>

## Was die App kann

| Wie beim Satelliten-Receiver | So ist es umgesetzt |
|---|---|
| Einschalten → sofort Fernsehen | Startet ohne Menü direkt mit dem zuletzt gesehenen Sender |
| Programmplätze 1, 2, 3 … | Feste Senderplätze, frei belegbar (z. B. genau wie bisher am Satelliten). Lücken sind erlaubt |
| ▲ ▼ / P+ P− | Umschalten; beim schnellen Durchschalten wird erst der Zielsender geladen |
| Zifferntasten | Direktwahl (z. B. `1` `2` → Platz 12), mit Ziffernanzeige |
| OK → Senderliste | Große Liste mit laufender Sendung und Fortschritt, rechts die Programmvorschau |
| Info-Leiste | Senderplatz, Name, Uhrzeit, „Jetzt“ mit Restzeit, „Danach“ |
| ZURÜCK | Springt zum vorherigen Sender (verlässt die App nicht) |
| Untertitel | Gelbe Taste schaltet Untertitel an/aus (wenn der Sender welche liefert) |
| Hilfe | Rote Taste: Tastenerklärung in großer Schrift, darunter Diagnose für die Fernwartung |
| Kein Rauschen, kein „Kein Signal“ | Störungen behebt die App selbst: Wächter bei stehendem Bild, Ersatz-Adressen, zweiter Player, Wiederholung ohne aufzugeben. Verständliche Meldungen statt Fehlercodes |

Dazu kommen:
- **Fernwartung über GitHub.** Senderliste und Programmdaten liegen auf GitHub Pages. Ändert die Familie die Senderliste, kommt das von selbst auf Omas Fernseher. Am Gerät muss niemand etwas tun.
- **Programmzeitschrift (EPG).** Eine GitHub Action holt alle 6 Stunden die Programmdaten der nächsten 2 Tage.
- **Für alte Fernseher-Browser gebaut.** Der App-Code ist reines ES5 ohne Build-Schritt; ein Test stellt das sicher.
- **Normale Tonspur.** Audiodeskription wird nie automatisch gewählt.

<p align="center"><img src="docs/bilder/senderliste.png" width="720" alt="Senderliste mit laufenden Sendungen und Programmvorschau"></p>

## Sender

Die mitgelieferte Liste [`app/channels.json`](app/channels.json) enthält 31 Sender, ausschließlich mit den offiziellen Livestreams der Sender selbst:

Das Erste · ZDF · WDR · arte · 3sat · phoenix · ZDFneo · ZDFinfo · tagesschau24 · ARD alpha · KiKA · alle Dritten Programme (BR, hr, MDR, NDR, Radio Bremen, rbb, SR, SWR, WDR in allen Regionalfassungen) · QVC · QVC Zwei · HSE · Bibel TV

> **Wichtig zu den Privatsendern:** RTL, SAT.1, ProSieben, VOX, kabel eins, RTL ZWEI usw. gibt es **nicht** als freie Livestreams. Deshalb sind sie nicht enthalten. Dafür braucht es eine eigene App des Anbieters, z. B. Joyn (kostenlos mit Werbung: ProSieben, SAT.1, kabel eins …), RTL+ (Abo) oder einen Komplettanbieter wie waipu.tv oder Zattoo (Abo, alle Sender in einer App). Für diese Sender gibt es auch Apps auf Hisense-Fernsehern.

Die öffentlich-rechtlichen Streams sind meist nur in Deutschland empfangbar (Geo-Sperre). Hinter einem ausländischen VPN funktionieren sie nicht.

## Schnellstart

1. **GitHub Pages einschalten:** Repository → *Settings* → *Pages* → *Source: GitHub Actions*. Danach den Ablauf *Fernseher veröffentlichen* einmal starten (*Actions* → *Run workflow*) bzw. auf `main` pushen.
   Die App ist dann erreichbar unter **https://yannikschmidt.github.io/Online-Fernseher/**
2. **Senderliste anpassen:** Platz 3 ist als Platzhalter mit dem WDR belegt; tragt dort Omas Drittes Programm ein und bringt die Reihenfolge in die gewohnte Satelliten-Sortierung. Siehe [docs/SENDERLISTE.md](docs/SENDERLISTE.md).
3. **Auf dem Fernseher einrichten:** [docs/INSTALLATION.md](docs/INSTALLATION.md)
4. **Anleitung für Oma ausdrucken:** `https://yannikschmidt.github.io/Online-Fernseher/anleitung.html` im Browser öffnen und drucken. Große Schrift, eine Seite.

Am PC ausprobieren: Adresse im Browser öffnen und mit der Tastatur bedienen (Pfeiltasten, Ziffern, Enter = OK, Rücktaste = ZURÜCK, `r`/`y` = rote/gelbe Taste, `i` = Info, Bild↑/Bild↓ = P+/P−).

## Adress-Parameter

| Parameter | Bedeutung | Beispiel |
|---|---|---|
| `liste` | andere Senderliste (JSON oder M3U) | `?liste=listen/oma.json` |
| `sender` | mit diesem Senderplatz starten | `?sender=2` |
| `player` | Abspielverfahren erzwingen: `native` (eingebauter Player des Fernsehers) oder `hlsjs` | `?player=native` |

So können mehrere Haushalte eigene Listen bekommen, z. B. `…/Online-Fernseher/?liste=listen/oma.json`.

## Fernwartung und Fehlersuche

- **Rote Taste** auf der Fernbedienung zeigt unten eine Diagnosezeile: Version, Stand der Senderliste und Programmdaten, Zustand, verwendeter Player, letzte Störung, Internet. Am Telefon vorlesen lassen genügt meist.
- **Grüne Taste auf der Hilfe-Seite** lädt die App komplett neu.
- **Neuer App-Code kommt von selbst an.** Beim Veröffentlichen schreibt GitHub eine Versionskennung (`version.json`). Der Fernseher prüft sie alle 30 Minuten und lädt eine neue Version unbemerkt nach: nachts zwischen 3 und 5 Uhr (wenn seit einer halben Stunde keine Taste gedrückt wurde) oder wenn die App aus dem Hintergrund zurückkommt. Nur wenn GitHub gerade erreichbar ist, damit nie eine Fehlerseite stehen bleibt. Die Diagnosezeile zeigt die Kennung, z. B. `Version 1.1.0 (3f2a9c1)`.
- Bei jedem Lauf von *Fernseher veröffentlichen* prüft GitHub alle Stream-Adressen (Tabelle in der Zusammenfassung des Laufs). `GEO` (HTTP 403) ist dabei normal: GitHub prüft aus dem Ausland. Kritisch ist `FEHLT` (404): Diese Adresse gibt es nicht mehr und sie muss in der Senderliste ersetzt werden.
- Lokal: `npm run check-streams` (aus Deutschland ausgeführt aussagekräftiger).

## Aufbau

```
app/                      ← wird 1:1 auf GitHub Pages veröffentlicht
  index.html, css/app.css
  js/util.js              Hilfsfunktionen (Laden, Speichern, Zeitformat)
  js/keys.js              Fernbedienungstasten (VIDAA, HbbTV, Tizen, webOS, Android, PC)
  js/channels.js          Senderliste laden (JSON/M3U), Zwischenspeicher auf dem Gerät
  js/epg.js               Programmzeitschrift
  js/player.js            Wiedergabe (hls.js oder eingebauter Player) mit Störungsbehebung
  js/ui.js                Infoleiste, Senderliste, Hinweise, Hilfe
  js/app.js               Steuerung: Tasten → Aktionen
  vendor/hls.min.js       hls.js 1.6.19 (Apache-2.0)
  channels.json           Senderliste
  epg/epg.json            Programmdaten (von der GitHub Action erzeugt)
  anleitung.html          Druckbare Anleitung für Oma
tools/
  build-epg.js            XMLTV → kompakte epg.json
  epg/channels.xml        Senderzuordnung für den EPG-Grabber (iptv-org/epg, Quelle MagentaTV)
  check-streams.js        prüft alle Stream-Adressen
  validate-channels.js    prüft die Senderliste auf Fehler
tests/                    Unit-Tests + Browser-Tests mit echten HLS-Teststreams
.github/workflows/
  deploy.yml              Veröffentlichen + Programmdaten alle 6 Stunden
  tests.yml               Tests bei jedem Push
```

## Entwicklung

```bash
npm install          # nur acorn für den ES5-Test
npm run test:unit    # schnelle Tests
npm test             # alle Tests (braucht Playwright mit Chromium und ffmpeg)
npm start            # App lokal unter http://localhost:8080
```

## Lizenz

Für den eigenen Code ist noch keine Lizenz festgelegt. hls.js steht unter Apache-2.0 (siehe `app/vendor/hls.js-LICENSE.txt`). Die Streams gehören den jeweiligen Sendern; die App spielt nur deren öffentlich angebotene Livestreams ab und ist für die private Nutzung gedacht.
