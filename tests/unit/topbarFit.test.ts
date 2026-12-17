// The topbar's stages (r13-gk3; N187, N197 K1; docs/runde13/n187/SPEZ.md §2.4,
// docs/runde13/n197/NOTIZ.md §4/§5): eight stages from to „symbols only“, from measured Inter widths with
// the widest case (the longest name chosen), 8 px reserve and 16 px hysteresis only while the window grows; the stage depends only
// on the width, the pointer and „Fertig“. Where the views stand (A4), the tools on the right (SPEZ §2.2) and the phone (§2.6).
// r14-ru (E29, N237): ↷ at the touch below 1024 px where the stage keeps with it (touchRedoFrom, topbarRedo).
// r14-ze (ME19; N315): the name „Markdown“ is 50 px shorter (15 px; dense 47) – every
// threshold of the stages 1–5 moves down by that, 6 and 7 by 25 (the widest case is „Wochenboard“ now); no width gets a poorer
// stage (pinned below against the runs before), ↷ at the touch from 1005 instead of 996. The phone shows the full name everywhere.
// r14-ph (ME20, L-78 with N314): six views with „Fotos“ and a
// tighter look of „all names“ (14 px, padding 10, gap 5) in two new stages 3 (centred, full brand) and 7 (left, the mark alone) –
// ten stages; the numbers below are the six views' (the runs, the targets, the mode, ↷ from 1004). Überholt: the five views'
// runs and numbers of r14-ze (RUNS_BEFORE, 684/633, stage 1 in the mode at 1440, ↷ from 1005).
// r14-gl3 (G-E17 „Namen“; L-78 with N377 and N365): a new stage 8 right after 7 – all six names tight, the mark alone,
// left, without the symbols (`icons: false`; the group 550 px) – eleven stages, the old 8, 9, 10 are 9, 10, 11. At the touch from
// 820 (the iPad upright 820 exactly, 834 with 14 px to spare, 810 not), with a mouse from 882; 1180 touch, 1024 and 1440 mouse
// unchanged; ↷ from 1004 unchanged. Überholt at 820 and 834 (N365's is now 9,
// 794–819 at the touch) and the runs of r14-ph below 958 / 1020.
// Überholt durch N187: the steps from the four views' tabs (sharedStep, fitWithChrome, topbarGeometry, tabWidths, r13-kz1/u13).

import { describe, expect, it } from 'vitest';

import { VIEW_KEYS, type ViewKey } from '../../src/core/domain/types';
import { handleFaceWidth } from '../../src/core/layout/calendarHead';
import { LIBRARY_NAME, PHOTOS_NAME, VIEW_NAMES } from '../../src/core/domain/viewNames';
import { boldReserve, TEXT_WIDTH_TABLE, textWidth, UNKNOWN_CHAR_W } from '../../src/core/layout/textWidth';
import {
  BAR_PAD,
  BAR_PAD_PHONE,
  BRAND_MARK_W,
  BRAND_TEXT_W,
  doneChipWidth,
  FIT_HYSTERESIS,
  isPhoneBar,
  LAST_STAGE,
  menuGapBelowBar,
  NAV_SIDE_GAP,
  navPlacement,
  navWidth,
  phoneLeadFits,
  phoneSwitcherSlack,
  phoneSwitcherWidth,
  STAGE_ORDER,
  stageFitsWithRedo,
  stageThreshold,
  tabLabelWidth,
  tabShowsName,
  tabWidth,
  TOPBAR_STAGES,
  topbarRedo,
  topbarStage,
  type TopbarStage,
  topbarTools,
  touchRedoFrom,
  viewNameWidth,
} from '../../src/core/layout/topbarFit';
import { VIEWS } from '../../src/ui/app/views';

/**
 * SPEZ §2.4 (unchanged by K1, NOTIZ N197 §5), touch = iPad. r14-ph (ME20, requirement 3): with six
 * views 1440 keeps the full form centred, 1180 and 1194 at the touch the tight centred stage 3 with all names, 1024 with a mouse and
 * at the touch stage 7 (all names, the mark alone). r14-gl3 (N377, N365): 820 and 834 at the touch stage 8 (all names without
 * symbols, the mark alone; before only the chosen name with the full brand, now stage 9 – 810 at the touch).
 */
const TARGETS: { width: number; touch: boolean; stage: TopbarStage }[] = [
  { width: 1920, touch: false, stage: 1 },
  { width: 1440, touch: false, stage: 1 },
  { width: 1280, touch: false, stage: 2 },
  { width: 1366, touch: true, stage: 1 },
  { width: 1194, touch: true, stage: 3 },
  { width: 1180, touch: true, stage: 3 },
  { width: 1112, touch: true, stage: 5 },
  { width: 1024, touch: false, stage: 7 },
  { width: 1024, touch: true, stage: 7 },
  { width: 834, touch: true, stage: 8 },
  { width: 820, touch: true, stage: 8 },
  { width: 810, touch: true, stage: 9 },
  { width: 768, touch: false, stage: 10 },
];

/**
 * The runs [from, to, stage] of a fresh start from 768 to 1920 px with six views (r14-ph, ME20; r14-gl3: stage 8 new – touch
 * 820–957, mouse 882–1019; overhauled from the r14-ph runs mouse [768, 877, 9], [878, 1019, 8] and touch [768, 793, 9], [794, 957, 8]).
 */
const RUNS: Record<'mouse' | 'touch', [number, number, TopbarStage][]> = {
  mouse: [[768, 877, 10], [878, 881, 9], [882, 1019, 8], [1020, 1055, 7], [1056, 1111, 6], [1112, 1169, 5], [1170, 1203, 4], [1204, 1239, 3], [1240, 1297, 2], [1298, 1920, 1]],
  touch: [[768, 793, 10], [794, 819, 9], [820, 957, 8], [958, 1039, 7], [1040, 1095, 6], [1096, 1153, 5], [1154, 1171, 4], [1172, 1207, 3], [1208, 1265, 2], [1266, 1920, 1]],
};

const runStage = (runs: [number, number, TopbarStage][], width: number) => runs.find(([a, b]) => width >= a && width <= b)![2];

const label = (touch: boolean) => (touch ? 'touch' : 'mouse');

