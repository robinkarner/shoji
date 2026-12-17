// Text wraps cleanly (r14-kt, Auftrag runde14-1.1-marke-1 Paket KT; KE2, KE11; findings R14-NA-B1, R14-NA-B3, R14-AL2-B8):
// - no jump when an element is chosen: while nothing is typed its open title stands in the lines the element draws – 0 px of height,
//   the same lines – in the board, the calendar's blocks and the tray; the first typed character shows the normal field;
// - nothing hidden anywhere: the field, the database, what the field copies and what assistive tech reads hold the plain title, and
//   the page's text holds no zero-width space (the break after „/“ and „.“ is a <wbr>);
// - the caret stands exactly at the pressed place, also in a hyphenated word; the keys follow the drawn lines;
// - „/“ before a letter breaks in every text, „.“ in a word that does not fit its line alone; numbers and short endings do not;
//   the measured height is the drawn one;
// - Nachbesserung: the calendar's bar draws a column's name as before, also beside „-“, „)“ or a digit (R14-KT-B1); the titles of the
//   details and of a pinboard's item card, which have no syllables, break after the dots of an address (R14-KT-B2).

import type { Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { expect, gotoReady, test } from './fixtures';
import { geistSpalte } from './kalenderFlaeche';
import { expectLesbar } from './lesbarkeit';
import { CALENDAR_TITLES, SCENE_WEEK } from './silbentrennungSzene';
import { plainText, readLineBreaks } from './trennText';
import { COLUMNS, FIELD_TITLES, OVERLONG, renameColumn, type Row, scene, SLASHED, storedTitles, T } from './umbruchSzene';

const SCENE = '[data-tabscene="active"]';
const FIELD = { name: 'Titel bearbeiten' } as const;
const HIDDEN = /[­​]/;

const boardRow = (id: string, title: string, i: number, extra: Row = {}): Row => ({ id, title, columnId: COLUMNS[i % 4], week: SCENE_WEEK, sortKey: `a${i.toString(36).padStart(3, '0')}`, createdAt: T, updatedAt: T, ...extra });
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first();
/** The block on the calendar's shown page. */
const calBlock = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-calpage="current"] [data-itemid="${id}"]`).filter({ visible: true }).first();
/** The calendar stands: its blocks have their place (another grid mounts them anew). */
async function calendarStands(page: Page, count: number): Promise<void> {
  await expect(page.locator(`${SCENE} [data-calpage="current"] [data-itemid^="kt-"]`).filter({ visible: true })).toHaveCount(count);
  await page.waitForTimeout(300);
}
const field = (page: Page): Locator => page.getByRole('textbox', FIELD);
const layer = (page: Page): Locator => page.locator(`${SCENE} [data-titlelayer]`).filter({ visible: true });

/** The box of the element, read once it stands still (the details glide, the columns spring): the same in 12 frames in a row. */
async function still(el: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  return el.evaluate(
    (node) =>
      new Promise<{ x: number; y: number; width: number; height: number }>((resolve) => {
        let last = '';
        let same = 0;
        const t0 = performance.now();
        const step = () => {
          const r = node.getBoundingClientRect();
          const key = `${r.x.toFixed(2)} ${r.y.toFixed(2)} ${r.width.toFixed(2)} ${r.height.toFixed(2)}`;
          same = key === last ? same + 1 : 0;
          last = key;
          if (same >= 12 || performance.now() - t0 > 6000) resolve({ x: r.x, y: r.y, width: r.width, height: r.height });
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
}

/** The lines an open title shows: the drawn title over the field, else the field's own (a copy of its text in its width and font). */
async function openLines(page: Page): Promise<{ lines: string[]; layer: boolean }> {
  if ((await layer(page).count()) > 0) return { lines: (await layer(page).first().evaluate(readLineBreaks)).lines, layer: true };
  const lines = await field(page).evaluate((ta) => {
    const cs = getComputedStyle(ta);
    const m = document.createElement('div');
    m.style.cssText = `position:absolute;left:0;top:0;width:${ta.clientWidth}px;font:${cs.font};line-height:${cs.lineHeight};white-space:pre-wrap;overflow-wrap:${cs.overflowWrap};word-break:${cs.wordBreak}`;
    m.textContent = (ta as HTMLTextAreaElement).value;
    document.body.appendChild(m);
    const out: string[] = [];
    let top = Number.NaN;
    const node = m.firstChild as Text;
    for (let i = 0; i < node.data.length; i++) {
      const r = document.createRange();
      r.setStart(node, i);
      r.setEnd(node, i + 1);
      const box = Array.from(r.getClientRects()).pop();
      if (!box) continue;
      if (!(Math.abs(box.top - top) < 4)) out.push('');
      top = box.top;
      out[out.length - 1] += node.data[i];
    }
    m.remove();
    return out.map((l) => l.trim()).filter(Boolean);
  });
  return { lines, layer: false };
}

/** Chooses each card of the board once and compares it with itself at rest (the details stay open: the same width). */
async function expectNoJump(page: Page, ids: readonly { id: string; title: string }[], press: (box: { x: number; y: number; width: number; height: number }) => Promise<void>): Promise<{ layers: number; report: string[] }> {
  const report: string[] = [];
  let layers = 0;
  for (const { id, title } of ids) {
    const el = card(page, id);
    await el.scrollIntoViewIfNeeded();
    const text = el.locator('[data-cardtitle]').first();
    await expect(text).toBeVisible();
    const before = await still(el);
    const rest = await text.evaluate(readLineBreaks);
    const tb = await text.boundingBox();
    if (!tb) throw new Error(`${id}: no title box`);
    await press(tb);
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue(title);
    const open = await still(el);
    const shown = await openLines(page);
    expect(Math.abs(open.height - before.height), `${title}: Höhe beim Auswählen (${before.width} → ${open.width} px breit)`).toBe(0);
    expect(shown.lines, `${title}: dieselben Zeilen`).toEqual(rest.lines);
    if (shown.layer) layers += 1;
    report.push(`${shown.layer ? 'Ebene' : 'Feld'}: ${shown.lines.join(' / ')}`);
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    const after = await still(el);
    expect(after.height, `${title}: Höhe danach`).toBe(before.height);
  }
  return { layers, report };
}

/** The window's point in the middle of the left (or right) half of the drawn character `index` of the plain title. */
async function pointOf(target: Locator, index: number, half: 'left' | 'right'): Promise<{ x: number; y: number }> {
  return target.evaluate(
    (el, a) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let seen = 0;
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        for (let i = 0; i < n.data.length; i++) {
          if (n.data[i] === '­') continue;
          if (seen === a.index) {
            const r = document.createRange();
            r.setStart(n, i);
            r.setEnd(n, i + 1);
            const box = Array.from(r.getClientRects()).filter((x) => x.height > 0).pop()!;
            return { x: box.left + box.width * (a.half === 'left' ? 0.25 : 0.75), y: box.top + box.height / 2 };
          }
          seen += 1;
        }
      }
      throw new Error('no such character');
    },
    { index, half },
  );
}

const selection = (page: Page): Promise<[number, number]> => field(page).evaluate((ta) => [(ta as HTMLTextAreaElement).selectionStart, (ta as HTMLTextAreaElement).selectionEnd] as [number, number]);

/** Where the layer draws its caret, against the character before or after it. */
async function caretX(page: Page): Promise<number> {
  return layer(page)
    .first()
    .evaluate((el) => (el.lastElementChild as HTMLElement).getBoundingClientRect().left);
}

const items = (titles: readonly string[], prefix: string): Row[] => titles.map((title, i) => boardRow(`${prefix}${i}`, title, i));
const ids = (titles: readonly string[], prefix: string) => titles.map((title, i) => ({ id: `${prefix}${i}`, title }));

test.describe('Titel bricht sauber um · Wochenboard (Maus)', { tag: ['@desktop', '@board'] }, () => {
  test('kein Sprung beim Auswählen: gleiche Höhe, gleiche Zeilen (lange Wörter, „/“, Adressen)', async ({ page }) => {
    await scene(page, [boardRow('kt-anker', 'Anker', 3), ...items(FIELD_TITLES, 'kt-f'), ...items(CALENDAR_TITLES.slice(0, 15), 'kt-c')], '/');
    // the details are open from here on (the columns keep their width)
    await card(page, 'kt-anker').click();
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    await page.keyboard.press('Escape');
    const r = await expectNoJump(page, [...ids(FIELD_TITLES, 'kt-f'), ...ids(CALENDAR_TITLES.slice(0, 15), 'kt-c')], (b) => page.mouse.click(b.x + 8, b.y + 6));
    test.info().annotations.push({ type: 'Zeilen', description: r.report.join(' · ') });
    expect(r.layers, 'Titel, deren Feld anders umbräche, liegen als gezeichneter Titel über dem Feld').toBeGreaterThanOrEqual(8);
  });

  test('kein verstecktes Zeichen: Feld, Kopie, Bedienhilfe, Seite, Datenbank; erst das Tippen zeigt das Feld', async ({ page }) => {
    const titles = [OVERLONG[1], SLASHED[2], SLASHED[3]];
    await scene(page, items(titles, 'kt-v'), '/');
    for (const [i, title] of titles.entries()) {
      const el = card(page, `kt-v${i}`);
      const tb = (await el.locator('[data-cardtitle]').boundingBox())!;
      await page.mouse.click(tb.x + 8, tb.y + 6);
      await expect(field(page)).toBeFocused();
      await still(el);
      await expect(layer(page), title).toHaveCount(1);
      await expect(field(page)).toHaveValue(title);
      // what the field copies is its marked text
      await page.keyboard.press('Control+A');
      expect(await page.evaluate(() => window.getSelection()?.toString()), 'Kopie').toBe(title);
      expect(await el.ariaSnapshot(), 'Bedienhilfe').not.toMatch(HIDDEN);
      expect(await layer(page).getAttribute('aria-hidden')).toBe('true');
      expect(await page.evaluate(() => document.body.textContent ?? ''), 'kein Null-Breiten-Zeichen auf der Seite').not.toContain('​');
      // the first character: the normal field, the caret where it was
      const at = Math.floor(title.length / 2);
      await page.keyboard.press('ArrowRight');
      for (let k = title.length; k > at; k--) await page.keyboard.press('ArrowLeft');
      expect(await selection(page)).toEqual([at, at]);
      await expect(layer(page), 'Pfeile lassen den Titel stehen').toHaveCount(1);
      await page.keyboard.type('X');
      await expect(layer(page), 'nach dem ersten Zeichen das normale Feld').toHaveCount(0);
      const typed = `${title.slice(0, at)}X${title.slice(at)}`;
      await expect(field(page)).toHaveValue(typed);
      expect(await selection(page)).toEqual([at + 1, at + 1]);
      const r = await field(page).evaluate((ta) => ({ over: ta.scrollHeight - ta.clientHeight, opacity: getComputedStyle(ta).opacity }));
      expect(r, 'das Feld zeigt alle seine Zeilen').toEqual({ over: 0, opacity: '1' });
      await page.keyboard.press('Enter');
      await expect(field(page)).toHaveCount(0);
      await expect.poll(() => storedTitles(page)).toContain(typed);
      await page.keyboard.press('Escape');
    }
    expect((await storedTitles(page)).filter((t) => HIDDEN.test(t)), 'Datenbank').toEqual([]);
  });

  test('der Cursor steht genau an der gedrückten Stelle, auch in einem getrennten Wort; Doppelklick markiert das Wort', async ({ page }) => {
    const titles = OVERLONG.slice(0, 5);
    await scene(page, items(titles, 'kt-t'), '/');
    for (const [i, title] of titles.entries()) {
      const el = card(page, `kt-t${i}`);
      const tb = (await el.locator('[data-cardtitle]').boundingBox())!;
      await page.mouse.click(tb.x + 8, tb.y + 6);
      await expect(field(page)).toBeFocused();
      await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
      await still(el);
      await expect(layer(page)).toHaveCount(1);
      expect(await selection(page), 'Auswählen: Cursor am Ende (N024)').toEqual([title.length, title.length]);
      const drawn = layer(page).first();
      // across all its lines: the left half of a character sets the caret before it, the right half after it
      for (const at of [1, 9, 14, 22, 29, title.length - 2]) {
        for (const half of ['left', 'right'] as const) {
          const p = await pointOf(drawn, at, half);
          await page.mouse.click(p.x, p.y);
          const want = half === 'left' ? at : at + 1;
          expect(await selection(page), `${title}: Druck auf „${title[at]}“ (${at}, ${half})`).toEqual([want, want]);
          await expect(layer(page), 'der Titel bleibt stehen').toHaveCount(1);
          // the drawn caret stands at that edge of the character
          const edge = await pointOf(drawn, half === 'left' ? at : at, half);
          expect(Math.abs((await caretX(page)) - edge.x), 'der Strich steht am Zeichen').toBeLessThan(6);
          await page.waitForTimeout(400); // the next press is no double click
        }
      }
      // beside the text the press is the element's: the caret stays (r13-u4)
      const kept = await selection(page);
      const end = await pointOf(drawn, title.length - 1, 'right');
      await page.mouse.click(end.x + 24, end.y);
      expect(await selection(page), 'Druck neben dem Text').toEqual(kept);
      await page.waitForTimeout(400);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
    // a pull over the drawn text marks exactly its characters, a double click the word
    const el = card(page, 'kt-t0');
    const tb = (await el.locator('[data-cardtitle]').boundingBox())!;
    await page.mouse.dblclick(tb.x + 8, tb.y + 6);
    await expect(field(page)).toBeFocused();
    expect(await selection(page), 'Doppelklick am ruhenden Titel').toEqual([0, titles[0].length]);
    await still(el);
    const from = await pointOf(layer(page).first(), 3, 'left');
    const to = await pointOf(layer(page).first(), 24, 'right');
    await page.waitForTimeout(400);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
    expect(await selection(page), 'Zug markiert').toEqual([3, 25]);
    await page.keyboard.press('Home');
    expect((await selection(page))[0], 'Pos1: Anfang der gezeichneten Zeile').toBeGreaterThan(0);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    expect(await selection(page), 'nach oben bis zum Anfang').toEqual([0, 0]);
    await page.keyboard.press('End');
    const end = (await selection(page))[0];
    expect(end, 'Ende: Ende der ersten gezeichneten Zeile').toBe((await layer(page).first().evaluate(readLineBreaks)).lines[0].replace('‐', '').length);
  });

  test('„/“ und „.“ brechen, Zahlen und kurze Endungen nicht; die Höhe ist die gemessene (Breiten von 1440 bis 820)', async ({ page }) => {
    const titles = [...SLASHED, 'Termin am 3.12. um 10.30 mit 1/2 Liter und 24/7 Rufbereitschaft', 'Rechnungsunterlagen.pdf', 'www.example.com'];
    await scene(page, items(titles, 'kt-s'), '/');
    const report: string[] = [];
    for (const width of [1440, 1180, 1024, 900, 820]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [i, title] of titles.entries()) {
        const el = card(page, `kt-s${i}`);
        await el.scrollIntoViewIfNeeded();
        await still(el);
        const text = el.locator('[data-cardtitle]').first();
        const r = await text.evaluate(readLineBreaks);
        const box = await text.evaluate((n) => ({ height: n.getBoundingClientRect().height, line: parseFloat(getComputedStyle(n).lineHeight), over: n.scrollWidth - n.clientWidth }));
        expect(Math.round(box.height / box.line), `${width} ${title}: gezeichnete Zeilen`).toBe(r.lines.length);
        expect(plainText((await text.textContent()) ?? ''), title).toBe(title);
        for (const [k, line] of r.lines.slice(0, -1).entries()) {
          const next = r.lines[k + 1];
          const at = `${width} ${title}: „${line}“ | „${next}“`;
          expect(line.endsWith('/') && /^\p{N}/u.test(next), `${at} bricht keine Zahl`).toBe(false);
          expect(line.endsWith('.') && !/^\p{L}/u.test(next) && !/\s/.test(title[title.indexOf(line) + line.length] ?? ' '), `${at} bricht keine Zahl`).toBe(false);
          expect(line.endsWith('.') && /^\p{L}{1,4}$/u.test(next) && title.endsWith(`.${next}`), `${at} bricht keine kurze Endung`).toBe(false);
        }
        if (width === 820) report.push(r.lines.join(' / '));
      }
    }
    test.info().annotations.push({ type: 'Zeilen bei 820', description: report.join(' · ') });
    // the counter-case: the break after „/“ happens
    expect(report.join(' '), 'bricht nach „/“').toMatch(/\p{L}\/ \/ \p{L}/u);
  });
});

test.describe('Titel bricht sauber um · Kalender (Maus)', { tag: ['@desktop', '@kalender'] }, () => {
  test('kein Sprung beim Auswählen im Block: die Zeilen des Blocks, der Block so hoch wie zuvor', async ({ page }) => {
    const titles = [OVERLONG[0], OVERLONG[2], OVERLONG[5], SLASHED[1], CALENDAR_TITLES[5]];
    await scene(page, titles.map((title, i) => boardRow(`kt-k${i}`, title, i, { date: `2026-10-0${5 + i}`, start: '09:00', end: '12:00' })), '/calendar');
    await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
    await calendarStands(page, titles.length);
    let layers = 0;
    for (const [i, title] of titles.entries()) {
      const block = calBlock(page, `kt-k${i}`);
      const before = await still(block);
      const rest = await block.evaluate(readLineBreaks);
      const restLines = rest.lines.filter((l) => !/\d{2}:\d{2}/.test(l));
      await page.mouse.click(before.x + 16, before.y + 14);
      await expect(field(page)).toBeFocused();
      await expect(field(page)).toHaveValue(title);
      const open = await still(page.locator(`${SCENE} [data-blockedit]`).filter({ visible: true }).first());
      const shown = await openLines(page);
      expect(shown.lines, `${title}: dieselben Zeilen`).toEqual(restLines);
      expect(Math.abs(open.height - before.height), `${title}: so hoch wie der Block`).toBe(0);
      if (shown.layer) layers += 1;
      await page.keyboard.press('Escape');
      await expect(field(page)).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
    expect(layers).toBeGreaterThanOrEqual(3);
  });
});

// R14-KT-B1: the bar draws a column's name as before r14-kt, whatever signs stand beside its „/“
test.describe('Spaltenname in der Anlege-Leiste', { tag: ['@desktop', '@kalender'] }, () => {
  test('neben „-“, „)“ oder einer Ziffer bricht das lange Wort an seinen Silben', async ({ page }) => {
    const names: [string, string[]][] = [
      ['Interessen/Projekte', ['Interessen/', 'Projekte']],
      ['Vor-/Nachmittagsbetreuung', ['Vor-/Nachmit‐', 'tagsbetreuung']],
      ['Büro (EG)/Besprechungsunterlagen', ['Büro (EG)/', 'Besprechungs‐', 'unterlagen']],
      ['Klasse 3a/Elternsprechtagstermine', ['Klasse 3a/Eltern‐', 'sprechtagster‐', 'mine']],
      // R14-KT-B6: only as wide as its own line, the break after the dot would move its width by a px
      ['Dr.Tassilo', ['Dr.Tassilo']],
      ['Dr.Yvonne', ['Dr.Yvonne']],
    ];
    await scene(page, [], '/calendar');
    for (const [name, lines] of names) {
      await renameColumn(page, COLUMNS[0], name);
      await gotoReady(page, '/calendar');
      await kalenderModus(page, 'Stunden');
      const pick = geistSpalte(page);
      // the switch to „Stunden“ settles in its first frames (the hours scroll to the morning); a place chosen in them goes with the
      // grid it was chosen in (Calendar: another grid or hour height lets go of it) – the click again until the bar stays 250 ms
      // (the bug hunt after the acceptance of Los 1.1-GL: the click came 30 ms after the switch, the bar went, `lines` read [])
      await expect(async () => {
        if ((await page.locator(`${SCENE} [data-createspot]`).count()) === 0) await page.mouse.click(700, 520);
        await page.waitForTimeout(250);
        await expect(pick).toContainText(name.slice(0, 3), { timeout: 100 });
      }).toPass({ timeout: 5000 });
      const text = pick.locator('div[dir]').last();
      await expect.poll(async () => (await text.evaluate(readLineBreaks)).lines, name).toEqual(lines);
      expect((await text.evaluate(readLineBreaks)).hardBreaks, name).toEqual([]);
      const changes = await text.evaluate(
        (el) =>
          new Promise<number>((resolve) => {
            let n = 0;
            let frames = 0;
            const seen = new MutationObserver((list) => (n += list.length));
            seen.observe(el, { childList: true, subtree: true, characterData: true });
            const step = () => {
              frames += 1;
              if (frames < 30) requestAnimationFrame(step);
              else {
                seen.disconnect();
                resolve(n);
              }
            };
            requestAnimationFrame(step);
          }),
      );
      expect(changes, `${name}: steht still (30 Bilder)`).toBe(0);
    }
  });
});

// R14-KT-B2: these two titles have no syllables, but an address breaks after its dots there too
test.describe('Titel mit Adresse · Details und Pinnwand (Maus)', { tag: ['@desktop', '@details', '@pinnwand'] }, () => {
  const title = 'Unterlagen unter intern.beispielverwaltung.musterlandkreis.example.org holen';
  /** Opens the title at `text`: the same lines and the same height of `box`, nothing hidden in the field, the first character shows it. */
  async function expectOpensInPlace(page: Page, text: Locator, box: Locator, input: Locator): Promise<string[]> {
    const rest = await text.evaluate(readLineBreaks);
    expect(rest.hardBreaks, 'kein Bruch zwischen zwei Buchstaben').toEqual([]);
    expect(rest.lines.join(' | '), 'bricht nach einem Punkt').toMatch(/\.\s\|\s\p{L}/u);
    const before = await still(box);
    await text.click({ position: { x: 10, y: 8 } });
    await expect(input).toBeFocused();
    const drawn = page.locator('[data-titlelayer]').filter({ visible: true });
    await expect(drawn).toHaveCount(1);
    expect((await drawn.evaluate(readLineBreaks)).lines, 'dieselben Zeilen').toEqual(rest.lines);
    expect(Math.abs((await still(box)).height - before.height), 'dieselbe Höhe').toBeLessThan(0.1);
    await expect(input).toHaveValue(title);
    await page.keyboard.type('x');
    await expect(drawn).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(input).toHaveCount(0);
    expect(await text.evaluate(readLineBreaks), 'danach wie zuvor').toEqual(rest);
    return rest.lines;
  }

  test('Details: eine Adresse bricht nach „.“, beim Öffnen springt nichts', async ({ page }) => {
    await scene(page, [boardRow('kt-d0', title, 0)], '/');
    await card(page, 'kt-d0').click();
    const side = page.locator(`${SCENE} [data-side="details"]`);
    await expect(side).toHaveAttribute('data-sidestate', 'open');
    await page.keyboard.press('Escape');
    const button = side.getByRole('button', { name: /^Titel ändern/ });
    await still(button);
    expect(await button.getAttribute('aria-label')).toBe(`Titel ändern: ${title}`);
    const lines = await expectOpensInPlace(page, button.locator('div[dir]').first(), side.locator('[data-titlefield], [aria-label^="Titel ändern"]').first(), side.getByRole('textbox', { name: 'Titel', exact: true }));
    test.info().annotations.push({ type: 'Zeilen', description: lines.join(' / ') });
  });

  test('Pinnwand: eine Adresse bricht nach „.“, beim Öffnen springt nichts', async ({ page }) => {
    await scene(page, [boardRow('kt-w0', title, 0)], '/');
    await card(page, 'kt-w0').click();
    await page.keyboard.press('Escape');
    await page.locator('[data-actionlist]').getByRole('button', { name: 'Auf Pinnwand legen …', exact: true }).click();
    await expect(page.getByRole('alert').getByRole('button', { name: 'Rückgängig' })).toBeVisible();
    await page.goto('/pinnwand');
    const board = page.locator(`${SCENE} [data-canvascard]`).filter({ has: page.locator('[data-cardtitle]') }).filter({ hasText: 'Unterlagen unter' });
    await expect(board.first()).toBeVisible({ timeout: 30_000 });
    await still(board.first());
    const id = await board.first().getAttribute('data-canvascard');
    const onBoard = page.locator(`${SCENE} [data-canvascard="${id}"]`).first();
    const lines = await expectOpensInPlace(page, onBoard.locator('[data-cardtitle]').first(), onBoard, onBoard.locator('textarea'));
    test.info().annotations.push({ type: 'Zeilen', description: lines.join(' / ') });
  });
});

test.describe('Titel bricht sauber um · Touch', { tag: ['@ipad', '@board', '@kalender'] }, () => {
  test('iPad hoch 820: kein Sprung beim Auswählen, Tipp-Stelle genau, lesbar', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    // one column: beside the open details the iPad upright shows one
    const long = CALENDAR_TITLES.slice(0, 4);
    await scene(page, [boardRow('kt-anker', 'Anker', 3), ...[...items(FIELD_TITLES, 'kt-f'), ...items(long, 'kt-l')].map((r) => ({ ...r, columnId: COLUMNS[3] }))], '/');
    await card(page, 'kt-anker').tap();
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Escape');
    const r = await expectNoJump(page, [...ids(FIELD_TITLES, 'kt-f'), ...ids(long, 'kt-l')], (b) => page.touchscreen.tap(b.x + 8, b.y + 6));
    expect(r.layers).toBeGreaterThanOrEqual(8);
    test.info().annotations.push({ type: 'Zeilen', description: r.report.join(' · ') });
    await expectLesbar(card(page, 'kt-f8').locator('[data-cardtitle]'), { name: 'Titel mit „/“' });
    // the tapped place in hyphenated words
    for (const i of [0, 2, 4, 6, 1]) {
      const el = card(page, `kt-f${i}`);
      await el.scrollIntoViewIfNeeded();
      const tb = (await el.locator('[data-cardtitle]').boundingBox())!;
      await page.touchscreen.tap(tb.x + 8, tb.y + 6);
      await expect(field(page)).toBeFocused();
      await still(el);
      await page.waitForTimeout(450);
      // the opening tap leaves the caret at the end (its compatibility mousedown at the finger sets none, L-41)
      expect(await selection(page)).toEqual([FIELD_TITLES[i].length, FIELD_TITLES[i].length]);
      for (const at of [6, 20, 30]) {
        const p = await pointOf(layer(page).first(), at, 'left');
        await page.touchscreen.tap(p.x, p.y);
        await expect.poll(() => selection(page), `${FIELD_TITLES[i]}: Tipp auf Zeichen ${at}`).toEqual([at, at]);
        await page.waitForTimeout(450);
      }
      await expect(layer(page)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(field(page)).toHaveCount(0);
    }
  });
});

test.describe('Titel bricht sauber um · Handy', { tag: ['@mobile', '@handy', '@kalender'] }, () => {
  test('390: im Block des Tages kein Sprung, der Titel auf der Seite lesbar mit „/“', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // every word of the title has a line of its own in the day, so the block writes it (r14-gf6); a field moves the slashed one as a whole
    const titles = ['Termin mit Anna und Paul Familie/Nachmittagsbetreuung planen', CALENDAR_TITLES[10]];
    let layers = 0;
    await scene(page, titles.map((title, i) => boardRow(`kt-m${i}`, title, i, { date: '2026-10-09', start: `${String(9 + 3 * i).padStart(2, '0')}:00`, end: `${String(11 + 3 * i).padStart(2, '0')}:00` })), '/calendar');
    await kalenderModus(page, 'Stunden');
    await page.locator(SCENE).getByRole('button', { name: 'Tag', exact: true }).tap();
    await calendarStands(page, titles.length);
    for (const [i, title] of titles.entries()) {
      const block = calBlock(page, `kt-m${i}`);
      await block.scrollIntoViewIfNeeded();
      const before = await still(block);
      const rest = (await block.evaluate(readLineBreaks)).lines.filter((l) => !/\d{2}:\d{2}/.test(l));
      // the phone's double tap writes in the block (phoneTap)
      await page.touchscreen.tap(before.x + 24, before.y + 14);
      await page.touchscreen.tap(before.x + 24, before.y + 14);
      await expect(field(page)).toBeFocused();
      await expect(field(page)).toHaveValue(title);
      const sheet = page.locator(`${SCENE} [data-blockedit]`).filter({ visible: true }).first();
      const open = await still(sheet);
      const shown = await openLines(page);
      expect(shown.lines, `${title}: dieselben Zeilen`).toEqual(rest);
      if (shown.layer) layers += 1;
      expect(Math.abs(open.height - before.height), `${title}: so hoch wie der Block`).toBe(0);
      await page.keyboard.press('Escape');
      await expect(field(page)).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
    expect(layers, 'der Titel mit „/“ liegt über seinem Feld').toBe(1);
    await scene(page, items([SLASHED[0], SLASHED[2]], 'kt-p'), '/');
    const text = page.locator(`${SCENE} [data-cardtitle]`).filter({ visible: true });
    await expect(text.first()).toBeVisible();
    for (const el of await text.all()) {
      expect((await el.evaluate(readLineBreaks)).hardBreaks, (await el.textContent()) ?? '').toEqual([]);
      await expectLesbar(el, { name: 'Handy-Titel' });
    }
  });
});
