// Kontrast-Test (Plan §7.3, §11) für Deep und Lite: jedes Text/Grund-Paar, das ein Bauteil nutzt, ≥ 4,5:1 (auch
// Markdown-Links in accent auf der surface-Karte); Haken, Fokusring/Auswahl (auch auf dem Toast), Rand des aktiven Chips
// und des aktiven Segments, Feldgrenze, Jetzt-Linie und Kategorie-Streifen ≥ 3:1 (Nicht-Text).
// Token-Werte werden hier nie angepasst: Verstöße stehen ausdrücklich in KNOWN_VIOLATIONS (Messwert + Grund).
// Dazu: ICS-Farbnamen (RFC 7986) decken alle Kategorien ab und liegen nah am Kategorie-Farbton.
// r12fs/fs1-hell (Robin N056 point 13, V295): the Lite layer ladder „Stein und Papier“ (table < sheet < raised) and the new
// tokens of the Feinschliff lot (accentInk, slotFill/slotFillPast, tabHover) with their pairs. r12fs/halt-fs1: the side panels
// (surface2) on the sheet with a visible edge against the table (FS1-HELL-B3), the main navigation's hover against its track (B4).
// r13-kf1 (Robin N123, V477): the Deep card tint `deepSoft`, one fixed value per category, checked in OKLCH (helper oklch() beside hue()).
// r13-kk2 (Robin N098 V419, KK2-E1): today in the calendar in the current week's band tones (src/ui/calendar/todayTones.ts).
// r13-g19 (Robin N091 V399, N096 V413): the 160 shades of the categories (categoryShade) against every limit of G19-E2.
// r13-kb2 (KB2-E1, FS10-PINNWAND-N1): the syntax colours of code blocks (codeSyntaxColors), ten kinds per theme on bgDeep.

import { describe, expect, it, vi } from 'vitest';

import type { CategoryColorKey } from '../../src/core/domain/types';
import { CHOICE_EDGE, CHOICE_EDGE_CONTRAST, CHOICE_EDGE_GAP } from '../../src/core/layout/choiceSign';
import { TODAY_AS_BAND, TODAY_TONES } from '../../src/ui/calendar/todayTones';
import {
  BRAND_MARK,
  CATEGORY,
  categoryShade,
  categorySoft,
  CODE_SYNTAX_KINDS,
  codeSyntaxColors,
  contrast,
  ICS_COLOR_NAMES,
  type Palette,
  PALETTES,
  SHADE_LADDER,
  SHADE_STEPS,
  type ThemeName,
} from '../../src/ui/theme/tokens';

// tokens.ts liest Platform aus react-native (Schrift-Fallbacks); Node kann react-native nicht laden.
// Vitest hebt vi.mock vor die Importe.
vi.mock('react-native', () => ({
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default },
}));

const THEMES: ThemeName[] = ['deep', 'lite'];
const CATEGORY_KEYS = Object.keys(CATEGORY) as CategoryColorKey[];
const TEXT = 4.5;
const NON_TEXT = 3;

interface Pair {
  label: string;
  fg: string;
  bg: string;
  min: number;
}

interface Swatch {
  name: string;
  hex: string;
}

