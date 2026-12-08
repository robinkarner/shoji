// Kalender blättern und Details (Runde 11c, Messung tests/perf/web-chrome-2026-10-16-r11b.json):
// (1) Jeder Druck zählt: ‹ ›, Pfeiltasten und Heute rechnen vom gewollten Anker in der gewollten Ansicht, nicht vom gerenderten –
//     5 × → endet immer auf KW 46, auch bei Einzeldrücken im Abstand von 30 ms und bei CPU ×4 (vorher KW 43–45); ein Ansichtswechsel
//     direkt vor dem Blättern rechnet schon mit der Schrittweite der neuen Ansicht.
// (2) Blättern ändert die Höhe des Rasters nicht: Ablage-Zeile in fester Zahl Reihen nach Fensterhöhe, Ganztägig-Zeile in fester
//     Höhe (core/layout/calendarChrome) – am iPad quer war der Tageskörper je Woche 352/360/408 px hoch.
// (3) Details in-flow gleiten auf und zu (Hülle mit Übergang, der Kalender rechnet mit der Zielbreite): kein Sprung der
//     Tagesspalten (vorher 147 → 98 px in einem Frame), in jedem Frame nur die eigene Woche im Raster.

import type { CDPSession, Locator, Page } from '@playwright/test';

import { centerOf, expect, gotoReady, onScreen, test, isTimingRun, timingBound, TIMING_TWINS } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;

/** KW-Titel im Kalenderkopf (steht im DOM vor dem KW-Label der Ablage). */
const kwTitle = (page: Page) => page.locator(SCENE).getByText(/^KW \d+$/).first();
const navButton = (page: Page, name: string) => page.locator(SCENE).getByRole('toolbar', { name: 'Navigation' }).getByRole('button', { name, exact: true });

async function throttle(page: Page, rate: number): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  return cdp;
}

/** 5 × → im Abstand `gap` (ab Beginn eines Drucks), dann muss KW 46 stehen und stehen bleiben; T zurück auf KW 41. */
async function fiveRightEndsOnKw46(page: Page, gap: number): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const t = Date.now();
    await page.keyboard.press('ArrowRight');
    const rest = gap - (Date.now() - t);
    if (i < 4 && rest > 0) await page.waitForTimeout(rest);
  }
  await expect(kwTitle(page)).toHaveText('KW 46', { timeout: 20_000 });
  // kein später Rücksprung (ein nachlaufender Render mit älterem Anker)
  await page.waitForTimeout(1200);
  await expect(kwTitle(page)).toHaveText('KW 46');
  await expect(page.locator(CUR).locator('[aria-label="Mo 9"]').first()).toBeVisible();
  await page.keyboard.press('t');
  await expect(kwTitle(page)).toHaveText('KW 41', { timeout: 20_000 });
  await page.waitForTimeout(600);
}

/** Runden aus [CPU-Drosselung, Abstand ms]: je Runde 5 × →, KW 46 prüfen, T. */
async function pagingRounds(page: Page, rounds: [number, number][]): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    // CPU ×4 only in the @timing twin (r12c2/p15-tempo, Anf. 8); the normal case runs the ×1 rounds
    for (const [rate, gap] of rounds.filter(([r]) => r === 1 || isTimingRun())) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      await fiveRightEndsOnKw46(page, gap);
    }
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  }
}

/** Senkrechter Scroll-Container des Tageskörpers. */
async function watchBodyHeight(page: Page): Promise<void> {
  await page.locator(CUR).last().evaluate((el) => {
    const w = window as unknown as { __bodyH: number[]; __bodyRO?: ResizeObserver };
    // ein Beobachter je Seite: der des vorigen Durchgangs schriebe sonst mit in die neue Liste (Höhenwechsel doppelt gezählt)
    w.__bodyRO?.disconnect();
    for (let n: HTMLElement | null = el as HTMLElement; n; n = n.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) {
        w.__bodyH = [];
        w.__bodyRO = new ResizeObserver((entries) => {
          for (const e of entries) w.__bodyH.push(Math.round(e.contentRect.height));
        });
        w.__bodyRO.observe(n);
        return;
      }
    }
    throw new Error('kein Scroll-Container des Tageskörpers');
  });
  // ResizeObserver meldet beim Anmelden einmal die aktuelle Höhe
  await page.waitForTimeout(150);
}
const bodyHeights = (page: Page) => page.evaluate(() => (window as unknown as { __bodyH: number[] }).__bodyH.slice());