describe('textWidth (Inter 14 px, measured advance widths)', () => {
  it('one width per character in both weights', () => {
    expect(TEXT_WIDTH_TABLE.regular).toBe(TEXT_WIDTH_TABLE.chars);
    expect(TEXT_WIDTH_TABLE.medium).toBe(TEXT_WIDTH_TABLE.chars);
    expect(TEXT_WIDTH_TABLE.semibold).toBe(TEXT_WIDTH_TABLE.chars);
  });

  it('matches the DOM widths measured in Chrome (± 1 px; 2026-10-24, dev server)', () => {
    const measured: [string, number][] = [
      ['Erledigte ausblenden', 141.3],
      ['Erledigte', 59.5],
      ['Bearbeiten', 72.8],
      ['Fertig', 38.6],
      ['Zeitbereiche', 84],
      ['Dokument', 68.7],
      ['Auswählen', 74],
      ['86 %', 35.3],
    ];
    for (const [text, w] of measured) expect(Math.abs(textWidth(text) - w), text).toBeLessThanOrEqual(1);
    expect(Math.abs(textWidth('Wochenboard', 'semibold') - 95.1)).toBeLessThanOrEqual(1);
  });

  it('an unknown character counts as a wide one; the size scales', () => {
    expect(textWidth('★')).toBe(UNKNOWN_CHAR_W);
    expect(textWidth('Notiz', 'medium', 28)).toBeCloseTo(2 * textWidth('Notiz'));
  });

  it('boldReserve – the semibold width rounded up plus 1 px, a whole number, never below the medium width', () => {
    for (const text of ['Wochenboard', 'Kalender', 'Pinnwand', 'Wie das Gerät', 'Hell', 'Dunkel']) {
      const r = boldReserve(text);
      expect(Number.isInteger(r), text).toBe(true);
      expect(r - textWidth(text, 'semibold'), text).toBeGreaterThanOrEqual(1);
      expect(r - textWidth(text, 'semibold'), text).toBeLessThan(2);
      expect(r, text).toBeGreaterThan(textWidth(text));
    }
  });
});

