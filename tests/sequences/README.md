# Gesten-Sequenzen

Aufgezeichnete und synthetische Drag-Gesten für das P1-Gate „aufgezeichnete Gesten → erwartete Zielwechsel“ (Plan §3.2, §10.2). `tests/unit/sequences.test.ts` lädt jede `*.json` in diesem Ordner, spielt sie gegen den Kern ab und vergleicht die Zielwechsel mit `expected.targets`. Format, Prüfung und Wiedergabe stehen in `src/dev/sequenceFormat.ts`, der Recorder in `src/dev/gestureRecorder.ts`.

## Format (version 1)

| Feld | Inhalt |
| --- | --- |
| `version` | immer `1` |
| `name` | eindeutiger Name; synthetische Sequenzen enden auf „(synthetisch)“. Dateiname = `sequenceFileName(name)` (nur `a-z0-9-`) |
| `view` | `board` · `mobile` · `calendar` – bestimmt Geometrie, Ziele und Kern-Aufrufe |
| `device` | optional: Gerät der Aufnahme |
| `note` | optional: was die Geste zeigt und warum die Erwartung so lautet |
| `liftAt` | ms seit dem Pointer-Down bis zum Lift (Ende der Haltezeit); Punkte davor zählen nicht. Default 0 |
| `params` | `hysteresisPx` (Austritt aus Zelle/Abschnitt/Tag), `deadzonePx` (Index bzw. Raster), Handy zusätzlich `nearest` (Default `true`) |
| `expected.targets` | Zielwechsel in Reihenfolge; leer = kein Wechsel |
| `geometry` | genau die Eingaben, die der Kern-Hit-Test der Ansicht braucht (siehe unten) |
| `points` | `[t, x, y, Art]` je Ereignis, optional `[t, x, y, Art, scrollY]`. `t` in ms seit dem Down, `x`/`y` in Fensterkoordinaten (`absoluteX/Y`), Art `0` down · `1` move · `2` up · `3` cancel |

### Geometrie und Ziele je Ansicht

| Ansicht | `geometry` | Ziel in `expected.targets` | Kern |
| --- | --- | --- | --- |
| `board` | `rowModels` (Modelle beim Lift), `layoutParams`, `cellX`, `activeId`, `source {week, columnId, index}`, `containerX/Y`, `scrollY`, `grabX/Y`, `ghostW/H` | `{week, columnId, index}` | `hitTest` + `insertionIndex`; beim Wechsel `moveItemInRows` + `layoutRow` für alle Zeilen (Voll-Neubau – der Controller rechnet nur die betroffenen Zeilen mit `relayoutAffected`/`applyRelayoutDelta`, gleiches Ergebnis laut `tests/unit/geometry.test.ts`), Scroll-Anker wie `relayout()` |
| `mobile` | `ListGeometry` (`tops`, `heights`, `count`, `listOffset`, `cardYs`, `cardHs`, `cardCounts`), `gapHeight`, `spacing`, `emptyHeight`, `source {section, index}`, `hitPoint`, `containerY`, `scrollY`, `grabY`, `ghostH`; optional `sectionIds` | `{section, index}` | `listHitTest` gegen das angezeigte Layout (`makeReflowSpec` des aktuellen Ziels) |
| `calendar` | `CalendarHitGeometry` + `hitPoint`, `scrollY`, `grabX/Y`, `ghostW/H`; optional `start` (Ziel beim Lift) | `{kind, day, section, startMin}` (`CAL_*`) | `calendarTarget` mit dem bisherigen Ziel |

`hitPoint`: `center` = Ghost-Mittelpunkt (Plan §5.6), `finger` = Fingerposition. Das Board trifft immer mit dem Ghost-Mittelpunkt; Handy- und Kalender-Controller nehmen mit `finger` auf.

