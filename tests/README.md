# Tests von Shoji

Welche Tests es gibt, wann welche laufen und wer sie ausführt. Feste Zahlen (Tests, Dateien, Ergebnisse) stehen hier nicht: Ergebnisse stehen im Nachweis des Pakets bzw. der Abnahme des Loses, der Stand in `docs/STAND.md`. Befehle: nur `CLAUDE.md`, Projektteil „Befehle“ (Zusätze in `docs/CODEKARTE.md` §5); parallele Läufe, Speicher und Zeitgrenzen: nur `CLAUDE.md`, „Grenzen und Zeitbudgets“.

- **Teststufen** – was je Änderung, je Los und in der CI läuft.
- **Teil A** – Automatische Tests. Der Rechner prüft allein (Claude, die CI). Robin muss nichts tun.
- **Teil B** – Tests, die Robin selbst ausführt: Handtests, im Browser, am iPad, iPhone und Android.
- **Teil C** – Regeln für alle Tests.
- **Bereiche** – welche Fälle zu welchem Teil der App gehören (Bereichs-Tags).

Aufbau wie eine Testpyramide: unten viele kleine, schnelle Tests (Rechenkern), darüber die Bausteine der Oberfläche, oben wenige große Tests der ganzen App. Zuletzt kommt der Mensch am echten Gerät, denn Fingergefühl, Teilen-Blatt und Bildschirmtastatur prüft kein Programm.

Vor jedem Commit läuft der Prüfbefehl `npm run check` (ESLint über `src`, `tests` und `scripts`, Typen, Vitest, Jest und die Doku-Prüfung).

## Teststufen

Robin N053: „umfangreiche tests sind besonders für crossplattfrom wichtig aber so hald nicht effizient.“ Die Regel steht in `CLAUDE.md` Abschnitt 5; hier, was das für die Tests von Shoji heißt.

1. **Je Änderung (Bau, Nachbesserung, Prüfer):** nur die betroffenen Tests – Vitest und Jest des berührten Codes, die eigene Spec und die Specs des berührten Bereichs. Projekt `desktop` immer; `tablet`, `ipad` und `mobile` nur, wenn die Änderung Layout, Touch oder Gesten berührt. Prüfer lassen die Specs des Pakets selbst laufen, nie die ganze Suite.
2. **Je Los einmal (Abnahme):** die ganze Suite über alle Projekte, die Bild-Vergleiche (`@visual`), die nativen Bundles und ein Messlauf der zeit- und lastabhängigen Fälle (`@timing`). Die CI läuft nur von Hand und vor Versionen (Robin N174, F-4).
3. **Messläufe:** Leistungszahlen (Millisekunden, Frames, Last) gelten nur an der Messfassung oder als `@timing`-Fall an der Testfassung; normale Specs prüfen Zustand und Aufwand (gleicher Frame, Endlage, Zahl der Renders), keine Schwellen in Millisekunden oder Frames.
4. **Ziel der Browser-Tests:** die Testfassung, ein statischer Dev-Export des Arbeitsbaums (`scripts/export-test.mjs`, Port 8087; neu gebaut nur, wenn sich die Eingaben des Bundles ändern), mit beim Start berechneter Zahl paralleler Läufe (`scripts/ressourcen.mjs`); der Dev-Server dient dem Entwickeln und Ansehen (`APP_ZIEL=dev` testet wie früher gegen ihn). Jeder Befehl nennt beim Start Ziel, Auswahl, Läufe und Gesamtgrenze und schreibt einen JSON-Bericht je Lauf nach `.werkstatt/pw/` (Kopie `letzter-lauf.json`); ein späterer Lauf überschreibt nie das Protokoll eines früheren.
5. **Rote Tests:** ein gezielter Versuch mit Zeitbudget (`CLAUDE.md`, „Grenzen und Zeitbudgets“), am einfachsten mit dem Befehl für die zuletzt roten Fälle (ein Lauf, ohne Wiederholung, mit Trace); lokal gibt es keine automatische Wiederholung, die einen wackelnden Fall verdecken würde (nur die CI wiederholt einmal). Bleibt der Test rot, am Code, am Framework und an der Logik prüfen, ob das Verhalten genau dem entspricht, was der Test vorsieht. Stimmt es, kommt der Fall nach der Vorlage in `tests/HANDTESTS.md` und der Test wird mit `test.fixme(true, 'Handtest H-<n>: <Grund>')` markiert; stimmt es nicht, ist es ein Befund im Bericht. Ein Test wird nie aufgeweicht, nur damit er grün wird.

