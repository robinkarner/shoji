// r12fs/fs2 (Auftrag runde12-feinschliff, Paket fs2; N056 point 4
// point 5
//): board drag at the hand – one „Löschen“, the band „Allgemein“.
// - Lifting a card turns exactly one field into „Löschen“: the source cell's (FS-E2); the others stay „+ Element“.
// - Out of a compartment straight down (Frühprüfung (b), W1): the cell has no room below its frames at rest („+ Element“ right
//   under the last frame); the lift opens the band „Allgemein“ before the zone's lift place is taken, so the card lands in
//   „Allgemein“ (toast „Aus Fach … genommen · Datum entfernt“) and is never deleted there; on down onto „Löschen“ it is.
//   Mouse 1440, touch 1024 and iPad 820 (touch).
// - At a row's edge (W2, Z2) „Löschen“ stands at the hand and the gap where the card lands; releasing deletes nothing.
// - The past (N056 point 12, V294): the board starts with KW 41 at the top, its first row is 52 weeks back (2025-W41 since
//   r14-gf15; before 2026-W01).
// Setup of the critical case: one column (the seed with cols=1, its cell is the row's tallest), compartments Mo–Fr, the cards
// of KW 41 without a compartment removed straight from the database before the board loads – what is left stands in frames, and
// „Allgemein“ is empty.

import type { CDPSession, Page } from '@playwright/test';

import { boxOf, currentWeekButton, expect, gotoReady, installRenderCounter, type Point, readRenderCount, startRenderCount, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const COLUMN = 'Interessen/Projekte';
const toast = (page: Page) => page.getByRole('alert');

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}


/** Ids of the stored items (IndexedDB `boardy`, store `items`) removed – a test fixture shortcut, before the board loads them. */
async function removeStored(page: Page, ids: string[]): Promise<void> {
  await page.evaluate(
    (list) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('items', 'readwrite');
          for (const id of list) tx.objectStore('items').delete(id);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    ids,
  );
}

/** The KW-41 cell of the one column: its frames (label, box), the cards in them and below them, its „+ Element“/„Löschen“ field. */
async function cellState(page: Page): Promise<{ col: string; frames: { label: string; box: Box; ids: string[] }[]; free: string[]; field: Box }> {
  return page.evaluate(
    ({ scene, week }) => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`)!;
      const frameEls = [...row.querySelectorAll('[data-slotframe]')];
      const col = (frameEls[0]?.getAttribute('data-slotframe') ?? '').split('/')[1] ?? '';
      const cards = [...row.querySelectorAll('[data-itemid][data-inline="1"]')].map((c) => ({ id: c.getAttribute('data-itemid') ?? '', b: box(c) }));
      const frames = frameEls.map((f) => {
        const b = box(f);
        // r13-u7: a „Wochentage“ frame carries the row's date („Di 6.“) – these cases name it by its day
        return { label: (f.textContent ?? '').trim().replace(/ \d+\.$/, ''), box: b, ids: cards.filter((c) => c.b.y >= b.y - 1 && c.b.y + c.b.h <= b.y + b.h + 1).map((c) => c.id) };
      });
      const last = frames[frames.length - 1]?.box;
      const free = last ? cards.filter((c) => c.b.y >= last.y + last.h - 1).map((c) => c.id) : [];
      const field = box(row.querySelector(`[data-deletezone="${week}/${col}"]`)!);
      return { col, frames, free, field };
    },
    { scene: SCENE, week: W41 },
  );
}

/** Seed with one column, compartments Mo–Fr in the settings, the free cards of KW 41 removed; returns the card to drag. */
async function setUp(page: Page, tap: boolean): Promise<{ id: string; frame: string; card: Box }> {
  await gotoReady(page, '/?seed=42&cols=1&perCell=1');
  await gotoReady(page, '/settings');
  const open = page.getByRole('button', { name: `Fächer und Kategorien von „${COLUMN}“ bearbeiten` }).first();
  // r13-u7: the template is a quick choice of the kind „Wochentage“; r13-g2 (G2-E1): the kind itself lays out Mo–Fr at once
  const kind = page.getByRole('radio', { name: 'Wochentage' }).first();
  if (tap) {
    await open.tap();
    await kind.tap();
  } else {
    await open.click();
    await kind.click();
  }
  await expect(toast(page)).toContainText('Fächer: Wochentage');
  await gotoReady(page, '/');
  const before = await cellState(page);
  expect(before.frames.map((f) => f.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
  if (before.free.length) {
    await removeStored(page, before.free);
    await gotoReady(page, '/');
  }
  const s = await cellState(page);
  expect(s.free, '„Allgemein“ empty').toEqual([]);
  // the cell is the row's tallest: „+ Element“ right under the last frame (6 px mouse, 9 px touch)
  const last = s.frames[s.frames.length - 1].box;
  expect(s.field.y - (last.y + last.h), '„+ Element“ right under the last frame').toBeLessThanOrEqual(tap ? 9.5 : 6.5);
  // the lowest frame that holds a card
  const from = [...s.frames].reverse().find((f) => f.ids.length > 0);
  expect(from, 'a card in a compartment').toBeTruthy();
  const card = await boxOf(page.locator(`${SCENE} [data-itemid="${from!.ids[0]}"][data-inline="1"]`));
  return { id: from!.ids[0], frame: from!.label, card: { x: card.x, y: card.y, w: card.width, h: card.height } };
}

/** „Rückgängig“ in the toast – tapped at the touch, as the touch case of r12-p05 does (a mouse click there did not undo). */
async function undo(page: Page, touch: boolean): Promise<void> {
  const button = toast(page).getByRole('button', { name: 'Rückgängig' });
  if (touch) await button.tap();
  else await button.click();
}

/** The visible „Löschen“ fields (opacity) – keys of those above 0.5. */
async function shownZones(page: Page): Promise<string[]> {
  return page.locator(`${SCENE} [data-deletezone]`).evaluateAll((els) => els.filter((e) => Number(getComputedStyle(e).opacity) > 0.5).map((e) => e.getAttribute('data-deletezone') ?? ''));
}

/** Opacity of the band's name „Allgemein“ in the cell (FreeBand). */
async function bandName(page: Page): Promise<number> {
  return page.evaluate(
    ({ scene, week }) => {
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`)!;
      const el = [...row.querySelectorAll('div')].find((d) => d.childElementCount === 1 && (d.textContent ?? '').trim() === 'Allgemein');
      return el ? Number(getComputedStyle(el).opacity) : -1;
    },
    { scene: SCENE, week: W41 },
  );
}

