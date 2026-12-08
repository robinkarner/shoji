// kasterl-zeichen (r13-kh1, Auftrag runde13-feinschliff Paket KH1 Anf. 1 bis 3 and 7; Robin N162 V527 „das Wiederholungssymbol,
// also diese Pfeile, die sind irgendwie da noch in der Ecke … muss dieses Symbol auch in die Mitte und schön zentriert werden“):
// `Repeat` on the axis of its sign (KH1-E1, core/layout/routineCard repeatPlace).
// - Cases (Ist-Stand of the package): (a) a routine with one day and a meta line („Wocheneinkauf“ Sa 10:00–11:00), (b) one without a
//   day and without a meta line, (c) with points in the current week, (d) with points in another week, (e) an appointment series
//   with two days a week; (g) a routine with one day, counted, with a goal (flame and goal in the meta line, R13-W2-B9).
// - z1: the middle of `Repeat` ± 1 px on the middle of the circle or the calendar sign (a, b, e), of the head (c, d; in c ± 1 px
//   above the today row's circle), in the ghost ± 1 px as at the card; z2: nothing covered (title, meta line, circle; r14-ks: no
//   grip dots at all, E22),
//   the title's width as before (± 0 px: the reserve of `Repeat`); z3: a click or tap on it selects, ticks nothing, hidden from
//   assistive tech; z5: no card loses its date to the reserve. In a cell with compartments as in one without, at every form factor
//   (1440, 1024, iPad 820 and 1180, the phone; r14-ks, L-78: without the mobile web's 44-px grip, the title as wide as natively).
// - Calendar and the other places (requirement 3, measured, unchanged): `Repeat` ± 1 px on the middle of its line in the block of a
//   week item with one day, the rule line of a routine day's card, before the series' note in the details; the tray chip shows none.
// Test data: `?seed=42&weeks=6&cols=2&perCell=3` – col-1 „Interessen/Projekte“, col-2 „Medizin“; today Friday 2026-10-09 (KW 41).

import type { Locator, Page } from '@playwright/test';

import { cardTextWidth } from '../../src/core/layout/cardCheckbox';
import type { Density } from '../../src/core/layout/density';
import { routineExtraHeight, routineTitleExtra, routineShape } from '../../src/core/layout/routineCard';
import { boxOf, expect, gotoReady, type Point, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SEED = '/?seed=42&weeks=6&cols=2&perCell=3';
const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const W42 = '2026-W42';

const weekly = (id: string, title: string, over: object = {}) => ({ id, seriesId: id, title, columnId: 'col-1', unit: 'week', every: 1, from: '2026-09-14', createdAt: 1, updatedAt: 1, ...over });
const GOAL = { target: 12, since: '2026-09-14', atGoal: 'continue' };
const RULES = [
  weekly('ka', 'Wocheneinkauf', { weekdays: [6], start: '10:00', end: '11:00' }),
  weekly('kb', 'Steuererklärung'),
  weekly('kc', 'Laufen', { weekdays: [1, 3, 5], counts: true, goal: GOAL }),
  weekly('ke', 'Kurs', { kind: 'event', weekdays: [2, 4], start: '18:00', end: '19:00' }),
  weekly('kg', 'Wochenrückblick', { weekdays: [5], counts: true, goal: GOAL }),
  // the same in the column with compartments (col-2, its „Allgemein“)
  weekly('kaf', 'Wocheneinkauf', { weekdays: [6], start: '10:00', end: '11:00', columnId: 'col-2' }),
  weekly('kef', 'Kurs', { kind: 'event', weekdays: [2, 4], start: '18:00', end: '19:00', columnId: 'col-2' }),
];
const TITLES: Record<string, string> = { ka: 'Wocheneinkauf', kb: 'Steuererklärung', kc: 'Laufen', ke: 'Kurs', kg: 'Wochenrückblick', kaf: 'Wocheneinkauf', kef: 'Kurs' };

type Box = { l: number; t: number; r: number; b: number; w: number; h: number };
const midY = (b: Box) => (b.t + b.b) / 2;
const midX = (b: Box) => (b.l + b.r) / 2;
const overlaps = (a: Box, b: Box) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

/**
 * The rules in the database, col-2 with two compartments, then the app loads again (without the seed's query, which would load the
 * test data anew) and plans the week items.
 */
async function scene(page: Page, url = '/', rules: readonly { id: string }[] = RULES, seed = SEED): Promise<void> {
  await gotoReady(page, seed);
  await page.evaluate(async (rules) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    await new Promise<void>((ok, bad) => {
      const tx = db.transaction(['recurrences', 'columns'], 'readwrite');
      for (const r of rules) tx.objectStore('recurrences').put(r);
      const cols = tx.objectStore('columns');
      const get = cols.get('col-2');
      get.onsuccess = () => cols.put({ ...get.result, slots: [{ id: 'kz-1', label: 'Kraft' }, { id: 'kz-2', label: 'Ausdauer' }] });
      tx.oncomplete = () => ok();
      tx.onerror = () => bad(tx.error);
    });
    db.close();
  }, rules);
  await gotoReady(page, url);
  if (url === '/') {
    if (rules.some((r) => r.id === 'kc')) await expect(page.locator(`${SCENE} [data-routinesigns="kc"]`).first()).toBeAttached({ timeout: 30_000 });
  } else await expect(page.locator(`${SCENE} [data-calpage="current"] [data-routineday]`).first()).toBeVisible({ timeout: 30_000 });
}

