// The chosen place of the calendar for the specs (r14-al2, Auftrag runde14-1.0.2-teil-d Paket AL2, E51 with E40 (1) and (4); Robin
// N283 „Immer wenn ich es ausgewählt habe, habe ich eben Aufgaben und Termin angezeigt. Und ein weiterer Klick macht dann das, was
// es ist“): a click or tap on the free area no longer creates – it chooses the place; the second press on a kind creates. r14-ak
// (E62): the place is a ring in its day (`data-createring`, with the place's word where it fits) and one bar in a layer of its own
// (`data-createspot`, its value the side it stands on) with „Aufgabe“ `data-createkind="task"`, „Termin“ `data-createkind="event"` and
// the column `data-createcolumn`. Specs that created with one click (L-78 with N283) take `anlegenAmOrt` – the click and the kind that
// fits the place (the first; at a clock time „Termin“, in a range or all-day „Aufgabe“), as the click created before.

import type { Locator, Page } from '@playwright/test';

import { expect, type Point } from './fixtures';

const SCENE = '[data-tabscene="active"]';

/** The chosen place's bar in the shown view (exactly one stands while a place is chosen). */
export function geist(page: Page): Locator {
  return page.locator(`${SCENE} [data-createspot]`);
}

/**
 * A kind's button in the bar („Aufgabe“ task, „Termin“ event); without `kind` the one that fits the place (`data-createfit`;
 * R14-AL2-L1: the order is fixed, „Aufgabe“ left – before, that one stood first).
 */
export function geistArt(page: Page, kind?: 'task' | 'event'): Locator {
  return geist(page).locator(kind ? `[data-createkind="${kind}"]` : '[data-createkind][data-createfit]').first();
}

/** The kinds of the bar from left to right (R14-AL2-L1: always task, event). */
export function geistArten(page: Page): Promise<(string | null)[]> {
  return geist(page).locator('[data-createkind]').evaluateAll((els) => els.map((e) => e.getAttribute('data-createkind')));
}

/** The bar's column. */
export function geistSpalte(page: Page): Locator {
  return geist(page).locator('[data-createcolumn]').first();
}

/** The ring at the place, in its day. */
export function geistRing(page: Page): Locator {
  return page.locator(`${SCENE} [data-createring]`);
}

/**
 * The second press: „Aufgabe“ or „Termin“ of the open bar (without `kind` the one that fits the place). At the touch a tap –
 * after the window in which a mouse click following a tap counts as its ghost click (ghostClickShield, as the specs waited before
 * a tap on the touch preview).
 */
export async function legeAn(page: Page, opts: { kind?: 'task' | 'event'; touch?: boolean } = {}): Promise<void> {
  await expect(geist(page), 'die gewählte Fläche steht').toHaveCount(1);
  await expect(geistRing(page), 'mit ihrem Ring').toHaveCount(1);
  const button = geistArt(page, opts.kind);
  await expect(button).toBeVisible();
  if (opts.touch) {
    await page.waitForTimeout(400);
    await button.tap();
  } else await button.click();
}

