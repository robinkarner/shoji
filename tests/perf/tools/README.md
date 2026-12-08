# Messwerkzeuge (tests/perf/tools)

Stand: 2026-10-30 (ergänzt mit der Sammelrunde „schluss“ von Los U: `messen.cjs` im Kalender über die Taste I; mit `r12fs/fs10-pinnwand`: `pinnwand.cjs` mit `pan-vorschau`, `dokumente.cjs` mit `SZENARIEN=neubau`; mit `r12fs/fs9-leser`: `messen.cjs` mit `SCENARIO=dokument` misst auch „Editor & Dateien“ und die Zeit bis zum ersten Text; mit `r12fs/fs3-ziehen-kalender`: `ziehen.cjs` mit `SZENARIEN=kalender-ablage`; mit `r12fs/fs2-board-ziehen`: `ziehen.cjs` mit `SZENARIEN=faecher`; mit `r12fs/fs1-hell`: `reiter.cjs` mit `LEISTE=offen`, `messen.cjs` mit `SCENARIO=kaltstart`, `bilder.cjs`) · entstanden mit `r12c/p15-mess` (Auftrag `docs/auftraege/runde12-los-c.md`, Paket 15-mess). Was die Messbegriffe bedeuten (Long Task, Long Animation Frame, Frame-Budget): `docs/wissen/leistung.md`. Die Ergebnisse stehen in `tests/perf/PROTOKOLL.md`.

Diese Skripte messen, wie schnell und wie ruhig Shoji reagiert – von außen, in einem echten Chrome, so wie du die App bedienst. Sie messen am **Produktions-Export** eines Zwischenstands, nicht an deiner geprüften Version: deine Daten auf Port 8085 bleiben unberührt.

## Was es gibt

