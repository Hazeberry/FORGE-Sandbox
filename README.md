# FORGE 5 – lokaler Code-Arbeitsraum

Ein Editor mit Live-Vorschau für **eigenen** HTML-, CSS- und JavaScript-Code. Alles steckt in einer einzigen Datei (`index.html`, ca. 547 KB, CodeMirror 6 eingebettet). Es gibt keinen Server, keinen API-Key und kein CDN. Gespeichert wird nur im Browser.

Live: https://hazeberry.github.io/FORGE-Sandbox/

> **Kurz und ehrlich:** FORGE ist ein Arbeitsraum für Code, dem du vertraust. Es ist **keine** Sicherheitsumgebung für fremden oder bösartigen Code. Im Modus „HTML + JavaScript“ gibt es mehrere bekannte Wege, auf denen Code trotz Sperren Daten ins Netz schicken kann (siehe „Bekannte Grenzen“). Wer unbekannten Code prüfen will, braucht eine VM oder einen eigenen Browser ohne Netzwerk.

## Betriebsarten

| Modus | Wofür | Was gesperrt ist | Was trotzdem möglich ist |
|---|---|---|---|
| **HTML ohne JavaScript** (Standard) | HTML/CSS ansehen | Skripte, Event-Handler, Formulare, Popups, eingebettete Rahmen, `<link>` | Ein Klick auf einen externen Link baut eine Verbindung zum Ziel auf, bevor er blockiert wird |
| **JavaScript im Worker** | Berechnungen, Konsolentests | DOM, Speicher, Netzwerk (fetch, XHR, WebSocket, WebRTC) | Rechenlast; nach 5 s wird der Lauf beendet |
| **HTML + JavaScript** | eigene interaktive Seiten | externe Ressourcen, fetch, eval, Zugriff auf Editor und Speicher | WebRTC, `prerender`, iframes und Navigation erreichen das Netz; eine Endlosschleife kann den Tab blockieren |

Es startet nie etwas automatisch, auch kein gespeicherter Code. Der DOM-Modus verlangt eine ausdrückliche Bestätigung; sie wird nach „Öffnen“, nach dem Wiederherstellen aus dem Verlauf und nach einem Moduswechsel erneut abgefragt. Dasselbe gilt, sobald 20 oder mehr Zeichen am Stück in den Editor kommen, egal ob durch Einfügen, Hineinziehen, Ersetzen oder Wiederholen. Ist die Rückfrage dann gerade offen, schließt sie sich, denn sie galt dem alten Code. Tippen, Einrücken und das Verschieben oder Verdoppeln von Zeilen lösen keine Frage aus, eigene längere Stücke beim Einfügen schon. **Das ist eine Erinnerung, kein Schutz:** Fremder Code in Stücken unter 20 Zeichen läuft ohne neue Rückfrage. Gemessen am 29.12.2026 in Chromium, Handytastaturen nur simuliert. Ein Moduswechsel stoppt den laufenden Code.

## Statusanzeige

Über der Vorschau steht, was gerade passiert. Der Punkt pulsiert nur, solange wirklich etwas läuft.

| Anzeige | Bedeutung |
|---|---|
| `datei.html geladen · Start drücken` | Datei ist im Editor, die alte Vorschau wurde entfernt, ausgeführt wurde nichts. `.js`-Dateien schalten auf den Worker-Modus um, und dabei bleibt es auch nach dem Neuladen. |
| `Angezeigt · JavaScript ist aus` | Statischer Modus; die Seite enthält Skripte, die hier nicht laufen. |
| `Läuft` | DOM: Die Vorschau antwortet auf Anfragen des Editors. Worker: Hauptteil oder Timer sind noch offen. |
| `Fertig` / `Beendet · Fehler` | Worker: Hauptteil durchgelaufen, keine Timer offen. Andere asynchrone Arbeit (z. B. `crypto.subtle`) erkennt die Anzeige nicht; sie läuft bis zum Zeitlimit weiter. |
| `3 Ressourcen blockiert` | Externe Inhalte wurden gesperrt; die ersten zehn stehen in der Konsole. Im statischen Modus ist das eine Suche im Quelltext, die etwas übersehen kann. |
| `Link nach außen blockiert` | Ein Klick wollte die Vorschau verlassen. Start lädt sie neu. |
| `Reagiert nicht · Stop drücken` | Die DOM-Vorschau antwortet seit 2 Sekunden nicht, meist wegen einer Endlosschleife. |

## Bekannte Grenzen

Die Netzwerk-Punkte wurden am 24.12.2026 im vollständigen Chromium 159 gemessen, die übrigen am 01.11.2026 in Headless-Chromium 153.0.8010.12, soweit nicht anders angegeben.

