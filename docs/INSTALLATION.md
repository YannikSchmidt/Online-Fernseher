# Einrichtung auf dem Fernseher

Die App ist eine Web-App. Sie liegt auf GitHub Pages und wird vom Fernseher geladen:

**https://yannikschmidt.github.io/Online-Fernseher/**

Vorher muss GitHub Pages eingeschaltet sein (siehe [README](../README.md#schnellstart)). Am besten die Adresse zuerst am PC öffnen und prüfen, ob die Sender laufen. Am PC in Deutschland sollten Das Erste und ZDF sofort Bild zeigen.

> Hinweis: GitHub Pages ist für private Repositories nur mit einem kostenpflichtigen GitHub-Konto verfügbar, und die Seite selbst ist immer öffentlich erreichbar. In der App stehen keine geheimen Daten, das ist also unkritisch.

## 1. Welches System hat der Fernseher?

Hisense-Fernseher gibt es mit zwei Betriebssystemen:

- **VIDAA** (die meisten Hisense-Geräte in Deutschland): Startseite mit dem Schriftzug „VIDAA“, App-Store „VIDAA Store“. → Abschnitt 2
- **Google TV / Android TV** (einige neuere Modelle): Startseite mit Google-Assistant und Play Store. → Abschnitt 3

Nachsehen: *Einstellungen → System → Info* bzw. *Über den Fernseher*.

## 2. Hisense mit VIDAA

VIDAA erlaubt offiziell keine eigenen Apps. Es gibt drei Wege, absteigend nach Bequemlichkeit für Oma:

### Weg A: Als eigene App auf die Startseite (empfohlen, wenn es klappt)

Dafür gibt es das Community-Projekt [trialuser/vidaa-appstore](https://github.com/trialuser/vidaa-appstore). Es nutzt eine eingebaute Installationsfunktion des VIDAA-Browsers, die nur auf der Seite `vidaahub.com` freigeschaltet ist. Ein PC im selben WLAN gibt sich dafür kurz als `vidaahub.com` aus (DNS-Umleitung).

Ihr braucht: einen PC/Laptop mit Python 3 im selben Netz wie der Fernseher, etwa 30 Minuten.

1. Projekt herunterladen und einrichten, wie in dessen README beschrieben (`pip install dnslib`, eigene IP-Adresse in `config.json` eintragen).
2. In der `index.html` des Projekts die App eintragen. Der Aufruf für unsere App lautet:
   ```js
   Hisense_installApp(
     "OnlineFernseher_debug",                                              // App-Kennung
     "Fernseher",                                                          // Name auf der Startseite
     "https://yannikschmidt.github.io/Online-Fernseher/icons/icon-400.png", // Symbol (PNG, 400×400)
     "https://yannikschmidt.github.io/Online-Fernseher/icons/icon-400.png",
     "https://yannikschmidt.github.io/Online-Fernseher/icons/icon-400.png",
     "https://yannikschmidt.github.io/Online-Fernseher/",                  // Adresse der App
     "store",
     function (status) { alert("Installation: " + status); }
   );
   ```
3. `server.py` starten.
4. Am Fernseher: *Einstellungen → Netzwerk → Netzwerkkonfiguration → IP-Einstellungen → DNS manuell* und als DNS-Server die IP des PCs eintragen.
5. Im Browser des Fernsehers `https://vidaahub.com` öffnen, die Zertifikatswarnung bestätigen und auf *Installieren* drücken.
6. DNS am Fernseher wieder auf *automatisch* stellen, Fernseher **komplett neu starten** (Netzstecker ziehen oder im Menü neu starten).
7. Die App „Fernseher“ erscheint unter *Apps*. Dort mit der Fernbedienung an die **erste Stelle** der Startleiste schieben.

Wenn das nicht klappt: Bei neueren Firmware-Versionen (z. B. VIDAA U9) hat Hisense die Installationsfunktion gesperrt. Das Projekt [ztomer/hisense_vidaa](https://github.com/ztomer/hisense_vidaa) beschreibt einen Weg über das direkte Schreiben der App-Liste. Er kann laut dessen Autor bei Fehlbedienung die Startseite beschädigen (Abhilfe dann nur Werksreset). Für Omas Fernseher empfehlen wir dann eher Weg B oder C.

**Das ist kein offizieller Weg von Hisense.** Ein Firmware-Update kann die installierte App wieder entfernen. Dann einfach erneut installieren oder auf Weg C umsteigen.

### Weg B: Im Browser des Fernsehers

1. Den Browser des Fernsehers öffnen (*Apps → Browser*).
2. Die Adresse eingeben und als Lesezeichen/Favorit speichern.
3. Falls der Browser es anbietet: Vollbild einschalten bzw. die Seite zur Startseite hinzufügen.

Nachteil: Je nach Browser sind Adressleiste oder Menüs sichtbar, und nicht jede Taste (z. B. P+/P−) kommt bei der App an. ▲▼, Ziffern und OK funktionieren in der Regel.

### Weg C: Kleiner Streaming-Stick am HDMI-Anschluss (am zuverlässigsten)

Ein Google TV Streamer, Chromecast mit Google TV oder Fire TV Stick (ca. 30–60 €) am HDMI-Eingang des Hisense-Fernsehers:

- Dort lässt sich die App dauerhaft installieren, ohne Umwege und ohne Gefahr durch Firmware-Updates.
- Über HDMI-CEC schaltet der Fernseher beim Einschalten auf den Stick, und die normale Hisense-Fernbedienung steuert die App (▲▼, OK, ZURÜCK; Ziffern je nach Modell).
- Eine Android-Hülle für die App (APK) gibt es noch nicht; bis dahin geht es über einen Browser auf dem Stick. Die Hülle ist als nächster Schritt vorgesehen.

## 3. Hisense mit Google TV / Android TV

Wie Weg C, nur ohne Stick: Eine Android-Hülle (APK) für die App kann direkt auf dem Fernseher installiert werden. Bis es sie gibt, über einen Browser aus dem Play Store (z. B. einen TV-Browser mit Vollbild-Funktion) die Adresse öffnen.

## 4. Fernseher-Einstellungen für Oma

Unabhängig vom Weg lohnt sich ein Blick in die Einstellungen:

- **Einschaltverhalten:** Bei VIDAA unter *Einstellungen → System → Einstellungen beim Einschalten* (Bezeichnung je nach Modell) prüfen, ob der Fernseher mit der zuletzt genutzten App starten kann. Sonst die App an die erste Stelle der Startleiste legen, dann reicht ein Druck auf OK.
- **Automatisches Ausschalten:** EU-Fernseher schalten sich nach 4 Stunden ohne Tastendruck ab (*Auto-Standby* / *Energiesparen*). Bei Bedarf verlängern oder abschalten.
- **Satellitenempfang:** Wer den Sat-Empfang ganz aufgibt, kann die alte Senderliste löschen, damit Oma nicht versehentlich im Sat-Modus landet.
- **Internet:** Für HD-Bild sollten dauerhaft mindestens 8–10 Mbit/s am Fernseher ankommen. LAN-Kabel ist stabiler als WLAN.

## 5. Erster Test

Nach der Einrichtung mit Oma zusammen:

1. App starten → Das Erste läuft (bzw. der zuletzt gesehene Sender).
2. ▲ und ▼ drücken → Sender wechseln, unten erscheint die Infoleiste.
3. `2` drücken → ZDF.
4. OK → Senderliste, ▲▼, OK.
5. Rote Taste → Hilfe. Die unterste Zeile notieren (Version, Player), falls später etwas nicht geht.

Falls kein Bild kommt, aber die Infoleiste erscheint: die rote Taste drücken und die Diagnose lesen. Steht dort häufig *Videofehler*, mit `?player=native` (eingebauter Player) bzw. `?player=hlsjs` an der Adresse probieren und das in der Senderliste unter `settings.playerMode` festschreiben.
