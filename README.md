<p align="center">
  <img src="bilder/symbol-dunkel.png" width="112" alt="Symbol von Shoji: ein rotes Faltblatt mit aufgedruckten Karten auf dunklem Grund">
</p>

<h1 align="center">Shoji</h1>

<p align="center"><strong>Ein Wochenplaner: Wochenboard und Kalender zeigen dieselben Einträge.</strong><br>
Für Browser, iPad und iPhone, aus einer gemeinsamen Codebasis.</p>

<p align="center">
  <img alt="Version 1.0.9" src="https://img.shields.io/badge/Version-1.0.9-b5432f">
  <img alt="Plattformen: Browser, iPad, iPhone" src="https://img.shields.io/badge/Plattformen-Browser%20%C2%B7%20iPad%20%C2%B7%20iPhone-555">
  <img alt="Expo SDK 57 mit React Native" src="https://img.shields.io/badge/Expo%20SDK-57-555">
  <img alt="TypeScript im strengen Modus" src="https://img.shields.io/badge/TypeScript-strict-3178c6">
</p>

<p align="center">Ein persönliches Projekt von Robin Karner.</p>

Aufgaben stehen oft in einer Liste und Termine in einem Kalender. Dabei geht leicht der Überblick verloren. Shoji versucht, beides an einem Ort zu halten: Die Woche ist ein Board mit Spalten für die eigenen Bereiche, und dieselben Einträge stehen auch im Kalender. Shoji entsteht im eigenen Alltag und wird dort benutzt.

![Wochenboard im dunklen Design: Jede Zeile ist eine Kalenderwoche, jede Spalte ein Bereich wie Arbeit, Sport, Familie, Zuhause oder Projekte](bilder/wochenboard-dunkel.png)

<p align="center"><em>Das Wochenboard. Jede Zeile ist eine Kalenderwoche, jede Spalte ein Bereich.</em></p>

## Inhalt