function pairsFor(theme: ThemeName): Pair[] {
  const p = PALETTES[theme];
  const tok = (k: keyof Palette): Swatch => ({ name: k, hex: p[k] });
  const soft = (k: CategoryColorKey): Swatch => ({ name: `catSoft.${k}`, hex: categorySoft(k, theme) });
  const cat = (k: CategoryColorKey): Swatch => ({ name: `cat.${k}`, hex: CATEGORY[k][theme] });
  const out: Pair[] = [];
  // Ein Paar je Bezeichnung: Bauteile dürfen Paare wiederholen (Lesbarkeit der Liste), es gilt die strengere Schwelle.
  // `role` benennt einen Zweck, der sonst im gleichnamigen Text-Paar aufginge (z. B. der Fokusring auf dem Toast):
  // Bezeichnung „<Zweck> (<fg> auf <bg>)“, ohne „: “ – KNOWN_VIOLATIONS trennt Theme und Bezeichnung daran.
  const add = (fg: Swatch, bg: Swatch, min: number, role?: string) => {
    const pair = `${fg.name} auf ${bg.name}`;
    const label = role ? `${role} (${pair})` : pair;
    const seen = out.find((q) => q.label === label);
    if (seen) seen.min = Math.max(seen.min, min);
    else out.push({ label, fg: fg.hex, bg: bg.hex, min });
  };

  // Text ≥ 4,5:1 – Haupt- und Zweittext auf allen Gründen und allen Soft-Füllungen der Kasterl
  const textGrounds: (keyof Palette)[] = ['bg', 'surface', 'surface2', 'hover1', 'lane', 'lanePast', 'ground', 'groundPast'];
  if (p.controlBg !== 'transparent') textGrounds.push('controlBg');
  for (const fg of ['ink', 'ink2'] as const) {
    for (const g of textGrounds) add(tok(fg), tok(g), TEXT);
    for (const k of CATEGORY_KEYS) add(tok(fg), soft(k), TEXT);
  }
  // Hilfstext (Eyebrows) – nie auf Soft-Füllungen, nie auf hover2 (Plan §7.2)
  for (const g of ['bg', 'surface', 'surface2', 'hover1', 'ground', 'lane', 'lanePast', 'groundPast'] as const) add(tok('muted'), tok(g), TEXT);
  // r14-ph (requirement 9 (a)): the pages that come later (Tagesplan, Fotos; PlaceholderPage) – the badge's text in ink2 and its
  // symbol in muted on lane, the heading in ink and the sentence in ink2 on ground
  add(tok('ink2'), tok('lane'), TEXT, 'Plakette einer Platzhalter-Seite');
  add(tok('muted'), tok('lane'), NON_TEXT, 'Zeichen der Plakette');
  add(tok('ink'), tok('ground'), TEXT, 'Überschrift einer Platzhalter-Seite');
  add(tok('ink2'), tok('ground'), TEXT, 'Satz einer Platzhalter-Seite');
  add(tok('ink'), tok('accentSoft'), TEXT);
  add(tok('toastInk'), tok('toastBg'), TEXT);
  add(tok('toastAction'), tok('toastBg'), TEXT);
  // r14-fa (Robin N292 „Bengara ruhig, also B“; wanted change 1 of 2): white text stands on the filled face `accentFill`, no longer on
  // `accent` – the Deep accent is a light rosé (white on it 2.0:1) and only draws lines, rings and text
  add(tok('accentContrast'), tok('accentFill'), TEXT);
  // Segmented quiet: inaktive Labels in ink2 auf der Spur hover1 und im Hover hover2 (nicht mehr muted)
  add(tok('ink2'), tok('hover1'), TEXT);
  add(tok('ink2'), tok('hover2'), TEXT);
  // Chip, Segmented primary, Icon-Knopf: Beschriftung auf Hover- und Gedrückt-Fläche
  for (const fg of ['ink', 'ink2'] as const) for (const g of ['controlHover', 'controlPressed'] as const) add(tok(fg), tok(g), TEXT);
  // Markdown-Links (MarkdownReader/MarkdownDoc) in accent stehen auf der Karte surface: Text, nicht nur Akzent-Rand.
  // Hebt das Nicht-Text-Paar „accent auf surface“ unten auf 4,5:1 (gleiche Bezeichnung → strengere Schwelle).
  add(tok('accent'), tok('surface'), TEXT);
  // FS10-PINNWAND-B6: the reader's grounds on the card – table body rows surface / surface2 (ink, above), the table header, code
  // and code blocks bgDeep (ink), quotes bgDeep (ink2); the reader's style itself is checked in tests/components/MarkdownReader
  for (const fg of ['ink', 'ink2'] as const) add(tok(fg), tok('bgDeep'), TEXT);

  // Nicht-Text ≥ 3:1 – Erledigt-Haken, Akzent (Auswahl, Fokusring, Drop-Ziel), Jetzt-Linie, Kategorie-Streifen
  add(tok('goodContrast'), tok('good'), NON_TEXT);
  add(tok('accent'), tok('lane'), NON_TEXT);
  add(tok('accent'), tok('surface'), NON_TEXT);
  add(tok('now'), tok('lane'), NON_TEXT);
  for (const k of CATEGORY_KEYS) add(cat(k), tok('lane'), NON_TEXT);
  // r12s/p07: the past band carries the same cards, selection rings and today dot as the lane
  add(tok('accent'), tok('lanePast'), NON_TEXT);
  add(tok('accent'), tok('groundPast'), NON_TEXT);
  for (const k of CATEGORY_KEYS) add(cat(k), tok('lanePast'), NON_TEXT);
  // Aktiver Chip: Rand accent trägt die Auswahl gegen den eigenen Wash und gegen die Kopfzeile (§7.1, §11)
  add(tok('accent'), tok('accentSoft'), NON_TEXT);
  add(tok('accent'), tok('surface2'), NON_TEXT);
  // Segmented primary (Board | Kalender): eingelassene Spur navTrack, aktives Segment gehoben auf navActive mit Symbol in
  // accent und Label ink semibold; inaktiv ink2 auf der Spur (§7.1, §11)
  add(tok('ink'), tok('navActive'), TEXT, 'Label aktives Segment');
  add(tok('ink2'), tok('navTrack'), TEXT, 'Label inaktives Segment');
  add(tok('accent'), tok('navActive'), NON_TEXT, 'Symbol aktives Segment');
  add(tok('muted'), tok('navTrack'), NON_TEXT, 'Symbol inaktives Segment');
  // r13-gk2 (N187, SPEZ §4.1 and §6.1): Segmented quiet draws on the same track and raised face – its symbols ink2 at rest and ink
  // when chosen (pairs above as text); a chosen tool of a pinboard island: label ink on accentSoft, symbol accent (pair above)
  add(tok('ink'), tok('accentSoft'), TEXT, 'Label gewähltes Werkzeug');
  // rework R13-GK2-G4: the quiet switch hovers in segmentHover, label and symbol in ink there (ink2 stays readable on it too)
  add(tok('ink'), tok('segmentHover'), TEXT, 'Label Segment im Hover (quiet)');
  add(tok('ink2'), tok('segmentHover'), TEXT, 'Label Segment im Hover (quiet), Ruheton');
  // r13-kz1: the view track's chosen segment stands on a tab of the page (ground) like the topbar's tab – label ink semibold,
  // symbol accent (the AccountMenu's primary track keeps navActive, pairs above)
  add(tok('ink'), tok('ground'), TEXT, 'Label gewählte Ansicht im Reiter der Seite');
  add(tok('accent'), tok('ground'), NON_TEXT, 'Symbol gewählte Ansicht im Reiter der Seite');
  // halt-fs1 (FS1-HELL-B4): the hover of an inactive segment is tabHover – label ink2 (pair „ink2 auf tabHover“ below), symbol muted
  add(tok('muted'), tok('tabHover'), NON_TEXT, 'Symbol inaktives Segment im Hover');
  // Fokusring auf dem Toast: der Rückgängig-Knopf zeigt den Fokus in toastAction auf toastBg (Nicht-Text, eigener Zweck
  // neben dem Text-Paar „toastAction auf toastBg“ oben)
  add(tok('toastAction'), tok('toastBg'), NON_TEXT, 'Fokusring auf Toast');
  // Kopfzeile (Design-Runde 6): Marke und Profil-Name in ink, Zweittext ink2, Symbole muted auf der Leiste. r14-ze (ME8): the
  // mark is the folded sheet in its own tones – its lit side carries it against the bar (≥ 3.5, Auftrag ZE 11 (a); before:
  // „Marken-Quadrat“ accent on bar); accent on bar stays for the dot at the menu „Ansicht“
  for (const fg of ['ink', 'ink2', 'muted'] as const) add(tok(fg), tok('bar'), TEXT);
  add({ name: 'BRAND_MARK.lit', hex: BRAND_MARK[theme].lit }, tok('bar'), 3.5, 'Zeichen, beleuchtete Seite');
  add(tok('accent'), tok('bar'), NON_TEXT, 'Punkt am Menü');
  // Kontextmenü (Design-Runde 7): „Löschen“ in bad auf der Menüfläche und auf dem Hover-Wash badSoft
  add(tok('bad'), tok('surface'), TEXT);
  add(tok('bad'), tok('badSoft'), TEXT);
  // r12s/p05: the delete zone at a cell's foot – bin and „Löschen“ in bad, dashed edge in bad – on the lane (current and past
  // weeks), filled with badSoft under the pointer (pair above), and in a cell the ghost hovers (the target's wash: accentWash since
  // r14-fa, N292 – wanted change 2 of 2, before accentSoft)
  for (const g of ['lane', 'lanePast', 'accentWash'] as const) add(tok('bad'), tok(g), TEXT, 'Löschfläche');
  // P05-B6: under the pointer the zone fills with bad itself (solid edge): the fill stands out from the lane (≥ 3:1, current and
  // past weeks), bin and „Löschen“ on it in badContrast (≥ 4.5:1)
  for (const g of ['lane', 'lanePast'] as const) add(tok('bad'), tok(g), NON_TEXT, 'Löschfläche gefüllt');
  add(tok('badContrast'), tok('bad'), TEXT, 'Löschfläche gefüllt');
  // r12c/p15b (C-E14 (d)): the document's head – „190 / 200 kB“ from 95 % and „Nicht gespeichert“ in bad, the size from 80 % in
  // muted (pairs above) – on the details and the page (surface2) and on a card (surface)
  for (const g of ['surface2', 'surface'] as const) add(tok('bad'), tok(g), TEXT, 'Dokument-Kopf');
  // Feld-/Checkbox-Grenze (WCAG 1.4.11) auf allen Flächen, auf denen Eingaben stehen
  for (const g of ['surface', 'surface2', 'bg'] as const) add(tok('controlEdge'), tok(g), NON_TEXT);
  // r12s/p04: checkbox on every card fill – open ring in muted (controlEdge reaches only 2.58–3.10:1 there), done fill in good
  for (const k of CATEGORY_KEYS) {
    add(tok('muted'), soft(k), NON_TEXT, 'Checkbox-Ring');
    add(tok('good'), soft(k), NON_TEXT, 'Checkbox erledigt');
  }
  // r13-u6 (U-E10, U6 requirement 1): the appointment's calendar sign in muted (EventMark) on every card and chip fill and on the
  // panels where it stands in the title row (details surface2) and in the detail card (surface2); ≥ 3:1, computed from the tokens
  for (const k of CATEGORY_KEYS) add(tok('muted'), soft(k), NON_TEXT, 'Termin-Zeichen');
  for (const g of ['surface', 'surface2'] as const) add(tok('muted'), tok(g), NON_TEXT, 'Termin-Zeichen');
  // r13-kh1 (KH1-E1, z4): `Repeat` on the card in muted, on the axis of its sign – ≥ 3:1 on every card fill (the shades 1–10 in
  // „Abstufung je Kategorie (G19)“ below)
  for (const k of CATEGORY_KEYS) add(tok('muted'), soft(k), NON_TEXT, 'Wiederholungszeichen');
  // r13-w4 (W4 requirement 2, W-E13): the grid of a routine in the details (surface2) and in a cell under the pointer
  // (controlHover) – done in good, missed, skipped, coming and paused in muted, open in ink2; ≥ 3:1, computed from the tokens
  for (const g of ['surface2', 'controlHover'] as const) {
    add(tok('good'), tok(g), NON_TEXT, 'Raster geschafft');
    add(tok('muted'), tok(g), NON_TEXT, 'Raster verpasst, ausgelassen');
    add(tok('ink2'), tok(g), NON_TEXT, 'Raster heute offen');
  }
  // r13-w5 (R13-W5-B5): a missed routine day in the calendar on the quiet past fill – its title in ink2, the empty circle and the
  // stripe in muted (the stripe against the lane: pair above); a selected one keeps the fill with the accent ring
  add(tok('ink2'), tok('slotFillPast'), TEXT, 'Verpasster Routine-Tag');
  add(tok('muted'), tok('slotFillPast'), NON_TEXT, 'Verpasster Routine-Tag Kreis');
  add(tok('accent'), tok('slotFillPast'), NON_TEXT, 'Verpasster Routine-Tag gewählt');
  // r12fs/fs1-hell (W4): the accent as text – tray week on the table, hidden columns and hover labels (the calendar's today mark until r13-kk2) –
  // on every ground it meets; the accent itself (ring, edge) on the table
  for (const g of ['lane', 'ground', 'controlHover', 'surface', 'accentSoft', 'accentWash'] as const) add(tok('accentInk'), tok(g), TEXT);
  add(tok('accent'), tok('ground'), NON_TEXT);
  // the empty compartment's hint text and the topbar tab's hover (tab text is ink2 at rest, ink on hover – never muted, W6)
  for (const g of ['slotFill', 'slotFillPast'] as const) add(tok('muted'), tok(g), TEXT);
  for (const fg of ['ink', 'ink2'] as const) add(tok(fg), tok('tabHover'), TEXT);
  // r13-z0 (Z-E2, WCAG 1.4.11): a connection between pinboard cards lies on the table – in muted or the tone of its colour like a
  // note's; its label is ink2 on a surface pill (pair above)
  add(tok('muted'), tok('ground'), NON_TEXT, 'Verbindung');
  for (const k of CATEGORY_KEYS) add(cat(k), tok('ground'), NON_TEXT, 'Verbindung');
  // r13-u9 (VORGABE r13-u9a §5): the current week's band – the compartment's name (muted, today's ink) on its hollow, the KW column
  // (KW in ink, the date range in ink2, muted) on its table, „+ Element“, „holen“ and „Allgemein“ on its lane; the accent (target
  // edge, selection, today's dot), the category stripes and the delete zone on it
  for (const fg of ['ink', 'ink2', 'muted'] as const) for (const g of ['laneCurrent', 'groundCurrent', 'slotFillCurrent'] as const) add(tok(fg), tok(g), TEXT);
  for (const g of ['laneCurrent', 'groundCurrent', 'slotFillCurrent'] as const) add(tok('accent'), tok(g), NON_TEXT);
  for (const k of CATEGORY_KEYS) add(cat(k), tok('laneCurrent'), NON_TEXT);
  add(tok('bad'), tok('laneCurrent'), TEXT, 'Löschfläche');
  add(tok('bad'), tok('laneCurrent'), NON_TEXT, 'Löschfläche gefüllt');
  // r14-gf5 (Robin N214-2): the tapped cell at the touch – „+ Aufgabe“ / „+ Termin“ and the hollows' names in ink2 there (R14-GF5-G1:
  // muted stays below 4.5:1 on the raised tone in Deep), today's name in ink, the category stripes and the accent (selection)
  for (const fg of ['ink', 'ink2'] as const) add(tok(fg), tok('laneRaised'), TEXT, 'getippte Zelle');
  add(tok('accent'), tok('laneRaised'), NON_TEXT, 'getippte Zelle');
  for (const k of CATEGORY_KEYS) add(cat(k), tok('laneRaised'), NON_TEXT, 'getippte Zelle');
  // R14-GF5-G3: the marked title (web ::selection, the title fields' native selectionColor) – ink on accentLine
  add(tok('ink'), tok('accentLine'), TEXT, 'markierter Titel');
  // r13-g26 (G26-E5, requirement 6): the date picker on its window (surface) – the picked day's number accentContrast on accent,
  // today's number accentInk on the window, under the pointer and pressed (both controlHover: accentInk reaches only 4.17–4.30:1 on
  // controlPressed) and in an end's band (accentSoft), today's ring accent on the window (WCAG 1.4.11); the other days in ink on the
  // same grounds; past and neighbouring days, the week column and the weekday head in muted on the window – under the pointer and
  // in the band such a day turns ink2 (muted reaches only 3.93:1 on Deep's controlHover and 4.37:1 on its accentSoft); the trigger's
  // edge controlEdge (pair above) or bad on the details (surface2). An unpickable day (muted at 40 %) is inactive and exempt
  // (WCAG 1.4.3).
  // r14-fa (ME3): the bands of the picker take accentWash; accentSoft stays in the list (every old pair is kept)
  const dayGrounds = ['surface', 'controlHover', 'accentSoft', 'accentWash'] as const;
  add(tok('accentContrast'), tok('accentFill'), TEXT, 'Datumsauswahl gewählt');
  for (const g of dayGrounds) add(tok('accentInk'), tok(g), TEXT, 'Datumsauswahl heute');
  add(tok('accent'), tok('surface'), NON_TEXT, 'Datumsauswahl heute Ring');
  for (const g of dayGrounds) add(tok('ink'), tok(g), TEXT, 'Datumsauswahl Tag');
  add(tok('muted'), tok('surface'), TEXT, 'Datumsauswahl Tag leise');
  for (const g of dayGrounds.slice(1)) add(tok('ink2'), tok(g), TEXT, 'Datumsauswahl Tag leise unter dem Zeiger');
  add(tok('bad'), tok('surface2'), NON_TEXT, 'Datumsauswahl Auslöser Fehler');
  // r13-g28 (G28-E1): the week mode – the week number in ink2 on the window, on a row under the pointer (controlHover) and in the
  // picked week's band (accentSoft), there in accentInk (pair above, „heute“); today's ring accent on a lit row as well
  for (const g of dayGrounds) add(tok('ink2'), tok(g), TEXT, 'Datumsauswahl Woche KW');
  for (const g of dayGrounds.slice(1)) add(tok('accent'), tok(g), NON_TEXT, 'Datumsauswahl Woche heute Ring');
  // r13-kb2 (KB2-E1, FS10-PINNWAND-N1): the ten syntax colours on the code block's ground bgDeep (the reader hands them over:
  // tests/components/MarkdownReader; they show natively, where the library's highlighting is compiled in)
  for (const [kind, hex] of Object.entries(codeSyntaxColors(p))) add({ name: `code.${kind}`, hex }, tok('bgDeep'), TEXT, 'code colour');
  return out;
}

/**
 * Bekannte Verstöße – nicht stillschweigend gelockert. Schlüssel „<theme>: <paar>“, Messwert auf zwei Stellen.
 * Der Test verlangt, dass der Verstoß noch besteht: Wird das Token korrigiert, schlägt er fehl und der Eintrag muss weg.
 */
