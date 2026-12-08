// Woche im Blick beim Ansichtswechsel (Paket r14-wo, Auftrag runde14-1.0.2-teil-a, Anf. 6 (b) und (e); Robin N224 zu Frage 10:
// „Ich würde es synken“; E5, K12). Wochenboard, Kalender und Handy-Board teilen eine Woche: die oberste Wochenzeile, die unter dem
// Kopf zu mehr als der Hälfte sichtbar ist (am Handy die gezeigte Woche, im Kalender die Woche des ersten gezeigten Tags). Eine
// andere Woche nimmt das Ziel an (Board: die Woche oben wie nach „Aktuelle KW“; Kalender: Tag, 3 Tage oder Woche bleiben, Beginn
// heute oder Montag; Handy: die Seite der Woche); bei gleicher Woche bleibt die Lage auf ±1 px (GF4). Pinnwand und Markdown
// haben keine Woche: ein Weg über sie behält die zuletzt gezeigte. Die Uhr steht auf Fr 9. Okt 2026 (KW 41, fixtures FIXED_NOW).
// Geprüft wird jeweils der erste Besuch (die Ansicht montiert in der übergebenen Woche) und der Wechsel zwischen montierten Ansichten.

import type { Page } from '@playwright/test';

import { ansicht, kalenderBlaettern } from './ansicht';
import { boxOf, expect, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
/** Fr 9. Okt 2026 liegt in KW 41; KW 44 beginnt Mo 26. Okt, KW 46 Mo 9. Nov, KW 39 Mo 21. Sep. */
const KW = { now: '2026-W41', plus3: '2026-W44', plus5: '2026-W46', minus2: '2026-W39' } as const;
const MONDAY = { [KW.plus3]: 'Mo 26', [KW.plus5]: 'Mo 9', [KW.minus2]: 'Mo 21' } as Record<string, string>;

async function nextFrames(page: Page, n: number): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let i = 0;
        const tick = () => (++i >= count ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    n,
  );
}

// ── Wochenboard (ab 768 px) ──

/**
 * The board's week in view as the user sees it (Anf. 1): the topmost row more than half visible below the column heads, measured
 * on the screen; with the scroll top of its area and the distance of that row's top from the heads' bottom edge.
 */
async function boardLage(page: Page): Promise<{ week: string | undefined; scrollTop: number; rowTop: number }> {
  return page.evaluate((scene) => {
    const rows = [...document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)];
    let area = rows[0]?.parentElement ?? null;
    while (area && !(area.scrollHeight > area.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
    if (!area) throw new Error('kein Scroll-Bereich des Boards');
    const head = document.querySelector<HTMLElement>(`${scene} [data-colhead]`);
    const top = head ? head.getBoundingClientRect().bottom : area.getBoundingClientRect().top;
    const bottom = area.getBoundingClientRect().top + area.clientHeight;
    const viewH = bottom - top;
    const sorted = rows.map((r) => ({ week: r.dataset.boardweek!, rect: r.getBoundingClientRect() })).sort((a, b) => a.rect.top - b.rect.top);
    for (const r of sorted) {
      const seen = Math.min(r.rect.bottom, bottom) - Math.max(r.rect.top, top);
      if (seen > Math.min(r.rect.height, viewH) / 2) return { week: r.week, scrollTop: area.scrollTop, rowTop: Math.round(r.rect.top - top) };
    }
    return { week: undefined, scrollTop: area.scrollTop, rowTop: 0 };
  }, SCENE);
}

/**
 * Scrolls the board until `week`'s row stands `extra` px above the heads' bottom edge (0: on top, as after „Aktuelle KW“). The rows
 * are windowed – a far row mounts only on the way – so it scrolls step by step until the row is there.
 */
async function boardAufWoche(page: Page, week: string, extra = 0): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const step = await page.evaluate(
      ([scene, week, extra]) => {
        const any = document.querySelector<HTMLElement>(`${scene} [data-boardweek]`);
        let area = any?.parentElement ?? null;
        while (area && !(area.scrollHeight > area.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
        if (!area) return 'warten';
        const head = document.querySelector<HTMLElement>(`${scene} [data-colhead]`);
        const top = head ? head.getBoundingClientRect().bottom : area.getBoundingClientRect().top;
        const row = document.querySelector<HTMLElement>(`${scene} [data-boardweek="${week}"]`);
        if (!row) {
          const shown = [...document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)].map((r) => r.dataset.boardweek!).sort();
          area.scrollTop += (shown[0] < week ? 1 : -1) * Math.round(area.clientHeight * 0.8);
          return 'weiter';
        }
        const delta = Math.round(row.getBoundingClientRect().top - top) + Number(extra);
        if (Math.abs(delta) <= 1) return 'da';
        area.scrollTop += delta;
        return 'weiter';
      },
      [SCENE, week, String(extra)] as const,
    );
    if (step === 'da') return;
    await nextFrames(page, 3);
  }
  throw new Error(`Board erreicht ${week} nicht`);
}

