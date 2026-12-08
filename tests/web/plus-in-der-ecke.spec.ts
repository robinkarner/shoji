// Paket r14-gf7 – das Wochenboard vor dem Kalender, das „+“ in der Ecke (Robin N214-9 „Wochenboard und Kalender tauschen bitte im
// Menü oben“; N215-6 „es ist, glaube ich, eher das größte Problem, dass es nicht ganz unten in der Ecke ist“ – wie bei Google, in
// jedem Format; Auftrag runde14-1.0.1 Paket GF7, E5; Systemanalyse F-6). Geprüft im Browser:
// - die Reihenfolge der Ansichten wörtlich (nicht aus VIEW_KEYS abgeleitet): die Reiter bei 1440 (Stufe 1) und 1024 (seit r14-ze
//   Stufe 4) mit der Maus, am iPad hoch (Stufe 6) und quer (seit r14-ze Stufe 1), im Umschalter des Handys – seit r14-ro Kalender ·
//   Wochenboard · Tagesplan · Pinnwand · Markdown (Robin N262 „Tagesplan und Kalender tauschen, das ist logischer … Kalender will
//   man dennoch eher links haben“; überholt: N214-9's Tagesplan · Wochenboard · Kalender; der Name seit r14-ze, N315). Nacharbeit
//   Los 1.1-M (L-78 with r14-ph, ME20, ADR 0025): „Fotos“ the sixth view at the end; the stages since r14-ph: 1440 stage 1,
//   1024 stage 7, the iPad upright stage 8 (only the chosen name), across stage 3;
// - das schwebende Paar in der Ecke: das „+“ 16 px vom rechten und vom unteren Rand (Materials Abstand; Chrome hat keine sichere
//   Zone, die nativen Fälle mit Home-Indikator prüft tests/components/CreateFab.test.tsx), „Termin“ 12 px links daneben, beide volle
//   Touch-Ziele, frei an ihrer Mitte – am Touch-Board (iPad hoch und quer), am Handy-Board (390, 360), im Kalender am Touch (iPad,
//   Handy) und unter 768 px auch mit der Maus (600; vorher ohne „+“: F-6);
// - mit der Maus ab 768 px hat der Kalender seine Knöpfe im Kopf und kein Paar. Dass die letzte Zeile frei über das Paar scrollt
//   (fabScrollReserve), prüfen r13-u0 (iPad) und r13-g12 (Handy, iPhone quer).
// Nachbesserung (Prüfung 1 R14-GF7-B1, Gestaltung R14-GF7-G1 und G2; grobes Kriterium „… in der Ecke, ohne etwas zu verdecken“):
// - im Kalender bleibt nichts unter dem Paar: ans Ende gescrollt liegt dort nichts mehr – bei 1180 und 820 Touch, 390, 360 und 600
//   mit der Maus; Sammelrunde Los 1.0.1 (R14-GF7-B4): „Zeitbereiche“ füllen die ganze Höhe wie vor der Nachbesserung, nur der Platz
//   des Paares (88 px) kommt im Bildlauf dazu, wie im Board und bei Google; „Stunden“ scrollen bis 24:00 frei über das Paar;
// - mit echten Bildlaufleisten (L-94) steht das Paar in Wochenboard und Kalender an derselben Stelle (16 px neben der Leiste) und
//   neben den offenen Details 16 px von deren Kante: plus-neben-der-leiste.spec.ts (eigener Browser ohne --hide-scrollbars).