/** Tage der sichtbaren Seite (Datumsleiste: „Do 5“, „Fr 9, heute“ → „Fr 9“). */
const currentDays = (page: Page) =>
  page
    .locator(CUR)
    .first()
    .evaluate((el) => Array.from(el.children).map((c) => (c.getAttribute('aria-label') ?? '').replace(/, heute$/, '')));

// ---------------------------------------------------------------------------------------------------------------------------
// (1) Kein verlorener Schritt
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Blättern: jeder Druck zählt (Desktop 1440 × 900)', { tag: ['@desktop', '@kalender'] }, () => {
  // vorher (Messung 11c, alter Stand): ×1 im 30-ms-Takt 0 von 3 Läufen auf KW 46, ×4 im 300-ms-Takt 1 von 3. Einzeldrücke
  // (repeat: false) – gehaltene Pfeile (repeat: true, gedrosselt auf CALENDAR_REPEAT_MS) prüft round11-kalender-tastatur.spec.ts
  for (const twin of TIMING_TWINS) test(twin.title('5 schnelle Einzeldrücke → im Abstand 30, 120 und 300 ms enden bei CPU ×1 und ×4 immer auf KW 46'), twin.details(), async ({ page }) => {
    test.setTimeout(240_000);
    await gotoReady(page, '/calendar');
    await expect(kwTitle(page)).toHaveText('KW 41');
    await pagingRounds(page, [
      [1, 30],
      [1, 30],
      [1, 120],
      [4, 30],
      [4, 120],
      [4, 300],
      [4, 30],
    ]);
  });

  for (const twin of TIMING_TWINS) test(twin.title('5 schnelle Klicks auf „Woche vor“ (CPU ×4) enden auf KW 46, 5 auf „Woche zurück“ wieder auf KW 41'), twin.details(), async ({ page }) => {
    test.setTimeout(120_000);
    await gotoReady(page, '/calendar');
    const next = await centerOf(navButton(page, 'Woche vor'));
    const prev = await centerOf(navButton(page, 'Woche zurück'));
    const cdp = await throttle(page, timingBound(4, 1));
    try {
      for (let i = 0; i < 5; i++) await page.mouse.click(next.x, next.y, { delay: 10 });
      await expect(kwTitle(page)).toHaveText('KW 46', { timeout: 20_000 });
      await page.waitForTimeout(1200);
      await expect(kwTitle(page)).toHaveText('KW 46');
      for (let i = 0; i < 5; i++) await page.mouse.click(prev.x, prev.y, { delay: 10 });
      await expect(kwTitle(page)).toHaveText('KW 41', { timeout: 20_000 });
      await page.waitForTimeout(1200);
      await expect(kwTitle(page)).toHaveText('KW 41');
    } finally {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    }
  });

  for (const twin of TIMING_TWINS) test(twin.title('Stundenraster: → → ← → T in schneller Folge rechnet jeden Schritt vom gewollten Anker'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
    await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
    const cdp = await throttle(page, timingBound(4, 1));
    try {
      for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowRight']) await page.keyboard.press(key);
      await expect(kwTitle(page)).toHaveText('KW 43', { timeout: 20_000 });
      await page.keyboard.press('t');
      await page.keyboard.press('ArrowLeft');
      await expect(kwTitle(page)).toHaveText('KW 40', { timeout: 20_000 });
      await page.waitForTimeout(1200);
      await expect(kwTitle(page)).toHaveText('KW 40');
    } finally {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    }
  });

  // vorher (Prüfung 11c): ohne Pause endete die Folge auf „Mo 9|Di 10|Mi 11“ bzw. „Fr 13|Sa 14|So 15“ – die Schritte nach dem
  // Wechsel rechneten noch mit 7 Tagen, solange die Transition der neuen Ansicht offen war
  for (const twin of TIMING_TWINS) test(twin.title('→ → → 3 Tage → → ohne Pause endet wie mit ruhigem Abstand auf Do 5 | Fr 6 | Sa 7 (Taste 3 und Klick, CPU ×1 und ×4)'), twin.details(), async ({ page }) => {
    test.setTimeout(180_000);
    await gotoReady(page, '/calendar');
    const view3 = await centerOf(page.locator(SCENE).getByRole('button', { name: '3 Tage', exact: true }));
    const cdp = await page.context().newCDPSession(page);
    try {
      for (const [rate, via] of [
        [1, 'Taste'],
        [1, 'Klick'],
        [4, 'Taste'],
        [4, 'Klick'],
      ] as const) {
        if (rate !== 1 && !isTimingRun()) continue;
        await cdp.send('Emulation.setCPUThrottlingRate', { rate });
        for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
        if (via === 'Taste') await page.keyboard.press('3');
        else await page.mouse.click(view3.x, view3.y);
        for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight');
        await expect.poll(() => currentDays(page), { timeout: 20_000, message: `×${rate} ${via}` }).toEqual(['Do 5', 'Fr 6', 'Sa 7']);
        // kein später Rücksprung, die Spur steht auf der Seite des Ankers (sichtbar, nicht nur montiert)
        await page.waitForTimeout(1200);
        expect(await currentDays(page), `×${rate} ${via}`).toEqual(['Do 5', 'Fr 6', 'Sa 7']);
        await expect(page.locator(CUR).first().locator('[aria-label="Do 5"]')).toBeInViewport();
        // zurück: Woche, heute
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        await page.keyboard.press('7');
        await expect(page.locator(SCENE).getByRole('button', { name: 'Woche', exact: true })).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.press('t');
        await expect(kwTitle(page)).toHaveText('KW 41', { timeout: 20_000 });
        await page.waitForTimeout(800);
      }
    } finally {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// (1) + (2) iPad quer: jeder Druck zählt, das Raster behält seine Höhe
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Blättern am iPad quer 1180 × 820 (Touch)', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  // vorher (Messung 11c, alter Stand): ×1 im 30- und 120-ms-Takt 0 von 3 Läufen auf KW 46, ×4 im 300-ms-Takt 0 von 3
  for (const twin of TIMING_TWINS) test(twin.title('5 × → im Abstand 30, 120 und 300 ms endet bei CPU ×1 und ×4 auf KW 46'), twin.details(), async ({ page }) => {
    test.setTimeout(240_000);
    await gotoReady(page, '/calendar');
    await pagingRounds(page, [
      [1, 30],
      [1, 120],
      [4, 30],
      [4, 120],
      [4, 300],
    ]);
  });

  test('Blättern über zehn Wochen (Zeitbereiche und Stunden): der Tageskörper behält seine Höhe, die Ablage steht daneben', async ({ page }) => {
    test.setTimeout(120_000);
    await gotoReady(page, '/calendar');
    // r14-ka2 (E15, L-78): am iPad quer steht die Ablage daneben (jeder Tag behält 127 px) – keine Zeile oben, die mit den Chips
    // der Woche wachsen könnte. Überholt: „Ablage-Zeile oben (keine Seitenleiste unter 1280 px), eine Reihe Chips“
    await expect(page.locator(`${SCENE} [data-calside="open"]`)).toHaveCount(1);
    await expect(page.locator(`${SCENE} [data-caltray="open"], ${SCENE} [data-caltray="closed"]`)).toHaveCount(0);
    for (const mode of ['zb', 'std'] as const) {
      if (mode === 'std') {
        await page.getByRole('button', { name: 'Stunden anzeigen' }).first().tap();
        await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
        await page.waitForTimeout(600);
      }
      await watchBodyHeight(page);
      const before = await bodyHeights(page);
      // hin über Wochen mit 0 bis 3+ Ablage-Chips und unterschiedlich vielen ganztägigen Elementen, dann zurück
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(350);
      }
      await expect(kwTitle(page)).toHaveText('KW 46');
      for (let i = 0; i < 10; i++) {
        await page.keyboard.press('ArrowLeft');
        await page.waitForTimeout(350);
      }
      await expect(kwTitle(page)).toHaveText('KW 36');
      await page.waitForTimeout(600);
      const after = await bodyHeights(page);
      expect(after.slice(before.length), `${mode}: Höhenwechsel des Tageskörpers beim Blättern`).toEqual([]);
      await page.keyboard.press('t');
      await expect(kwTitle(page)).toHaveText('KW 41');
      await page.waitForTimeout(600);
    }
  });
});

