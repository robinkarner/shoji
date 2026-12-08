# Gerätetest iPad · Einstieg

## Gerätetest 1.1 · App-Symbol und Startbild (5 min, H-195)

Wie im iPhone-Blatt (`tests/iphone/README.md`, „Gerätetest 1.1“), am iPad quer und hochkant: Symbol hell, dunkel und getönt auf dem Home-Bildschirm; Startbild im hellen und im dunklen Modus; ein altes Symbol erst mit einem Neustart loswerden, die App nur mit gesicherten Daten löschen. Was genau zu sehen sein soll: H-195 in `tests/HANDTESTS.md`.

## Abnahme 1.0 (Shoji 1.0.0)

Stand 2026-11-14 (r13-ga1, dein Wunsch N174: neueste iPadOS-Version, dazu gewisse Abwärtskompatibilität). Gilt für Shoji 1.0 vor dem älteren Wegweiser unten; wann welcher Teil dran ist: `docs/runde13/FAHRPLAN-1.0.md`. Knopfnamen wie in der App; Konto-Menü = dein Bild oben rechts.

**Dauer:** Teil 0 15–30 min · A und B zusammen höchstens 60 min · C höchstens 60 min; jeder Teil ein eigener Termin.

### 0 · Vorab: die alte boardy-App (eigener Termin vor dem Blatt)

Die alte App (IPA vom 10.10.) bleibt neben Shoji auf dem iPad, bis ihre Daten am PC sind.

1. Alte App öffnen, Board und Kalender mit dem PC (Port 8085) vergleichen. Fehlt am PC nichts: nichts zu tun. Startet sie nicht (die Signatur der kostenlosen Apple-ID läuft nach 7 Tagen ab): nichts zu tun, die App **nicht löschen** – eine neue Signatur der alten IPA in Sideloadly behält die Daten.
2. Fehlt etwas: Die alte App hat **keinen ZIP-Export** (Code jenes Stands, `4868875`), nur Konto-Menü › „Einstellungen“ › „Daten“ › „Sicherung (JSON)“ › „Teilen“ › „Mail“ an dich oder „In Dateien sichern“ (`boardy-export-<Datum>.json`). Ohne Export: die fehlenden Einträge notieren.
3. Am PC auf 8085: Einstellungen › Daten › „Importieren …“ › die Datei › „Zusammenführen“ › „Importieren“; Elementzahl vorher und nachher notieren (am Code belegt, am Gerät noch nicht probiert).
4. Löschen erst, wenn ihre Daten am PC sind; sie stört nicht.

### A · Vorbereiten und installieren (20–30 min)

1. **Entwicklermodus** (ab iPadOS 16): Einstellungen › Datenschutz & Sicherheit › „Entwicklermodus“ an, das iPad startet neu, danach „Einschalten“ bestätigen. Fehlt der Schalter, erscheint er erst nach dem ersten Installationsversuch (aus Kenntnis, nicht verifiziert): erst Schritt 4 einmal starten, dann hierher zurück.
2. **Version notieren:** Einstellungen › Allgemein › Info: Modell und iPadOS-Version. Ist sie nicht die neueste, schreib das dazu: Genau das zeigt, dass Shoji auch auf einer älteren Version läuft.
3. **Probe-App löschen** (Symbol gedrückt halten › „App entfernen“ › „App löschen“), falls sie noch da ist. Sonst nennt der Beitritt später einen alten Arbeitsbereich „Shoji-Probe“.
4. **Shoji 1.0 installieren** mit Sideloadly: Datei `shoji-1.0.0-bau2-unsigniert.ipa`, Schritte in `GERAETETEST.md` §9 („Weg A – sofort, mit kostenloser Apple-ID“). Danach Einstellungen › Allgemein › „VPN & Geräteverwaltung“ › deiner Apple-ID „Vertrauen“. Installationsdatum notieren (nach spätestens 6 Tagen neu signieren; mit kostenloser Apple-ID höchstens drei solche Apps).
5. **Kontrolle** (H-51, 3 min): Konto-Menü, ganz unten: „Shoji 1.0.0 (2) · Stand <7 Zeichen> · <Datum>“; der Stand ist der Release-Commit, den dir die Leitung nennt. „Sync & Geräte“ zeigt keinen Arbeitsbereich „Shoji-Probe“. Steht dort „Entwicklungsstand“ oder „Stand unbekannt“: melden.