import type { Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
/** Robin N262 (überholt N214-9): the order of the views, word for word; r14-ph (Robin N314): „Fotos“ at the end. */
const ORDER = ['Kalender', 'Wochenboard', 'Tagesplan', 'Pinnwand', 'Markdown', 'Fotos'];
/** Material's margin of the floating button (core/layout/fabCorner FAB_MARGIN). */
const MARGIN = 16;

const tabNames = (page: Page) => page.locator(`${SCENE} [role="tablist"] [role="tab"]`).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
const fabTask = (page: Page): Locator => page.locator(`${SCENE} [data-createfab="task"] [role="button"]`);
const fabEvent = (page: Page): Locator => page.locator(`${SCENE} [data-createfab="event"] [role="button"]`);

/**
 * The pair in the corner: the „+“ MARGIN px from the right and the bottom edge, „Termin“ 12 px left of it, both whole targets.
 * r14-al1 (E48, L-78 mit N214-12/N283): board and phone board have one „+“ at the same place (`pair` false: no „Termin“);
 * r14-al2 (E51, E48; L-78 mit N214-12): the calendar too – no host draws the pair any more, the default is the one „+“.
 */
async function expectInCorner(page: Page, what: string, pair = false): Promise<void> {
  const vp = page.viewportSize()!;
  await expect(fabTask(page), `${what}: das „+“`).toBeVisible();
  // the pair glides beside an overlay (transition) – read until it stands
  await expect
    .poll(
      async () => {
        const b = await boxOf(fabTask(page));
        return [Math.round((vp.width - (b.x + b.width)) * 2) / 2, Math.round((vp.height - (b.y + b.height)) * 2) / 2];
      },
      { message: `${what}: das „+“ ${MARGIN} px vom rechten und unteren Rand` },
    )
    .toEqual([MARGIN, MARGIN]);
  const t = await boxOf(fabTask(page));
  expect([t.width, t.height], `${what}: das „+“ 56 px`).toEqual([56, 56]);
  if (!pair) {
    await expect(fabEvent(page), `${what}: ein „+“, kein „Termin“ daneben`).toHaveCount(0);
    await expectTouchZiel(fabTask(page), 44, { name: `${what}: „+“` });
    return;
  }
  const e = await boxOf(fabEvent(page));
  expect(Math.abs(t.x - (e.x + e.width) - 12), `${what}: „Termin“ 12 px links daneben`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(t.y + t.height / 2 - (e.y + e.height / 2)), `${what}: auf einer Mittellinie`).toBeLessThanOrEqual(0.5);
  // whole targets, free at their middle: nothing of the view lies over them
  await expectTouchZiel(fabTask(page), 44, { name: `${what}: „+“` });
  await expectTouchZiel(fabEvent(page), 44, { name: `${what}: „Termin“` });
}

/** The board's room above the pair (core/layout/addReveal FAB_AIR): the calendar's grid ends this far above it. */
const AIR = 16;
/** The pair's room below the grid in Chrome (no safe area): its foot, its size and AIR (core/layout/addReveal fabScrollReserve). */
const ROOM = MARGIN + 56 + AIR;

/**
 * R14-GF7-B1/G1: under the calendar's pair lies nothing once the body is scrolled to its end – the pair hidden, every point of a
 * 4-px grid over both buttons hits no block, button, check box, day area (`data-calfree`) or text; the day areas end AIR px above
 * the pair. `end` false („Zeitbereiche“, R14-GF7-B4): the bands fill the whole body, only the pair's room scrolls (ROOM px) – the
 * grid lost no height to it; then scrolled to the end as well.
 */
async function expectNothingUnderPair(page: Page, what: string, end = false): Promise<void> {
  await expect(fabTask(page), `${what}: das „+“`).toBeVisible();
  // the day body: the scroll area with the current page's day areas (the all-day row has its own, outside it); scrolled to its end
  // until it stays there (switching to „Stunden“ scrolls to 07:00 once more after 30 ms)
  const left = () =>
    page.evaluate(
      async ({ scene, end }) => {
        const area = [...document.querySelectorAll<HTMLElement>(`${scene} [data-scrollarea]`)].find((a) => a.querySelector('[data-calpage="current"] [data-calfree]'));
        if (!area) return { scrolls: -1, left: -1 };
        area.scrollTop = area.scrollHeight;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise((r) => setTimeout(r, 150));
        return { scrolls: area.scrollHeight - area.clientHeight, left: area.scrollHeight - area.clientHeight - area.scrollTop };
      },
      { scene: SCENE, end },
    );
  const body = await left();
  expect(body.scrolls, `${what}: der Tageskörper`).toBeGreaterThanOrEqual(0);
  if (!end) expect(Math.abs(body.scrolls - ROOM), `${what}: „Zeitbereiche“ füllen die Höhe, nur der Platz des Paares scrollt (R14-GF7-B4)`).toBeLessThanOrEqual(1);
  await expect.poll(async () => (await left()).left, { message: `${what}: am Ende des Tageskörpers` }).toBeLessThanOrEqual(1);
  const r = await page.evaluate((scene) => {
    const pair = document.querySelector(`${scene} [data-createfab="pair"]`) as HTMLElement;
    const buttons = [...pair.querySelectorAll('[role="button"]')].map((b) => b.getBoundingClientRect());
    const top = Math.min(...buttons.map((b) => b.top));
    const area = [...document.querySelectorAll(`${scene} [data-scrollarea]`)].find((a) => a.querySelector('[data-calpage="current"] [data-calfree]'));
    const days = [...(area?.querySelectorAll('[data-calpage="current"] [data-calfree]') ?? [])].map((e) => e.getBoundingClientRect()).filter((b) => b.height > 0 && b.width > 0);
    const daysBottom = Math.max(...days.map((b) => b.bottom));
    const under = new Set<string>();
    pair.style.visibility = 'hidden';
    for (const b of buttons) {
      for (let x = b.left + 2; x < b.right - 1; x += 4) {
        for (let y = b.top + 2; y < b.bottom - 1; y += 4) {
          const el = document.elementFromPoint(x, y);
          if (!el) continue;
          const hit = el.closest('[data-itemid], [role="button"], [role="checkbox"], [data-calfree]');
          if (hit) under.add(hit.getAttribute('aria-label') ?? hit.getAttribute('data-itemid') ?? 'Tagesfläche');
          else if (el.childElementCount === 0 && (el.textContent ?? '').trim()) under.add(`Text „${(el.textContent ?? '').trim()}“`);
        }
      }
    }
    pair.style.visibility = '';
    return { top, daysBottom, days: days.length, under: [...under] };
  }, SCENE);
  expect(r.days, `${what}: Tagesflächen im Bild`).toBeGreaterThan(0);
  expect(r.under, `${what}: unter dem Paar liegt nichts`).toEqual([]);
  expect(r.daysBottom, `${what}: die Tage enden ${AIR} px über dem Paar`).toBeLessThanOrEqual(r.top - AIR + 0.5);
}

test.describe('Reihenfolge der Ansichten mit der Maus (N214-9)', { tag: ['@desktop', '@kopfzeile'] }, () => {
  test('1440 (Stufe 1) und 1024 (Stufe 7): Kalender · Wochenboard · Tagesplan · Pinnwand · Markdown · Fotos, in jeder Ansicht', async ({ page }) => {
    await gotoReady(page, '/');
    expect(await tabNames(page), '1440 Wochenboard').toEqual(ORDER);
    await page.getByRole('tab', { name: 'Kalender', exact: true }).click();
    await expect(page.locator(`${SCENE}[data-view="calendar"]`)).toHaveCount(1);
    expect(await tabNames(page), '1440 Kalender').toEqual(ORDER);
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect.poll(() => tabNames(page), { message: '1024 Kalender' }).toEqual(ORDER);
    await page.getByRole('tab', { name: 'Wochenboard', exact: true }).click();
    await expect(page.locator(`${SCENE}[data-view="board"]`)).toHaveCount(1);
    expect(await tabNames(page), '1024 Wochenboard').toEqual(ORDER);
  });

  test('mit der Maus ab 768 px: der Kalender legt über seinen Kopf an, kein schwebendes Paar', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(page.locator(`${SCENE} [data-calhead]`).getByRole('button', { name: 'Aufgabe anlegen', exact: true })).toBeVisible();
    await expect(page.locator(`${SCENE} [data-createfab="pair"]`)).toHaveCount(0);
  });
});