/** The card of a week item: the board's focusable wrapper, on the phone at the touch the card view (its name starts with the title). */
function cardOf(page: Page, sid: string, week = W41): Locator {
  const board = page.locator(`${SCENE} [data-itemid="${sid}~${week}"]`);
  const phone = page.locator(`${SCENE} [data-mpage="${week}"] [role="button"][aria-label^="${TITLES[sid]},"]`).filter({ has: page.locator(`[data-routinesigns="${sid}"]`) });
  return board.or(phone).first();
}

interface SignFacts {
  card: Box;
  repeat: Box;
  /** The circle's face, the calendar sign, or the today row's circle (with points). */
  mark: Box | null;
  today: Box | null;
  title: Box;
  titleText: Box[];
  metaText: Box[];
  grip: Box[];
  /** r14-gp (E35): the corner dots' box (top right in the padding), null where the card has none (the phone). */
  corner: Box | null;
  /** The meta line's date shows at least its weekday (two letters). */
  dateShown: boolean | null;
  hidden: string | null;
}

async function signFacts(page: Page, sid: string, week = W41): Promise<SignFacts> {
  const c = cardOf(page, sid, week);
  await c.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  return c.evaluate((el, id) => {
    const R = (e: Element | DOMRect): Box => {
      const r = e instanceof Element ? e.getBoundingClientRect() : e;
      return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
    };
    // drawn text only: the screen readers' text of flame and goal (1 px, opacity 0) is no text on the card
    const drawn = (e: Element) => {
      if (e.getBoundingClientRect().width <= 1) return false;
      for (let a: Element | null = e; a && a !== el; a = a.parentElement) if (getComputedStyle(a).opacity === '0') return false;
      return true;
    };
    const texts = (e: Element, below = Infinity) => {
      if (!drawn(e)) return [];
      const range = document.createRange();
      range.selectNodeContents(e);
      return [...range.getClientRects()].filter((r) => r.width > 0.5 && r.top < below - 0.5).map(R);
    };
    const wrap = el.closest('[style*="translate"]') ?? el.parentElement!;
    const root = el.hasAttribute('data-itemid') ? el.firstElementChild! : el;
    const title = el.querySelector('[data-cardtitle]')!;
    const body = [...root.children].find((ch) => ch.contains(title))!;
    const kids = [...body.children];
    const at = kids.findIndex((k) => k.contains(title));
    const after = kids.slice(at + 1).filter((k) => k.getBoundingClientRect().height > 0 && (k.children.length > 0 || (k.textContent ?? '') !== ''));
    const metaText = after.flatMap((m) => {
      const box = m.getBoundingClientRect();
      return [m, ...m.querySelectorAll('*')].filter((x) => x.children.length === 0 && (x.textContent ?? '').trim() !== '').flatMap((x) => texts(x, box.bottom));
    });
    // the date: the first text of the meta line (its weekday), at least two letters drawn
    let dateShown: boolean | null = null;
    for (const x of after[0] ? [after[0], ...after[0].querySelectorAll('*')] : []) {
      // the text node that starts with the weekday („Sa 10:00–11:00“: „Sa “ before the time's own span); r14-gf9 (Robin N220): today
      // and tomorrow by their word („morgen · 10:00–11:00“)
      const node = [...x.childNodes].find((nd) => nd.nodeType === 3 && /^(Mo|Di|Mi|Do|Fr|Sa|So|heute|morgen)\b/.test((nd.textContent ?? '').trim()));
      if (!node) continue;
      const range = document.createRange();
      range.setStart(node, 0);
      range.setEnd(node, Math.min(2, node.textContent?.length ?? 0));
      const r = range.getBoundingClientRect();
      // r14-gf9: a clock time draws its parts apart (MetaTime) – a day that gave way stands in a line its box cuts off
      const line = (x.closest('[data-metatime]') ?? x).getBoundingClientRect();
      dateShown = r.width > 4 && r.right <= x.getBoundingClientRect().right + 0.5 && r.top >= line.top - 0.5 && r.bottom <= line.bottom + 0.5;
      break;
    }
    const repeatEl = el.querySelector(`[data-routinesigns="${id}"]`)!;
    const mark = wrap.querySelector('[data-checkfor] > div') ?? wrap.querySelector('[data-eventmark] svg') ?? wrap.querySelector('[data-routinedisplay] > div');
    const today = wrap.querySelector('[data-routinecheck] > div');
    // r14-gp (E35, Robin N265; L-78): the corner dots in the card's padding (`data-gripdots`) are no grip – apart, they must not
    // cover `Repeat` either
    const grip = [...el.querySelectorAll('div'), ...wrap.querySelectorAll('[aria-label="Griff zum Verschieben"] div')]
      .filter((d) => {
        const r = d.getBoundingClientRect();
        return r.width === 2 && r.height === 2 && Number(getComputedStyle(d).opacity) > 0 && !d.closest('[data-gripdots]');
      })
      .map(R);
    const cornerEl = el.querySelector('[data-gripdots]');
    return { card: R(el), repeat: R(repeatEl), mark: mark ? R(mark) : null, today: today ? R(today) : null, title: R(title), titleText: texts(title), metaText, grip, corner: cornerEl ? R(cornerEl) : null, dateShown, hidden: repeatEl.closest('[aria-hidden="true"]') ? 'true' : null };
  }, sid);
}

