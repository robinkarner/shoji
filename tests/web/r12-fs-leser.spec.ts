// r12fs/fs9 (Auftrag runde12-feinschliff, Paket fs9; Robin N056 point 10, V292: „bei dokument in seitenansicht komischer abstand
// oberhalb der ersten textzeile bei lesemodus.“; FS-E14, G2 „Lesekarte 12/12“): the read card in the real browser.
// - V292a: frame → first text line and last text line → frame are equal within ±4 px – with a heading in front („Jahresziele“
//   begins with „# Jahresziele“) and with a paragraph in front („Gedanken zur Wochenplanung“): „Editor & Dateien“ at 1440 and
//   1024, the details at 1440 (in flow) and 820 (overlay, touch), the document route at 390.
// - V292b: from the page start, per frame (rAF), no empty read card is visible – at 20 px or less, or without a text block
//   (FS9-LESER-B1) – the first document of the session (the parser cold), and at 820 the switch to another document chip while
//   reading (the card mounts anew).
// - V292c (rule, FS-E14): the reader shows the whole text – the heading „Jahresziele“ stands in it although the chip or the
//   title field names it already.
// - NB-H4: „#### Vier“ looks like „### Drei“ (ink2, the reading face, the same size) – in dark it is readable (≥ 4.5:1).
// - FS10-PINNWAND-B6: a table („Leseliste“) in dark and light – the data rows on the card ground with a zebra step, the header
//   row set off, every cell ≥ 4.5:1 on its ground (before, the renderer's white rows carried the light ink of dark).
// The measured gaps go into the test's annotations (Nachweis fs9). Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
/** A read card visible at this height or less is an empty card (1 + 12 + 12 + 1 = 26 px with nothing inside; 14 with a heading). */
const EMPTY_CARD_MAX = 20;
const library = (page: Page): Locator => page.locator(`${SCENE} [data-library]`);
const pane = (page: Page): Locator => page.locator(`${SCENE} [data-pane]`);
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`);
const shownCard = (scope: Locator): Locator => scope.locator('[data-readcard="shown"]');

interface StoredItem {
  id: string;
  week: string;
  date?: string;
  doneAt?: number;
}

async function readStore<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (name) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction(name, 'readonly').objectStore(name).getAll();
          all.onsuccess = () => {
            resolve(all.result as T[]);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
    store,
  );
}

/** Puts records into a store of the database (the next page load reads them at the app's start). */
async function putRecords(page: Page, store: string, records: object[]): Promise<void> {
  await page.evaluate(
    ({ name, rows }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          for (const r of rows) tx.objectStore(name).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, rows: records },
  );
}

/** An open task of KW 41 with a date and without documents; the seed documents `docIds` are hung on it in this order. */
async function taskWith(page: Page, docIds: readonly string[]): Promise<string> {
  const [items, links] = await Promise.all([readStore<StoredItem>(page, 'items'), readStore<{ itemId: string }>(page, 'item_documents')]);
  const linked = new Set(links.map((l) => l.itemId));
  const item = items.find((i) => i.week === W41 && !!i.date && !i.doneAt && !linked.has(i.id));
  expect(item, 'a plain seed task of KW 41').toBeDefined();
  await putRecords(
    page,
    'item_documents',
    docIds.map((documentId, sort) => ({ itemId: item!.id, documentId, sort })),
  );
  return item!.id;
}

/**
 * From the next page load on, per frame (rAF): every read card that is visible (no ancestor with opacity 0, visibility hidden
 * or display none) and whether it is empty – at most EMPTY_CARD_MAX high, or without a text block of some height (FS9-LESER-B1:
 * an empty card with a paragraph in front is 26 px high, the height alone missed it; the blocks as messen.cjs counts them).
 * Read with `cardFrames`.
 */
async function watchReadCards(page: Page): Promise<void> {
  await page.addInitScript((maxHeight: number) => {
    const w = window as unknown as { __cards: { small: number[]; seen: number } };
    w.__cards = { small: [], seen: 0 };
    const visible = (el: Element): boolean => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.opacity === '0' || cs.visibility === 'hidden' || cs.display === 'none') return false;
      }
      return true;
    };
    const hasText = (el: Element): boolean => Array.from(el.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, pre, table')).some((b) => b.getBoundingClientRect().height > 0);
    const tick = () => {
      for (const el of Array.from(document.querySelectorAll('[data-readcard]'))) {
        if (!visible(el)) continue;
        const h = Math.round(el.getBoundingClientRect().height);
        if (h <= maxHeight || !hasText(el)) w.__cards.small.push(h);
        else w.__cards.seen++;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, EMPTY_CARD_MAX);
}

/** Frames with a visible empty read card (their heights) and the number of frames with a visible card with text. */
async function cardFrames(page: Page): Promise<{ small: number[]; seen: number }> {
  return page.evaluate(() => {
    const w = window as unknown as { __cards: { small: number[]; seen: number } };
    const out = { small: [...w.__cards.small], seen: w.__cards.seen };
    w.__cards.small = [];
    w.__cards.seen = 0;
    return out;
  });
}

async function expectNoEmptyCard(page: Page, where: string): Promise<void> {
  // the card's text is in the page before the next frame is recorded (under load the first one came after this check): wait until a
  // frame with the full card was seen, then judge every frame up to there
  await page.waitForFunction(() => (window as unknown as { __cards: { seen: number } }).__cards.seen > 0, undefined, { timeout: 5000 }).catch(() => undefined);
  const f = await cardFrames(page);
  expect(f.small, `${where}: no frame with a visible empty read card (≤ ${EMPTY_CARD_MAX} px or without a text block)`).toEqual([]);
  expect(f.seen, `${where}: counter case – frames with the full card`).toBeGreaterThan(0);
}

/**
 * Inside the card's border: frame → top of the first text line and bottom of the last text line → frame (the client rectangles
 * of the first and the last text node, details.md V292a), with the card's top padding.
 */
async function cardGaps(card: Locator): Promise<{ top: number; bottom: number; lineTop: number; lineBottom: number; paddingTop: number; first: string; last: string }> {
  return card.evaluate((el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const innerTop = r.top + parseFloat(cs.borderTopWidth);
    const innerBottom = r.bottom - parseFloat(cs.borderBottomWidth);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
    const rects = (n: Text) => {
      const range = document.createRange();
      range.selectNodeContents(n);
      return Array.from(range.getClientRects()).filter((x) => x.height > 0);
    };
    const first = rects(nodes[0])[0];
    const lastRects = rects(nodes[nodes.length - 1]);
    const last = lastRects[lastRects.length - 1];
    // the line boxes: the first line's block (content top) and the last line's block (content bottom)
    const block = (n: Text) => n.parentElement!.closest('h1, h2, h3, h4, h5, h6, p, li, pre, blockquote, table') as HTMLElement;
    const content = (b: HTMLElement) => {
      const r2 = b.getBoundingClientRect();
      const s = getComputedStyle(b);
      return { top: r2.top + parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop), bottom: r2.bottom - parseFloat(s.borderBottomWidth) - parseFloat(s.paddingBottom) };
    };
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      top: round(first.top - innerTop),
      bottom: round(innerBottom - last.bottom),
      lineTop: round(content(block(nodes[0])).top - innerTop),
      lineBottom: round(innerBottom - content(block(nodes[nodes.length - 1])).bottom),
      paddingTop: parseFloat(cs.paddingTop),
      first: nodes[0].textContent ?? '',
      last: nodes[nodes.length - 1].textContent ?? '',
    };
  });
}

/** Top = bottom within ±4 px; the numbers go into the annotations. */
async function expectBalanced(card: Locator, where: string, firstText: RegExp): Promise<void> {
  const g = await cardGaps(card);
  test.info().annotations.push({ type: 'Abstand', description: `${where}: Schrift oben ${g.top} · unten ${g.bottom} · Zeile oben ${g.lineTop} · unten ${g.lineBottom} · paddingTop ${g.paddingTop} („${g.first.trim().slice(0, 24)}“ … „${g.last.trim().slice(-24)}“)` });
  expect(g.first, `${where}: the first line`).toMatch(firstText);
  // glyph boxes (Auftrag: ±4): with a heading in front 12 / 16 – the body line's half-leading (27 − 20) / 2 stays below the last
  // line, the heading's line box is its glyph box; the ink measures ≈ 19 px to the capitals and ≈ 20 below the baseline
  expect(Math.abs(g.top - g.bottom), `${where}: frame → first line ${g.top} px, last line → frame ${g.bottom} px`).toBeLessThanOrEqual(4);
  // the rule itself: 12 px from the frame to the first and from the last line box (a leading heading's margin replaces the padding)
  expect(Math.abs(g.lineTop - 12), `${where}: frame → first line box`).toBeLessThanOrEqual(1);
  expect(Math.abs(g.lineBottom - 12), `${where}: last line box → frame`).toBeLessThanOrEqual(1);
  // never a negative space: the text never touches the frame
  expect(g.top, `${where}: room above`).toBeGreaterThanOrEqual(8);
}

// ── „Editor & Dateien“: page-sized reader beside the library ──

for (const [label, tag, width] of [
  ['1440', '@desktop', 1440],
  ['1024', '@tablet', 1024],
] as const) {
  test.describe(`Leser in „Editor & Dateien“ bei ${label} (Maus)`, { tag: [tag, '@dokument'] }, () => {
    test(`${width} px: „Jahresziele“ als erstes Dokument nie als leere Karte; oben = unten ±4 mit Überschrift und mit Absatz vorn; die Überschrift steht im Leser`, async ({ page }) => {
      await watchReadCards(page);
      await page.goto('/dateien?doc=lib-1');
      await expect(library(page)).toBeVisible({ timeout: 60_000 });
      const card = shownCard(pane(page));
      await expect(card).toContainText('Ein Ziel je Bereich');
      await page.evaluate(() => document.fonts.ready);
      await expectNoEmptyCard(page, 'erstes Dokument der Sitzung');
      // V292c: the reader shows the whole text – the heading too, although the title field names it
      await expect(card.locator('h1')).toHaveText('Jahresziele');
      await expect(page.getByRole('button', { name: 'Titel ändern: Jahresziele' })).toBeVisible();
      await expectBalanced(card, `Dateien ${width} „Jahresziele“`, /Jahresziele/);
      expect((await cardGaps(card)).paddingTop, 'the heading brings its own 12 px').toBe(0);
      await page.screenshot({ path: test.info().outputPath(`dateien-${width}.png`), clip: await clipOf(card) });

      // a paragraph in front: the card's full padding
      await library(page).locator('[data-docrow="lib-3"]').getByRole('button', { name: /^(Dokument|Notiz): / }).click();
      await expect(shownCard(pane(page))).toContainText('Was am Montag feststeht');
      await expectNoEmptyCard(page, 'Wechsel auf „Gedanken …“');
      await expectBalanced(shownCard(pane(page)), `Dateien ${width} „Gedanken …“`, /Gedanken zur Wochenplanung/);
      expect((await cardGaps(shownCard(pane(page)))).paddingTop).toBe(12);
    });
  });
}

/** A clip around the card (8 px margin, at most 560 wide, within the window). */
async function clipOf(card: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = (await card.boundingBox())!;
  const vp = card.page().viewportSize()!;
  const x = Math.max(0, b.x - 8);
  const y = Math.max(0, b.y - 8);
  return { x, y, width: Math.min(560, b.width + 16, vp.width - x), height: Math.min(b.height + 16, vp.height - y) };
}

// ── the details: in flow at 1440, overlay at 820 by finger ──

test.describe('Leser in den Details bei 1440 (Maus)', { tag: ['@desktop', '@dokument', '@details'] }, () => {
  test('„Jahresziele“ an einer Aufgabe: beim ersten Öffnen der Sitzung nie eine leere Karte; oben = unten ±4; Chip und Überschrift (V292c)', async ({ page }) => {
    await gotoReady(page, '/');
    const itemId = await taskWith(page, ['lib-1']);
    await watchReadCards(page);
    await gotoReady(page, `/?item=${itemId}`);
    const card = shownCard(details(page));
    await expect(card).toContainText('Ein Ziel je Bereich');
    await page.evaluate(() => document.fonts.ready);
    await expectNoEmptyCard(page, 'erstes Dokument der Sitzung');
    await expect(details(page).getByRole('tab', { name: 'Dokument: Jahresziele' })).toBeVisible();
    await expect(card.locator('h1')).toHaveText('Jahresziele');
    await expectBalanced(card, 'Details 1440 „Jahresziele“', /Jahresziele/);
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath('details-1440.png'), clip: await clipOf(card) });
  });
});

// r14-sl1 (E19, L-78): at 820 the board's details stand beside it (überholt: the overlay)
test.describe('Leser in den Details am iPad hoch 820 (neben dem Board, Touch)', { tag: ['@ipad', '@dokument', '@details'] }, () => {
  test('erstes Dokument und Chipwechsel im Lesen per Finger: nie eine leere Karte; oben = unten ±4 mit Überschrift und mit Absatz vorn', async ({ page }) => {
    await gotoReady(page, '/');
    const itemId = await taskWith(page, ['lib-1', 'lib-3']);
    await watchReadCards(page);
    await gotoReady(page, `/?item=${itemId}`);
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    await expect(shownCard(details(page))).toContainText('Ein Ziel je Bereich');
    await page.evaluate(() => document.fonts.ready);
    await expectNoEmptyCard(page, 'erstes Dokument der Sitzung');
    await expectBalanced(shownCard(details(page)), 'Details 820 „Jahresziele“', /Jahresziele/);
    // the other chip while reading: the read card mounts anew
    await details(page).getByRole('tab', { name: /Gedanken zur Wochenplanung/ }).tap();
    await expect(shownCard(details(page))).toContainText('Was am Montag feststeht');
    await expect(details(page).locator('[data-docstate="read"]')).toHaveCount(1);
    await page.waitForTimeout(200);
    await expectNoEmptyCard(page, 'Chipwechsel 820');
    await expectBalanced(shownCard(details(page)), 'Details 820 „Gedanken …“', /Gedanken zur Wochenplanung/);
    // and back: the heading in front again
    await details(page).getByRole('tab', { name: 'Dokument: Jahresziele' }).tap();
    await expect(shownCard(details(page))).toContainText('Ein Ziel je Bereich');
    await page.waitForTimeout(200);
    await expectNoEmptyCard(page, 'Chipwechsel zurück 820');
    // r13-g10: the card starts right at the window's foot of the overlay (its top 1188 of 1180 px measured) – the picture needs it
    // in view (before, its clip held only the 8-px margin above the card)
    await shownCard(details(page)).scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath('details-820.png'), clip: await clipOf(shownCard(details(page))) });
  });
});

// ── the document route on the phone ──

test.describe('Leser auf der Dokument-Route am Handy 390 (Touch)', { tag: ['@mobile', '@dokument'] }, () => {
  test('„Jahresziele“ als erstes Dokument: nie eine leere Karte; oben = unten ±4', async ({ page }) => {
    await watchReadCards(page);
    await page.goto('/doc/lib-1');
    const card = page.locator('[data-readcard="shown"]');
    await expect(card).toContainText('Ein Ziel je Bereich', { timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);
    await expectNoEmptyCard(page, 'erstes Dokument der Sitzung');
    await expect(card.locator('h1')).toHaveText('Jahresziele');
    await expectBalanced(card, 'Route 390 „Jahresziele“', /Jahresziele/);
    await page.screenshot({ path: test.info().outputPath('route-390.png'), clip: await clipOf(card) });
  });
});

// ── NB-H4: headings of the fourth to sixth order ──

test.describe('Leser: „#### Vier“ wie „### Drei“, dunkel', { tag: ['@desktop', '@dokument'] }, () => {
  test.use({ colorScheme: 'dark' });
  test('h4 hat Farbe, Schrift und Größe von h3 (ink2), lesbar auf der Karte (≥ 4,5:1)', async ({ page }) => {
    await page.goto('/dateien?doc=lib-1');
    await expect(shownCard(pane(page))).toContainText('Ein Ziel je Bereich', { timeout: 60_000 });
    // write the two headings at the end, Esc saves and reads
    await pane(page).getByRole('button', { name: 'Schreiben (Strg+E)' }).click();
    const field = pane(page).getByRole('textbox', { name: 'Dokument' });
    await expect(field).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n\n### Drei\n\n#### Vier\n\nEnde.');
    await page.keyboard.press('Escape');
    const card = shownCard(pane(page));
    await expect(card.locator('h4')).toHaveText('Vier');
    const look = await card.evaluate((el) => {
      const pick = (sel: string) => {
        const cs = getComputedStyle(el.querySelector(sel)!);
        return { color: cs.color, family: cs.fontFamily, size: cs.fontSize };
      };
      return { h3: pick('h3'), h4: pick('h4'), bg: getComputedStyle(el).backgroundColor };
    });
    expect(look.h4, '#### like ###').toEqual(look.h3);
    const ratio = contrast(look.h4.color, look.bg);
    test.info().annotations.push({ type: 'Kontrast', description: `h4 ${look.h4.color} auf ${look.bg}: ${ratio.toFixed(2)}:1` });
    expect(ratio, 'h4 readable on the card in dark').toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: test.info().outputPath('h4-dunkel.png'), clip: await clipOf(card) });
  });
});

// ── FS10-PINNWAND-B6: tables, dark and light ──

for (const [scheme, label] of [
  ['dark', 'dunkel'],
  ['light', 'hell'],
] as const) {
  test.describe(`Leser: Tabelle lesbar, ${label}`, { tag: ['@desktop', '@dokument'] }, () => {
    test.use({ colorScheme: scheme });
    test('Datenzeilen auf dem Grund der Karte mit Zebra, Kopfzeile abgesetzt; jede Zelle ≥ 4,5:1 auf ihrem Grund', async ({ page }) => {
      await page.goto('/dateien?doc=lib-2');
      const card = shownCard(pane(page));
      await expect(card.locator('table')).toContainText('Der Zauberberg', { timeout: 60_000 });
      const look = await card.evaluate((el) => {
        const opaque = (bg: string) => bg !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(bg);
        const ground = (start: Element | null): string => {
          for (let e = start; e; e = e.parentElement) {
            const bg = getComputedStyle(e).backgroundColor;
            if (opaque(bg)) return bg;
          }
          return 'rgb(255, 255, 255)';
        };
        const ink = (cell: Element): string => {
          const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
          const node = walker.nextNode();
          return getComputedStyle(node?.parentElement ?? cell).color;
        };
        const rows = Array.from(el.querySelectorAll('table tr'));
        return {
          card: getComputedStyle(el).backgroundColor,
          rows: rows.map((tr) => ({ header: !!tr.querySelector('th'), bg: ground(tr), cells: Array.from(tr.querySelectorAll('th, td')).map((c) => ({ text: c.textContent?.trim() ?? '', color: ink(c), bg: ground(c) })) })),
        };
      });
      const body = look.rows.filter((r) => !r.header);
      const head = look.rows.filter((r) => r.header);
      expect(body.map((r) => r.cells[0].text), 'the three data rows').toEqual(['Der Zauberberg', 'Stoner', 'Middlemarch']);
      expect(head, 'one header row').toHaveLength(1);
      // the body rows on the card ground, every second one a quiet step off it (zebra); the header row its own ground
      expect(body[0].bg, 'first data row on the card ground').toBe(look.card);
      expect(body[2].bg, 'third data row on the card ground').toBe(look.card);
      expect(body[1].bg, 'second data row: the zebra step').not.toBe(look.card);
      // the header's ground lies on its cells (th), the body rows' on the row
      expect(head[0].cells[0].bg, 'the header row stands off the card').not.toBe(look.card);
      for (const r of look.rows) {
        for (const c of r.cells) {
          const ratio = contrast(c.color, c.bg);
          expect(ratio, `„${c.text}“ ${c.color} on ${c.bg}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
        }
      }
      test.info().annotations.push({ type: 'Tabelle', description: `${label}: Karte ${look.card} · Zeilen ${body.map((r) => r.bg).join(' / ')} · Kopf ${head[0].cells[0].bg} · Schrift ${body[0].cells[0].color}` });
      await page.screenshot({ path: test.info().outputPath(`tabelle-${scheme}.png`), clip: await clipOf(card) });
    });
  });
}

/** WCAG contrast of two computed `rgb(...)` colours. */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/\d+(\.\d+)?/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => {
      const s = Number(v) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