### B · Sync: das iPad tritt dem iCloud-Ordner bei (10 min), dann die Proben (20 min)

Erst starten, wenn der PC den Bestand in den Ordner „Shoji“ in iCloud Drive hochgeladen hat, die App am PC „Aktuell“ zeigt und der Explorer bei „Shoji“ fertig hochgeladen meldet. Den Wiederherstellungsschlüssel hast du im Passwortmanager. Einstellungen › [dein Name] › iCloud › iCloud Drive ist an, dieselbe Apple-ID wie am PC. Bildschirm an lassen.

1. Konto-Menü › „Sync & Geräte“ › Abschnitt „iCloud-Ordner“: Schalter „iCloud-Ordner (Vorschau)“ auf „An“.
2. Unter „Speicherort verbinden“ die Zeile „iCloud-Ordner“ antippen. Die App „Dateien“ öffnet sich: iCloud Drive › „Shoji“ › „Öffnen“.
3. Es erscheint das Feld „Wiederherstellungsschlüssel“: Schlüssel einsetzen › „Beitreten“. Steht nach etwa 10 s stattdessen „Der Ordner ist leer – neuen Arbeitsbereich anlegen?“, hat iCloud die Dateien des PCs noch nicht geliefert: „Erneut prüfen“, nie „Neu anlegen“ (sonst entsteht ein zweiter Arbeitsbereich; H-103).
4. Kommt die Frage nach dem Stand: „Stand aus dem Ordner übernehmen“ (vorgewählt) antippen › „Ja, übernehmen“. Nie „Diesen Stand hochladen“: Das ersetzt den Stand auf allen Geräten. Ein frisches Shoji übernimmt oft ohne Frage.
5. Warten, bis unter „Zustand“ „Aktuell“ steht. „Wartet auf den Speicher …“ heißt: Es ist noch nicht alles von iCloud da. Warten, Bildschirm an.
6. **Vergleich mit dem PC:** Elementzahl und Arbeitsbereich-ID (gekürzt) auf der Sync-Seite. Gleich = gut. Ist die ID anders: nichts ändern, „Sync-Bericht kopieren“ und den Bericht in den Chat.
   **Jetzt das iPhone beitreten lassen** (`tests/iphone/README.md`, Teil B Punkte 1 bis 5), dann hier weiter mit 7.
7. **Live-Probe:** iPad und PC sind offen. Am iPad einen Titel ändern, am PC die Zeit bis zur Anzeige notieren (am PC hilft „Jetzt abgleichen“); dann umgekehrt. Meist unter 75 s, nie über 3 min.
8. **Offline-Probe:** iPad in den Flugmodus. Am iPad ein Element anlegen, die Notiz von Element X ändern, Element Y verschieben. Am PC die Notiz von X anders ändern. Flugmodus aus, Shoji öffnen, warten. Erwartet: alles kommt an, X hat eine sichtbare Konfliktkopie, die Elementzahl ist auf iPad, PC und iPhone gleich.
9. **Rückweg, wenn der PC nicht in den iCloud-Ordner schreibt:** Am PC auf 8085 Einstellungen › Daten › „Alles exportieren (ZIP)“, die Datei per Mail an dich selbst aufs iPad. Am iPad: Einstellungen › Daten › „Importieren …“ › die ZIP › Art „Ersetzen“ wählen › Knopf „Ersetzen“. Dann wie oben, aber im Ordnerfenster in iCloud Drive einen neuen Ordner „Shoji“ anlegen › „Öffnen“ › „Neu anlegen“ (die Frage „Der Ordner ist leer …“ ist hier richtig) › Wiederherstellungsschlüssel kopieren und sicher ablegen. Erst wenn das iPad „Aktuell“ zeigt, tritt das iPhone bei. Am PC danach nichts mehr ändern. Export und Import der ZIP prüft H-20.
<!-- SD: nach SIC2 und SN1 Teil B die endgültigen Bezeichnungen eintragen: Schalter (mit oder ohne „(Vorschau)“), „Sync-Bericht kopieren“, die Zeilen für Elementzahl und Arbeitsbereich-ID auf der Sync-Seite, „Wartet auf iCloud“ statt „Wartet auf den Speicher …“. Stand dieses Abschnitts: Code nach SR1 (a9fa32f). -->

