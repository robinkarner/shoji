// Design-Token (Plan §7): Deep = thesoR-Dunkel 1:1, Lite = „Stein und Papier“ (r12fs/fs1-hell, Robin N056 point 13 / V295;
// overrides Plan §7.1/§7.3 Lite). Theme ist Farbe; Dichte ist eine eigene Achse.
// Keine Farbwerte außerhalb dieser Datei.

import { Platform } from 'react-native';

import type { CategoryColorKey } from '@/core/domain/types';

export type ThemeName = 'deep' | 'lite';

export interface Palette {
  bg: string;
  bgDeep: string;
  surface: string;
  /**
   * Side panels and their pages – details, library list, full-screen routes, settings head: Deep one step above the table,
   * Lite the sheet (= lane, r12fs/halt-fs1, FS1-HELL-B3; until then the table tone). The panel's edge against
   * the table is `border` (≥ 1.15:1 on both sides).
   */
  surface2: string;
  hover1: string;
  hover2: string;
  border: string;
  borderStrong: string;
  ink: string;
  ink2: string;
  muted: string;
  /**
   * r14-fa (ME1, Robin N292 „Bengara ruhig, also B“): the accent as line, ring, edge, dot and symbol – Lite Bengara #AE4230,
   * Deep the rosé #E7A794. Filled faces with text or a symbol on them take `accentFill`, washes `accentWash` or `accentSoft`.
   */
  accent: string;
  /**
   * r14-fa (ME3): the quiet wash where an edge, a check or the text already says it – a chosen tool, a chosen row with its accent
   * edge, the focus glow, „Fertig“ in the bar. Nearly neutral in Bengara B (Lite 1.05:1, Deep 1.12:1 on the lane).
   */
  accentSoft: string;
  /**
   * r14-fa (ME3): the wash that says something on its own – the target of a drag (board, phone, calendar), the chosen place while
   * creating, the edge zones, moving a range, week and date bands, search hits. Against every week's lane (≥ 1.14 lane, ≥ 1.07
   * laneCurrent, ≥ 1.10 lanePast in Deep, ≥ 1.15 surface); ink, ink2, accentInk and bad on it ≥ 4.5:1 (contrast test „FA“).
   */
  accentWash: string;
  accentLine: string;
  /**
   * r14-fa (ME2, ME4): a filled accent face with text or a symbol on it – a dialog's main button, „+“, the avatar, the picked day,
   * the pills of the time axis, the panel's width choice, the paperclip, the checked boxes, the phone's week edge. Lite = accent;
   * Deep #BB4D38 (≥ 3:1 against lane and surface, white on it 4.96:1) – the rosé `accent` would carry no white text.
   */
  accentFill: string;
  /**
   * Sammelrunde 1.1-M (R14-FA-G1): the filled main button under the mouse and while pressed – lite a step and two steps darker,
   * Deep a step lighter under the mouse (white on it still ≥ 4.5:1) and a step deeper while pressed (the press sinks, R14-KZ-B2).
   */
  accentFillHover: string;
  accentFillPressed: string;
  /** Text and symbol on `accentFill` (white in both themes since r14-fa). */
  accentContrast: string;
  /**
   * The accent as text (r12fs/fs1-hell, W4): tray week, hidden columns (until r13-kk2 also the calendar's today mark, now in the
   * current week's band tones: src/ui/calendar/todayTones.ts) – ≥ 4.5:1 on lane, ground,
   * controlHover, surface, accentSoft and accentWash. Lite one step darker than `accent` (same hue), Deep = `accent`. Rings and
   * edges stay `accent`, filled faces take `accentFill` (r14-fa).
   */
  accentInk: string;
  now: string;
  bad: string;
  badSoft: string;
  /**
   * Bin and „Löschen“ on a filled `bad` (r12s/p05, P05-B6: the board's delete zone under the pointer fills with `bad` itself, with
   * a solid edge – badSoft on the lane was 1.02–1.20:1, the hover nearly invisible in past weeks): Deep the surface tone, Lite white.
   */
  badContrast: string;
  good: string;
  goodSoft: string;
  goodContrast: string; // Haken auf `good` (Deep: surface-Ton, Lite: Weiß)
  /** Tisch: Grund hinter Lanes, Zeitbändern, Handy-Seiten (= bgDeep, eigene Rolle). */
  ground: string;
  /** Lane-/Band-Fläche, Lane-Kopf, Handy-Abschnitt („Papier auf dem Tisch“). */
  lane: string;
  /**
   * Past weeks (r12s/p07, Robin N038 point 7: „minimal veränderte hintergrundfarbe … vl minimal heller“): the whole band of the
   * past rows is one quiet step lighter with the same structure – lane fill (`lanePast`), lane edge (`laneEdgePast`) and the
   * table around the lanes (`groundPast`). Deep lifts all three; Lite keeps the lane (`lanePast` = `lane`, r12fs/fs1-hell) and
   * lifts the table and the edge. Never via opacity, never another font. Contrast test: tests/unit/contrast.test.ts.
   */
  lanePast: string;
  laneEdgePast: string;
  groundPast: string;
  /**
   * Empty compartment (Mulde, r12fs/fs1-hell for fs2, W4): a quiet sunken fill inside the lane, no edge – darker than the lane in
   * both themes (FS2-BOARD-ZIEHEN-B4), ≈ 1.04–1.08:1 against it; `muted` on it ≥ 4.5:1. `slotFillPast` is the same on the past lane (Lite = `slotFill`, because `lanePast` = `lane`).
   */
  slotFill: string;
  slotFillPast: string;
  /**
   * The current week's quiet band (r13-u9, Robin N061 V337 and N073, U-E13; VORGABE r13-u9a §3): each surface of the row one step
   * darker – the lane in the cell (`laneCurrent`, edges `laneEdge`), the table, the gaps and the KW column (`groundCurrent`), the
   * compartment's hollow (`slotFillCurrent`); no outline (N042). The week's joint above and below the band is `weekLine` (r14-wt);
   * `borderCurrent` is the edge of the calendar's today bands (todayTones.ts; `border` on `groundCurrent` stayed below the hairline
   * step 1.15:1 in Lite). Neutral and darker, V419 (r13-g4, G4-E1 to E3;
   * until then 4 % `accent` over each surface): only the lightness drops, hue and chroma of the counterpart stay – Lite 1.06–1.12:1,
   * Deep 1.04–1.10:1 (OKLCH ΔL ≈ 0.02–0.03 in both). The today dot and the drag's target keep the accent. The calendar's today column
   * takes the same tones (r13-kk2, src/ui/calendar/todayTones.ts). Apart from `accentWash`
   * (the drag's target, r14-fa; before `accentSoft`) and the past band; contrast test: tests/unit/contrast.test.ts „aktuelle Woche“.
   */
  laneCurrent: string;
  groundCurrent: string;
  slotFillCurrent: string;
  borderCurrent: string;
  /**
   * The line between two weeks in the board (r14-wt, E37; Robin N267 „die Trennungslinien von den Kalenderwochen im Wochenboard,
   * die sind zu dezent noch … dicker, größer, dunkler, whatever“, N271 „A mit großer KW-Nummer“): 2 px at each row's foot across
   * the whole row – KW column, lanes, gaps, the frozen KW pane, the lane of the scroll bar – in one tone for every week (until
   * r14-wt `border`, at the current week's band `borderCurrent`), ≥ 1.7:1 against every surface beside it (lane, table, both bands,
   * the tapped cell); the heaviest hairline of the board. Contrast test: tests/unit/contrast.test.ts „Wochenfuge“.
   */
  weekLine: string;
  /**
   * The tapped board cell at the touch (r14-gf5, Robin N214-2 „Das getippte Feld soll sich dezent abheben“, N214 „dass zumindest
   * das Feld dann sich irgendwie leicht minimal abhebt“): one quiet step raised above its week's band – ONE tone for every week
   * (R14-GF5-G1): in Deep the lane's edge tone (`laneEdge`), apart from the lane, the current week's band and the past band (until
   * the Nachbesserung the surface tone, which stood almost exactly on the past band's tone), in Lite `surface` (white). No accent
   * (that is the drag's target), no edge; a value of the palette, no new tone. Text on it at least ink2 (muted stays below 4.5:1 in
   * Deep). Contrast test: tests/unit/contrast.test.ts „getippte Zelle“.
   */
  laneRaised: string;
  /**
   * Hover of a topbar tab on the table tone (r12fs/fs1-hell for fs6, W4/W6): ≥ 1.15:1 against `ground`; `ink`/`ink2` on it
   * ≥ 4.5:1 (tab text is never `muted`). Also the hover of the primary Segmented on its track (r12fs/halt-fs1, FS1-HELL-B4:
   * Lite `controlHover` is the `navTrack` tone): ≥ 1.05:1 against `navTrack`. Deep = the Deep `controlHover` tone.
   */
  tabHover: string;
  /** Hover der Icon-Knöpfe auf surface2 (Kopfzeilen): Deep hebt, Lite wird weiß (Erhöhtes, über Tisch und Blatt). */
  chromeHover: string;
  /** Seitenkante der Lanes/Lane-Köpfe: Lite eine leise Kante zwischen Blatt und Tisch, Deep leise. */
  laneEdge: string;
  /** Knöpfe/Chips in Ruhe: Lite weiße Taste mit Hairline (Google-Muster, Erhöhtes), Deep transparent mit Kante. */
  controlBg: string;
  controlBorder: string;
  /** Ansichts-Umschalter (Board | Kalender): eingelassene Spur und gehobenes aktives Segment. */
  navTrack: string;
  navActive: string;
  /**
   * Hover of a segment that is not chosen, in the quiet switch (r13-gk2 rework, R13-GK2-G4): a tone between the track and the
   * chosen face, at most half the way up – ≥ 1.05:1 on `navTrack`, and the chosen face (`navActive`) ≥ 1.15:1 above it, so a
   * hovered segment never reads as a second chosen one. Deep: `tabHover` lay 1.01:1 below `navActive` („3 Tage | Woche“ looked
   * like two chosen segments). Lite = the `tabHover` tone (the chosen face is white there).
   */
  segmentHover: string;
  /**
   * The topbar's view choice „Karton“ (r14-kz, E39; Robin N287 „darf es nicht rund sein … professionell, elegant“, N289 „ich finde
   * ehrlich C am besten“; Art-Direktion .werkstatt/varianten-kopfzeile/ART-DIREKTION.md Richtung C): a hollow let into the bar
   * (`viewWell`, radius RADIUS.control, a 1-px shadow inside at the top `viewWellShadow`), the chosen view lies on it as a card
   * (`viewCard`, radius RADIUS.part, `viewCardShadow`: a fine shadow, in Deep with a 1-px light cut edge on top) – material, no
   * accent. A tab that is not chosen hovers in `viewHover` and is pressed in `viewPressed` (one step further). Every value but the
   * shadows is a tone of the palette. Contrast test: tests/unit/contrast.test.ts „Ansichtswahl“ (names in `ink` at rest ≥ 9:1 on
   * the hollow, chosen ≥ 10:1 on the card, the card against the hollow, the hollow against the bar).
   */
  viewWell: string;
  viewWellShadow: string;
  viewCard: string;
  viewCardShadow: string;
  viewHover: string;
  viewPressed: string;
  /** Schatten unter fixierten Köpfen, sobald Inhalt darunter wegscrollt (boxShadow nach unten, Spread negativ). Der Streifen,
   *  der ihn trägt, muss höher als 2 × |Spread| sein – sonst schrumpft die Schattenform unter null und boxShadow zeichnet nichts. */
  stickyShadow: string;
  /** The same shadow sideways (r12s/p11): right of the board's frozen KW column while content lies under it (boxShadow to the
   *  right, spread negative; the strip that carries it is wider than 2 × |spread|, as for stickyShadow). */
  stickyShadowX: string;
  /** Mirrored at the board's right edge (r12s/p11): while columns lie beyond it, they continue there (boxShadow to the left). */
  stickyShadowXEnd: string;
  /**
   * The right edge's shadow as an inner shadow (r12s/p11, natively, P11-B9): cast by a strip inside the board at its right edge
   * instead of one beyond it. Matched to stickyShadowXEnd – the inner edge of the hole lies 1 px beyond the strip's right edge
   * (offset −11, spread −12: the hole is 12 px wider on every side, top and bottom stay clear), the same blur: at the edge 41 %
   * of the colour's alpha, 23 % 3 px in, 11 % 6 px in, gone after 12 px – as the outer shadow's 41/28/15 %.
   */
  stickyShadowXEndInset: string;
  /** Kopfzeile (Design-Runde 6): heller als der Tisch – Lite das Blatt (= lane, seit r12fs/fs1-hell), Deep surface2. Der
   *  Reiter mit den Seitenaktionen trägt darunter den Tisch-Ton (ground) und wächst so sichtbar aus der Seite in die Leiste. */
  bar: string;
  /** Grenze von Eingabefeld und Checkbox (WCAG 1.4.11): ≥ 3:1 gegen surface, surface2 und bg – controlBorder ist nur Tasten-Hairline. */
  controlEdge: string;
  /** Hover von Chip und Icon-Knopf auf Flächen: Deep eine sichtbare Stufe über surface2 (hover1 lag bei 1,06:1). Segmented primary nimmt tabHover. */
  controlHover: string;
  /** Gedrückt: eine Stufe über controlHover (Zustandsleiter §7.1: Ruhe → Hover → Gedrückt). */
  controlPressed: string;
  scrim: string;
  toastBg: string;
  toastInk: string;
  toastAction: string;
  shadow1: string; // boxShadow
  shadow2: string;
  shadowLift: string;
  /**
   * Syntax colours of a code block with a language (r13-kb2, KB2-E1; FS10-PINNWAND-N1: unset, the reader library drew its own
   * dark-theme colours, light blue on the light code block): ten kinds on the block's ground `bgDeep`, each ≥ 4.5:1. One calm set
   * per theme – the coloured kinds share one lightness (OKLCH L 0.47 in Lite, 0.77 in Deep) at a moderate chroma (0.10 / 0.08):
   * keyword violet, function blue, type teal, string green, number, constant and attribute ochre, property and tag rose; the
   * comment is the quiet text (= muted). The library's four other kinds (operator, punctuation, variable, embedded) take the
   * code's own colour (ink). Natively only: the web reader draws code without them (codeSyntaxColors, MarkdownReader).
   */
  codeKeyword: string;
  codeString: string;
  codeNumber: string;
  codeConstant: string;
  codeComment: string;
  codeFunction: string;
  codeType: string;
  codeProperty: string;
  codeTag: string;
  codeAttribute: string;
}