// r14-ka2 (E15, L-78): the window rule (1280 px and 1.45 : 1) is gone – at 1440 × 1000 the tray stands beside as everywhere its
// days keep 110 px; paging never changes the body's height. Überholt: „höchstens drei Reihen Chips“ der Ablage-Zeile
test.describe('Ablage daneben, Körperhöhe beim Blättern fest (Desktop 1440 × 1000, Seitenverhältnis unter 1,45 : 1)', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ viewport: { width: 1440, height: 1000 } });

  test('die Ablage steht daneben, Blättern ändert die Körperhöhe nicht', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(page.locator(`${SCENE} [data-calside="open"]`)).toHaveCount(1);
    await watchBodyHeight(page);
    const before = await bodyHeights(page);
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(300);
    }
    await expect(kwTitle(page)).toHaveText('KW 37');
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('ArrowRight');
      await expect(kwTitle(page)).toHaveText(`KW ${38 + i}`);
    }
    await expect(kwTitle(page)).toHaveText('KW 45');
    await page.waitForTimeout(500);
    expect((await bodyHeights(page)).slice(before.length)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// (3) Details gleiten auf und zu
// ---------------------------------------------------------------------------------------------------------------------------

interface DetailFrame {
  t: number;
  /** Breite der ersten Tagesspalte der sichtbaren Seite (Körper). */
  col: number;
  /** Breite der Hülle der Details. */
  details: number;
  /** Punkte im Raster bzw. in der Datumsleiste, an denen eine fremde Seite zu sehen war. */
  foreign: string[];
}

/** Je Frame während `action` und `ms` danach: Spaltenbreite, Breite der Details-Hülle und fremde Seiten im Bild. */
async function recordDetailFrames(page: Page, action: () => Promise<void>, ms = 1000): Promise<DetailFrame[]> {
  await page.evaluate(() => {
    const w = window as unknown as { __df: DetailFrame[]; __dfOn: boolean };
    w.__df = [];
    w.__dfOn = true;
    const t0 = performance.now();
    const tick = () => {
      if (!w.__dfOn) return;
      const scene = document.querySelector('[data-tabscene="active"]');
      const curs = scene ? Array.from(scene.querySelectorAll('[data-calpage="current"]')) : [];
      const foreign: string[] = [];
      let col = 0;
      curs.forEach((cur, idx) => {
        const clip = cur.parentElement!.parentElement!.getBoundingClientRect();
        // eine fremde Seite, deren Rechteck in den Ausschnitt ragt
        for (const pg of Array.from(cur.parentElement!.children)) {
          if (pg === cur) continue;
          const r = pg.getBoundingClientRect();
          if (Math.min(r.right, clip.right) - Math.max(r.left, clip.left) > 0.5) foreign.push(`Spur ${idx}: Seite ragt ${Math.round(Math.min(r.right, clip.right) - Math.max(r.left, clip.left))} px herein`);
        }
        // was an Punkten nahe den Rändern wirklich zu sehen ist
        const top = Math.max(clip.top, 0);
        const bottom = Math.min(clip.bottom, innerHeight);
        for (const fy of [0.15, 0.5, 0.85]) {
          const y = top + (bottom - top) * fy;
          for (const x of [clip.left + 3, clip.left + clip.width * 0.3, clip.right - 4]) {
            const page = document.elementFromPoint(x, y)?.closest('[data-calpage]');
            if (page && page.getAttribute('data-calpage') !== 'current') foreign.push(`Spur ${idx}: ${Math.round(x)},${Math.round(y)}`);
          }
        }
        if (idx === curs.length - 1) col = cur.children[0]?.getBoundingClientRect().width ?? 0;
      });
      // r12s/p08: the details hull is the shared building block (DetailsSide, `data-side="details"`)
      const details = scene?.querySelector('[data-side="details"]')?.getBoundingClientRect().width ?? -1;
      w.__df.push({ t: Math.round(performance.now() - t0), col: Math.round(col * 10) / 10, details: Math.round(details), foreign });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await action();
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const w = window as unknown as { __df: DetailFrame[]; __dfOn: boolean };
    w.__dfOn = false;
    return w.__df;
  });
}

/** Größter Sprung der Spaltenbreite zwischen zwei Frames. */
function maxStep(frames: DetailFrame[]): number {
  let max = 0;
  for (let i = 1; i < frames.length; i++) max = Math.max(max, Math.abs(frames[i].col - frames[i - 1].col));
  return max;
}

function checkGlide(name: string, frames: DetailFrame[], from: number, to: number): void {
  expect(frames.length, `${name}: Frames`).toBeGreaterThan(timingBound(20, 2));
  expect(frames.filter((f) => f.foreign.length).slice(0, 3), `${name}: fremde Woche im Bild`).toEqual([]);
  // stetig: kein Frame springt um mehr als die Hälfte der Gesamtänderung (vorher 49 px bei 21 px Gesamtweg: 147 → 98 → 126);
  // die Hälfte lässt Platz für einen ausgelassenen Frame mitten im Gleiten. The step per frame depends on the load (the whole
  // suite skipped frames: 24.8 of 49.4 px) – half holds in the @timing twin (fixtures.ts); the normal case checks the glide by
  // the intermediate widths below
  const total = Math.abs(to - from);
  expect(maxStep(frames), `${name}: größter Sprung der Tagesspalte (${frames.map((f) => f.col).join(' ')})`).toBeLessThanOrEqual(timingBound(Math.max(6, total / 2), total));
  // die Spalte bleibt zwischen Start- und Zielbreite (kein Umweg über eine fremde Breite)
  const lo = Math.min(from, to) - 1.5;
  const hi = Math.max(from, to) + 1.5;
  expect(frames.filter((f) => f.col < lo || f.col > hi).slice(0, 3), `${name}: Spaltenbreite außerhalb ${from}–${to}`).toEqual([]);
  // die Details-Hülle gleitet (Zwischenbreiten), statt in einem Frame da zu sein
  const widths = new Set(frames.map((f) => f.details));
  expect(widths.size, `${name}: Zwischenbreiten der Details-Hülle`).toBeGreaterThan(timingBound(4, 2));
}

/** Ein Block der sichtbaren Seite, ganz im Bild und links der künftigen Details; im Stundenraster scrollt der Körper bis einer kommt. */
async function someBlock(page: Page): Promise<Locator> {
  for (let i = 0; ; i++) {
    try {
      return await onScreen(page.locator(CUR).locator('[data-itemid][data-calhover]'), { inset: { top: 260, bottom: 40, right: 420 } });
    } catch (e) {
      if (i >= 6) throw e;
      await page.locator(CUR).last().evaluate((el) => {
        for (let n: HTMLElement | null = el as HTMLElement; n; n = n.parentElement) {
          if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) {
            n.scrollTop += 240;
            return;
          }
        }
      });
      await page.waitForTimeout(300);
    }
  }
}

/**
 * r13-u2 (U-E7, Robin N069): in the calendar a click opens the block's detail card, the panel opens on the key I (or „Details“ in
 * the card). These cases follow the panel – the way to it changed, what they check did not.
 */
async function openPanel(page: Page, block: Locator): Promise<void> {
  await block.click();
  await expect(page.locator('[data-tabscene="active"] [data-detailcard]')).toHaveCount(1);
  // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
  await page.keyboard.press('Escape');
  await page.keyboard.press('i');
}

const firstColumnWidth = (page: Page) => page.locator(CUR).last().evaluate((el) => Math.round(el.children[0].getBoundingClientRect().width * 10) / 10);

// r14-ka2 (E15 with the strip of E12, L-78): at 1440 the bar keeps 115 px a day beside the details and stays – the cases of a bar
// crowded out by the details run at 1366 × 900 (details 328 px: 107.6 px a day beside the bar). Überholt: „Desktop 1440 × 900“
test.describe('Details auf und zu (Desktop 1366 × 900)', { tag: ['@desktop', '@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1366, height: 900 } });
  // r12s/p08 requirement 8 (Nachbesserung P08-B9): the tray bar is open or none – beside the details it glides shut (0 px) while
  // the details hull glides open, both with the one duration and curve; the day columns glide without a jump
  for (const twin of TIMING_TWINS) test(twin.title('Zeitbereiche: Leiste offen ↔ zu gleitet mit den Details – kein Sprung, keine fremde Woche'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    const wide = await firstColumnWidth(page);
    const block = await someBlock(page);
    const open = await recordDetailFrames(page, () => openPanel(page, block), 1200);
    await expect(page.locator('[data-calside="closed"]')).toHaveCount(1);
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    const narrow = await firstColumnWidth(page);
    expect(narrow).toBeGreaterThanOrEqual(110);
    // r12s/p08: the details open with the click (no 380-ms delay any more), the column glides at once
    checkGlide('Details öffnen', open, wide, narrow);
    const close = await recordDetailFrames(page, () => page.keyboard.press('Escape'), 1000);
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    checkGlide('Details schließen', close, narrow, wide);
    expect(await firstColumnWidth(page)).toBeCloseTo(wide, 0);
  });

  // r12s/p08 (Nachbesserung P08-B9; P08-B15): beside the details the tray stands in the calendar's head (the tray button with
  // its count); the button opens the row above the grid – the details stay, the column width does not change (before: a forced
  // rail whose button „Ablage ausklappen (Details schließen)“ closed the details)
  // r14-ka2 (E15, L-78): the button opens the drawer over the grid. Überholt: „öffnet die Zeile oben“
  test('Zeitbereiche: „Ablage ausklappen“ neben den Details öffnet die Schublade, die Details bleiben, die Spalten behalten ihre Breite', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await openPanel(page, await someBlock(page));
    await expect(page.locator('[data-calside="closed"]')).toHaveCount(1);
    await expect(page.locator('[data-caltray="head"]')).toHaveCount(1);
    await page.waitForTimeout(600);
    const before = await firstColumnWidth(page);
    await page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).click();
    await expect(page.locator('[data-caldrawer="open"]')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(1);
    await page.waitForTimeout(400);
    expect(await firstColumnWidth(page)).toBeCloseTo(before, 0);
    expect(await firstColumnWidth(page)).toBeGreaterThanOrEqual(110);
  });

  // `fixme` until r12s/p08 (2026-10-16): the first frame when opening jumped 25–37 px (≈ 25 allowed), because the calendar computed
  // the relayout synchronously in the commit of the width change. Now the width comes from the shared building block (useSidePanel:
  // content first, the width one painted frame later, L-28) – the day columns glide steadily; the details on the right since
  // r13-g6 (Robin N083/V408; on the left until then) – what is checked here does not depend on the side.
  // r13-gk5 (K3): one axis for both views from 768 px – beside the details the hour grid, like Zeitbereiche, gives up the bar (the
  // tray in the head; every day ≥ 110 px). Überholt durch N195: „die Leiste bleibt offen“ (the 56-px hour axis left room for it)
  for (const twin of TIMING_TWINS) test(twin.title('Stundenraster: Details auf und zu gleiten, die Ablage geht wie in Zeitbereiche in den Kopf'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
    await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
    await page.waitForTimeout(500);
    const wide = await firstColumnWidth(page);
    const block = await someBlock(page);
    const open = await recordDetailFrames(page, () => openPanel(page, block), 1200);
    await expect(page.locator('[data-calside="open"]')).toHaveCount(0);
    const narrow = await firstColumnWidth(page);
    checkGlide('Details öffnen', open, wide, narrow);
    const close = await recordDetailFrames(page, () => page.keyboard.press('Escape'), 1000);
    checkGlide('Details schließen', close, narrow, wide);
    // geschlossen: die Hülle ist leer und 0 px breit
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'closed');
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(0);
  });
});