Handy-Geometrie, wie der Controller sie aufnimmt: `tops` aufsummiert (Abschnitte untereinander, Abstand 12), eingeklappte Abschnitte mit Höhe 0 (kein Ziel), `emptyHeight` 48 (`EMPTY_LIST_H`, Höhe der leeren Liste). Ein Loch in `cardYs`/`cardHs` (Kasterl beim Lift noch nicht gemessen) steht im JSON als `null`; die Wiedergabe liest es als `NaN`, `listHitTest` zählt es wie im Controller nach Stapelreihenfolge.

Kalender: `start` ist das Ziel, das der Controller beim Lift an der Down-Stelle bestimmt (`calendarTarget` ohne Vorziel) – ein Block im Zeitband startet in `CAL_RANGE`, ein Block im Stundenraster in `CAL_TIME`. Ohne `start` beginnt die Wiedergabe bei „kein Ziel“, dann ist schon der erste Punkt ein Wechsel.

### Regeln der Wiedergabe

- Startziel ist die Quelle (Board, Handy) bzw. `geometry.start` (Kalender, sonst „kein Ziel“). Ein Zielwechsel ist jedes Ergebnis ungleich dem bisherigen Ziel.
- Board: Trifft der Punkt keine Zelle (Lücke zwischen den Spalten), bleibt das Ziel – wie `hitAndRelayout`.
- `up` trifft noch einmal (wie `onEnd`), `cancel` beendet ohne Treffer, danach wird nichts mehr gelesen.
- Jeder Punkt ist genau ein Treffer. Die Wiedergabe trifft nur an Punkten, also braucht jeder Treffer des Controllers einen Punkt – auch die Treffer aus Frame-Callbacks.
- Ein fünfter Wert `scrollY` ersetzt den Scroll der Geometrie; ohne ihn rechnet das Board den Scroll-Anker selbst nach. Auto-Scroll ist nur wiedergebbar, weil der Controller im Auto-Scroll-Frame nach `scrollTo` und vor dem Treffer `recordPoint(move, Finger x/y, neues scrollY)` schreibt: ein ruhender Finger liefert keine `onUpdate`-Ereignisse. Beleg: `board-autoscroll-wochenwechsel` (sechs Wechsel; dieselbe Geste nur mit Down und Up ergibt keinen).

## Synthetische Sequenzen

Zwölf Sequenzen, deterministisch erzeugt im Generator von `tests/unit/sequences.test.ts`. Die Geometrie folgt dem Seed-Layout: Spalten aus `seed.ts`, komfortable Dichte (Kasterl 44/60 px, Abstand 8), Board-Spalten 300 px (`cellLeft`), Handy-Abschnitte wie `MobilePage` (Kopf 44, Abstand 12), Kalender-Woche im Stundenraster (64 px je Stunde, 15-min-Raster) bzw. mit den Zeitbereichen aus `seed.ts` als Bänder (`layoutTimeRanges`, 4 px Versatz wie `Calendar.tsx`). Zittern kommt aus `mulberry32` mit festem Seed. Die Erwartungen sind in `note` aus der Geometrie hergeleitet, nicht aus der Wiedergabe kopiert.

| Ansicht | langsam über genau eine Grenze → 1 Wechsel | Zittern ±3 px → 0 Wechsel | Zickzack mit Hysterese |
| --- | --- | --- | --- |
| board | `board-spaltenwechsel-langsam` (Geste 2) | `board-zittern-nachbarmitte` | `board-zickzack-umsortieren` (Geste 1); dazu `board-wochenwechsel-abwaerts` (Geste 3 ohne Auto-Scroll) und `board-autoscroll-wochenwechsel` (Geste 3 mit Auto-Scroll: Finger ruht, `scrollY` wächst je Frame) |
| mobile | `mobile-abschnittswechsel-langsam` | `mobile-zittern-abschnittsgrenze` | `mobile-zickzack-umsortieren` |
| calendar | `calendar-tageswechsel-langsam` (Geste 5) | `calendar-zittern-rastergrenze`; `calendar-zittern-ausgangsstelle-zeitband` (Stufe-3-Block im Band, `start` = `CAL_RANGE`, Zittern an der Ausgangsstelle – ohne `start` gäbe es einen Wechsel) | `calendar-zickzack-raster` |