/** z1 and z2 for one case; `density` of the form factor (r14-ks: the title's width the same in every input mode – no grip). */
function expectOnAxis(f: SignFacts, kind: 'mark' | 'head', o: { density: Density; rows?: 1 | 2; name: string }): void {
  if (kind === 'mark') {
    expect(f.mark, `${o.name}: sein Zeichen`).not.toBeNull();
    expect(Math.abs(midY(f.repeat) - midY(f.mark!)), `${o.name}: z1 Repeat auf der Mitte von Kreis bzw. Kalender-Zeichen`).toBeLessThanOrEqual(1);
    expect(f.repeat.r, `${o.name}: links vom Zeichen`).toBeLessThanOrEqual(f.mark!.l + 0.5);
    // z2: the title's width as before – the card's text width less the reserve of `Repeat`
    const want = cardTextWidth(f.card.w) - routineTitleExtra(routineShape({ points: false, current: false, counts: false }));
    expect(Math.abs(f.title.w - want), `${o.name}: z2 Titelbreite wie vorher (${f.title.w} vs ${want})`).toBeLessThanOrEqual(0.5);
  } else {
    const head = f.card.t + (f.card.h - routineExtraHeight(o.rows ?? 1, o.density)) / 2;
    expect(Math.abs(midY(f.repeat) - head), `${o.name}: z1 Repeat auf der Mitte des Kopfs`).toBeLessThanOrEqual(1);
    if (f.today) expect(Math.abs(midX(f.repeat) - midX(f.today)), `${o.name}: z1 über dem Kreis der Heute-Zeile`).toBeLessThanOrEqual(1);
  }
  for (const t of [...f.titleText, ...f.metaText]) expect(overlaps(f.repeat, t), `${o.name}: z2 Repeat überdeckt keinen Text`).toBe(false);
  if (f.mark) expect(overlaps(f.repeat, f.mark), `${o.name}: z2 Repeat neben dem Kreis`).toBe(false);
  if (f.today) expect(overlaps(f.repeat, f.today), `${o.name}: z2 Repeat über dem Kreis der Heute-Zeile`).toBe(false);
  // r14-ks (E22, Robin N236; L-78: before „Repeat beside the grip dots“): no grip dots, in every input mode; r14-gp (E35, N265): the
  // corner dots stand apart from `Repeat`
  expect(f.grip, `${o.name}: keine Griff-Punkte`).toHaveLength(0);
  if (f.corner) expect(overlaps(f.repeat, f.corner), `${o.name}: Repeat neben den Eckpunkten`).toBe(false);
  expect(f.repeat.r, `${o.name}: im Kasterl`).toBeLessThanOrEqual(f.card.r + 0.5);
  expect(f.repeat.b, `${o.name}: im Kasterl`).toBeLessThanOrEqual(f.card.b + 0.5);
  expect(f.hidden, `${o.name}: Repeat für Bedienhilfen verborgen`).toBe('true');
}

