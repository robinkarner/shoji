// Weeks clearly apart in the board (Paket r14-wt, Auftrag runde14-1.0.2-teil-d Paket WT, E37; Robin N267: „die Trennungslinien
// von den Kalenderwochen im Wochenboard, die sind zu dezent noch. Man kann zu schlecht unterscheiden, was jetzt welche Woche ist.
// Es muss ein bisschen entweder dicker, größer, dunkler, whatever. Vielleicht beim Dark Layout sogar auch“; N271: „A mit großer
// KW-Nummer“):
// - between two weeks a line of 2 px in `weekLine` across the whole row – KW column, lanes and gaps, the frozen KW pane while the
//   board scrolls sideways and the lane of the scroll bar –, light and dark, at the current week's band and in the past weeks too
//   (pixels at the row's foot, not only the style);
// - it costs no height: rows, cards and the KW cell's range lie where they lay before (wochentrennung-vorher.json, taken at the
//   test build of 10923463 before the first code change; ±0.5 px) – desktop at 1440 and 768 (the narrow board with a mouse), ipad
//   at 820t and 1180t;
// - the KW number („KW 41“) 16 px semibold in the wide KW column (88 px); in the narrow one (56 px), where 16 px would cut „KW 41 •“,
//   at today's 13 px, semibold too (core: kwLabelSize); nothing cut (expectLesbar at 1440, 1180t, 820t and 744t, where the phone's
//   head – unchanged – names the week).
// The baseline is written only on purpose, against the build before a deliberate change of the rows' layout (L-78):
// WOCHENTRENNUNG_VORHER=schreiben with PW_WORKERS=1 (the projects one after the other) puts each project's boxes into the JSON
// beside this spec instead of comparing.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { colourDistance, pixelAt, pixelsOf } from './bildpunkte';
import { expect, gotoReady, test } from './fixtures';
import { expectLesbar } from './lesbarkeit';
import vorher from './wochentrennung-vorher.json';

const SCENE = '[data-tabscene="active"]';
/** The default clock (fixtures FIXED_NOW, Fri 9 Oct 2026): KW 41 is the current week. */
const PAST = '2026-W40';
const CURRENT = '2026-W41';
const FUTURE = '2026-W42';
/** Eight columns, three cards per cell: the board scrolls sideways at 1440 (r12s/p11), the KW column is a frozen pane. */
const EIGHT = '/?seed=42&cols=8&perCell=3';
/** Four columns, few cards per cell (at least four, seed.ts): rows short enough that three weeks' feet stand in one view. */
const SHORT = '/?seed=42&cols=4&perCell=2';
/** Below the bar and the column heads (they end at 101 px, at the touch 105): a foot from here on is in view. */
const HEADS_END = 120;

type ThemeName = 'deep' | 'lite';
const SCHEMES = [
  ['light', 'lite'],
  ['dark', 'deep'],
] as const;

/** `weekLine` per theme, read from the source of src/ui/theme/tokens.ts (the module itself needs react-native): Deep, then Lite. */
function weekLineTokens(): Record<ThemeName, string> {
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'theme', 'tokens.ts'), 'utf8');
  const body = src.slice(src.indexOf('export const PALETTES'));
  const liteAt = body.indexOf('lite: {');
  const hits = [...body.matchAll(/\n\s*weekLine: '(#[0-9a-f]{6})'/g)];
  expect(hits, 'weekLine: one value per theme').toHaveLength(2);
  const out = {} as Record<ThemeName, string>;
  for (const hit of hits) out[hit.index! < liteAt ? 'deep' : 'lite'] = hit[1];
  return out;
}

const hexRgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const cssHex = (css: string): string => {
  const [r, g, b] = (css.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
};

/** A box relative to its row: left, top, width, height (px, two decimals). */
type Box = [number, number, number, number];
interface RowBoxes {
  /** Every mounted row: its top and height in the window. */
  rows: Record<string, [number, number]>;
  /** The cards wholly in view, keyed by item id and occurrence: left, top, width, height in the window. */
  cards: Record<string, Box>;
  /** Per row in view: the KW cell's range (relative to the row). */
  ranges: Record<string, Box>;
  /** Per row in view: the KW label's left, top and height (relative to the row) – its width grows with the number. */
  labels: Record<string, [number, number, number]>;
}

/** Rows, cards and the KW cells of the shown board. */
function rowBoxes(page: Page): Promise<RowBoxes> {
  return page.evaluate((scene) => {
    const round = (v: number) => Math.round(v * 100) / 100;
    const out: RowBoxes = { rows: {}, cards: {}, ranges: {}, labels: {} };
    for (const r of document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)) {
      const week = r.getAttribute('data-boardweek')!;
      const b = r.getBoundingClientRect();
      out.rows[week] = [round(b.top), round(b.height)];
      if (b.bottom <= 0 || b.top >= innerHeight) continue;
      const label = [...r.querySelectorAll<HTMLElement>('[dir="auto"]')].find((e) => /^KW \d+$/.test(e.textContent ?? ''));
      if (!label) continue;
      const l = label.getBoundingClientRect();
      out.labels[week] = [round(l.left - b.left), round(l.top - b.top), round(l.height)];
      const cell = label.parentElement!.parentElement!;
      const range = [...cell.querySelectorAll<HTMLElement>('[dir="auto"]')].find((e) => e !== label && /–/.test(e.textContent ?? ''));
      if (range) {
        const g = range.getBoundingClientRect();
        out.ranges[week] = [round(g.left - b.left), round(g.top - b.top), round(g.width), round(g.height)];
      }
    }
    const seen = new Map<string, number>();
    for (const el of document.querySelectorAll<HTMLElement>(`${scene} [data-itemid]`)) {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) continue;
      if (Number(getComputedStyle(el).opacity) < 0.01) continue;
      const id = el.getAttribute('data-itemid') ?? '';
      const n = seen.get(id) ?? 0;
      seen.set(id, n + 1);
      out.cards[`${id}#${n}`] = [round(r.left), round(r.top), round(r.width), round(r.height)];
    }
    return out;
  }, SCENE);
}

/** The boxes once two samples 300 ms apart agree. */
async function settledRowBoxes(page: Page): Promise<RowBoxes> {
  let last = '';
  let boxes = {} as RowBoxes;
  await expect
    .poll(
      async () => {
        boxes = await rowBoxes(page);
        const key = JSON.stringify(boxes);
        const same = key === last;
        last = key;
        return same;
      },
      { timeout: 10_000, intervals: [300] },
    )
    .toBe(true);
  return boxes;
}

/** The window sizes a project measures: the desktop wide (88-px KW column) and narrow (56), the iPad upright (56) and across (88). */
const SIZES: Record<string, { key: string; width: number; height: number; kwSize: number }[]> = {
  desktop: [
    { key: '1440', width: 1440, height: 900, kwSize: 16 },
    { key: '768', width: 768, height: 1024, kwSize: 13 },
  ],
  ipad: [
    { key: '820t', width: 820, height: 1180, kwSize: 13 },
    { key: '1180t', width: 1180, height: 820, kwSize: 16 },
  ],
};

type Baseline = Record<string, Record<string, RowBoxes>>;

const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;

/** Scrolls the board so that the row of `week` starts `top` px from the window's top (no wheel: the wheel snaps to weeks). */
async function scrollRowTo(page: Page, week: string, top: number): Promise<void> {
  await page.evaluate(
    ({ sel, y }) => {
      const el = document.querySelector(sel)!;
      let n = el.parentElement;
      while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
      n!.scrollTop += el.getBoundingClientRect().top - y;
    },
    { sel: `${SCENE} [data-boardweek="${week}"]`, y: top },
  );
  await page.mouse.move(2, 2);
  await page.waitForTimeout(400);
}

interface JointInView {
  week: string;
  row: { left: number; right: number; bottom: number; width: number };
  joint: { left: number; top: number; bottom: number; width: number; height: number; color: string } | null;
  /** x of the KW column's middle, of each lane's middle and of each gap between two lanes, in the window. */
  xs: { what: string; x: number }[];
}