Die Gegenprobe in `sequences.test.ts`: ohne Hysterese und Totzone erzeugt das Zittern an einer Grenze Wechsel; das Zittern an der Ausgangsstelle im Band ergibt nur ohne `start` einen (den Eintritt ins Band).

Neu erzeugen (nach einer Änderung am Generator):

```sh
APP_WRITE_SEQUENCES=1 npx vitest run tests/unit/sequences.test.ts          # Git Bash
$env:APP_WRITE_SEQUENCES='1'; npx vitest run tests/unit/sequences.test.ts  # PowerShell
```

Ohne die Variable prüft der Test, dass die Dateien dem Generator entsprechen.

## Echte Aufnahmen

1. Recorder einschalten: Web `?record=1` (in der Entwicklung; `seedSwitch` → `setRecorderEnabled(true)` einmal nach dem Laden), auf allen Plattformen der Schalter „Gesten aufnehmen“ im aufgeklappten Perf-HUD (Pfeil ▾ neben der HUD-Zeile).
2. Geste am Gerät ausführen. Der Controller ruft `recordPoint` (down/move/up/cancel, dazu move in jedem Auto-Scroll-Frame), `recordBegin` beim Lift mit der Geometrie und `recordTarget` bei jedem live beobachteten Zielwechsel; `recordEnd` legt die Sequenz ab.
3. Exportieren: im Perf-HUD „Letzte sichern (n)“ – Web als Download, nativ über das Teilen-Blatt. Dahinter liefert `recordingFile(getLastRecording())` Dateiname und Text, gespeichert über `saveTextFile(name, text, MIME.json)` aus `@/platform/files`.
4. Datei hier ablegen. `expected.targets` sind die live beobachteten Zielwechsel; weicht die Wiedergabe ab, rechnet der Controller anders als der Kern (oder der Kern hat sich geändert).

Alle drei Controller treffen über den Kern (Board `hitTest`/`insertionIndex`, Handy `listHitTest`, Kalender `calendarTarget`) mit den Reglern aus dem Perf-HUD (`params` trägt die Werte beim Lift); echte Aufnahmen aller Ansichten passen also zur Wiedergabe.

## Grenzen von Format v1

- **Geste 4 (Woche über die Kante, Handy) und Rand-Blättern im Kalender:** Beim Blättern wechseln Abschnitte, Scroll und Container der aktiven Seite bzw. die Tage; das Format kennt nur eine Geometrie je Sequenz. Der Recorder schließt die Aufnahme darum beim Flip ab (`recordEnd` mit Hinweis in `note`): Punkte und Zielwechsel bis zum Flip sind wiedergebbar, alles danach (auch der Drop auf der neuen Seite) fehlt. Ganze Kanten-Gesten brauchen ein Format mit Geometrie-Wechseln (etwa Version 2 mit einem Punkt-Typ „Seite“, der die nächste Geometrie aus einer Liste aktiviert); dafür müssten Handy- und Kalender-Controller beim Flip die neue Geometrie aufnehmen.
- **Löcher in der Handy-Geometrie:** Kurz nach dem Blättern hat noch nicht jedes Kasterl seine Lage gemeldet (`cardYs`/`cardHs` mit Lücken). Der Recorder hält sie als `NaN` fest und vermerkt sie in `note`; im JSON werden sie zu `null`. `parseSequence` lässt `null` dort zu, die Wiedergabe liest es als `NaN` – solche Aufnahmen lassen sich unverändert hier ablegen (Beleg: „Handy-Aufnahme mit Löchern nach der JSON-Rundreise“ in `sequences.test.ts`).
