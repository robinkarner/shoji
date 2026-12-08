// Löschen im Kalender wie im Board, Wege der Karte als Abschnitte (r14-kl; Auftrag runde14-1.0.2-teil-a, Paket KL; Robin N224 zu
// Frage 7 „Ja, wenn das im Kalender fehlt, bei 7. bitte.“ und zu Frage 9 „Löst das, ja.“; E3, E4; V293).
// - (a) desktop, ipad, mobile: a block lifted (mouse, the hold at the touch – r14-ks: no grip) → the „Löschen“ bar at the bottom (the „+“ gives way)
//   → let go over it: deleted without a question, the toast offers „Rückgängig“, which brings it back; the same for a tray chip;
//   a series element (a routine day) asks its question instead and stays until it is answered.
// - (c) each way of deleting in the calendar (drag, menu „Löschen“, the card's bin, Entf): the question exactly where E3 has it
//   (Entf asks, drag and menu do not; since r14-ru, E30 and N237, the card's bin does not either), „Rückgängig“ on every way.
// - (d) no „⋯“ in the card; every way of the old menu one tap in the open card and at most one more („Wiederholen“, „Aktionen“).
// - (g) desktop and ipad: with the bar standing a block goes into the last hour of the day (the auto-scroll band sits above the
//   bar, the content gains the bar's room where no pair keeps it); without a lift the bar takes no press and the „+“ stays free.
// - no render per drag frame (render counter, Gegenfall: the deletion renders the calendar); readable at 820 and 390.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts). Items replaced in the database (columns and ranges of the seed stay).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, holdPointOf, holdUntilLifted, installRenderCounter, mouseDrag, readRenderCount, startRenderCount, test } from './fixtures';
import { panelSideSwitch } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const TODAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
// today's items (the phone shows today), one late block for the last hour, a tray chip
const ITEMS = [
  item('kl-block', 'col-1', 'Datenanalyse mit Anna', { date: TODAY, start: '10:30', end: '11:30' }),
  item('kl-menu', 'col-2', 'Rechnung zahlen', { date: TODAY, start: '13:00', end: '14:00' }),
  item('kl-bin', 'col-3', 'Blumen gießen', { date: TODAY, start: '15:00', end: '16:00' }),
  item('kl-key', 'col-4', 'Brief schreiben', { date: TODAY, start: '16:30', end: '17:30' }),
  // 30 minutes: it may start at 23:00 (a 60-minute block starts 22:45 at the latest – it ends by 23:59, snapStartMinute)
  item('kl-late', 'col-2', 'Spätdienst', { date: TODAY, start: '20:00', end: '20:30' }),
  item('kl-tray', 'col-1', 'Steuer machen'),
];

// never on a neighbour page of the track (they are mounted beside the shown one) – the tray's chips stand outside the track
const item$ = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"]:not([data-calpage="near"] *)`).first();
const bar = (page: Page) => page.locator(`${SCENE} [data-deletebar]`).first();
const card = (page: Page) => page.locator(`${SCENE} [data-detailcard]`).first();
const toast = (page: Page) => page.getByRole('alert');
const question = (page: Page) => page.locator('[data-confirm]');

type Kind = 'mouse' | 'touch';
const kindOf = (name: string): Kind => (name === 'desktop' ? 'mouse' : 'touch');

/** The items replaced in the database, the calendar in the hour view (every block stands at its time). */
async function scene(page: Page): Promise<void> {
  await gotoReady(page, SEED);
  await page.evaluate(
    (items) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of items) tx.objectStore('items').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    ITEMS,
  );
  await gotoReady(page, '/calendar');
  await expect(page.locator(`${CUR} [data-itemid]`).first()).toBeVisible({ timeout: 60_000 });
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“
  await kalenderModus(page, 'Stunden');
  await page.waitForTimeout(300);
}

/** r14-ka2 (E15): opens the tray where it is a closed drawer – by its handle; beside, the bar shows its chips anyway. */
async function openTray(page: Page): Promise<void> {
  const drawer = page.locator(`${SCENE} [data-caldrawer]`);
  if ((await drawer.count()) === 0) return;
  const handle = page.locator(SCENE).getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first();
  await expect(async () => {
    if ((await drawer.getAttribute('data-caldrawer')) !== 'open') await press(page, handle);
    await expect(drawer).toHaveAttribute('data-caldrawer', 'open', { timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await page.waitForTimeout(400);
}

/** A press as the project's pointer does it (a tap at the touch: the ghost-click shield, tests/web/r12-p05.spec.ts). */
async function press(page: Page, loc: Locator): Promise<void> {
  if (test.info().project.name === 'desktop') await loc.click();
  else await loc.tap();
}

/** Opens the item's card: a click or tap on its title, clear of its checkbox at the right (it would take a press at the middle). */
async function openCard(page: Page, id: string): Promise<void> {
  const b = await boxOf(item$(page, id));
  const at = { x: b.x + Math.min(16, b.width / 4), y: b.y + Math.min(8, b.height / 2) };
  if (test.info().project.name === 'desktop') await page.mouse.click(at.x, at.y);
  else await page.touchscreen.tap(at.x, at.y);
  await expect(card(page)).toBeVisible();
}

/** The stored item ({} when it is gone). */
async function stored(page: Page, id: string): Promise<Record<string, unknown>> {
  return page.evaluate(
    (key) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items').objectStore('items').get(key);
          g.onsuccess = () => {
            db.close();
            resolve(g.result ?? {});
          };
        };
      }),
    id,
  );
}

/** The dates of the stored items with `title` ('' without a date). */
async function storedTitled(page: Page, title: string): Promise<string[]> {
  return page.evaluate(
    (t) =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items').objectStore('items').getAll();
          g.onsuccess = () => {
            db.close();
            resolve((g.result as { title: string; date?: string }[]).filter((r) => r.title === t).map((r) => r.date ?? ''));
          };
        };
      }),
    title,
  );
}

