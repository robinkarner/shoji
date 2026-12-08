# Gerätetest iPhone · Einstieg

## Gerätetest 1.1 · App-Symbol und Startbild (5 min, H-195)

Erst mit der App aus dem App-Bau 1.1 (nur auf dein Wort); Expo Go zeigt sein eigenes Symbol. Was genau zu sehen sein soll und die Schritte: H-195 in `tests/HANDTESTS.md`. Die übrigen Punkte von 1.1 kommen am Losende dazu.

1. Symbol hell: das rote Faltblatt auf hellem Papier statt des orangen Quadrats.
2. Symbol dunkel und getönt: Home-Bildschirm lange drücken › „Bearbeiten“ › „Anpassen“ › „Dunkel“, dann „Getönt“, danach zurück auf „Hell“.
3. Startbild hell und dunkel: die App im hellen und im dunklen Modus ganz schließen und neu öffnen; kurz steht das Faltblatt allein in der Mitte.
4. Steht noch das alte Symbol da: erst das iPhone neu starten. Die App nur löschen und neu installieren, wenn deine Daten gesichert sind (iCloud-Ordner „Aktuell“ oder frischer ZIP-Export).

## Abnahme 1.0 (Shoji 1.0.0)

Stand 2026-11-14 (r13-ga1, dein Wunsch N174: neueste iOS-Version, dazu gewisse Abwärtskompatibilität). Gilt für Shoji 1.0 vor dem älteren Wegweiser unten; wann welcher Teil dran ist: `docs/runde13/FAHRPLAN-1.0.md`. Knopfnamen wie in der App; Konto-Menü = dein Bild oben rechts. Einzelheiten zu gleichen Schritten: `tests/ipad/README.md`.

**Dauer:** A und B zusammen höchstens 60 min · C höchstens 55 min; jeder Teil ein eigener Termin. **Alte boardy-App** auf dem iPhone: wie Teil 0 im iPad-Blatt.

### A · Vorbereiten und installieren (20–30 min)

1. **Entwicklermodus** (ab iOS 16): Einstellungen › Datenschutz & Sicherheit › „Entwicklermodus“ an, Neustart, „Einschalten“ bestätigen. Fehlt der Schalter, erscheint er erst nach dem ersten Installationsversuch (aus Kenntnis, nicht verifiziert).
2. **Version notieren:** Einstellungen › Allgemein › Info: Modell und iOS-Version. Ist sie nicht die neueste, schreib das dazu.
3. **Probe-App löschen**, falls sie noch da ist (Symbol gedrückt halten › „App entfernen“ › „App löschen“). Expo Go bleibt, es stört nicht.
4. **Shoji 1.0 installieren** mit Sideloadly (`shoji-1.0.0-bau2-unsigniert.ipa`, `GERAETETEST.md` §9, „Weg A – sofort, mit kostenloser Apple-ID“). Danach Einstellungen › Allgemein › „VPN & Geräteverwaltung“ › deiner Apple-ID „Vertrauen“. Installationsdatum notieren.
5. **Kontrolle** (H-51, 3 min): Konto-Menü, ganz unten: „Shoji 1.0.0 (2) · Stand <7 Zeichen> · <Datum>“ (der Stand ist der Release-Commit). Ein Tipp auf die Zeile öffnet das Teilen-Blatt. „Sync & Geräte“ zeigt keinen Arbeitsbereich „Shoji-Probe“.

### B · Sync: das iPhone tritt nach dem iPad bei (10 min), dann die Live-Probe (10 min)

Erst starten, wenn das iPad „Aktuell“ zeigt und mit dem PC dieselbe Elementzahl und Arbeitsbereich-ID hat. Einstellungen › [dein Name] › iCloud › iCloud Drive ist an, dieselbe Apple-ID. Bildschirm an lassen.