export const PALETTES: Record<ThemeName, Palette> = {
  deep: {
    bg: '#1e1c17',
    bgDeep: '#161411',
    surface: '#27231d',
    surface2: '#2e2a24',
    hover1: '#332e27',
    hover2: '#39342c',
    border: '#403a30',
    borderStrong: '#575048',
    ink: '#f0ede5',
    ink2: '#beb8ac',
    muted: '#98917f',
    // Bengara ruhig (r14-fa, ME1–ME3; .werkstatt/varianten-marke/kontraste.md): the rosé for lines and text, the deeper Bengara
    // for filled faces (#BB4D38: 3.43:1 on lane, 3.15:1 on surface – #AE4230 reached only 2.94 / 2.69), two washes
    accent: '#e7a794',
    accentSoft: '#2c2420',
    // the wash that speaks alone: 1.26:1 on lane, 1.34:1 on laneCurrent, 1.12:1 on lanePast, 1.16:1 on surface; bad on it 4.52:1
    accentWash: '#3f2924',
    accentLine: '#5a3a32',
    accentFill: '#bb4d38',
    accentFillHover: '#c2523c', // white on it 4.6:1
    accentFillPressed: '#a3412f',
    accentContrast: '#ffffff',
    accentInk: '#e7a794', // = accent: 8.4:1 on lane, 6.1:1 on controlHover
    now: '#ea6b57',
    bad: '#d1806f',
    badSoft: '#37231e',
    badContrast: '#27231d', // 5.2:1 on bad; bad itself 5.7:1 on lane, 5.0:1 on lanePast
    good: '#8fb87f',
    goodSoft: '#253023',
    goodContrast: '#27231d',
    ground: '#161411',
    lane: '#1e1c17',
    // past band: 5 % ink over lane, ground and laneEdge – 1.13:1 against lane, 1.12:1 against ground, the edge keeps its 1.32:1
    lanePast: '#292621',
    laneEdgePast: '#3e3933',
    groundPast: '#211f1c',
    // compartment: sunken like Lite – a step DARKER than its lane, towards ground (FS2-BOARD-ZIEHEN-B4: lighter, it looked like a
    // raised slab): 1.05:1 below lane, 1.06:1 below lanePast; muted on it 5.7 / 5.1:1
    slotFill: '#191713',
    slotFillPast: '#24211c',
    // current week's band (r13-g4, V419): towards black – 1.06:1 below lane, 1.04:1 below ground (the lane 1.06:1 above the band's
    // table), the hollow 1.05:1 below slotFill and 1.04:1 below the band's lane; muted on the table 6.1:1
    laneCurrent: '#181612',
    groundCurrent: '#110f0c',
    slotFillCurrent: '#13110e',
    borderCurrent: '#403a30', // = border (1.70:1 on groundCurrent)
    // week line (r14-wt, E37): 2.42:1 on lane, 2.62:1 on ground, 2.72:1 on groundCurrent, 2.14:1 on lanePast, 1.86:1 on laneRaised
    weekLine: '#5f584c',
    // tapped cell (r14-gf5, R14-GF5-G1): = laneEdge, 1.30:1 above lane, 1.38:1 above laneCurrent, 1.15:1 above lanePast
    laneRaised: '#35302a',
    tabHover: '#39342c', // = controlHover
    chromeHover: '#39342c',
    laneEdge: '#35302a',
    controlBg: 'transparent',
    controlBorder: '#575048',
    navTrack: '#1e1c17',
    navActive: '#3a352d',
    segmentHover: '#2b2721', // just below the middle of track and chosen face: 1.15:1 on navTrack, navActive 1.21:1 above it
    // view choice „Karton“ (r14-kz, E39): hollow = navTrack (1.19:1 below bar), card = navActive (1.40:1 above the hollow),
    // hover = segmentHover (1.15:1 on the hollow, the card 1.22:1 above it), pressed = ground: the tab sinks into the hollow
    // (1.08:1 below it) – the Art-Direktion's #39342c lay 1.01:1 beside the card and read as a second chosen view while pressed
    viewWell: '#1e1c17',
    viewWellShadow: 'inset 0px 1px 0px rgba(0,0,0,0.35)',
    viewCard: '#3a352d',
    viewCardShadow: '0px 1px 2px rgba(0,0,0,0.45), inset 0px 1px 0px rgba(255,240,230,0.10)',
    viewHover: '#2b2721',
    viewPressed: '#161411',
    stickyShadow: '0 8px 12px -8px rgba(0,0,0,0.7)',
    stickyShadowX: '8px 0 12px -8px rgba(0,0,0,0.7)',
    stickyShadowXEnd: '-8px 0 12px -8px rgba(0,0,0,0.7)',
    stickyShadowXEndInset: 'inset -11px 0 12px -12px rgba(0,0,0,0.7)',
    bar: '#2e2a24', // = surface2
    controlEdge: '#857d6d', // 3,83 auf surface, 3,50 auf surface2, 4,18 auf bg
    controlHover: '#39342c', // = hover2-Ton
    controlPressed: '#403a30', // = border-Ton
    scrim: 'rgba(0,0,0,0.55)',
    toastBg: '#ffffff',
    toastInk: '#1f1f22',
    toastAction: '#ae4230', // on the white toast 5.80:1
    shadow1: '0 1px 2px rgba(0,0,0,0.35)',
    shadow2: '0 1px 3px rgba(0,0,0,0.4), 0 8px 24px rgba(0,0,0,0.3)',
    shadowLift: '0 4px 12px rgba(0,0,0,0.5), 0 20px 48px rgba(0,0,0,0.5)',
    // syntax colours on bgDeep (r13-kb2): OKLCH L 0.77, chroma 0.08 – 8.5–9.2:1, the comment (= muted) 5.9:1
    codeKeyword: '#c0a8de',
    codeString: '#99c191',
    codeNumber: '#d7ab7d',
    codeConstant: '#d7ab7d', // = codeNumber
    codeComment: '#98917f', // = muted
    codeFunction: '#8db9e6',
    codeType: '#73c5c4',
    codeProperty: '#e19fad',
    codeTag: '#e19fad', // = codeProperty
    codeAttribute: '#d7ab7d', // = codeNumber
  },
  lite: {
    // Lite = „Stein und Papier“ (r12fs/fs1-hell, Robin N056 point 13 / V295 „etwas dunkler und kontrastreicher“; analysis
    // docs/nachweise/runde12/los-feinschliff/analyse/design-hell.md §5): the same three layers as Deep – table (ground,
    // OKLCH L 0.913), sheet (lane/bar/bg/surface2, L 0.962) and raised (surface, controls, menus, cards: white) – warm but
    // low-chroma neutrals (hue 78–92°), so nothing reads beige or grey. The large surfaces are no longer pure white; hairlines
    // stay light (Plan §7.2: structure from surfaces, not lines). Text, accent, status and category colours are unchanged.
    bg: '#f4f2ef',
    bgDeep: '#e4e2dd',
    surface: '#ffffff',
    // the side panels lie on the sheet (r12fs/halt-fs1, FS1-HELL-B3; was the table tone #e4e2dd): 1.16:1 against the table,
    // their edge `border` 1.34:1 on the panel and 1.15:1 on the table; the files area and the pinboard stay on the table
    surface2: '#f4f2ef',
    // hover one or two steps below the table: muted on hover1 4.6:1, on hover2 only ink2
    hover1: '#dbd9d4',
    hover2: '#d3d1cb',
    border: '#d6d3cd', // 1.34:1 on lane, 1.15:1 on ground (pinboard dots)
    borderStrong: '#c1bdb5', // 1.68:1 on lane – on purpose not heavier
    ink: '#1f1f22',
    ink2: '#45464d',
    muted: '#5c5d66',
    // Bengara ruhig (r14-fa, ME1, ME3, ME6): Bengara for lines and fills (white on it 5.80:1), its text one step deeper
    accent: '#ae4230',
    accentSoft: '#f5ebe7',
    // the wash that speaks alone: 1.15:1 on lane, 1.08:1 on laneCurrent, 1.29:1 on surface; bad on it 5.59:1
    accentWash: '#f2dfd8',
    accentLine: '#e6cbc3',
    accentFill: '#ae4230', // = accent
    accentFillHover: '#983526', // = accentInk
    accentFillPressed: '#842d20',
    accentContrast: '#ffffff',
    accentInk: '#983526', // 6.5:1 on lane, 5.7:1 on ground, 5.2:1 on controlHover
    // ME6: the now line a little brighter, the error red carmine – CIEDE2000 to the accent 9.2 and 10.6 (Bengara and the former
    // rust red #A04B3C lay only 3.9 apart: the delete zone would look like a choice)
    now: '#e0221c',
    bad: '#a3283a',
    badSoft: '#f3dde0',
    badContrast: '#ffffff', // 5.9:1 on bad; bad itself 5.3:1 on the lanes
    good: '#3f7449',
    goodSoft: '#dde7da',
    goodContrast: '#ffffff',
    ground: '#e4e2dd',
    lane: '#f4f2ef',
    // past band: the lanes keep the sheet tone; the table around them goes one step up – 1.11:1 against ground – and the edge
    // gets lighter, still 1.22:1 against the lane and 1.16:1 against the past table
    lanePast: '#f4f2ef',
    laneEdgePast: '#dfddd7',
    groundPast: '#efede9',
    // compartment: 1.07:1 on the lane (the past lane is the same tone); muted on it 5.5:1
    slotFill: '#edebe6',
    slotFillPast: '#edebe6',
    // current week's band (r13-g4, V419): 1.07:1 below lane – a hair lighter than 1.08:1, so every soft card fill keeps ≥ 1.10:1
    // on it (Oliv) –, 1.09:1 below ground, the hollow 1.07:1 below slotFill and as deep below the band's lane as slotFill below lane
    laneCurrent: '#edebe8',
    groundCurrent: '#dbd9d4',
    slotFillCurrent: '#e6e4df',
    borderCurrent: '#cbc8c2', // 1.18:1 on groundCurrent (border there only 1.06:1); neutral like border
    // week line (r14-wt, E37): 2.19:1 on lane, 1.89:1 on ground, 1.74:1 on groundCurrent, 2.10:1 on groundPast, 2.45:1 on laneRaised
    weekLine: '#aaa59c',
    // tapped cell (r14-gf5): = surface (white), 1.12:1 above lane and lanePast, 1.19:1 above laneCurrent
    laneRaised: '#ffffff',
    tabHover: '#d3d1cb', // 1.18:1 on ground, 1.08:1 on navTrack; ink2 on it 6.2:1
    chromeHover: '#ffffff', // 1.12:1 on the sheet (bar, surface2), the icon turns ink as well
    laneEdge: '#dedbd6',
    controlBg: '#ffffff',
    controlBorder: '#cecbc3',
    navTrack: '#dbd9d4',
    navActive: '#ffffff',
    segmentHover: '#d3d1cb', // = tabHover: 1.08:1 on navTrack, the white chosen face 1.53:1 above it
    // view choice „Karton“ (r14-kz, E39): hollow = ground (1.16:1 below bar), card = surface (1.29:1 above the hollow),
    // hover = hover1 (1.09:1 below the hollow), pressed = hover2
    viewWell: '#e4e2dd',
    viewWellShadow: 'inset 0px 1px 0px rgba(22,23,27,0.06)',
    viewCard: '#ffffff',
    viewCardShadow: '0px 1px 2px rgba(22,23,27,0.10), 0px 0px 0px 1px rgba(22,23,27,0.05)',
    viewHover: '#dbd9d4',
    viewPressed: '#d3d1cb',
    stickyShadow: '0 8px 12px -8px rgba(22,23,27,0.16)',
    stickyShadowX: '8px 0 12px -8px rgba(22,23,27,0.16)',
    stickyShadowXEnd: '-8px 0 12px -8px rgba(22,23,27,0.16)',
    stickyShadowXEndInset: 'inset -11px 0 12px -12px rgba(22,23,27,0.16)',
    bar: '#f4f2ef',
    controlEdge: '#807d74', // 4.1 on surface, 3.7 on surface2 and bg
    controlHover: '#dbd9d4', // = hover1 tone
    controlPressed: '#d3d1cb', // = hover2 tone
    scrim: 'rgba(31,31,34,0.4)',
    toastBg: '#2e2a24',
    toastInk: '#f0ede5',
    toastAction: '#e7a794', // the rosé on the dark toast 7.03:1
    shadow1: '0 1px 2px rgba(22,23,27,0.05)',
    shadow2: '0 1px 3px rgba(22,23,27,0.07), 0 8px 24px rgba(22,23,27,0.07)',
    // the drag ghost lies over darker cards than before: a little stronger
    shadowLift: '0 4px 12px rgba(14,15,19,0.14), 0 20px 48px rgba(14,15,19,0.18)',
    // syntax colours on bgDeep (r13-kb2): OKLCH L 0.47, chroma 0.10 (teal 0.08, the sRGB edge) – 5.1–5.6:1, the comment (= muted) 5.05:1
    codeKeyword: '#684b88',
    codeString: '#3a6830',
    codeNumber: '#7f4e07',
    codeConstant: '#7f4e07', // = codeNumber
    codeComment: '#5c5d66', // = muted
    codeFunction: '#295e90',
    codeType: '#016869',
    codeProperty: '#884053',
    codeTag: '#884053', // = codeProperty
    codeAttribute: '#7f4e07', // = codeNumber
  },
};