**Netzwerk**
- **Offen im DOM-Modus** (Code mit JavaScript kann so Daten hinausschicken):
  - `<link rel="prerender">` umgeht die CSP. Das Ziel bekommt die vollständige Anfrage samt Parametern.
  - WebRTC sendet UDP-Pakete an einen frei wählbaren Host und fragt dessen Namen per DNS ab. Daten im Hostnamen verlassen so den Rechner.
  - Gesperrte iframes und Navigationen (`location.href`, angeklickte Links): Die CSP verhindert die HTTP-Anfrage. Chromium hat den Hostnamen dann aber schon per DNS abgefragt und eine TCP-Verbindung aufgebaut. Auch darüber lassen sich Daten im Hostnamen hinausschicken.
- **Im statischen Modus** war ohne Klick kein Weg nach draußen messbar, weder per HTTP noch per TCP oder DNS. Die CSP allein reicht dafür nicht; deshalb entfernt FORGE hier `<link>`, `<frame>` und den Inhalt jedes `<iframe>`, bevor die Vorschau entsteht. Eingebettete Rahmen bleiben also leer, auch solche mit `srcdoc`. Offen bleibt der Klick auf einen externen Link: DNS und TCP zum Ziel, aber keine HTTP-Anfrage.
- **Dicht mit Gegenprobe:** Bilder, Stylesheets, `@import`/`url()`/`@font-face`, object/embed, video/audio, Meta-Refresh, prefetch/preload/modulepreload, Skripte, fetch, XHR, sendBeacon, WebSocket, EventSource, dynamischer Import, Formulare und `window.open`; im Worker fetch, XHR und `importScripts`. Gegenprobe heißt: Ohne Sperren kommt dieselbe Probe an.
- **Nicht nachweisbar:** `preconnect`, `dns-prefetch`, speculationrules und Worker mit fremder URL. Hier kam auch ohne Sperren nichts an, der Test beweist also nichts.
- Alle Netzwerk-Tests brauchen das vollständige Chromium. Playwrights abgespeckte `headless_shell` kennt kein Prerendering; ein „dicht“ dort sagt nichts über echte Browser aus.
- `known-limits.mjs` misst HTTP, TCP, UDP und DNS gegen lokale Lauscher und das Chromium-Netzlog, jeweils mit einer Kontrolle ohne Sperren. Ein Treffer, der hier nicht als offen steht, lässt den Test fehlschlagen. `security-test.mjs` beobachtet nur HTTPS-Anfragen über Playwright-Routing und hat keine Pass/Fail-Bedingung.

**Stabilität**
- Eine Endlosschleife im DOM-Modus kann den ganzen Tab blockieren. Das hängt vom Browser ab: Im vollständigen Desktop-Chromium (gemessen am 24.12.2026) lief die Vorschau in einem eigenen Prozess, der Editor blieb bedienbar und „Stop“ griff sofort. Ohne diese Site-Isolation hing der ganze Tab, etwa in Playwrights `headless_shell`; dann helfen weder „Stop“ noch die Statusanzeige. Handys und andere Browser sind nicht getestet.
- Der Worker hat ein festes Zeitlimit von 5 Sekunden (Wanduhr), aber keine Speicherobergrenze. Das Limit beendet auch Skripte mit längeren Timern.
- Die Konsole ist vom Nutzercode beeinflussbar und kein Prüfprotokoll. Die Ausgabe ist auf 50 Nachrichten pro Sekunde, 4.000 Zeichen pro Nachricht und 200 sichtbare Nachrichten begrenzt; ausgelassene Nachrichten werden gezählt und gemeldet. Dasselbe gilt für die Statusanzeige: Code in der Vorschau kann sie fälschen.