1. Konto-Menü › „Sync & Geräte“ › Abschnitt „iCloud-Ordner“: Schalter „iCloud-Ordner (Vorschau)“ auf „An“.
2. Unter „Speicherort verbinden“ die Zeile „iCloud-Ordner“ antippen › in „Dateien“ iCloud Drive › „Shoji“ › „Öffnen“.
3. Feld „Wiederherstellungsschlüssel“: Schlüssel einsetzen › „Beitreten“. Kommt nach etwa 10 s „Der Ordner ist leer – neuen Arbeitsbereich anlegen?“: „Erneut prüfen“, nie „Neu anlegen“ (H-103).
4. Kommt die Frage nach dem Stand: „Stand aus dem Ordner übernehmen“ (vorgewählt) antippen › „Ja, übernehmen“. Nie „Diesen Stand hochladen“ (ersetzt den Stand auf allen Geräten).
5. Warten, bis unter „Zustand“ „Aktuell“ steht („Wartet auf den Speicher …“ heißt: noch nicht alles da). Dann Elementzahl und Arbeitsbereich-ID (gekürzt) auf der Sync-Seite mit PC und iPad vergleichen. Ist die ID anders: nichts ändern, „Sync-Bericht kopieren“ und den Bericht in den Chat.
6. **Live-Probe:** Am iPhone einen Titel ändern, am iPad (offen) die Zeit bis zur Anzeige notieren; dann umgekehrt. Meist unter 75 s, nie über 3 min.
7. **Rückweg, wenn der PC nicht in den iCloud-Ordner schreibt:** erst das iPad legt den Ordner an (`tests/ipad/README.md`, Teil B Punkt 9), dann tritt das iPhone wie oben bei.
<!-- SD: nach SIC2 und SN1 Teil B die endgültigen Bezeichnungen eintragen (Schalter mit oder ohne „(Vorschau)“, „Sync-Bericht kopieren“, Zeilen für Elementzahl und Arbeitsbereich-ID, „Wartet auf iCloud“). Stand: Code nach SR1 (a9fa32f). -->

### C · Prüfpunkte am iPhone (höchstens 55 min)

Alles mit deinen echten Daten. Kasterl, die du für eine Probe anlegst („Test“), danach wieder löschen. **Nicht** tippen: „Alles löschen“ und „Testdaten laden“ (mit Sync ersetzt das den Bestand auf allen Geräten).

