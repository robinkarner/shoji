// Runde 11, Zeitbereich-Kante (P16, Plan §4.2 „pro Drag-Frame kein React-Render“): Das Ziehen einer Bereichskante rendert nur je
// Rasterschritt (Beschriftung der Pille), nicht je Mausbewegung; die Linie folgt per translateY. Ablegen, Sperren und Undo wie
// bisher (review7.spec „Zeitbereich-Kante: ein schneller Zug …“ bleibt daneben bestehen). Nachbesserung: Esc bricht den Zug ab,
// solange er läuft, ruhen die Kalender-Tasten; Tipp ohne Zeitgrenze (D4), auch nach Halten am Touch.
//
// Render-Zähler ohne App-Code: ein schlanker React-DevTools-Hook (window.__REACT_DEVTOOLS_GLOBAL_HOOK__, vor dem Bundle gesetzt)
// sieht jeden Commit. Gezählt wird je Komponente aus RangeAxis.tsx, ob ihre Hook-Liste neu ist – React legt die Liste bei jedem
// Funktionsaufruf neu an, ein bloß geklonter oder übersprungener Fiber behält sie. So zählt der Hook genau die Renders der Achse,
// der Greifzonen und der Hilfslinie, unabhängig davon, was sonst im Commit steckt.

import type { Page } from '@playwright/test';

import { boxOf, expect, gotoReady, type Point, test } from './fixtures';

const AXIS_PARTS = ['RangeAxis', 'RangeEdgeZone', 'RangeEdgeGuide'] as const;
type Counts = Record<(typeof AXIS_PARTS)[number], number> & { commits: number };

interface AxisRenderProbe {
  start(): number;
  read(): Counts;
}

declare global {
  interface Window {
    __axisRenders?: AxisRenderProbe;
  }
}

/** React-DevTools-Hook vor dem Laden: zählt Renders der Achsen-Komponenten zwischen start() und read(). */
async function installRenderCounter(page: Page): Promise<void> {
  await page.addInitScript((names: readonly string[]) => {
    type Fiber = { type?: unknown; child?: Fiber | null; sibling?: Fiber | null; alternate?: Fiber | null; memoizedState?: unknown };
    type Root = { current: Fiber };
    const roots = new Set<Root>();
    const renderers = new Map<number, unknown>();
    let nextId = 1;
    let on = false;
    let tracked: { name: string; fiber: Fiber }[] = [];
    let seen = new Set<unknown>();
    let counts: Record<string, number> = {};
    const nameOf = (f: Fiber): string | undefined => (typeof f.type === 'function' ? (f.type as { name?: string }).name : undefined);
    const tally = () => {
      for (const { name, fiber } of tracked) {
        for (const f of [fiber, fiber.alternate]) {
          if (!f || f.memoizedState == null || seen.has(f.memoizedState)) continue;
          seen.add(f.memoizedState);
          counts[name] = (counts[name] ?? 0) + 1;
        }
      }
    };
    const hook = {
      renderers,
      supportsFiber: true,
      inject(renderer: unknown) {
        const id = nextId++;
        renderers.set(id, renderer);
        return id;
      },
      onScheduleFiberRoot() {},
      onCommitFiberRoot(_id: number, root: Root) {
        try {
          roots.add(root);
          if (!on) return;
          counts.commits = (counts.commits ?? 0) + 1;
          tally();
        } catch {
          // ein Messfehler darf React nie stören
        }
      },
      onPostCommitFiberRoot() {},
      onCommitFiberUnmount() {},
    };
    (window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown }).__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook;
    (window as unknown as { __axisRenders: unknown }).__axisRenders = {
      /** Grundstand: alle Achsen-Fiber und ihre jetzigen Hook-Listen; liefert die Zahl der gefundenen Komponenten. */
      start() {
        tracked = [];
        seen = new Set();
        counts = {};
        for (const root of roots) {
          const stack: Fiber[] = [root.current];
          while (stack.length) {
            const f = stack.pop()!;
            const name = nameOf(f);
            if (name && names.includes(name)) {
              tracked.push({ name, fiber: f });
              if (f.memoizedState != null) seen.add(f.memoizedState);
              if (f.alternate?.memoizedState != null) seen.add(f.alternate.memoizedState);
            }
            if (f.sibling) stack.push(f.sibling);
            if (f.child) stack.push(f.child);
          }
        }
        on = true;
        return tracked.length;
      },
      read() {
        const out: Record<string, number> = { commits: counts.commits ?? 0 };
        for (const n of names) out[n] = counts[n] ?? 0;
        return out;
      },
    };
  }, AXIS_PARTS);
}