describe('the views in the bar (SPEZ §2.3, §5)', () => {
  // r14-gf7 (N214-9): the order only – the stages stay, the group's
  // width does not depend on it (the test below and).
  // r14-ro (N262
  // überholt: N214-9's „Tagesplan · Wochenboard · Kalender“): the calendar first
  // r14-ph (ME20, ADR 0025): „Fotos“ at the end, its name from the one constant
  it('six views in the order Kalender · Wochenboard · Tagesplan · Pinnwand · Markdown · Fotos', () => {
    expect(VIEW_KEYS).toEqual(['calendar', 'board', 'dayplan', 'canvas', 'library', 'photos']);
    expect(VIEWS.map((v) => v.label)).toEqual(['Kalender', 'Wochenboard', 'Tagesplan', 'Pinnwand', 'Markdown', 'Fotos']);
    expect(VIEW_NAMES.library).toBe(LIBRARY_NAME);
    expect(LIBRARY_NAME).toBe('Markdown');
    expect(VIEW_NAMES.photos).toBe(PHOTOS_NAME);
    expect(PHOTOS_NAME).toBe('Fotos');
  });

  // r14-ro (Abnahme 6 (a)): the stage at every width from 768 to 1920 px, as runs [from, to, stage] (N262's order changed no
  // width's stage: navWidth reckons with the sum, the longest or the chosen name and the count only). r14-ph (N314, ME20): six
  // views – all names from 1020 px with a mouse and 958 px at the touch (stage 7), the chosen name below
  it('N314: the stage at every width from 768 to 1920 px (mouse and touch) with six views', () => {
    for (const touch of [false, true]) {
      for (const [from, to, stage] of RUNS[label(touch)]) {
        for (let w = from; w <= to; w++) {
          expect(isPhoneBar(w, 900), `${w} ${label(touch)}`).toBe(false);
          expect(topbarStage({ width: w, touch }), `${w} ${label(touch)}`).toBe(stage);
        }
      }
    }
    // all six names from the first width of stage 8 up (r14-gl3; before of stage 7: 958 / 1020), only the chosen one below it;
    // the symbols everywhere but in stage 8
    for (const touch of [false, true]) {
      const allFrom = touch ? 820 : 882;
      const iconsFrom = touch ? 958 : 1020;
      for (let w = 768; w <= 1920; w++) {
        const look = TOPBAR_STAGES[topbarStage({ width: w, touch })];
        expect(look.labels, `${w} ${label(touch)}`).toBe(w >= allFrom ? 'all' : 'chosen');
        expect(look.icons, `${w} ${label(touch)} symbols`).toBe(w < allFrom || w >= iconsFrom);
      }
    }
    // 390 and 360 px: the phone's own bar, no stage
    expect(isPhoneBar(390, 844)).toBe(true);
    expect(isPhoneBar(360, 800)).toBe(true);
  });

  // r14-gl3 (G-E17, requirement „nie weniger Namen“): every whole width from 768 to 2560 px, mouse and touch, with and without
  // „Fertig“ – the bar says at least as many names as before r14-gl3 (all six from the first width of the old stage 7: touch 958,
  // with „Fertig“ 1076; mouse 1020, with „Fertig“ 1092; below it only the chosen one), and never fewer as the window grows
  it('G-E17: from 768 to 2560 px never fewer names than before, and never fewer with more width (mouse, touch, with and without „Fertig“)', () => {
    const names = (look: (typeof TOPBAR_STAGES)[TopbarStage]) => (look.labels === 'all' ? 6 : look.labels === 'chosen' ? 1 : 0);
    const allBefore = { mouse: [1020, 1092], touch: [958, 1076] } as const;
    for (const touch of [false, true]) {
      for (const done of [false, true]) {
        let last = 0;
        for (let width = 768; width <= 2560; width++) {
          const now = names(TOPBAR_STAGES[topbarStage({ width, touch, done })]);
          const before = width >= allBefore[label(touch)][done ? 1 : 0] ? 6 : 1;
          const note = `${width} ${label(touch)}${done ? ' Fertig' : ''}`;
          expect(now, note).toBeGreaterThanOrEqual(before);
          expect(now, `${note}: more width, never fewer`).toBeGreaterThanOrEqual(last);
          last = now;
        }
      }
    }
  });

  // r14-gl3 (G-E17; N365 for the iPad upright): 820 fits stage 8 exactly, 834 with 14 px to spare, 810 not (stage 9: only the
  // chosen name – N365's holds there; überholt for 820 and 834)
  it('G-E17: the iPad upright – 820 exactly, 834 with 14 px to spare, 810 stage 9 with the chosen name', () => {
    const need = (width: number) => BAR_PAD + BRAND_MARK_W + NAV_SIDE_GAP + navWidth(TOPBAR_STAGES[8], true) + 32 + BAR_PAD + topbarTools(true, false, width).width + 8;
    expect(navWidth(TOPBAR_STAGES[8], true)).toBe(550);
    expect(820 - need(820)).toBe(0);
    expect(834 - need(834)).toBe(14);
    expect(topbarStage({ width: 820, touch: true })).toBe(8);
    expect(topbarStage({ width: 834, touch: true })).toBe(8);
    expect(topbarStage({ width: 810, touch: true })).toBe(9);
    expect(TOPBAR_STAGES[9].labels).toBe('chosen');
  });

  it('a tab reserves its semibold width on a whole pixel: chosen and not chosen are equally wide, nothing moves', () => {
    for (const k of VIEW_KEYS) {
      for (const size of ['full', 'dense', 'tight'] as const) {
        const font = size === 'full' ? 15 : 14;
        const w = tabLabelWidth(VIEW_NAMES[k], size);
        expect(Number.isInteger(w), k).toBe(true);
        expect(w, k).toBeGreaterThanOrEqual(viewNameWidth(VIEW_NAMES[k], font));
        expect(w - viewNameWidth(VIEW_NAMES[k], font), k).toBeLessThan(1);
      }
    }
  });

  // r14-ph (ME20): „tight“ – 14 px like „dense“, padding 10 and gap 5
  it('a tab: padding 14 (dense 12, tight 10), symbol 18, gap 8 (dense 7, tight 5), the name; a bare tab 36 × 36 (touch 44)', () => {
    expect(tabWidth('Kalender', 'full', false)).toBe(28 + 18 + 8 + tabLabelWidth('Kalender', 'full'));
    expect(tabWidth('Kalender', 'dense', true)).toBe(24 + 18 + 7 + tabLabelWidth('Kalender', 'dense'));
    expect(tabWidth('Kalender', 'tight', false)).toBe(20 + 18 + 5 + tabLabelWidth('Kalender', 'tight'));
    expect(tabLabelWidth('Kalender', 'tight')).toBe(tabLabelWidth('Kalender', 'dense'));
    expect(tabWidth(undefined, 'full', false)).toBe(36);
    expect(tabWidth(undefined, 'tight', true)).toBe(44);
    // r14-gl3 (G-E17): without the symbol – padding and the name only
    expect(tabWidth('Kalender', 'tight', true, false)).toBe(20 + tabLabelWidth('Kalender', 'tight'));
    expect(tabWidth(undefined, 'tight', true, false)).toBe(44);
  });

  it('the names as Chrome sets them (kerning): never wider than the table, at most 8 % of the size narrower; others fall back to the table', () => {
    for (const k of VIEW_KEYS) {
      for (const size of [14, 15, 17]) {
        const measured = viewNameWidth(VIEW_NAMES[k], size);
        const table = textWidth(VIEW_NAMES[k], 'semibold', size);
        expect(measured, `${k} ${size}`).toBeLessThanOrEqual(table + 0.01);
        expect(table - measured, `${k} ${size}`).toBeLessThanOrEqual(0.08 * size);
      }
    }
    expect(viewNameWidth('Tagesfokus', 15)).toBe(textWidth('Tagesfokus', 'semibold', 15));
  });

  // r14-ze (requirement 8): before the mock-up's 732.36 / 678 with „Markdown-Editor“ (the bar had 734 / 680); five views 684 / 633.
  // r14-ph (ME20): six views 782 full, 724 dense, 688 tight (the mock-up blatt-2-kopf-sechs.png)
  it('the group with its track (K1, +6): 782 px full, 724 dense, 688 tight; at 1440 px centred on 1 px', () => {
    const full = navWidth(TOPBAR_STAGES[1], false);
    const dense = navWidth(TOPBAR_STAGES[2], false);
    const tight = navWidth(TOPBAR_STAGES[3], false);
    expect([full, dense, tight]).toEqual([782, 724, 688]);
    expect(navWidth(TOPBAR_STAGES[7], true)).toBe(tight);
    // r14-gl3: tight without the symbols (6 × 23 px less), the same with both pointers
    expect([navWidth(TOPBAR_STAGES[8], true), navWidth(TOPBAR_STAGES[8], false)]).toEqual([550, 550]);
    // all names: the group does not depend on the chosen view
    for (const k of VIEW_KEYS) expect(navWidth(TOPBAR_STAGES[1], false, k)).toBe(full);
    for (const k of VIEW_KEYS) {
      const p = navPlacement(1, 1440, false, k);
      expect(p.width).toBe(782);
      expect(Math.abs(p.left + p.width / 2 - 720), k).toBeLessThanOrEqual(1);
    }
  });

  it('„Markdown“ measured as Chrome sets it: 14 → 71.75, 15 → 76.88, 17 → 87.13 (whole pixels 72, 77, 88)', () => {
    expect([14, 15, 17].map((s) => viewNameWidth('Markdown', s))).toEqual([71.75, 76.88, 87.13]);
    expect([tabLabelWidth('Markdown', 'dense'), tabLabelWidth('Markdown', 'full')]).toEqual([72, 77]);
    expect(viewNameWidth('Markdown-Editor', 15)).toBe(textWidth('Markdown-Editor', 'semibold', 15));
  });

  // r14-ph (ME20): measured at the test build with canvas measureText and Inter_600SemiBold (the same way as the others)
  it('„Fotos“ measured as Chrome sets it: 14 → 37.32, 15 → 39.99, 17 → 45.32 (whole pixels 38, 40)', () => {
    expect([14, 15, 17].map((s) => viewNameWidth('Fotos', s))).toEqual([37.32, 39.99, 45.32]);
    expect([tabLabelWidth('Fotos', 'tight'), tabLabelWidth('Fotos', 'full')]).toEqual([38, 40]);
  });

  it('„only the chosen one with its name“ reckons with the widest case – „Wochenboard“ chosen (since r14-ze; stage 9 since r14-gl3)', () => {
    for (const touch of [false, true]) {
      const widest = navWidth(TOPBAR_STAGES[9], touch);
      expect(widest, label(touch)).toBe(navWidth(TOPBAR_STAGES[9], touch, 'board'));
      for (const k of VIEW_KEYS) expect(navWidth(TOPBAR_STAGES[9], touch, k), k).toBeLessThanOrEqual(widest);
    }
  });

  it('which tabs say their name: all (1–8), only the chosen one (9, 10), none (11)', () => {
    for (const s of [1, 2, 3, 4, 5, 6, 7, 8] as const) for (const k of VIEW_KEYS) expect(tabShowsName(TOPBAR_STAGES[s], k, 'board')).toBe(true);
    for (const s of [9, 10] as const) for (const k of VIEW_KEYS) expect(tabShowsName(TOPBAR_STAGES[s], k, 'board')).toBe(k === 'board');
    for (const k of VIEW_KEYS) expect(tabShowsName(TOPBAR_STAGES[11], k, 'board')).toBe(false);
    expect(LAST_STAGE).toBe(11);
  });

  // r14-ph (ME20, N314 via the lead): the tighter look „all names“ (14, padding 10, gap 5) once centred with the full brand
  // right after the dense centred stage, once left with the mark alone right after the dense one with the mark
  it('ME20: stage 3 = tight, centred, full brand (after 2); stage 7 = tight, left, the mark alone (after 6)', () => {
    expect(TOPBAR_STAGES[2]).toEqual({ labels: 'all', size: 'dense', brand: 'full', anchor: 'center', icons: true });
    expect(TOPBAR_STAGES[3]).toEqual({ labels: 'all', size: 'tight', brand: 'full', anchor: 'center', icons: true });
    expect(TOPBAR_STAGES[6]).toEqual({ labels: 'all', size: 'dense', brand: 'mark', anchor: 'left', icons: true });
    expect(TOPBAR_STAGES[7]).toEqual({ labels: 'all', size: 'tight', brand: 'mark', anchor: 'left', icons: true });
  });

  // r14-gl3 (G-E17, N377): right after stage 7 the same without the symbols; every other stage draws them
  it('G-E17: stage 8 = tight, left, the mark alone, without symbols (after 7); every other stage with symbols', () => {
    expect(TOPBAR_STAGES[8]).toEqual({ labels: 'all', size: 'tight', brand: 'mark', anchor: 'left', icons: false });
    for (const s of STAGE_ORDER) expect(TOPBAR_STAGES[s].icons, `stage ${s}`).toBe(s !== 8);
    expect(STAGE_ORDER).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

describe('the tools on the right (SPEZ §2.2, §2.7)', () => {
  it('mouse ↶ 2 ↷ 12 Menü 12 ◐ 8 Konto = 214; touch 198, below 1024 px 152 (no ↷); phone 140', () => {
    expect(topbarTools(false, false, 1440).width).toBe(214);
    expect(topbarTools(true, false, 1180).width).toBe(198);
    expect(topbarTools(true, false, 1023)).toMatchObject({ width: 152, redo: false, theme: false });
    expect(topbarTools(true, false, 1024)).toMatchObject({ redo: true, theme: false });
    expect(topbarTools(false, false, 768)).toMatchObject({ redo: true, theme: true, btn: 36 });
    expect(topbarTools(true, true, 390)).toMatchObject({ width: 140, redo: false, theme: false, btn: 44 });
  });

  it('r14-ru (E29): ↷ below 1024 px at the touch is the same group as from 1024 – ↶ 2 ↷ 12 Menü 8 Konto = 198', () => {
    expect(topbarTools(true, false, 1000, false, true)).toMatchObject({ width: 198, redo: true, theme: false, gap: { redo: 2, menu: 12, theme: 0, account: 8 } });
    expect(topbarTools(true, false, 1000, false, true)).toEqual(topbarTools(true, false, 1180));
    // the phone and the mouse do not change with it
    expect(topbarTools(true, true, 390, false, true)).toEqual(topbarTools(true, true, 390));
    expect(topbarTools(false, false, 900, false, true)).toEqual(topbarTools(false, false, 900));
  });

  // Nachbesserung r14-ph (R14-PH-B2): the word alone, 60 px. Überholt: „padding 10 | 12, check 16, gap 6“ (84 px)
  it('„Fertig“ stands 12 before ↶: the word alone, padding 10 | 10, „Fertig“ semibold – 60 px', () => {
    expect(doneChipWidth()).toBe(10 + Math.ceil(textWidth('Fertig', 'semibold')) + 10);
    expect(doneChipWidth()).toBe(60);
    expect(topbarTools(false, false, 1440, true).width).toBe(214 + 12 + doneChipWidth());
  });
});

describe('the stages at the target widths (SPEZ §2.4, A4)', () => {
  for (const t of TARGETS) {
    it(`${t.width} px ${label(t.touch)}: stage ${t.stage}`, () => {
      expect(isPhoneBar(t.width, 900)).toBe(false);
      expect(topbarStage({ width: t.width, touch: t.touch })).toBe(t.stage);
    });
  }

  it('390 and 360 px: the phone`s own bar', () => {
    expect(isPhoneBar(390, 844)).toBe(true);
    expect(isPhoneBar(360, 800)).toBe(true);
    expect(isPhoneBar(767, 1024)).toBe(true);
    expect(isPhoneBar(768, 1024)).toBe(false);
    // r14-fo (E11): the iPhone across – the phone's bar below 500 px high
    expect(isPhoneBar(844, 390)).toBe(true);
    expect(isPhoneBar(1440, 499)).toBe(true);
    expect(isPhoneBar(1440, 500)).toBe(false);
  });

  it('every target width keeps the reserve of 8 px for native text widths', () => {
    for (const t of TARGETS) expect(stageThreshold(t.stage, t.touch), `${t.width} ${label(t.touch)}`).toBeLessThanOrEqual(t.width);
  });

  // r14-ph (ME20, requirement 3; the mock-up's reckoning .werkstatt/n314/ergebnis.json sym requirement 10): with „Fotos“ the tight
  // centred stage needs 1172 at the touch (1180 keeps it), the tight one with the mark 1020 with a mouse and 1004 at the touch with
  // ↷ (1024 keeps all names in both); the full form needs 1298 with a mouse (1440 keeps it). Überholt: NOTIZ N197 §5's thresholds
  // for five views (r14-ze)
  it('ME20: the thresholds with six views – 1172 (stage 3, touch), 1020 (stage 7, mouse), 1004 (stage 7 with ↷), 1298 (stage 1, mouse)', () => {
    expect(stageThreshold(3, true)).toBe(1172);
    expect(stageThreshold(7, false)).toBe(1020);
    // at the touch from 1024 ↷ always stands: stage 7 needs 1004 with it (below 1024 it counts without ↷ from 958)
    expect(stageFitsWithRedo(7, 1004)).toBe(true);
    expect(stageFitsWithRedo(7, 1003)).toBe(false);
    expect(stageThreshold(7, true)).toBe(958);
    expect(stageThreshold(1, false)).toBe(1298);
    expect(stageThreshold(1, true)).toBe(1266);
    // r14-gl3 (G-E17): 820 at the touch: all names without symbols (stage 8 from 820, with ↷ 866, with „Fertig“ 892, with both
    // 938; mouse 882); only the chosen name with the full brand, centred, from 794 (stage 9; before r14-gl3 stage 8)
    expect(stageThreshold(8, true)).toBe(820);
    expect(stageThreshold(8, false)).toBe(882);
    expect(stageThreshold(8, true, true)).toBe(892);
    expect(stageFitsWithRedo(8, 866)).toBe(true);
    expect(stageFitsWithRedo(8, 865)).toBe(false);
    expect(stageFitsWithRedo(8, 938, true)).toBe(true);
    expect(stageFitsWithRedo(8, 937, true)).toBe(false);
    expect(stageThreshold(9, true)).toBe(794);
    for (const s of [1, 2, 3, 4, 5, 6, 7, 8] as const) expect(stageThreshold(s, true), `stage ${s}`).toBeGreaterThan(stageThreshold((s + 1) as TopbarStage, true));
  });

  it('centred stages stand on the window`s middle ± 1 on a whole pixel; left stages 24 px after the brand', () => {
    for (const t of TARGETS) {
      for (const k of VIEW_KEYS) {
        const p = navPlacement(t.stage, t.width, t.touch, k);
        expect(Number.isInteger(p.left)).toBe(true);
        const look = TOPBAR_STAGES[t.stage];
        if (look.anchor === 'left') {
          expect(p.left).toBe(BAR_PAD + (look.brand === 'full' ? BRAND_TEXT_W : BRAND_MARK_W) + 24);
        } else if (look.labels === 'all') {
          expect(Math.abs(p.left + p.width / 2 - t.width / 2), `${t.width} ${k}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  // R13-GK3-B1, R13-GK3-G1 (decision of the lead after N197, mock-up k-820-ipad.png): the stage with
  // only the chosen name (6, since r14-ph 8, since r14-gl3 9 – at the touch 794–819) stands centred for the view shown. Überholt:
  // (A6); the widths 820 and 834 (r14-gl3)
  it('stage 9: the group stands centred ± 1 for every view (800 and 810 px), inside the room the widest case leaves', () => {
    for (const width of [800, 810]) {
      const widest = navWidth(TOPBAR_STAGES[9], true);
      for (const k of VIEW_KEYS) {
        const p = navPlacement(9, width, true, k);
        expect(p.width, k).toBe(navWidth(TOPBAR_STAGES[9], true, k));
        expect(Math.abs(p.left + p.width / 2 - width / 2), `${width} ${k}`).toBeLessThanOrEqual(1);
        expect(p.left, `${width} ${k}: never left of the widest case's place`).toBeGreaterThanOrEqual(Math.round((width - widest) / 2));
      }
    }
  });

  it('nothing overlaps: brand, group and tools keep their gaps at every width from 768 to 2000 (mouse and touch, with and without „Fertig“)', () => {
    for (const touch of [false, true]) {
      for (const done of [false, true]) {
        for (let width = 768; width <= 2000; width += 2) {
          const stage = topbarStage({ width, touch, done });
          if (stage === LAST_STAGE) continue;
          const look = TOPBAR_STAGES[stage];
          const brandRight = BAR_PAD + (look.brand === 'full' ? BRAND_TEXT_W : BRAND_MARK_W);
          const toolsLeft = width - BAR_PAD - topbarTools(touch, false, width, done).width;
          for (const k of VIEW_KEYS) {
            const p = navPlacement(stage, width, touch, k, done);
            expect(p.left - brandRight, `${width} ${label(touch)} ${k}`).toBeGreaterThanOrEqual(24);
            expect(toolsLeft - (p.left + p.width), `${width} ${label(touch)} ${k}`).toBeGreaterThanOrEqual(24);
          }
        }
      }
    }
  });

  it('the stage needs no view: the same at every width for each view (opening a side panel changes nothing either, A5)', () => {
    // topbarStage has no view among its inputs; the group's place in stages 1–5 does not depend on the chosen view either
    for (const t of TARGETS.filter((x) => TOPBAR_STAGES[x.stage].labels === 'all')) {
      const lefts = VIEW_KEYS.map((k) => navPlacement(t.stage, t.width, t.touch, k).left);
      expect(new Set(lefts).size, `${t.width}`).toBe(1);
    }
  });

  // r14-ze: before, 1440 px lacked 2 px of the reserve (stage 2); with „Markdown“ stage 1 held with „Fertig“ from 1392 px.
  // r14-ph (N314, six views): stage 1 needs 1442 with „Fertig“ reckoned fresh (Nachbesserung R14-PH-B2: „Fertig“ 60 px; with the
  // check 1490) – a fresh start at 1440 in the mode takes stage 2, 1280 stage 4
  it('„Fertig“ takes room (the stage depends on it, SPEZ §2.4): reckoned fresh, 1920 px keeps stage 1, 1440 px gets stage 2, 1280 px stage 4', () => {
    expect(topbarStage({ width: 1920, touch: false, done: true })).toBe(1);
    expect(topbarStage({ width: 1440, touch: false, done: true })).toBe(2);
    expect(stageThreshold(1, false, true)).toBe(1442);
    expect(topbarStage({ width: 1280, touch: false, done: true })).toBe(4);
  });

  // Nachbesserung r14-ph (R14-PH-B2): with six views and „Fertig“ of 60 px, 1440 px keeps stage 1 in the mode again (it needs 1434
  // without the reserve) – entering the mode moves no tab at Robin's width; the 24-px gaps stay everywhere. Überholt
  // (r14-ph before the Nachbesserung, „Fertig“ with its check needed 1482)
  it('R13-GK3-B2: entering the columns edit mode keeps the stage where it fits without the reserve (1920 and 1440 px) – „Fertig“ may use the reserve, never the 24-px gaps', () => {
    expect(topbarStage({ width: 1920, touch: false, done: true, prev: 1, prevWidth: 1920 })).toBe(1);
    expect(topbarStage({ width: 1440, touch: false, done: true, prev: 1, prevWidth: 1440 })).toBe(1);
    // at 1440 px the gap from the views to „Fertig“ keeps 24 px (27: 1440 − 16 − 214 − 12 − 60 = 1138, the views end at 1111)
    const toolsLeft = 1440 - BAR_PAD - topbarTools(false, false, 1440, true).width;
    const p = navPlacement(1, 1440, false, 'board', true);
    expect(toolsLeft - (p.left + p.width)).toBe(27);
    for (const touch of [false, true]) {
      for (const t of TARGETS.filter((x) => x.touch === touch)) {
        const stage = topbarStage({ width: t.width, touch, done: true, prev: t.stage, prevWidth: t.width });
        // never better than without „Fertig“; where it holds, the gaps of 24 px stay
        expect(stage, `${t.width} ${label(touch)}`).toBeGreaterThanOrEqual(t.stage);
        if (stage === LAST_STAGE) continue;
        const look = TOPBAR_STAGES[stage];
        const brandRight = BAR_PAD + (look.brand === 'full' ? BRAND_TEXT_W : BRAND_MARK_W);
        const toolsLeft = t.width - BAR_PAD - topbarTools(touch, false, t.width, true).width;
        const p = navPlacement(stage, t.width, touch, 'library', true);
        expect(p.left - brandRight, `${t.width} ${label(touch)}`).toBeGreaterThanOrEqual(NAV_SIDE_GAP);
        expect(toolsLeft - (p.left + p.width), `${t.width} ${label(touch)}`).toBeGreaterThanOrEqual(NAV_SIDE_GAP);
      }
    }
  });

  // r14-ze: with „Markdown“ the mode held stage 1 down to 1384 px (before 1434); r14-ph (six views): down to 1434 px with „Fertig“
  // of 60 px (Nachbesserung R14-PH-B2; with the check 1482)
  it('R13-GK3-B2: in the mode the stage goes as soon as it lacks room even without the reserve (1433 px), and comes back only with the hysteresis', () => {
    expect(topbarStage({ width: 1434, touch: false, done: true, prev: 1, prevWidth: 1440 })).toBe(1);
    expect(topbarStage({ width: 1433, touch: false, done: true, prev: 1, prevWidth: 1434 })).toBe(2);
    expect(topbarStage({ width: 1442, touch: false, done: true, prev: 2, prevWidth: 1433 })).toBe(2);
    expect(topbarStage({ width: 1442 + FIT_HYSTERESIS, touch: false, done: true, prev: 2, prevWidth: 1442 + FIT_HYSTERESIS - 1 })).toBe(1);
  });

  it('R13-GK3-B2: when the mode ends („Fertig“ leaves) the bar takes the stage of a fresh start again – no hysteresis then', () => {
    for (const touch of [false, true]) {
      for (const t of TARGETS.filter((x) => x.touch === touch)) {
        const inMode = topbarStage({ width: t.width, touch, done: true, prev: t.stage, prevWidth: t.width });
        const after = topbarStage({ width: t.width, touch, prev: inMode, prevWidth: t.width, prevDone: true });
        expect(after, `${t.width} ${label(touch)}`).toBe(topbarStage({ width: t.width, touch }));
      }
    }
  });
});

describe('menus of the bar (SPEZ §2.6, §3.1)', () => {
  it('a menu stands 6 px under the hairline: mouse 17 under its 36-px button, touch 15 (bar 60), phone 13', () => {
    expect(menuGapBelowBar(36, false, false)).toBe(17);
    expect(menuGapBelowBar(44, true, false)).toBe(15);
    expect(menuGapBelowBar(44, true, true)).toBe(13);
  });
});

describe('hysteresis (SPEZ §2.4): a better stage only 16 px above its threshold while growing, a worse one at once', () => {
  // r14-ph (six views): every stage with a threshold above 768 px (1–8; r14-gl3: 1–9), mouse and touch
  const probed = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

  it('growing: stays in the old stage up to threshold + 16, then takes the better one', () => {
    for (const touch of [false, true]) {
      for (const s of probed) {
        const at = stageThreshold(s, touch);
        const before = topbarStage({ width: at - 1, touch });
        expect(before, `stage ${s} ${label(touch)}`).toBeGreaterThan(s);
        expect(topbarStage({ width: at, touch, prev: before }), `stage ${s} ${label(touch)} at the threshold`).toBe(before);
        expect(topbarStage({ width: at + FIT_HYSTERESIS - 1, touch, prev: before })).toBe(before);
        expect(topbarStage({ width: at + FIT_HYSTERESIS, touch, prev: before })).toBe(s);
      }
    }
  });

  it('R13-GK3-B3: a jump (turning a tablet, a split view) takes the stage a fresh start would; dragging the edge keeps the hysteresis', () => {
    // turning the iPad: 834 upright (stage 8) → 1112 across; 820 → 1180; the mouse window in one jump from 768 to 1024
    expect(topbarStage({ width: 1112, touch: true, prev: 8, prevWidth: 834 })).toBe(topbarStage({ width: 1112, touch: true }));
    expect(topbarStage({ width: 1112, touch: true, prev: 8, prevWidth: 834 })).toBe(5);
    expect(topbarStage({ width: 1180, touch: true, prev: 8, prevWidth: 820 })).toBe(3);
    expect(topbarStage({ width: 1024, touch: false, prev: 10, prevWidth: 768 })).toBe(7);
    // a step of at most 16 px keeps the hysteresis
    const at = stageThreshold(3, true);
    expect(topbarStage({ width: at + FIT_HYSTERESIS - 1, touch: true, prev: 4, prevWidth: at - 1 })).toBe(4);
  });

  it('shrinking: the worse stage comes at once below the threshold', () => {
    for (const touch of [false, true]) {
      for (const s of probed) {
        const at = stageThreshold(s, touch);
        expect(topbarStage({ width: at, touch, prev: s })).toBe(s);
        expect(topbarStage({ width: at - 1, touch, prev: s })).toBeGreaterThan(s);
      }
    }
  });

  it('no flutter: dragging the window 1 px back and forth never changes the stage twice', () => {
    for (const touch of [false, true]) {
      let prev: TopbarStage | undefined;
      let changes = 0;
      for (let width = 900; width <= 1400; width++) {
        for (const w of [width, width - 1, width]) {
          const next = topbarStage({ width: w, touch, prev });
          if (prev !== undefined && next !== prev) changes++;
          prev = next;
        }
      }
      // growing from 900 to 1400 passes at most every stage once (9 changes); a flutter would add more
      expect(changes, label(touch)).toBeLessThanOrEqual(STAGE_ORDER.length - 1);
    }
  });

  it('more width never makes the bar poorer: from 768 to 2000 px the stage never gets worse as the window grows (fresh, no prev)', () => {
    for (const touch of [false, true]) {
      for (const done of [false, true]) {
        let last: number = LAST_STAGE;
        for (let width = 768; width <= 2000; width++) {
          const s = topbarStage({ width, touch, done });
          expect(s, `${width} ${label(touch)}${done ? ' Fertig' : ''}`).toBeLessThanOrEqual(last);
          last = s;
        }
      }
    }
  });

  it('the result is stable: computed again with itself as `prev` it stays', () => {
    for (const touch of [false, true]) {
      for (let width = 768; width <= 1600; width += 3) {
        for (const prev of STAGE_ORDER) {
          const s = topbarStage({ width, touch, prev });
          expect(topbarStage({ width, touch, prev: s }), `${width} ${label(touch)} from ${prev}`).toBe(s);
        }
      }
    }
  });
});

// r14-ru (E29; N237 to VARIANTEN-2 question 1; N280): at the touch below 1024 px ↷ stands only where the
// bar keeps its stage with it, from the smallest width from which that holds up to 1023 – reckoned from the measures (touchRedoFrom)
describe('↷ at the touch below 1024 px (r14-ru, E29)', () => {
  /** ↷ of a fresh start at the touch (no hysteresis), with the stage of a fresh start. */
  const fresh = (width: number, done = false) => topbarRedo({ width, touch: true, done, stage: topbarStage({ width, touch: true, done }) });
  const from = touchRedoFrom();

  // r14-ze (N315): with „Markdown“ ↷ stood from 1005 (stage 4). r14-ph (N314, requirement 4): with six
  // views 958–1039 px at the touch are stage 7 (all names, the mark alone) – it needs 1004 with ↷, so ↷ stands from 1004. The
  // mock-up's reckoning „886“ is stage 8 with ↷ (only the chosen name): it holds only without the new stage 7 below 1024; E29
  // keeps the stage first, so 958–1003 show all names without ↷ (holding ↶ offers it there)
  it('the threshold is reckoned, not written in: 1004 px now – stage 7 needs 1004 with ↷ (958 without)', () => {
    expect(from, 'documented in topbarFit.ts and the Nachweis r14-ph').toBe(1004);
    expect(topbarStage({ width: from, touch: true })).toBe(7);
    expect(stageFitsWithRedo(7, from)).toBe(true);
    expect(stageFitsWithRedo(7, from - 1)).toBe(false);
    // stage 9 needs 886 with ↷ (the mock-up's number), stage 10 718, in the mode stage 10 790 (Nachbesserung R14-PH-B2: „Fertig“
    // 60 px; with its check 814); 6 and 5 1040 and 1096. r14-gl3: the numbers of the old stages 8 and 9 under 9 and 10; the new
    // stage 8 needs 866 with ↷, 938 with ↷ and „Fertig“ – 958–1003 (stage 7) still lack it, so ↷ stays from 1004
    expect(stageFitsWithRedo(9, 886)).toBe(true);
    expect(stageFitsWithRedo(9, 885)).toBe(false);
    expect(stageFitsWithRedo(10, 718)).toBe(true);
    expect(stageFitsWithRedo(10, 717)).toBe(false);
    expect(stageFitsWithRedo(10, 790, true)).toBe(true);
    expect(stageFitsWithRedo(10, 789, true)).toBe(false);
    expect(stageFitsWithRedo(8, 866)).toBe(true);
    expect(stageFitsWithRedo(8, 938, true)).toBe(true);
    expect(stageFitsWithRedo(6, 1040)).toBe(true);
    expect(stageFitsWithRedo(6, 1039)).toBe(false);
    // the last stage always fits
    expect(stageFitsWithRedo(11, 768)).toBe(true);
  });

  // Nacharbeit Los 1.1-M (überholt: the Sammelrunde's threshold per mode, R14-ZE-B1, 790 with „Fertig“): one threshold for both
  // modes – entering or leaving the columns edit mode never makes ↷ come or go, so ↶ stays on its pixels (SPEZ N187 A5/A6; the
  // iPad upright in r12-fs-kopfzeile.spec.ts: ↶ jumped 46 px left)
  it('one threshold for both modes: ↷ is the same with and without „Fertig“ at every touch width from 768 to 1366 px', () => {
    for (let width = 768; width <= 1366; width++) expect(fresh(width, true), `${width}`).toBe(fresh(width, false));
    // the mode alone would fit ↷ from 790 (stage 10; r14-gl3, before 9) – it waits for the threshold of both
    expect(stageFitsWithRedo(10, 820, true)).toBe(true);
    expect(fresh(820, true)).toBe(false);
  });

  it('every whole width from 768 to 1366 px: the same stage as before; ↷ only where that stage fits with it, then with the 24-px gaps kept', () => {
    // the stage of today (the runs RUNS.touch, unchanged by ↷)
    for (const done of [false, true]) {
      for (let width = 768; width <= 1366; width++) {
        const stage = topbarStage({ width, touch: true, done });
        if (!done) expect(stage, `${width}`).toBe(runStage(RUNS.touch, width));
        const redo = fresh(width, done);
        if (width < 1024) {
          expect(redo, `${width}${done ? ' Fertig' : ''}: ↷ only from the threshold`).toBe(width >= from);
          if (redo) expect(stageFitsWithRedo(stage, width, done), `${width}`).toBe(true);
        } else expect(redo, `${width}: from 1024 as before`).toBe(true);
        if (!redo || stage === LAST_STAGE) continue;
        // with ↷ the bar keeps its gaps: brand – views – tools at least 24 px apart for every view
        const look = TOPBAR_STAGES[stage];
        const brandRight = BAR_PAD + (look.brand === 'full' ? BRAND_TEXT_W : BRAND_MARK_W);
        const toolsLeft = width - BAR_PAD - topbarTools(true, false, width, done, true).width;
        for (const k of VIEW_KEYS) {
          const p = navPlacement(stage, width, true, k, done, true);
          expect(p.left - brandRight, `${width} ${k}`).toBeGreaterThanOrEqual(24);
          expect(toolsLeft - (p.left + p.width), `${width} ${k}${done ? ' Fertig' : ''}`).toBeGreaterThanOrEqual(24);
        }
      }
    }
  });

  it('never less ↷ with more width (fresh): once there, it stays up to 2000 px – with and without „Fertig“', () => {
    for (const done of [false, true]) {
      let seen = false;
      for (let width = 768; width <= 2000; width++) {
        const redo = fresh(width, done);
        if (seen) expect(redo, `${width}${done ? ' Fertig' : ''}`).toBe(true);
        seen ||= redo;
      }
      expect(seen).toBe(true);
    }
  });

  // r14-ph: the widths around the new numbers (793/794 stage 9/8, 885/886 stage 8 with ↷, 957/958 stage 8/7, 1003/1004 ↷).
  // r14-gl3: the stages since then 793/794 10/9, 819/820 9/8, 865/866 stage 8 with ↷, 891/892 and 937/938 in the mode, 957/958 8/7
  it('820 px (the iPad upright), 834 and 768 px: no ↷, the bar as before – 768–793 too, where ↷ would fit stage 10 on its own', () => {
    for (const width of [768, 769, 780, 793, 794, 819, 820, 834, 865, 866, 885, 886, 891, 892, 937, 938, 957, 958, 995, 996, 1003]) {
      expect(fresh(width), `${width}`).toBe(false);
      expect(fresh(width, true), `${width} Fertig`).toBe(false);
    }
    expect(stageFitsWithRedo(10, 768)).toBe(true);
    expect(fresh(1004)).toBe(true);
    expect(fresh(1023)).toBe(true);
  });

  it('with a mouse ↷ everywhere, on the phone never (holding ↶ offers it there)', () => {
    for (let width = 768; width <= 1366; width += 7) expect(topbarRedo({ width, touch: false, stage: topbarStage({ width, touch: false }) })).toBe(true);
    for (const width of [360, 390, 590, 744, 844]) expect(topbarRedo({ width, touch: true, phone: true, stage: LAST_STAGE })).toBe(false);
  });

  it('no flutter: dragging the edge back and forth by up to 16 px across the threshold changes ↷ at most once', () => {
    for (let start = from - FIT_HYSTERESIS; start <= from + FIT_HYSTERESIS; start++) {
      for (let step = 1; step <= FIT_HYSTERESIS; step++) {
        for (const dir of [1, -1]) {
          let width = start;
          let prev = fresh(width);
          let changes = 0;
          for (let i = 0; i < 8; i++) {
            const next = i % 2 === 0 ? start + dir * step : start;
            const stage = topbarStage({ width: next, touch: true });
            const redo = topbarRedo({ width: next, touch: true, stage, prev, prevWidth: width });
            if (redo !== prev) changes++;
            prev = redo;
            width = next;
          }
          expect(changes, `from ${start} by ${dir * step}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('hysteresis: growing step by step ↷ comes FIT_HYSTERESIS above the threshold, shrinking it goes at once below it; a jump takes the fresh answer', () => {
    let prev = fresh(from - 20);
    let width = from - 20;
    let cameAt: number | undefined;
    for (let w = from - 19; w <= 1023; w++) {
      const redo = topbarRedo({ width: w, touch: true, stage: topbarStage({ width: w, touch: true }), prev, prevWidth: width });
      if (redo && !prev) cameAt = w;
      prev = redo;
      width = w;
    }
    expect(cameAt).toBe(from + FIT_HYSTERESIS);
    let wentAt: number | undefined;
    for (let w = 1022; w >= from - 20; w--) {
      const redo = topbarRedo({ width: w, touch: true, stage: topbarStage({ width: w, touch: true }), prev, prevWidth: width });
      if (!redo && prev) wentAt = w;
      prev = redo;
      width = w;
    }
    expect(wentAt).toBe(from - 1);
    // a split view or turning (a step of more than 16 px): the fresh answer
    expect(topbarRedo({ width: 1010, touch: true, stage: 7, prev: false, prevWidth: 820 })).toBe(true);
    expect(topbarRedo({ width: 1010, touch: true, stage: 7, prev: false, prevWidth: 1000 })).toBe(false);
  });

  it('↷ never breaks the stage shown: a stage held by the hysteresis or the mode gets ↷ only where it fits with it', () => {
    for (let width = 768; width <= 1023; width++) {
      for (const stage of STAGE_ORDER) {
        for (const done of [false, true]) {
          if (topbarRedo({ width, touch: true, done, stage })) expect(stageFitsWithRedo(stage, width, done), `${width} stage ${stage}`).toBe(true);
        }
      }
    }
  });
});

describe('the phone (SPEZ §2.6)', () => {
  const fits = (view: ViewKey, width: number) => 2 * BAR_PAD_PHONE + phoneSwitcherWidth(VIEW_NAMES[view]) + 8 + topbarTools(true, true, width).width <= width;

  it('360 and 390 px: switcher with the full name, ↶, menu and account fit in every view', () => {
    for (const width of [360, 375, 390, 414]) for (const k of VIEW_KEYS) expect(fits(k, width), `${width} ${k}`).toBe(true);
  });

  // r14-ze (requirement 8; überholt R5-E5 „Editor“ below 375 px): „Markdown“ whole at every width – at 320 px 2 px are missing
  // for the gap of 8, the bar's space-between leaves 6; the switcher never shrinks (its name is not cut)
  it('„Markdown“ is never cut: 76 px room at 390, 46 at 360, 6 at 320 (the gap shrinks, the name stays)', () => {
    expect([390, 360, 320].map((w) => phoneSwitcherSlack('library', w))).toEqual([76, 46, 6]);
    expect(phoneSwitcherWidth('Markdown')).toBe(8 + 20 + 8 + 88 + 8 + 16 + 10);
  });

  it('the switcher: padding 8 | 10, symbol 20, gap 8, the name semibold 17, ▾ 16', () => {
    expect(phoneSwitcherWidth('Wochenboard')).toBe(8 + 20 + 8 + Math.ceil(viewNameWidth('Wochenboard', 17)) + 8 + 16 + 10);
  });

  // Nachbesserung r14-ka2 (R14-KA2-G3): the calendar's tray handle before the switcher (its face with two digits, 63 px at the
  // touch, and 4 px; bare 44 + 4) – where its count would cut „Kalender“ (360 px: „Kalen…“) it gives way first; from 390 px it
  // keeps the count
  it('the calendar`s lead: with its count from 390 px, bare at 360 and 375 – „Kalender“ is never cut', () => {
    const withCount = handleFaceWidth(true) + 4;
    const bare = 44 + 4;
    expect(handleFaceWidth(true)).toBe(63);
    for (const width of [360, 375]) {
      expect(phoneLeadFits('calendar', width, withCount), `${width}`).toBe(false);
      expect(phoneLeadFits('calendar', width, bare), `${width} bare`).toBe(true);
    }
    for (const width of [390, 414, 590, 744]) expect(phoneLeadFits('calendar', width, withCount), `${width}`).toBe(true);
    expect(2 * BAR_PAD_PHONE + bare + phoneSwitcherWidth(VIEW_NAMES.calendar) + 8 + topbarTools(true, true, 360).width).toBeLessThanOrEqual(360);
  });
});