### C · Prüfpunkte am iPad (höchstens 60 min)

Alles mit deinen echten Daten. Kasterl, die du für eine Probe anlegst („Test“), danach wieder löschen. **Nicht** tippen: „Alles löschen“ und „Testdaten laden“ (mit Sync ersetzt das den Bestand auf allen Geräten).

1. **H-21 · 10 min** – „+ Element“ am iPad, hochkant und quer: Das „+“ unten rechts und das Tippen auf eine Zelle fühlen sich richtig an. Schritte 4 bis 7 dort. Dazu **R13-U0-B2** (Schritt 9): ein Feld zeigen, dann in die Kopfzeile tippen. Bleibt das Feld stehen, und stört dich das?
2. **H-116 · 5 min** (R13-KD1-B7) – Kalender › Woche › Reiter „Zeitbereiche“: Eine Linie am Rand eines Zeitbereichs etwa 0,2 s halten, bis sie sich hebt, dann langsam ziehen. Ziel: Linie und Zeit-Pille folgen dem Finger schon ab der ersten Bewegung. Melden, wenn sie anfangs zurückbleiben. Danach „Rückgängig“.
3. **H-98 · 4 min** (ersetzt R13-T4-X1, behoben mit SI1) – Lange Wörter trennt Shoji jetzt mit Trennstrich. Punkt 1 (Board hochkant) und Punkt 3 (Kalender hochkant, Reiter „Zeitbereiche“, ein langer Name wie „Nachmittagsschicht“ steht mit Trennstrich, nie ohne).
4. **Fühl-Test Gate A · 12 min** (`GERAETETEST.md` §4, ohne Messung) – mit zwei Kasterl „Test“ (anlegen, danach löschen), nie mit echten: Gesten 1 bis 3 je zehnmal: 1 Kasterl in derselben Zelle umsortieren, 2 in eine andere Spalte ziehen, 3 in eine andere Woche ziehen (das Board scrollt mit). Je Geste eine Note von 1 (ruckelt) bis 5 (butterweich); ab 4 gilt sie als bestanden. Keine Messlast laden: Sie ersetzt den Bestand.
5. **H-20 · 8 min** – „Alles exportieren (ZIP)“ und „Importieren …“ außerhalb von Chrome: Teilen-Blatt, Dateien-App, ZIP öffnen, dieselbe Datei mit „Zusammenführen“ wieder einlesen: „nichts Neues“. Schritte 1 bis 4; Schritt 5 („Als Kopie“) nicht, solange Sync an ist.
6. **H-50 · 4 min, nur Punkt 2 und 4** – Einstellungen › Daten › „Sicherungen“: Zeile „Täglich“ mit Uhrzeit, Elementzahl und Größe; „Teilen“ öffnet das Teilen-Blatt. Punkt 1 entfällt für 1.0, Punkt 3 („Alles löschen“) nicht mit Sync, Punkt 5 erst beim ersten Update.
7. **Neue Kopfzeile, Schriftzug, Kalenderkopf, Pinnwand-Pfeil · 15 min** (dein N187, N191, N195 und N198; aus der Abnahme r13-ab, am PC geprüft, am iPad noch nie). Je Schritt: was du tust, dann das Bild, das du sehen sollst.
   1. **Kopfzeile quer:** iPad quer halten, Wochenboard. Erwartet: ganz links das Faltblatt-Zeichen (drei rote Seiten im Zickzack mit hellem Band, seit 1.1) und der Schriftzug „Shoji“; in der Mitte die fünf Ansichten Kalender, Wochenboard, Tagesplan, Pinnwand, Markdown (Reihenfolge seit 1.0.2, N262; der Name „Markdown“ seit 1.1, N315) nebeneinander auf einer gemeinsamen Spur (eine Spur heller als die Leiste), alle mit Namen; die gewählte hebt sich mit Fläche und feinem Rahmen ab, ihr Symbol in Orange; rechts ↶, ↷, das Menü-Symbol (drei Regler) und dein Konto-Bild. Alles auf einer Linie, nichts abgeschnitten, die Leiste beginnt unter der Statusleiste (Uhrzeit, Akku). Jede der fünf Ansichten einmal antippen: Sie wechselt sofort.
   2. **Kopfzeile hochkant:** iPad hochkant drehen. Erwartet: Symbol und Schriftzug links; in der Mitte nur die gewählte Ansicht mit Namen, die vier anderen als Symbole; rechts ↶ (ohne ↷: ↶ halten bietet „Wiederholen“), Menü-Symbol, Konto-Bild. Nichts zweizeilig, nichts abgeschnitten.
   3. **Schriftzug scharf** (N191): Bildschirmfoto der linken oberen Ecke, in „Fotos“ heranzoomen. Erwartet: „Shoji“ so scharf wie die Namen der Ansichten (keine weichen oder ausgefransten Kanten), auf derselben Mitte wie das Symbol, in hell und dunkel (Darstellung im Konto-Menü umschalten).
   4. **Menüs:** Menü-Symbol antippen, dann ein Tipp daneben; Konto-Bild antippen, dann ein Tipp daneben. Erwartet: Beide öffnen als Fenster über der Seite, direkt unter ihrem Knopf und unter der Statusleiste; ein Tipp daneben schließt nur das Fenster, sonst passiert nichts.
   5. **Kalenderkopf quer** (N198): Kalender › „Woche“. Erwartet von links: „KW 46 November 2026 ▾“, daneben ‹ │ Aktuelle KW │ ›, rechts „Tag | 3 Tage | Woche“ und „Zeitbereiche | Stunden“, ganz rechts „+ Aufgabe“ und „Termin“ (fehlen sie, legt das „+“-Paar unten rechts an). › und ‹ wechseln die Woche, „Aktuelle KW“ führt zurück. Dasselbe in „Stunden“, auch mit einem neuen Termin: ins Raster tippen, dann auf die Vorschau „+ Termin …“ tippen, Titel tippen, Tastatur schließen, dann › und ‹.
   6. **Kalenderkopf hochkant:** Erwartet: dieselbe Reihenfolge, enger – der Monat kurz („Nov“), „Aktuelle KW“ als Symbol, „Zeitbereiche | Stunden“ als zwei Symbole, „+ Aufgabe“ und „Termin“ nicht im Kopf (das „+“-Paar unten rechts legt an). Nichts abgeschnitten, alle Knöpfe gut zu treffen.
   7. **Pinnwand-Pfeil:** Pinnwand, zwei Karten „Test“ anlegen. Unten in der Mitte die Werkzeugleiste: Auswählen │ Notiz, Dokument, Bild │ Pfeil. „Pfeil“ antippen. Erwartet: darüber der Hinweis „Pfeil · von Karte zu Karte ziehen“; eine Karte antippen zeigt einen Ring und vier Punkte an ihren Kanten; von dieser Karte auf die andere ziehen legt einen Pfeil an; das Werkzeug bleibt an, bis du „Auswählen“ tippst. Ohne Werkzeug zeigt eine gewählte Karte nie Punkte. Danach Pfeil und Karten wieder löschen.
   8. **Tagesplan:** Ansicht Tagesplan. Erwartet: eine leere Seite mit der Plakette „Kommt in einer späteren Version“ und einem Satz dazu; das Menü-Symbol ist dort blass.