/** The tones of the mark in the top bar (src/core/layout/brandMark.ts). */
export interface BrandMarkTones {
  /** The two pages turned to the light. */
  lit: string;
  /** The page turned away (the fold's shadow side). */
  shade: string;
  /** The bright band of the current week, laid over the pages with `bandOpacity`. */
  band: string;
  bandOpacity: number;
  /** The cut edge along the top (1 px), or none. */
  edge: string | null;
}

/**
 * The mark's own tones (r14-ze, ME8; .werkstatt/varianten-kopfzeile/ART-DIREKTION.md, colour table row „Marke“): Bengara, the
 * colour of the icon – the mark no longer hangs on the accent (a mark, not a state). Deep = the light icon's tones (top of its
 * gradients in assets/marke/klein-32.svg; the dark icon's tones reach only 2.5 and 1.2:1 on the dark bar), with the cut edge.
 * Lite one step darker than the icon on purpose, so that the lit pages keep 4.1:1 on the light bar (the icon's 3.4:1 would not
 * reach 3.5). tests/unit/brandMark.test.ts holds both.
 */
export const BRAND_MARK: Readonly<Record<ThemeName, BrandMarkTones>> = {
  deep: { lit: '#cb634c', shade: '#9f3d2c', band: '#fff1e4', bandOpacity: 0.7, edge: '#e0a592' },
  lite: { lit: '#bd5641', shade: '#93382a', band: '#fff1e4', bandOpacity: 0.7, edge: null },
};