## Teil A: Automatische Tests

| Ordner | Zweck | Werkzeug | Umfang |
| --- | --- | --- | --- |
| `tests/unit/` | Rechenkern `src/core`: Verschieben, Wochen, Layout, Sync, ICS, Treffer beim Ziehen; dazu die Prüfungen der Architektur-Grenzen und der Kontraste | Vitest (Node) | Teil des Prüfbefehls; Abdeckung mit `npm run test:coverage` |
| `tests/components/` | einzelne Bausteine der Oberfläche aus `src/ui` (Chip, Kasterl, Toast, Titelfeld, Markdown …) | Jest (jest-expo) mit React Native Testing Library | Teil des Prüfbefehls |
| `tests/web/` | die ganze App im echten Chrome: Board, Kalender, Handy-Board, Menüs, Routen, Tastatur, Ziehen mit der Maus und per Touch, Bild-Vergleich | Playwright gegen die Testfassung | Teststufen oben; welche Fälle zu welchem Bereich gehören: „Bereiche“ unten |
| `tests/perf/` | Messprotokoll `PROTOKOLL.md` und Messergebnisse als JSON (Verzeichnis aller Messdateien: `PROTOKOLL.md` §8); der Messlauf am Dev-Server ist `tests/web/perf.spec.ts` | Playwright mit dem Frame-Logger der App | 2 Messläufe: ohne Drosselung und CPU ×4; vorher die Warnung zu `@perf` unten lesen |
| `tests/perf/tools/` | Messwerkzeuge der Lose C bis F (seit `r12c/p15-mess`): Öffnen der Details von außen (`latenz.cjs`), Gleiten und erster Schritt, kaltes Dokument (`messen.cjs`), gemeinsame Hilfen (`lib.cjs`); gemessen wird an der Messfassung (Produktions-Export eines Zwischenstands auf einem Messport, `scripts/serve-dist.mjs`), nie auf 8085. Anleitung in einfachem Deutsch mit den Aufrufen: README dort | Node-Skripte mit Playwright (Chrome) | je Lauf eine neue Datei `tests/perf/web-chrome-<datum>-<paket>[-<label>].json` |
| `tests/sequences/` | aufgezeichnete und erzeugte Zieh-Gesten (JSON) mit den erwarteten Zielwechseln; Format im README dort | Vitest über `tests/unit/sequences.test.ts` | 12 Sequenzen (in den Vitest-Tests mitgezählt) |
| `tests/fixtures/sync/` | eingefrorener Sync-Ordner der Version 1.0.0 (r13-st1): jeder spätere Stand muss ihn lesen; Erzeuger und Regeln im README dort | Vitest über `tests/unit/syncVersions.test.ts` | ein Ordner je Version, nie überschrieben |
| Langlauf des Syncs (`tests/unit/syncLanglauf.test.ts`, r13-st1) | drei Geräte, Zufallsfolgen mit Seeds über den Referenzspeicher und das iCloud-Doppel; „Robins Woche“ in `syncRobinsWoche.test.ts` | Vitest | Normallauf 200 Seeds je Speicher (etwa 25 s); Messlauf mit `APP_LANGLAUF_SEEDS=2000 npx vitest run tests/unit/syncLanglauf.test.ts` (etwa 4 min, macht AB); ein einzelner Seed mit `APP_LANGLAUF_SEED=<n>` |
| `scripts/check-docs.mjs` | Doku-Prüfung; was sie prüft, steht im Kopf des Skripts | Node-Skript (Exit 1 bei einem Fehler, Warnungen blockieren nicht) | Teil des Prüfbefehls |

### Playwright: Projekte und Tags

Der Tag eines Tests (im Titel oder in der Option `tag` von `test` und `test.describe`) bestimmt, in welchem Projekt (Fenstergröße) er läuft. Ein Test darf mehrere Tags tragen. Es gibt vier Projekte: `desktop`, `tablet`, `mobile`, `ipad` (`playwright.config.ts`). Viele Fälle stellen ihre Fenstergröße und Touch selbst ein (`test.use`); maßgeblich für das Projekt bleibt der Tag. Jede Gruppe trägt zusätzlich mindestens einen Bereichs-Tag (Abschnitt „Bereiche“); danach wählt der Befehl für betroffene Tests die Fälle aus.

