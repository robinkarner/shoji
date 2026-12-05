<p align="center">
  <img src="bilder/symbol.png" width="112" alt="Symbol von Shoji: ein rotes Faltblatt mit aufgedruckten Karten">
</p>

<h1 align="center">Shoji</h1>

<p align="center"><strong>Ein Wochenplaner: Wochenboard und Kalender zeigen dieselben Einträge.</strong><br>
Für Browser, iPad und iPhone, gebaut aus einer gemeinsamen Codebasis.</p>

<p align="center">Ein persönliches Projekt von Robin Karner.</p>

![Wochenboard im hellen Design: Jede Zeile ist eine Kalenderwoche, jede Spalte ein Bereich wie Arbeit, Sport oder Familie](bilder/wochenboard-hell.png)

## Was ist Shoji?

Shoji plant Aufgaben und Termine in Wochen.

- **Wochenboard:** Eine Art Kanban-Board. Jede Zeile ist eine Kalenderwoche. Jede Spalte ist ein Bereich, zum Beispiel Arbeit, Sport oder Familie.
- **Kalender:** Dieselben Einträge stehen auch im Kalender, nach Tag und Uhrzeit.
- **Pinnwand:** Notizen, Dokumente, Aufgaben und Bilder frei anordnen und mit Pfeilen verbinden.
- **Markdown:** Notizen und Dokumente schreiben und an Aufgaben hängen.

Die Idee dahinter: Jeder Eintrag existiert nur einmal. Wer eine Aufgabe im Wochenboard in die nächste Woche zieht, findet sie dort auch im Kalender. Wer im Kalender eine Uhrzeit setzt, sieht sie auch im Board. Nichts muss doppelt gepflegt werden.

## So sieht es aus

Alle Bilder zeigen Beispieldaten.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="bilder/kalender-dunkel.png" width="100%" alt="Kalender im dunklen Design: eine Woche mit Zeitbereichen, links die Ablage mit ungeplanten Aufgaben">
      <br>
      <strong>Kalender:</strong> Tag, 3 Tage oder Woche. Ungeplante Aufgaben liegen links in der Ablage.
    </td>
    <td width="50%" valign="top">
      <img src="bilder/kalender-detailkarte.png" width="100%" alt="Detailkarte zu einem Termin im Kalender: Spalte, Tag, Zeitangabe, Dauer und Wiederholung">
      <br>
      <strong>Detailkarte:</strong> Ein Klick auf einen Termin öffnet seine Details direkt im Kalender.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="bilder/pinnwand-hell.png" width="100%" alt="Pinnwand mit Bild, Notizen, einem Dokument und Aufgaben, verbunden mit Pfeilen">
      <br>
      <strong>Pinnwand:</strong> Karten frei anordnen und mit Pfeilen verbinden.
    </td>
    <td width="50%" valign="top">
      <img src="bilder/markdown-hell.png" width="100%" alt="Markdown-Ansicht mit Dateiliste links und einem Dokument mit Überschriften und Checkliste">
      <br>
      <strong>Markdown:</strong> Dokumente schreiben, suchen und an Aufgaben hängen.
    </td>
  </tr>
</table>

<p align="center">
  <img src="bilder/handy-wochenboard-dunkel.png" width="220" alt="Wochenboard in Handygröße: eine Seite je Woche, die Bereiche untereinander">
  &nbsp;&nbsp;
  <img src="bilder/ipad-kalender-dunkel.png" width="330" alt="Kalender in iPad-Größe, hochkant: eine ganze Woche mit Zeitbereichen">
</p>
<p align="center"><em>Links in Handygröße, rechts in iPad-Größe (hochkant), beide im Browser aufgenommen. Die Funktionen sind gleich, die Bedienung passt sich der Größe an.</em></p>

## Wie Shoji entsteht

Robin hat Shoji erdacht, das Konzept geschrieben und steuert die Entwicklung. Den Code schreiben KI-Agenten (Claude) nach seinen Vorgaben. Die Regeln für diese Zusammenarbeit hat Robin selbst festgelegt:

- **Anforderungen:** Jede Aufgabe ist ein kleines Paket mit nummerierten Anforderungen und messbaren Abnahmekriterien.
- **Unabhängige Prüfung:** Ein zweiter Agent prüft jedes Paket gegen genau diese Liste. Sichtbare Änderungen beurteilt ein eigener Prüfer nur anhand von Bildschirmfotos aller Ansichten.
- **Entscheidungen:** Robin entscheidet über Richtung, Umfang und Auslieferung. Kleinere Entscheidungen trifft die KI selbst und legt sie offen. Bis Robin zustimmt, gelten sie als Vorschlag.
- **Tests am Gerät:** Am iPad und am iPhone prüft Robin selbst.
- **Nachvollziehbar:** Wichtige Architekturentscheidungen sind als eigene Dokumente festgehalten, jede mit Datum und Begründung.

## Funktionen

