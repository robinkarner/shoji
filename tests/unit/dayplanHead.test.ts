// r14-tp2 (Auftrag runde14-1.1-tagesplan Paket TP2, TP-E9 to TP-E12): which day the day plan shows (the address ?tag=, the session,
// midnight), the words of its head, its progress line, the week strip's points, the menu's count and the details beside the day at
// every width (requirement 7 (a)). Pure functions of src/core.

import { describe, expect, it } from 'vitest';

import { acrossFits, chosenDay, dayEyebrow, dayFromAddress, dayHeadTitle, dayTense, doneCountOf, HEAD_TIGHT_BELOW, headTight, progressLine, progressShare, shownDay, STRIP_DOTS_PHONE, STRIP_DOTS_WIDE, stripDayName, stripDotsMax } from '../../src/core/dayplan/dayHead';
import { progressOf } from '../../src/core/dayplan/dayParts';
import { BREAKPOINT_TABLET, isPanelSideView, PANEL_SIDE_DEFAULTS, PANEL_SIDE_VIEWS, selectionPlacement, sideEdge } from '../../src/core/layout/breakpoints';
import { panelSideFlag, panelSidesFrom, PANEL_SIDE_SETTING, panelSideSettingViews } from '../../src/core/layout/panelSide';
import { panelSnaps } from '../../src/core/layout/panelSnap';
import { DAYPLAN_LEAST_AREA, panelClassFor, panelMaxFor, panelWidthAt, panelWidthFlag } from '../../src/core/layout/panelWidth';
import { item, MON, partsOf, routine, TUE, WED } from './dayplanFixture';

describe('which day (TP-E9)', () => {
  it('the address names a real date only – anything else counts as nothing', () => {
    expect(dayFromAddress('2026-12-08')).toBe('2026-12-08');
    expect(dayFromAddress(['2026-12-09', '2026-12-10'])).toBe('2026-12-09');
    for (const bad of [undefined, '', 'morgen', '2026-02-31', '2026-13-01', '2026-12-8', ' 2026-12-08', 20261208, null]) expect(dayFromAddress(bad), String(bad)).toBeUndefined();
  });

  it('the day plan opens on today; a chosen day stays, today is kept as „follows today“', () => {
    expect(shownDay(null, WED)).toBe(WED);
    expect(chosenDay(WED, WED)).toBeNull();
    expect(chosenDay(TUE, WED)).toBe(TUE);
    expect(shownDay(TUE, WED)).toBe(TUE);
  });

  it('midnight: today shown → the new today; another day chosen → it stays', () => {
    const shownToday = chosenDay(TUE, TUE);
    expect(shownDay(shownToday, WED)).toBe(WED);
    const shownOther = chosenDay(MON, TUE);
    expect(shownDay(shownOther, WED)).toBe(MON);
    // a day chosen for tomorrow becomes today at midnight and stays shown
    expect(shownDay(chosenDay(WED, TUE), WED)).toBe(WED);
  });
});

