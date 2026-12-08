# Geprüfte Version im Browser ansehen

Hier siehst du Shoji so, wie es zuletzt geprüft wurde. Die Version läuft auf deinem Rechner, ohne Internet und ohne Entwicklungsserver.

## Voraussetzungen

- Windows.
- Node.js ist installiert (Download: https://nodejs.org).
- Der Ordner `boardy` ist ausgecheckt (von GitHub geholt).
- Einmalig im Ordner `boardy` ein Terminal öffnen und `npm ci` eingeben. Das lädt alle Pakete. Fehlt der Ordner `node_modules`, macht `start-web.bat` das beim ersten Start selbst (mit `npm install`).

## Befehl

1. Im Ordner `boardy` auf **`start-web.bat`** doppelklicken.
2. Anderer Port, falls 8085 nicht frei ist: im Terminal `start-web.bat 8090`.
3. Beenden: im schwarzen Fenster **Strg+C** drücken.

Gibt es noch keine geprüfte Version, baut `start-web.bat` sie einmalig aus dem aktuellen Commit. Das dauert eine Weile.

**Neue Version:** Baut Claude eine neue geprüfte Version (`npm run stable`), erscheint sie im laufenden `start-web.bat` einfach nach dem Neuladen im Browser (F5) – kein Neustart nötig. Nach einem eigenen Pull baust du sie selbst mit `npm run stable` (nur bei sauberem Arbeitsbaum; kamen neue Pakete dazu, vorher einmal `npm ci`). Bis das Bauen fertig ist, bleibt die alte Version erhalten.

## Erwartetes Ergebnis

- Ein schwarzes Fenster zeigt eine Zeile wie: `Shoji läuft auf http://localhost:8085 – geprüfter Stand abc1234 vom 2026-10-18 12:30 („Titel des Commits“)`. Seit Paket SN1 (Runde 13) heißt die App überall, wo du etwas liest, „Shoji“. Der Ordner heißt boardy (Name des Repos auf GitHub); deine gespeicherten Daten bleiben, auch die auf 8085 (ihre Namen im Browser heißen darum vorerst weiter boardy).
- Dein Browser öffnet sich mit `http://localhost:8085` und zeigt Shoji. Öffnet er sich nicht, gib die Adresse selbst ein.
- Das schwarze Fenster bleibt offen, solange du die App benutzt.
- `abc1234` ist die Commit-Nummer des Stands. Die Uhrzeit ist Wiener Zeit.
- Dieselbe Nummer steht in der App: Avatar oben rechts, ganz unten im Menü, in der Zeile „Shoji <Version> · Stand abc1234 · <Datum>“; ein Klick darauf kopiert die Zeile (praktisch für eine Rückmeldung). Steht dort „Entwicklungsstand (nicht geprüft)“, läuft nicht die geprüfte Version; „(geändert, nicht geprüft)“ hinter dem Stand heißt, dass der Baum bei der Version nicht sauber war.
- Die Daten dieser Version liegen nur in deinem Browser und sind getrennt vom Entwicklungsserver (Port 8082). Was dort eingegeben wurde, siehst du hier nicht. Jeder andere Port hat ebenfalls eigene Daten.

## Werbe-Version mit Beispieldaten (start-web-ad.bat, Port 8086)

Für Bilder und Videos in der Werbung gibt es eine zweite, unabhängige Version: derselbe geprüfte Bau wie oben, aber auf Port 8086 mit eigenen Daten im Browser. Beim ersten Start zeigt sie schöne Beispieldaten in der laufenden Woche. Deine Daten auf 8085 berührt sie nie, und sie gleicht nie ab.

1. Zuerst muss die geprüfte Version gebaut sein (`start-web.bat` einmal gestartet). `start-web-ad.bat` baut nie selbst; fehlt die geprüfte Version, bricht sie mit „zuerst start-web.bat starten“ ab.
2. Doppelklick auf **`start-web-ad.bat`**. Der Browser öffnet `http://localhost:8086`. Anderer Port: im Terminal `start-web-ad.bat 8090`.
3. Was du dort änderst, bleibt – auch nach F5 und nach einem Neustart.
4. **Von vorn:** zuerst das schwarze Fenster der laufenden Werbe-Version schließen (dort Strg+C), dann Doppelklick auf **`start-web-ad-neu.bat`** (oder `start-web-ad.bat neu`), dann F5. Die Beispieldaten kommen neu, passend zu heute. Läuft die alte noch, meldet das neue Fenster „Die Werbe-Version läuft schon in einem anderen Fenster …“ und setzt nichts zurück.
5. **An einem neuen Tag vor einer Aufnahme zuerst `start-web-ad-neu.bat` starten** (das Fenster vom Vortag vorher schließen) – sonst passen Woche und Wochentag nicht mehr zu heute.
6. Eine neu gebaute geprüfte Version erscheint nach F5 auch auf 8086.

Meldet das Fenster „Diese Version enthält keine Beispieldaten (werbung/kennung.json fehlt)“, ist die geprüfte Version älter als die Werbe-Version: Meldung weitergeben, die nächste Auslieferung bringt sie mit.

## Datenbank-Hebung

Manche neue Version speichert deine Daten anders. Dann hebt sie beim ersten Start die Daten in deinem Browser auf Port 8085 auf eine neue Datenversion. Das gibt es seit Paket 13 (Datenversion 1 → 2, Fächer in den Spalten); danach kamen Datenversion 3 (Paket 15b, Dokumente als eigene Objekte), Datenversion 4 (Paket 17a, Pinnwand), Datenversion 5 (Runde 13, Paket S6, Bilder) und Datenversion 6 (Runde 13, Los U, gemeinsame Datenstufe für Termine, Fächer-Arten, Etiketten, Routinen und Verbindungen). Die aktuelle Datenversion ist 6; alle Stufen stehen in der Tabelle unten.

- **Vorher legt Shoji selbst eine Sicherung an.** Du musst nichts tun.
- **Danach erscheint einmal ein Hinweis:** „Daten auf Version <n> gehoben · Sicherung vom <Datum, Uhrzeit> liegt bereit“ (<n> ist die neue Datenversion, heute 6).
- **Scheitert die Sicherung, wird nichts gehoben.** Shoji zeigt dann eine Meldung mit zwei Knöpfen: „Sicherung als Datei speichern“ und „Trotzdem öffnen“. „Trotzdem öffnen“ hebt ohne Sicherung. Speichere vorher die Datei und melde die Meldung.

**Rückweg zum Stand vor der Hebung:** Einstellungen › Daten › „Sicherungen“, Zeile „Sicherung vor Hebung“, Knopf „Wiederherstellen …“. Die Zeile nennt Datum, Uhrzeit, die Versionen (zum Beispiel „Version 1 → 2“) und die Zahl der Elemente. Shoji fragt nach; mit „Ja, wiederherstellen“ ersetzt die Sicherung die jetzigen Daten (vorher sichert Shoji den jetzigen Stand). Was du nach der Hebung eingegeben hast, ist danach weg. Shoji behält die letzten drei solchen Sicherungen.

**Tägliche Sicherungen (seit Paket K3, Runde 13):** Etwa 5 Sekunden nach dem Start ohne Eingabe sichert Shoji einmal am Tag alle Daten, wenn sich seit der letzten Sicherung etwas geändert hat (die letzten sieben bleiben), dazu vor „Importieren“, „Alles löschen“, Testdaten und „Wiederherstellen“ (die letzten drei). Bilder sind nicht enthalten. Die Liste steht in Einstellungen › Daten › „Sicherungen“, mit „Jetzt sichern“, „Wiederherstellen …“, „Herunterladen“ und „Löschen …“.

**Nicht auf eine ältere Version zurückgehen.** Bei einer Hebung, die nur etwas hinzufügt, öffnet eine ältere Version die Daten in Chrome noch (geprüft in Paket 15-0); für andere Hebungen und für die Apps ist das nicht geprüft. Bleib bei der neuesten Version und nimm den Rückweg über die Sicherung.

**Datenversion:** Für jedes Paket, das die Datenversion hebt, trägt der Bau des Pakets hier eine Zeile ein, bevor die geprüfte Version gebaut wird (`npm run stable`).

| Datenversion | seit | Was neu ist |
| --- | --- | --- |
| v1 | Anfang | – |
| v2 | Paket 13 (Runde 12, Los B, 2026-10-20) | Fächer je Spalte; erste Hebung mit Sicherung |
| v3 | Paket 15b (Runde 12, Los C) | Dokumente als eigene Objekte: Art (Notiz oder Dokument), Farbe, Verzeichnis der Dokumente für Bibliothek und Suche |
| v4 | Paket 17a (Runde 12, Los C) | Pinnwand: Pinnwände und ihre Karten (Notizen, Dokumente, Aufgaben); beim ersten Start entsteht die Pinnwand „Allgemein“ |
| v5 | Paket S6 (Runde 13, Los S) | Bilder: ein Verzeichnis der Bilder und welches Dokument sie zeigt; die Bilder selbst liegen in einer eigenen Ablage des Browsers (nicht in den Daten, nicht in der Sicherung) |
| v6 | Pakete U5 und W1 (Runde 13, Los U, gemeinsam) | Eine Stufe für das ganze Los: Termin (Kasterl ohne Haken), Art der Fächer (Wochentage, Projekt), Etiketten, Routinen (Regeln, Tage, Wochen-Kasterl) und Verbindungen zwischen Pinnwand-Karten mit der Form einer Notiz. Die Oberfläche dafür kommt mit den folgenden Paketen; nach der Hebung sieht alles aus wie vorher |

Paket G17 (Runde 13, Los M): Datenversion bleibt 6; Sync-Schema 6, native Migration 0006; keine Hebung im Web, darum keine automatische Sicherung.

Die Sicherungen liegen in einer eigenen Ablage des Browsers (`boardy-backups`). Paket K3 (Runde 13, Los K) hob nur diese Ablage auf ihre Version 2 (Köpfe und Teile der täglichen Sicherungen); die Datenversion bleibt 6, die Sicherungen vor einer Hebung bleiben lesbar.

## Was zu melden ist

Melde diese Punkte, am besten alle sechs:

1. Die **Commit-Nummer** aus dem schwarzen Fenster (die sieben Zeichen hinter „geprüfter Stand“).
2. **Gerät, Browser und Fenstergröße** (zum Beispiel: Windows-PC, Chrome, Fenster halb breit; oder Handy hochkant).
3. **Was du getan hast**, Schritt für Schritt.
4. **Was du erwartet hast.**
5. **Was stattdessen passiert ist.**
6. Ein **Bildschirmfoto** (Windows: Windows-Taste + Umschalt + S).

Für einen Handtest aus `tests/HANDTESTS.md` genügen die Nummer und „passt“ oder „passt nicht: …“ mit dem, was du gesehen hast.

## Typische Probleme

Die Meldungen stehen so im Fenster. Bleibt das Fenster stehen, lies die letzte Zeile.

| Meldung | Was es heißt | Was tun |
| --- | --- | --- |
| `Node.js fehlt - bitte von https://nodejs.org installieren.` | Node.js ist nicht installiert. | Node.js installieren, dann `start-web.bat` neu starten. |
| `Port 8085 ist schon belegt – läuft Shoji dort bereits? Sonst anderen Port angeben: start-web.bat 8090` | Ein anderes Programm oder ein zweites Shoji-Fenster nutzt den Port. | Läuft schon ein Fenster, öffne darin die Adresse im Browser. Sonst `start-web.bat 8090`. |
| `Der Arbeitsbaum hat nicht committete Änderungen …` | Im Ordner liegen nicht gesicherte Änderungen. | Nichts erzwingen. Meldung weitergeben. |
| `Export fehlgeschlagen – die bisherige geprüfte Version bleibt.` | Das Bauen ist gescheitert; die alte Version läuft weiter. | Die Zeilen darüber im Fenster melden. |
| `Installation fehlgeschlagen.` oder `Bauen fehlgeschlagen.` | `npm install` bzw. `npm run stable` ist abgebrochen. | Die Zeilen darüber im Fenster melden. |
| `Keine geprüfte Version gefunden (.stable fehlt). Bauen mit: npm run stable` | Es gibt noch keine gebaute Version. | `npm run stable` eingeben (nur bei sauberem Arbeitsbaum). |

## Was ist neu in dieser Version?

Was sich je Aufgabe geändert hat, steht in `docs/AENDERUNGEN.md` (neueste oben).