/** The board shows `week` on top, its row's top on the heads' bottom edge (±1 px). */
async function expectBoardOben(page: Page, week: string): Promise<void> {
  await expect.poll(async () => (await boardLage(page)).week, { message: `Board: ${week} im Blick` }).toBe(week);
  const l = await boardLage(page);
  expect(Math.abs(l.rowTop), `Board: ${week} steht oben (Abstand ${l.rowTop} px)`).toBeLessThanOrEqual(1);
}

// ── Kalender ──

/** The calendar's current page shows the day whose head reads `label` („Mo 26“) – the first day of the handed week. */
async function expectKalenderZeigt(page: Page, label: string): Promise<void> {
  await expect(page.locator(`${SCENE} [data-calpage="current"] [aria-label^="${label}"]`).filter({ visible: true }).first(), `Kalender zeigt ${label}`).toBeVisible();
}

// ── Handy-Board ──

/** The phone's board shows `week`: its page is the active one and stands in the pager (x ±1 px). */
async function expectHandyWoche(page: Page, week: string): Promise<void> {
  const pageLoc = page.locator(`${SCENE} [data-mpage="${week}"]`);
  await expect(pageLoc).toHaveCount(1);
  await expect(pageLoc).not.toHaveAttribute('aria-hidden', 'true');
  await expect.poll(async () => Math.round((await boxOf(pageLoc)).x), { message: `Handy-Board: Seite ${week} im Bild` }).toBe(0);
}

/** Vertical scroll of the phone board's page of `week` (set with `to`). */
async function handySeitenScroll(page: Page, week: string, to?: number): Promise<number> {
  return page.evaluate(
    ([scene, week, to]) => {
      const root = document.querySelector<HTMLElement>(`${scene} [data-mpage="${week}"]`);
      const area = [...(root?.querySelectorAll<HTMLElement>('*') ?? [])].find((e) => e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      if (!area) throw new Error('kein Scroll-Bereich der Seite');
      if (to !== null) area.scrollTop = to;
      return area.scrollTop;
    },
    [SCENE, week, to ?? null] as const,
  );
}

// ── Bild für Bild ──

type Probe = { kind: 'kalender'; label: string } | { kind: 'board'; week: string } | { kind: 'handy'; week: string };

/**
 * Records every frame from now on (requestAnimationFrame): which scene is shown and whether it shows the handed week – the calendar
 * its day in the pager's view, the board the week's row on the heads' bottom edge (±1 px), the phone its page at x 0 (±1 px).
 */
async function bilderAufnehmen(page: Page, probe: Probe): Promise<void> {
  await page.evaluate((probe) => {
    const w = window as unknown as { __wo?: { view: string | null; ok: boolean }[]; __woStop?: boolean };
    w.__wo = [];
    w.__woStop = false;
    const scene = '[data-tabscene="active"]';
    const inView = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.right > 1 && r.left < innerWidth - 1;
    };
    const tick = () => {
      if (w.__woStop) return;
      let ok = false;
      if (probe.kind === 'kalender') ok = [...document.querySelectorAll(`${scene} [data-calpage="current"] [aria-label^="${probe.label}"]`)].some(inView);
      else if (probe.kind === 'board') {
        const row = document.querySelector(`${scene} [data-boardweek="${probe.week}"]`);
        const head = document.querySelector(`${scene} [data-colhead]`);
        ok = !!row && !!head && Math.abs(row.getBoundingClientRect().top - head.getBoundingClientRect().bottom) <= 1;
      } else {
        const p = document.querySelector(`${scene} [data-mpage="${probe.week}"]`);
        ok = !!p && Math.abs(p.getBoundingClientRect().x) <= 1;
      }
      w.__wo!.push({ view: document.querySelector<HTMLElement>(scene)?.dataset.view ?? null, ok });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, probe);
}

/** Stops the record after a few more frames: every frame of the scene `view` showed the handed week (at least one such frame). */
async function expectAbErstemBild(page: Page, view: string, what: string): Promise<void> {
  await nextFrames(page, 6);
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __wo?: { view: string | null; ok: boolean }[]; __woStop?: boolean };
    w.__woStop = true;
    return w.__wo ?? [];
  });
  const mine = frames.filter((f) => f.view === view);
  expect(mine.length, `${what}: Bilder der Ansicht aufgenommen`).toBeGreaterThan(0);
  mine.forEach((f, i) => expect(f.ok, `${what}, Bild ${i}`).toBe(true));
}

async function folgewoche(page: Page, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await page.locator(SCENE).getByRole('button', { name: 'Folgewoche', exact: true }).tap();
}