- **Wochenboard:** Einträge anlegen, abhaken und mit Maus oder Finger zwischen Wochen und Spalten ziehen. Spalten lassen sich in Fächer teilen, etwa nach Wochentagen oder in Plan, Do und Done. Mehrere Einträge auf einmal auswählen.
- **So genau wie nötig:** Jeder Eintrag gehört zu einer Woche. Tag, Zeitbereich (etwa „Vormittag“) und Uhrzeit kommen dazu, sobald man sie weiß.
- **Kalender:** Ansicht für einen Tag, drei Tage oder eine Woche. Wahlweise nach Stunden oder nach Zeitbereichen.
- **Wiederholungen und Routinen:** täglich, wöchentlich oder nach eigener Regel, mit Ausnahmen für einzelne Tage. Export als Serie für andere Kalender (ICS).
- **Pinnwand:** Karten verschieben, Größe ändern, mit Pfeilen verbinden, Bilder einfügen.
- **Markdown:** eine Bibliothek aller Dokumente, gestaltetes Schreiben, Listen mit mehreren Ebenen, Import und Export als `.md`-Datei.
- **Daten:** Alles liegt auf dem eigenen Gerät und funktioniert auch ohne Internet. Tägliche Sicherungen, Export und Import als ZIP. Abgleich zwischen Geräten über einen eigenen Ordner, verschlüsselt und ohne Konto bei Shoji. Am iPad und iPhone ist der Abgleich noch eine Vorschau.
- **Bedienung:** Rückgängig für Änderungen, Tastenkürzel im Browser, helles und dunkles Design, deutsche Silbentrennung.

## Plattformen

| Plattform | Stand |
| --- | --- |
| Browser am PC (Chrome) | Läuft und ist im eigenen Alltag im Einsatz. Hier laufen auch die automatischen Tests. |
| iPad und iPhone (App) | Version 1.0.0 ist gebaut und auf beiden Geräten installiert, ab iOS 16.4. Die Installation läuft ohne App Store, direkt vom PC aufs Gerät (Sideloading). |
| Andere Browser (Safari, Firefox) | Nicht automatisch getestet. |
| Android | Nicht getestet. |
| Windows | Keine eigene App. Shoji läuft dort im Browser. |

## Technik

- **Eine Codebasis für alle Geräte:** Expo und React Native, im Browser über react-native-web.
- **TypeScript im strengen Modus.**
- **Klare Schichten:** Ein Kern aus reinem TypeScript enthält die Regeln, etwa für Wochen, Wiederholungen, Layout und Abgleich. Er kennt keine Oberfläche und wird für sich getestet. Darüber liegen Gerätedienste und Oberfläche. Ein Linter (ESLint) prüft, dass keine Schicht Verbotenes importiert.
- **Daten auf dem Gerät:** im Browser in IndexedDB (Dexie), in der App in SQLite (Drizzle).
- **Flüssiges Ziehen:** Gesten laufen mit Reanimated und Gesture Handler. Beim Ziehen zeichnet React nichts neu, es ändern sich nur Lage und Deckkraft. In der App läuft die Bewegung auf dem UI-Thread.
- **Eigene Synchronisation ohne Server:** Jedes Gerät schreibt seine Änderungen als eigenes Protokoll in einen Ordner, den die Person schon hat: einen iCloud-Ordner oder einen Ordner auf dem PC. Eine Hybrid-Uhr (HLC) bringt die Änderungen in die richtige Reihenfolge. Konflikte werden Feld für Feld aufgelöst. Alles ist Ende-zu-Ende verschlüsselt (AES-256-GCM), mit einem Wiederherstellungsschlüssel. Für den iCloud-Ordner gibt es ein kleines eigenes Swift-Modul. Der Abgleich ist gebaut und automatisch getestet. Die Prüfung am Gerät läuft noch.

## Qualität

- **Tests auf drei Ebenen:**
  - **Logik:** Der Kern wird mit Vitest getestet, zum Teil mit zufällig erzeugten Daten (fast-check).
  - **Komponenten:** Einzelne Bausteine der Oberfläche werden ohne Browser geprüft, mit Jest und der React Native Testing Library.
  - **Browser:** Playwright bedient die App wie ein Mensch, in vier Geräteprofilen: PC, Tablet, Handy und iPad.
- **Prüfung vor jedem Commit:** Linter, Typprüfung, Logik- und Komponententests.
- **Flüssigkeit wird gemessen:** Beim Ziehen sollen höchstens 5 % der Einzelbilder (Frames) ausfallen. Im Browser wird das an der fertigen Produktionsfassung gemessen. Am iPhone und iPad steht diese Messung noch aus.
- **Sicherung vor jedem Umbau der Datenbank:** Ändert ein Update den Aufbau der Datenbank, sichert die App vorher alle Daten. Klappt die Sicherung nicht, wird nichts umgebaut. Ein Test spielt jedes Update von jedem früheren Datenstand aus durch.
- **Aus Fehlern gelernt:** In der iOS-App 1.0.0 stürzte die Pinnwand ab, obwohl alle Browser-Tests grün waren. Seitdem prüft der Rechner vor jedem Commit, ob die Gesten-Funktionen so übersetzt werden wie in der echten iOS-App.
- **Grenzen:** Die automatischen Browser-Tests laufen nur in Chrome. Safari und die App auf dem Gerät prüft ein Mensch nach einer Checkliste. Viele dieser Prüfungen stehen noch aus.

## Stand und nächste Schritte

- **Heute:** Version 1.0.0 läuft im Browser sowie auf iPad und iPhone.
- **Als Nächstes, Version 1.0.9:** eine Zwischenversion mit neuem Aussehen (eine rotbraune Hauptfarbe, ein neues Zeichen und App-Symbol) und den Verbesserungen aus dem ersten Test am Gerät. Die Bilder oben zeigen bereits dieses Aussehen.
- **Danach, Version 1.1:** der Tagesplan, also ein Tag als Zeitstrahl über alle Bereiche, und ein neuer Markdown-Editor.

„Tagesplan“ und „Fotos“ stehen in der Kopfzeile schon da. Der Tagesplan kommt mit Version 1.1, die Ansicht „Fotos“ erst später.

---

Der Quellcode ist nicht öffentlich. © 2026 Robin Karner. Alle Rechte vorbehalten.