/**
 * The ten kinds of code tokens the app colours itself (r13-kb2, KB2-E1), named as react-native-enriched-markdown's
 * `codeBlock.syntaxColors`; its four others (operator, punctuation, variable, embedded) take the code's own colour.
 */
export const CODE_SYNTAX_KINDS = ['keyword', 'string', 'number', 'constant', 'comment', 'function', 'type', 'property', 'tag', 'attribute'] as const;
export type CodeSyntaxKind = (typeof CODE_SYNTAX_KINDS)[number];
export type CodeSyntaxColors = Record<CodeSyntaxKind, string>;

/** The syntax colours of a palette, keyed as `codeBlock.syntaxColors` (MarkdownReader; tests/unit/contrast.test.ts). */
export function codeSyntaxColors(c: Palette): CodeSyntaxColors {
  return {
    keyword: c.codeKeyword,
    string: c.codeString,
    number: c.codeNumber,
    constant: c.codeConstant,
    comment: c.codeComment,
    function: c.codeFunction,
    type: c.codeType,
    property: c.codeProperty,
    tag: c.codeTag,
    attribute: c.codeAttribute,
  };
}

/**
 * 8er-Kategoriepalette aus thesoRs --cat-*-Tönen (ohne Lime, mit Indigo). `liteSoft` = the card tint in Lite (r12fs/fs1-hell,
 * V295): the former 12 % mix on white lowered in OKLCH by ΔL 0.042 with chroma × 1.15 and the same hue – a mix on the new sheet
 * would turn the cool tones grey (design-hell.md §5.3). 1.18–1.25:1 against the lane, hue within 6° of the category.
 * `deepSoft` = the card tint in Deep (r13-kf1, Robin N123 V477 „konsistentes mappen“): one fixed value per colour, computed in
 * OKLCH – all eight equally light, L 0.365 (allowed 0.355–0.375, spread ≤ 0.010), chroma 0.022 (0.012–0.030), the hue of the
 * category's Deep tone ± 8°, never 35–95° (brown, khaki). The former 18 % mix on the warm surface pulled red and olive into
 * brown and khaki and greyed blue and petrol. ≥ 1.45:1 against lane, ≥ 1.30:1 against lanePast, ΔE (OKLab) ≥ 0.008 between any
 * two; muted on it ≥ 3:1 holds up to L ≈ 0.39 (the headroom of G19's shades). Checked in tests/unit/contrast.test.ts
 * („Deep-Kasterl-Tönung (V477)“); the script that computed the values: docs/nachweise/runde13/r13-kf1/README.md.
 */