const KNOWN_VIOLATIONS: Record<string, { measured: number; reason: string }> = {
  'deep: muted auf hover1': {
    measured: 4.29,
    reason:
      'Plan §7.2 setzt Deep hover1 = #332e27 (eigene Stufe zwischen surface2 und hover2) und erlaubt muted auf hover1; ' +
      'muted #98917f erreicht darauf nur 4,29:1. Das Token-Paar ist thesoR 1:1, der Token-Entscheid liegt beim Eigentümer. ' +
      'Kein Bauteil setzt muted mehr auf hover1: das leise Segmented beschriftet inaktive Segmente seit der Kontrast-Runde in ink2.',
  },
};

describe('Kontrast-Werkzeug', () => {
  it('rechnet WCAG-Kontrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBe(1);
    expect(contrast('#1f1f22', '#ffffff')).toBeCloseTo(contrast('#ffffff', '#1f1f22'), 10);
  });

  it('Soft-Füllungen: 8 verschiedene Töne je Theme', () => {
    expect(CATEGORY_KEYS).toHaveLength(8);
    for (const theme of THEMES) expect(new Set(CATEGORY_KEYS.map((k) => categorySoft(k, theme))).size).toBe(8);
  });
});

describe('Zustandsleiter der Bedienelemente (Plan §7.1)', () => {
  it.each(THEMES)('%s: Hover und Gedrückt sind eigene Stufen', (theme) => {
    const p = PALETTES[theme];
    expect(p.controlHover, 'Hover gleich Kopfzeile – unsichtbar').not.toBe(p.surface2);
    expect(p.controlHover, 'Hover gleich Leiste – unsichtbar').not.toBe(p.bar);
    expect(p.controlHover, 'Hover gleich Tisch (Reiter) – unsichtbar').not.toBe(p.ground);
    expect(p.controlPressed, 'Gedrückt gleich Hover').not.toBe(p.controlHover);
  });

  // r12fs/halt-fs1 (FS1-HELL-B4): Segmented primary (Board | Kalender, „Darstellung“) paints tabHover on its track navTrack –
  // in Lite controlHover is the track's own tone (1.00:1), the hover must stay visible
  it.each(THEMES)('%s: Hover der Hauptnavigation ≠ Spur (tabHover gegen navTrack ≥ 1,05:1)', (theme) => {
    const p = PALETTES[theme];
    const r = contrast(p.tabHover, p.navTrack);
    expect(r, `${theme}: tabHover/navTrack = ${r.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.05);
  });

  // r13-gk2 (Robin N187 „Zeitbereiche, Stunden komplett hässlich … vom Design abweichen“; SPEZ §4.1, A7): every switch – quiet
  // too – raises its chosen face: navActive on the track navTrack, lighter than the track in both themes (Deep 1.40:1, never pressed
  // in)
  it.each(THEMES)('%s: die gewählte Fläche eines Umschalters ist heller als ihre Spur (navActive gegen navTrack, Deep ≥ 1,40:1)', (theme) => {
    const p = PALETTES[theme];
    const lum = (hex: string) => contrast(hex, '#000000');
    expect(lum(p.navActive), `${theme}: chosen lighter than the track`).toBeGreaterThan(lum(p.navTrack));
    const r = contrast(p.navActive, p.navTrack);
    expect(r, `${theme}: navActive/navTrack = ${r.toFixed(3)}:1`).toBeGreaterThanOrEqual(theme === 'deep' ? 1.395 : 1.2);
  });

  // rework R13-GK2-G4 (G7 „hell und dunkel gleich gut“): a hovered segment of the quiet switch never reads as a second chosen one –
  // its tone is visible on the track (≥ 1.05:1), lies at most half the way up to the chosen face, and the chosen face stands
  // ≥ 1.15:1 above it. Before, Deep hovered in tabHover: #39342c beside the chosen #3a352d (1.01:1)
  it.each(THEMES)('%s: der Hover eines leisen Segments liegt sichtbar zwischen Spur und gewählter Fläche (segmentHover)', (theme) => {
    const p = PALETTES[theme];
    const lum = (hex: string) => contrast(hex, '#000000');
    const onTrack = contrast(p.segmentHover, p.navTrack);
    const belowChosen = contrast(p.navActive, p.segmentHover);
    expect(onTrack, `${theme}: segmentHover/navTrack = ${onTrack.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.05);
    expect(belowChosen, `${theme}: navActive/segmentHover = ${belowChosen.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
    if (theme === 'deep') {
      // lighter than the track, at most half the way to the chosen face
      expect(lum(p.segmentHover)).toBeGreaterThan(lum(p.navTrack));
      expect(lum(p.segmentHover) - lum(p.navTrack), 'deep: at most half a step').toBeLessThanOrEqual((lum(p.navActive) - lum(p.navTrack)) / 2);
    }
  });

  // r13-gk5 (Robin N195 „Tag, 3 Tage, Woche … genauso hässlich wie Zeitbereiche und Stunden“; R7-E2, fashion b, NOTIZ §2): every
  // switch's track carries a 1-px frame in controlBorder (the frame of the week control and the create buttons). The Auftrag's
  // figures from the tokens (± 0.02, dark · light): frame against ground 2.32 · 1.25; chosen against the track 1.40 · 1.41; text
  // chosen 10.4 · 16.4, at rest 8.6 · 6.7. No accent, no new colour value. R13-GK5-B6 (c): the Auftrag rounds the texts to one
  // place – the tokens give 10.39 · 16.44 and 8.63 · 6.66, held here to ± 0.02 like the rest (before: ± 0.07 for the texts).
  it.each([
    ['deep', { frame: 2.32, chosen: 1.4, textChosen: 10.39, textRest: 8.63 }],
    ['lite', { frame: 1.25, chosen: 1.41, textChosen: 16.44, textRest: 6.66 }],
  ] as const)('%s: der Rahmen der Spur (controlBorder gegen ground), gewählt gegen Spur und die Texte nach Fassung (b)', (theme, want) => {
    const p = PALETTES[theme];
    const near = (got: number, wanted: number, what: string) => expect(Math.abs(got - wanted), `${theme} ${what}: ${got.toFixed(3)}:1, wanted ${wanted}`).toBeLessThanOrEqual(0.02);
    near(contrast(p.controlBorder, p.ground), want.frame, 'frame/ground');
    near(contrast(p.navActive, p.navTrack), want.chosen, 'chosen/track');
    near(contrast(p.ink, p.navActive), want.textChosen, 'text chosen');
    near(contrast(p.ink2, p.navTrack), want.textRest, 'text at rest');
  });
});

/**
 * r12s/p07 (Robin N038 point 7: „minimal veränderte hintergrundfarbe … vl minimal heller“, N042): the past weeks keep the lane
 * structure and differ only by a quiet, lighter tone. Band from the order (docs/auftraege/runde12-sichtbar.md, Paket 7): each
 * surface that changes lies 1.10–1.20:1 from its present counterpart – visible (the old 1.07–1.08:1 was „kaum sichtbar“), but quiet.
 */
describe('past weeks: same structure, one quiet lighter step (r12s/p07)', () => {
  const PAST_MIN = 1.1;
  const PAST_MAX = 1.2;
  const lum = (hex: string) => contrast(hex, '#000000');

  it.each(THEMES)('%s: never darker than the present, each changed surface within 1.10–1.20:1', (theme) => {
    const p = PALETTES[theme];
    const surfaces = [
      ['lanePast', 'lane'],
      ['groundPast', 'ground'],
    ] as const;
    let changed = 0;
    for (const [past, now] of surfaces) {
      expect(lum(p[past]), `${theme}: ${past} lighter than (or equal to) ${now}`).toBeGreaterThanOrEqual(lum(p[now]));
      if (p[past] === p[now]) continue;
      changed++;
      const ratio = contrast(p[past], p[now]);
      expect(ratio, `${theme}: ${past} against ${now} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(PAST_MIN);
      expect(ratio, `${theme}: ${past} against ${now} = ${ratio.toFixed(3)}:1`).toBeLessThanOrEqual(PAST_MAX);
    }
    expect(changed, `${theme}: at least one surface of the past band changes`).toBeGreaterThanOrEqual(1);
  });

  it('deep: the lane itself is the lighter surface (1.10–1.20:1 against lane)', () => {
    const p = PALETTES.deep;
    const ratio = contrast(p.lanePast, p.lane);
    expect(ratio).toBeGreaterThanOrEqual(PAST_MIN);
    expect(ratio).toBeLessThanOrEqual(PAST_MAX);
  });

  // r12fs/fs1-hell (V295): Lite keeps the sheet tone on the past lanes (as before with white), the table around them and the
  // edge get lighter – the band 1.10–1.20:1 holds through the case above, the edge ≥ 1.15:1 through the case below
  it('lite: the past lanes keep the sheet tone – the table around them and the edge get lighter', () => {
    const p = PALETTES.lite;
    expect(p.lanePast).toBe(p.lane);
    expect(lum(p.groundPast)).toBeGreaterThan(lum(p.ground));
    expect(lum(p.laneEdgePast)).toBeGreaterThan(lum(p.laneEdge));
  });

  // FS2-BOARD-ZIEHEN-B4: the empty compartment (Mulde) reads as sunken in both themes – a quiet step darker than its lane, never
  // lighter (Deep's lighter fill looked like a raised slab), and still quiet: 1.03–1.10:1
  it.each(THEMES)('%s: the compartment fill lies a quiet step below its lane, now and in the past', (theme) => {
    const p = PALETTES[theme];
    for (const [fill, lane] of [['slotFill', 'lane'], ['slotFillPast', 'lanePast']] as const) {
      const ratio = contrast(p[fill], p[lane]);
      expect(lum(p[fill]), `${theme}: ${fill} darker than ${lane}`).toBeLessThan(lum(p[lane]));
      expect(ratio, `${theme}: ${fill} on ${lane} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.03);
      expect(ratio, `${theme}: ${fill} on ${lane} = ${ratio.toFixed(3)}:1`).toBeLessThanOrEqual(1.1);
    }
  });

  it.each(THEMES)('%s: the lane edge stays a visible hairline in the past – against its lane and the table beside it', (theme) => {
    const p = PALETTES[theme];
    for (const ground of ['lanePast', 'groundPast'] as const) {
      const ratio = contrast(p.laneEdgePast, p[ground]);
      expect(ratio, `${theme}: laneEdgePast on ${ground} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
    }
  });
});

/**
 * r14-gf5 (Robin N214-2 „Das getippte Feld soll sich dezent abheben“, N214 „leicht minimal abhebt“): the tapped cell at the touch
 * is one quiet step raised – ONE tone for every week (R14-GF5-G1), lighter than each band under it: the lane, the current week's
 * band and the past band, at least 1.10:1 above each (visible in every week, also in Deep's past band, where the first tone stood at
 * 1.04–1.06:1 and a tapped cell looked like one of a past week) and at most 1.45:1 (quiet: a step, never a highlight); a value of
 * the palette, no accent tint (neutral like the lanes).
 */
describe('getippte Zelle: eine leise Stufe gehoben (r14-gf5)', () => {
  const lum = (hex: string) => contrast(hex, '#000000');
  const UNDER = ['lane', 'laneCurrent', 'lanePast'] as const;
  it.each(THEMES)('%s: one tone, lighter than every band under it, 1.10–1.45:1, a palette tone', (theme) => {
    const p = PALETTES[theme];
    for (const under of UNDER) {
      const ratio = contrast(p.laneRaised, p[under]);
      expect(lum(p.laneRaised), `${theme}: laneRaised lighter than ${under}`).toBeGreaterThan(lum(p[under]));
      expect(ratio, `${theme}: laneRaised on ${under} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.1);
      expect(ratio, `${theme}: laneRaised on ${under} = ${ratio.toFixed(3)}:1`).toBeLessThanOrEqual(1.45);
    }
    // no new tone: a raised surface or the lane's edge tone of the palette
    expect([p.surface, p.surface2, p.laneEdge]).toContain(p.laneRaised);
  });
});

/**
 * r14-bf (Auftrag runde14-1.1-marke-1 Paket BF, Abnahme (a)): the buttons of a board cell, the edge of the pinboard's item card in
 * Lite, the tone fields in the categories' window.
 */
describe('kleine Bildfunde (r14-bf)', () => {
  it.each(THEMES)('%s: „Aufgabe“ und „Termin“ in ink2 mindestens 4,5:1 auf jeder Zelle, mit der Maus darüber und gedrückt (P62)', (theme) => {
    const p = PALETTES[theme];
    for (const g of ['lane', 'laneCurrent', 'lanePast', 'laneRaised', 'controlHover', 'controlPressed'] as const) {
      const ratio = contrast(p.ink2, p[g]);
      expect(ratio, `${theme}: ink2 on ${g} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(TEXT);
    }
  });

  it('lite: the edge of the pinboard’s item card at least 1.5:1 on the table and on every card tone (P11); deep keeps its own', () => {
    const p = PALETTES.lite;
    const onTable = contrast(p.weekLine, p.ground);
    expect(onTable, `weekLine on ground = ${onTable.toFixed(2)}:1`).toBeGreaterThanOrEqual(1.5);
    for (const k of CATEGORY_KEYS) {
      const onCard = contrast(p.weekLine, categorySoft(k, 'lite'));
      expect(onCard, `weekLine on catSoft.${k} = ${onCard.toFixed(2)}:1`).toBeGreaterThanOrEqual(1.5);
    }
    // what the card had, and the next stronger line of the palette: both below the Abnahme
    expect(contrast(p.border, p.ground)).toBeLessThan(1.5);
    expect(contrast(p.borderStrong, p.ground)).toBeLessThan(1.5);
  });

  it.each(THEMES)('%s: the edge of a tone field in the categories’ window at least 3:1 on the window (P16)', (theme) => {
    const p = PALETTES[theme];
    for (const g of ['surface', 'surface2'] as const) {
      const ratio = contrast(p.controlEdge, p[g]);
      expect(ratio, `${theme}: controlEdge on ${g} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(NON_TEXT);
    }
  });
});

/**
 * r13-u9 (Robin N061 V337, N073; U-E13, VORGABE r13-u9a §3 and §5) and r13-g4 (Robin N098 V419: „nicht orangeton sonder etwas
 * dunkler als zukünftige wochen“; G4-E1 to E3): the current week is a quiet band without an edge (N042) – each surface of its row
 * (lane, table, hollow) one step DARKER than its future counterpart and neutral: only the lightness drops, no accent mixed in (red −
 * blue and red − green at most 1 above the counterpart, 8 bit). Lite 1.06–1.12:1, Deep 1.04–1.10:1 (in the dark the same perceived
 * step is a smaller WCAG ratio). The hollow stays sunken below the band's lane, the lane apart from the band's table; the band apart
 * from the drag's target (accentSoft) and from the past band; a card without a category stays apart from the darker lane; the week's
 * joint stays a visible hairline on the tables it crosses (≥ 1.15:1) and never heavier than borderStrong.
 */
describe('aktuelle Woche: ein leises Band, dunkler statt Akzent (r13-u9, r13-g4)', () => {
  const lum = (hex: string) => contrast(hex, '#000000');
  const BAND_RANGE: Record<ThemeName, readonly [number, number]> = { lite: [1.06, 1.12], deep: [1.04, 1.1] };
  const SURFACES = [
    ['laneCurrent', 'lane'],
    ['groundCurrent', 'ground'],
    ['slotFillCurrent', 'slotFill'],
  ] as const;
  /** Warmth of a tone in 8 bit: red − blue and red − green (an accent tint pulls both up). */
  const warmth = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return { rb: r - b, rg: r - g };
  };

  it.each(THEMES)('%s: lane, table and hollow of the band one step darker than their counterparts, within the theme’s range', (theme) => {
    const p = PALETTES[theme];
    const [min, max] = BAND_RANGE[theme];
    for (const [band, now] of SURFACES) {
      const ratio = contrast(p[band], p[now]);
      expect(lum(p[band]), `${theme}: ${band} darker than ${now}`).toBeLessThan(lum(p[now]));
      expect(ratio, `${theme}: ${band} against ${now} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(min);
      expect(ratio, `${theme}: ${band} against ${now} = ${ratio.toFixed(3)}:1`).toBeLessThanOrEqual(max);
    }
  });

  it.each(THEMES)('%s: the band is neutral – no accent tone in lane, table, hollow and joint', (theme) => {
    const p = PALETTES[theme];
    for (const [band, now] of [...SURFACES, ['borderCurrent', 'border']] as const) {
      const [b, n] = [warmth(p[band]), warmth(p[now])];
      expect(b.rb, `${theme}: ${band} red−blue ${b.rb} against ${now} ${n.rb}`).toBeLessThanOrEqual(n.rb + 1);
      expect(b.rg, `${theme}: ${band} red−green ${b.rg} against ${now} ${n.rg}`).toBeLessThanOrEqual(n.rg + 1);
    }
  });

  it.each(THEMES)('%s: the hollow sunken below the band’s lane, the lane apart from the band’s table', (theme) => {
    const p = PALETTES[theme];
    const sunk = contrast(p.slotFillCurrent, p.laneCurrent);
    expect(lum(p.slotFillCurrent), `${theme}: slotFillCurrent darker than laneCurrent`).toBeLessThan(lum(p.laneCurrent));
    expect(sunk, `${theme}: slotFillCurrent on laneCurrent = ${sunk.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.03);
    const table = contrast(p.laneCurrent, p.groundCurrent);
    expect(table, `${theme}: laneCurrent against groundCurrent = ${table.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.05);
  });

  // a card without a category's colour on its own lies on the band's lane in its soft fill (categorySoft); the darker lane comes
  // closer to Lite's soft fills (on lane ≈ 1.18–1.25:1) – they keep ≥ 1.10:1 (G19 builds its category tones on this distance)
  it('lite: every soft card fill stays ≥ 1.10:1 apart from the band’s lane', () => {
    for (const k of CATEGORY_KEYS) {
      const ratio = contrast(categorySoft(k, 'lite'), PALETTES.lite.laneCurrent);
      expect(ratio, `lite: catSoft.${k} against laneCurrent = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.1);
    }
  });

  // r13-g10 (R13-G4-B1): inside the band a card lies in its slot's fill (slotFillCurrent), darker than the lane – Lite's soft fills
  // come closest there (1.037 olive … 1.096:1 at r13-g4; the card's edge and shadow carry the rest). A floor so that G19's
  // category tones cannot lower it unnoticed; Deep's soft fills are lighter than every slot fill, far above it.
  it.each(THEMES)('%s: every soft card fill stays ≥ 1.03:1 apart from the band’s slot fill', (theme) => {
    for (const k of CATEGORY_KEYS) {
      const ratio = contrast(categorySoft(k, theme), PALETTES[theme].slotFillCurrent);
      expect(ratio, `${theme}: catSoft.${k} against slotFillCurrent = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.03);
    }
  });

  // Deep's soft fills are lighter than the lanes: the darker band moves away from them (computed, no threshold of its own)
  it('deep: the darker band moves away from every soft card fill', () => {
    const p = PALETTES.deep;
    for (const k of CATEGORY_KEYS) {
      const soft = categorySoft(k, 'deep');
      expect(lum(soft), `deep: catSoft.${k} lighter than the lane`).toBeGreaterThan(lum(p.lane));
      expect(contrast(soft, p.laneCurrent), `deep: catSoft.${k} further from laneCurrent than from lane`).toBeGreaterThan(contrast(soft, p.lane));
    }
  });

  // r14-fa (N292, wanted change 2 of 2): the drag's target is accentWash since r14-fa (before accentSoft)
  it.each(THEMES)('%s: the band stays apart from the drag’s target (accentWash) and from the past band', (theme) => {
    const p = PALETTES[theme];
    for (const [a, b, min] of [
      ['laneCurrent', 'accentWash', 1.05],
      ['laneCurrent', 'lanePast', 1.04],
      ['groundCurrent', 'groundPast', 1.04],
    ] as const) {
      const ratio = contrast(p[a], p[b]);
      expect(ratio, `${theme}: ${a} against ${b} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(min);
    }
  });

  // r14-wt (E37, L-78): the week's joint is `weekLine` since r14-wt (its own block below); borderCurrent stays the edge of the
  // calendar's today bands (todayTones), border the app's hairline – both still visible on the tables they cross (before r14-wt
  // this case read „the week’s joint is a visible hairline …“: border and borderCurrent were the board's row foot)
  it.each(THEMES)('%s: the band’s edge (borderCurrent) and the hairline (border) visible on every table they cross, never heavier than borderStrong', (theme) => {
    const p = PALETTES[theme];
    for (const [line, ground] of [
      ['border', 'ground'],
      ['border', 'groundPast'],
      ['borderCurrent', 'groundCurrent'],
      ['borderCurrent', 'ground'],
      ['borderCurrent', 'groundPast'],
    ] as const) {
      const ratio = contrast(p[line], p[ground]);
      expect(ratio, `${theme}: ${line} on ${ground} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
    }
    for (const line of ['border', 'borderCurrent'] as const) expect(contrast(p[line], p.lane), `${theme}: ${line} on lane`).toBeLessThanOrEqual(contrast(p.borderStrong, p.lane) + 1e-9);
  });
});

/**
 * r14-wt (Auftrag runde14-1.0.2-teil-d Paket WT, E37; Robin N267 „die Trennungslinien von den Kalenderwochen im Wochenboard, die
 * sind zu dezent noch … dicker, größer, dunkler, whatever. Vielleicht beim Dark Layout sogar auch“, N271 „A mit großer KW-Nummer“):
 * the line between two weeks (`weekLine`, 2 px across the row) at least 1.7:1 against every surface beside it – lane and table of
 * the future weeks, the current week's band (lane, table), the past band (lane, table) and the tapped cell at the touch – in both
 * themes, and the heaviest hairline of the board.
 */
/**
 * Ansichtswahl „Karton“ (r14-kz, E39; Robin N287 „darf es nicht rund sein“, N289 „ich finde ehrlich C am besten. Vielleicht mit
 * ein bisschen deutlicher noch die Schrift … die Icons logischerweise“): the views on a hollow let into the bar, the chosen one a
 * card on it, no accent. Names and symbols in `ink` in every state: ≥ 9:1 at rest (on the hollow), on hover and pressed, ≥ 10:1
 * chosen (on the card), the symbol (same ink) ≥ 4.5:1 anyway. The card lies lighter than the hollow (≥ 1.25:1), the hollow apart
 * from the bar (≥ 1.15:1, the hairline step); a hovered tab never reads as a second chosen one (the card ≥ 1.15:1 above it).
 * Every tone but the shadows is one the palette already has (no new colour value).
 */
describe('Ansichtswahl „Karton“ (r14-kz, E39)', () => {
  const lum = (hex: string) => contrast(hex, '#000000');

  it.each(THEMES)('%s: names and symbols in ink – at rest ≥ 9:1 on the hollow, on hover and pressed ≥ 9:1, chosen ≥ 10:1 on the card', (theme) => {
    const p = PALETTES[theme];
    const at = (ground: keyof Palette, min: number) => {
      const r = contrast(p.ink, p[ground]);
      expect(r, `${theme}: ink on ${ground} = ${r.toFixed(3)}:1`).toBeGreaterThanOrEqual(min);
      // the symbol is drawn in the same ink (stroke 2): a non-text control ≥ 4.5:1 is the lower bound of the Auftrag
      expect(r, `${theme}: symbol on ${ground}`).toBeGreaterThanOrEqual(4.5);
    };
    at('viewWell', 9);
    at('viewHover', 9);
    at('viewPressed', 9);
    at('viewCard', 10);
  });

  it.each(THEMES)('%s: the card lies lighter than the hollow (≥ 1.25:1), the hollow apart from the bar (≥ 1.15:1)', (theme) => {
    const p = PALETTES[theme];
    expect(lum(p.viewCard), `${theme}: card lighter than the hollow`).toBeGreaterThan(lum(p.viewWell));
    const card = contrast(p.viewCard, p.viewWell);
    expect(card, `${theme}: viewCard/viewWell = ${card.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.25);
    expect(lum(p.viewWell), `${theme}: the hollow lies below the bar`).toBeLessThan(lum(p.bar));
    const well = contrast(p.viewWell, p.bar);
    expect(well, `${theme}: viewWell/bar = ${well.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
  });

  it.each(THEMES)('%s: hover visible on the hollow (≥ 1.05:1), the card ≥ 1.15:1 above it; pressed is a step of its own', (theme) => {
    const p = PALETTES[theme];
    const hover = contrast(p.viewHover, p.viewWell);
    expect(hover, `${theme}: viewHover/viewWell = ${hover.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.05);
    const above = contrast(p.viewCard, p.viewHover);
    expect(above, `${theme}: viewCard/viewHover = ${above.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
    const pressed = contrast(p.viewPressed, p.viewHover);
    expect(pressed, `${theme}: viewPressed/viewHover = ${pressed.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.05);
    // pressed sinks (darker than hover in both themes) and never reads as a second card (Selbstkritik r14-kz: Deep #39342c lay
    // 1.01:1 beside the card)
    expect(lum(p.viewPressed), `${theme}: pressed lies deeper than hover`).toBeLessThan(lum(p.viewHover));
    const card = contrast(p.viewCard, p.viewPressed);
    expect(card, `${theme}: viewCard/viewPressed = ${card.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
  });

  // r14-fm2 (ME12, E64 a; Entscheid 5 of r22, R14-KZ-B2): the phone's switcher lies as a card on the bar; pressed and open it
  // sinks into viewPressed without its shadow – deeper than the card (never lighter, as controlPressed was in the dark), ≥ 1.4:1
  // against it in both themes (the Auftrag reckons dark 1.51:1, light 1.53:1)
  it.each(THEMES)('%s: phone switcher pressed (viewPressed) lies deeper than its card, ≥ 1.4:1 against it', (theme) => {
    const p = PALETTES[theme];
    expect(lum(p.viewPressed), `${theme}: pressed deeper than the card`).toBeLessThan(lum(p.viewCard));
    const r = contrast(p.viewPressed, p.viewCard);
    expect(r, `${theme}: viewPressed/viewCard = ${r.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.4);
  });

  it.each(THEMES)('%s: hollow, card, hover and pressed are tones of the palette, the shadows no accent', (theme) => {
    const p = PALETTES[theme];
    const own = new Set(['viewWell', 'viewCard', 'viewHover', 'viewPressed', 'viewWellShadow', 'viewCardShadow']);
    const others = new Set(Object.entries(p).filter(([k]) => !own.has(k)).map(([, v]) => v));
    for (const k of ['viewWell', 'viewCard', 'viewHover', 'viewPressed'] as const) expect(others.has(p[k]), `${theme}: ${k} ${p[k]} is a tone the palette has`).toBe(true);
    for (const k of ['viewWell', 'viewCard', 'viewHover', 'viewPressed', 'viewWellShadow', 'viewCardShadow'] as const) {
      expect(p[k].toLowerCase(), `${theme}: ${k} without the accent`).not.toContain(p.accent.toLowerCase());
    }
  });
});

describe('Wochenfuge: weekLine (r14-wt, E37)', () => {
  const BESIDE = ['lane', 'ground', 'laneCurrent', 'groundCurrent', 'lanePast', 'groundPast', 'laneRaised'] as const;

  it.each(THEMES)('%s: weekLine ≥ 1.7:1 against lane, table, the current week’s band, the past band and the tapped cell', (theme) => {
    const p = PALETTES[theme];
    for (const s of BESIDE) {
      const ratio = contrast(p.weekLine, p[s]);
      expect(ratio, `${theme}: weekLine on ${s} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.7);
    }
  });

  it.each(THEMES)('%s: heavier on the lane than every other hairline of the board (borderStrong, border, borderCurrent, laneEdge)', (theme) => {
    const p = PALETTES[theme];
    const own = contrast(p.weekLine, p.lane);
    for (const line of ['borderStrong', 'border', 'borderCurrent', 'laneEdge'] as const) {
      const other = contrast(p[line], p.lane);
      expect(own, `${theme}: weekLine ${own.toFixed(3)}:1 against ${line} ${other.toFixed(3)}:1 on the lane`).toBeGreaterThan(other);
    }
  });

  it('the values of E37 (Vorschlag der Leitung, unbestätigt): Lite #aaa59c, Deep #5f584c', () => {
    expect(PALETTES.lite.weekLine).toBe('#aaa59c');
    expect(PALETTES.deep.weekLine).toBe('#5f584c');
  });
});

/**
 * Heute im Kalender (r13-kk2; Robin N098 V419 „bitte nicht orangeton sonder etwas dunkler als zukünftige wochen“, Durchsicht §0
 * Abweichung 6, KK2-E1): today as the current week in the board – its column (head, all-day cell, body, the range view's bands) in the
 * band's lane, the range view's gaps in the band's table with the bands' edges in the band's joint, the number in ink on a quiet disc of
 * the band's table, the weekday in ink; the mark's one accent is the 6-px dot. Computed from the tokens through the roles the calendar
 * paints with (todayTones.ts): no accent tone in weekday, number or disc (3 × 2 cases); the number ≥ 4.5:1 on its disc, the weekday on
 * today's head; disc and column ≥ 1.04:1 apart from the neighbouring day (as the board's band); cards, stripes, text, the now line and
 * the dot on today's column keep at least the distances of „aktuelle Woche“ above.
 */
describe('Heute im Kalender: Band-Töne der aktuellen Woche statt Akzent (r13-kk2)', () => {
  const lum = (hex: string) => contrast(hex, '#000000');
  const tone = (theme: ThemeName, role: keyof typeof TODAY_TONES) => PALETTES[theme][TODAY_TONES[role]];

  it('KK2-E1: today’s column takes the current week’s band tones, the dot keeps the accent; the mark is on', () => {
    expect(TODAY_TONES).toEqual({ column: 'laneCurrent', gap: 'groundCurrent', edge: 'borderCurrent', disc: 'groundCurrent', weekday: 'ink', number: 'ink', dot: 'accent' });
    expect(TODAY_AS_BAND, 'rollback switch').toBe(true);
  });

  const MARKS = THEMES.flatMap((theme) => (['weekday', 'number', 'disc'] as const).map((role) => [theme, role] as const));
  it.each(MARKS)('%s: today’s %s is no accent tone', (theme, role) => {
    const value = tone(theme, role);
    for (const a of ['accent', 'accentInk', 'accentContrast'] as const) expect(value, `${theme}: ${role} ${value} is not ${a}`).not.toBe(PALETTES[theme][a]);
  });

  it.each(THEMES)('%s: the number ≥ 4.5:1 on its disc, the weekday ≥ 4.5:1 on today’s head', (theme) => {
    const number = contrast(tone(theme, 'number'), tone(theme, 'disc'));
    const weekday = contrast(tone(theme, 'weekday'), tone(theme, 'column'));
    expect(number, `${theme}: number on its disc = ${number.toFixed(2)}:1`).toBeGreaterThanOrEqual(TEXT);
    expect(weekday, `${theme}: weekday on today's head = ${weekday.toFixed(2)}:1`).toBeGreaterThanOrEqual(TEXT);
  });

  it.each(THEMES)('%s: disc and column darker than the neighbouring day and ≥ 1.04:1 apart, the disc ≥ 1.04:1 on its head', (theme) => {
    const p = PALETTES[theme];
    for (const [what, a, b] of [
      ['column against the neighbour', tone(theme, 'column'), p.lane],
      ['gap against the neighbour', tone(theme, 'gap'), p.ground],
      ['disc against the neighbour’s head', tone(theme, 'disc'), p.lane],
      ['disc on today’s head', tone(theme, 'disc'), tone(theme, 'column')],
    ] as const) {
      const ratio = contrast(a, b);
      expect(lum(a), `${theme}: ${what} – darker`).toBeLessThan(lum(b));
      expect(ratio, `${theme}: ${what} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.04);
    }
  });

  it.each(THEMES)('%s: the bands’ edges a visible hairline on today’s gaps, never heavier than borderStrong', (theme) => {
    const p = PALETTES[theme];
    const edge = contrast(tone(theme, 'edge'), tone(theme, 'gap'));
    expect(edge, `${theme}: edge on today's gap = ${edge.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
    expect(contrast(tone(theme, 'edge'), p.lane), `${theme}: edge on lane`).toBeLessThanOrEqual(contrast(p.borderStrong, p.lane) + 1e-9);
  });

  it.each(THEMES)('%s: cards, stripes, text, the now line and the dot on today’s column keep the current week’s distances', (theme) => {
    const p = PALETTES[theme];
    const column = tone(theme, 'column');
    for (const k of CATEGORY_KEYS) {
      const soft = categorySoft(k, theme);
      if (theme === 'lite') expect(contrast(soft, column), `lite: catSoft.${k} on today's column`).toBeGreaterThanOrEqual(1.1);
      else expect(contrast(soft, column), `deep: catSoft.${k} further from today's column than from lane`).toBeGreaterThan(contrast(soft, p.lane));
      expect(contrast(CATEGORY[k][theme], column), `${theme}: stripe ${k} on today's column`).toBeGreaterThanOrEqual(NON_TEXT);
    }
    for (const fg of ['ink', 'ink2', 'muted'] as const) expect(contrast(p[fg], column), `${theme}: ${fg} on today's column`).toBeGreaterThanOrEqual(TEXT);
    for (const g of [column, tone(theme, 'gap')]) expect(contrast(p.now, g), `${theme}: now line on ${g}`).toBeGreaterThanOrEqual(NON_TEXT);
    expect(contrast(tone(theme, 'dot'), column), `${theme}: the today dot on today's head`).toBeGreaterThanOrEqual(NON_TEXT);
    // r14-fa (N292, wanted change 2 of 2): the drag's target is accentWash
    expect(contrast(column, p.accentWash), `${theme}: today's column apart from the drag's target`).toBeGreaterThanOrEqual(1.05);
  });
});

/**
 * Lite-Ebenenleiter (V295; r12fs/fs1-hell, Robin N056 point 13 „das helle design noch etwas dunkler und kontrastreicher“):
 * Lite is built like Deep from three layers – table (`ground`), sheet (`lane`, `bar`, `bg`), raised (`surface`: menus, dialogs,
 * fields, pinboard cards) – so the large surfaces are no longer pure white, while hairlines do not get heavier. Thresholds from
 * the order (docs/auftraege/runde12-feinschliff.md, Paket fs1 Anf. 5; analysis design-hell.md §5).
 */
describe('Lite-Ebenenleiter (V295)', () => {
  const p = PALETTES.lite;
  const lum = (hex: string) => contrast(hex, '#000000');

  it('table < sheet < raised (luminance)', () => {
    expect(lum(p.ground), 'ground darker than lane').toBeLessThan(lum(p.lane));
    expect(lum(p.lane), 'lane darker than surface').toBeLessThan(lum(p.surface));
  });

  it('table → sheet 1.12–1.25:1, table → raised ≥ 1.25:1', () => {
    const sheet = contrast(p.ground, p.lane);
    expect(sheet, `ground/lane = ${sheet.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.12);
    expect(sheet, `ground/lane = ${sheet.toFixed(3)}:1`).toBeLessThanOrEqual(1.25);
    const raised = contrast(p.surface, p.ground);
    expect(raised, `surface/ground = ${raised.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.25);
  });

  it.each(['lane', 'bar', 'bg', 'surface2'] as const)('%s is no pure white (only raised things are)', (k) => {
    expect(p[k].toLowerCase()).not.toBe('#ffffff');
  });

  // r12fs/halt-fs1 (FS1-HELL-B3, decision of the lead after Prüfung 1): details, library list, full-screen routes and heads lie
  // on the sheet, the files area and the pinboard stay on the table; the panel's edge (`border`, Inspector edgeOf, library
  // edge) stays at least as visible as before (1.15:1 against the table) – now on both sides of the line
  it('side panels (surface2) on the sheet, their edge visible against panel and table (≥ 1.15:1)', () => {
    expect(p.surface2).toBe(p.lane);
    const step = contrast(p.surface2, p.ground);
    expect(step, `surface2/ground = ${step.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.12);
    for (const g of ['surface2', 'ground'] as const) {
      const r = contrast(p.border, p[g]);
      expect(r, `border/${g} = ${r.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
    }
  });

  it('hairlines: border visible on the table (≥ 1.15:1), borderStrong not heavier on the sheet (≤ 1.8:1)', () => {
    const border = contrast(p.border, p.ground);
    expect(border, `border/ground = ${border.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
    const strong = contrast(p.borderStrong, p.lane);
    expect(strong, `borderStrong/lane = ${strong.toFixed(3)}:1`).toBeLessThanOrEqual(1.8);
  });

  it('tab hover is visible on the table (≥ 1.15:1)', () => {
    const r = contrast(p.tabHover, p.ground);
    expect(r, `tabHover/ground = ${r.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
  });

  // r13-g19 (G19-E2): the span 1.15–1.30:1 holds for the tone without a category (shade 0); for a category's shades 1–10 the text
  // contrast replaces the upper bound 1.30 („Abstufung je Kategorie (G19)“ below)
  it.each(CATEGORY_KEYS)('card tint %s: 1.15–1.30:1 against the lane, hue within 20° of its category', (k) => {
    const soft = categorySoft(k, 'lite');
    expect(soft).toBe(CATEGORY[k].liteSoft);
    const r = contrast(soft, p.lane);
    expect(r, `${k}: liteSoft/lane = ${r.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.15);
    expect(r, `${k}: liteSoft/lane = ${r.toFixed(3)}:1`).toBeLessThanOrEqual(1.3);
    const d = hueDistance(hue(soft), hue(CATEGORY[k].lite));
    expect(d, `${k}: ${soft} lies ${d.toFixed(0)}° from ${CATEGORY[k].lite}`).toBeLessThanOrEqual(20);
  });

  // Deep stays bit-identical (G11): the new tokens take existing Deep tones
  it('deep: accentInk is the accent, tabHover the controlHover', () => {
    expect(PALETTES.deep.accentInk).toBe(PALETTES.deep.accent);
    expect(PALETTES.deep.tabHover).toBe(PALETTES.deep.controlHover);
  });
});

/**
 * Deep-Kasterl-Tönung (V477; r13-kf1, Robin N123: „dunkle farben zb hier braun müssen anderes dargestellt werden … konsistentes
 * mappen wird am robustesten sein“; KF-E1 to E4): every surface in a category's colour in Deep takes one fixed value
 * `CATEGORY[k].deepSoft` – all eight equally light in OKLCH, a quiet tone of their own category, never brown or khaki, apart from
 * each other and from the lanes. Thresholds from the order (docs/auftraege/runde13-los-m.md, Paket KF1, „Abnahme in Zahlen“).
 */
describe('Deep-Kasterl-Tönung (V477)', () => {
  const p = PALETTES.deep;
  const fills = CATEGORY_KEYS.map((k) => ({ k, hex: CATEGORY[k].deepSoft, lch: oklch(CATEGORY[k].deepSoft) }));

  it('the OKLCH helper matches Ottosson’s reference values', () => {
    const white = oklch('#ffffff');
    expect(white.L).toBeCloseTo(1, 3);
    expect(white.C).toBeLessThan(1e-3);
    const red = oklch('#ff0000');
    expect(red.L).toBeCloseTo(0.628, 3);
    expect(red.C).toBeCloseTo(0.2577, 3);
    expect(red.h).toBeCloseTo(29.23, 1);
    const blue = oklch('#0000ff');
    expect(blue.L).toBeCloseTo(0.452, 3);
    expect(blue.h).toBeCloseTo(264.05, 1);
  });

  it('8 of 8 categories carry their fixed fill, categorySoft returns it (no mix at runtime)', () => {
    expect(fills).toHaveLength(8);
    for (const { k, hex } of fills) {
      expect(hex, `${k}: deepSoft`).toMatch(/^#[0-9a-f]{6}$/);
      expect(categorySoft(k, 'deep'), `${k}: categorySoft(deep)`).toBe(hex);
    }
  });

  it.each(CATEGORY_KEYS)('%s: L 0.355–0.375, chroma 0.012–0.030, hue within 8° of its category, never brown or khaki (35–95°)', (k) => {
    const { L, C, h } = oklch(CATEGORY[k].deepSoft);
    const label = `${k}: ${CATEGORY[k].deepSoft} = L ${L.toFixed(4)}, C ${C.toFixed(4)}, h ${h.toFixed(1)}°`;
    expect(L, label).toBeGreaterThanOrEqual(0.355);
    expect(L, label).toBeLessThanOrEqual(0.375);
    expect(C, label).toBeGreaterThanOrEqual(0.012);
    expect(C, label).toBeLessThanOrEqual(0.03);
    const d = hueDistance(h, oklch(CATEGORY[k].deep).h);
    expect(d, `${label} lies ${d.toFixed(1)}° from ${CATEGORY[k].deep}`).toBeLessThanOrEqual(8);
    expect(h >= 35 && h <= 95, `${label}: brown or khaki`).toBe(false);
  });

  it('all eight equally light: largest minus smallest L ≤ 0.010', () => {
    const Ls = fills.map((f) => f.lch.L);
    const spread = Math.max(...Ls) - Math.min(...Ls);
    expect(spread, `L ${Ls.map((l) => l.toFixed(4)).join(', ')}`).toBeLessThanOrEqual(0.01);
  });

  it('every pair of fills apart: ΔE (OKLab) ≥ 0.008 (28 pairs)', () => {
    let pairs = 0;
    for (let i = 0; i < fills.length; i++) {
      for (let j = i + 1; j < fills.length; j++) {
        pairs++;
        const d = deltaE(fills[i].hex, fills[j].hex);
        expect(d, `${fills[i].k}/${fills[j].k}: ΔE ${d.toFixed(4)}`).toBeGreaterThanOrEqual(0.008);
      }
    }
    expect(pairs).toBe(28);
  });

  it.each(CATEGORY_KEYS)('%s: apart from the lanes – ≥ 1.45:1 against lane, ≥ 1.30:1 against lanePast', (k) => {
    const hex = CATEGORY[k].deepSoft;
    const lane = contrast(hex, p.lane);
    const past = contrast(hex, p.lanePast);
    expect(lane, `${k}: ${hex} against lane = ${lane.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.45);
    expect(past, `${k}: ${hex} against lanePast = ${past.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.3);
  });
});

/**
 * Abstufung je Kategorie (r13-g19; Robin N091 V399 „standardmäßig eine abstufung wählbar … standard farbton ohne etikette bleibt so
 * … vorsicht was hier für farbtöne zugelassen werden, alle sollten noch zum gesamtdesign fürs wochenboard passen“; G19-E2): 10 shades
 * per column colour and theme (8 × 2 × 10 = 160 tones) on a straight OKLab line from the tone without a category, which stays the
 * quietest. Every tone at its rounded hex value: ink, ink2 ≥ 4.5:1; muted (checkbox ring, appointment sign, `Repeat` – r13-kh1) and good (done) ≥ 3:1; at
 * least the base tone's distance to lane, lanePast and laneCurrent. Neighbouring steps and step 1 to the base ΔE ≥ dE − 2·r; dE per
 * theme and r (the largest rounding error of a tone) from the feasibility script (docs/nachweise/runde13/r13-g19/README.md).
 */
describe('Abstufung je Kategorie (G19)', () => {
  /** dE per theme and r, as the feasibility script computed them (.werkstatt/r13m/r13-g19/machbarkeit.mjs, phi lite 56°, deep 28°). */
  const FEASIBLE: Record<ThemeName, { phi: number; dE: number }> = { lite: { phi: 56, dE: 0.009 }, deep: { phi: 28, dE: 0.004 } };
  const R = 0.00166;
  const STEPS = Array.from({ length: SHADE_STEPS }, (_, i) => i + 1);
  const TONES = THEMES.flatMap((theme) => CATEGORY_KEYS.flatMap((k) => STEPS.map((s) => [theme, k, s] as const)));
  const lum = (hex: string) => contrast(hex, '#000000');
  /** The exact point of step s on the theme's line (independent of tokens.ts: this file's own OKLab helper). */
  const exactPoint = (theme: ThemeName, k: CategoryColorKey, s: number): [number, number, number] => {
    const base = oklab(categorySoft(k, theme));
    const a = (FEASIBLE[theme].phi * Math.PI) / 180;
    const h = Math.atan2(base[2], base[1]);
    const t = s * FEASIBLE[theme].dE;
    const sL = theme === 'lite' ? -1 : 1;
    return [base[0] + t * sL * Math.sin(a), base[1] + t * Math.cos(a) * Math.cos(h), base[2] + t * Math.cos(a) * Math.sin(h)];
  };

  it('the ladder is the feasibility script’s: phi and dE per theme, dE at most 0.012, 10 steps', () => {
    expect(SHADE_STEPS).toBe(10);
    expect(SHADE_LADDER).toEqual(FEASIBLE);
    for (const theme of THEMES) expect(SHADE_LADDER[theme].dE, theme).toBeLessThanOrEqual(0.012);
    expect(TONES).toHaveLength(160);
  });

  it.each(THEMES)('%s: shade 0 is the tone without a category (categorySoft, unchanged since KF1)', (theme) => {
    for (const k of CATEGORY_KEYS) {
      expect(categoryShade(k, theme, 0), k).toBe(categorySoft(k, theme));
      expect(categorySoft(k, theme), k).toBe(theme === 'deep' ? CATEGORY[k].deepSoft : CATEGORY[k].liteSoft);
    }
  });

  it.each(TONES)('%s %s step %i: ink, ink2 ≥ 4.5:1, muted, good ≥ 3:1, at least the base’s distance to the three lanes', (theme, k, s) => {
    const p = PALETTES[theme];
    const hex = categoryShade(k, theme, s);
    const base = categorySoft(k, theme);
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    for (const fg of ['ink', 'ink2'] as const) expect(contrast(p[fg], hex), `${fg} on ${hex}`).toBeGreaterThanOrEqual(TEXT);
    for (const fg of ['muted', 'good'] as const) expect(contrast(p[fg], hex), `${fg} on ${hex}`).toBeGreaterThanOrEqual(NON_TEXT);
    for (const lane of ['lane', 'lanePast', 'laneCurrent'] as const) {
      expect(contrast(hex, p[lane]), `${hex} against ${lane} (base ${contrast(base, p[lane]).toFixed(3)})`).toBeGreaterThanOrEqual(contrast(base, p[lane]));
    }
    // R13-G4-B1's floor for a card in the current week's hollow holds for the shades too
    expect(contrast(hex, p.slotFillCurrent), `${hex} against slotFillCurrent`).toBeGreaterThanOrEqual(1.03);
  });

  it.each(THEMES)('%s: each tone lies within r of its exact point on the line (hue fixed, step s at s · dE)', (theme) => {
    let worst = 0;
    for (const k of CATEGORY_KEYS) {
      for (const s of STEPS) {
        const p = exactPoint(theme, k, s);
        const q = oklab(categoryShade(k, theme, s));
        worst = Math.max(worst, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
      }
    }
    expect(worst, `${theme}: largest rounding error ${worst.toFixed(5)}`).toBeLessThanOrEqual(R + 1e-5);
  });

  it.each(THEMES)('%s: neighbouring steps and step 1 to the base ΔE ≥ dE − 2·r; 10 different hex values per colour', (theme) => {
    const min = FEASIBLE[theme].dE - 2 * R;
    for (const k of CATEGORY_KEYS) {
      const ladder = [0, ...STEPS].map((s) => categoryShade(k, theme, s));
      for (const s of STEPS) {
        const d = deltaE(ladder[s], ladder[s - 1]);
        expect(d, `${theme} ${k}: step ${s - 1} → ${s} (${ladder[s - 1]} → ${ladder[s]}) ΔE ${d.toFixed(4)}`).toBeGreaterThanOrEqual(min);
      }
      expect(new Set(ladder.slice(1)).size, `${theme} ${k}: ${ladder.join(' ')}`).toBe(10);
      expect(new Set(ladder).size, `${theme} ${k}: the base is none of the steps`).toBe(11);
    }
  });

  it.each(THEMES)('%s: the base is the quietest – every step further from it, more colourful, away from the lane (Lite darker, Deep lighter)', (theme) => {
    for (const k of CATEGORY_KEYS) {
      const base = categorySoft(k, theme);
      let last = 0;
      for (const s of STEPS) {
        const hex = categoryShade(k, theme, s);
        const d = deltaE(hex, base);
        expect(d, `${theme} ${k}: step ${s} further from the base than step ${s - 1}`).toBeGreaterThan(last);
        last = d;
        expect(oklch(hex).C, `${theme} ${k}: step ${s} more colourful than the base`).toBeGreaterThan(oklch(base).C);
      }
      const top = categoryShade(k, theme, SHADE_STEPS);
      if (theme === 'lite') expect(lum(top), `lite ${k}: step 10 darker than the base`).toBeLessThan(lum(base));
      else expect(lum(top), `deep ${k}: step 10 lighter than the base`).toBeGreaterThan(lum(base));
    }
  });

  it('steps outside 1–10 fall back to the nearest end (no throw, no new tone)', () => {
    expect(categoryShade('blue', 'lite', -3)).toBe(categorySoft('blue', 'lite'));
    expect(categoryShade('blue', 'lite', 11)).toBe(categoryShade('blue', 'lite', 10));
    expect(categoryShade('blue', 'deep', 4.6)).toBe(categoryShade('blue', 'deep', 5));
  });
});

// r13-kb2 (KB2-E1, FS10-PINNWAND-N1): until now the library's GitHub-dark colours (#A5D6FF …) lay on the light code block
describe('code colours (r13-kb2, KB2-E1)', () => {
  it('ten kinds of our own; the library’s four others (operator, punctuation, variable, embedded) take the code’s colour', () => {
    expect([...CODE_SYNTAX_KINDS].sort()).toEqual(['attribute', 'comment', 'constant', 'function', 'keyword', 'number', 'property', 'string', 'tag', 'type']);
    for (const theme of THEMES) expect(Object.keys(codeSyntaxColors(PALETTES[theme])).sort(), theme).toEqual([...CODE_SYNTAX_KINDS].sort());
  });

  it.each(THEMES)('%s: each of the ten ≥ 4.5:1 on the code block (bgDeep) – 10 colours, computed from the tokens', (theme) => {
    const ground = PALETTES[theme].bgDeep;
    const all = Object.entries(codeSyntaxColors(PALETTES[theme]));
    expect(all).toHaveLength(10);
    const low = all.filter(([, hex]) => contrast(hex, ground) < TEXT).map(([kind, hex]) => `${kind} ${hex} ${contrast(hex, ground).toFixed(2)}:1`);
    expect(low).toEqual([]);
  });

  it.each(THEMES)('%s: a calm set – the coloured kinds equally light (OKLCH L within 0.02) with chroma ≤ 0.13, the comment grey (chroma ≤ 0.03)', (theme) => {
    const c = codeSyntaxColors(PALETTES[theme]);
    const coloured = CODE_SYNTAX_KINDS.filter((k) => k !== 'comment').map((k) => oklch(c[k]));
    const ls = coloured.map((x) => x.L);
    expect(Math.max(...ls) - Math.min(...ls)).toBeLessThanOrEqual(0.02);
    for (const x of coloured) expect(x.C).toBeLessThanOrEqual(0.13);
    expect(oklch(c.comment).C).toBeLessThanOrEqual(0.03);
  });

  it.each(THEMES)('%s: different colours stay apart (ΔE OKLab ≥ 0.06) and apart from the code’s ink', (theme) => {
    const values = [...new Set(Object.values(codeSyntaxColors(PALETTES[theme])))];
    // the counter case: more than one colour at all
    expect(values.length).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < values.length; i++) {
      expect(deltaE(values[i], PALETTES[theme].ink), `${values[i]} against ink`).toBeGreaterThanOrEqual(0.06);
      for (let j = i + 1; j < values.length; j++) expect(deltaE(values[i], values[j]), `${values[i]} ${values[j]}`).toBeGreaterThanOrEqual(0.06);
    }
  });
});

/** CSS3-Farbnamen (Auszug) als Referenz, um den Farbton zu prüfen; Farbwerte dürfen in Tests stehen (Grenz-Test prüft nur src/). */
const CSS_NAMED: Record<string, string> = {
  steelblue: '#4682b4',
  cornflowerblue: '#6495ed',
  royalblue: '#4169e1',
  indianred: '#cd5c5c',
  firebrick: '#b22222',
  mediumpurple: '#9370db',
  rebeccapurple: '#663399',
  darkorchid: '#9932cc',
  seagreen: '#2e8b57',
  mediumseagreen: '#3cb371',
  teal: '#008080',
  cadetblue: '#5f9ea0',
  darkcyan: '#008b8b',
  mediumvioletred: '#c71585',
  deeppink: '#ff1493',
  slateblue: '#6a5acd',
  darkslateblue: '#483d8b',
  olivedrab: '#6b8e23',
  olive: '#808000',
  darkolivegreen: '#556b2f',
};

function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** sRGB hex → OKLab (Björn Ottosson, 2020, https://bottosson.github.io/posts/oklab/): perceptual lightness and colour axes. */
function oklab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const s = parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** sRGB hex → OKLCH: lightness L (0–1), chroma C, hue h in degrees (0–360). */
function oklch(hex: string): { L: number; C: number; h: number } {
  const [L, a, b] = oklab(hex);
  return { L, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

/** Euclidean distance in OKLab (ΔE OK). */
function deltaE(x: string, y: string): number {
  const [p, q] = [oklab(x), oklab(y)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

// r14-ma1 (E52; Robin N283): the strong left edge of an element chosen together with others, `accent`, with a line in `surface`
// between it and the element's tone. The column's stripe (its full colour) is never beside the edge: the edge covers it.
// Sammelrunde Los 1.0.2-D (R14-MA1-G1, L-78: until then the line stood only beside a tone below 3:1): the line is always there, so
// the edge always ends at it – and an element chosen together never looks like one chosen alone, in none of the eight column colours.
describe('Rand der Mehrfachauswahl (E52)', () => {
  it.each(THEMES)('%s: the edge stands out from its line', (theme) => {
    expect(contrast(PALETTES[theme].accent, PALETTES[theme].surface)).toBeGreaterThanOrEqual(CHOICE_EDGE_CONTRAST);
  });

  it.each(THEMES)('%s: the line differs from every tone beside it (all shades of all eight colours)', (theme) => {
    for (const k of CATEGORY_KEYS) for (let s = 0; s <= SHADE_STEPS; s += 1) expect(contrast(categoryShade(k, theme, s), PALETTES[theme].surface), `${k} ${s}`).toBeGreaterThanOrEqual(1.2);
  });

  it.each(THEMES)('%s: chosen together differs from chosen alone in each of the eight column colours – by its form, not by a hue', (theme) => {
    const p = PALETTES[theme];
    // the pixels from the element's outer left edge on: alone the ring's inner 1 px, the stripe's 3, then the tone; together the
    // edge's 4 px, the line, then the tone
    for (const k of CATEGORY_KEYS) {
      const tone = categorySoft(k, theme);
      const stripe = CATEGORY[k][theme];
      const alone = [p.accent, stripe, stripe, stripe, ...Array<string>(4).fill(tone)];
      const together = [...Array<string>(CHOICE_EDGE).fill(p.accent), ...Array<string>(CHOICE_EDGE_GAP[theme]).fill(p.surface), ...Array<string>(4 - CHOICE_EDGE_GAP[theme]).fill(tone)];
      const steps = (row: string[]) => row.slice(1).filter((c, i) => contrast(c, row[i]) >= 1.2).length;
      // together has one clear step more than alone even where the stripe is as light as the accent (red: 1.05:1)
      expect(contrast(together[CHOICE_EDGE], alone[CHOICE_EDGE]), `${k}: the line against the tone there`).toBeGreaterThanOrEqual(1.2);
      if (contrast(stripe, p.accent) < 1.2) expect(steps(together), `${k}: one step more`).toBe(steps(alone) + 1);
    }
  });

  it('the edge and the ring stand out from what lies around the element', () => {
    for (const theme of THEMES) for (const g of ['lane', 'lanePast', 'ground', 'groundPast', 'bg', 'surface2'] as const) expect(contrast(PALETTES[theme].accent, PALETTES[theme][g]), `${theme} ${g}`).toBeGreaterThanOrEqual(NON_TEXT);
  });
});

/** 8-bit sRGB hex → CIELAB (D65, CIE 15:2004). */
function cieLab(hexColor: string): [number, number, number] {
  const h = hexColor.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** CIEDE2000 colour distance of two CIELAB colours (Sharma, Wu, Dalal 2005, „The CIEDE2000 Color-Difference Formula“). */
function ciede2000(lab1: readonly number[], lab2: readonly number[]): number {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;
  const rad = Math.PI / 180;
  const cMean = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(cMean ** 7 / (cMean ** 7 + 25 ** 7)));
  const [a1p, a2p] = [(1 + g) * a1, (1 + g) * a2];
  const [c1p, c2p] = [Math.hypot(a1p, b1), Math.hypot(a2p, b2)];
  const hueOf = (a: number, b: number) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360);
  const [h1p, h2p] = [hueOf(a1p, b1), hueOf(a2p, b2)];
  let dh = 0;
  if (c1p * c2p !== 0) dh = h2p - h1p > 180 ? h2p - h1p - 360 : h2p - h1p < -180 ? h2p - h1p + 360 : h2p - h1p;
  const dH = 2 * Math.sqrt(c1p * c2p) * Math.sin((dh / 2) * rad);
  const lMean = (L1 + L2) / 2;
  const cpMean = (c1p + c2p) / 2;
  let hMean = h1p + h2p;
  if (c1p * c2p !== 0) hMean = Math.abs(h1p - h2p) <= 180 ? (h1p + h2p) / 2 : h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
  const t = 1 - 0.17 * Math.cos((hMean - 30) * rad) + 0.24 * Math.cos(2 * hMean * rad) + 0.32 * Math.cos((3 * hMean + 6) * rad) - 0.2 * Math.cos((4 * hMean - 63) * rad);
  const sL = 1 + (0.015 * (lMean - 50) ** 2) / Math.sqrt(20 + (lMean - 50) ** 2);
  const sC = 1 + 0.045 * cpMean;
  const sH = 1 + 0.015 * cpMean * t;
  const rT = -Math.sin(2 * 30 * Math.exp(-(((hMean - 275) / 25) ** 2)) * rad) * 2 * Math.sqrt(cpMean ** 7 / (cpMean ** 7 + 25 ** 7));
  const [l, c, hh] = [(L2 - L1) / sL, (c2p - c1p) / sC, dH / sH];
  return Math.sqrt(l * l + c * c + hh * hh + rT * c * hh);
}

/**
 * r14-fa (Auftrag runde14-1.1-marke-2, Paket FA, ME1 to ME6; Robin N292 „dass definitiv Bengara ruhig, also B, wenn es um die Farbe
 * geht“): the accent family „Bengara ruhig“. `accentFill` – a filled face with white text or a symbol (dialog's main button, „+“,
 * avatar …) – stands out from the sheet and from dialogs (≥ 3:1). `accentWash` – the wash that says something alone (the target of a
 * drag, bands, search hits) – stays apart from every week's tone, and every text on it stays readable. Red stays clear: the accent
 * and the fill keep a CIEDE2000 distance of ≥ 9 to the now line and ≥ 10 to the error red, in both themes.
 */
describe('Bengara ruhig (r14-fa, ME1–ME6)', () => {
  it('ME1–ME3: the tones of way B (.werkstatt/varianten-marke/kontraste.md), Deep fill #BB4D38', () => {
    const pick = (t: ThemeName) => {
      const p = PALETTES[t];
      return { accent: p.accent, accentFill: p.accentFill, accentInk: p.accentInk, accentSoft: p.accentSoft, accentWash: p.accentWash, accentLine: p.accentLine, accentContrast: p.accentContrast, toastAction: p.toastAction, bad: p.bad, badSoft: p.badSoft, now: p.now };
    };
    expect(pick('lite')).toEqual({ accent: '#ae4230', accentFill: '#ae4230', accentInk: '#983526', accentSoft: '#f5ebe7', accentWash: '#f2dfd8', accentLine: '#e6cbc3', accentContrast: '#ffffff', toastAction: '#e7a794', bad: '#a3283a', badSoft: '#f3dde0', now: '#e0221c' });
    // Deep: bad, badSoft and now stay as they were
    expect(pick('deep')).toEqual({ accent: '#e7a794', accentFill: '#bb4d38', accentInk: '#e7a794', accentSoft: '#2c2420', accentWash: '#3f2924', accentLine: '#5a3a32', accentContrast: '#ffffff', toastAction: '#ae4230', bad: '#d1806f', badSoft: '#37231e', now: '#ea6b57' });
  });

  it.each(THEMES)('%s: the fill stands out from the sheet and from a dialog (accentFill against lane and surface ≥ 3:1)', (theme) => {
    const p = PALETTES[theme];
    for (const g of ['lane', 'surface'] as const) {
      const ratio = contrast(p.accentFill, p[g]);
      expect(ratio, `${theme}: accentFill on ${g} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(NON_TEXT);
    }
  });

  // Sammelrunde 1.1-M (R14-FA-G1): the filled main button answers the mouse and the press – its two tones keep white readable,
  // differ from the rest tone and from each other, and the press is the deepest (it sinks, as R14-KZ-B2 asks of the switcher)
  it.each(THEMES)('%s: the filled button’s hover and press tones (white on them ≥ 4.5:1, each its own tone, the press deepest)', (theme) => {
    const p = PALETTES[theme];
    for (const face of ['accentFill', 'accentFillHover', 'accentFillPressed'] as const) {
      const ratio = contrast(p.accentContrast, p[face]);
      expect(ratio, `${theme}: accentContrast on ${face} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(TEXT);
    }
    expect(new Set([p.accentFill, p.accentFillHover, p.accentFillPressed]).size).toBe(3);
    const lum = (hex: string) => contrast(hex, '#000000');
    expect(lum(p.accentFillPressed)).toBeLessThan(lum(p.accentFill));
    expect(lum(p.accentFillPressed)).toBeLessThan(lum(p.accentFillHover));
    // lite: hover a step darker; Deep: hover a step lighter (on the dark sheet a darker face would read as pressed)
    if (theme === 'lite') expect(lum(p.accentFillHover)).toBeLessThan(lum(p.accentFill));
    else expect(lum(p.accentFillHover)).toBeGreaterThan(lum(p.accentFill));
  });

  it.each(THEMES)('%s: the wash stands apart from every week (lane ≥ 1.14, laneCurrent ≥ 1.07, surface ≥ 1.15; Deep lanePast ≥ 1.10)', (theme) => {
    const p = PALETTES[theme];
    const limits: [keyof Palette, number][] = [
      ['lane', 1.14],
      ['laneCurrent', 1.07],
      ['surface', 1.15],
    ];
    if (theme === 'deep') limits.push(['lanePast', 1.1]);
    for (const [g, min] of limits) {
      const ratio = contrast(p.accentWash, p[g]);
      expect(ratio, `${theme}: accentWash against ${g} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(min);
    }
  });

  it.each(THEMES)('%s: text on the wash stays readable (ink, ink2, accentInk, bad ≥ 4.5:1)', (theme) => {
    const p = PALETTES[theme];
    for (const fg of ['ink', 'ink2', 'accentInk', 'bad'] as const) {
      const ratio = contrast(p[fg], p.accentWash);
      expect(ratio, `${theme}: ${fg} on accentWash = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(TEXT);
    }
  });

  it('the CIEDE2000 helper matches Sharma’s reference pairs', () => {
    // Sharma, Wu, Dalal (2005), table 1: pairs 1, 7 and 17
    expect(ciede2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 4);
    expect(ciede2000([50, 0, 0], [50, -1, 2])).toBeCloseTo(2.3669, 4);
    expect(ciede2000([50, 2.5, 0], [56, -27, -3])).toBeCloseTo(31.903, 3);
  });

  it.each(THEMES)('%s ME6: red stays clear – accent and fill ≥ 9 from the now line, ≥ 10 from the error red (CIEDE2000)', (theme) => {
    const p = PALETTES[theme];
    for (const a of ['accent', 'accentFill'] as const) {
      const toNow = ciede2000(cieLab(p[a]), cieLab(p.now));
      const toBad = ciede2000(cieLab(p[a]), cieLab(p.bad));
      expect(toNow, `${theme}: ${a} ↔ now = ${toNow.toFixed(2)}`).toBeGreaterThanOrEqual(9);
      expect(toBad, `${theme}: ${a} ↔ bad = ${toBad.toFixed(2)}`).toBeGreaterThanOrEqual(10);
    }
  });
});

describe('ICS-Farbnamen (RFC 7986 COLOR)', () => {
  it('jede Kategorie hat einen eigenen CSS3-Namen', () => {
    expect(Object.keys(ICS_COLOR_NAMES).sort()).toEqual([...CATEGORY_KEYS].sort());
    expect(new Set(Object.values(ICS_COLOR_NAMES)).size).toBe(CATEGORY_KEYS.length);
    for (const name of Object.values(ICS_COLOR_NAMES)) expect(name).toMatch(/^[a-z]+$/);
  });

  it.each(CATEGORY_KEYS)('%s: Name liegt höchstens 20° neben dem Kategorie-Farbton (Deep und Lite)', (key) => {
    const name = ICS_COLOR_NAMES[key];
    const ref = CSS_NAMED[name];
    expect(ref, `${name}: Referenzwert in CSS_NAMED ergänzen`).toBeDefined();
    for (const theme of THEMES) {
      const d = hueDistance(hue(ref!), hue(CATEGORY[key][theme]));
      expect(d, `${key}/${theme}: ${name} weicht ${d.toFixed(0)}° ab`).toBeLessThanOrEqual(20);
    }
  });
});

describe.each(THEMES)('Kontrast %s (Plan §7.3)', (theme) => {
  const pairs = pairsFor(theme).filter((p) => !KNOWN_VIOLATIONS[`${theme}: ${p.label}`]);

  it.each(pairs)('$label ≥ $min:1', ({ label, fg, bg, min }) => {
    const ratio = contrast(fg, bg);
    expect(ratio, `${theme}: ${label} (${fg} auf ${bg}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(min);
  });
});

describe('bekannte Verstöße (dokumentiert, Eigentümer-Entscheid offen)', () => {
  it.each(Object.entries(KNOWN_VIOLATIONS))('%s', (key, v) => {
    const [theme, label] = key.split(': ') as [ThemeName, string];
    const pair = pairsFor(theme).find((p) => p.label === label);
    expect(pair, `${key} ist nicht mehr im Prüfumfang`).toBeDefined();
    const ratio = contrast(pair!.fg, pair!.bg);
    expect(ratio, `${key}: Messwert im Eintrag nachziehen`).toBeCloseTo(v.measured, 2);
    expect(ratio, `${key} erfüllt jetzt ${pair!.min}:1 – Eintrag aus KNOWN_VIOLATIONS entfernen`).toBeLessThan(pair!.min);
    expect(v.reason.length).toBeGreaterThan(20);
  });
});
