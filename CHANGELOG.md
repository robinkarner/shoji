# Änderungsverlauf

Was in jeder ausgelieferten Version neu ist, neueste oben. Die Versionsnummer folgt [Semantic Versioning](https://semver.org/lang/de/); dieselbe Nummer gilt für den Browser und die App.

## 1.1 · geplant

- Tagesplan: ein Tag als Zeitstrahl über alle Bereiche.
- Ein neuer Markdown-Editor.

## 1.0.11 · Dezember 2026

Zwischenversion nur fürs Web. Die gespeicherten Daten bleiben, wie sie sind.

- **Tagesplan (erste Fassung):** der Tag als Zeitstrahl mit Zeitbereichen, Terminen und Aufgaben, freier Zeit dazwischen und einer Linie für jetzt. Die Bedienung kann sich noch ändern; der Vorrat neben dem Tag kommt mit der nächsten Version.
- **Schreiben am iPad:** Die Rücktaste der Bildschirmtastatur löscht beim Schreiben eines Titels nur ein Zeichen und fragt nie mehr, ob der Eintrag gelöscht werden soll.
- **Web-App auf dem Home-Bildschirm:** Am iPad und iPhone beginnt die Kopfzeile unter dem Streifen, den das System oben verwischt; sie ist wieder scharf.
- **Eigener Server:** App und Abgleich laufen auf Wunsch von einem eigenen kleinen Server unter einer Adresse, die App startet auch ohne Verbindung und meldet „Neue Version da · Jetzt laden“.
- **Zwei Fenster:** Zwei Fenster oder Tabs halten sich gegenseitig aktuell, auch beim Abgleich, ohne dass etwas verloren geht.
- **Import:** „Zusammenführen“ und „Als Kopie“ lassen nichts mehr still aus und sagen vorher, was passiert.
- **Kleines:** Anlege-Ring, Uhrzeit im Bereich, Kopf beim Bearbeiten einer Spalte, Ansichtswahl; das Abhaken im Board ist schneller.

Noch nicht dabei: ruhigeres Öffnen und Schließen der Leiste am iPad, eine aufgeräumte Ablage im Kalender, die Pinnwand mit dem Finger und der neue Editor.

## 1.0.10 · Dezember 2026

Zwischenversion mit Fehlerbehebungen, vor allem beim Ziehen, Anlegen und Schreiben. Die gespeicherten Daten bleiben, wie sie sind.

- **Im Browser:** Shoji läuft jetzt ohne Installation unter [robinkarner.github.io/shoji](https://robinkarner.github.io/shoji/), immer in der aktuellen Version.
- **Ziehen:** Ein Eintrag landet auch in einer leeren Woche dort, wo man ihn loslässt. Gelöscht wird er nur auf dem roten Streifen „Löschen“. Am Rand blättert das Board erst langsam und mit längerem Halten schneller.
- **Anlegen:** Ein Klick auf eine freie Fläche, und man kann gleich tippen; der Eintrag steht dort mit vollem Namen. Ein Rückgängig nimmt das Anlegen samt Namen zurück.
- **Titel:** Er steht in Eintrag und Leiste gleichzeitig und zeigt beim Tippen an beiden Stellen dasselbe. Ein Wechsel zwischen beiden verliert nichts.
- **Mit dem Finger:** Langes Halten auf dem Titel hebt den Eintrag zum Ziehen, auch wenn er gewählt ist. Ein Tipp setzt die Schreibmarke an die Stelle.
- **Hochscrollen** in die Vergangenheit läuft am iPad ohne Stillstand. Wochen aus einem anderen Jahr tragen das Jahr („’25“).
- **Protokoll für die Fehlersuche:** Neu ganz unten in den Einstellungen. Es zeichnet am Gerät auf, wenn das Board hängt oder springt, ohne Titel, und ist nach einem Neustart wieder aus.
- **Leiste:** Sie öffnet am iPad ruhiger; die Leiste rechts überdeckt nichts mehr.
- **Pinnwand:** Fett, Listen und Code ersetzen keinen Text mehr. Die Schreibmarke landet, wo man tippt, und der untere Griff ist auch beim Schreiben da.
- **Kleinigkeiten:** viele Korrekturen in Pinnwand, Leiste und Kalenderkopf.

In der iOS-App gehen Tastenkürzel wie N oder Strg+Z weiterhin nicht, im Browser schon.

Bekannt: Am PC kann das Board beim sehr schnellen Mausrad kurz leer aussehen. Selten zeigt der Kalender nach dem Hochscrollen im Board dieselbe Woche ein Jahr zu früh; „Zur aktuellen KW“ hilft.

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