export const CATEGORY: Record<CategoryColorKey, { deep: string; lite: string; deepSoft: string; liteSoft: string; label: string }> = {
  blue: { deep: '#85a5d8', lite: '#46679c', deepSoft: '#383f4a', liteSoft: '#dbdfe6', label: 'Blau' },
  red: { deep: '#e07f7f', lite: '#ad5151', deepSoft: '#4a3a39', liteSoft: '#e8dcdc', label: 'Rot' },
  violet: { deep: '#b291cc', lite: '#7d5a96', deepSoft: '#423b47', liteSoft: '#e1dde5', label: 'Violett' },
  green: { deep: '#6fbc96', lite: '#347856', deepSoft: '#34423b', liteSoft: '#d8e1dd', label: 'Grün' },
  petrol: { deep: '#6fb5c0', lite: '#2e6b74', deepSoft: '#314245', liteSoft: '#d7dfe1', label: 'Petrol' },
  pink: { deep: '#d64e97', lite: '#9b1c60', deepSoft: '#483a40', liteSoft: '#e7d6df', label: 'Pink' },
  indigo: { deep: '#958fd0', lite: '#544e8a', deepSoft: '#3d3d4a', liteSoft: '#dcdce4', label: 'Indigo' },
  olive: { deep: '#b9c279', lite: '#707643', deepSoft: '#3e4033', liteSoft: '#e0e1d9', label: 'Oliv' },
};