test.describe('Kalender unter 768 px mit der Maus (F-6)', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ viewport: { width: 600, height: 900 } });

  // r14-al2 (E48, E51; L-78 mit N214-12): the one „+“ with the sheet „Neu“ instead of the pair – „Termin“ in the sheet creates
  test('600 px: das „+“ steht in der Ecke wie am Handy-Board und legt über „Neu“ an', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expectInCorner(page, 'Kalender 600 Maus');
    await fabTask(page).click();
    await page.getByRole('dialog', { name: 'Neu' }).locator('[data-newkind="event"]').click();
    await expect(page).toHaveURL(/\/item\//);
  });

  test('600 px: das Handy-Board mit der Maus hat das „+“ in derselben Ecke (r14-al1: eins statt des Paars)', async ({ page }) => {
    await gotoReady(page, '/');
    await expectInCorner(page, 'Wochenboard 600 Maus', false);
  });

  test('600 px: im Kalender bleibt nichts unter dem Paar – Zeitbereiche in voller Höhe, Stunden bis 24:00 frei (R14-GF7-B1, B4)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await kalenderModus(page, 'Zeitbereiche');
    await expectNothingUnderPair(page, 'Kalender 600 Maus, Zeitbereiche');
    await kalenderModus(page, 'Stunden');
    await expectNothingUnderPair(page, 'Kalender 600 Maus, Stunden am Ende', true);
  });
});