| Tag | Wirkung |
| --- | --- |
| `@desktop` | Projekt `desktop`, 1440 × 900, Maus; Details-Leiste im Fluss |
| `@tablet` | Projekt `tablet`, 1024 × 768, Maus; Details als Overlay |
| `@mobile` | Projekt `mobile`, 390 × 844, Touch; Handy-Board, Ziehen am Griff |
| `@ipad` | Projekt `ipad`, 820 × 1180 (iPad hochkant), Touch; Details als Overlay (seit r12s/p10) |
| `@visual` | Bild-Vergleich gegen gespeicherte Bilder (Baselines zu `visual.spec.ts`, `r12-p12.spec.ts`, `r12-p13.spec.ts` und `r12-p15-v128.spec.ts`, nur Windows). Nie in der CI |
| `@timing` | zeit- und lastabhängige Fälle: Grenzen in Millisekunden, Mindestzahlen an Frames in festen Fenstern, CPU ×4, Verweil-Takte. Meist als Zwilling „… · Zeit“ eines normalen Falls (`TIMING_TWINS` in `fixtures.ts`): der normale Fall prüft Zustand, Reihenfolge und Lage, der Zwilling dazu die Zeit (`isTimingRun()`, `timingBound()`). Laufen nur im Messlauf der zeitabhängigen Fälle (ein Lauf, ohne Wiederholung; rote Fälle dort sind Messbefunde), nie in normalen Läufen. Schreibt ein Fall Rohdaten (heute `r13-s6`), dann in eine feste Datei unter `.werkstatt/perf/` (überschrieben, `r13-s6-bildkarten.json`); nach `tests/perf/` kopiert sie nur, wer eine Abnahme damit belegt |
| `@smoke` | kurzer Querschnitt (etwa 20 Fälle über alle Bereiche); läuft, wenn eine Änderung keinen Bereich trifft |
| `@board`, `@kalender`, … | Bereichs-Tags, siehe „Bereiche“ |
| `@perf` | Ruckel-Messung. Läuft nur, wenn `--grep @perf` ausdrücklich angegeben ist. **Achtung:** `perf.spec.ts` schreibt heute in die historische Datei `tests/perf/web-chrome-2026-10-09-r2.json` (Befund tests:F04, Behebung Los D QP-E); vorher sichern, siehe `tests/perf/PROTOKOLL.md` §1 |

Wiederholungen, Zeitgrenzen je Test und je Lauf, der Abbruch nach zu vielen roten Fällen und die Zahl paralleler Läufe: `CLAUDE.md`, „Grenzen und Zeitbudgets“; gerechnet werden sie in `scripts/test-web.mjs` unmittelbar vor dem Lauf, bei einer geteilten Suite und beim Abschlusslauf vor jedem Teil neu, mit der Last des PCs (r14-pr2; ein großer Lauf wartet ab 85 % Last höchstens 5 Minuten je Aufruf, über alle Teile zusammen; vor jedem späteren Teil gilt auch die Speicher-Untergrenze mit bis zu 10 Minuten Warten); `playwright.config.ts` liest sie nur.

### Messhelfer Lesbarkeit und Touch (`tests/web/lesbarkeit.ts`)

Für Specs, die sichtbaren Text oder Bedienelemente am Touch prüfen (bei 820 px in `ipad` und 390 px in `mobile`; Regel in `docs/auftraege/GEMEINSAM.md`, „Tests“). `expectLesbar(locator, { minBreite = 120, minZeichenJeZeile = 8, ausnahme })` misst am Textfeld (Textarea, Eingabefeld oder das Element mit dem Text, etwa `getByText`) die Breite, die Zeilen und die Zeichen je Zeile, ob etwas abgeschnitten ist (Ellipse, Zeilenbegrenzung, Überlauf, Rahmen eines Vorfahren) und ob ein Wort mitten getrennt ist (Trennung ohne Silbentrennung des Browsers oder ein Wort breiter als die Zeile). Ein Wort, das breiter ist als die Zeile, zählt immer als mitten getrennt, auch bei `hyphens: auto`: Ob der Browser einen Trennstrich zeichnet, zeigt das DOM nicht, und das Test-Chrome trennt Deutsch gar nicht; Abhilfe ist ein breiteres Feld, ein kürzerer Text oder eine Ausnahme mit Grund. Breite und Zeichen je Zeile gelten nur für Text, der umbricht. `expectTouchZiel(locator, 44)` prüft Breite und Höhe und dass die Mitte nicht verdeckt ist. Beide messen bis zu 5 s lang neu, bis zwei Messungen hintereinander gleich sind (auf ganze Pixel) und keine Regel verletzen; ein Feld, das kurz groß genug ist und dann schrumpft, besteht so nicht. Sie scrollen und drücken nichts, nennen die gemessenen Werte in der Fehlermeldung und als Anmerkung des Falls (`lesbarkeit`, `touchziel` im JSON-Bericht). Eine Ausnahme gilt nur je Fall und braucht einen Grund: `ausnahme: { pruefung: 'breite' | 'zeichen' | 'trennung' | 'abgeschnitten' | 'ziel', grund: '…' }`; eine Ausnahme ohne Anlass steht als Anmerkung `lesbarkeit-ausnahme-ohne-anlass` im Bericht. Die Regeln selbst sind rein und mit Vitest geprüft (`tests/web/lesbarkeitRegeln.ts`, `tests/unit/lesbarkeitRegeln.test.ts`); Beispiel und Fehler-Saat: `tests/web/lesbarkeit.spec.ts`, `docs/nachweise/runde13/r13-t4/`.

