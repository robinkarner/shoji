# Eingefrorene Sync-Ordner

Ein Ordner je ausgelieferter Version, so wie die App ihn in den Sync-Ordner schreibt (Paket r13-st1, Anforderung 1). Jeder spätere Stand der App muss jeden dieser Ordner lesen: `tests/unit/syncVersions.test.ts` tritt mit dem Wiederherstellungsschlüssel bei und erwartet genau die Daten der Version (Prüfsumme), nichts in der Quarantäne und die Bilder ganz.

## 1.0.0

Drei Geräte (iPad legt an, PC und Mac treten bei), verschlüsselt wie in der App: Spalten mit „Heute“, ein Zeitbereich, eine Kategorie, eine Routine mit Notiz und erledigtem Tag, ein Wochen-Kasterl, Elemente mit Dauer, Uhrzeit, Termin, erledigt, ein verknüpftes Dokument, die Pinnwand, zwei Bilder (eines mit Vorschau). Dazu Log-Abschnitte (`<id>.<n>.jsonl`), eine Verdichtung, eine Notiz mit Konfliktkopie und älterem Titel (P-SR2-5) und ein Kopie-Dokument eines Texts über 200 kB (P-SR2-3). Etwa 700 KB, fast alles die beiden großen Texte.

- **Eingefroren:** Ab 1.0 ist das Format fest. Der Ordner wird nie überschrieben oder neu erzeugt; der Test prüft Namen und Inhalt jeder Datei. Eine neue Version bekommt einen eigenen Ordner mit ihrer Nummer.
- **Wiederherstellungsschlüssel:** steht nur im Test, nie im Ordner.
- **Zeilenenden:** Der Test liest die Dateien mit LF; ein Checkout mit CRLF ändert nichts am Ergebnis.

## 1.0.0-neue-kennung

Derselbe Arbeitsbereich wie 1.0.0, nur nennt `manifest.json` die Kennung von heute (`kalender-kanban-sync` statt `boardi-sync`, Paket r13-rb1 nach Robin N191); einmal aus demselben Erzeuger geschrieben, ebenso eingefroren und mit denselben Prüfungen in `syncVersions.test.ts`. Der Ordner 1.0.0 bleibt mit der alten Kennung als Beleg, dass sie lesbar bleibt.

## Erzeuger

`erzeugen.ts` baut den Ordner deterministisch (feste Uhr, Zufall aus einer Saat): zweimal ausgeführt entstehen dieselben Bytes. Er schreibt nur in die Werkstatt, außer ein Ziel wird ausdrücklich genannt; die Kennung im Manifest ist der zweite Parameter (Standard: die von heute). In `tests/fixtures/sync/1.0.0/` schreibt er nie, er bricht dort ab:

```
npx vitest run --config tests/fixtures/sync/vitest.erzeugen.mts
SYNC_FIXTURE_KENNUNG=boardi-sync npx vitest run --config tests/fixtures/sync/vitest.erzeugen.mts
SYNC_FIXTURE_ZIEL=tests/fixtures/sync/<version> npx vitest run --config tests/fixtures/sync/vitest.erzeugen.mts
```

Ohne Ziel landet der Ordner unter `.werkstatt/sync-fixture/<kennung>/`, dazu `.werkstatt/sync-fixture/erzeugt-<kennung>.json` mit Schlüssel, Prüfsumme und Dateiliste. Mit der alten Kennung entsteht byte-gleich der Ordner 1.0.0 (Vergleich ohne Zeilenenden, r13-rb1). Für eine neue Version: Erzeuger kopieren oder ergänzen, in einen neuen Ordner schreiben, Schlüssel und Prüfsummen in `syncVersions.test.ts` eintragen.
