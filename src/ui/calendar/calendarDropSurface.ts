// The calendar as the drop surface of a dragged document chip (r12c/p16b2, Auftrag runde12-los-c Paket 16b Anf. 3: „Im
// Kalender: Chip auf Block/Chip ebenso (Zielart aus calendarHit, Vorrang vor dem Zeit-Ziel)“). A document only ever hangs on a
// task, so the only targets are the tasks drawn there – the blocks of the hour grid or the time bands, the all-day row's blocks
// and the tray's chips; a free time, a day or the tray itself takes nothing (the time target of a calendar drag does not exist
// for a document). Read once at the lift from what is drawn (web only, where the chip drag runs): every element with a task id
// on the current page (the pager's neighbours are off screen), drop areas for core areaBoxUnderPointer – the day bodies in their
// scroll view, each other list that scrolls (the tray as a sidebar, the tray row when expanded or on the phone; P16B2-B5) and the
// rest above the grid (all-day, the tray row), which never scrolls. A scrolling area moves with its offset; a wheel during the
// drag is reported. Covered or clipped targets in the fixed rest do not count (the point in the middle must show the element).
// The grid scrolls at its upper and lower edge while a chip is held there (P16B2-B2, the board's band).

import type { CardBox, DropArea, ScreenRect } from '@/core/layout/geometry';

import { type DocDropSnapshot, listenScroll, scrollableNode } from '@/ui/library/docDropSurface';

/** The visible inside of a scrolling node on screen (without its borders and bars). */
function clientRect(node: HTMLElement): ScreenRect {
  const b = node.getBoundingClientRect();
  return { x: b.left + node.clientLeft, y: b.top + node.clientTop, w: node.clientWidth, h: node.clientHeight };
}

/** The part of `a` inside `b` (empty when they do not meet). */
function intersect(a: ScreenRect, b: ScreenRect): ScreenRect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
}

/**
 * The nearest ancestor of `e` below `root` that scrolls (overflow auto or scroll; a ScrollView with scrollEnabled off is hidden
 * and does not count), or null. `seen` caches the answer per ancestor (one style read each).
 */
function scrollParent(e: HTMLElement, root: HTMLElement, seen: Map<HTMLElement, boolean>): HTMLElement | null {
  for (let n = e.parentElement; n && n !== root; n = n.parentElement) {
    let scrolls = seen.get(n);
    if (scrolls === undefined) {
      const s = getComputedStyle(n);
      scrolls = /(auto|scroll)/.test(s.overflowY) || /(auto|scroll)/.test(s.overflowX);
      seen.set(n, scrolls);
    }
    if (scrolls) return n;
  }
  return null;
}

/**
 * The snapshot at the lift: `root` the calendar's outer view (its DOM node in the web), `scrollRef` the day bodies' scroll view.
 * Area order: the fixed rest first, then the other scrolling lists, the grid last (on top, its own clip). null without a node
 * (natively, before the first layout).
 */
export function calendarDropSnapshot(root: unknown, scrollRef: unknown): DocDropSnapshot | null {
  const el = root as HTMLElement | null;
  if (!el || typeof el.querySelectorAll !== 'function') return null;
  const node = scrollableNode(scrollRef);
  const r = el.getBoundingClientRect();
  const rootBox = { x: r.left, y: r.top, w: r.width, h: r.height };
  const fixed: CardBox[] = [];
  const grid: CardBox[] = [];
  const lists = new Map<HTMLElement, CardBox[]>();
  const seen = new Map<HTMLElement, boolean>();
  for (const e of Array.from(el.querySelectorAll<HTMLElement>('[data-itemid]'))) {
    const id = e.dataset.itemid;
    if (!id || e.closest('[data-calpage="near"]')) continue;
    // a grip zone inside its block names the same task: the block counts once
    const outer = e.parentElement?.closest<HTMLElement>('[data-itemid]');
    if (outer && outer.dataset.itemid === id) continue;
    const b = e.getBoundingClientRect();
    if (b.width < 1 || b.height < 1) continue;
    if (node && node.contains(e)) {
      grid.push({ id, x: b.left + node.scrollLeft, y: b.top + node.scrollTop, w: b.width, h: b.height });
      continue;
    }
    const list = scrollParent(e, el, seen);
    if (list) {
      // in content coordinates of its list: what scrolls into view later is a target, the list's clip hides the rest
      let boxes = lists.get(list);
      if (!boxes) lists.set(list, (boxes = []));
      boxes.push({ id, x: b.left + list.scrollLeft, y: b.top + list.scrollTop, w: b.width, h: b.height });
      continue;
    }
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    if (hit && e.contains(hit)) fixed.push({ id, x: b.left, y: b.top, w: b.width, h: b.height });
  }
  const areas: DropArea[] = [{ clip: rootBox, boxes: fixed }];
  const scrolls = [{ x: 0, y: 0 }];
  const scrolling: HTMLElement[] = [];
  for (const [list, boxes] of lists) {
    areas.push({ clip: intersect(clientRect(list), rootBox), boxes });
    scrolls.push({ x: list.scrollLeft, y: list.scrollTop });
    scrolling.push(list);
  }
  if (node) {
    areas.push({ clip: clientRect(node), boxes: grid });
    scrolls.push({ x: node.scrollLeft, y: node.scrollTop });
    scrolling.push(node);
  }
  const snap: DocDropSnapshot = {
    areas,
    scrolls,
    subscribeScroll: (onScroll) => {
      const stops = scrolling.map((n, i) => listenScroll(n, (x, y) => onScroll(i + 1, x, y)));
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
  if (!node) return snap;
  const view = clientRect(node);
  snap.edge = {
    view,
    frozenLeft: 0,
    scrollBy: (_dx, dy) => {
      node.scrollTop += dy;
    },
  };
  return snap;
}