/** All cases at one form factor: a, b, e, g on their sign's axis, c and d on the head's middle; the same in the cell with compartments. */
async function expectCases(page: Page, density: Density): Promise<void> {
  for (const sid of ['ka', 'kb', 'ke', 'kg', 'kaf', 'kef']) expectOnAxis(await signFacts(page, sid), 'mark', { density, name: sid });
  expectOnAxis(await signFacts(page, 'kc'), 'head', { density, rows: 2, name: 'c' });
  expectOnAxis(await signFacts(page, 'kc', W42), 'head', { density, rows: 1, name: 'd' });
  // z5: no card loses its date to the reserve
  for (const sid of ['ka', 'kg', 'kaf']) {
    const f = await signFacts(page, sid);
    expect(f.dateShown, `${sid}: z5 der Wochentag bleibt sichtbar`).toBe(true);
  }
}

test.describe('kasterl-zeichen · Maus 1440', { tag: ['@desktop', '@board'] }, () => {
  test('Fälle a bis e: Repeat auf der Achse seines Zeichens, nichts überdeckt, Titelbreite wie vorher, kein Datum verloren (z1, z2, z5)', async ({ page }) => {
    await scene(page);
    await expectCases(page, 'compact');
  });

  test('z3: ein Klick auf Repeat wählt das Kasterl und hakt nichts ab', async ({ page }) => {
    await scene(page);
    const f = await signFacts(page, 'ka');
    await page.mouse.click(midX(f.repeat), midY(f.repeat));
    await expect(page.locator('[data-panel="details"]').filter({ visible: true }).first()).toHaveAttribute('data-detailsitem', `ka~${W41}`);
    await expect(cardOf(page, 'ka')).not.toHaveAttribute('aria-label', /, erledigt/);
  });

  test('Geist beim Heben: Repeat steht im Geist, wo es am Kasterl stand (± 1 px) – Fall a, Fall c (mit Punkten) und ein angehobenes Kasterl (b)', async ({ page }) => {
    // R13-KH1-B4: before only case a; c (the head over the points) and b (raised to the rest height in a cell without compartments)
    await scene(page);
    const ghost = page.locator('[data-dragghost]');
    for (const sid of ['ka', 'kc', 'kb']) {
      const f = await signFacts(page, sid);
      if (sid === 'kb') expect(f.card.h, 'b: angehoben auf die Ruhehöhe').toBeGreaterThan(f.title.h + 16);
      const atRest = { x: midX(f.repeat) - f.card.l, y: midY(f.repeat) - f.card.t };
      // pressed on the title's line (in c the points lie below it)
      const from: Point = { x: f.card.l + 30, y: midY(f.title) };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 8, from.y + 8, { steps: 4 });
      await page.mouse.move(from.x + 40, from.y + 50, { steps: 8 });
      await expect.poll(() => ghost.evaluate((g) => Number(getComputedStyle(g).opacity))).toBeGreaterThan(0.9);
      const inGhost = await ghost.evaluate((g) => {
        const old = g.style.transform;
        g.style.transform = 'none';
        try {
          const box = g.getBoundingClientRect();
          const r = g.querySelector('[data-routinesigns]')!.getBoundingClientRect();
          return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top };
        } finally {
          g.style.transform = old;
        }
      });
      await page.mouse.move(from.x, from.y, { steps: 6 });
      await page.mouse.up();
      expect(Math.abs(inGhost.x - atRest.x), `${sid}: Geist x`).toBeLessThanOrEqual(1);
      expect(Math.abs(inGhost.y - atRest.y), `${sid}: Geist y`).toBeLessThanOrEqual(1);
      await expect.poll(() => ghost.evaluateAll((gs) => gs.filter((g) => Number(getComputedStyle(g).opacity) > 0.01).length), { message: `${sid}: gelandet` }).toBe(0);
    }
  });
});