### Was die CI ausführt (`.github/workflows/ci.yml`)

Nur von Hand (`gh workflow run ci.yml --ref main`) und vor Versionen, dazu bei Pull Requests (Robin N174, F-4); ubuntu-latest, Node 24; Zeitlimits 30 und 40 Minuten. Was ein Push auslöst und kostet: `CLAUDE.md`, Fallstrick „Pushen und Kosten“.

1. Job `pruefen`: Lint (ESLint mit den Grenzen aus Plan §4.2), Typen (`tsc`), Vitest mit Abdeckung (Schwellen 97 / 93 / 98 / 99 % für Statements / Branches / Functions / Lines), Jest, Web-Export, native Bundles für Android und iOS (ohne Gerät).
2. Job `web-e2e` (nach `pruefen`): die ganze Suite gegen die Testfassung, ohne `@timing`, `@visual`, `@perf` und `@store`, parallele Läufe nach Speicher und Kernen des Runners, eine Wiederholung je Fall. Bei Fehlschlag liegen `test-results/` und der JSON-Bericht sieben Tage als Artefakt bereit.

Nicht in der CI: Bild-Vergleiche (Baselines nur für Windows), Perf-Messungen und alle Gerätetests aus Teil B. Der Workflow `ios-ipa.yml` baut nur die iPad/iPhone-App (IPA) und prüft deren Aufbau; er testet kein Verhalten.

## Teil B: Tests, die Robin selbst ausführt

Jede Anleitung für Robin ist in einfachem Deutsch und hat vier Teile: Voraussetzungen, Befehl bzw. Schritte, erwartetes Ergebnis, was zu melden ist. Je Plattform zuerst die Einstiegsseite lesen.

**Handtests:** [`tests/HANDTESTS.md`](HANDTESTS.md). Dort stehen Prüfungen, die ein automatischer Test nicht verlässlich erledigt; je Eintrag: wo (geprüfte Version, iPad, iPhone, Android), was geprüft wird, das gewünschte Verhalten, Schritte zum Nachstellen und was du meldest. Die offenen Einträge stehen auch vollständig im Schlussbericht eines Loses.

| Plattform | Einstieg | Abschnitte in `GERAETETEST.md` |
| --- | --- | --- |
| Browser (Windows) | [`tests/browser/README.md`](browser/README.md) | – (die zuletzt geprüfte Version mit `start-web.bat` ansehen, Datenbank-Hebung, Auffälliges melden) |
| iPad | [`tests/ipad/README.md`](ipad/README.md) | §9: IPA aus GitHub Actions installieren; §4: Messlauf Gate A mit „iPad zusätzlich“; §6.4: Board am iPad. Dazu die Zeilen mit „iPad“ in §6.5, §6.6, §6.9, §6.10, §6.11, §6.12 und die Prüfpunkte aus Los B in §6.13 bis §6.16 (GER-4); unten auf der Einstiegsseite der eigene Ablauf zu Paket 11 |
| iPhone | [`tests/iphone/README.md`](iphone/README.md) | §1–§3: vorbereiten, Expo Go starten, was in Expo Go anders ist; §4: Messlauf Gate A; §6: Prüfpunkte ohne Messung (Zeilen „nativ“ und „iPhone“); §9: IPA |
| Android | [`tests/android/README.md`](android/README.md) | §1: Dev-Build neu bauen; §5: Release-Build und Messung mit `adb`; §4: Messlauf Gate A; §6: Prüfpunkte (Zeilen „nativ“ und „Android“) |