/** A click (or tap) on the free area at `p` and the second press on a kind: one new item as one click made before (L-78, N283). */
export async function anlegenAmOrt(page: Page, p: Point, opts: { kind?: 'task' | 'event'; touch?: boolean } = {}): Promise<void> {
  if (opts.touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await legeAn(page, opts);
}

/** One drawn frame: where ring and bar stand (left, top), null where they do not. */
interface Bild {
  t: number;
  ring: [number, number] | null;
  bar: [number, number] | null;
}

/**
 * R14-AK-B1 (E62 „Nie steht sie ohne ihren Ring“): runs `tun` and looks at every frame meanwhile and `ms` after – ring and bar stand
 * both at the place they had, or both are gone; at the end they are gone. Before, the ring glided away with its page and the bar stayed.
 */
export async function expectZusammenWeg(page: Page, what: string, tun: () => Promise<void>, ms = 700): Promise<void> {
  await page.evaluate((scene) => {
    const w = window as unknown as { __bilder?: Bild[]; __laeuft?: boolean };
    interface Bild {
      t: number;
      ring: [number, number] | null;
      bar: [number, number] | null;
    }
    const bilder: Bild[] = [];
    w.__bilder = bilder;
    w.__laeuft = true;
    const at = (sel: string): [number, number] | null => {
      const r = document.querySelector(`${scene} ${sel}`)?.getBoundingClientRect();
      return r ? [r.left, r.top] : null;
    };
    const tick = () => {
      bilder.push({ t: Math.round(performance.now()), ring: at('[data-createring]'), bar: at('[data-createspot]') });
      if (w.__laeuft) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, SCENE);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __bilder: unknown[] }).__bilder.length)).toBeGreaterThan(1);
  await tun();
  await page.waitForTimeout(ms);
  const bilder = await page.evaluate(() => {
    const w = window as unknown as { __bilder: Bild[]; __laeuft?: boolean };
    w.__laeuft = false;
    return w.__bilder;
  });
  const first = bilder[0];
  expect(first.ring && first.bar, `${what}: am Anfang stehen Ring und Leiste`).toBeTruthy();
  const far = (a: [number, number], b: [number, number]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  const bad = bilder.filter((b) => !!b.ring !== !!b.bar || (b.ring && far(b.ring, first.ring!) > 0.5) || (b.bar && far(b.bar, first.bar!) > 0.5));
  expect(bad, `${what}: in jedem von ${bilder.length} Bildern am Platz oder beide weg`).toEqual([]);
  expect(bilder[bilder.length - 1], `${what}: am Ende beide weg`).toMatchObject({ ring: null, bar: null });
}

export interface Lage {
  bar: Kasten;
  ring: Kasten;
  /** The ring's part in sight (the body scrolls under the all-day row and ends at the calendar's foot), px high. */
  ringSichtbar: number;
  /** Where the bar may stand: 8 px from the calendar's edges and the safe area, from the day heads' foot down. */
  room: Kasten;
  /** The elements in sight, cut to what is seen (the body scrolls under the all-day row), and whether they are of the ring's day. */
  items: { id: string; own: boolean; box: Kasten }[];
  /** What the ring fills. */
  fills: Kasten[];
}
export interface Kasten {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Ring, bar, room and the elements around them, measured in one go (window px). */
export async function lageDerFlaeche(page: Page): Promise<Lage> {
  return page.evaluate((scene) => {
    const box = (r: DOMRect) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    const q = (sel: string) => document.querySelector(`${scene} ${sel}`) as HTMLElement;
    const ringEl = q('[data-createring]');
    const barEl = q('[data-createspot]');
    const ring = box(ringEl.getBoundingClientRect());
    const cal = barEl.parentElement!.parentElement!.getBoundingClientRect();
    const row = q('[data-alldayrow]').getBoundingClientRect();
    const mid = (ring.left + ring.right) / 2;
    const items: { id: string; own: boolean; box: { left: number; top: number; right: number; bottom: number } }[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(`${scene} [data-calpage="current"] [data-itemid]`)) {
      const r = box(el.getBoundingClientRect());
      const inRow = !!el.closest('[data-alldayrow]');
      const b = { ...r, top: Math.max(r.top, inRow ? row.top : row.bottom), bottom: Math.min(r.bottom, inRow ? row.bottom : cal.bottom) };
      // the ring's day: its column holds the ring's middle (an element side by side with another is narrower than the day)
      const day = el.closest('[data-calpage="current"] > *')?.getBoundingClientRect();
      if (b.bottom > b.top && b.right > 0 && b.left < window.innerWidth) items.push({ id: el.dataset.itemid ?? '', own: !!day && day.left <= mid && day.right >= mid, box: b });
    }
    return {
      bar: box(barEl.getBoundingClientRect()),
      ring,
      ringSichtbar: Math.min(ring.bottom, ringEl.closest('[data-alldayrow]') ? row.bottom : cal.bottom) - Math.max(ring.top, ringEl.closest('[data-alldayrow]') ? row.top : row.bottom),
      room: { left: cal.left + 8, top: row.top, right: cal.right - 8, bottom: cal.bottom - 8 },
      items,
      fills: [...ringEl.children].filter((c) => c.childElementCount === 0 && !c.textContent).map((c) => box(c.getBoundingClientRect())),
    };
  }, SCENE);
}

/** Two boxes share more than half a pixel each way. */
export const ueberdeckt = (a: Kasten, b: Kasten): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