/**
 * CSS3-Farbnamen für die iCalendar-Eigenschaft COLOR (RFC 7986 verlangt einen Namen, keinen Wert), je nah am Kategorie-Farbton.
 * Namen, keine Farbwerte – nur für den ICS-Export; sie stehen hier, weil Farbnamen außerhalb dieser Datei verboten sind (Grenz-Test).
 */
export const ICS_COLOR_NAMES: Record<CategoryColorKey, string> = {
  blue: 'steelblue',
  red: 'indianred',
  violet: 'mediumpurple',
  green: 'seagreen',
  petrol: 'teal',
  pink: 'mediumvioletred',
  indigo: 'slateblue',
  olive: 'olivedrab',
};

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/**
 * Mischung in sRGB: `amount` Anteil von `color` auf `base` (wie CSS color-mix in srgb). No card fill uses it since r13-kf1 (Deep
 * takes `deepSoft`); r13-g19 built the category shades on the OKLab line (categoryShade) – this stays only as G19's second way
 * until the package is accepted.
 */
export function mix(color: string, base: string, amount: number): string {
  const a = hexToRgb(color);
  const b = hexToRgb(base);
  return rgbToHex(a[0] * amount + b[0] * (1 - amount), a[1] * amount + b[1] * (1 - amount), a[2] * amount + b[2] * (1 - amount));
}