| Datei | misst |
| --- | --- |
| `latenz.cjs` | Öffnen der Details: Klick auf ein Kasterl bzw. einen Termin, Zeit bis zur Auswahl, bis die Leiste beginnt und bis sie ganz offen ist, Long Tasks, Wechsel zu einem anderen Kasterl. Im Kalender (seit r13-u2) öffnet der Klick die Detailkarte (Zeit bis zur Karte, Long Tasks bis 1 s danach), die Leiste kommt mit der Taste I (Zeiten ab dem Tastendruck). Mit `SCENARIO=theme`: Renders beim Klick auf Hell/Dunkel. |
| `messen.cjs` | Gleiten der Details-Leiste beim Öffnen und Schließen: erster Schritt in Prozent des Wegs, verpasste Frames, ob Spaltenköpfe und Tagesspalten im selben Frame mitgehen, im Kalender die Ablage-Leiste. Im Kalender (seit r13-u2) zeigt der Klick auf einen Termin erst die Detailkarte; das Werkzeug klickt außerhalb der Messung und misst das Gleiten ab der Taste I (wie `latenz.cjs`), das Schließen mit Esc (Leiste und Karte gehen). Seit r13-g5 (Leiste im Board rechts) dazu je Frame die rechte Kante des letzten Spaltenkopfs (`kopfRechtsVerzugFrames`, „Kopf rechts“: Frames bis zur ersten Bewegung nach dem ersten Schritt der Hülle) und mit `BREITE` unter 1328 px das Gleiten des Overlays (`overlay`, Reihe `ov` = Teil des Overlays im Fenster, gleich für eine linke und eine rechte Leiste; Ziele frei von beiden Seiten). Mit `SCENARIO=dokument`: ein Element mit Dokument zum ersten Mal öffnen; seit Feinschliff fs9 dazu die Zeit bis zum ersten Text (`ersterTextMs`, mit dem Gleiten der Leiste) und „Editor & Dateien“: je Lauf ein frischer Browser, „Jahresziele“ im Lesen öffnen (Parser kalt), dann „Packliste Wandern“ (warm) – Frames mit sichtbarer leerer Lesekarte und Zeit bis zum ersten Text (`bibliothek`). Mit `SCENARIO=kaltstart`: Kaltstart – je Lauf ein frischer Browser, Testdaten laden, Zwischenspeicher leeren, dann die Zeit vom Aufruf der Seite bis zum ersten gezeichneten Kasterl (dazu „First Contentful Paint“ und Long Tasks); kommt nach 30 s kein Kasterl, heißt der Lauf „nicht messbar“. Die Kopfzahl ist `kasterlGezeichnetMs`: Ende des Frames, in dem das erste Kasterl gezeichnet wird. `erstesKasterlMs` ist nur der Beginn dieses Frames; in ihm läuft noch die Arbeit der App von etwa 180 ms. Diese Kopfzahl gibt es ab der Datei `…-fs-vorher-kaltstart-gezeichnet.json`. Seit r13-si1 dazu `trennmusterMs`: wann das eigene Bündel der Silbentrennungs-Muster (`de-1996-….js`) geladen war, und `trennmusterVorBild` (vor dem Frame mit dem ersten Kasterl: die erste Höhe hat schon die Trennstellen; danach legt das Board einen Titel mit überlangem Wort einmal ohne Feder neu an). |
| `dokumente.cjs` | Dokument-Kern mit 2000 Dokumenten (`?seed=42&docs=2000`, Perf-HUD an): Aufbau des Suchverzeichnisses (Dauer, Long Tasks, Speicher), Suche, Speichern in einem 50-kB-Dokument, ein 50-kB-Dokument in den Details lesen. Ziele: Suche unter 50 ms, nirgends eine Long Task über 50 ms, Speicher unter 20 MB. Mit `set SZENARIEN=neubau` und `set DOCS=5000` (Feinschliff fs10): der einmalige Neubau des Dokument-Verzeichnisses, den eine neue Fassung beim ersten Start macht; Ziel unter 2 s je Lauf. Aufruf wie unten, letzte Zeile `node tests/perf/tools/dokumente.cjs`. |
| `dateien.cjs` | „Editor & Dateien“ mit 2000 Dokumenten (Paket 16a): erster Besuch des Reiters, ein 50-kB-Dokument im Lesen öffnen, Lesen ↔ Schreiben, Suche bis zur gezeichneten Trefferliste, Long Tasks beim Tippen im Suchfeld und im 50-kB-Dokument. Ziele: 300 / 100 / 50 / 50 ms, 0 Long Tasks über 50 ms. Aufruf wie unten, letzte Zeile `node tests/perf/tools/dateien.cjs`. |
| `schreiben.cjs` | Gestaltet schreiben (Runde 13, Paket U14): Tippen und Einfügen in „Editor & Dateien“ (1440 × 900) in Dokumenten mit 20 kB und 200 kB, einmal im gestalteten Feld (CodeMirror 6, seit dem Einbau der Standard) und einmal im Textfeld zum Vergleich (Weg zurück `localStorage['boardy.schreiben'] = 'textfeld'`). Je Taste die Zeit bis zum gezeichneten Bild, getrennt in Warten auf das nächste Bild und den Rest („ohne Warten“), dazu Long Tasks, verpasste Bilder und 50 kB einfügen bis gestaltet. Ziele: Tippen p95 ≤ 16 ms (20 kB) bzw. ≤ 50 ms (200 kB), keine Long Task über 50 ms, Einfügen ≤ 500 ms. Aufruf wie unten, letzte Zeile `node tests/perf/tools/schreiben.cjs` (nur ein Feld: `set MODI=gestaltet`). |
| `scrollen.cjs` | Wochenboard mit dem Mausrad scrollen (Paket 16b1): 40 Rasten zu 120 px nach unten und zurück, ausgelassene Frames, p95, Long Tasks (ohne HUD; die Renders beim Scrollen zählt `renders.cjs`). Ziel ×1: höchstens 5 % ausgelassen, nicht schlechter als vorher. Seit r13-g14 mit sanftem Einrasten (wie in der App; ohne: `set EINRASTEN=0`) und dem zweiten Szenario „einrasten“: das Board steht 400 px vor einer Wochengrenze (bzw. danach), 3 Rasten, dann gleitet es die letzten 40 px; gemessen bis 1 s nach der Landung, Ziel höchstens 5 % ausgelassen, keine Long Task, Endlage ± 1 px (nur eines: `set SZENARIEN=einrasten`). Je 40 Rasten steht in der Datei, wie viele Folgen, Entscheidungen und Fahrten das Einrasten gezählt hat (`einrasten`, `eineFolgeJeLauf`; richtig ist je 1). Aufruf wie unten, letzte Zeile `node tests/perf/tools/scrollen.cjs`. |
| `reiter.cjs` | Reiterwechsel zwischen den Ansichten in der Kopfzeile (Paket 15a): ausgelassene Frames vom Klick bis 1 s danach, Long Tasks. Ziel ×1: höchstens 2 %. Mit `LEISTE=offen` (Feinschliff fs1): vor jedem Wechsel ist ein Element gewählt und seine Details-Leiste offen (Wochenboard ↔ Kalender); die Datei vermerkt, ob die Leiste in der neuen Ansicht noch offen ist. Letzte Zeile `node tests/perf/tools/reiter.cjs`. |
| `pinnwand.cjs` | Pinnwand mit 500 Karten (Paket 17b): erster Besuch, Details-Latenz, Ziehen, Verschieben, Zoom, Einpassen, Anfahren, Freilegen, Löschfläche; nur einzelne mit `set SZENARIEN=erster,details`. Seit Feinschliff fs10 zeigt der erste Besuch die Startansicht (80 % an der linken oberen Ecke); alle anderen Szenarien beginnen wie vorher bei „Einpassen“ (25 %). Neu `pan-vorschau`: dasselbe Verschieben auf der Vorschaustufe (etwa 69 %), wo die Karten ihre Vorschauzeilen zeigen; `pan-voll` (nur mit `set SZENARIEN=pan-voll`): dasselbe bei 100 %, wo jede neu montierte Karte ihre Höhe misst. Letzte Zeile `node tests/perf/tools/pinnwand.cjs`. |
| `renders.cjs` | Zahl der Renders beim Scrollen, bei Gesten und beim Auswahl-Klick (Paket 15a), vorher/nachher je Messport. Seit r13-g14 mit Einrasten und dem Fenster „einrasten“ (3 Rasten, Fahrt an die Wochengrenze): erlaubt sind nur Renders des Boards, wenn Zeilen ins Fenster kommen oder es verlassen. |
| `bilder.cjs` | Bildschirmfotos von Wochenboard, Kalender, Pinnwand und „Editor & Dateien“ bei 1440, 820 (iPad hoch) und 390 px (Handy), hell und dunkel, und die mittlere Helligkeit jedes Bildes über alle Pixel (Feinschliff fs1). `set OUT_DIR=<Ordner>` ist Pflicht (leer oder neu); mit `set VORHER=<Ordner eines früheren Laufs>` dazu je Bild die Änderung der Helligkeit in Prozent und die Zahl der Pixel, die sich überhaupt unterscheiden. Ergebnis: `bilder.json` im Ordner. Letzte Zeile `node tests/perf/tools/bilder.cjs`. |
| `ziehen.cjs` | Ziehen mit der Maus (Paket 16b2): `chip` – ein Dokument-Chip aus den Details auf ein anderes Kasterl, `board` – ein Kasterl in die Nachbarspalte; je 40 Bewegungen über 640 ms, 200 ms halten, loslassen, danach Strg+Z. Ausgelassene Frames beim Ziehen und in der Landung, Long Tasks. Ziel ×1: höchstens 5 % beim Ziehen, das Board-Ziehen nicht schlechter als vorher; ×4 wird nur notiert. Mit `set SZENARIEN=handy-kante` (r14-hw, Gate A Kantenzug am Handy): 390 × 844 Touch, ein Kasterl der aktuellen Woche halten, in 40 Bewegungen an den rechten Rand (nächste Woche, Robin N305; bis r14-hw an den linken), dort bis zum Blättern, zurück in die Mitte, loslassen; danach Strg+Z und „Vorwoche“. Mit `set SZENARIEN=faecher` (Feinschliff fs2): die Spalte „Sport“ bekommt die Fächer Mo–Fr, ein Kasterl wird aus dem obersten Fach gerade nach unten über die Fächer und „Allgemein“ auf das „Löschen“ seiner Zelle gezogen und gelöscht, danach Strg+Z. Mit `set SZENARIEN=kalender-ablage` (Feinschliff fs3): Kalender-Woche bei 1440, ein Ablage-Chip aus der Seitenleiste wird in einen Zeitbereich mit Blöcken gezogen (Mitte des Bereichs, ohne „+ n weitere“), losgelassen und mit Strg+Z zurückgenommen. Aufruf wie unten, letzte Zeile `node tests/perf/tools/ziehen.cjs` (nur eines: `set SZENARIEN=chip`). |
| `blaettern.cjs` | Blättern im Kalender (Runde 13, Paket W5): Woche bei 1440, vier Wochen mit → vor und mit ← zurück (je 450 ms), ausgelassene Frames, längstes Bild, Long Tasks. Vergleich mit und ohne Routinen am selben Export: einmal mit `set "SEED=seed=42&weeks=26&cols=4&perCell=10&routines=20"` (mit Anführungszeichen, sonst trennt `&` den Befehl), einmal ohne `SEED`. Ziel ×1: mit Routinen höchstens 10 % bzw. ein Frame schlechter. Mit `set ANSICHT=stunden` im Stundenraster. Aufruf wie unten, letzte Zeile `node tests/perf/tools/blaettern.cjs`. |
| `anlegen.cjs` | Kalender am iPad quer (1180 × 820, Touch), Stunden (Paket r14-gf6): Termin anlegen (Tipp ins Leere, Tipp auf die Vorschau) und gleich danach Bildlauf, Vergleich „ruhe“ (Bildlauf ohne Offenes); ausgelassene Frames, p95, Long Tasks je Szenario. Ziel ×1: höchstens 5 %, keine Long Task ab 50 ms. Der Leerweg am Gerät bleibt Handtest (H-134). |
| `wochenwechsel.cjs` | Wochenboard 1440 × 900 mit den Beispieldaten (Paket r14-ws, E36): ein Element der aktuellen Woche gewählt, fünfmal „Woche vor“ in den Details im Abstand von 60 ms (`STEPS`, `GAP_MS`), das Element gleitet, das Board scrollt am Fuß mit; ausgelassene Frames, längstes Bild, Long Tasks, ob das Element danach in der fünften Woche 80 px über dem Fuß steht. Zwischen den Läufen fünfmal Strg+Z. Ziel ×1 (Gate A): höchstens 5 % ausgelassen. |
| `lib.cjs` | gemeinsame Hilfen (Browser, Testdaten, Frame-Zähler, Ergebnisdatei). Wird nicht selbst gestartet. |