/** Scrolls the day body so that `id` stands at `at` of its height (default: a quarter down, in its upper half). */
async function bringIntoView(page: Page, id: string, at = 0.25): Promise<void> {
  await item$(page, id).evaluate((el, f) => {
    let s: HTMLElement | null = el.parentElement;
    while (s && !(s.scrollHeight > s.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
    if (!s) return;
    const r = el.getBoundingClientRect();
    const v = s.getBoundingClientRect();
    s.scrollTop += r.top - v.top - v.height * f;
  }, at);
  await page.waitForTimeout(250);
}

/** The day body's scroll container (scrollTop, the most it can scroll now). */
async function bodyScroll(page: Page): Promise<{ top: number; max: number }> {
  return page.locator(CUR).last().evaluate((el) => {
    let s: HTMLElement | null = el.parentElement;
    while (s && !(s.scrollHeight > s.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
    return s ? { top: s.scrollTop, max: s.scrollHeight - s.clientHeight } : { top: 0, max: 0 };
  });
}

/**
 * One pointer that lifts, moves and lets go – the mouse at the block, the finger holding its body (r14-ks, E22, L-78: the mobile web
 * has no grip any more, the hold lifts as natively; before the finger pressed the grip, shown by a tap first).
 */
class Pointer {
  private cdp: CDPSession | null = null;
  constructor(
    private readonly page: Page,
    private readonly kind: Kind,
  ) {}
  /**
   * Where a lift of `id` starts: the mouse 20 px into the block (at most a third of it), 10 px down (at most half its height); the
   * finger at a point of the block's own body (holdPointOf: not under the details beside it, not its checkbox).
   */
  async startOf(id: string): Promise<{ x: number; y: number; grabY: number }> {
    const b = await boxOf(item$(this.page, id));
    if (this.kind === 'mouse') return { x: b.x + Math.min(20, b.width / 3), y: b.y + Math.min(10, b.height / 2), grabY: Math.min(10, b.height / 2) };
    const p = await holdPointOf(item$(this.page, id));
    return { x: p.x, y: p.y, grabY: p.y - b.y };
  }
  async down(x: number, y: number): Promise<void> {
    if (this.kind === 'mouse') {
      await this.page.mouse.move(x, y);
      await this.page.mouse.down();
      return;
    }
    this.cdp = await this.page.context().newCDPSession(this.page);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    // the finger holds until the element has lifted (the ghost shows), then it moves
    expect(await holdUntilLifted(this.page), 'the hold lifts the element').toBe(true);
  }
  /** In steps of 16 ms from where it is to (x, y). */
  async moveTo(from: { x: number; y: number }, to: { x: number; y: number }, steps = 16): Promise<void> {
    for (let i = 1; i <= steps; i++) {
      const x = from.x + ((to.x - from.x) * i) / steps;
      const y = from.y + ((to.y - from.y) * i) / steps;
      if (this.kind === 'mouse') await this.page.mouse.move(x, y);
      else await this.cdp!.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
      await this.page.waitForTimeout(16);
    }
  }
  async up(): Promise<void> {
    if (this.kind === 'mouse') return this.page.mouse.up();
    await this.cdp!.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await this.cdp!.detach();
    this.cdp = null;
  }
}

/** The bar's look while a drag runs: shown, at the floating „+“'s height, inside the window. */
async function expectBarShown(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  await expect.poll(() => bar(page).evaluate((el) => Number(getComputedStyle(el).opacity)), { message: 'the bar shows while lifted' }).toBeGreaterThan(0.95);
  const b = await boxOf(bar(page));
  const vp = page.viewportSize()!;
  expect(b.height, 'the bar as high as the „+“').toBe(56);
  expect(Math.abs(vp.height - (b.y + b.height) - 16), 'the bar 16 px above the window’s foot (fabBottom)').toBeLessThanOrEqual(1);
  expect(b.x, 'inside the window').toBeGreaterThanOrEqual(0);
  expect(b.x + b.width, 'inside the window').toBeLessThanOrEqual(vp.width);
  return b;
}

/** Lifts `id`, drags it onto the bar's middle and lets go there; `during` runs over the bar. */
async function dropOnBar(page: Page, id: string, during?: () => Promise<void>, fromDrawer = false): Promise<void> {
  const ptr = new Pointer(page, kindOf(test.info().project.name));
  const start = await ptr.startOf(id);
  await ptr.down(start.x, start.y);
  // r14-ka2 Nachbesserung (R14-KA2-G6; L-78): the bar waits under the open drawer until the chip leaves it – out of the drawer
  // sideways first (GESTURE.drawerAwayX), then the bar shows
  const mid = { x: start.x + (fromDrawer ? 60 : 6), y: start.y + 30 };
  await ptr.moveTo(start, mid, 12);
  const b = await expectBarShown(page);
  const target = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await ptr.moveTo(mid, target, 16);
  await page.waitForTimeout(120);
  if (during) await during();
  await ptr.up();
}

/** The toast „Element gelöscht“ with „Rückgängig“ – pressed: the item comes back. */
async function undoBrings(page: Page, id: string, inTray = false): Promise<void> {
  await expect(toast(page)).toContainText('Element gelöscht');
  const undo = toast(page).getByRole('button', { name: 'Rückgängig' });
  await expect(undo).toBeVisible();
  await press(page, undo);
  // r14-ka2 (E15): a chip drawn out of the drawer left it shut – it is opened to see the chip back
  if (inTray) await openTray(page);
  await expect(item$(page, id)).toBeVisible();
  await expect.poll(async () => (await stored(page, id)).id).toBe(id);
}

test.describe('Kalender: Löschen durch Ziehen auf die Leiste (E3)', { tag: ['@desktop', '@ipad', '@mobile', '@kalender'] }, () => {
  test('ein Block: die Leiste erscheint, Loslassen löscht ohne Frage, „Rückgängig“ holt ihn zurück; das „+“ weicht', async ({ page }) => {
    await scene(page);
    const kind = kindOf(test.info().project.name);
    await bringIntoView(page, 'kl-block');
    // at rest: the bar is not there and takes no press
    expect(await bar(page).evaluate((el) => [Number(getComputedStyle(el).opacity), getComputedStyle(el).pointerEvents]), 'the bar at rest').toEqual([0, 'none']);
    const pair = page.locator(`${SCENE} [data-createfab="pair"]`);
    const hasPair = (await pair.count()) > 0;
    await dropOnBar(page, 'kl-block', async () => {
      // over the bar: its hovered face, the „+“ gone (the touch's pair)
      if (hasPair) expect(await pair.evaluate((el) => Number(getComputedStyle(el).opacity)), 'the „+“ gives way').toBeLessThan(0.05);
      if (kind === 'touch') await expectLesbar(bar(page).getByText('Löschen', { exact: true }), { name: 'die Leiste „Löschen“' });
    });
    await expect(item$(page, 'kl-block')).toHaveCount(0);
    await expect.poll(async () => (await stored(page, 'kl-block')).id, { message: 'gone from the store' }).toBeUndefined();
    await expect(question(page), 'the drag asks nothing (E3, G7)').toHaveCount(0);
    await expect.poll(() => bar(page).evaluate((el) => Number(getComputedStyle(el).opacity)), { message: 'the bar goes with the release' }).toBeLessThan(0.05);
    if (hasPair) await expect.poll(() => pair.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.95);
    await undoBrings(page, 'kl-block');
  });

  test('ein Chip der Ablage: auf die Leiste gezogen gelöscht, „Rückgängig“ holt ihn zurück', async ({ page }) => {
    await scene(page);
    // r14-ka2 (E15, L-78): where the tray is the drawer (the iPad upright, the phone) it starts shut – its handle opens it
    await openTray(page);
    await expect(item$(page, 'kl-tray')).toBeVisible();
    // (the iPad upright and the phone: the drawer; 1440 with the mouse: the bar beside)
    await dropOnBar(page, 'kl-tray', undefined, test.info().project.name !== 'desktop');
    await expect(item$(page, 'kl-tray')).toHaveCount(0);
    await expect(question(page)).toHaveCount(0);
    await undoBrings(page, 'kl-tray', true);
  });

  test('neben der Leiste losgelassen: kein Löschen, der Block geht an seinen Platz; die Leiste geht mit dem Loslassen', async ({ page }) => {
    await scene(page);
    await bringIntoView(page, 'kl-block');
    const ptr = new Pointer(page, kindOf(test.info().project.name));
    const start = await ptr.startOf('kl-block');
    await ptr.down(start.x, start.y);
    await ptr.moveTo(start, { x: start.x + 4, y: start.y + 40 }, 8);
    const b = await expectBarShown(page);
    // onto the bar and back up above it: the bar's hovered face goes, the block lands on the grid
    await ptr.moveTo({ x: start.x + 4, y: start.y + 40 }, { x: b.x + b.width / 2, y: b.y + b.height / 2 }, 12);
    await ptr.moveTo({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, { x: start.x + 4, y: start.y + 40 }, 12);
    await ptr.up();
    await expect.poll(() => bar(page).evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.05);
    await expect(item$(page, 'kl-block')).toBeVisible();
    expect((await stored(page, 'kl-block')).id, 'still there').toBe('kl-block');
  });
});

test.describe('Kalender: ein Element einer Serie fragt (E3)', { tag: ['@desktop', '@ipad', '@mobile', '@kalender'] }, () => {
  test('ein Tag einer Routine auf der Leiste: die Frage „Nur … · Ab hier beenden · Ganze Routine“, Abbrechen lässt ihn stehen; „Nur“ lässt ihn aus, „Rückgängig“ holt ihn zurück', async ({ page }) => {
    await gotoReady(page, '/calendar?seed=42&weeks=6&cols=2&perCell=3&routines=3');
    await expect(page.locator(`${CUR} [data-routineday]`).first()).toBeVisible({ timeout: 60_000 });
    const more = page.locator(`${CUR} [role="button"][aria-label$="weitere ganztägig zeigen"]`).first();
    if ((await more.count()) > 0) {
      await press(page, more);
      await page.waitForTimeout(300);
    }
    const day = page.locator(`${CUR} [data-routineday="rt-1|${TODAY}"]`);
    await expect(day).toHaveCount(1);
    const id = (await day.getAttribute('data-itemid'))!;
    await dropOnBar(page, id);
    const q = page.locator('[data-confirm="routineday"]');
    await expect(q).toBeVisible();
    await expect(q.getByRole('radio')).toHaveText([/^Nur Fr 9\.10\./, /Ab hier beenden/, /Ganze Routine/]);
    // nothing is deleted before the answer; „Abbrechen“ leaves the day
    await expect(day).toHaveCount(1);
    await press(page, q.getByRole('button', { name: 'Abbrechen' }));
    await expect(q).toHaveCount(0);
    await expect(day).toHaveCount(1);
    // again (beyond the question's scrim guard): „Nur Fr 9.10.“ – the day skipped, the toast with „Rückgängig“
    await page.waitForTimeout(800);
    await dropOnBar(page, id);
    await expect(q).toBeVisible();
    await press(page, q.getByRole('radio', { name: /^Nur Fr 9\.10\./ }));
    await press(page, q.getByRole('button', { name: 'Löschen' }));
    await expect(day).toHaveCount(0);
    const undo = toast(page).getByRole('button', { name: 'Rückgängig' });
    await expect(undo).toBeVisible();
    await press(page, undo);
    await expect(day).toHaveCount(1);
  });

  // Nachbesserung r14-kl (R14-KL-B4, Anf. 4, Abnahme 7a): the week item of a series – the tray chip of „Jede Woche (ohne festen Tag)“
  // – asks the bin's question on the bar (askDeleteItem), nothing goes before the answer
  test('ein Ablage-Chip einer Reihe auf der Leiste: die Frage „Nur diese Woche … Ganze Wiederholung“, Abbrechen lässt ihn stehen', { tag: ['@desktop', '@ipad'] }, async ({ page }) => {
    test.skip(test.info().project.name === 'mobile', 'desktop und ipad (Abnahme 7a); am Handy öffnet ein Element die Details-Seite, nicht die Karte');
    await scene(page);
    // r14-ka2 (E15, L-78): at the iPad upright the tray is the drawer – opened first
    await openTray(page);
    // the tray chip made a series in its card („Nicht wiederholen ▾“ › „Jede Woche (ohne festen Tag)“)
    // the chip in its middle
    await press(page, item$(page, 'kl-tray'));
    await expect(card(page)).toBeVisible();
    await page.waitForTimeout(300);
    const repeat = card(page).getByRole('button', { name: 'Wiederholen: nicht wiederholen' });
    await repeat.scrollIntoViewIfNeeded();
    await press(page, repeat);
    await press(page, page.getByRole('menu').filter({ visible: true }).last().getByRole('menuitem', { name: /Jede Woche \(ohne festen Tag\)/ }));
    await expect(toast(page)).toBeVisible();
    for (let i = 0; i < 3 && (await card(page).count()) > 0; i++) await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    // the week item of the series in the tray (its own id)
    const chip = page.locator(`${SCENE} [data-itemid]:not([data-calpage] *)`).filter({ hasText: 'Steuer machen' }).first();
    await expect(chip).toBeVisible();
    const id = (await chip.getAttribute('data-itemid'))!;
    expect((await stored(page, id)).recurrenceId, 'a week item of a series').toBeTruthy();
    await page.waitForTimeout(800);
    // (r14-ka2 Nachbesserung, R14-KA2-G6: out of the drawer first at the iPad upright – the bar shows once it glided away)
    await dropOnBar(page, id, undefined, test.info().project.name === 'ipad');
    const q = page.locator('[data-confirm="item"]');
    await expect(q).toBeVisible();
    await expect(q).toContainText('Nur diese Woche');
    await expect(q).toContainText('Ganze Wiederholung');
    // nothing is deleted before the answer; „Abbrechen“ leaves the chip
    await expect(page.locator(`${SCENE} [data-itemid="${id}"]`)).toHaveCount(1);
    await press(page, q.getByRole('button', { name: 'Abbrechen' }));
    await expect(q).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-itemid="${id}"]`).first()).toBeVisible();
    expect((await stored(page, id)).id, 'still stored').toBe(id);
  });
});

// Nachbesserung r14-kl (R14-KL-B1, Anf. 1, G5 „Seitenleiste links und rechts“): with the details on the left („Ansicht › Details
// links“, the overlay at the touch) the bar ends before the overlay as it does on the right – a release over the details deletes
// nothing
test.describe('Kalender: die Leiste neben den Details links (G5)', { tag: ['@ipad', '@kalender'] }, () => {
  test('Details links offen: die Leiste beginnt 8 px nach dem Overlay, „Löschen“ mittig in ihr; Loslassen über den Details löscht nicht', async ({ page }) => {
    await panelSideSwitch(page, { calendar: 'left' });
    await scene(page);
    await bringIntoView(page, 'kl-block');
    // the details of the block (card › „Details“): the overlay on the left
    await openCard(page, 'kl-block');
    await press(page, card(page).getByRole('button', { name: 'Details', exact: true }));
    const overlay = page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`).first();
    await expect(overlay).toBeVisible();
    await page.waitForTimeout(500);
    const o = await boxOf(overlay);
    expect(o.x, 'the details on the left').toBeLessThanOrEqual(1);
    const ptr = new Pointer(page, 'touch');
    const start = await ptr.startOf('kl-block');
    await ptr.down(start.x, start.y);
    const mid = { x: start.x + 4, y: start.y + 30 };
    await ptr.moveTo(start, mid, 10);
    const b = await expectBarShown(page);
    expect(Math.abs(b.x - (o.x + o.width + 8)), `the bar begins 8 px after the overlay (bar ${b.x}, overlay to ${o.x + o.width})`).toBeLessThanOrEqual(1);
    const label = await boxOf(bar(page).getByText('Löschen', { exact: true }));
    const labelMid = label.x + label.width / 2;
    expect(labelMid, '„Löschen“ in the visible bar').toBeGreaterThan(b.x + 20);
    // over the overlay at the bar's height: no hit – let go there, nothing is deleted
    await ptr.moveTo(mid, { x: o.x + o.width / 2, y: b.y + b.height / 2 }, 14);
    await page.waitForTimeout(120);
    await ptr.up();
    await page.waitForTimeout(500);
    await expect(question(page)).toHaveCount(0);
    expect((await stored(page, 'kl-block')).id, 'nothing deleted over the details').toBe('kl-block');
  });
});

// r14-ru (E30; Robin N237 to VARIANTEN-2 question 3, L-78): the card's bin deletes a single element without a question (V293
// overruled for it); Entf keeps its question (V331). Überholt: „der Mülleimer der Karte … fragt“ (r14-kl, V293)
test.describe('Kalender: die Frage je Löschweg (E3, E30, Anf. 4)', { tag: ['@desktop', '@kalender'] }, () => {
  test('Menü „Löschen“ und der Mülleimer der Karte fragen nicht (N237), Entf fragt (U-E9, V331); „Rückgängig“ auf jedem Weg', async ({ page }) => {
    await scene(page);
    // the menu (right click): no question, the toast with „Rückgängig“
    await bringIntoView(page, 'kl-menu');
    await item$(page, 'kl-menu').click({ button: 'right', position: { x: 16, y: 8 } });
    await page.getByRole('menu').getByRole('menuitem', { name: 'Löschen', exact: true }).click();
    await expect(item$(page, 'kl-menu')).toHaveCount(0);
    await expect(question(page)).toHaveCount(0);
    await undoBrings(page, 'kl-menu');
    // the card's bin: deletes at once, the card closes, the toast with „Rückgängig“
    await bringIntoView(page, 'kl-bin');
    await item$(page, 'kl-bin').click({ position: { x: 16, y: 8 } });
    await expect(card(page)).toBeVisible();
    await card(page).getByRole('button', { name: 'Element löschen' }).click();
    const ask = page.locator('[data-confirm="item"]');
    await expect(item$(page, 'kl-bin')).toHaveCount(0);
    await expect(ask, 'no question (E30)').toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-detailcard]`), 'the card closes').toHaveCount(0);
    await undoBrings(page, 'kl-bin');
    // Entf on the chosen block: asks as the bin (U-E9), a second Entf confirms
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await bringIntoView(page, 'kl-key');
    await item$(page, 'kl-key').click({ position: { x: 16, y: 8 } });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Delete');
    await expect(ask).toBeVisible();
    await expect(ask).toContainText('„Brief schreiben“ löschen?');
    await page.keyboard.press('Delete');
    await expect(item$(page, 'kl-key')).toHaveCount(0);
    await undoBrings(page, 'kl-key');
  });
});

test.describe('Kalender: die Karte ohne „⋯“, ihre Wege als Abschnitte (E4)', { tag: ['@desktop', '@ipad', '@kalender'] }, () => {
  test('kein „⋯“; „Wiederholen“ und „Aktionen“ wie in den Details – jeder Weg mit einem Tipp und höchstens einem weiteren', async ({ page }) => {
    await scene(page);
    await bringIntoView(page, 'kl-block');
    const b = await boxOf(item$(page, 'kl-block'));
    if (test.info().project.name === 'desktop') await page.mouse.click(b.x + 16, b.y + 8);
    else await page.touchscreen.tap(b.x + 16, b.y + 8);
    await expect(card(page)).toBeVisible();
    await page.waitForTimeout(400);
    const c = card(page);
    await expect(c.getByRole('button', { name: 'Weitere Aktionen' }), 'no „⋯“ in the card').toHaveCount(0);
    // the head and the rows as before: kind, „Details“, the bin, close
    // r14-bg (E31, N237; L-78: the X's name before „Karte schließen“)
    for (const name of ['Details', 'Element löschen', 'Detailkarte schließen']) await expect(c.getByRole('button', { name, exact: true })).toHaveCount(1);
    // the sections in the details' order: „Wiederholen“ before „Aktionen“
    const heads = await c.evaluate((el) => [...el.querySelectorAll('div')].filter((d) => d.children.length === 0 && /^(wiederholen|aktionen)$/i.test(d.textContent?.trim() ?? '')).map((d) => d.textContent!.trim().toLowerCase()));
    expect(heads, 'Wiederholen, then Aktionen').toEqual(['wiederholen', 'aktionen']);
    const repeat = c.getByRole('button', { name: 'Wiederholen: nicht wiederholen' });
    const actions = ['Duplizieren', 'Kopie nächste Woche', 'Auf Pinnwand legen …'];
    if (test.info().project.name === 'ipad') {
      // requirement 6 (R14-KL-G1): the whole card stands where it fits; brought into view as a finger would, should it scroll
      await repeat.scrollIntoViewIfNeeded();
      await expectTouchZiel(repeat, 44, { name: '„Nicht wiederholen“' });
      for (const name of actions) {
        await c.getByRole('button', { name, exact: true }).scrollIntoViewIfNeeded();
        await expectTouchZiel(c.getByRole('button', { name, exact: true }), 44, { name });
        await expectLesbar(c.getByText(name, { exact: true }), { name });
      }
    }
    // „Nicht wiederholen ▾“: the templates and „Benutzerdefiniert …“ (a second tap makes the series)
    await press(page, repeat);
    const menu = page.getByRole('menu').filter({ visible: true }).last();
    await expect(menu.getByRole('menuitem', { name: 'Benutzerdefiniert …' })).toBeVisible();
    await expect(menu.getByRole('menuitem').first()).toHaveText(/Täglich/);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(card(page), 'Esc closes the menu, the card stays').toBeVisible();
    // „Kopie nächste Woche“: one tap, the toast names the week
    await press(page, c.getByRole('button', { name: 'Kopie nächste Woche', exact: true }));
    await expect(toast(page)).toContainText('KW 42');
    // „Duplizieren“: one tap, a copy in the same day (the copy of „Kopie nächste Woche“ stands in KW 42)
    const copies = () => storedTitled(page, 'Datenanalyse mit Anna').then((list) => list.filter((d) => d === TODAY).length);
    expect(await copies()).toBe(1);
    await press(page, card(page).getByRole('button', { name: 'Duplizieren', exact: true }));
    await expect.poll(copies, { message: 'a copy in the same day' }).toBe(2);
  });
});

/** The open card's rectangle once it stands, its side and how far its body scrolls (0: the whole card shows). */
async function cardNow(page: Page): Promise<{ x: number; y: number; width: number; height: number; side: string; scrolls: number; fade: string }> {
  await expect(card(page)).toBeVisible();
  await expect.poll(() => card(page).evaluate((el) => el.getAnimations().length)).toBe(0);
  const b = await boxOf(card(page));
  const s = await card(page).evaluate((el) => {
    const sc = el.querySelector('[data-cardbody]')?.parentElement?.parentElement as HTMLElement | null;
    return { scrolls: sc ? sc.scrollHeight - sc.clientHeight : 0, fade: sc?.dataset.cutfade ?? '' };
  });
  return { ...b, side: (await card(page).getAttribute('data-side')) ?? '', ...s };
}

// Nachbesserung r14-kl (R14-KL-G1, G2, G3, B3; Anf. 6 „scrollt nur, wenn darunter kein Platz ist“, G6): the whole card with its
// sections – and, with the mouse, the title that comes back at the first click into it – chooses its place (below, beside, above,
// the middle); it scrolls only where it fits nowhere, then its foot fades. A menu of the card opens at its chip, also at the first
// click (the title coming back moved the chip 56 px under an open menu).
test.describe('Kalender: die Karte ganz, wo sie Platz hat; ihre Menüs an ihrem Chip (Anf. 6, G1, G2)', { tag: ['@desktop', '@ipad', '@kalender'] }, () => {
  test('ein Block oben und unten im Bild: die ganze Karte ohne Bildlauf im Bereich, auch nach dem ersten Klick in sie', async ({ page }) => {
    await scene(page);
    const vp = page.viewportSize()!;
    for (const [id, at] of [
      ['kl-key', 0.75],
      ['kl-block', 0.2],
      ['kl-bin', 0.55],
    ] as const) {
      await bringIntoView(page, id, at);
      await openCard(page, id);
      const c = await cardNow(page);
      expect(c.scrolls, `${id} at ${at}: the whole card shows (side ${c.side})`).toBeLessThanOrEqual(1);
      expect(c.fade, `${id}: no faded edge`).not.toMatch(/1/);
      expect(c.y, `${id}: inside the window`).toBeGreaterThanOrEqual(0);
      expect(c.y + c.height, `${id}: above the toast's foot band`).toBeLessThanOrEqual(vp.height - 72 + 1);
      // the event stays free: the card never covers the block it belongs to
      const b = await boxOf(item$(page, id));
      const overlap = Math.max(0, Math.min(b.x + b.width, c.x + c.width) - Math.max(b.x, c.x)) * Math.max(0, Math.min(b.y + b.height, c.y + c.height) - Math.max(b.y, c.y));
      expect(overlap, `${id}: the card beside its block (${c.side})`).toBe(0);
      if (test.info().project.name === 'desktop') {
        // the first click into the card (the section's head, inert): the reading title comes back – still whole, in the area
        await card(page).getByText(/^\s*aktionen\s*$/i).first().click();
        await page.waitForTimeout(300);
        await expect(card(page).locator('[data-cardtitle="full"]')).toBeVisible();
        const after = await cardNow(page);
        expect(after.scrolls, `${id}: whole after the first click (${after.side})`).toBeLessThanOrEqual(1);
        expect(after.y + after.height).toBeLessThanOrEqual(vp.height - 72 + 1);
        expect(after.side, `${id}: the side stays`).toBe(c.side);
      }
      for (let i = 0; i < 3 && (await card(page).count()) > 0; i++) await page.keyboard.press('Escape');
      await expect(card(page)).toHaveCount(0);
      await page.waitForTimeout(450);
    }
  });

  test('„Nicht wiederholen ▾“ beim ersten Klick in die Karte: das Menü öffnet an seinem Chip', async ({ page }) => {
    await scene(page);
    await bringIntoView(page, 'kl-key', 0.6);
    await openCard(page, 'kl-key');
    await cardNow(page);
    const repeat = card(page).getByRole('button', { name: 'Wiederholen: nicht wiederholen' });
    await press(page, repeat);
    const menu = page.getByRole('menu').filter({ visible: true }).last();
    await expect(menu).toBeVisible();
    await page.waitForTimeout(200);
    // with the mouse the click brought the reading title back above the chip (the case that detached the menu)
    if (test.info().project.name === 'desktop') await expect(card(page).locator('[data-cardtitle="full"]')).toBeVisible();
    const chip = await boxOf(repeat);
    const m = await boxOf(menu);
    // below the chip or above it, a few px off – never detached from it
    const gap = m.y >= chip.y ? m.y - (chip.y + chip.height) : chip.y - (m.y + m.height);
    expect(gap, `the menu at its chip (chip ${Math.round(chip.y)}–${Math.round(chip.y + chip.height)}, menu ${Math.round(m.y)}–${Math.round(m.y + m.height)})`).toBeGreaterThanOrEqual(-1);
    expect(gap).toBeLessThanOrEqual(12);
    await page.keyboard.press('Escape');
  });
});

test.describe('Kalender: bis in die letzte Stunde bei sichtbarer Leiste; das „+“ bleibt frei (Anf. 2, 3)', { tag: ['@desktop', '@ipad', '@kalender'] }, () => {
  test('der Bildlauf läuft über der Leiste an, der Block landet um 23:00; kein Sprung nach dem Loslassen', async ({ page }) => {
    await scene(page);
    await bringIntoView(page, 'kl-late');
    const ptr = new Pointer(page, kindOf(test.info().project.name));
    const start = await ptr.startOf('kl-late');
    await ptr.down(start.x, start.y);
    await ptr.moveTo(start, { x: start.x, y: start.y + 24 }, 6);
    const b = await expectBarShown(page);
    // into the band just above the bar: the body scrolls to its end (with the bar's room)
    const band = { x: start.x, y: b.y - 10 };
    await ptr.moveTo({ x: start.x, y: start.y + 24 }, band, 16);
    await expect.poll(async () => {
      const s = await bodyScroll(page);
      return s.max - s.top;
    }, { message: 'the auto-scroll reaches the end above the bar', timeout: 15_000 }).toBeLessThanOrEqual(1);
    // the line of 23:00 above the bar: the block's top there
    const line = await page.locator(SCENE).getByText('23:00', { exact: true }).first().evaluate((el) => el.getBoundingClientRect().top + 7);
    const aim = { x: start.x, y: line + start.grabY + 2 };
    expect(aim.y, 'the last hour lies above the bar').toBeLessThan(b.y - 4);
    await ptr.moveTo(band, aim, 10);
    await page.waitForTimeout(150);
    const before = await bodyScroll(page);
    await ptr.up();
    await expect.poll(async () => (await stored(page, 'kl-late')).start).toBe('23:00');
    await page.waitForTimeout(400);
    const after = await bodyScroll(page);
    expect(Math.abs(after.top - before.top), 'no jump after the release').toBeLessThanOrEqual(1);
  });

  // Nachbesserung r14-kl (R14-KL-B2, G6 „nichts scrollt, was nicht scrollen soll“): „Zeitbereiche“ with the mouse fits its body – the
  // lift gave it the bar's 88 px and a scroll bar it does not have at rest
  test('„Zeitbereiche“ mit der Maus: ein Körper ohne Bildlauf bekommt beim Heben keinen', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'am Touch hält das Paar „+“ den Platz schon in Ruhe (kein Platz der Leiste)');
    await scene(page);
    const ranges = page.locator(`${SCENE} [data-calhead]`).getByRole('button', { name: 'Zeitbereiche anzeigen', exact: true });
    await press(page, ranges);
    await expect(ranges).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(400);
    const rest = await bodyScroll(page);
    expect(rest.max, 'at rest the ranges fit the body').toBe(0);
    const ptr = new Pointer(page, 'mouse');
    const start = await ptr.startOf('kl-block');
    await ptr.down(start.x, start.y);
    await ptr.moveTo(start, { x: start.x + 4, y: start.y + 30 }, 8);
    await expectBarShown(page);
    await page.waitForTimeout(200);
    expect((await bodyScroll(page)).max, 'lifted: no scroll bar either').toBe(0);
    await ptr.moveTo({ x: start.x + 4, y: start.y + 30 }, start, 8);
    await ptr.up();
  });

  test('ohne gehobenes Element: die Leiste nimmt keinen Druck, das „+“ ist sichtbar und treffbar', async ({ page }) => {
    await scene(page);
    expect(await bar(page).evaluate((el) => [Number(getComputedStyle(el).opacity), getComputedStyle(el).pointerEvents])).toEqual([0, 'none']);
    const fab = page.locator(`${SCENE} [data-createfab="task"]`).filter({ visible: true });
    if (test.info().project.name === 'desktop') {
      // with the mouse from 768 px no pair (the head creates) – where the bar stands nothing takes a press but the body
      const b = await boxOf(bar(page));
      const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-deletebar]'), { x: b.x + b.width / 2, y: b.y + b.height / 2 });
      expect(hit, 'the bar takes no press').toBe(false);
      return;
    }
    await expect(fab).toHaveCount(1);
    const f = await boxOf(fab);
    const top = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-createfab]'), { x: f.x + f.width / 2, y: f.y + f.height / 2 });
    expect(top, 'the „+“ takes its press').toBe(true);
    await expectTouchZiel(fab, 44, { name: '„+“' });
  });
});

