# Senderliste bearbeiten

Die Senderliste ist die Datei [`app/channels.json`](../app/channels.json). Wer sie auf GitHub ändert (Stift-Symbol → bearbeiten → *Commit changes* auf `main`), veröffentlicht sie automatisch neu. Der Fernseher holt sich die neue Liste beim nächsten Einschalten bzw. spätestens nach 6 Stunden. Am Fernseher muss niemand etwas tun.

Vor dem Speichern prüft GitHub die Liste. Ist sie fehlerhaft (z. B. ein Komma vergessen oder ein Senderplatz doppelt), wird sie **nicht** veröffentlicht, und der Fernseher behält die alte. Lokal prüfen: `npm run validate`.

## Aufbau eines Eintrags

```json
{
  "number": 1,
  "id": "daserste",
  "name": "Das Erste",
  "short": "Das Erste",
  "color": "#003a7d",
  "epg": ["DasErste.de"],
  "streams": [
    "https://daserste-live.ard-mcdn.de/daserste/live/hls/de/master.m3u8",
    "https://daserste-live.ard-mcdn.de/daserste/live/hls/int/master.m3u8"
  ]
}
```

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `number` | ja | Senderplatz (Zifferntaste). Lücken sind erlaubt, doppelte Plätze nicht |
| `name` | ja | Name in Infoleiste und Senderliste |
| `streams` | ja | Eine oder mehrere Adressen (HLS `.m3u8`). Fällt die erste aus, nimmt die App die nächste |
| `id` | empfohlen | Feste Kennung; damit merkt sich der Fernseher den letzten Sender auch, wenn sich der Platz ändert |
| `short` | nein | Text im farbigen Senderschild (kurz halten) |
| `color` | nein | Farbe des Senderschilds, `#RRGGBB` |
| `logo` | nein | Adresse eines Logos (PNG/SVG) statt des Textschilds |
| `epg` | nein | Kennung(en) für die Programmzeitschrift, siehe unten |
| `radio` | nein | `true` für Radiosender: statt Bild erscheint ein ruhiger Hintergrund mit Sendername |
| `engine` | nein | `"native"` erzwingt für diesen Sender den eingebauten Player des Fernsehers |
| `disabled` | nein | `true` blendet den Sender aus, ohne ihn zu löschen |

## Häufige Änderungen

### Omas Drittes Programm auf Platz 3

Platz 3 ist mit dem WDR vorbelegt. Für z. B. den NDR in Niedersachsen: beim WDR-Eintrag `"number": 3` auf einen freien Platz ändern (z. B. `28`) und beim NDR Niedersachsen `"number": 18` auf `3` setzen. Alle Regionalprogramme stehen bereits in der Liste (Plätze 12–27).

### Gewohnte Reihenfolge vom Satelliten

Am besten die alte Senderliste vom Fernseher abfotografieren und die Plätze übernehmen. Privatsender (RTL, SAT.1 …) gibt es nicht als freie Streams; ihre Plätze bleiben einfach leer. Tippt Oma eine leere Nummer, erscheint „Auf Platz 3 ist kein Sender“.

### Sender entfernen

Eintrag löschen oder `"disabled": true` setzen.

### Neuen Sender hinzufügen

1. Die offizielle Livestream-Adresse (`.m3u8`) besorgen. Viele Sender bieten sie auf ihrer Webseite an. Eine von der Community gepflegte Sammlung ist [iptv-org/iptv](https://github.com/iptv-org/iptv/blob/master/streams/de.m3u). Bitte nur Adressen der Sender selbst verwenden, keine fremden Weiterverbreitungen.
2. Eintrag mit freier `number` anlegen.
3. Für die Programmanzeige: passende Zeile aus der [MagentaTV-Senderliste des EPG-Grabbers](https://github.com/iptv-org/epg/blob/master/sites/web.magentatv.de/web.magentatv.de.channels.xml) in [`tools/epg/channels.xml`](../tools/epg/channels.xml) kopieren, eine eigene `xmltv_id` vergeben (z. B. `ONE.de`) und dieselbe Kennung im Sender unter `"epg"` eintragen.

`http://`-Adressen funktionieren nicht, weil die App über `https://` läuft und der Browser unverschlüsselte Streams dann blockiert.

### Stream-Adresse kaputt

Sender wechseln gelegentlich ihre Adressen. Erkennbar an der Stream-Prüfung im Lauf *Fernseher veröffentlichen* (Status `FEHLT`) oder an der Meldung „… ist gerade nicht erreichbar“, die auch nach Minuten nicht verschwindet. Neue Adresse suchen (siehe oben) und ersetzen bzw. als erste Adresse vor die alte setzen.

## Einstellungen

Am Anfang der Datei unter `settings`:

| Einstellung | Standard | Bedeutung |
|---|---|---|
| `playerMode` | `"auto"` | `"auto"` (hls.js, wenn möglich), `"native"` (eingebauter Player) oder `"hlsjs"` |
| `infoBarSeconds` | `6` | Wie lange die Infoleiste nach dem Umschalten sichtbar bleibt |
| `zapDelayMs` | `450` | Wartezeit beim schnellen Durchschalten, bevor geladen wird |
| `digitTimeoutMs` | `2200` | Wartezeit nach der letzten Ziffer bei der Direktwahl |
| `listAutoCloseSeconds` | `40` | Senderliste schließt sich nach dieser Zeit ohne Tastendruck |
| `backIsLastChannel` | `true` | ZURÜCK springt zum vorherigen Sender |
| `epgUrl` | `"epg/epg.json"` | Adresse der Programmdaten |

## Mehrere Listen

Weitere Listen können z. B. unter `app/listen/oma.json` liegen und werden mit `?liste=listen/oma.json` an der App-Adresse ausgewählt. Auch M3U-Playlisten sind möglich (`?liste=https://…/liste.m3u`); dabei werden `tvg-chno` (Platz), `tvg-id` (EPG) und `tvg-logo` ausgewertet.