/** Each row whose foot lies in view below the column heads and above the touch's floating buttons, with its joint and its places. */
function jointsInView(page: Page): Promise<JointInView[]> {
  return page.evaluate(
    ({ scene, minY }) => {
    const out: JointInView[] = [];
    for (const r of document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)) {
      const b = r.getBoundingClientRect();
      if (b.bottom < minY || b.bottom > innerHeight - 120) continue;
      const j = r.querySelector<HTMLElement>(':scope > [data-weekjoint]');
      const jr = j?.getBoundingClientRect();
      const label = [...r.querySelectorAll<HTMLElement>('[dir="auto"]')].find((e) => /^KW \d+$/.test(e.textContent ?? ''));
      const kwCell = label?.parentElement?.parentElement?.getBoundingClientRect();
      const xs: { what: string; x: number }[] = [];
      if (kwCell) xs.push({ what: 'KW-Spalte', x: kwCell.left + kwCell.width / 2 });
      const cells = [...r.querySelectorAll<HTMLElement>('[data-boardcell]')].map((c) => c.getBoundingClientRect()).sort((a, c) => a.left - c.left);
      const left = kwCell ? kwCell.right : 0;
      cells.forEach((c, i) => {
        if (c.left >= left && c.right <= innerWidth) xs.push({ what: `Spalte ${i + 1}`, x: c.left + c.width / 2 });
        const next = cells[i + 1];
        if (next && next.left - c.right >= 2 && c.right >= left && next.left <= innerWidth) xs.push({ what: `Lücke ${i + 1}/${i + 2}`, x: (c.right + next.left) / 2 });
      });
      out.push({
        week: r.getAttribute('data-boardweek')!,
        row: { left: b.left, right: b.right, bottom: b.bottom, width: b.width },
        joint: jr && j ? { left: jr.left, top: jr.top, bottom: jr.bottom, width: jr.width, height: jr.height, color: getComputedStyle(j).backgroundColor } : null,
        xs,
      });
    }
    return out;
    },
    { scene: SCENE, minY: HEADS_END },
  );
}

/**
 * The colour of the window at `xs` on every pixel row the band [top, bottom) covers wholly – one screenshot of the strip. A row
 * of pixels at the edge of a band at a fractional place is blended, so only the whole ones count.
 */
async function coloursOnBand(page: Page, top: number, bottom: number, xs: readonly number[]): Promise<{ y: number; x: number; rgb: [number, number, number] }[]> {
  const vp = page.viewportSize()!;
  const y0 = Math.max(0, Math.floor(top) - 1);
  const png = await page.screenshot({ clip: { x: 0, y: y0, width: vp.width, height: Math.ceil(bottom) - y0 + 1 } });
  const px = await pixelsOf(page, png);
  const out: { y: number; x: number; rgb: [number, number, number] }[] = [];
  for (let y = Math.ceil(top - 0.01); y + 1 <= bottom + 0.01; y++) for (const x of xs) out.push({ y, x, rgb: pixelAt(px, Math.floor(x), y - y0) });
  return out;
}

/** Read when a case needs it (the baseline case runs against a build from before the token). */
let weekLines: Record<ThemeName, string> | undefined;
const weekLine = (theme: ThemeName): string => (weekLines ??= weekLineTokens())[theme];