1. **H-66 · 8 min, dazu R13-G30-B4** – Datumsauswahl bei „Wiederholen › Benutzerdefiniert …“: Das Blatt steht über dem Home-Balken, jeder Tag lässt sich treffen. Schritte 1 bis 5, dazu 21 und 22 (Details › Woche): Lässt sich die KW-Zelle links in der Zeile gut treffen? Gemessen sind es 44 × 44 px (bei 360 px Breite nur 31 px; dein iPhone ist breiter). Am Kasterl „Test“.
2. **H-21 · 3 min** – „+ Element“ am iPhone: quer unten rechts ein „+“, hochkant ein „+“ für alle Spalten (Schritt 8). R13-U0-B2 und H-116 (R13-KD1-B7) prüfst du nur am iPad.
3. **H-27 · 9 min** – Lesen und Schreiben im Dokument: Ein Tipp in den Text schreibt an dieser Stelle. Punkte 1 bis 7 und 9 an einem Kasterl „Test“ mit Dokument (Punkt 8 ist fürs iPad).
4. **H-98 · 3 min** (ersetzt R13-T4-X1, behoben mit SI1) – Lange Wörter trennt Shoji mit Trennstrich: Punkt 2 und Schritt 5 der Nachstellung (Titel im Board).
5. **Fühl-Test Gate A · 12 min** (`GERAETETEST.md` §4, ohne Messung) – mit zwei Kasterl „Test“ (anlegen, danach löschen), nie mit echten; je zehnmal: Geste 1 Kasterl in derselben Zelle umsortieren, Geste 2 in eine andere Spalte (am Handy: Abschnitt darüber oder darunter), Geste 4 ein Kasterl an die Wochenkante halten, bis die Woche umblättert (hochkant). Geste 3 nur, wenn quer das Wochenboard erscheint. Je Geste eine Note von 1 (ruckelt) bis 5 (butterweich); ab 4 gilt sie als bestanden. Keine Messlast laden: Sie ersetzt den Bestand.
6. **H-20 · 5 min** – „Alles exportieren (ZIP)“ am iPhone: Teilen-Blatt „In Dateien sichern“, die ZIP in „Dateien“ öffnen und eine `.md`-Datei darin lesen. Schritte 1 bis 3.
7. **H-50 · 4 min, nur Punkt 2 und 4** – Einstellungen › Daten › „Sicherungen“: Zeile „Täglich“ mit Uhrzeit, Elementzahl und Größe; „Teilen“ öffnet das Teilen-Blatt. Punkt 1 entfällt für 1.0, Punkt 3 („Alles löschen“) nicht mit Sync, Punkt 5 erst beim ersten Update.
8. **Neue Kopfzeile, Kalenderkopf, Pinnwand-Pfeil · 10 min** (dein N187, N195 und N198; aus der Abnahme r13-ab, am PC geprüft, am iPhone noch nie). Je Schritt: was du tust, dann das Bild, das du sehen sollst. Den Schriftzug „Shoji“ zeigt das iPhone hochkant nicht (dort steht der Umschalter); ihn prüfst du am iPad.
   1. **Kopfzeile hochkant:** Wochenboard. Erwartet: links der Umschalter – das Symbol der Ansicht in Orange, ihr Name, ein kleiner Pfeil ▾; rechts ↶, das Menü-Symbol (drei Regler) und dein Konto-Bild, je gut zu treffen. Die Leiste beginnt unter der Kamera-Aussparung und der Uhrzeit, nichts abgeschnitten.
   2. **Umschalter:** ihn antippen. Erwartet: eine Liste mit den fünf Ansichten Kalender, Wochenboard, Tagesplan, Pinnwand, Markdown (Reihenfolge seit 1.0.2, N262; der Name „Markdown“ seit 1.1, N315, auch auf schmalen Handys ganz, nie mehr „Editor“), die gewählte fett mit Haken; eine andere antippen wechselt die Ansicht, der Umschalter zeigt dann ihren Namen. Ein Tipp daneben schließt die Liste ohne Wechsel.
   3. **Menüs:** Menü-Symbol und Konto-Bild je einmal antippen, dann daneben tippen. Erwartet: ein Fenster über der Seite, unter der Leiste; der Tipp daneben schließt nur das Fenster. ↶ halten bietet „Wiederholen“ an.
   4. **Kalenderkopf:** Kalender. Erwartet von links: „KW 46 ▾“, daneben ein Knopf für die aktuelle KW, rechts „Tag | 3 Tage“ und zwei Symbole (Zeitbereiche, Stunden). Wischen nach links oder rechts wechselt den Tag (in „Tag“; in „3 Tage“ um drei Tage), der Knopf führt zur aktuellen KW zurück, „KW 46 ▾“ öffnet die Wochenwahl. Nichts abgeschnitten.
   5. **Pinnwand-Pfeil:** Pinnwand, zwei Karten „Test“ anlegen. Erwartet: die Werkzeugleiste unten steht über dem Home-Balken, nicht dahinter. „Pfeil“ antippen; eine Karte antippen zeigt einen Ring und vier Punkte; von ihr auf die andere ziehen legt einen Pfeil an; „Auswählen“ beendet das Werkzeug. Danach Pfeil und Karten löschen.
   6. **Tagesplan:** Umschalter › Tagesplan. Erwartet: eine leere Seite mit der Plakette „Kommt in einer späteren Version“.
   7. **Quer (2 min):** iPhone quer drehen. Erwartet: die breite Leiste mit dem Symbol links und den fünf Ansichten als Symbole; nichts liegt unter der Kamera-Aussparung, nichts ist abgeschnitten.