test.describe('Kalender: kein Render je Zug-Frame über der Leiste', { tag: ['@desktop', '@kalender'] }, () => {
  test('auf die Leiste und zurück rendert nichts; das Löschen rendert den Kalender (Gegenfall)', async ({ page }) => {
    await installRenderCounter(page, ['Calendar', 'Body', 'Block', 'DeleteBarImpl', 'CalendarDeleteBar', 'BarRoom']);
    await scene(page);
    await bringIntoView(page, 'kl-block');
    const ptr = new Pointer(page, 'mouse');
    const start = await ptr.startOf('kl-block');
    await ptr.down(start.x, start.y);
    await ptr.moveTo(start, { x: start.x + 4, y: start.y + 30 }, 6);
    const b = await expectBarShown(page);
    await page.waitForTimeout(300);
    await startRenderCount(page);
    const on = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    await ptr.moveTo({ x: start.x + 4, y: start.y + 30 }, on, 16);
    await ptr.moveTo(on, { x: on.x - 80, y: on.y - 120 }, 10);
    await ptr.moveTo({ x: on.x - 80, y: on.y - 120 }, on, 10);
    const during = await readRenderCount(page);
    expect({ Calendar: during.Calendar, Body: during.Body, Block: during.Block, DeleteBarImpl: during.DeleteBarImpl, CalendarDeleteBar: during.CalendarDeleteBar, BarRoom: during.BarRoom }, 'no render per drag frame').toEqual({ Calendar: 0, Body: 0, Block: 0, DeleteBarImpl: 0, CalendarDeleteBar: 0, BarRoom: 0 });
    await ptr.up();
    await expect(item$(page, 'kl-block')).toHaveCount(0);
    await expect.poll(async () => (await readRenderCount(page)).Calendar, { message: 'Gegenfall: the deletion renders the calendar' }).toBeGreaterThan(0);
  });
});

test.describe('Kalender: Ziehen mit der Maus wie bisher (Gegenprobe)', { tag: ['@desktop', '@kalender'] }, () => {
  test('ein Block auf einen anderen Tag gezogen landet dort (die Leiste stört kein Ziel)', async ({ page }) => {
    await scene(page);
    await bringIntoView(page, 'kl-block');
    const b = await boxOf(item$(page, 'kl-block'));
    // one day to the left (Thursday 8)
    const colW = await page.locator(CUR).last().evaluate((el) => el.getBoundingClientRect().width / 7);
    await mouseDrag(page, { x: b.x + 20, y: b.y + 10 }, { x: b.x + 20 - colW, y: b.y + 10 }, { steps: 20 });
    await expect.poll(async () => (await stored(page, 'kl-block')).date).toBe('2026-10-08');
  });
});