export function categoryColor(key: CategoryColorKey, theme: ThemeName): string {
  return CATEGORY[key][theme];
}

/**
 * The soft fill of every surface in a category's colour – board and phone card, calendar block and its create preview, tray chip,
 * drag chip, kind loop (r13-kf1, KF-E1: one source): Deep the fixed `deepSoft` (OKLCH L 0.365, chroma 0.022, the category's hue;
 * until r13-kf1 18 % on surface, mixed at runtime), Lite the fixed `liteSoft` (r12fs/fs1-hell; before 12 % on white).
 */
export function categorySoft(key: CategoryColorKey, theme: ThemeName): string {
  return theme === 'deep' ? CATEGORY[key].deepSoft : CATEGORY[key].liteSoft;
}

/**
 * The shades of a category (r13-g19, G19-E2; Robin N091 V399 „eine abstufung wählbar … alle sollten noch zum gesamtdesign fürs
 * wochenboard passen“, N096 V413 „Regler Stufe 1–10“): per column colour and theme a straight line in OKLab from the tone without a
 * category (`categorySoft`, step 0, the quietest) away from the lane – Lite darker and more colourful, Deep lighter and more
 * colourful – at the base tone's hue. `phi` is the line's angle above the chroma axis (one per theme for all 8 colours), `dE` the
 * OKLab distance of one step: step s lies s · dE from the base. Both come from the feasibility script of r13-g19
 * (docs/nachweise/runde13/r13-g19/README.md): dE = the shortest of the 8 lines up to its first limit (ink, ink2 ≥ 4.5:1; muted,
 * good ≥ 3:1; at least the base's distance to lane, lanePast, laneCurrent; the edge of sRGB) / 10, rounded down to 0.001. In Deep
 * muted 3:1 leaves little lightness (KF1: L 0.365 → ≈ 0.39), so its shades carry mostly the chroma and lie close.
 */
export const SHADE_LADDER: Readonly<Record<ThemeName, { phi: number; dE: number }>> = {
  lite: { phi: 56, dE: 0.009 },
  deep: { phi: 28, dE: 0.004 },
};
/** The strongest step of the ladder (the steps are 0 = without a category, 1–10). */
export const SHADE_STEPS = 10;

const shadeMemo = new Map<string, string>();

/**
 * The fill of a card in column colour `key` whose category has shade `step` (1–10; 0 = no category: `categorySoft`). Computed once
 * per colour, theme and step (memoized): the point on the theme's line, as the 8-bit tone nearest to it in OKLab among the rounded
 * value and its ±1 neighbours (as KF1's deepSoft). Every limit is checked at these hex tones in tests/unit/contrast.test.ts
 * („Abstufung je Kategorie (G19)“).
 */
export function categoryShade(key: CategoryColorKey, theme: ThemeName, step: number): string {
  const s = Math.max(0, Math.min(SHADE_STEPS, Math.round(step)));
  if (s === 0) return categorySoft(key, theme);
  const id = `${theme}|${key}|${s}`;
  let hex = shadeMemo.get(id);
  if (hex === undefined) {
    const base = oklabOf(hexToRgb(categorySoft(key, theme)));
    const { phi, dE } = SHADE_LADDER[theme];
    const a = (phi * Math.PI) / 180;
    const h = Math.atan2(base[2], base[1]);
    const t = s * dE;
    const sL = theme === 'lite' ? -1 : 1;
    hex = nearestHex([base[0] + t * sL * Math.sin(a), base[1] + t * Math.cos(a) * Math.cos(h), base[2] + t * Math.cos(a) * Math.sin(h)]);
    shadeMemo.set(id, hex);
  }
  return hex;
}