test.describe('Woche im Blick beim Ansichtswechsel (r14-wo, Robin N224 Frage 10)', { tag: ['@desktop', '@ipad', '@navigation'] }, () => {
  test('Board auf KW+3 → Kalender zeigt KW+3 (erster Besuch und montiert); gleiche Woche: das Board steht auf ±1 px wie vorher', async ({ page }) => {
    await gotoReady(page, '/');
    await boardAufWoche(page, KW.plus3);
    await expectBoardOben(page, KW.plus3);

    // first visit of the calendar: it mounts in the week handed over
    await ansicht(page, 'Kalender');
    await expectKalenderZeigt(page, MONDAY[KW.plus3]);

    // the same week back: the board was not moved – also a place inside the week stays (here 40 px into KW+3)
    await ansicht(page, 'Wochenboard');
    await boardAufWoche(page, KW.plus3, 40);
    const vorher = await boardLage(page);
    await ansicht(page, 'Kalender');
    await expectKalenderZeigt(page, MONDAY[KW.plus3]);
    await ansicht(page, 'Wochenboard');
    await nextFrames(page, 5);
    const nachher = await boardLage(page);
    expect(nachher.week).toBe(KW.plus3);
    expect(Math.abs(nachher.scrollTop - vorher.scrollTop), 'gleiche Woche: Board-Scroll ±1 px').toBeLessThanOrEqual(1);

    // both mounted: the board two weeks further, the calendar follows – from its first frame, never a frame of the old week
    await boardAufWoche(page, KW.plus5);
    await bilderAufnehmen(page, { kind: 'kalender', label: MONDAY[KW.plus5] });
    await ansicht(page, 'Kalender');
    await expectAbErstemBild(page, 'calendar', 'Kalender auf KW+5');
    await expectKalenderZeigt(page, MONDAY[KW.plus5]);
  });

  test('Kalender auf KW−2 → Board hat KW−2 oben (erster Besuch und montiert)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await kalenderBlaettern(page, 'zurück');
    await kalenderBlaettern(page, 'zurück');
    await expectKalenderZeigt(page, MONDAY[KW.minus2]);

    // first visit of the board: it starts with the handed week on top instead of the current one
    await ansicht(page, 'Wochenboard');
    await expectBoardOben(page, KW.minus2);

    // both mounted: the board scrolled to the current week; the calendar there; back on KW−2 the board jumps on top again
    await boardAufWoche(page, KW.now, 60);
    await ansicht(page, 'Kalender');
    await expect(page.locator(`${SCENE} [data-calpage="current"] [aria-label^="Fr 9, heute"]`).filter({ visible: true }).first(), 'Kalender in der aktuellen Woche').toBeVisible();
    await kalenderBlaettern(page, 'zurück');
    await kalenderBlaettern(page, 'zurück');
    await expectKalenderZeigt(page, MONDAY[KW.minus2]);
    await bilderAufnehmen(page, { kind: 'board', week: KW.minus2 });
    await ansicht(page, 'Wochenboard');
    await expectAbErstemBild(page, 'board', 'Board mit KW−2 oben');
    await expectBoardOben(page, KW.minus2);
  });
});

// ── Jenseits der Board-Zeilen (Nachbesserung r14-wo, R14-WO-B1 und -B2) ──

/**
 * KW−55 (2025-W38, Mo 15. Sep 2025) liegt vor der ersten Zeile des Boards (52 Wochen zurück); KW+49 (2027-W37, Mo 13. Sep 2027) so
 * nah an seiner letzten (52 Wochen voraus), dass die leeren Wochen danach keine Ansicht füllen – der Scroll endete dort unter ihr.
 */
const WEIT = { minus55: '2025-W38', plus49: '2027-W37' } as const;
const WEIT_MONTAG = { [WEIT.minus55]: 'Mo 15', [WEIT.plus49]: 'Mo 13' } as Record<string, string>;

/** The calendar in its week view, paged `n` weeks from where it stands (keys: 7, then ← or →). */
async function kalenderWochen(page: Page, n: number): Promise<void> {
  await page.keyboard.press('7');
  await nextFrames(page, 6);
  for (let i = 0; i < Math.abs(n); i++) await page.keyboard.press(n > 0 ? 'ArrowRight' : 'ArrowLeft');
}

