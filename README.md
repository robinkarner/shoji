<p align="center">
  <img src="bilder/symbol-dunkel.png" width="96" alt="Symbol von Shoji: ein rotes Faltblatt mit aufgedruckten Karten auf dunklem Grund">
</p>

<h1 align="center">Shoji</h1>

<p align="center">Ein Wochenplaner, in dem Board und Kalender dieselbe Woche zeigen.<br>
Für Browser, iPad und iPhone.</p>

Shoji plant Aufgaben und Termine an einem Ort. Jede Zeile des Boards ist eine Kalenderwoche, jede Spalte ein Bereich wie Arbeit, Sport oder Zuhause. Sobald ein Eintrag einen Tag oder eine Uhrzeit hat, steht er auch im Kalender, als derselbe Eintrag und nicht als Kopie.

![Wochenboard im dunklen Design: Zeilen sind Kalenderwochen, Spalten sind Bereiche wie Arbeit, Sport, Familie & Freunde, Zuhause und Projekte. Der Termin „Kino mit Tim“ ist markiert.](bilder/wochenboard-dunkel.png)

![Dieselbe Woche im Kalender, gegliedert in Vormittag, Mittagspause, Nachmittag und Abend. Links die Ablage mit Aufgaben ohne Tag. „Kino mit Tim“ ist wieder markiert.](bilder/kalender-woche-dunkel.png)

<p align="center"><em>Oben das Wochenboard, darunter dieselbe Woche als Kalender. „Kino mit Tim“ ist zur Verdeutlichung markiert.</em></p>

## So funktioniert es

Ein Eintrag braucht am Anfang nur eine Woche. Tag, Zeitbereich oder Uhrzeit kommen dazu, sobald man sie kennt. Zieht man eine Aufgabe im Board in die nächste Woche, wandert sie im Kalender mit. Setzt man im Kalender eine Uhrzeit, steht sie auch auf der Karte im Board. Was noch keinen Tag hat, wartet links in der Ablage und lässt sich in den Kalender ziehen.

Der Kalender zeigt einen Tag, drei Tage oder eine Woche, wahlweise nach Stunden oder nach eigenen Zeitbereichen wie „Vormittag“ und „Abend“. Unter jedem Bereich steht, wie viel davon schon verplant ist.

## Notizen und Dokumente

![Markdown-Ansicht: links die Bibliothek mit Dokumenten und farbigen Notizen, rechts das Dokument „Skiwochenende“ mit Zitat, Vergleichstabelle und Packliste](bilder/markdown-dunkel.png)

Zu vielen Aufgaben gehört etwas Text: ein Vergleich, eine Packliste, ein Rezept. Dafür gibt es eine Bibliothek mit Markdown-Dokumenten und kurzen Notizen. Ein Dokument kann an mehreren Aufgaben hängen. Das „Skiwochenende“ hängt an „Hütte suchen“ und an „Hütte buchen“. Tabellen, Zitate und Checklisten werden gesetzt angezeigt, `.md`-Dateien lassen sich importieren und exportieren.

## Pinnwand

![Pinnwand „Skiwochenende“: ein Bild der Hütte, die Notiz „Wer fährt mit?“, das Dokument als Karte, die Aufgaben von „Hütte suchen“ bis zur Hüttenkasse mit Pfeilen verbunden, daneben ein Pistenplan und die Notiz „Samstag: rodeln!“](bilder/pinnwand-dunkel.png)

Für alles, was noch keine feste Ordnung hat: Bilder, Notizen, Dokumente und Aufgaben liegen als Karten nebeneinander. Man schiebt sie frei herum, ändert ihre Größe und verbindet sie mit Pfeilen. Die Aufgaben auf der Pinnwand sind dieselben wie im Board.

## Was sonst noch drinsteckt

- Wiederholungen und Routinen, mit Ausnahmen für einzelne Tage
- Spalten mit Fächern, etwa nach Wochentagen oder in Plan, Do und Done
- Am Handy und am iPad passt sich die Bedienung an, die Funktionen sind dieselben
- Läuft offline. Die Daten liegen auf dem eigenen Gerät, ohne Konto und ohne Server
- Abgleich zwischen Geräten über einen Ordner, Nextcloud/WebDAV oder ein privates GitHub-Repository, Ende-zu-Ende verschlüsselt
- Export als ZIP in offenen Formaten: Markdown, iCalendar (ICS), JSON Canvas
- Helles und dunkles Design, Rückgängig, Tastenkürzel im Browser

## Ausprobieren

Mit Node.js 22 und npm, im Projektordner:

```bash
npm ci
npm run export:web
node scripts/serve-werbung.mjs --dir dist --port 8090 --neu
```

Dann läuft Shoji unter `http://localhost:8090`, mit Beispieldaten für die aktuelle Woche. `npm run web` startet stattdessen den Entwicklungsserver mit leerem Planer, `npm run check` führt Linter, Typprüfung und die schnellen Tests aus.

## Ausblick

Shoji ist ein eigenes Projekt, an dem ich weiterbaue, wenn ich Lust habe. Hier liegt Version 1.0.9, neue Stände kommen ab und zu dazu. Geplant sind noch ein paar Ausbauschritte:

- **Tagesplan:** ein Tag als Zeitstrahl über alle Bereiche
- **Neuer Markdown-Editor**, näher an einer Textverarbeitung
- **Feinschliff** in der Bedienung, vor allem mit dem Finger am iPad und am Handy
- **Eigene Farben** für die Bereiche
- **Hosting:** irgendwann eine Version im Netz, die man ohne Installation öffnet, mit Konto und Abgleich in Echtzeit
- **Vielleicht:** eine Anbindung für KI, etwa über das Model Context Protocol (MCP)

Was sich je Version geändert hat, steht im [Änderungsverlauf](CHANGELOG.md).

---

Der Quellcode ist zur Ansicht veröffentlicht, es gibt keine Open-Source-Lizenz. Die Bilder zeigen erfundene Beispieldaten. © 2026 Robin Karner. Alle Rechte vorbehalten.