/** sRGB channel (0–255) → linear light. */
function toLinear(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** 8-bit sRGB → OKLab (Björn Ottosson, 2020, https://bottosson.github.io/posts/oklab/). */
function oklabOf(rgb: readonly [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb.map(toLinear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab → 8-bit sRGB: the tone nearest in OKLab among the rounded value and its ±1 neighbours per channel. */
function nearestHex(lab: readonly [number, number, number]): string {
  const [L, A, B] = lab;
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  const rounded = lin.map((v) => {
    const c = Math.min(1, Math.max(0, v));
    return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255);
  });
  let best: [number, number, number] = [rounded[0], rounded[1], rounded[2]];
  let bestD = Infinity;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dg = -1; dg <= 1; dg++) {
      for (let db = -1; db <= 1; db++) {
        const c: [number, number, number] = [rounded[0] + dr, rounded[1] + dg, rounded[2] + db];
        if (c.some((v) => v < 0 || v > 255)) continue;
        const p = oklabOf(c);
        const d = Math.hypot(p[0] - L, p[1] - A, p[2] - B);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
    }
  }
  return rgbToHex(best[0], best[1], best[2]);
}

/**
 * Corners by role (form language B „Maßvoll“, Robin N309; r14-fm1, .werkstatt/varianten-formsprache/DURCHSICHT.md §2 and §6).
 * Elements and their place – they never change with the rest:
 * - `card` a board card and a pinboard card; `block` a calendar block and a tray chip; `slot` a compartment's hollow with cards –
 *   the card's corner plus the inset around it (8 + 4; r13-u9). Only the files of DURCHSICHT §4.6 use these three.
 * Everything else:
 * - `surface` what lies on or over the page and carries other things (menu, dialog, sheet, toast, island, box);
 * - `control` what you press or fill in (button, chip, field, a row with its own frame, a symbol button), and the topbar's view
 *   choice (its hollow, r14-kz, E39; Robin N287 „darf es nicht rund sein“);
 * - `part` what sits inside a surface or control (menu row, chosen part, key, button in a field, colour square), and in the topbar
 *   the chosen view, its symbol buttons and „Fertig“; `fab` the big „+“.
 * Inner never rounder than outer; at the edge of a surface the fill is its corner minus the border, a ring outside its corner plus
 * the gap. Same numbers, two names (`block`, `surface`): one may change without the other. No calculation like „chip + 2“.
 * Every switch (`Segmented`, both variants) is a control with a part inside: track 4, chosen face 2 (r14-fm2, ME12). The old
 * names `chip`, `panel`, `barWell`, `barFace` are gone (r14-fm2); the watch tests/unit/radien.test.ts keeps loose numbers out.
 */
export const RADIUS = { card: 8, block: 6, slot: 12, surface: 6, control: 4, part: 2, fab: 8 } as const;
export const SPACE = { xs: 4, s: 8, m: 16, l: 24 } as const;
/**
 * Zeilenhöhe in Menüs (Konto-Menü, Element- und Spalten-Menü): mit Maus kompakt, am Touch ein volles Ziel (Entscheidung D7,
 * Prüfung 11 – hitSlop ersetzt das nicht: RN-Web wertet es an Pressable nicht aus).
 */
export const MENU_ROW = { account: 38, item: 36, touch: 44 } as const;

/** Im Web eine Fallback-Kette anhängen (bis die Google-Font geladen ist, sonst zeigt der Browser Serif); nativ nur der Familienname. */
function webFallback(family: string, fallback: string): string {
  return Platform.OS === 'web' ? `${family}, ${fallback}` : family;
}
const SANS = "Inter, 'Segoe UI', system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif";
const MONO = "'JetBrains Mono', 'Cascadia Mono', Consolas, 'SF Mono', Menlo, monospace";

export const FONT = {
  ui: webFallback('Inter_400Regular', SANS),
  uiMedium: webFallback('Inter_500Medium', SANS),
  uiSemibold: webFallback('Inter_600SemiBold', SANS),
  display: webFallback('SpaceGrotesk_700Bold', `'Space Grotesk', ${SANS}`),
  mono: webFallback('JetBrainsMono_400Regular', MONO),
  monoSemibold: webFallback('JetBrainsMono_600SemiBold', MONO),
  serif: Platform.select({
    ios: 'Iowan Old Style',
    android: 'serif',
    web: "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, 'Times New Roman', serif",
    default: 'serif',
  }) as string,
} as const;

/**
 * r14-rb1 (E6; Überläufe Fund 10, way a): the most the system's text size may enlarge a text natively – iOS Dynamic Type and
 * Android's font scale stop at this factor (maxFontSizeMultiplier through the text shell src/ui/common/AppText). Every height and
 * width of the app is reckoned from TYPE and LINE for the normal size; the table of the fixed heights at this factor is in
 * docs/nachweise/runde14/r14-rb1/HOEHEN.md. The web keeps the browser's zoom and takes no such prop.
 */
export const MAX_FONT_SCALE = 1.2;

export const TYPE = {
  eyebrow: 12,
  chip: 13,
  cardTitle: 14,
  control: 14, // Segmented primary, Kopfzeilen-Labels
  body: 15,
  input: 15.5,
  inputLineHeight: 1.62,
  /**
   * r14-wt (E37, Robin N271 „A mit großer KW-Nummer“): the KW number in the board's KW column, semibold – where the column has
   * room for „KW 53 •“ (core/layout/kwLabel kwLabelSize; the narrow column keeps `chip`). Its line stays LINE.cardTitle.
   */
  kwNumber: 16,
  /** r13-gk3 (SPEZ N187 §2.6): the name in the phone's view switcher. */
  switcher: 17,
  h3: 18,
  /** Schriftzug (APP_NAME) in der Kopfzeile. */
  brand: 20,
  h2: 21,
} as const;

/** Zeilenhöhen zur Leiter (Plan §7.2: 1,28 Kasterl-Titel · 1,55 UI · 1,62 Eingabe · 1,72 Lesen). */
export const LINE = {
  eyebrow: 16,
  chip: 18,
  cardTitle: 18,
  control: 20,
  body: 23,
  input: 25,
  read: 27,
  switcher: 22,
  h3: 24,
  brand: 26,
  h2: 28,
  block: 16, // Titel im Kalender-Block (13 px), bewusst enger als Chip
  blockMeta: 14, // Uhrzeit im Kalender-Block (12 px Mono)
} as const;

export const TRACKING = { eyebrow: 1.1, display: -0.2 } as const;

/** WCAG-Kontrast für Tests und das HUD. */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