Der Server für den Export ist `scripts/serve-dist.mjs`.

## Voraussetzungen

- Das Repo ist auf deinem Rechner und `npm ci` ist gelaufen (wie für die anderen Tests).
- Chrome ist installiert.
- Mindestens 3 GB freier Speicher (PowerShell: `[math]::Round((Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory/1MB,1)` zeigt GB).
- Nichts anderes lauscht auf Port 8091.

## So startest du eine Messung (Windows, zwei Fenster)

1. **Fenster 1 – Export bauen und ausliefern:**
   ```
   cd C:\Users\robin\GitRepos\boardy
   node scripts/serve-dist.mjs
   ```
   (Sobald die Leitung den Eintrag gesetzt hat, geht auch `npm run perf:dist`.) Das dauert beim ersten Mal etwa eine halbe Minute. Fertig ist es, wenn dort steht: „Mess-Export auf http://localhost:8091 – Stand …“. Das Fenster offen lassen.
2. **Fenster 2 – messen** (Eingabeaufforderung `cmd`):
   ```
   cd C:\Users\robin\GitRepos\boardy
   set BASE=http://localhost:8091
   set LABEL=robin
   node tests/perf/tools/latenz.cjs
   ```
   Für das Gleiten statt der letzten Zeile: `node tests/perf/tools/messen.cjs`. Mit gedrosseltem Prozessor (wie ein langsames Gerät) vorher `set CPUS=1,4`.