test.describe('kasterl-zeichen · Maus 1024', { tag: ['@tablet', '@board'] }, () => {
  test('Fälle a bis e bei 1024 px (z1, z2, z5)', async ({ page }) => {
    await scene(page);
    await expectCases(page, 'compact');
  });
});

test.describe('kasterl-zeichen · iPad', { tag: ['@ipad', '@board'] }, () => {
  for (const [w, h] of [
    [820, 1180],
    [1180, 820],
  ] as const) {
    test(`Fälle a bis e bei ${w} px Touch (z1, z2, z5)`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await scene(page);
      // the web at the touch: since r14-ks no grip – the title as wide as natively and with the mouse
      await expectCases(page, 'comfortable');
      if (w === 820) {
        // readable at the touch: the title beside `Repeat`, the meta line with its reserve; the circle a 44-px target
        await expectLesbar(cardOf(page, 'ka').locator('[data-cardtitle]'), { name: 'Titel neben Repeat' });
        await expectLesbar(cardOf(page, 'kg').locator('[data-cardtitle]'), { name: 'Titel mit Flamme und Ziel' });
        await expectTouchZiel(page.locator(`${SCENE} [data-checkfor="ka~${W41}"]`), 44, { name: 'Kreis neben Repeat' });
      }
    });
  }

  // R13-KH1-B3 (a finding of its own, it stood before KH1 – the reserve of r13-w2): with four columns at 820 px (as Robin's data) the
  // title beside `Repeat` was about 58 px wide, 7 characters a line, the meta line hidden – below the readability rule (120 px, 8
  // characters). Solved by r14-ks (E21, E22): three whole columns of 242 px at 820 px and no grip – the title gets about 150 px; the
  // mark (test.fail) is gone, the expectation unchanged
  test('R13-KH1-B3: schmale Spalte (820 px, vier Spalten) – der Titel neben Repeat ganz lesbar, die Meta-Zeile sichtbar', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await scene(page, '/', RULES, '/?seed=42&weeks=6&cols=4&perCell=3');
    const f = await signFacts(page, 'ka');
    test.info().annotations.push({ type: 'Titel neben Repeat', description: `Kasterl ${Math.round(f.card.w)} px, Titel ${Math.round(f.title.w)} px, Datum sichtbar ${f.dateShown}` });
    expect(f.dateShown, 'die Meta-Zeile zeigt den Wochentag').toBe(true);
    await expectLesbar(cardOf(page, 'ka').locator('[data-cardtitle]'), { name: 'Titel neben Repeat, schmale Spalte' });
  });

  // r14-ks (E22, L-78): without the grip the circle stands 17 px in (as natively and with the mouse, before 46 px beside the grip);
  // its 44-px target ends 2 px right of the middle of `Repeat` – a tap there is the card's, as in the app, and ticks nothing
  test('z3: am Touch liegt die Mitte von Repeat neben der 44-px-Trefferfläche des Kreises (wie nativ) – ein Tipp dort hakt nicht ab', async ({ page }) => {
    await scene(page);
    const f = await signFacts(page, 'ka');
    const at = await page.evaluate((p) => {
      const e = document.elementFromPoint(p.x, p.y);
      return { check: e?.closest('[data-checkfor]')?.getAttribute('data-checkfor') ?? null, signs: !!e?.closest('[data-routinesigns]'), card: !!e?.closest('[data-itemid]') };
    }, { x: midX(f.repeat), y: midY(f.repeat) });
    expect(at, 'Repeat: kein Ziel, die Fläche des Kasterl').toEqual({ check: null, signs: false, card: true });
    await page.touchscreen.tap(midX(f.repeat), midY(f.repeat));
    await page.waitForTimeout(400);
    await expect(page.locator(`${SCENE} [data-checkfor="ka~${W41}"]`)).toHaveAttribute('aria-checked', 'false');
  });
});