„Nativ“ heißt in `GERAETETEST.md` §6: Android-Dev-Build und iPhone (Expo Go). Zum Nachschlagen: §7 (EAS-Dev-Build, später) und §8 (was sich am Touch anders bedient als am Desktop). Gate A, die Flüssigkeit am echten Gerät, ist noch nicht abgenommen (GER-1). Die Prüfpunkte am Gerät stehen bis Los E E-E8 (Paket 24b) noch in `GERAETETEST.md`; die Einstiegsseiten verweisen darauf (DOK-1).

## Teil C: Regeln

1. **Stillgelegtes verschieben, nicht löschen.** Ein Test, der nicht mehr gilt, kommt nach `tests/<plattform>/_stillgelegt/` (zum Beispiel `tests/browser/_stillgelegt/`).
2. **Parallele Läufe, Speicher und Zeitgrenzen** nur nach `CLAUDE.md`, „Grenzen und Zeitbudgets“; dort steht auch, was bei wenig freiem Speicher gilt. Immer nur ein Playwright-Lauf zugleich je Server und nur ein Dev-Server.
3. **Bild-Baselines je Betriebssystem.** `snapshotPathTemplate` hängt das System an den Dateinamen: `tests/web/__screenshots__/<datei>/<name>-<projekt>-<system>.png`. Baselines gibt es zu `visual.spec.ts`, `r12-p12.spec.ts`, `r12-p13.spec.ts` und `r12-p15-v128.spec.ts`, nur als `-win32`-Bilder; unter Linux fehlen sie, darum schließt die CI `@visual` aus. Neue Baselines nur bewusst und nur für den betroffenen Fall: `npx playwright test tests/web/<datei> -g "<Fall>" --update-snapshots=all`, danach die neue Baseline selbst ansehen. Grund: eine kleine, helle Änderung bleibt unter Toleranz und Farbschwelle, dann schreibt ein einfaches `--update-snapshots` nichts neu (`docs/CODEKARTE.md`, Fallstrick „`toHaveScreenshot`“; L-44). Erlaubte Abweichung: 1 % der Pixel.
4. **Testausgaben gehören nicht ins Repository.** In `.gitignore` stehen `coverage/`, `playwright-report/`, `test-results/`, `blob-report/` und `/playwright/.cache/`. Eingecheckt bleiben `tests/web/__screenshots__/`, `tests/perf/*.json` und `tests/sequences/*.json`.
5. **Die Uhr steht fest.** Die Playwright-Tests laufen auf Freitag, 2026-10-09, 10:00 Uhr Wiener Zeit (KW 41) und mit frischen Browserdaten; ein Konsolenfehler in der App lässt den Test scheitern.
6. **Messen statt ansehen** und **abgehakt heißt nicht abgenommen:** `CLAUDE.md`, Projektteil „Technik“ (Regel 8) und Fallstrick „Abgehakt heißt nicht abgenommen“.

## Bereiche

Jedes `test.describe` in `tests/web/` trägt mindestens einen Bereichs-Tag; welche Quellpfade zu welchem Bereich gehören, steht nur in `tests/web/bereiche.json`. Die ganze Suite lösen dort nur Dateien der Testumgebung aus („alle“: Konfiguration, `fixtures.ts`, Global-Setup, Testfassung, Server, Lock-Datei); Knotendateien, auf denen die ganze App steht („knoten“: `appStore.ts`, Typen, Theme, Store, Grundbausteine, Bau-Konfiguration), bringen den Querschnitt `@smoke` zu den Bereichen der übrigen Dateien und einen Hinweis auf `--alle` – die ganze Suite läuft je Los (P15-TEMPO-B4). Der Befehl für betroffene Tests liest die geänderten Dateien (Standard: gegen HEAD samt Arbeitsbaum und nicht versionierten Dateien; eine andere Basis ist das erste Argument, das git als Commit kennt), wählt die Bereiche und führt nur deren Fälle aus; eine geänderte Spec bringt ihre eigenen Bereichs-Tags mit; trifft nichts, läuft `@smoke`. Ansehen ohne Lauf: `node scripts/betroffen.mjs [basis]` oder `node scripts/betroffen.mjs --dateien <pfad,pfad>`. Welche Fälle ein Bereich hat: `npx playwright test --list --grep @kalender`.