3. Wenn die Messung fertig ist, in Fenster 1 mit Strg+C den Server beenden.

Eine Messung von `latenz.cjs` mit Board und Kalender dauert etwa eine Minute, mit `CPUS=1,4` etwa zwei.

## Erwartetes Ergebnis

- Am Ende steht „Ergebnis: …\tests\perf\web-chrome-<Datum>-p15-mess-robin.json“. Die Datei ist neu; eine vorhandene wird nie überschrieben (dann heißt die neue `…-2.json`).
- `latenz.cjs` zeigt je Ansicht eine Zeile wie „board ×1 {"o":{"auswahl":"13 (12–13)", … "leisteAb":"60 (59–60)", "ganzOffen":"279 (278–280)"}, "leisteAbFrames":"4 (4–4)", "wechsel":11, "lt":[0,0,0,0,0]}“. Ziele bei ×1: Auswahl höchstens 50 ms; „Leiste ab“ im Median höchstens 3 Frames (seit r13-kb2: `leisteAbFrames` zählt die Bilder nach dem Loslassen bis einschließlich dem ersten, in dem die Leiste eine Breite hat, ≈ 50 ms bei 60 Hz; die ms stehen daneben unter `o`, das Urteil in der Ergebnisdatei unter `leisteAbHoechstens3Frames` – nur über vollständige Läufe, sonst `null` mit dem Grund unter `leisteAbUrteilFehlt`, R13-KB2-V1); „ganz offen“ höchstens 300 ms, Wechsel höchstens 50 ms, `lt` (Long Tasks je Lauf) überall 0. Die Pinnwand (`VIEWS=canvas`) zählt ab dem Tastendruck I bei gewählter Karte statt ab dem Loslassen.
- `messen.cjs` zeigt je Ansicht „auf: verpasst 0 % · Gleiten 0 % · 1. Schritt 5–6 % · Kopf-Verzug 0/0/0/0/0“ und dasselbe für „zu“; im Kalender dazu „Ablage 5–6 %, Verzug 0/0/0/0/0“ (die Ablage-Leiste). Ziele bei ×1: erster Schritt höchstens 15 %, Kopf-Verzug überall 0, verpasst höchstens 5 %; die Ablage-Leiste ebenso: erster Schritt höchstens 15 %, Verzug überall 0 (sie gleitet im selben Bild los wie die Leiste). In der Ergebnisdatei steht das Urteil unter `abnahme` (`ablageErsterSchrittHoechstens15`, `ablageImSelbenFrameWieHuelle`).
- Bei ×4 sind die Zahlen deutlich schlechter; sie werden nur notiert.