/** Pointer: mouse (press, 4 short moves to lift) or touch over CDP (hold 450 ms on the card body). */
interface Hand {
  down(p: Point): Promise<void>;
  move(from: Point, to: Point, steps: number): Promise<Point>;
  up(): Promise<void>;
}

function mouseHand(page: Page): Hand {
  return {
    async down(p) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      for (let i = 1; i <= 4; i++) {
        await page.mouse.move(p.x, p.y + i);
        await page.waitForTimeout(16);
      }
    },
    async move(from, to, steps) {
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
        await page.waitForTimeout(16);
      }
      return to;
    },
    async up() {
      await page.mouse.up();
    },
  };
}

function touchHand(page: Page, cdp: CDPSession): Hand {
  return {
    async down(p) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await page.waitForTimeout(450);
    },
    async move(from, to, steps) {
      for (let i = 1; i <= steps; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }] });
        await page.waitForTimeout(16);
      }
      return to;
    },
    async up() {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
  };
}

/**
 * Frühprüfung (b) and (c): lifted, exactly one „Löschen“ (the source cell's) and the band „Allgemein“ open below the frames; straight
 * down into the band: „Allgemein“, never deleted; again, on down onto „Löschen“: deleted, undo brings it back.
 */
async function straightDown(page: Page, hand: Hand, touch: boolean): Promise<void> {
  const { id, frame, card } = await setUp(page, touch);
  const zoneKey = `${W41}/${(await cellState(page)).col}`;
  const grip = { x: card.x + card.w * 0.25, y: card.y + card.h / 2 };
  await hand.down(grip);
  await page.waitForTimeout(400);
  // (c) one „Löschen“, at the source cell; the band „Allgemein“ is open, „Löschen“ below it
  await expect.poll(() => shownZones(page), 'one „Löschen“, in the source cell').toEqual([zoneKey]);
  await expect.poll(() => bandName(page), 'the band’s name shows').toBe(1);
  const lifted = await cellState(page);
  const last = lifted.frames[lifted.frames.length - 1].box;
  const bandTop = last.y + last.h + 6;
  expect(lifted.field.y - bandTop, 'the band lies between the last frame and „Löschen“').toBeGreaterThanOrEqual(touch ? 38 : 26);
  // straight down into the middle of the band, held, released: „Allgemein“ – the zone is never filled on the way
  const into = { x: grip.x, y: (bandTop + lifted.field.y) / 2 };
  await hand.move(grip, into, 30);
  await page.waitForTimeout(300);
  expect(await shownZones(page), 'still one „Löschen“').toEqual([zoneKey]);
  const fill = await page.locator(`${SCENE} [data-deletezone="${zoneKey}"]`).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(fill === 'transparent' || /rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(fill), '„Löschen“ not hovered').toBe(true);
  await hand.up();
  await expect(toast(page)).toContainText(`Aus Fach „${frame}“ genommen · Datum entfernt`);
  await expect(page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`)).toHaveCount(1);
  await page.waitForTimeout(600);
  const after = await cellState(page);
  expect(after.free, 'in „Allgemein“').toEqual([id]);
  await expect.poll(() => shownZones(page), 'back to „+ Element“').toEqual([]);
  await undo(page, touch);
  await expect.poll(async () => (await cellState(page)).free).toEqual([]);
  await page.waitForTimeout(500);
  // again, on down onto „Löschen“ as it stands after the lift: deleted
  const again = (await cellState(page)).frames.find((f) => f.ids.includes(id))!;
  const box = await boxOf(page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`));
  const grip2 = { x: box.x + box.width * 0.25, y: box.y + box.height / 2 };
  expect(again.label).toBe(frame);
  await hand.down(grip2);
  await page.waitForTimeout(400);
  const field = (await cellState(page)).field;
  // r14-gl5 Sammelrunde (R14-GL8-B1; GL8 rule b, GPV1: only the drawn band counts): a gap that opens in a frame on the way moves
  // „Löschen“ down – most of the way to it as it stood at the lift, then read it again and the last steps onto it as it stands now
  const near = { x: grip2.x, y: grip2.y + (field.y + field.h / 2 - grip2.y) * 0.8 };
  await hand.move(grip2, near, 32);
  await page.waitForTimeout(300);
  const now = (await cellState(page)).field;
  await hand.move(near, { x: grip2.x, y: now.y + now.h / 2 }, 8);
  await page.waitForTimeout(300);
  await hand.up();
  await expect(toast(page)).toContainText('Element gelöscht');
  await expect(page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`)).toHaveCount(0);
  await undo(page, touch);
  await expect(page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`)).toHaveCount(1);
}