test.describe('Wochentrennung: Linie ohne Höhe (E37)', { tag: ['@desktop', '@ipad', '@board'] }, () => {
  test('Zeilen, Kasterl und Wochenbereich der KW-Spalte liegen wie vor der Linie – keine Zeile ändert ihre Höhe', async ({ page }) => {
    test.setTimeout(150_000);
    const project = test.info().project.name;
    const capture = process.env.WOCHENTRENNUNG_VORHER === 'schreiben';
    const measured: Record<string, RowBoxes> = {};
    for (const size of SIZES[project] ?? []) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await gotoReady(page, '/');
      await expect(page.locator(`${SCENE} [data-itemid]`).first()).toBeVisible();
      const now = await settledRowBoxes(page);
      measured[size.key] = now;
      if (capture) continue;
      const before = (vorher as unknown as Baseline)[project]?.[size.key];
      expect(before, `${size.key}: baseline`).toBeDefined();
      expect(Object.keys(now.rows).sort(), `${size.key}: the same rows mounted`).toEqual(Object.keys(before.rows).sort());
      for (const [week, [top, height]] of Object.entries(before.rows)) {
        const [t, h] = now.rows[week];
        expect(near(h, height), `${size.key} ${week}: height ${h} vs ${height}`).toBe(true);
        expect(near(t, top), `${size.key} ${week}: top ${t} vs ${top}`).toBe(true);
      }
      expect(Object.keys(now.cards).sort(), `${size.key}: the same cards in view`).toEqual(Object.keys(before.cards).sort());
      for (const [id, box] of Object.entries(before.cards)) box.forEach((v, k) => expect(near(now.cards[id][k], v), `${size.key} card ${id} [${k}] ${now.cards[id][k]} vs ${v}`).toBe(true));
      for (const [week, box] of Object.entries(before.ranges)) box.forEach((v, k) => expect(near(now.ranges[week]?.[k] ?? NaN, v), `${size.key} ${week}: range [${k}] ${now.ranges[week]?.[k]} vs ${v}`).toBe(true));
      for (const [week, box] of Object.entries(before.labels)) box.forEach((v, k) => expect(near(now.labels[week]?.[k] ?? NaN, v), `${size.key} ${week}: label line [${k}] ${now.labels[week]?.[k]} vs ${v}`).toBe(true));
    }
    if (capture) {
      const file = join(__dirname, 'wochentrennung-vorher.json');
      const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      data._zweck =
        'Zeilen, Kasterl und KW-Zelle vor r14-wt (Testfassung von 10923463): je Projekt und Breite jede montierte Zeile [oben, Höhe], die Kasterl im Bild [links, oben, Breite, Höhe] und je Zeile im Bild der Wochenbereich [links, oben, Breite, Höhe] und die Zeile der KW-Nummer [links, oben, Höhe] relativ zur Zeile. Nur lesen; neu nur vor einer gewollten Änderung (Kopf von wochentrennung.spec.ts).';
      data[project] = measured;
      writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
    }
  });
});

/** Style and pixels of a joint: 2 px at the row's foot across the whole row in `want`; drawn at the KW column, lanes and gaps. */
async function checkJoint(page: Page, j: JointInView, want: string): Promise<void> {
  expect(j.joint, `${j.week}: a joint`).not.toBeNull();
  const k = j.joint!;
  expect(Math.abs(k.height - 2), `${j.week}: 2 px (${k.height})`).toBeLessThanOrEqual(0.01);
  expect(Math.abs(k.bottom - j.row.bottom), `${j.week}: at the row's foot, no height of its own`).toBeLessThanOrEqual(0.01);
  expect(Math.abs(k.width - j.row.width) <= 1 && Math.abs(k.left - j.row.left) <= 1, `${j.week}: across the whole row`).toBe(true);
  expect(cssHex(k.color), `${j.week}: weekLine`).toBe(want);
  // drawn: every place of the row's foot – KW column, lanes, gaps – shows the line, nothing covers it
  expect(j.xs.length, `${j.week}: KW column, lanes and gaps`).toBeGreaterThanOrEqual(3);
  const seen = await coloursOnBand(page, k.top, k.bottom, j.xs.map((p) => p.x));
  expect(seen.length, `${j.week}: at least one whole pixel row of the line`).toBeGreaterThanOrEqual(j.xs.length);
  for (const s of seen) {
    const what = j.xs.find((p) => p.x === s.x)?.what;
    expect(colourDistance(s.rgb, hexRgb(want)), `${j.week} ${what} y ${s.y}: rgb(${s.rgb.join(', ')}) vs ${want}`).toBeLessThanOrEqual(2);
  }
}