**Abschlusslauf am Ende eines Pakets** (E8-A, Robin N104; Paket r13-h3b; Teil 1 nach Robin N135 (3), Paket r13-t2): `npm run test:web:betroffen -- --abschluss` läuft in drei Teilen nacheinander. Teil 1 nimmt die geänderten und neuen Specs und die Specs, die man auf der Befehlszeile nennt, und teilt ihre Fälle nach Robins Wort „Alte Tests am PC nur noch einmal, neue und geänderte Tests sowie alle Touch-Geräte (iPad, Handy, Tablet) weiter dreimal“: (a) neue und geänderte Fälle dreimal in allen Projekten, (b) die übrigen dreimal in `mobile`, `ipad` und `tablet`, (c) die übrigen einmal in `desktop`, alles ohne Wiederholung bei Rot. Neu oder geändert ist ein Fall einer neuen Spec, ein Fall mit neuem Titel oder ein Fall, dessen Testkörper der Diff berührt; ändert der Diff eine Spec außerhalb der Testkörper (Helfer, Hooks, `describe`-Optionen, Importe), zählen alle ihre Fälle als geändert; genannte Specs sind alte Tests (H2-E4). Teil 1 läuft als zwei Läufe: dreimal ohne die alten `desktop`-Fälle und einmal nur in `desktop` ohne die schon dreimal gelaufenen (je eine Liste `--test-list-invert` unter `.werkstatt/pw/`; ein Fall mit „›“ im Titel passt in keine solche Liste und läuft in `desktop` dreimal, die Planzeile nennt ihn). Teil 2: der Querschnitt `@smoke` einmal in allen Projekten. Teil 3: die Fälle der Bereiche, die die geänderten Quelldateien berühren (die Bereichs-Tags geänderter Specs zählen hier nicht), einmal – aber nur, wenn das höchstens die Hälfte aller Fälle derselben Projekte ist; sonst steht dort „Auswahl x % > 50 % – übernimmt die ganze Suite am Losende“. Teil 3 läuft in `desktop` und in einem mit `--projekt=mobile` (oder `tablet`, `ipad`, auch mehrere mit Komma) genannten Projekt. Den Plan mit den Fällen je Teil und Projekt und dem Anteil druckt der Befehl zuerst; nur ihn, ohne Lauf: `-- --abschluss --nur-plan`. Am Ende stehen die roten Fälle aller Teile als `spec:Zeile [Projekt] Titel` und ein fertiger Befehl, der nur sie einmal laufen lässt (`npm run test:web -- --last-failed --last-failed-file .werkstatt/pw/<zeit>-abschluss-rot.json --retries=0`); gleich wirkt `npm run test:web:rot`, solange kein anderer Lauf dazwischen kommt – auch für einen Fall, der in Teil 1 nur in einer der drei Wiederholungen rot war.

| Tag | Bereich |
| --- | --- |
| `@board` | Wochenboard ab 768 px: Ziehen, Auswahl, Anlegen, Checkbox, Löschfläche, Erledigte, Seitwärts-Scrollen |
| `@kalender` | Kalender: Raster, Ablage, Gesten, Tastatur, Blättern, Zeitbereiche |
| `@details` | Element-Details: Leiste, Overlay, Route, Titel, Menüs |
| `@dokument` | Dokument eines Elements (bisher die zwei Dokument-Fälle in `r12-p08`; Paket 16a erweitert) |
| `@handy` | Handy-Board unter 768 px und alle Gruppen des Projekts `mobile` |
| `@spalten` | Spalten-Modus: anlegen, umbenennen, entfernen, färben, umsortieren |
| `@faecher` | Fächer je Spalte |
| `@kopfzeile` | Kopfzeile: Reiter, „Aktuelle KW“, „Bearbeiten“, Hell/Dunkel, Tastenkürzel-Dialog |
| `@navigation` | Routen, Reiterwechsel, Esc-Ebenen, Tastatur, Geisterklick |
| `@einstellungen` | Einstellungen |
| `@sicherung` | Sicherung vor der Datenbank-Hebung |
| `@messung` | Messfenster und Render-Sonden (`src/dev`) |

Neue Specs: nach Funktion benennen, jede Gruppe mit Projekt- und Bereichs-Tag (`test.describe('…', { tag: ['@desktop', '@kalender'] }, …)`); ein neuer Quellordner kommt in `bereiche.json`. Der frühere Index „Specs nach Thema“ liegt wörtlich in `docs/archiv/tests-README-specs-nach-thema-bis-2026-10-22.md`.