// r14-ks (E22, L-78): the phone without the 44-px grip – the circle at its place natively and with the mouse
test.describe('kasterl-zeichen · Handy', { tag: ['@mobile', '@handy'] }, () => {
  test('Fälle a bis e am Handy: Repeat links vom Kreis, kein Griff – nichts überdeckt (z1, z2, z5)', async ({ page }) => {
    await scene(page);
    for (const sid of ['ka', 'kb', 'ke', 'kg']) expectOnAxis(await signFacts(page, sid), 'mark', { density: 'comfortable', name: sid });
    expectOnAxis(await signFacts(page, 'kc'), 'head', { density: 'comfortable', rows: 2, name: 'c' });
    for (const sid of ['ka', 'kg']) expect((await signFacts(page, sid)).dateShown, `${sid}: z5`).toBe(true);
    // no grip; the circle stays a 44-px target beside `Repeat`; the title beside it readable
    const wrap = cardOf(page, 'ka').locator('xpath=ancestor::*[contains(@style,"translate")][1]');
    await expect(wrap.locator('[aria-label="Griff zum Verschieben"]')).toHaveCount(0);
    await expectTouchZiel(wrap.locator('[data-checkfor]'), 44, { name: 'Kreis neben Repeat' });
    await expectLesbar(cardOf(page, 'ka').locator('[data-cardtitle]'), { name: 'Titel neben Repeat' });
  });

  // r14-ks (E22, L-78): the circle 17 px in as natively – the middle of `Repeat` lies 2 px beside its 44-px target (before inside it,
  // beside the grip); `Repeat` itself takes no press
  test('z3: Repeat nimmt selbst keinen Druck; seine Mitte liegt neben der 44-px-Trefferfläche des Kreises (wie nativ)', async ({ page }) => {
    await scene(page);
    const f = await signFacts(page, 'kb');
    const at = await page.evaluate((p) => {
      const e = document.elementFromPoint(p.x, p.y);
      return { check: !!e?.closest('[data-checkfor]'), signs: !!e?.closest('[data-routinesigns]') };
    }, { x: midX(f.repeat), y: midY(f.repeat) });
    expect(at.signs, 'Repeat ist kein Ziel').toBe(false);
    expect(at.check, 'neben der Trefferfläche des Kreises').toBe(false);
  });
});

/**
 * Repeat's middle against the middle of its line: `row` = the line (a row with the sign and its text), `sign` = the sign's element in
 * it; the line's text = the first drawn text of the row outside the sign's group (its first line, by its line height).
 */
async function lineAxis(row: Locator, signSel: string): Promise<{ sign: number; line: number }> {
  return row.evaluate((el, sel) => {
    const sign = el.querySelector(sel)!;
    const svg = sign.tagName.toLowerCase() === 'svg' ? sign : sign.querySelector('svg')!;
    const s = svg.getBoundingClientRect();
    const group = sign.tagName.toLowerCase() === 'svg' ? sign : sign.parentElement!;
    const text = [...el.querySelectorAll('*')].find((x) => !group.contains(x) && x.children.length === 0 && (x.textContent ?? '').trim() !== '' && x.getBoundingClientRect().height > 0);
    const r = (text ?? el).getBoundingClientRect();
    const lh = text ? parseFloat(getComputedStyle(text).lineHeight) || r.height : r.height;
    const lineMid = r.height > lh * 1.5 ? r.top + lh / 2 : r.top + r.height / 2;
    return { sign: s.top + s.height / 2, line: lineMid };
  }, signSel);
}

/** The week items of a series as stored (the planning runs after the first render, in an idle moment). */
async function storedWeekItems(page: Page, sid: string): Promise<string[]> {
  return page.evaluate(async (s) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    const all = await new Promise<{ id: string; recurrenceId?: string }[]>((ok) => {
      const r = db.transaction(['items'], 'readonly').objectStore('items').getAll();
      r.onsuccess = () => ok(r.result as { id: string; recurrenceId?: string }[]);
    });
    db.close();
    return all.filter((i) => i.recurrenceId === s).map((i) => i.id);
  }, sid);
}