const readCounts = (page: Page) => page.evaluate(() => window.__axisRenders!.read());
const axisRenders = (c: Counts) => c.RangeAxis + c.RangeEdgeZone + c.RangeEdgeGuide;
const minusCounts = (a: Counts, b: Counts): Counts => ({
  commits: a.commits - b.commits,
  RangeAxis: a.RangeAxis - b.RangeAxis,
  RangeEdgeZone: a.RangeEdgeZone - b.RangeEdgeZone,
  RangeEdgeGuide: a.RangeEdgeGuide - b.RangeEdgeGuide,
});

const bandLabel = (page: Page, name: string) => page.locator(`[aria-label^="${name}, "][aria-label$=" – bearbeiten"]`);
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** „Vormittag, 08:00–12:00 – bearbeiten“ → [480, 720]. */
async function bandRange(page: Page, name: string): Promise<[number, number]> {
  const m = /(\d\d:\d\d)–(\d\d:\d\d)/.exec((await bandLabel(page, name).getAttribute('aria-label')) ?? '');
  if (!m) throw new Error(`kein Zeitbereich ${name}`);
  return [minutesOf(m[1]), minutesOf(m[2])];
}

/** Pixel je Minute der Bandlage: Bandhöhe / Dauer (Vormittag 4 h liegt weit über der Mindesthöhe von 64 px). */
async function pxPerMinute(page: Page, name: string): Promise<number> {
  const [from, to] = await bandRange(page, name);
  return (await boxOf(bandLabel(page, name))).height / (to - from);
}

/** Pille der Hilfslinie („ab 07:15“/„bis 12:45“) und die Linie selbst (ihr Elternteil). */
const guidePill = (page: Page) => page.getByText(/^(ab|bis) \d\d:\d\d$/);

const SCENE = '[data-tabscene="active"]';
/** KW-Titel im Kalenderkopf (der Ablage-Kopf trägt dieselbe KW – die erste genügt). */
const kwTitle = (page: Page, n: number) => page.locator(SCENE).getByText(`KW ${n}`, { exact: true }).first();
const viewButton = (page: Page, name: 'Tag' | '3 Tage' | 'Woche') => page.locator(SCENE).getByRole('button', { name, exact: true });