- [Was ist Shoji?](#was-ist-shoji)
- Ansichten: [Kalender](#kalender), [Markdown](#markdown), [Pinnwand](#pinnwand), [Handy und iPad](#am-handy-und-am-ipad)
- [Funktionen](#funktionen)
- [Daten und Abgleich](#daten-und-abgleich)
- [Plattformen](#plattformen)
- [Technik](#technik) und [Projektaufbau](#projektaufbau)
- [Selbst ausprobieren](#selbst-ausprobieren)
- [Wie geprüft wird](#wie-geprüft-wird)
- [Wie Shoji entsteht](#wie-shoji-entsteht)
- [Stand und geplante Erweiterungen](#stand-und-geplante-erweiterungen)

## Was ist Shoji?

Shoji plant Aufgaben und Termine in Wochen. Jeder Eintrag existiert nur einmal. Er erscheint aber an mehreren Stellen:

- **Wochenboard:** eine Art Kanban-Board. Jede Zeile ist eine Kalenderwoche, jede Spalte ein Bereich, zum Beispiel Arbeit oder Sport.
- **Kalender:** dieselben Einträge nach Tag und Uhrzeit.
- **Markdown:** Notizen und Dokumente, die man an Aufgaben hängen kann.
- **Pinnwand:** Karten frei anordnen, etwa Notizen, Dokumente, Aufgaben und Bilder.

Wer eine Aufgabe im Wochenboard in die nächste Woche zieht, findet sie dort auch im Kalender. Wer im Kalender eine Uhrzeit setzt, sieht sie auch im Board. Nichts muss doppelt gepflegt werden.

Alle Bilder zeigen Beispieldaten im dunklen Design. Sie stammen aus Version 1.0.9.

## Kalender

![Kalender in der Wochenansicht: sieben Tage, gegliedert in Zeitbereiche wie Vormittag und Abend, links die Ablage mit ungeplanten Aufgaben](bilder/kalender-woche-dunkel.png)

Der Kalender zeigt einen Tag, drei Tage oder eine Woche. Man wählt, ob die Tage nach Stunden oder nach Zeitbereichen gegliedert sind, etwa „Vormittag“ oder „Abend“. Unter jedem Zeitbereich steht, wie viel davon schon verplant ist. Links liegt die Ablage. Dort warten Aufgaben, die noch keinen Tag haben. Man zieht sie einfach in den Kalender.

## Markdown

![Markdown-Ansicht: links die Liste der Dokumente mit Suche, rechts das Dokument „Fotobuch“ mit Überschriften, Liste und Checkliste](bilder/markdown-dunkel.png)

Hier schreibt man Notizen und Dokumente. Links steht die Bibliothek mit Suche. Dokumente lassen sich an Aufgaben hängen, auch mehrere an eine Aufgabe. Überschriften, Listen und Checklisten werden gestaltet angezeigt. Dateien im Format `.md` lassen sich importieren und exportieren.

## Pinnwand

![Pinnwand mit Karten in ordentlichen Fächern: ein Bild und eine Notiz, ein Dokument, zwei Aufgaben und eine Notiz, eine Notiz mit einem Pfeil zur Aufgabe „Hütte suchen“](bilder/pinnwand-dunkel.png)

Auf der Pinnwand liegen Notizen, Dokumente, Aufgaben und Bilder als Karten. Man ordnet sie frei an, ändert ihre Größe und verbindet sie mit Pfeilen, wo es hilft. Im Beispiel klärt die Notiz „Wer fährt mit?“, wie groß die Hütte sein muss. Deshalb führt ein Pfeil von ihr zur Aufgabe „Hütte suchen“.

## Am Handy und am iPad

<p align="center">
  <img src="bilder/handy-wochenboard-dunkel.png" width="220" alt="Wochenboard in Handygröße: eine Seite je Woche, die Bereiche untereinander">
  &nbsp;&nbsp;
  <img src="bilder/ipad-kalender-dunkel.png" width="330" alt="Kalender in iPad-Größe, hochkant: eine ganze Woche mit Zeitbereichen">
</p>
<p align="center"><em>Links in Handygröße, rechts in iPad-Größe (hochkant). Beide Bilder sind im Browser in dieser Größe aufgenommen. Die Funktionen sind gleich, die Bedienung passt sich an.</em></p>

## Funktionen

- **Wochenboard:** Einträge anlegen, abhaken und mit Maus oder Finger zwischen Wochen und Spalten ziehen. Spalten lassen sich in Fächer teilen, etwa nach Wochentagen oder in Plan, Do und Done. Mehrere Einträge auf einmal auswählen.
- **So genau wie nötig:** Jeder Eintrag gehört zu einer Woche. Tag, Zeitbereich und Uhrzeit kommen dazu, sobald man sie weiß.
- **Kalender:** ein Tag, drei Tage oder eine Woche. Wahlweise nach Stunden oder nach Zeitbereichen.
- **Wiederholungen und Routinen:** täglich, wöchentlich oder nach eigener Regel, mit Ausnahmen für einzelne Tage.
- **Markdown:** eine Bibliothek aller Dokumente, gestaltetes Schreiben, Listen mit mehreren Ebenen.
- **Pinnwand:** Karten verschieben, Größe ändern, mit Pfeilen verbinden, Bilder einfügen.
- **Bedienung:** Rückgängig für Änderungen, Tastenkürzel im Browser, helles und dunkles Design, deutsche Silbentrennung.

## Daten und Abgleich

### Wo die Daten liegen

Alle Daten liegen auf dem eigenen Gerät. Shoji funktioniert auch ohne Internet. Im Browser liegen die Daten in der Datenbank des Browsers (IndexedDB), in der App in einer SQLite-Datenbank. Es gibt kein Konto bei Shoji und keinen Server von Shoji.

### Sicherungen

- Die App legt täglich eine Sicherung an. Man kann sie wiederherstellen.
- Ändert ein Update den Aufbau der Datenbank, sichert die App vorher alle Daten. Klappt die Sicherung nicht, wird nichts umgebaut.

### Export und Import

- **Alles als ZIP-Datei:** Der Export ist auch ohne Shoji lesbar. Darin liegen die Daten als JSON, jedes Dokument als eigene Markdown-Datei, jede Pinnwand als JSON-Canvas-Datei, der Kalender als ICS-Datei und die Bilder als Originaldateien. Eine Liste mit Prüfsummen zeigt, ob alle Dateien vollständig sind.
- **Import:** eine solche ZIP-Datei, einzelne Markdown-Dateien oder ein ganzer Ordner mit Markdown-Dateien als ZIP, etwa aus Obsidian.
- **Kalender-Export:** Termine als ICS-Datei für andere Kalender-Apps, für eine Spalte oder für alle. Mit kommt jeder Eintrag, der einen Tag hat. Wiederholungen kommen als echte Serie mit.

### Abgleich zwischen Geräten

Shoji gleicht ohne eigenen Server ab. Jedes Gerät schreibt seine Änderungen als eigenes Protokoll in einen Speicherort, den man schon hat. Die anderen Geräte lesen es von dort.

- **Reihenfolge:** Jede Änderung bekommt einen Zeitstempel, der auch dann stimmt, wenn die Uhren der Geräte nicht genau gleich gehen (eine sogenannte hybride logische Uhr). So kommen die Änderungen in die richtige Reihenfolge.
- **Konflikte:** Ändern zwei Geräte denselben Eintrag, wird Feld für Feld entschieden. Bei Dokumenten bleiben gleichzeitige Fassungen erhalten.
- **Verschlüsselung:** Alles ist Ende-zu-Ende verschlüsselt (AES-256-GCM). Der Speicherort sieht nur verschlüsselte Dateien. Für den Notfall gibt es einen Wiederherstellungsschlüssel. Ihn hat nur die Person selbst.

Welche Speicherorte es heute gibt:

| Speicherort | Wo | Stand |
| --- | --- | --- |
| Ordner auf dem PC | Browser am PC (Chrome oder Edge) | Wählbar. Der Ordner kann zum Beispiel im Programm von OneDrive, Dropbox, Google Drive oder iCloud für Windows liegen. |
| Nextcloud / WebDAV | Browser | Wählbar. Auch für andere WebDAV-Server, etwa ownCloud, Koofr oder Synology. Anmeldung mit App-Passwort. |
| GitHub | Browser | Wählbar. Ein privates Repository mit eigenem Zugriffsschlüssel; jeder Abgleich wird ein Commit. |
| iCloud-Ordner | iPad und iPhone (App) | Als Vorschau einschaltbar. In der App ist das heute der einzige Weg. |
| OneDrive, Dropbox, Google Drive | Browser | Die Anmeldung beim Anbieter ist gebaut, aber noch nicht freigeschaltet. |

Der Abgleich ist gebaut und automatisch getestet. Die Erprobung im Alltag läuft noch.

### Offene Formate und Standards

Shoji nutzt verbreitete, offene Formate. So bleiben die Daten auch außerhalb der App lesbar.

| Format oder Standard | Wofür |
| --- | --- |
| iCalendar (ICS) | Termine und Serien für andere Kalender-Apps |
| Markdown mit YAML-Kopf | Dokumente und Notizen, im Export und beim Import |
| JSON | die Daten im Export |
| ZIP | Export und Import als eine Datei |
| JSON Canvas | Pinnwände im Export |
| WebDAV | Abgleich über Nextcloud und ähnliche Server |
| AES-256-GCM | Verschlüsselung beim Abgleich |
| OAuth 2.0 mit PKCE | Anmeldung bei OneDrive, Dropbox und Google Drive (gebaut, noch nicht freigeschaltet) |

## Plattformen

| Plattform | Stand |
| --- | --- |
| Browser am PC (Chrome) | Läuft und ist im eigenen Alltag im Einsatz. Hier laufen auch die automatischen Tests. |
| iPad und iPhone (App) | Ab iOS 16.4. Die Installation läuft ohne App Store, direkt vom PC aufs Gerät. |
| Andere Browser (Safari, Firefox) | Nicht automatisch getestet. |
| Android | Nicht getestet. |
| Windows | Keine eigene App. Shoji läuft dort im Browser. |

## Technik

- **Eine Codebasis für alle Geräte:** Expo und React Native, im Browser über react-native-web.
- **TypeScript im strengen Modus.**
- **Klare Schichten:** Ein Kern aus reinem TypeScript enthält die Regeln, etwa für Wochen, Wiederholungen, Layout und Abgleich. Er kennt keine Oberfläche und wird für sich getestet. Darüber liegen Gerätedienste und Oberfläche. Ein Linter achtet darauf, dass keine Schicht Verbotenes importiert.
- **Flüssiges Ziehen:** Gesten laufen mit Reanimated und Gesture Handler. Beim Ziehen zeichnet React nichts neu, es ändern sich nur Lage und Deckkraft.
- **iCloud-Ordner:** Für den Zugriff auf den Ordner in der App gibt es ein kleines eigenes Swift-Modul.

| Bereich | Bausteine |
| --- | --- |
| App und Navigation | Expo SDK 57, React Native 0.86, React 19.2, react-native-web 0.21, Expo Router |
| Gesten und Bewegung | React Native Reanimated 4, react-native-worklets, Gesture Handler 2 |
| Daten | Dexie 4 (IndexedDB) im Browser, expo-sqlite mit Drizzle ORM in der App |
| Zustand der Oberfläche | Zustand 5 |
| Markdown | CodeMirror 6 im Browser, react-native-enriched-markdown in der App |
| Tests | Vitest, Jest mit jest-expo und Testing Library, Playwright |
| Werkzeuge | ESLint mit eigenen Grenzregeln, eigene Prüfwachen (zum Beispiel für Worklets), GitHub Actions |

Die genauen Versionen stehen in `package.json` und sind in `package-lock.json` festgeschrieben.

### Projektaufbau

```text
src/
  app/          Seiten und Navigation (Expo Router)
  core/         Regeln in reinem TypeScript: Wochen, Wiederholungen, Kalender, Layout,
                Pinnwand, Speicher, Export und Import, Abgleich, Verschlüsselung
  ui/           Oberfläche: Wochenboard, Kalender, Pinnwand, Markdown, Details, Ziehen, Design
  platform/     Gerätedienste: Dateien, Sicherungen, Speicherorte für den Abgleich, Zwischenablage
  dev/          Hilfen für Entwicklung und Messung
modules/        eigenes Swift-Modul für den iCloud-Ordner
drizzle/        Migrationen der App-Datenbank (SQLite)
tests/
  unit/         Tests des Kerns und der Werkzeuge (Vitest)
  components/   Tests einzelner Bausteine der Oberfläche (Jest, jest-expo)
  web/          Tests im Browser in vier Größen (Playwright)
  fakes/        Nachbildungen der Speicherorte: WebDAV, GitHub, OneDrive, Dropbox, Google Drive, iCloud
  fixtures/     Testdaten, etwa Abgleich-Protokolle einer früheren Version
  sequences/    aufgezeichnete Zieh-Bewegungen für wiederholbare Tests
  perf/tools/   Werkzeuge zum Messen der Flüssigkeit
  browser/, ipad/, iphone/, android/   Anleitungen für Prüfungen von Hand
scripts/        Testläufe, Builds, Prüfwachen
```

## Selbst ausprobieren

Voraussetzungen: Node.js 22 oder neuer und npm. Für die Browser-Tests zusätzlich Google Chrome.

```bash
npm ci
```

```bash
npm run web
```

Das startet den Entwicklungsserver von Expo und öffnet Shoji im Browser, zuerst ohne Einträge.

Mit den Beispieldaten aus den Bildern:

```bash
npm run export:web
```

```bash
node scripts/serve-werbung.mjs --dir dist --port 8090 --neu
```

Danach läuft Shoji unter `http://localhost:8090`. Die Daten bleiben im Browser; `--neu` legt beim ersten Laden frische Beispieldaten für die aktuelle Woche an.

Prüfen:

| Befehl | Was |
| --- | --- |
| `npm run check` | Linter, Typprüfung, Prüfwachen, Kern-Tests und Komponententests |
| `npm test` | nur die Kern-Tests (Vitest) |
| `npm run test:components` | nur die Komponententests (Jest) |
| `npm run test:web -- --grep @smoke` | ein kurzer Querschnitt im Browser (Playwright) |
| `npm run test:web -- --alle` | alle Browser-Tests in vier Größen (dauert lange) |

Für die App auf iPad und iPhone braucht es einen Mac mit Xcode (`npm run ios`) oder einen Build über GitHub Actions oder EAS.

## Wie geprüft wird

Kurz gesagt: Vieles prüft der Rechner selbst, manches nur ein Mensch am Gerät. Hier steht, was wie und warum geprüft wird.

- **Rechenregeln:** Die Regeln für Wochen, Wiederholungen und den Abgleich prüft der Rechner automatisch, zum Teil mit zufällig erzeugten Daten. *Warum:* Diese Regeln müssen in jedem Fall stimmen, auch am Jahreswechsel oder bei einer 53. Kalenderwoche.
- **Bausteine der Oberfläche:** Einzelne Teile der Oberfläche werden ohne Browser geprüft, so wie die App sie zeichnet. *Warum:* Fehler fallen so früh auf, schon bevor die ganze App läuft.
- **Im Browser:** Ein Testprogramm bedient die App wie ein Mensch, in vier Größen: PC, Tablet, Handy und iPad. *Warum:* Dieselbe Funktion soll auf jeder Größe gleich funktionieren.
- **Vor jedem Speichern im Projekt:** Ein Linter, eine Typprüfung und die schnellen Tests laufen bei jeder Änderung. *Warum:* Grobe Fehler kommen so gar nicht erst hinein.
- **Aussehen:** Sichtbare Änderungen werden anhand von Bildschirmfotos aller Ansichten beurteilt, hell und dunkel, in mehreren Größen. *Warum:* Ein Test merkt nicht, ob etwas schön oder einheitlich aussieht.
- **Flüssigkeit:** Beim Ziehen sollen höchstens 5 % der Einzelbilder ausfallen. Im Browser wird das an der fertigen Fassung gemessen. *Warum:* Ruckeln stört beim Planen sofort. Am iPad und iPhone steht diese Messung noch aus.
- **Updates:** Ein Test spielt jedes Update von jedem früheren Datenstand aus durch. *Warum:* Ein Update darf keine Daten verlieren.
- **Am Gerät:** Am iPad und iPhone prüft Robin selbst, nach einer Checkliste.

In Zahlen, Stand Version 1.0.9: 6.825 Kern-Tests und gut 900 Komponententests, alle grün; dazu rund 3.100 Fälle im Browser aus 208 Testdateien, verteilt auf die vier Größen.

Die Grenzen: Die automatischen Browser-Tests laufen nur in Chrome. Safari und die App auf dem Gerät prüft ein Mensch. Viele dieser Prüfungen stehen noch aus. Ein Beispiel, warum das wichtig ist: In der iOS-App 1.0.0 stürzte die Pinnwand ab, obwohl alle Browser-Tests grün waren. Seitdem prüft der Rechner vor jeder Änderung auch, ob die Gesten so übersetzt werden wie in der echten iOS-App.

## Wie Shoji entsteht

Robin steuert, die KI schreibt den Code. Robin hat Shoji erdacht und das Konzept geschrieben. Er entscheidet über Richtung, Umfang, Aussehen und darüber, was ausgeliefert wird. Den Code schreiben KI-Agenten (Claude) nach seinen Vorgaben.

- **Kleine Pakete:** Jede Aufgabe hat nummerierte Anforderungen und klare Abnahmekriterien.
- **Zweite Meinung:** Ein zweiter Agent prüft jedes Paket gegen genau diese Liste.
- **Offen gelegt:** Kleinere Entscheidungen trifft die KI selbst und nennt sie. Bis Robin zustimmt, gelten sie als Vorschlag.
- **Nachvollziehbar:** Wichtige Architekturentscheidungen sind als eigene Dokumente festgehalten, mit Datum und Begründung.

Entwickelt wird in einem privaten Repository. Dort liegen auch die Arbeitsunterlagen: Konzept, Pläne, Prüfberichte und Entscheidungen. Hierher kommt der Code jeder ausgelieferten Version. Kommentare im Code verweisen deshalb manchmal auf diese Unterlagen, etwa mit „Plan §4“ oder einer Nummer wie „N135“ für eine Vorgabe von Robin.

## Stand und geplante Erweiterungen

**Heute:** Version 1.0.9 ist eine Zwischenversion für Browser, iPad und iPhone. Sie bringt ein neues Aussehen und die Verbesserungen aus dem ersten Test am Gerät. Was sich je Version geändert hat, steht im [Änderungsverlauf](CHANGELOG.md).

**Bekannte Grenzen von 1.0.9:**

- Am iPad reagiert das Wochenboard noch träge, vor allem wenn sich die Detailleiste öffnet. Auch die Bedienung mit dem Finger wird noch überarbeitet.

**Geplant:**

- **Tagesplan:** ein Tag als Zeitstrahl über alle Bereiche. Vorgesehen für Version 1.1. Die Ansicht steht schon in der Kopfzeile und zeigt bis dahin einen Hinweis.
- **Neuer Markdown-Editor:** vorgesehen für Version 1.1.
- **Mehr eigene Einstellungen:** etwa die Farben der Spalten selbst wählen.
- **Weitere Speicherorte:** Die Anmeldung bei OneDrive, Dropbox und Google Drive soll freigeschaltet werden.
- **Fotos:** eine eigene Ansicht, in einer späteren Version. Auch sie steht schon in der Kopfzeile.
- **Wird geprüft:** eine Anbindung für KI, etwa über das Model Context Protocol (MCP) oder einen KI-Chat. Ob und wann sie kommt, ist offen.

---

Der Quellcode ist zur Ansicht veröffentlicht. Es gibt keine Open-Source-Lizenz. © 2026 Robin Karner. Alle Rechte vorbehalten.