/**
 * W2 (Z2): at a row's edge „Löschen“ stands at the hand (the pointer's cell) and the gap where the card would land (the ghost's
 * centre) – possibly the next row's cell. The tallest card of KW 41 gripped at its top, the pointer 12 px above the neighbour
 * cell's field: exactly one „Löschen“, in the pointer's cell, never filled; released there, the card lands where its gap was –
 * nothing deleted.
 */
async function rowEdge(page: Page, hand: Hand): Promise<void> {
  await gotoReady(page, '/');
  // the KW-41 fields at 65 % of the scroll area (at the iPad a row may be taller than the view)
  await page.evaluate(
    ({ scene, week }) => {
      let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      const r = n!.getBoundingClientRect();
      const z = document.querySelector(`${scene} [data-deletezone^="${week}/"]`)!.getBoundingClientRect();
      n!.scrollTop += z.top - (r.top + r.height * 0.65);
    },
    { scene: SCENE, week: W41 },
  );
  await page.waitForTimeout(600);
  const pick = await page.evaluate(
    ({ scene, week }) => {
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`)!;
      const zones = [...row.querySelectorAll('[data-deletezone]')].map((z) => ({ key: z.getAttribute('data-deletezone') ?? '', r: z.getBoundingClientRect() }));
      const cards = [...row.querySelectorAll('[data-itemid][data-inline="1"]')].map((c) => ({ id: c.getAttribute('data-itemid') ?? '', r: c.getBoundingClientRect() }));
      let best: { id: string; card: Box; zone: Box; key: string } | null = null;
      for (let i = 0; i + 1 < zones.length; i++) {
        const z = zones[i];
        const n = zones[i + 1];
        if (n.r.right > innerWidth - 10 || n.r.top > innerHeight - 160) continue;
        for (const c of cards) {
          const cx = c.r.left + c.r.width / 2;
          if (cx < z.r.left || cx > z.r.right || c.r.top < 150) continue;
          if (!best || c.r.height > best.card.h) best = { id: c.id, card: { x: c.r.left, y: c.r.top, w: c.r.width, h: c.r.height }, zone: { x: n.r.left, y: n.r.top, w: n.r.width, h: n.r.height }, key: n.key };
        }
      }
      return best;
    },
    { scene: SCENE, week: W41 },
  );
  expect(pick, 'a card in KW 41 with a neighbour cell whose field is in view').not.toBeNull();
  const grip = { x: pick!.card.x + pick!.card.w * 0.25, y: pick!.card.y + 5 };
  await hand.down(grip);
  await page.waitForTimeout(300);
  const to = { x: pick!.zone.x + pick!.zone.w / 2, y: pick!.zone.y - 12 };
  await hand.move(grip, to, 30);
  await page.waitForTimeout(500);
  // the pointer's cell shows „Löschen“, only it, not filled (the pointer is above its strip – and above the touch area)
  await expect.poll(() => shownZones(page), 'one „Löschen“, at the hand').toEqual([pick!.key]);
  const fill = await page.locator(`${SCENE} [data-deletezone="${pick!.key}"]`).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(fill === 'transparent' || /rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(fill), '„Löschen“ not hovered').toBe(true);
  // where the gap is: the dragged card's placeholder (its own element) in the neighbour column, this row or the next
  const holder = await boxOf(page.locator(`${SCENE} [data-itemid="${pick!.id}"][data-inline="1"]`));
  const gapWeek = await page.locator(`${SCENE} [data-itemid="${pick!.id}"][data-inline="1"]`).evaluate((el) => el.closest('[data-boardweek]')?.getAttribute('data-boardweek') ?? '');
  expect(holder.x + holder.width / 2, 'the gap in the neighbour column').toBeGreaterThan(pick!.zone.x);
  expect(holder.x + holder.width / 2).toBeLessThan(pick!.zone.x + pick!.zone.w);
  expect(['2026-W41', '2026-W42']).toContain(gapWeek);
  await hand.up();
  await page.waitForTimeout(700);
  await expect(page.locator(`${SCENE} [data-itemid="${pick!.id}"][data-inline="1"]`), 'nothing deleted').toHaveCount(1);
  const landed = await boxOf(page.locator(`${SCENE} [data-itemid="${pick!.id}"][data-inline="1"]`));
  expect(landed.x + landed.width / 2, 'landed in the neighbour column').toBeGreaterThan(pick!.zone.x);
  expect(landed.x + landed.width / 2).toBeLessThan(pick!.zone.x + pick!.zone.w);
}

/**
 * V294 (N056 point 12; FS-E3): the board starts with
 * KW 41 at the top (the fixture clock), its first row is 52 weeks back – 2025-W41 since r14-gf15 (Auftrag GF15 requirement 4,
 * Systemanalyse N3; before: 2026-W01); „Aktuelle KW“ leads back from there.
 */
/**
 * R14-GLN-B1 (bug hunt after the acceptance of Los 1.1-GL): at scroll 0 the board loads a year more above (r14-hw); since r14-gl5 the new
 * weeks render in a transition, and the growth's layout comes later – under load 0.5–0.8 s. „Aktuelle KW“ pressed meanwhile aimed at
 * another week's row of the transition's layout, and the growth's publish added the rows above to the glide's target: the board stood
 * at KW 37, the button stayed. The CPU slowed down (×6) makes that time reliable; the device log tells that the press came in it.
 */
async function currentWeekWhileGrowing(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__APP_DEVICE_LOG__ = true;
  });
  await gotoReady(page, '/');
  const log = () => page.evaluate(() => (window as unknown as { __appDeviceLog?: () => string }).__appDeviceLog?.() ?? '');
  // the start position first (the start anchor would set the board back)
  const head = await boxOf(page.locator(`${SCENE} [data-colhead]`).first());
  await expect.poll(async () => Math.round((await boxOf(page.locator(`${SCENE} [data-boardweek="${W41}"]`))).y - (head.y + head.height)), 'KW 41 at the top').toBe(0);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    // all the way up until the growth has begun (its layout not yet published) – again while the start's settling set the board back
    // (under a parallel run's load it still ran); then the press
    const up = (scene: string) => {
      const text = (window as unknown as { __appDeviceLog?: () => string }).__appDeviceLog?.() ?? '';
      if (/ grow /.test(text)) return true;
      const el = [...document.querySelector(scene)!.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10)!;
      if (el.scrollTop > 0) el.scrollTop = 0;
      return false;
    };
    await expect.poll(() => page.evaluate(up, SCENE), { timeout: 20_000, intervals: [20] }).toBe(true);
    await currentWeekButton(page).click();
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await cdp.detach();
  }
  await expect(currentWeekButton(page)).toHaveCount(0, { timeout: 5000 });
  const kw41 = await boxOf(page.locator(`${SCENE} [data-boardweek="${W41}"]`));
  expect(Math.abs(kw41.y - (head.y + head.height)), 'KW 41 right under the heads').toBeLessThan(2);
  // the press came while the growth waited for its layout: the growth's publish set the week (handedWeek), it kept no row
  const text = await log();
  const press = text.indexOf('cause=scrollToWeek ');
  expect(press, 'the press is in the log').toBeGreaterThan(text.indexOf(' grow '));
  expect(text.slice(press), `the growth's publish after the press (log: ${text.split('\n').slice(-12).join(' | ')})`).toMatch(/cause=handedWeek/);
}

async function pastToYearStart(page: Page, touch: boolean): Promise<void> {
  await gotoReady(page, '/');
  const row = (week: string) => page.locator(`${SCENE} [data-boardweek="${week}"]`);
  const head = await boxOf(page.locator(`${SCENE} [data-colhead]`).first());
  const kw41 = await boxOf(row(W41));
  expect(kw41.y, 'KW 41 at the top').toBeGreaterThanOrEqual(head.y + head.height - 1);
  expect(kw41.y).toBeLessThan(head.y + head.height + 60);
  // all the way up: the board's scroll area to 0 – the row under the heads is 52 weeks back. L-78 with E43 (SA-N3), as in
  // wochen-beschriftung: since r14-hw the window grows there and the row in view keeps its place, so earlier rows are mounted above
  // the view (until then the first mounted row was this one)
  await page.evaluate((scene) => {
    const el = [...document.querySelector(scene)!.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10)!;
    el.scrollTop = 0;
  }, SCENE);
  await page.waitForTimeout(600);
  const first = await page.evaluate((scene) => {
    const heads = document.querySelector(`${scene} [data-colhead]`)!.getBoundingClientRect().bottom;
    const rows = [...document.querySelectorAll(`${scene} [data-boardweek]`)].map((r) => ({ week: r.getAttribute('data-boardweek') ?? '', rect: r.getBoundingClientRect() }));
    rows.sort((a, b) => a.rect.top - b.rect.top);
    return rows.find((r) => r.rect.bottom > heads + 2)?.week;
  }, SCENE);
  expect(first, 'the first row in view').toBe('2025-W41');
  await expect(row('2025-W41')).toBeInViewport();
  // back to the current week
  const button = currentWeekButton(page);
  await expect(button).toHaveAccessibleName('Aktuelle KW 41, nach unten');
  if (touch) await button.tap();
  else await button.click();
  await expect(currentWeekButton(page)).toHaveCount(0, { timeout: 5000 });
  await expect(row(W41)).toBeInViewport();
}

test.describe('r12fs/fs2 · Ziehen am Board: ein „Löschen“, das Band „Allgemein“ (Maus 1440)', { tag: ['@desktop', '@board', '@faecher'] }, () => {
  test('aus einem Fach gerade nach unten: beim Heben genau ein „Löschen“ und das Band „Allgemein“; dort landet es, nie gelöscht; weiter unten auf „Löschen“ gelöscht', async ({ page }) => {
    await straightDown(page, mouseHand(page), false);
  });

  test('Zeilengrenze (W2): „Löschen“ steht an der Hand in der Zeigerzelle, die Lücke dort, wo das Kasterl landet; Loslassen löscht nichts', async ({ page }) => {
    await rowEdge(page, mouseHand(page));
  });

  test('Vergangenheit (V294, r14-gf15): Start mit KW 41 oben; ganz oben steht 2025-W41; „Aktuelle KW“ führt zurück', async ({ page }) => {
    await pastToYearStart(page, false);
  });
  test('„Aktuelle KW“, während das Board oben ein Jahr nachlädt (R14-GLN-B1): KW 41 steht oben, der Knopf geht', async ({ page }) => {
    await currentWeekWhileGrowing(page);
  });

  test('kein React-Render je Drag-Frame mit Fächern: über Fächer, das Band „Allgemein“, „Löschen“ und zurück bleiben Fächer, Band, Zellen, Felder, Kasterl, Zeilen, Board und Geist still; der Drop rendert (Gegenfall)', async ({ page }) => {
    const names = ['Board', 'WeekRowImpl', 'CardImpl', 'CellBackgroundImpl', 'AddFieldImpl', 'SlotFrameImpl', 'FreeBandImpl', 'DragLayer'];
    await installRenderCounter(page, names);
    const { id } = await setUp(page, false);
    // r13-u7: the frames of „Wochentage“ carry the date and are taller – the top of KW 43 came to lie at the window's bottom edge
    // (893 of 900 px), and a row that crosses that edge while the drag reflows the cell mounts once (a Board render, no row and
    // no frame per drag frame). 100 px further down no row edge lies near the window's edges; the count below stays exact.
    await page.evaluate((scene) => {
      const el = [...document.querySelector(scene)!.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10 && !!e.querySelector('[data-boardweek]'))!;
      el.scrollTop += 100;
    }, SCENE);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(600);
    const card = await boxOf(page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`)).then((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height }));
    const hand = mouseHand(page);
    const grip = { x: card.x + card.w * 0.25, y: card.y + card.h / 2 };
    await hand.down(grip);
    // the lift renders once (ghost, source row, placeholder) – count from here on
    await page.waitForTimeout(500);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);
    const s = await cellState(page);
    const top = s.frames[0].box;
    // up over the compartments above (clear of the top auto-scroll band: a scroll mounts other rows – a render, but not one per
    // frame of the drag), down through every frame into the band, onto „Löschen“, back up into the band
    let at = await hand.move(grip, { x: grip.x, y: Math.max(top.y + top.h / 2, 230) }, 15);
    at = await hand.move(at, { x: grip.x, y: s.field.y + s.field.h / 2 }, 40);
    await page.waitForTimeout(200);
    expect(await shownZones(page)).toHaveLength(1);
    const last = s.frames[s.frames.length - 1].box;
    await hand.move(at, { x: grip.x, y: last.y + last.h + 18 }, 15);
    await page.waitForTimeout(200);
    const counts = await readRenderCount(page);
    expect(counts, `renders while dragging ${JSON.stringify(counts)}`).toEqual(Object.fromEntries([['commits', 0], ...names.map((n) => [n, 0])]));
    // the drop into „Allgemein“ commits: the board renders (the zero above counts only beside this)
    await hand.up();
    await expect(toast(page)).toContainText('genommen · Datum entfernt');
    await expect.poll(async () => (await readRenderCount(page)).Board, 'the drop renders the board').toBeGreaterThan(0);
  });
});

test.describe('r12fs/fs2 · Ziehen am Board: ein „Löschen“, das Band „Allgemein“ (Touch 1024)', { tag: ['@tablet', '@board', '@faecher'] }, () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });
  test('aus einem Fach gerade nach unten (Finger): genau ein „Löschen“, Band „Allgemein“; dort landet es, nie gelöscht; weiter unten gelöscht', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await straightDown(page, touchHand(page, cdp), true);
  });
});

test.describe('r12fs/fs2 · Ziehen am Board: ein „Löschen“, das Band „Allgemein“ (iPad 820)', { tag: ['@ipad', '@board', '@faecher'] }, () => {
  test('aus einem Fach gerade nach unten (Finger): genau ein „Löschen“, Band „Allgemein“; dort landet es, nie gelöscht; weiter unten gelöscht', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await straightDown(page, touchHand(page, cdp), true);
  });

  test('Zeilengrenze (W2, Finger): „Löschen“ an der Hand, die Lücke am Landeplatz; Loslassen löscht nichts', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await rowEdge(page, touchHand(page, cdp));
  });

  test('Vergangenheit (V294, r14-gf15, Finger): Start mit KW 41 oben; ganz oben steht 2025-W41; „Aktuelle KW“ führt zurück', async ({ page }) => {
    await pastToYearStart(page, true);
  });
});