**Konsole**
- Fehlermeldungen nennen Zeile und Spalte im Editor, auch bei Promises und bei Fehlern, die der Code selbst mit `console.error(e)` ausgibt. Lässt sich die Stelle nicht sicher zuordnen, steht keine Zeile da. Bei Skripten, die der Code erst zur Laufzeit einfügt, erscheint höchstens die Zeile, die sie einfügt. Bei Handlern im Attribut (`onclick="…"`) steht „in onclick, bei Zeile 5“; gemeint ist die Zeile, in der das Tag endet. Die Angaben beziehen sich auf den Code beim Start. Gemessen in Chromium.
- In drei seltenen Fällen kann die Zeile falsch sein: wenn ein zur Laufzeit eingefügtes Skript mit mehr als etwa 1.000 Zeilen einen Text statt eines `Error` wirft, wenn der Code das unsichtbare Zeichen U+2028 oder U+2029 enthält (Chromium zählt es als Zeilenumbruch, der Editor nicht) und bei Handlern im Attribut, die über `innerHTML` entstehen.
- Objekte und Listen stehen in JSON-Schreibweise da, ohne Klassennamen und höchstens 100 Ebenen tief. Was JSON nicht kennt, erscheint ähnlich wie im Browser: `undefined`, `NaN`, BigInt, Funktionen, Map und Set mit Inhalt, HTML-Elemente als öffnendes Tag. Hinweise von FORGE stehen in eckigen Klammern, etwa `[Kreisbezug]` oder `[Nicht lesbar]`. Zu lange Ausgaben enden mit „…“. Platzhalter wie `%s` und `%d` werden eingesetzt, Farben (`%c`) fallen weg.
- `console.table` erscheint als Tabelle aus Text, mit höchstens 20 Spalten, 40 Zeichen pro Zelle und so vielen Zeilen, wie in eine Nachricht passen. Was fehlt, steht darunter.
- `console.clear` hat bewusst keine Wirkung, sonst könnte Code Meldungen von FORGE löschen. Dafür gibt es „Leeren“. `console.trace` nennt nur die Zeile, nicht die ganze Aufrufkette.
- `alert`, `confirm` und `prompt` öffnen keinen Dialog. Ihr Text erscheint in der Konsole; `confirm` liefert `false`, `prompt` liefert `null`.

**Speicher**
- Dokument und Verlauf liegen unverschlüsselt in `localStorage` (Schlüssel `forge5-document`, `forge5-mode`, `forge5-history`): bis 1 Mio. Zeichen pro Dokument, bis 20 Schnappschüsse, insgesamt ca. 3 Mio. Zeichen.
- Beim Tippen entsteht höchstens ein Schnappschuss pro Minute. Sind es mehr als 20, wird ausgedünnt: jüngere Stände bleiben dichter, ältere weiter auseinander. Vor einem Überschreiben gesicherte Stände (im Verlauf „gesichert“) gehen zuletzt. „Verlauf leeren“ löscht alle Schnappschüsse, nicht das Dokument.
- Zum gespeicherten Code und zu jeder Fassung im Verlauf merkt sich FORGE, ob es JavaScript für den Worker ist. Der DOM-Modus wird nicht gemerkt; nach dem Neuladen steht stattdessen der statische Modus da. Fassungen von vor v5.5.0 tragen die Angabe nicht, bei ihnen bleibt der gerade gewählte Modus.
- Ist der Browserspeicher voll, verlangt „Öffnen“ einen Export des aktuellen Stands und geht danach.
- Sind mehrere Tabs offen, gewinnt der Tab, in dem zuletzt geändert wurde. Ein Tab ohne eigene Änderung schreibt nichts. Überschreibt ein Tab einen fremden Stand, landet dieser vorher im Verlauf.
- **Auf GitHub Pages teilt sich FORGE die Origin `hazeberry.github.io` mit allen anderen Seiten desselben Kontos.** Diese Seiten können den gespeicherten Code lesen. Das steht auch in der „Hilfe“. Bei eigener (Sub-)Domain wäre das getrennt.
- Bei voller Browserablage erscheint eine Fehlermeldung. Der Export ist die zusätzliche Sicherung.

**Hosting**
- GitHub Pages erlaubt keine eigenen HTTP-Header. Die CSP steht deshalb im `<meta>`-Tag. `frame-ancestors` lässt sich so nicht setzen, die Seite kann daher von fremden Seiten eingebettet werden.

**Was nicht getestet wurde:** Firefox, Safari, echte Mobilgeräte, andere Chromium-Versionen, GPU-/Speicherlast.

## Empfehlung nach Risiko

| Situation | Empfehlung |
|---|---|
| Eigener Code, eigene Seiten | Alle Modi sind in Ordnung. |
| Fremder Code ohne DOM | Nur der Worker-Modus. |
| Fremdes HTML ansehen | Statischer Modus, ohne Links anzuklicken. Gemessen ist das nur in Chromium; wer sicher gehen will, nimmt einen Browser ohne Netz. |
| Fremdes HTML mit JavaScript, Schadcode, vertrauliche Daten | **Nicht in FORGE.** VM oder isolierter Browser ohne Netzwerk verwenden. |

Keine Zugangsdaten, Schlüssel oder vertraulichen Inhalte in den Editor einfügen, wenn du unsicher bist, welcher Code später läuft.

## Hinweis zu älteren Versionen

