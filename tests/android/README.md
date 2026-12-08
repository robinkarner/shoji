# Gerätetest Android · Einstieg

## Gerätetest 1.1 · App-Symbol und Startbild (5 min, H-195)

Mit dem nächsten Build (Dev- oder Release-Build, Schritte unten). Was genau zu sehen sein soll: H-195 in `tests/HANDTESTS.md`.

1. Symbol: das rote Faltblatt auf hellem Papier, in runder und eckiger Form ganz zu sehen; nur der zarte Schatten darunter darf am Rand auslaufen.
2. Designsymbol: Einstellungen › Hintergrund & Stil › „Designsymbole“ an: das Faltblatt einfarbig; danach wieder aus (Android 13 und neuer).
3. Startbild hell und dunkel: die App im hellen und im dunklen Modus ganz schließen und neu öffnen.
4. Steht noch das alte Symbol da: erst den Startbildschirm neu laden (Gerät neu starten); die App nur mit gesicherten Daten neu installieren.

---

Stand: 2026-10-21 · **Übergang bis Los E E-E8 (Paket 24b).** Diese Seite ist ein Wegweiser. Die Prüfpunkte selbst stehen weiter in `GERAETETEST.md`; das bleibt bis zum Umzug in Los E die einzige Quelle. Angelegt von der Leitung beim Aufräumen nach Robin N048.

Auf Android läuft Shoji als Dev-Build (zum Ausprobieren) und als Release-Build (zum Messen). Hier steht, welche Abschnitte von `GERAETETEST.md` du für Android brauchst, in dieser Reihenfolge.

## Voraussetzungen

- Für Gate A ein echtes Android-Handy; der Emulator zählt dafür nicht (`GERAETETEST.md` §5). Welches Messgerät, ist noch offen (E-18).
- Ein aktueller Dev-Build. Ein alter Build startet zwar, meldet aber beim Export oder Import „… den Dev-Build neu bauen.“ (§1, Zeile „Android-Dev-Build neu bauen“).
- Der Emulator Pixel_9a wird zeitweise von deinem anderen Projekt benutzt. Vor einem Start abstimmen (§5).
- Am Rechner läuft nur ein Metro-Server für dieses Projekt (§2). Arbeitet Claude gerade mit der Web-Vorschau auf Port 8082, vorher absprechen.

## Schritte

1. Dev-Build bauen oder neu bauen: `GERAETETEST.md` §1 (`npx expo run:android --port 8083`).
2. Prüfpunkte ohne Messung: §6, alle Zeilen mit „nativ“ oder „Android“ in der Spalte „Wo“. „Nativ“ heißt dort: Android-Dev-Build und iPhone in Expo Go.
3. Zum Messen den Release-Build: §5 (`npx expo run:android --variant release`; vor den Gesten die Zähler mit `adb` leeren, danach auslesen).
4. Messlauf Gate A: §4 (Gesten 1 bis 4, jede zehnmal, danach die Messwerte über das Teilen-Blatt sichern).

## Erwartetes Ergebnis

- Jeder Prüfpunkt aus §6 zeigt, was in der Spalte „Erwartung“ steht.
- In der Messdatei des Release-Builds steht `meta.build` = `release` und `reanimatedFlags` = `true` (§4 Schritt 5).
- Gate A ist bestanden, wenn die Grenzen unter „Bestanden“ in §4 halten und dein Gefühl je Geste mindestens 4 von 5 ist.

## Was zu melden ist

- Abschnitt und Prüfpunkt (zum Beispiel „§6.2, Kanten-Blättern“), Gerät mit Android-Version und ob Dev-Build oder Release-Build.
- Was du getan hast, was du erwartet hast und was stattdessen passiert ist.
- Beim Messlauf: die Messdatei aus §4 Schritt 5, deine Noten je Geste (§4 Schritt 6) und die Ausgabe von `adb shell dumpsys gfxinfo … framestats` (§5).
- Ein Bildschirmfoto oder eine kurze Bildschirmaufnahme hilft.