Entfällt für 1.0: H-82 (Daten-Hebung; Shoji kommt frisch).

**Was du meldest:** Modell, iPadOS-Version, je Punkt die Nummer und „passt“ oder was anders war, bei einer Abweichung ein Bildschirmfoto. Ein Fund wird ein 1.0.x-Punkt. Fehlt etwas oder ist etwas doppelt: sofort melden, nichts weiter ändern.

**Danach:** Bewährungswoche 15. bis 22.11. (normal nutzen; bei Auffälligem „Sync-Bericht kopieren“ und in den Chat). Spätestens 6 Tage nach der Installation in Sideloadly neu signieren; die Daten bleiben und liegen ohnehin im iCloud-Ordner. Fragt die App nach dem Ordner, ihn einmal neu wählen.

---

Stand des Wegweisers: 2026-10-21 · **Übergang bis Los E E-E8 (Paket 24b).** Der Wegweiser zeigt, welche Abschnitte von `GERAETETEST.md` du fürs iPad brauchst. Die Prüfpunkte selbst stehen weiter dort; das bleibt bis zum Umzug in Los E die einzige Quelle. Darunter folgt unverändert der eigene Ablauf zu Paket 11. Angelegt von der Leitung beim Aufräumen nach Robin N048.

## Wegweiser