test.describe('kasterl-zeichen · Kalender und weitere Orte (gemessen, unverändert)', { tag: ['@desktop', '@kalender', '@details'] }, () => {
  test('Block einer Woche mit einem Tag, Wochenstatus der Detailkarte, Regelzeile der Routine-Karte: Repeat ± 1 px auf seiner Zeile; Ablage-Chip ohne Repeat', async ({ page }) => {
    await scene(page);
    await expect.poll(async () => (await storedWeekItems(page, 'kb')).includes(`kb~${W41}`), { timeout: 15_000 }).toBe(true);
    await gotoReady(page, '/calendar');
    const cur = `${SCENE} [data-calpage="current"]`;
    await expect(page.locator(`${cur} [data-routineday]`).first()).toBeVisible({ timeout: 30_000 });
    // the week item with one day (Wocheneinkauf, Sa 10–11) as a block: its sign at the end of its line
    const more = page.locator(`${cur} [role="button"][aria-label$="weitere ganztägig zeigen"]`).first();
    if ((await more.count()) > 0) await more.click();
    const blockRepeat = page.locator(`${cur} [data-itemid="ka~${W41}"] [data-blockrepeat]`).first();
    await expect(blockRepeat).toBeAttached({ timeout: 30_000 });
    await blockRepeat.scrollIntoViewIfNeeded();
    const b = await lineAxis(blockRepeat.locator('xpath=../..'), '[data-blockrepeat]');
    expect(Math.abs(b.sign - b.line), `Block: Repeat auf der Mitte seiner Zeile (${b.sign} vs ${b.line})`).toBeLessThanOrEqual(1);
    // the tray: a week item without a day stands there as a chip – no Repeat on it
    const chip = page.locator(`${SCENE} [data-itemid="kb~${W41}"]`).filter({ visible: true }).first();
    await expect(chip).toBeAttached({ timeout: 30_000 });
    await expect(chip.locator('[data-blockrepeat], [data-routinesigns]')).toHaveCount(0);
    // a routine day's card (Laufen today): the rule line
    const day = page.locator(`${cur} [data-routineday="kc|2026-10-09"]`).first();
    await expect(day).toBeVisible({ timeout: 30_000 });
    const d = await boxOf(day);
    await page.mouse.click(d.x + Math.min(24, d.width / 4), d.y + Math.min(10, d.height / 2));
    const rule = page.locator(`${SCENE} [data-routinecard="kc~2026-10-09"] [data-cardrule]`);
    await expect(rule).toBeVisible();
    const r = await lineAxis(rule, 'svg');
    expect(Math.abs(r.sign - r.line), `Regelzeile: Repeat auf der Mitte (${r.sign} vs ${r.line})`).toBeLessThanOrEqual(1);
    for (let i = 0; i < 3 && (await page.locator(`${SCENE} [data-routinecard]`).count()) > 0; i++) await page.keyboard.press('Escape');
    // „Steuererklärung“ skipped in KW 41 as a whole: its detail card says so below „Wann“ (r13-kb2)
    await page.evaluate(async (w) => {
      const db = await new Promise<IDBDatabase>((ok, bad) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => bad(req.error);
      });
      await new Promise<void>((ok, bad) => {
        // as r13-w4's scene: the week item moved to the second column first (its card keeps its place in the tray)
        const tx = db.transaction(['recurrence_days', 'items'], 'readwrite');
        const items = tx.objectStore('items');
        const get = items.get(`kb~${w}`);
        get.onsuccess = () => items.put({ ...get.result, columnId: 'col-2' });
        tx.objectStore('recurrence_days').put({ id: `kb~${w}`, seriesId: 'kb', key: w, skipped: true, updatedAt: 2 });
        tx.oncomplete = () => ok();
        tx.onerror = () => bad(tx.error);
      });
      db.close();
    }, W41);
    await page.reload();
    await page.waitForFunction(() => document.readyState === 'complete');
    const skipped = page.locator(`${SCENE} [data-itemid="kb~${W41}"]`).filter({ visible: true }).first();
    await expect(skipped).toBeVisible({ timeout: 30_000 });
    await skipped.scrollIntoViewIfNeeded();
    await skipped.click({ position: { x: 24, y: 10 } });
    const week = page.locator(`${SCENE} [data-detailcard] [data-cardweek]`);
    await expect(week).toBeVisible();
    const w = await lineAxis(week, 'svg');
    expect(Math.abs(w.sign - w.line), `Wochenstatus: Repeat auf der Mitte (${w.sign} vs ${w.line})`).toBeLessThanOrEqual(1);
  });

  test('R13-KH1-B1: Ganztägig-Block mit mehrzeiligem Titel – Repeat ± 1 px auf der ersten Titelzeile, der Zeile des Kreises', async ({ page }) => {
    // before the fix the signs sat in the middle of the title block: between its lines (2 lines: 8 px off), on line 3 of 5
    // only this rule (the scene's other rules fill the all-day row: its items then stand as one-line chips, measured); as the probe of
    // Prüfung 1 (Wednesday, 5 lines before the fix, Repeat on line 3)
    await scene(page, '/', [weekly('kh', 'Langer Wochenrückblick mit vielen Worten im Titel', { weekdays: [3] })]);
    await expect.poll(async () => (await storedWeekItems(page, 'kh')).includes(`kh~${W41}`), { timeout: 15_000 }).toBe(true);
    await gotoReady(page, '/calendar');
    const cur = `${SCENE} [data-calpage="current"]`;
    await expect(page.locator(`${cur} [data-itemid="kh~${W41}"]`).first()).toBeAttached({ timeout: 30_000 });
    const more = page.locator(`${cur} [role="button"][aria-label$="weitere ganztägig zeigen"]`).first();
    if ((await more.count()) > 0) await more.click();
    // the block as shown (the calendar keeps its neighbouring pages mounted)
    const block = page.locator(`${cur} [data-itemid="kh~${W41}"]`).filter({ visible: true }).first();
    const sign = block.locator('[data-blockrepeat]').first();
    await expect(sign).toBeVisible({ timeout: 30_000 });
    await sign.scrollIntoViewIfNeeded();
    const facts = await block.evaluate((el, id) => {
      const svg = el.querySelector('[data-blockrepeat] svg')!.getBoundingClientRect();
      const title = [...el.querySelectorAll('*')].find((x) => !x.closest('[data-blockrepeat]') && x.children.length === 0 && (x.textContent ?? '').startsWith('Lang') && x.getBoundingClientRect().height > 0)!;
      const r = title.getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(title).lineHeight);
      // the drawn lines: the distinct tops of the text's rectangles
      const range = document.createRange();
      range.selectNodeContents(title);
      const tops = new Set([...range.getClientRects()].filter((q) => q.width > 0.5).map((q) => Math.round(q.top)));
      const wrap = el.parentElement!;
      const check = (wrap.querySelector(`[data-checkfor="${id}"] > div`) ?? null)?.getBoundingClientRect();
      return { sign: svg.top + svg.height / 2, first: r.top + lh / 2, lines: tops.size, box: `${Math.round(r.width)}×${Math.round(r.height)}`, circle: check ? check.top + check.height / 2 : null };
    }, `kh~${W41}`);
    expect(facts.lines, `der Titel bricht auf mehrere Zeilen (sonst prüfte der Fall nichts; Titel ${facts.box})`).toBeGreaterThanOrEqual(2);
    expect(Math.abs(facts.sign - facts.first), `Repeat auf der ersten Titelzeile (${facts.sign} vs ${facts.first})`).toBeLessThanOrEqual(1);
    if (facts.circle !== null) expect(Math.abs(facts.sign - facts.circle), `Repeat auf der Zeile des Kreises (${facts.sign} vs ${facts.circle})`).toBeLessThanOrEqual(1);
  });

  test('vor der Notiz einer Reihe in den Details: Repeat ± 1 px auf der ersten Zeile der Notiz', async ({ page }) => {
    await scene(page);
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((ok, bad) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => bad(req.error);
      });
      await new Promise<void>((ok, bad) => {
        const tx = db.transaction(['recurrences'], 'readwrite');
        const s = tx.objectStore('recurrences');
        const get = s.get('kb');
        get.onsuccess = () => s.put({ ...get.result, note: 'Belege im Ordner', updatedAt: 2 });
        tx.oncomplete = () => ok();
        tx.onerror = () => bad(tx.error);
      });
      db.close();
    });
    await gotoReady(page, `/?item=kb~${W41}`);
    const d = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    await expect(d).toHaveAttribute('data-detailsitem', `kb~${W41}`);
    const sign = d.locator('[data-shortnote] [data-notekind="series"]').first();
    await expect(sign).toBeVisible();
    const s = await sign.evaluate((el) => {
      const svg = el.querySelector('svg')!.getBoundingClientRect();
      const text = el.parentElement!.querySelector('[data-notetext]')!;
      const lh = parseFloat(getComputedStyle(text).lineHeight);
      const r = text.getBoundingClientRect();
      return { sign: svg.top + svg.height / 2, line: r.top + lh / 2 };
    });
    expect(Math.abs(s.sign - s.line), `Notiz der Reihe: Repeat auf der ersten Zeile (${s.sign} vs ${s.line})`).toBeLessThanOrEqual(1);
  });
});
