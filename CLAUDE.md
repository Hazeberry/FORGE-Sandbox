# FORGE-Sandbox: Hinweise für Claude

FORGE 5 ist ein lokaler Code-Arbeitsraum für **eigenen** HTML/CSS/JS-Code in einer einzigen Datei: CodeMirror 6, ohne Server, API-Key oder CDN. Es ist keine Sicherheitsumgebung für fremden Code. Was dicht ist und was nicht, steht gemessen in `README.md`; dort nichts ohne neue Messung ändern.

Live: https://hazeberry.github.io/FORGE-Sandbox/ · Die laufende Version steht oben in der App, die Build-Kennung unter „Hilfe“.

FORGE 5 ist ein Neubau. Acorn, Loop-Guard, Watchdog und KI-Analyse gab es nur bis v4.4; Reviews und PRs bis #9 beziehen sich auf den alten Code.

## Arbeitsweise

- Auf Deutsch und verständlich antworten.
- Auf einem Arbeits-Branch entwickeln, nie direkt auf `main`. PRs nur nach ausdrücklichem Ja öffnen oder mergen, Merge erst bei grüner CI.
- Befunde aus Reviews zuerst nachstellen, dann beheben. Neue Tests müssen auf dem alten Stand scheitern.
- Ein Merge auf `main` veröffentlicht automatisch über GitHub Pages. Browser zeigen danach bis zu 10 Minuten die alte Seite.

## Dateien

| Datei | Zweck |
|---|---|
| `app.js` | Gesamte App-Logik (Quelle) |
| `template.html` | HTML, CSS, Dialoge, äußere CSP (Quelle) |
| `build.mjs` | Baut `dist/FORGE-5.html`, setzt Version und Build-Kennung ein |
| `index.html` | **Erzeugt, nie von Hand ändern.** Muss Byte für Byte dem Build entsprechen, die CI prüft das |
| `SHA256.txt` | Prüfsumme von `index.html`, steht zusätzlich in `README.md` |
| `build-test.mjs` | Beschädigt die Vorlage absichtlich, der Build muss abbrechen (Teil von `npm test`) |
| `test.mjs` | Browser-Prüfungen |
| `known-limits.mjs` | Netzwerk-Grenzen über HTTP, TCP, UDP und DNS, jeweils mit Kontrolle ohne Sperren |
| `security-test.mjs` | Nur Beobachtung, kann nicht rot werden |
| `legacy/` | Selbsttest von v4.4, nur zur Dokumentation |

In `app.js`: `run()` startet, `bridge()` läuft im iframe und wird als Text eingesetzt (darf nichts von außen benutzen); darin macht `tap()` die Konsole und `locator()` die Fehlerstellen, beide auch im Worker. `show()` und `state()` machen die Statusanzeige, `ping()` erkennt Hänger, `inspect()` und `quiet()` gehören zum HTML-Modus, `save()`, `remember()` und `thin()` zu Speicher und Verlauf, `arrived()` und `revoke()` zur DOM-Freigabe, `keepKind()` merkt sich den Worker-Modus zum gespeicherten Code.

## Bauen und testen

```bash
npm ci --ignore-scripts
npm run build && cmp dist/FORGE-5.html index.html && sha256sum -c SHA256.txt
npm test               # Build- und Browser-Prüfungen, knapp 2 Minuten
npm run test:limits    # Netzwerk-Grenzen, knapp 1 Minute
npm run test:security
```

Die Tests brauchen das vollständige Chromium. Lädt Playwright es nicht selbst (`npx playwright install chromium`), den Pfad angeben. In Claude-Umgebungen meist:

```bash
export CHROMIUM_PATH=$(find /opt/pw-browsers -maxdepth 3 -name chrome -type f | head -1)
```

`npm test` überschreibt `test-results.json`. Das ist eine Momentaufnahme und darf mit eingecheckt werden.

## Neue Version

Nötig, sobald sich `app.js` oder `template.html` ändert:

```bash
npm version X.Y.Z --no-git-tag-version
OLD=$(cut -d' ' -f1 SHA256.txt)
npm run build && cp dist/FORGE-5.html index.html && sha256sum index.html > SHA256.txt
sed -i "s/$OLD/$(cut -d' ' -f1 SHA256.txt)/" README.md
```

## Nicht versehentlich zurückdrehen

- **Vollständiges Chromium, nie `headless_shell`.** Die abgespeckte Variante trennt die Vorschau nicht in einen eigenen Prozess und kennt kein Prerendering. Das hat schon falsche Ergebnisse geliefert, in beide Richtungen.
- **Kein `DOMParser` im Editor-Tab.** `inspect()` und `quiet()` arbeiten mit Regex, deren Aufwand nur linear wachsen darf. Eine kleine Änderung kann den Editor minutenlang einfrieren; `test.mjs` misst das.
- **Der HTML-Modus entfernt `<link>`, `<frame>` und iframe-Inhalte** vor der Vorschau. Die CSP allein reicht nicht: Chromium macht vorher schon DNS-Abfrage und TCP-Verbindung.
- **Kontrolle ohne Sperren** in `known-limits.mjs`: Kommt eine Probe auch dort nicht an, heißt sie „nicht aussagekräftig“, nicht „dicht“.
- **Nichts startet automatisch**, auch kein gespeicherter Code. Der DOM-Modus braucht eine Bestätigung.
- **Die DOM-Freigabe verfällt ab 20 Zeichen am Stück.** Gemessen wird die Menge, nicht das Ereignis: Eine Liste wie „paste“ und „drop“ übersieht Handytastaturen, Ersetzen, Wiederholen und Dateien, die erst bei offener Rückfrage fertig gelesen sind. Darum schließt `revoke()` auch die Rückfrage.
- **Ein Tab ohne eigene Änderung speichert nicht.** Sonst überschreibt ein alter Tab den neueren Stand eines anderen.
- **Fehlerstellen lieber weglassen als raten.** `locator()` in `bridge()` nimmt zuerst den Stacktrace, weil `event.lineno` bei `JSON.parse` eine Zeile im JSON-Text meint. Die 1000 Leerzeilen im Vorspann trennen zur Laufzeit eingefügte Skripte vom Nutzercode.
- **Was `bridge()` später braucht, beim Start holen,** nie erst bei Bedarf über den Namen (`location`, `parent`, `self`, `Set`). Eine gleichnamige Variable im Nutzercode ließ sonst Fehlermeldungen verschwinden, verhinderte den Start im Worker oder meldete „Reagiert nicht“, obwohl alles lief.
- **Die Vorschau reicht nie Dateien oder Code an den Editor weiter.** Nutzercode kann jede Meldung fälschen und könnte so den eigenen Code ersetzen. `guard` in `bridge()` lehnt gezogene Dateien deshalb nur ab, und auch das erst, wenn die Seite sie nicht selbst annimmt.
- **`console.clear` bleibt ohne Wirkung,** sonst könnte Code Meldungen von FORGE löschen.
- **Den DOM-Modus nicht über das Neuladen hinweg merken.** Er soll jedes Mal eine bewusste Entscheidung sein.
- **Der Statuspunkt pulsiert nur, wenn die Vorschau wirklich antwortet.**
- WebRTC im Vorspann der DOM-Vorschau zu entfernen schließt die Lücke nicht: Ein iframe mit `srcdoc` umgeht es.

## Offen

Derzeit ist kein Punkt offen. Grenzen, die so bleiben, stehen in `README.md`.

Nicht getestet: Firefox, Safari, echte Handys. Neue Punkte hier eintragen, erledigte streichen.