FORGE 4.4 enthielt eine optionale KI-Analyse mit Anthropic-API-Key. Diese Funktion gibt es in FORGE 5 **nicht mehr**. Ein damals gespeicherter Key (`forge_api_key`) bleibt aber im Browser stehen, FORGE 5 nutzt ihn nicht und löscht ihn nicht von selbst. Liegt er noch da, steht das oben in der „Hilfe“, samt Knopf zum Löschen; der Key selbst wird nicht angezeigt. Das Löschen entfernt ihn nur aus diesem Browser, deshalb sollte er zusätzlich in der Anthropic-Konsole widerrufen werden. Ein altes Dokument liegt ebenfalls noch im Browser (Schlüssel `forge_v3_code`), FORGE 5 zeigt es nicht an. Es lässt sich dort über die Entwicklerwerkzeuge herauskopieren.

## Editor

CodeMirror 6, lokal gebündelt: Syntaxfarben, Zeilennummern, Faltung, Klammermarkierung, Einrückung, Undo/Redo, Suchen/Ersetzen (inkl. Regex). Strg/⌘+Enter startet, Strg/⌘+F sucht. Escape, dann Tab verlässt den Editor. Schriftgröße, Zeilenumbruch, Vollbild (gleiche Vorschau, gleicher Zustand), mobile Einzelansichten, Import/Export.

Escape verlässt das Vollbild, auch wenn der Fokus in der Vorschau liegt. Hat die eigene Seite gerade einen Dialog offen oder nutzt sie die Taste selbst, geht das vor. Im statischen Modus kommt Escape aus der Vorschau nicht an, weil dort kein Skript läuft; „Verkleinern“ geht immer.

Dateien lassen sich hineinziehen: Auf dem Text werden sie an der Stelle eingefügt, daneben (Leiste, Vorschau, Konsole) wie über „Öffnen“ geladen. Der bisherige Stand liegt dann im Verlauf. Zwei Ausnahmen:
- Im DOM-Modus gehört die Vorschau der eigenen Seite. Sie bekommt die Datei, wenn sie sie annimmt, sonst passiert nichts.
- Im statischen Modus zeigt der Browser die Datei in einem neuen Tab, wenn der Mauszeiger von außen direkt in die Vorschau gerät, ohne vorher einen anderen Teil von FORGE zu berühren.

Gemessen am 29.12.2026 in Chromium, das Ziehen nur simuliert.

## Selbst bauen und prüfen

```
npm ci --ignore-scripts
npm run build           # erzeugt dist/FORGE-5.html
npm test                # Funktions-, Isolations- und Bedienprüfungen; Exit-Code 1 bei Fehlern
npm run test:security   # ergänzende Beobachtungen
npm run test:limits     # Netzwerk-Grenzen, siehe oben
```

Oben in der App steht die Version, z. B. `v5.5.2`, unter „Hilfe“ (und auf breiten Bildschirmen auch oben) zusätzlich die Build-Kennung. Die Versionsnummer kommt aus `package.json`; fehlt in `template.html` ein Platzhalter, bricht der Build ab. Die Kennung wird beim Bauen aus dem Inhalt berechnet und ändert sich mit jeder Änderung von selbst. So lässt sich erkennen, welcher Stand auf der Live-Seite wirklich läuft.

`index.html` in diesem Repository ist byte-identisch mit dem Build. Der erwartete Hash steht in `SHA256.txt`:

```
SHA256: f1b7eac97059793db2843a4350e9748716374fc0a4a307d73230eb63bcaf9606
```

Die Tests brauchen einen Chromium-Browser. Standardmäßig nutzt Playwright seinen eigenen (`npx playwright install chromium`); mit `CHROMIUM_PATH=/pfad/zu/chrome` lässt sich ein anderer angeben. Alle Tests brauchen das vollständige Chromium, `headless_shell` reicht nicht (siehe „Netzwerk“ und „Stabilität“). Eine GitHub-Actions-Pipeline (`.github/workflows/ci.yml`) baut bei jedem Push und Pull Request neu, vergleicht den Hash und führt alle Tests aus. Die Tests laufen nur in Chromium; für andere Browser gibt es keinen Nachweis. Die mitgelieferten Ergebnisdateien sind Momentaufnahmen und keine Bürgschaft für den aktuellen Stand: `test-results.json` stammt vom 29.12.2026, `security-results.json` von einem früheren Lauf in Chromium 153.0.8010.0.

`legacy/` enthält die Selbsttest-Seite der Version 4.4 (Loop-Guard). Sie passt nicht zu FORGE 5 und bleibt nur zur Dokumentation.

Lizenzen der gebündelten Bibliotheken: `THIRD-PARTY-LICENSES.txt`. Projektlizenz: `LICENSE` (MIT).