describe('the head (TP-E12)', () => {
  it('the eyebrow: „Heute · KW 50“, „Geplant“, „Vergangen“ (drawn in capitals)', () => {
    expect(dayEyebrow(TUE, TUE)).toEqual({ word: 'Heute', week: ' · KW 50' });
    expect(dayEyebrow(WED, TUE).word).toBe('Geplant');
    expect(dayEyebrow(MON, TUE).word).toBe('Vergangen');
    expect([dayTense(TUE, TUE), dayTense(WED, TUE), dayTense(MON, TUE)]).toEqual(['today', 'planned', 'past']);
    // the week of a Sunday and of the next Monday
    expect(dayEyebrow('2026-12-13', TUE).week).toBe(' · KW 50');
    expect(dayEyebrow('2026-12-14', TUE).week).toBe(' · KW 51');
  });

  it('the title: „Mittwoch, 9. Dezember“, on the phone „Mi, 9. Dezember“; the app’s month names („Jänner“)', () => {
    expect(dayHeadTitle(WED, false)).toBe('Mittwoch, 9. Dezember');
    expect(dayHeadTitle(WED, true)).toBe('Mi, 9. Dezember');
    expect(dayHeadTitle('2027-01-04', true)).toBe('Mo, 4. Jänner');
  });

  // Nachbesserung r14-tp3 (R14-TP3-G5, B3): the line names what it counts (tasks; the ranges count appointments too), a day with
  // appointments only is „Keine Aufgaben“, never „Nichts geplant“
  it('the progress line: „0 von 4 Aufgaben erledigt · 3 h 05 geplant“, with done time „… geschafft“; appointments only „Keine Aufgaben“; an empty day „Nichts geplant“', () => {
    expect(progressLine({ done: 0, total: 4, plannedMin: 185, doneMin: 0 })).toEqual({ count: '0 von 4', rest: ' Aufgaben erledigt · 3 h 05 geplant' });
    expect(progressLine({ done: 1, total: 4, plannedMin: 185, doneMin: 60 })).toEqual({ count: '1 von 4', rest: ' Aufgaben erledigt · 1 h von 3 h 05 geschafft' });
    expect(progressLine({ done: 2, total: 3, plannedMin: 0, doneMin: 0 })).toEqual({ count: '2 von 3', rest: ' Aufgaben erledigt' });
    expect(progressLine({ done: 0, total: 1, plannedMin: 30, doneMin: 0, events: 2 })).toEqual({ count: '0 von 1', rest: ' Aufgabe erledigt · 30 min geplant' });
    expect(progressLine({ done: 0, total: 0, plannedMin: 0, doneMin: 0, events: 2 })).toEqual({ count: '', rest: 'Keine Aufgaben' });
    expect(progressLine({ done: 0, total: 0, plannedMin: 0, doneMin: 0, events: 0 })).toEqual({ count: '', rest: 'Nichts geplant' });
    expect(progressLine({ done: 0, total: 0, plannedMin: 0, doneMin: 0 })).toEqual({ count: '', rest: 'Nichts geplant' });
    expect([progressShare({ done: 1, total: 4 }), progressShare({ done: 0, total: 0 }), progressShare({ done: 3, total: 3 })]).toEqual([0.25, 0, 1]);
  });

  it('the stroke and the line count tasks and routine days, no appointments; the menu counts the done ones of the day (TP-E11)', () => {
    const items = [
      item({ date: TUE, durationMin: 60, doneAt: 1 }),
      item({ date: TUE, durationMin: 30 }),
      item({ date: TUE, kind: 'event', start: '09:00', end: '10:00' }),
      item({ date: WED, durationMin: 45, doneAt: 1 }),
    ];
    const parts = partsOf(items, TUE, MON, { routineDays: [routine({ date: TUE, done: true })] });
    expect(progressOf(parts)).toMatchObject({ done: 2, total: 3, events: 1 });
    expect(doneCountOf(parts)).toBe(2);
    // „Erledigte anzeigen“ off: the lists lose the done ones, the count stays
    expect(doneCountOf(partsOf(items, TUE, MON, { showDone: false }))).toBe(1);
  });

  it('the strip: five points per day, three on the phone and where a day’s cell is too narrow for five', () => {
    expect(stripDotsMax(1124, false)).toBe(STRIP_DOTS_WIDE);
    expect(stripDotsMax(1124, true)).toBe(STRIP_DOTS_PHONE);
    // 768 px with the details beside (384): the day 384 wide, 28 px padding on both sides → 328 px for seven days
    expect(stripDotsMax(328, false)).toBe(STRIP_DOTS_PHONE);
    expect(stripDotsMax(500, false)).toBe(STRIP_DOTS_WIDE);
  });

  it('the short form of row 1: on the phone and where the day beside the details is narrower than 600 px', () => {
    expect(headTight(1440, false)).toBe(false);
    expect(headTight(820, false)).toBe(false);
    // beside the details (384): at the iPad upright the day is 436 px, at 768 px 384, at 1024 px 640
    expect(headTight(820 - 384, false)).toBe(true);
    expect(headTight(768 - 384, false)).toBe(true);
    expect(headTight(1024 - 384, false)).toBe(false);
    expect(headTight(HEAD_TIGHT_BELOW, false)).toBe(false);
    expect(headTight(1440, true)).toBe(true);
  });

  it('across: title, strip and ‹ › in one row only where seven days keep 40 px each (844 × 390 yes, 667 × 375 no)', () => {
    // 844 across: less the notch's safe areas (2 × 47) and the padding (2 × 16) = 718; title box about 200, nav 3 × 44 + 2
    expect(acrossFits(718, 200, 134)).toBe(true);
    // the iPhone SE across: 667 − 32 = 635
    expect(acrossFits(635, 200, 134)).toBe(false);
    expect(acrossFits(200 + 134 + 24 + 304, 200, 134)).toBe(true);
    expect(acrossFits(200 + 134 + 24 + 303, 200, 134)).toBe(false);
  });

  it('a day of the strip is read out with its date, today with „heute“', () => {
    expect(stripDayName(WED, TUE)).toBe('Mittwoch, 9. Dezember');
    expect(stripDayName(TUE, TUE)).toBe('Dienstag, 8. Dezember, heute');
  });
});