test.describe('Woche im Blick jenseits der Board-Zeilen (r14-wo, R14-WO-B1, R14-WO-B2)', { tag: ['@desktop', '@ipad', '@navigation'] }, () => {
  for (const [n, week] of [
    [-55, WEIT.minus55],
    [49, WEIT.plus49],
  ] as const) {
    for (const erst of [true, false]) {
      const kw = `KW${n > 0 ? '+' : '−'}${Math.abs(n)}`;
      test(`Kalender auf ${kw} → Board hat ${kw} oben ab dem ersten Bild (${erst ? 'erster Besuch' : 'montiert'}); zurück zeigt der Kalender ${kw}`, async ({ page }) => {
        await gotoReady(page, erst ? '/calendar' : '/');
        if (!erst) await ansicht(page, 'Kalender');
        await kalenderWochen(page, n);
        await expectKalenderZeigt(page, WEIT_MONTAG[week]);

        // the board widens its rows for the week in the switch's own step: the week on top from its first frame, never a blank area
        // or the old week (R14-WO-B1), and not held lower by the end of the rows (R14-WO-B2)
        await bilderAufnehmen(page, { kind: 'board', week });
        await ansicht(page, 'Wochenboard');
        await expectAbErstemBild(page, 'board', `Board mit ${kw} oben`);
        await expectBoardOben(page, week);
        // and it stays there (before, the reading anchor's frames of settling scrolled it back to the current week)
        await nextFrames(page, 30);
        await expectBoardOben(page, week);

        // back: the board's week in view is the handed one – the calendar has not moved (before: the current week, or 8 weeks back)
        await ansicht(page, 'Kalender');
        await expectKalenderZeigt(page, WEIT_MONTAG[week]);
      });
    }
  }
});

test.describe('Woche im Blick: der Weg über Pinnwand und Markdown (r14-wo, Anf. 3)', { tag: ['@desktop', '@navigation'] }, () => {
  test('Board auf KW+3 → Pinnwand → Kalender zeigt KW+3; ebenso über Markdown zurück ins Board', async ({ page }) => {
    await gotoReady(page, '/');
    await boardAufWoche(page, KW.plus3);
    await ansicht(page, 'Pinnwand');
    await ansicht(page, 'Kalender');
    await expectKalenderZeigt(page, MONDAY[KW.plus3]);

    // the calendar on KW+5, through the editor back to the board: the board has KW+5 on top
    await kalenderBlaettern(page, 'vor');
    await kalenderBlaettern(page, 'vor');
    await expectKalenderZeigt(page, MONDAY[KW.plus5]);
    await ansicht(page, 'Markdown');
    await ansicht(page, 'Wochenboard');
    await expectBoardOben(page, KW.plus5);
  });
});

test.describe('Woche im Blick am Handy (r14-wo, Robin N224 Frage 10)', { tag: ['@mobile', '@navigation'] }, () => {
  test('Handy-Board auf KW+3 → Kalender zeigt KW+3; Kalender auf KW−2 → Handy-Board zeigt KW−2; gleiche Woche: die Seite bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    await folgewoche(page, 3);
    await expectHandyWoche(page, KW.plus3);
    const vorher = await handySeitenScroll(page, KW.plus3, 120);

    await ansicht(page, 'Kalender');
    // day view: the handed week does not hold today – it begins on its Monday
    await expectKalenderZeigt(page, MONDAY[KW.plus3]);
    await ansicht(page, 'Wochenboard');
    await expectHandyWoche(page, KW.plus3);
    expect(Math.abs((await handySeitenScroll(page, KW.plus3)) - vorher), 'gleiche Woche: Seite ±1 px').toBeLessThanOrEqual(1);

    // the calendar to today (key T), then day by day back to Fr 25 Sep in KW−2 (the phone's head has no arrows: the keys page).
    // R14-KA1-B9 (E14: the phone starts with 3 days; L-78): the day view chosen first, so a step is one day
    await ansicht(page, 'Kalender');
    await page.locator(SCENE).getByRole('button', { name: 'Tag', exact: true }).tap();
    await expect(page.locator(SCENE).getByRole('button', { name: 'Tag', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('t');
    await expectKalenderZeigt(page, 'Fr 9, heute');
    for (let i = 0; i < 14; i++) await kalenderBlaettern(page, 'zurück');
    await expectKalenderZeigt(page, 'Fr 25');
    await bilderAufnehmen(page, { kind: 'handy', week: KW.minus2 });
    await ansicht(page, 'Wochenboard');
    await expectAbErstemBild(page, 'board', 'Handy-Board auf KW−2');
    await expectHandyWoche(page, KW.minus2);
  });

  test('Handy: Board auf KW+3 → Pinnwand → Kalender zeigt KW+3; ebenso über Markdown', async ({ page }) => {
    await gotoReady(page, '/');
    await folgewoche(page, 3);
    await expectHandyWoche(page, KW.plus3);
    await ansicht(page, 'Pinnwand');
    await ansicht(page, 'Kalender');
    await expectKalenderZeigt(page, MONDAY[KW.plus3]);

    await ansicht(page, 'Wochenboard');
    await folgewoche(page, 2);
    await expectHandyWoche(page, KW.plus5);
    await ansicht(page, 'Markdown');
    await ansicht(page, 'Kalender');
    await expectKalenderZeigt(page, MONDAY[KW.plus5]);
  });
});