test.describe('Runde 11 – Zeitbereich-Kante ohne Render je Bewegung (P16)', { tag: ['@kalender'] }, () => {
  test('Kante 60 px ziehen: Linie und Pille zeigen die gerastete Zeit, der Bereich ändert sich, Undo stellt zurück', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const label = bandLabel(page, 'Vormittag');
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    const ppm = await pxPerMinute(page, 'Vormittag');
    const band = await boxOf(label);
    const edge = await boxOf(page.getByLabel('Beginn von Vormittag ziehen'));
    const from: Point = { x: edge.x + edge.width - 10, y: edge.y + edge.height / 2 };
    // Erwartung wie der Kern: 08:00 − 60 px, auf 15 min gerastet (frühestens 00:00)
    const expected = Math.max(0, Math.round((480 - 60 / ppm) / 15) * 15);
    const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(from.x, from.y - (60 * i) / 20);
      await page.waitForTimeout(16);
    }
    // während des Zugs: Pille mit der gerasteten Zeit, Linie auf der Lage dieser Minute (translateY auf dem UI-Thread)
    await expect(guidePill(page)).toHaveText(`ab ${hhmm(expected)}`);
    const line = guidePill(page).locator('xpath=../..');
    await expect
      .poll(async () => {
        const b = await line.boundingBox();
        return b ? Math.abs(b.y + b.height / 2 - (band.y + (expected - 480) * ppm)) : NaN;
      })
      .toBeLessThanOrEqual(1);
    await page.mouse.up();

    await expect(label).toHaveAttribute('aria-label', `Vormittag, ${hhmm(expected)}–12:00 – bearbeiten`);
    await expect(guidePill(page)).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Beginn des Zeitbereichs geändert');
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Beginn des Zeitbereichs geändert');
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
  });

  // r13-kd1 (KD-E1 A, CAL-02): the end no longer stops at the neighbour – it pushes the neighbour's start along until the
  // neighbour keeps 15 min (two pills); before, this case held exactly the behaviour Robin reported (L-78). Minimum 15 min stays.
  test('Ende schiebt den Nachbarn an (bis ihm 15 min bleiben), Mindestdauer 15 min', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const label = bandLabel(page, 'Vormittag');
    // Ende weit nach unten: schiebt den Beginn der Nachmittagsschicht bis 16:45 mit
    const end = await boxOf(page.getByLabel('Ende von Vormittag ziehen'));
    await page.mouse.move(end.x + end.width - 10, end.y + end.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(end.x + end.width - 10, Math.min(880, end.y + end.height / 2 + 30 * i));
      await page.waitForTimeout(16);
    }
    await expect(page.getByText('Vormittag bis 16:45', { exact: true })).toBeVisible();
    await expect(page.getByText('Nachmittagsschicht ab 16:45', { exact: true })).toBeVisible();
    await page.mouse.up();
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–16:45 – bearbeiten');
    await expect(bandLabel(page, 'Nachmittagsschicht')).toHaveAttribute('aria-label', 'Nachmittagsschicht, 16:45–17:00 – bearbeiten');
    await expect(page.getByRole('alert')).toContainText('Grenze der Zeitbereiche geändert');
    await page.keyboard.press('Control+z');
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    await expect(bandLabel(page, 'Nachmittagsschicht')).toHaveAttribute('aria-label', 'Nachmittagsschicht, 13:00–17:00 – bearbeiten');
    await page.waitForTimeout(400);
    // Beginn weit nach unten: hält 15 min vor dem Ende
    const start = await boxOf(page.getByLabel('Beginn von Vormittag ziehen'));
    await page.mouse.move(start.x + start.width - 10, start.y + start.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(start.x + start.width - 10, Math.min(880, start.y + start.height / 2 + 40 * i));
      await page.waitForTimeout(16);
    }
    await expect(guidePill(page)).toHaveText('ab 11:45');
    await page.mouse.up();
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 11:45–12:00 – bearbeiten');
  });

  test('Zug über 200 px im 15-min-Raster: höchstens ein Render je überquertem Rasterschritt, die Achse selbst rendert nicht', { tag: '@desktop' }, async ({ page }) => {
    await installRenderCounter(page);
    await gotoReady(page, '/calendar');
    const label = bandLabel(page, 'Vormittag');
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    const ppm = await pxPerMinute(page, 'Vormittag');
    const edge = await boxOf(page.getByLabel('Beginn von Vormittag ziehen'));
    const from: Point = { x: edge.x + edge.width - 10, y: edge.y + edge.height / 2 };
    const DIST = 200;
    const MOVES = 50;
    // Ohne Sperre: 200 px nach oben bleiben über 00:00 (sonst zählte der Zug weniger Schritte, als er überquert)
    expect(480 - DIST / ppm).toBeGreaterThan(15);

    // Grundstand: Achse, sechs Greifzonen (drei Bereiche × zwei Kanten), Hilfslinie
    expect(await page.evaluate(() => window.__axisRenders!.start())).toBeGreaterThanOrEqual(8);
    const c0 = await readCounts(page);
    // Heben: Druck und 3 px (Maus aktiviert ab 2 px) – die Pille erscheint mit „ab 08:00“
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y - 3);
    await expect(guidePill(page)).toHaveText('ab 08:00');
    await page.waitForTimeout(100);
    const c1 = await readCounts(page);
    // Ziehen: die restlichen 197 px in 50 Mausbewegungen à 16 ms
    for (let i = 1; i <= MOVES; i++) {
      await page.mouse.move(from.x, from.y - 3 - ((DIST - 3) * i) / MOVES);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(100);
    const c2 = await readCounts(page);
    const pill = (await guidePill(page).textContent()) ?? '';
    await page.mouse.up();
    await expect(label).not.toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    await page.waitForTimeout(300);
    const c3 = await readCounts(page);

    const [newFrom] = await bandRange(page, 'Vormittag');
    const crossed = (480 - newFrom) / 15; // überquerte Rasterschritte (gezeigt und abgelegt)
    const lift = minusCounts(c1, c0);
    const drag = minusCounts(c2, c1);
    const drop = minusCounts(c3, c2);
    const geometric = Math.ceil(DIST / (15 * ppm)); // so viele Rasterschritte überspannen 200 px
    console.log(JSON.stringify({ pxPerMin: ppm, moves: MOVES + 1, pill, newFrom, crossed, geometric, lift, drag, drop }));

    // Die Pille zeigte zuletzt die abgelegte Zeit (Drop übernimmt den letzten gerasteten Stand)
    expect(pill).toBe(`ab ${String(Math.floor(newFrom / 60)).padStart(2, '0')}:${String(newFrom % 60).padStart(2, '0')}`);
    expect(crossed).toBeGreaterThanOrEqual(geometric - 1);
    expect(crossed).toBeLessThanOrEqual(geometric + 1);
    // Heben: höchstens die Hilfslinie (Beschriftung „ab 08:00“), weder Achse noch Greifzonen
    expect(lift.RangeAxis + lift.RangeEdgeZone).toBe(0);
    expect(lift.RangeEdgeGuide).toBeLessThanOrEqual(1);
    // Ziehen: höchstens ein Render je überquertem Rasterschritt, nur die Hilfslinie – nicht je Mausbewegung
    expect(drag.RangeAxis + drag.RangeEdgeZone).toBe(0);
    expect(axisRenders(drag)).toBeLessThanOrEqual(crossed);
    expect(axisRenders(drag)).toBeLessThan(MOVES / 2);
    // Gegenprobe, dass der Zähler zählt: das Ablegen rendert die Achse mit dem neuen Satz
    expect(drop.RangeAxis).toBeGreaterThanOrEqual(1);

    await page.keyboard.press('Control+z');
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
  });

  test('Esc mitten im Zug bricht ab, nichts gespeichert; solange der Zug läuft, ruhen ← / → / T / 1 / 3 / 7', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const label = bandLabel(page, 'Vormittag');
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    const edge = await boxOf(page.getByLabel('Ende von Vormittag ziehen'));
    const at: Point = { x: edge.x + edge.width - 10, y: edge.y + edge.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(at.x, at.y - 4 * i);
      await page.waitForTimeout(16);
    }
    await expect(guidePill(page)).toHaveText(/^bis \d\d:\d\d$/);
    const shown = await guidePill(page).textContent();
    expect(shown).not.toBe('bis 12:00');
    // Tasten mitten im Zug: weder blättern noch die Ansicht wechseln (wie beim Ziehen eines Blocks)
    for (const k of ['ArrowRight', '3', 't', '1', 'ArrowLeft', '7']) await page.keyboard.press(k);
    await page.waitForTimeout(400);
    await expect(kwTitle(page, 41)).toBeVisible();
    await expect(viewButton(page, 'Woche')).toHaveAttribute('aria-pressed', 'true');
    await expect(guidePill(page)).toHaveText(shown!);
    // Esc: Linie weg; weiterziehen zeigt nichts mehr, Loslassen schreibt nichts
    await page.keyboard.press('Escape');
    await expect(guidePill(page)).toHaveCount(0);
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(at.x, at.y - 80 - 4 * i);
      await page.waitForTimeout(16);
    }
    await expect(guidePill(page)).toHaveCount(0);
    await page.mouse.up();
    await page.waitForTimeout(400);
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // nach dem Abbruch gelten die Tasten wieder, und derselbe Zug ohne Esc speichert
    await page.keyboard.press('ArrowRight');
    await expect(kwTitle(page, 42)).toBeVisible();
    await page.keyboard.press('t');
    await expect(kwTitle(page, 41)).toBeVisible();
    const again = await boxOf(page.getByLabel('Ende von Vormittag ziehen'));
    const at2: Point = { x: again.x + again.width - 10, y: again.y + again.height / 2 };
    await page.mouse.move(at2.x, at2.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(at2.x, at2.y - 4 * i);
      await page.waitForTimeout(16);
    }
    await expect(guidePill(page)).toHaveText(shown!);
    await page.mouse.up();
    await expect(label).toHaveAttribute('aria-label', `Vormittag, 08:00–${shown!.slice(4)} – bearbeiten`);
    await expect(page.getByRole('alert')).toContainText('Ende des Zeitbereichs geändert');
  });

  test('Maus: ein langsamer Klick auf die Kante (ohne Bewegung, 800 ms gedrückt) öffnet das Bearbeiten-Fenster (D4)', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const edge = await boxOf(page.getByLabel('Ende von Vormittag ziehen'));
    await page.mouse.move(edge.x + edge.width - 10, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(800);
    await page.mouse.up();
    const dialog = page.getByRole('dialog', { name: /Zeitbereich Vormittag/ });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(bandLabel(page, 'Vormittag')).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
  });

  test('Touch: halten, bis die Kante zieht, und ohne Bewegung loslassen öffnet das Bearbeiten-Fenster (D4), nichts gespeichert', { tag: '@mobile' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const label = bandLabel(page, 'Vormittag');
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    const edge = await boxOf(page.getByLabel('Ende von Vormittag ziehen'));
    const p = { x: edge.x + edge.width - 12, y: edge.y + edge.height / 2, id: 1 };
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await page.waitForTimeout(450);
      // die Kante zieht schon (Pille mit der unveränderten Zeit)
      await expect(guidePill(page)).toHaveText('bis 12:00');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await expect(page.getByRole('dialog', { name: /Zeitbereich Vormittag/ })).toBeVisible();
    await expect(guidePill(page)).toHaveCount(0);
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('Touch: Halten und Ziehen verschiebt die Kante, ein kurzer Tipp öffnet weiter das Bearbeiten-Fenster', { tag: '@mobile' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const label = bandLabel(page, 'Vormittag');
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    const edge = await boxOf(page.getByLabel('Ende von Vormittag ziehen'));
    expect(edge.height).toBeGreaterThanOrEqual(44);
    const at: Point = { x: edge.x + edge.width - 12, y: edge.y + edge.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    try {
      // Halten (≥ 200 ms), dann 40 px nach oben
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
      await page.waitForTimeout(350);
      for (let i = 1; i <= 10; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y - 4 * i, id: 1 }] });
        await page.waitForTimeout(16);
      }
      await expect(guidePill(page)).toHaveText(/^bis \d\d:\d\d$/);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await expect(label).not.toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    const [, to] = await bandRange(page, 'Vormittag');
    expect(to).toBeLessThan(12 * 60);
    expect(to % 15).toBe(0);
    await expect(page.getByRole('alert')).toContainText('Ende des Zeitbereichs geändert');

    // kurzer Tipp auf dieselbe Kante: Bearbeiten-Fenster des Bereichs (D7)
    const edge2 = await boxOf(page.getByLabel('Ende von Vormittag ziehen'));
    const tap = await page.context().newCDPSession(page);
    try {
      const p = { x: edge2.x + edge2.width - 12, y: edge2.y + edge2.height / 2, id: 1 };
      await tap.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await page.waitForTimeout(60);
      await tap.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await tap.detach();
    }
    await expect(page.getByRole('dialog', { name: /Zeitbereich Vormittag/ })).toBeVisible();
  });
});