**Voraussetzungen:** für die App eine IPA aus GitHub Actions, installiert nach `GERAETETEST.md` §9 (die IPA kostet Build-Minuten und wird nur auf Robins Wort gebaut). Ohne IPA geht vieles auch in Expo Go (§1 bis §3) oder als Web-Version im Safari (die Zeilen sagen jeweils, wo).

**Schritte, in dieser Reihenfolge:**

1. App installieren: §9.
2. Messlauf Gate A mit dem Absatz „iPad zusätzlich“ (einmal hochkant, einmal quer): §4.
3. Board am iPad: §6.4.
4. Die Zeilen mit „iPad“ in der Spalte „Wo“ in §6.5 (Bildschirmtastatur), §6.6 (Export am iPad) und §6.9 bis §6.12 (Runde 11, Kopfzeile, Checkbox).
5. Was Los B am Gerät offen ließ (GER-4): §6.13 bis §6.16 und der Ablauf zu Paket 11 unten auf dieser Seite.

**Erwartetes Ergebnis:** Jeder Prüfpunkt zeigt, was in der Spalte „Erwartung“ steht; beim Messlauf gelten die Grenzen unter „Bestanden“ in §4.

**Was zu melden ist:** Abschnitt und Prüfpunkt (zum Beispiel „§6.13, X oder Esc“), ob App, Expo Go oder Safari, ob quer oder hochkant; was du getan, erwartet und gesehen hast; ein Bildschirmfoto oder eine kurze Bildschirmaufnahme.

---

# Gerätetest iPad-App: Seitwärts-Scrollen des Wochenboards (Paket 11)

Stand: 2026-10-20 · zu Paket 11, Nachbesserung P11-B9 (`docs/nachweise/runde12/p11/README.md`, Abschnitt „Nachbesserung“).

In der iPad-App blendet das Board keine Spalten mehr aus. Passen die Spalten nicht nebeneinander, scrollt das Board seitwärts. Ohne Gerät ist das nur über Komponenten-Tests und den nativen Export belegt. Dieser Test prüft es am iPad.

## Voraussetzungen

- Eine neue unsignierte IPA mit dem Stand nach Paket 11. Sie kostet Build-Minuten und wird nur auf Robins Wort gebaut (Frage BR-1). Installation wie in `GERAETETEST.md` §9.
- Im Board acht Spalten. So geht es: „Bearbeiten“ antippen, mit „+“ Spalten anlegen, bis es acht sind.

## Ablauf und erwartetes Ergebnis

1. iPad quer halten. Erwartet: fünf ganze Spalten nebeneinander, rechts keine halbe Spalte. Am rechten Rand ein leiser Schatten. Kein Hinweis „Zu wenig Platz“, keine Liste „Spalten ausgeblendet“.
2. Auf einer freien Stelle nach links wischen. Erwartet: Das Board läuft seitwärts bis zur achten Spalte. Die KW-Spalte links und die Spaltenköpfe oben bleiben stehen. Köpfe und Spalten bleiben genau übereinander, auch beim schnellen Wischen.
3. Dasselbe Wischen auf einem Kasterl beginnen. Erwartet: Das Board scrollt seitwärts, nichts wird gehoben, nichts geöffnet.
4. Senkrecht wischen. Erwartet: Das Board scrollt wie bisher durch die Wochen.
5. Ein Kasterl halten, bis es sich hebt, und an den rechten Rand ziehen. Erwartet: Das Board läuft unter dem Finger seitwärts mit. Loslassen in der achten Spalte legt es dort ab.
6. Dasselbe zurück an die KW-Spalte. Erwartet: Das Board läuft zurück an den Anfang.
7. „Bearbeiten“ antippen und einen Spaltenkopf an den rechten Rand ziehen. Erwartet: Das Board läuft mit, die Spalte landet am Ende.
8. iPad hochkant halten. Erwartet: vier ganze Spalten, sonst wie oben.

## Was zu melden ist

- Bei welchem Schritt etwas anders ist als erwartet, und ob quer oder hochkant.
- Besonders: ob die KW-Spalte oder die Köpfe beim Wischen zittern oder kurz versetzt stehen.
- Ein Bildschirmfoto oder eine kurze Bildschirmaufnahme hilft.