test.describe('iPad hoch (Touch 820)', { tag: ['@ipad', '@kopfzeile'] }, () => {
  test('Reihenfolge in Stufe 8 und das „+“ in der Ecke, im Wochenboard und im Kalender', async ({ page }) => {
    await gotoReady(page, '/');
    expect(await tabNames(page), '820 Wochenboard').toEqual(ORDER);
    // stage 8 (before r14-ph 6): only the chosen view says its name – readable at the touch
    await expectLesbar(page.locator(`${SCENE} [role="tab"][aria-selected="true"]`).getByText('Wochenboard', { exact: true }), { name: '820: Reiter Wochenboard' });
    await expectInCorner(page, 'Wochenboard 820', false);
    await page.getByRole('tab', { name: 'Kalender', exact: true }).tap();
    await expect(page.locator(`${SCENE}[data-view="calendar"]`)).toHaveCount(1);
    expect(await tabNames(page), '820 Kalender').toEqual(ORDER);
    await expectInCorner(page, 'Kalender 820');
  });

  test('820 und 1180 Touch: im Kalender bleibt nichts unter dem Paar – Zeitbereiche in voller Höhe, Stunden bis 24:00 frei (R14-GF7-B1, B4)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await kalenderModus(page, 'Zeitbereiche');
    await expectNothingUnderPair(page, 'Kalender 820, Zeitbereiche');
    await page.setViewportSize({ width: 1180, height: 820 });
    await expectInCorner(page, 'Kalender 1180');
    await expectNothingUnderPair(page, 'Kalender 1180, Zeitbereiche');
    await kalenderModus(page, 'Stunden');
    await expectNothingUnderPair(page, 'Kalender 1180, Stunden am Ende', true);
  });
});

test.describe('iPad quer (Touch 1180)', { tag: ['@ipad', '@kopfzeile'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('Reihenfolge in Stufe 3 und das „+“ in der Ecke', async ({ page }) => {
    await gotoReady(page, '/');
    expect(await tabNames(page)).toEqual(ORDER);
    await expectInCorner(page, 'Wochenboard 1180', false);
  });
});

test.describe('Handy (Touch 390)', { tag: ['@mobile', '@kopfzeile'] }, () => {
  test('der Umschalter zeigt Kalender · Wochenboard · Tagesplan · Pinnwand · Markdown · Fotos; das „+“ in der Ecke', async ({ page }) => {
    await gotoReady(page, '/');
    await expectInCorner(page, 'Handy-Board 390', false);
    await page.locator(SCENE).getByRole('button', { name: /^Ansicht wechseln/ }).tap();
    const menu = page.getByRole('menu', { name: 'Ansichten' });
    await expect(menu).toBeVisible();
    const rows = menu.getByRole('menuitemradio');
    await expect(rows).toHaveText(ORDER);
    for (const name of ORDER) {
      const row = menu.getByRole('menuitemradio', { name, exact: true });
      await expectLesbar(row.getByText(name, { exact: true }), { name: `390: Zeile ${name}` });
      await expectTouchZiel(row, 44, { name: `390: Zeile ${name}` });
    }
    await menu.getByRole('menuitemradio', { name: 'Kalender', exact: true }).tap();
    await expect(page.locator(`${SCENE}[data-view="calendar"]`)).toHaveCount(1);
    await expectInCorner(page, 'Kalender 390');
  });

  test('360 px: das „+“ in der Ecke', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await gotoReady(page, '/');
    await expectInCorner(page, 'Handy-Board 360', false);
  });

  test('390 und 360: im Kalender bleibt nichts unter dem Paar – Zeitbereiche in voller Höhe, Stunden bis 24:00 frei (R14-GF7-B1, B4)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await kalenderModus(page, 'Zeitbereiche');
    await expectNothingUnderPair(page, 'Kalender 390, Zeitbereiche');
    await page.setViewportSize({ width: 360, height: 800 });
    await expectInCorner(page, 'Kalender 360');
    await expectNothingUnderPair(page, 'Kalender 360, Zeitbereiche');
    await kalenderModus(page, 'Stunden');
    await expectNothingUnderPair(page, 'Kalender 360, Stunden am Ende', true);
  });
});