## Was du melden solltest

- Eine Zahl über dem Ziel (oben) bei ×1, mit dem Namen der Ergebnisdatei.
- Eine Fehlermeldung oder „Ergebnis: …\.werkstatt\perf-tools\…-abbruch.json“: dann ist die Messung abgebrochen; die Meldung in Fenster 2 mitschicken.
- „Port 8091 ist belegt“: dann läuft schon ein Mess-Server. Entweder ihn beenden oder `node scripts/serve-dist.mjs --port 8092` und `set BASE=http://localhost:8092` nehmen.

## Für Agenten (Einstellungen per Umgebungsvariable)

| Variable | Bedeutung | Standard |
| --- | --- | --- |
| `BASE` | `http://localhost:8082` (Dev-Server, nur Orientierung) oder ein Messport `:8091`–`:8099` (Export); `:8085` wird abgewiesen | `http://localhost:8082` |
| `RUNS` | Läufe je Ansicht und Stufe (dazu ein Aufwärmlauf) | 5 |
| `CPUS` | CPU-Drosselung per CDP, nur im Messfenster: `1`, `4` oder `1,4` | 1 |
| `VIEWS` | `board`, `calendar`, `calendar-hours` (Kalender mit Stundenraster), in `latenz.cjs` auch `canvas` (Pinnwand: Karte wählen, Details mit der Taste I, R13-G22-B4), durch Komma getrennt; `reiter.cjs`: Reihenfolge der Runde aus `board`, `calendar`, `pinnwand`, `dateien` (die erste ist der Start); `bilder.cjs`: `board`, `calendar`, `pinnwand`, `dateien` | `board,calendar`; `reiter.cjs` alle vier (mit `LEISTE=offen` `board,calendar`); `bilder.cjs` alle vier |
| `SEED` | Testdaten über die Adresse: `seed=42&weeks=26&cols=4&perCell=10` (Standard, 1074 Elemente), `seed=42&weeks=7&cols=4&perCell=10` (296), `seed=42&weeks=26&cols=5&perCell=10` (1339) | Standard |
| `SCENARIO` | `latenz.cjs`: `details` oder `theme`; `messen.cjs`: `gleiten`, `dokument` oder `kaltstart` | `details` bzw. `gleiten` |
| `BREITE` | nur `messen.cjs` mit `SCENARIO=gleiten`: Fensterbreite (Höhe 900, Maus); unter 1328 das Overlay | 1440 |
| `LEISTE` | `reiter.cjs`: `zu` oder `offen` (vor jedem Wechsel ein Element gewählt, Details offen) | `zu` |
| `OUT_DIR`, `VORHER`, `WIDTHS`, `THEMES`, `DOC_DIR`, `THEMES_DOC`, `DOC_PNG`, `KOPIE_VON` | nur `bilder.cjs`: Zielordner; Vergleichsordner; Breiten `1440,820,390`; `light,dark`; Kopien für einen Nachweis-Ordner (JPEG, mit `DOC_PNG=1` PNG) nur der Themes in `THEMES_DOC`; `KOPIE_VON` macht nur diese Kopien aus einem früheren Lauf | –, –, alle drei, beide, –, beide, –, – |
| `KATEGORIEN` | nur `latenz.cjs`: `1` schreibt je Spalte drei Kategorien und gibt jedem zweiten Element eine (wie `ziehen.cjs` „etiketten“, `lib.cjs` `labelScene`; R13-G19-B1); die Zahl steht als `kategorien` in der Ergebnisdatei | aus |
| `RENDERS` | `fenster`: Perf-HUD an und Render-Fenster von `renderProbe` (Namen auch am Export); Zeiten solcher Läufe nicht mit Läufen ohne HUD vergleichen | `hook` |
| `KASTERL_NOTIZEN` | „Kurznotizen im Kasterl“ (r13-g32): `1`/`an` zeigt die Zeile der Notiz, `0`/`aus` das Zeichen; steht als `kasterlNotizen` in der Ergebnisdatei. Notizen im Bestand über `SEED` mit `&notes=33` (ein Drittel der Elemente) | die Wahl der App (aus) |
| `LEISTE_SEITE` | Seite der Element-Leiste je Ansicht (r13-kl1): `board=rechts`, mehrere mit Komma (`board=rechts,kalender=links`; Ansichten `board`, `kalender`, `pinnwand`, Seiten `links`, `rechts`); jede Ergebnisdatei nennt ab der Sammelrunde nach r13-kd6b die aufgelösten Seiten mit Herkunft als `leisteSeite` (`{ board, kalender, pinnwand, quelle }`, `quelle` = `standard` oder der gesetzte Wert; R13-KL1-B3). Ältere Dateien ohne Vermerk: vor r13-kl1 Board rechts, ab r13-kl1 Board links | die Standards: Board links, Kalender und Pinnwand rechts |
| `LABEL`, `PAKET` | Teil des Dateinamens und des Ergebnisses | leer, `p15-mess` |
| `OUT` | ausdrückliche Ergebnisdatei (darf nicht existieren) | – |
| `PW_CHROMIUM` | Pfad zu Chromium, nur in Cloud-Sitzungen (`/opt/pw-browsers/chromium`) | – |

Regeln: ein Browser-Lauf zugleich, ≥ 3 GB frei; Export- und Dev-Läufe nacheinander; Vorher-Zahlen am sauberen Baum vor dem Umbau, Nachher-Zahlen am Arbeitsbaum vor dem Commit (Gemeinsame Regeln Los C, „Messwege“). Jede Ergebnisdatei trägt in `stand` den gemessenen Stand des Exports (Commit, sauber ja/nein, geänderte Pfade).