for (const [scheme, theme] of SCHEMES) {
  test.describe(`Wochenfuge ${scheme} (E37)`, { tag: ['@desktop', '@ipad', '@board'] }, () => {
    test.use({ colorScheme: scheme });

    test(`${scheme}: zwischen zwei Wochen 2 px in weekLine über die ganze Zeile – KW-Spalte, Spalten und Lücken, auch am Band der laufenden Woche und in der Vergangenheit`, async ({ page }) => {
      await gotoReady(page, SHORT);
      const want = weekLine(theme);
      // KW 40, 41 and 42 in turn at the top below the heads: the foot of the week above stands just under the heads, the week's
      // own further down – past/past (KW 39), past/current (KW 40), current/future (KW 41), future/future (KW 42)
      const checked: string[] = [];
      for (const week of [PAST, CURRENT, FUTURE]) {
        await scrollRowTo(page, week, HEADS_END + 30);
        for (const j of await jointsInView(page)) {
          if (checked.includes(j.week)) continue;
          checked.push(j.week);
          await checkJoint(page, j, want);
        }
      }
      expect(checked, 'past/past, past/current, current/future and future/future').toEqual(expect.arrayContaining(['2026-W39', PAST, CURRENT, FUTURE]));
    });
  });

  test.describe(`Wochenfuge ${scheme} beim seitlichen Bildlauf und in der Bahn der Bildlaufleiste (E37)`, { tag: ['@desktop', '@board'] }, () => {
    test.use({ colorScheme: scheme });

    test(`${scheme}: das eingefrorene KW-Feld trägt die Linie mit 2 px, die Bahn der Bildlaufleiste ebenso`, async ({ page }) => {
      await gotoReady(page, EIGHT);
      const want = weekLine(theme);
      // sideways: the lanes slide under the frozen KW pane
      await page.evaluate((scene) => {
        let n = document.querySelector<HTMLElement>(`${scene} [data-kwpane]`)!.parentElement;
        while (n && !(n.scrollWidth > n.clientWidth + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowX))) n = n.parentElement;
        n!.scrollLeft += 300;
      }, SCENE);
      await page.waitForTimeout(400);
      const panes = await page.evaluate(
        ({ scene, heads }) =>
          [...document.querySelectorAll<HTMLElement>(`${scene} [data-kwpane]`)].flatMap((p) => {
            const b = p.getBoundingClientRect();
            if (b.bottom < heads || b.bottom > innerHeight - 8) return [];
            const cs = getComputedStyle(p);
            return [{ left: b.left, width: b.width, bottom: b.bottom, edge: cs.borderBottomWidth, color: cs.borderBottomColor }];
          }),
        { scene: SCENE, heads: HEADS_END },
      );
      expect(panes.length, 'a frozen pane with its foot in view').toBeGreaterThanOrEqual(1);
      for (const p of panes) {
        expect(p.left, 'the pane stays at the board\'s left edge').toBeLessThanOrEqual(1);
        expect(p.edge, 'its foot: 2 px').toBe('2px');
        expect(cssHex(p.color), 'in weekLine').toBe(want);
        const seen = await coloursOnBand(page, p.bottom - 2, p.bottom, [p.left + p.width / 2, p.left + p.width + 40]);
        for (const s of seen) expect(colourDistance(s.rgb, hexRgb(want)), `pane foot x ${Math.round(s.x)} y ${s.y}: rgb(${s.rgb.join(', ')})`).toBeLessThanOrEqual(2);
      }
      // the lane of the scroll bar draws each row's joint as the row does (R13-GK1-G3)
      const lane = await page.evaluate((scene) => {
        const bar = document.querySelector<HTMLElement>(`${scene} [data-barlane]`);
        if (!bar) return null;
        const rows = [...bar.querySelectorAll<HTMLElement>(':scope > div > div')];
        return rows.map((r) => {
          const j = r.firstElementChild as HTMLElement | null;
          const cs = j ? getComputedStyle(j) : null;
          return { height: cs?.height ?? '', bottom: cs?.bottom ?? '', color: cs?.backgroundColor ?? '' };
        });
      }, SCENE);
      expect(lane, 'the bar\'s lane').not.toBeNull();
      expect(lane!.length, 'a joint per mounted row').toBeGreaterThan(2);
      for (const j of lane!) {
        expect(j.height, 'bar lane joint: 2 px').toBe('2px');
        expect(j.bottom, 'at the row\'s foot').toBe('0px');
        expect(cssHex(j.color), 'in weekLine').toBe(want);
      }
    });
  });
}