describe('the details beside the day (TP-E10)', () => {
  const widths = [768, 820, 1024, 1180, 1366, 1440, 1920];

  it('from 768 px always beside the day (never over it), below 768 px or 500 px high a page – as the board, not as the calendar', () => {
    for (const w of widths) expect(selectionPlacement('dayplan', w, 900), String(w)).toBe('inflow');
    expect(selectionPlacement('dayplan', BREAKPOINT_TABLET - 1, 900)).toBe('route');
    expect(selectionPlacement('dayplan', 844, 390)).toBe('route');
    // the calendar's rule is not borrowed (the prototype's `view: 'calendar'`): over the calendar from 768 to 1327 px
    expect(selectionPlacement('calendar', 1180, 820)).toBe('overlay');
    expect(selectionPlacement('board', 1180, 820)).toBe('inflow');
  });

  it('the day keeps at least 360 px beside the narrow and the wide stage at every width', () => {
    for (const w of widths) {
      for (const value of ['narrow', 'wide', 800] as const) {
        const { shown, beside } = panelWidthAt('dayplan', w, 900, w, value, w < 1366);
        if (shown.full) continue;
        expect(w - beside, `${w} ${value}`).toBeGreaterThanOrEqual(DAYPLAN_LEAST_AREA);
      }
    }
    expect(panelMaxFor('dayplan', 'inflow', 768, true)).toBe(768 - 360);
  });

  it('the one exception as on the board (E17): 768 to 1023 px „Leiste breiter“ fills the view; the day keeps the narrow stage’s room', () => {
    const r = panelWidthAt('dayplan', 820, 1180, 820, 'wide', true);
    expect(r.shown).toMatchObject({ full: true, width: 820, stage: 'wide' });
    expect(r.beside).toBe(384);
    expect(panelClassFor(820, 1180)).toBe('compact');
    expect(panelWidthAt('dayplan', 1440, 900, 1440, 'wide', false).shown).toMatchObject({ full: false, width: 480 });
    expect(panelWidthAt('dayplan', 1920, 1080, 1920, undefined, false).shown.width).toBe(432);
  });

  it('the edge snaps in 48-px steps between narrow and the most (as the calendar’s and the pinboard’s)', () => {
    const snaps = panelSnaps({ view: 'dayplan', cls: 'medium', windowWidth: 1440, maxWidth: panelMaxFor('dayplan', 'inflow', 1440, false) }).map((s) => s.width);
    expect(snaps[0]).toBe(384);
    expect(snaps.at(-1)).toBe(800);
    expect(snaps).toContain(480);
  });

  it('its side is the device’s choice, on the right by default; four flags of the device, the day plan’s own', () => {
    expect(isPanelSideView('dayplan')).toBe(true);
    expect(PANEL_SIDE_DEFAULTS.dayplan).toBe('right');
    expect(sideEdge('selection', 'dayplan')).toBe('right');
    expect(sideEdge('selection', 'dayplan', { dayplan: 'left' })).toBe('left');
    expect(panelSideFlag('dayplan')).toBe('view.panelSide.dayplan');
    expect(['compact', 'medium', 'large'].map((c) => panelWidthFlag('dayplan', c as 'compact'))).toEqual(['view.panelWidth.dayplan.compact', 'view.panelWidth.dayplan.medium', 'view.panelWidth.dayplan.large']);
    // the test switch knows the day plan by both names
    expect(panelSidesFrom({ tagesplan: 'links' })).toEqual({ dayplan: 'left' });
  });

  it('Einstellungen › Darstellung: „Details im Tagesplan“ only while the day plan is live (TP-E2)', () => {
    expect(PANEL_SIDE_SETTING.dayplan).toBe('Details im Tagesplan');
    expect(panelSideSettingViews(true)).toEqual(PANEL_SIDE_VIEWS);
    expect(panelSideSettingViews(false)).toEqual(['board', 'calendar', 'canvas']);
  });
});
