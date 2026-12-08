# Änderungsverlauf

Was in jeder ausgelieferten Version neu ist, neueste oben. Die Versionsnummer folgt [Semantic Versioning](https://semver.org/lang/de/); dieselbe Nummer gilt für den Browser und die App.

## 1.1 · geplant

- Tagesplan: ein Tag als Zeitstrahl über alle Bereiche.
- Ein neuer Markdown-Editor.

## 1.0.9 · Dezember 2026

Zwischenversion für Browser, iPad und iPhone. Sie fasst die Arbeit seit 1.0.0 zusammen; 1.0.1 und 1.0.2 wurden nie einzeln ausgeliefert.

- **Neues Aussehen:** die Farbe Bengara (ein Rotbraun), ein neues Zeichen und App-Symbol, ruhigere Ecken und Umschalter.
- **Kopfzeile:** sechs Ansichten. „Tagesplan“ und das neue „Fotos“ zeigen bisher nur einen Hinweis. Der Editor heißt jetzt „Markdown“.
- **Kalender:** Neben dem Kalender liegt die Ablage mit Aufgaben und Kategorien, jede Spalte mit „+ Aufgabe“ und „+ Kategorie“. Die Karte zu einem Termin ist aufgebaut wie die Details.
- **Details:** Kategorie und Stufe wählt man direkt dort; verwaltet werden sie im Wochenboard am Spaltenkopf.
- **Anlegen** geht überall gleich: mit einem „+“ im Wochenboard, am Handy und im Kalender.
- **Wochenboard:** Die Wochen sind deutlich getrennt, mit großer Nummer der Kalenderwoche. Das Mausrad blättert wochenweise, und es gibt einen neuen Wochen-Wähler. Mehrere Einträge lassen sich auf einmal auswählen, auch am Handy.
- **Bedienung:** Der erste Tipp auf einen Eintrag startet das Schreiben, auch am iPad. Ziehen klappt auch, während ein Titel offen ist.
- **Text:** Lange Wörter im Titel brechen mit Trennstrich um.
- **Behoben:** ein Absturz der Pinnwand in der iOS-App und ein Absturz beim Druck auf einen Eintrag, dessen Titel gerade bearbeitet wird.

In der iOS-App bewusst einfacher als im Browser: keine Tastenkürzel und kein Rechtsklick-Menü am iPad, Bilder nur aus der App „Dateien“, ein einfacheres Textfeld für Markdown, Abgleich nur über einen iCloud-Ordner.

## 1.0.0 · November 2026

Die erste Version unter dem Namen Shoji, für Browser, iPad und iPhone (ab iOS 16.4).

- **Neuer Name und neues Design:** Symbol, gezeichneter Schriftzug, dazu das helle Design „Stein und Papier“.
- **Kopfzeile** mit den Ansichten Kalender, Wochenboard, Pinnwand und Markdown; jede Seite hat ihr eigenes Menü „Ansicht“.
- **Kalender:** Blöcke mit Detailkarte, Zeitbereiche, Termine ohne Haken. Wiederholungen und Routinen im Board und im Kalender; Export als Serie für andere Kalender.
- **Wochenboard:** Jeder Eintrag hat ein Häkchen. Spalten lassen sich anlegen, färben, umsortieren und entfernen. Fächer in den Spalten, etwa Wochentage, und das Fach „Heute“.
- **Details:** eine Leiste mit Titel, Kurznotiz, Datumsauswahl für Tag und Woche.
- **Markdown:** Bibliothek, gestaltetes Schreiben, Listen über mehrere Ebenen, mehrere Dokumente je Aufgabe, Import und Export von Markdown-Dateien.
- **Pinnwand:** Notizen, Dokumente, Aufgaben und Bilder als Karten frei ordnen und mit Pfeilen verbinden.
- **Abgleich** über einen iCloud-Ordner, Ende-zu-Ende verschlüsselt, mit Wiederherstellungsschlüssel.
- **Datenschutz der eigenen Daten:** Sicherung vor jedem Umbau der Datenbank, tägliche Sicherungen, Export und Import als ZIP.

## 0.1.0 · Oktober 2026

Der erste Stand.

- Wochenplaner als Matrix: Zeilen sind Kalenderwochen, Spalten Bereiche; Einträge anlegen, ziehen und erledigen.
- Am Handy eine Seite je Woche, dazu Kalender und Details.
- Helles und dunkles Design; noch ohne Abgleich, Dokumente und Pinnwand.