test.describe('KW-Nummer groß und halbfett, nichts gekürzt (E37)', { tag: ['@desktop', '@ipad', '@board'] }, () => {
  test('16 px halbfett in der breiten KW-Spalte, in der schmalen 13 px halbfett; „KW 41 •“ ganz in der Spalte; der Bereich darunter wie heute', async ({ page }) => {
    test.setTimeout(120_000);
    const project = test.info().project.name;
    for (const size of SIZES[project] ?? []) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await gotoReady(page, SHORT);
      await scrollRowTo(page, CURRENT, HEADS_END + 30);
      const labels = await page.evaluate((scene) => {
        const out: { week: string; size: string; family: string; weight: string; right: number; cellRight: number; dotRight: number | null; rangeSize: string }[] = [];
        for (const r of document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)) {
          const b = r.getBoundingClientRect();
          if (b.bottom <= 0 || b.top >= innerHeight) continue;
          const label = [...r.querySelectorAll<HTMLElement>('[dir="auto"]')].find((e) => /^KW \d+$/.test(e.textContent ?? ''));
          if (!label) continue;
          const line = label.parentElement!;
          const cell = line.parentElement!;
          const dot = line.querySelector<HTMLElement>('[aria-label="Heute"]');
          const range = [...cell.querySelectorAll<HTMLElement>('[dir="auto"]')].find((e) => e !== label && /–/.test(e.textContent ?? ''));
          const cs = getComputedStyle(label);
          out.push({
            week: r.getAttribute('data-boardweek')!,
            size: cs.fontSize,
            family: cs.fontFamily,
            weight: cs.fontWeight,
            right: label.getBoundingClientRect().right,
            cellRight: cell.getBoundingClientRect().right,
            dotRight: dot ? dot.getBoundingClientRect().right : null,
            rangeSize: range ? getComputedStyle(range).fontSize : '',
          });
        }
        return out;
      }, SCENE);
      expect(labels.map((l) => l.week), `${size.key}: past, current and next week in view`).toEqual(expect.arrayContaining([PAST, CURRENT, FUTURE]));
      for (const l of labels) {
        expect(l.size, `${size.key} ${l.week}: ${size.kwSize} px`).toBe(`${size.kwSize}px`);
        expect(l.family, `${size.key} ${l.week}: semibold (JetBrains Mono 600) in every week`).toContain('JetBrainsMono_600SemiBold');
        expect(l.rangeSize, `${size.key} ${l.week}: the range below as before (12 px)`).toBe('12px');
        expect(l.right, `${size.key} ${l.week}: the number inside its cell`).toBeLessThanOrEqual(l.cellRight - 1);
        if (l.dotRight !== null) expect(l.dotRight, `${size.key} ${l.week}: the today dot inside its cell`).toBeLessThanOrEqual(l.cellRight);
      }
      expect(labels.find((l) => l.week === CURRENT)?.dotRight, `${size.key}: the current week carries its dot`).not.toBeNull();
      // nothing cut: the current week's number (with its dot beside it) and the next one
      for (const week of [CURRENT, FUTURE]) {
        const label = page.locator(`${SCENE} [data-boardweek="${week}"] [dir="auto"]`).filter({ hasText: /^KW \d+$/ }).first();
        await expectLesbar(label, { name: `${size.key} ${week}` });
      }
    }
  });
});

test.describe('KW-Nummer am Handy unverändert (E37)', { tag: ['@ipad', '@board'] }, () => {
  test('744t (Handy-Bedienung am Touch): der Kopf nennt die Woche wie heute, ganz lesbar', async ({ page }) => {
    await page.setViewportSize({ width: 744, height: 1133 });
    await gotoReady(page, '/');
    const kw = page.locator(`${SCENE} [dir="auto"]`).filter({ hasText: /^KW \d+/ });
    let shown = -1;
    const n = await kw.count();
    for (let i = 0; i < n && shown < 0; i++) {
      const b = await kw.nth(i).boundingBox();
      if (b && b.width > 0 && b.x >= 0 && b.x + b.width <= 744 && b.y >= 0 && b.y + b.height <= 1133) shown = i;
    }
    expect(shown, 'a week name in view').toBeGreaterThanOrEqual(0);
    await expectLesbar(kw.nth(shown), { name: '744t Kopf' });
  });
});