Entfällt für 1.0: H-82 (Daten-Hebung; Shoji kommt frisch).

**Was du meldest:** Modell, iOS-Version, je Punkt die Nummer und „passt“ oder was anders war, bei einer Abweichung ein Bildschirmfoto. Ein Fund wird ein 1.0.x-Punkt. Fehlt etwas oder ist etwas doppelt: sofort melden, nichts weiter ändern.

**Danach:** Bewährungswoche 15. bis 22.11.: normal nutzen; einmal das iPhone 2 bis 3 Tage offline lassen (Flugmodus) und danach öffnen: alles kommt nach. Bei Auffälligem „Sync-Bericht kopieren“ und in den Chat. Spätestens 6 Tage nach der Installation in Sideloadly neu signieren; die Daten bleiben und liegen ohnehin im iCloud-Ordner. Fragt die App nach dem Ordner, ihn einmal neu wählen.

---

Stand: 2026-10-21 · **Übergang bis Los E E-E8 (Paket 24b).** Diese Seite ist ein Wegweiser. Die Prüfpunkte selbst stehen weiter in `GERAETETEST.md`; das bleibt bis zum Umzug in Los E die einzige Quelle. Angelegt von der Leitung beim Aufräumen nach Robin N048.

Am iPhone läuft Shoji in Expo Go (ohne eigene App) oder als App aus GitHub (IPA). Hier steht, welche Abschnitte von `GERAETETEST.md` du fürs iPhone brauchst, in dieser Reihenfolge.

## Voraussetzungen

- Einmal vorbereiten: Expo Go aus dem App Store, dasselbe Expo-Konto am iPhone und am Rechner, iPhone und Rechner im selben WLAN. Die Schritte stehen in `GERAETETEST.md` §1.
- Am Rechner läuft nur ein Metro-Server für dieses Projekt. Läuft schon die Web-Vorschau auf Port 8082, diese zuerst beenden (§2). Arbeitet Claude gerade mit ihr, vorher absprechen.
- Nur für die App statt Expo Go: eine gebaute IPA aus GitHub Actions. Sie kostet Build-Minuten und wird nur auf Robins Wort gebaut (§9).

## Schritte

1. Expo Go starten: `GERAETETEST.md` §2. Zum Messen den Befehl mit `--no-dev --minify` aus demselben Abschnitt nehmen.
2. Kurz lesen, was in Expo Go anders ist: §3 (zum Beispiel ein Platzhalter beim Markdown-Dokument, keine Tastaturkürzel).
3. Messlauf Gate A: §4 (Gesten 1 bis 4, jede zehnmal, danach die Messwerte über das Teilen-Blatt sichern).
4. Prüfpunkte ohne Messung: §6, alle Zeilen mit „nativ“ oder „iPhone“ in der Spalte „Wo“. „Nativ“ heißt dort: Android-Dev-Build und iPhone in Expo Go.
5. Wenn eine IPA da ist: die App installieren nach §9 (Weg A mit kostenloser Apple-ID, Weg B über EAS).

## Erwartetes Ergebnis

- Jeder Prüfpunkt aus §6 zeigt, was in der Spalte „Erwartung“ steht.
- Gate A ist bestanden, wenn die Grenzen unter „Bestanden“ in §4 halten und dein Gefühl je Geste mindestens 4 von 5 ist.

## Was zu melden ist

- Abschnitt und Prüfpunkt (zum Beispiel „§6.2, Kanten-Blättern“), das iPhone-Modell und ob Expo Go oder App.
- Was du getan hast, was du erwartet hast und was stattdessen passiert ist.
- Beim Messlauf: die Messdatei aus §4 Schritt 5 und deine Noten je Geste (§4 Schritt 6).
- Ein Bildschirmfoto oder eine kurze Bildschirmaufnahme hilft.
