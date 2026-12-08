// Silbentrennung mit Bibliothek (r13-si1; Robin N113, V468 „Eigenes Paket mit Bibliothek“; V347, N069 Frage 1; ADR 0022). In the
// Chrome of the test environment (no German dictionary for CSS hyphens) the view breaks a word that does not fit its line alone
// at its syllables with soft hyphens from the patterns of `hyphen` (de-1996); every other title stays as it was:
// - unchanged (SI-E1): 200 board titles without an overlong word have the text and the height of the state before r13-si1
//   (tests/web/silbentrennung-vorher.json, taken at the production export of 03548c8 before the first code change) at 390, 820
//   and 1440 px;
// - the calendar's blocks (SI-E2) show at least as many characters as before, with hyphens auto and lang de as before;
// - measurement = image: 100 titles with an overlong word are broken only at soft hyphens, spaces and dashes (lines read from
//   the characters' rects, Range.getClientRects) and nothing moves after the first paint (the board's first height is final);
// - the places of the findings: the board at the iPad upright (FS7-KASTERL-HAKEN-B3: „vorbereiten“, „Hautcheck“ in 76 px), the
//   phone's all-day chip (R13-K5-D15: „Augenarz|t“);
// - SI-E3: the store, the assistive name and the title field hold the plain title.
// The range axis (R13-KD1-B3) is checked in r13-kd1, the preview in a time range (R13-T4-X1) in lesbarkeit.

import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { type Device, loadFullProfile, openRow, panelSideSwitch, stepsFor, VOLL_STATES } from './gestaltungZustaende';
import { expectLesbar } from './lesbarkeit';
import { BOARD_TITLES, boardItems, calendarItems, readBoardCards, readCalendarBlocks } from './silbentrennungSzene';
import vorher from './silbentrennung-vorher.json';
import { byShownText, type LineBreakCheck, plainText, readLineBreaks } from './trennText';
import { COLUMNS, OVERLONG, type Row, scene, storedTitles, T } from './umbruchSzene';

const SCENE = '[data-tabscene="active"]';
const SHORT = ['Termin', 'mit', 'Anna', 'am', 'Montag', 'bei', 'der', 'Arbeit', 'und', 'zuhause'];
/** 100 titles with an overlong word, alone or among short words. */
const HYPHEN_TITLES = Array.from({ length: 100 }, (_, i) => {
  const long = OVERLONG[i % OVERLONG.length];
  const before = SHORT.slice(0, i % 4).join(' ');
  const after = SHORT.slice(4, 4 + (i % 5)).join(' ');
  return [before, long, after].filter(Boolean).join(' ');
});

/** The state before r13-si1: board titles [text, height], calendar blocks [visible characters, hyphens, lang] per width. */
const baseline = vorher as unknown as { board: Record<string, Record<string, [string, number]>>; calendar: Record<string, Record<string, [number, string, string]>> };

const hyphenItems = (): Row[] => HYPHEN_TITLES.map((title, i) => ({ id: `si-h${i}`, title, columnId: COLUMNS[i % 4], week: '2026-W41', sortKey: `a${i.toString(36).padStart(3, '0')}`, createdAt: T, updatedAt: T }));

/** Title elements of the board's cards (the board from 768 px and the phone's page). */
const titles = (page: Page) => page.locator(`${SCENE} [data-cardtitle]`);

/** Board: per card the place and height from the first paint on – how often they changed afterwards (D9 for the hyphenated titles). */
async function watchCards(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __si: { seen: Record<string, string>; changes: string[]; samples: number } };
    w.__si = { seen: {}, changes: [], samples: 0 };
    const loop = () => {
      for (const el of document.querySelectorAll('[data-tabscene="active"] [data-itemid] [data-cardtitle]')) {
        const card = el.closest('[data-itemid]') as HTMLElement;
        const id = card.getAttribute('data-itemid') ?? '';
        if (!id.startsWith('si-h')) continue;
        const r = card.getBoundingClientRect();
        const key = `${Math.round(r.top)}|${Math.round(r.left)}|${Math.round(r.height)}|${Math.round(el.getBoundingClientRect().height)}`;
        if (w.__si.seen[id] !== undefined && w.__si.seen[id] !== key) w.__si.changes.push(`${id}: ${w.__si.seen[id]} → ${key}`);
        w.__si.seen[id] = key;
      }
      w.__si.samples += 1;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

/** The board's title elements whose plain text is one of `wanted` (the drawn text may hold soft hyphens). */
async function titlesOf(page: Page, wanted: readonly string[]): Promise<Locator[]> {
  const set = new Set(wanted);
  const texts = await titles(page).allTextContents();
  return texts.flatMap((t, i) => (set.has(plainText(t)) ? [titles(page).nth(i)] : []));
}

/** Every title element: no line end between two letters without a soft hyphen (the lines from the characters' rects). */
async function expectCleanBreaks(list: readonly Locator[], label: string): Promise<{ hyphenated: number; total: number }> {
  const all: { text: string; check: { lines: string[]; hardBreaks: string[] } }[] = [];
  for (const el of list) all.push({ text: (await el.textContent()) ?? '', check: await el.evaluate(readLineBreaks) });
  test.info().annotations.push({ type: `Zeilen ${label}`, description: all.slice(0, 8).map((x) => x.check.lines.join(' / ')).join(' · ') });
  const hard = all.filter((x) => x.check.hardBreaks.length > 0).map((x) => `${plainText(x.text)}: ${x.check.hardBreaks.join(', ')} (${x.check.lines.join(' / ')})`);
  expect(hard, `${label}: kein Bruch zwischen Buchstaben ohne Trennstrich`).toEqual([]);
  return { hyphenated: all.filter((x) => x.text.includes('­')).length, total: all.length };
}

/**
 * The 200 titles without an overlong word: text as before r13-si1, height as before (± 1 px). r14-ks (E21, E22; L-78): at touch
 * (the mobile web at 390 and 820) the title is wider now – no 44-px grip beside it, columns from 208 px – so a title may need
 * fewer lines, never more (Abnahme (c): „kleiner oder gleich vorher“); with the mouse (1440) the height stays exactly.
 */
async function expectUnchanged(page: Page, key: 'mobile-390' | 'ipad-820' | 'desktop-1440'): Promise<void> {
  await scene(page, [...boardItems(COLUMNS), ...calendarItems(COLUMNS)] as Row[], '/');
  await expect.poll(async () => (await page.evaluate(readBoardCards, [...BOARD_TITLES])).length, { timeout: 15_000 }).toBe(200);
  const now = await page.evaluate(readBoardCards, [...BOARD_TITLES]);
  const before = baseline.board[key];
  const wider = key !== 'desktop-1440';
  const heightOk = (was: number, is: number): boolean => (wider ? is <= was + 1 : Math.abs(was - is) <= 1);
  const diffs = now.filter((c) => !before[c.id] || before[c.id][0] !== c.text || !heightOk(before[c.id][1], c.height)).map((c) => `${c.id}: vorher ${JSON.stringify(before[c.id])}, jetzt ${JSON.stringify([c.text, c.height])}`);
  expect(diffs, `${key}: 200 Titel ohne überlanges Wort – Text gleich, Höhe ${wider ? 'höchstens' : 'wie'} vorher`).toEqual([]);
  expect(now.length).toBe(Object.keys(before).length);
  if (wider) test.info().annotations.push({ type: 'r14-ks', description: `${key}: ${now.filter((c) => c.height < before[c.id][1] - 1).length} von ${now.length} Titeln brauchen weniger Zeilen` });
}

/** The calendar's 50 blocks: at least as many visible characters as before, hyphens and lang as before (SI-E2). */
async function expectBlocksKept(page: Page, key: 'ipad-820' | 'desktop-1440'): Promise<void> {
  await scene(page, calendarItems(COLUMNS) as Row[], '/calendar');
  await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
  await expect.poll(async () => (await page.evaluate(readCalendarBlocks)).length, { timeout: 15_000 }).toBe(50);
  await page.waitForTimeout(300);
  const now = await page.evaluate(readCalendarBlocks);
  const before = baseline.calendar[key];
  const tearsNow = await blockTears(page, now.map((b) => b.id));
  // r13-ab (L-78): „vorher“ is the same block without the soft hyphens of r13-si1, read in the same layout – the stored counts came
  // from the layout before r13-gk5, whose shared axis made the day columns narrower on purpose (K3), so they no longer compare
  const plain = new Map((await plainBlocks(page)).map((b) => [b.id, b.visible]));
  expect(plain.size, `${key}: the 50 blocks read again without soft hyphens`).toBe(50);
  const tearsPlain = await blockTears(page, now.map((b) => b.id));
  // Sammelrunde Los 1.0.2-B (R14-KA1-B11, Robin N222 „brutale Schlitzer“; L-78): fewer characters only where the plain block tore a
  // word between two letters in its shown lines and the hyphenated one tears fewer (textWrap hyphenationKeepsText)
  // (the block's time line after its title is no tear: „Anruf|0“ – the scene's titles hold no digits)
  const tears = (m: Map<string, LineBreakCheck>, id: string) => m.get(id)?.hardBreaks.filter((h) => !/\|\d$/.test(h)).length ?? 0;
  const spared = now.filter((b) => b.visible < (plain.get(b.id) ?? 0) && tears(tearsNow, b.id) < tears(tearsPlain, b.id));
  const fewer = now
    .filter((b) => b.visible < (plain.get(b.id) ?? 0) && !spared.includes(b))
    .map((b) => `${b.id}: ${plain.get(b.id)} → ${b.visible} (ohne ${JSON.stringify(tearsPlain.get(b.id)?.lines)}, mit ${JSON.stringify(tearsNow.get(b.id)?.lines)})`);
  if (spared.length) test.info().annotations.push({ type: 'R14-KA1-B11', description: `${key}: ${spared.length} Blöcke getrennt statt mitten im Wort gerissen` });
  // lang as before for every block; hyphens by DayColumn's rule (a title of more than one line hyphenates, one line needs nothing) –
  // the stored values held for the old layout, where more titles had two lines (r13-ab, L-78)
  const style = now.filter((b) => b.lang !== before[b.id][2] || b.hyphens !== (b.clamp > 1 ? 'auto' : 'manual')).map((b) => `${b.id}: ${b.hyphens}/${b.lang}, ${b.clamp} Zeilen`);
  const auto = now.filter((b) => b.clamp > 1).length;
  expect(fewer, `${key}: nachher nicht weniger sichtbare Zeichen`).toEqual([]);
  expect(style, `${key}: lang de wie vorher, hyphens auto bei mehr als einer Titelzeile`).toEqual([]);
  // the counter-case: at 1440 titles of more than one line exist, so the rule is read on both sides
  if (key === 'desktop-1440') expect(auto, `${key}: mehrzeilige Titel mit hyphens auto`).toBeGreaterThan(0);
  test.info().annotations.push({ type: 'Kalender-Blöcke', description: `${key}: Zeichen ohne weiche Trennstriche ${[...plain.values()].reduce((n, v) => n + v, 0)}, mit ${now.reduce((n, b) => n + b.visible, 0)}; ${auto} von 50 mehrzeilig (hyphens auto)` });
}

/** R14-KA1-B11: per block its shown lines and their tears between two letters (readLineBreaks, visible lines only), by id. */
async function blockTears(page: Page, ids: readonly string[]): Promise<Map<string, LineBreakCheck>> {
  const out = new Map<string, LineBreakCheck>();
  for (const id of ids) out.set(id, await page.locator(`${SCENE} [data-calpage="current"] [data-itemid="${id}"]`).first().evaluate(readLineBreaks, true));
  return out;
}

/** The calendar's blocks once more without the soft hyphens of r13-si1 (the text as before it), in the same layout. */
async function plainBlocks(page: Page): Promise<Awaited<ReturnType<typeof readCalendarBlocks>>> {
  await page.evaluate(() => {
    for (const block of document.querySelectorAll('[data-tabscene="active"] [data-calpage="current"] [data-itemid^="si-k"]')) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) if (n.data.includes('­')) n.data = n.data.replace(/­/g, '');
    }
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate(readCalendarBlocks);
}

/** 100 titles with an overlong word: hyphenated, broken only at syllables, nothing moves after the first paint. */
async function expectHyphenated(page: Page, label: string, still: boolean): Promise<void> {
  if (still) await watchCards(page);
  await scene(page, hyphenItems(), '/');
  await expect.poll(async () => (await titlesOf(page, HYPHEN_TITLES)).length, { timeout: 15_000 }).toBe(100);
  await page.waitForTimeout(1500);
  const r = await expectCleanBreaks(await titlesOf(page, HYPHEN_TITLES), label);
  expect(r.hyphenated, `${label}: jeder Titel trägt weiche Trennstellen`).toBe(100);
  if (still) {
    const s = await page.evaluate(() => (window as unknown as { __si: { changes: string[]; samples: number } }).__si);
    expect(s.samples).toBeGreaterThan(10);
    expect(s.changes, `${label}: nach dem ersten Zeichnen bewegt sich nichts (Messung = Bild)`).toEqual([]);
  }
}

test.describe('Silbentrennung Desktop 1440', { tag: ['@desktop', '@board', '@kalender'] }, () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('SI-E1: 200 Titel ohne überlanges Wort – Text und Höhe wie vor r13-si1 (1440)', async ({ page }) => {
    await expectUnchanged(page, 'desktop-1440');
  });

  test('SI-E2: Kalender-Blöcke zeigen mindestens so viel Text wie vorher, hyphens auto und lang de (1440)', async ({ page }) => {
    await expectBlocksKept(page, 'desktop-1440');
  });

  test('Messung = Bild: 100 Titel mit überlangem Wort, getrennt nur an Silben, nichts bewegt sich nach dem ersten Zeichnen (1440)', async ({ page }) => {
    await expectHyphenated(page, '1440', true);
  });

  test('SI-E3: Speicher, Bedienhilfe und Titelfeld tragen den Titel ohne weiche Trennstriche', async ({ page }) => {
    await scene(page, hyphenItems().slice(0, 4), '/');
    const title = titles(page).first();
    await expect(title).toBeVisible();
    expect(await title.textContent(), 'gezeichnet mit weichen Trennstrichen').toContain('­');
    const card = page.locator(`${SCENE} [data-itemid="si-h0"]`).first();
    expect(await card.getAttribute('aria-label'), 'Bedienhilfe').not.toContain('­');
    await card.click();
    const field = page.getByRole('textbox', { name: 'Titel bearbeiten' });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(HYPHEN_TITLES[0]);
    await page.keyboard.press('End');
    await page.keyboard.type(' X');
    await page.keyboard.press('Enter');
    await expect(page.locator(`${SCENE} [data-itemid="si-h0"] [data-cardtitle]`)).toHaveText(new RegExp(`X$`));
    const stored = await storedTitles(page);
    expect(stored.filter((t) => t.includes('­')), 'Speicher').toEqual([]);
    expect(stored).toContain(`${HYPHEN_TITLES[0]} X`);
  });

  // R13-SI1-B1: the field shows the plain title (SI-E3) and wraps it plain – the board counts the card in its field so, the field
  // has exactly its content's lines (before the fix: one line too many or one cut off, „…enübertragung“ invisible)
  // R13-AB-B1 (fixed in r15, docs/nachweise/runde13/los-release-1.0/TITELFELD-r15.md): in this order – the details already open,
  // the cards at 161 px – the field of „Kurzer Titel ohne langes Wort“ kept one line for its two (box 18 px, scroll height 36 px):
  // it read the lines of a layout computed for the closing details in a render React threw away (the click opened them again).
  // The field's lines now come from the committed layout only (Board, setBoardFieldLines). The wait for the glide's end
  // (R13-AB-B4) stays
  test('R13-SI1-B1: das Titelfeld im Kasterl hat genau die Zeilen seines Inhalts, auch mit überlangem Wort (1440, Leiste offen)', async ({ page }) => {
    const fieldTitles = [
      'Kraftfahrzeughaftpflichtversicherung prüfen',
      'Bei Rindfleischetikettierungsüberwachungsaufgabenübertragung',
      'Termin Nachmittagsschichtvorbereitungsbesprechung',
      'Kurzer Titel ohne langes Wort',
    ];
    await scene(page, fieldTitles.map((title, i) => ({ id: `si-f${i}`, title, columnId: COLUMNS[i % 4], week: '2026-W41', sortKey: `a${i}`, createdAt: T, updatedAt: T })), '/');
    const field = page.getByRole('textbox', { name: 'Titel bearbeiten' });
    const report: string[] = [];
    for (let i = 0; i < fieldTitles.length; i++) {
      const card = page.locator(`${SCENE} [data-itemid="si-f${i}"]`).filter({ visible: true }).first();
      const title = card.locator('[data-cardtitle]').first();
      await expect(title).toBeVisible();
      const tb = await title.boundingBox();
      if (!tb) throw new Error(`si-f${i}: no title box`);
      await page.mouse.click(tb.x + 8, tb.y + 6);
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(fieldTitles[i]);
      // r14-kt (KE2; L-78): until something is typed the title is drawn over the field as at rest (spec titelfeld-umbruch); the field
      // itself shows with the first character – then it is as tall as its own lines
      await page.keyboard.type('x');
      await page.keyboard.press('Backspace');
      await expect(field).toHaveValue(fieldTitles[i]);
      await expect(page.locator(`${SCENE} [data-titlelayer]`)).toHaveCount(0);
      // the field's content lines (a mirror of its width, font and wrap) against its box, read once the panel has glided open
      const read = () =>
        field.evaluate((ta) => {
          const cs = getComputedStyle(ta);
          const lh = parseFloat(cs.lineHeight);
          const m = document.createElement('div');
          m.style.cssText = `position:absolute;left:-9999px;top:0;width:${ta.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)}px;font:${cs.font};line-height:${cs.lineHeight};white-space:pre-wrap;overflow-wrap:${cs.overflowWrap};word-break:${cs.wordBreak};hyphens:${cs.hyphens};letter-spacing:${cs.letterSpacing}`;
          m.textContent = (ta as HTMLTextAreaElement).value;
          document.body.appendChild(m);
          const content = Math.round(m.getBoundingClientRect().height / lh);
          m.remove();
          return { box: Math.round(ta.clientHeight / lh), content, overflow: ta.scrollHeight - ta.clientHeight, width: ta.clientWidth };
        });
      await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
      // settled (R13-AB-B4): the end of the glide – the field's width, height and scroll height and the panel's width the same in
      // 20 frames in a row (about 330 ms), the panel wider than 0. Two reads 100 ms apart could take a state before or within the
      // glide: the field takes its new lines with the start of the glide, about 200 ms before its width is right (R13-NR-B1)
      const still = await field.evaluate(
        (ta, sel) =>
          new Promise<boolean>((resolve) => {
            const t0 = performance.now();
            let last = '';
            let same = 0;
            const step = () => {
              const side = document.querySelector(sel);
              const sw = side ? Math.round(side.getBoundingClientRect().width) : 0;
              const key = `${ta.clientWidth} ${ta.clientHeight} ${ta.scrollHeight} ${sw}`;
              same = key === last && sw > 0 ? same + 1 : 0;
              last = key;
              if (same >= 20) resolve(true);
              else if (performance.now() - t0 > 8_000) resolve(false);
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
        `${SCENE} [data-side="details"]`,
      );
      expect(still, `${fieldTitles[i]}: Feld steht still`).toBe(true);
      const r = await read();
      expect(r.content, `${fieldTitles[i]}: Feld hat genau die Zeilen seines Inhalts (${r.width} px)`).toBe(r.box);
      expect(r.overflow, `${fieldTitles[i]}: nichts im Feld verdeckt`).toBeLessThanOrEqual(1);
      report.push(`${fieldTitles[i]}: ${r.content} Zeilen, Feld ${r.box} Zeilen, ${r.width} px`);
      await page.keyboard.press('Escape');
      await expect(field).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
    test.info().annotations.push({ type: 'Titelfeld', description: report.join(' · ') });
  });
});

test.describe('Silbentrennung iPad hoch 820', { tag: ['@ipad', '@board', '@kalender'] }, () => {
  test('SI-E1: 200 Titel ohne überlanges Wort – Text wie vor r13-si1, Höhe höchstens wie vorher (820)', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await expectUnchanged(page, 'ipad-820');
  });

  test('SI-E2: Kalender-Blöcke zeigen mindestens so viel Text wie vorher, hyphens auto und lang de (820)', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await expectBlocksKept(page, 'ipad-820');
  });

  test('Messung = Bild: 100 Titel mit überlangem Wort, getrennt nur an Silben, nichts bewegt sich nach dem ersten Zeichnen (820)', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await expectHyphenated(page, '820', true);
  });

  test('FS7-KASTERL-HAKEN-B3: im Board „Hautcheck“ und „vorbereiten“ ohne Bruch zwischen Buchstaben, lesbar', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await scene(
      page,
      ['Hautcheck', 'Vortrag vorbereiten', 'Blutabnahme', 'Fotos durchgehen', 'Nachbereitung'].map((title, i) => ({ id: `si-f${i}`, title, columnId: 'col-1', week: '2026-W41', sortKey: `a${i}`, createdAt: T, updatedAt: T })),
      '/',
    );
    const names = ['Hautcheck', 'Vortrag vorbereiten', 'Blutabnahme', 'Fotos durchgehen', 'Nachbereitung'];
    await expect.poll(async () => (await titlesOf(page, names)).length).toBe(5);
    await page.waitForTimeout(500);
    const list = await titlesOf(page, names);
    const width = await list[0].evaluate((el) => el.clientWidth);
    test.info().annotations.push({ type: 'Titelbreite', description: `${width} px` });
    await expectCleanBreaks(list, 'iPad hoch');
    // the narrow card is narrow by design (title 76 px beside the 44-px grip): width and characters per line are no finding here
    const narrow = [
      { pruefung: 'breite', grund: 'Kasterl-Titel am iPad hoch ist neben dem 44-px-Griff etwa 76 px breit (FS7-KASTERL-HAKEN-B3)' },
      { pruefung: 'zeichen', grund: 'ein getrenntes langes Wort steht mit wenigen Zeichen je Zeile im 76-px-Titel' },
    ] as const;
    for (const name of ['Hautcheck', 'Vortrag vorbereiten']) {
      const [el] = await titlesOf(page, [name]);
      await expectLesbar(el, { name, ausnahme: narrow });
    }
  });
});

// R14-L1 (r14-na, Auftrag runde14-1.0.2-teil-a Paket NA Anf. 1 and 4 (a); Robin N222 „Schlitzer“): in the profile „voll“ the
// cards of the stage column (frames with their name standing on its side) broke words between two letters – „Steuer|erkläru|ng“ at
// 1180 × 820, 50 px of title – while the next column hyphenated „Sommer-|urlaub“. Cause (probe of r14-na, Nachweis): the board
// measured exactly the drawn width; below 60 px it set no soft hyphen at all (the floor of the views that cut, SI-E4) and the card,
// which never cuts, let the browser break the word anywhere. Now every board title in every state of the profile breaks a word only
// at a soft hyphen – between two letters only where one piece alone does not fit its line: a syllable wider than the line, or a
// token without syllables (a URL, a code) wider than the line.

/** One break between two letters without a hyphen: where, and whether a piece alone does not fit (the only allowed cases). */
interface HardBreak {
  id: string;
  at: string;
  kind: 'silbe' | 'url' | 'hart';
}

/**
 * In the page: the board's card titles in view and every line end between two letters without a soft hyphen, classified – with them
 * the title a chosen card draws over its unchanged field (r14-kt, KE2; R14-NA-B1: the field itself can hold no soft hyphen, ADR 0022
 * SI-E3). `fieldBreaks`: the words wider than a title field that shows itself – none, while nothing is typed.
 */
function readBoardBreaks(phone: boolean): { titles: number; hyphenated: number; breaks: HardBreak[]; fieldBreaks: string[] } {
  const SOFT = '­';
  const out: HardBreak[] = [];
  const canvas = document.createElement('canvas').getContext('2d')!;
  let titles = 0;
  let hyphenated = 0;
  // the phone's card at the touch carries no data-itemid (MobileCard: only the mouse's wrapper) – there its button names it
  const selector = phone ? '[data-tabscene="active"] [role="button"] [data-cardtitle]' : '[data-tabscene="active"] [data-itemid] [data-cardtitle], [data-tabscene="active"] [data-itemid] [data-titlelayer] > :nth-child(2)';
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const card = (el.closest('[data-itemid]') ?? el.closest('[role="button"]')) as HTMLElement;
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) continue;
    titles += 1;
    const text = el.textContent ?? '';
    if (text.includes(SOFT)) hyphenated += 1;
    canvas.font = getComputedStyle(el).font;
    const width = el.clientWidth;
    // the characters' lines (the last rect: a character after a break at a soft hyphen also has one at the end of the line before)
    const tops: number[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let flat = '';
    // r14-kt: where the text is parted by a <wbr> (after „/“, after a dot of an address) – a break point without a hyphen
    const parted = new Set<number>();
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      if (n.previousSibling?.nodeName === 'WBR') parted.add(flat.length);
      for (let i = 0; i < n.data.length; i++) {
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + 1);
        let top = Number.NaN;
        for (const x of Array.from(r.getClientRects())) if (x.height > 0) top = x.top;
        tops.push(top);
      }
      flat += n.data;
    }
    const alnum = /[\p{L}\p{N}]/u;
    let last = -1;
    for (let i = 0; i < flat.length; i++) {
      if (Number.isNaN(tops[i]) || /\s/.test(flat[i]) || flat[i] === SOFT) continue;
      // a new line between two letters that stand next to each other in the text (no space, no soft hyphen between them)
      if (last === i - 1 && Math.abs(tops[i] - tops[last]) > 4 && alnum.test(flat[i]) && alnum.test(flat[last])) {
        let s = last;
        while (s > 0 && !/\s/.test(flat[s - 1])) s--;
        let e = i;
        while (e < flat.length && !/\s/.test(flat[e])) e++;
        const token = flat.slice(s, e);
        const plain = token.split(SOFT).join('');
        const word = plain.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        let kind: HardBreak['kind'] = 'hart';
        if (!/^\p{L}+$/u.test(word)) {
          // a URL or a code has no syllables: a break inside it is allowed only where its piece between two break points (r14-kt: „/“,
          // dots) does not fit its line alone
          let ps = s;
          let pe = e;
          for (const p of parted) {
            if (p > s && p <= last) ps = Math.max(ps, p);
            if (p >= i && p < e) pe = Math.min(pe, p);
          }
          const syllable = flat.slice(ps, pe).split(SOFT).some((part, k, all) => canvas.measureText(k < all.length - 1 ? `${part}‐` : part).width > width + 0.01);
          if (syllable) kind = 'url';
        } else {
          // the piece between soft hyphens that holds the break: only a syllable wider than the line may break inside
          const before = flat.slice(s, last + 1).lastIndexOf(SOFT);
          const pieceStart = before >= 0 ? s + before + 1 : s;
          const after = flat.slice(i, e).indexOf(SOFT);
          const pieceEnd = after >= 0 ? i + after : e;
          // a piece that ends at a soft hyphen stands on its line with the hyphen the browser draws there (as textWrap counts it)
          const piece = flat.slice(pieceStart, pieceEnd).split(SOFT).join('') + (after >= 0 ? '‐' : '');
          // the wrap's tolerance (textWrap EPSILON): „abstim‐“ is 50.33 px in a 50-px title at 1180 × 820 and breaks inside
          if (canvas.measureText(piece).width > width + 0.01) kind = 'silbe';
        }
        out.push({ id: card.getAttribute('data-itemid') ?? (card.getAttribute('aria-label') ?? '').slice(0, 40), at: `${flat.slice(Math.max(s, last - 6), last + 1)}|${flat.slice(i, Math.min(e, i + 6))}`.split(SOFT).join(''), kind });
      }
      last = i;
    }
  }
  // the open title field (a textarea: no text nodes to measure – its words against its inner width, as the browser wraps them)
  const fieldBreaks: string[] = [];
  for (const ta of document.querySelectorAll<HTMLTextAreaElement>('[data-tabscene="active"] [data-itemid] textarea')) {
    const box = ta.getBoundingClientRect();
    if (box.width === 0 || box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) continue;
    const style = getComputedStyle(ta);
    // unseen under the drawn title
    if (Number(style.opacity) < 0.5) continue;
    canvas.font = style.font;
    const inner = ta.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    for (const word of ta.value.split(/\s+/)) {
      if (/\p{L}/u.test(word) && canvas.measureText(word).width > inner + 0.01) fieldBreaks.push(`${ta.closest('[data-itemid]')?.getAttribute('data-itemid') ?? ''}: ${word}`);
    }
  }
  return { titles, hyphenated, breaks: out, fieldBreaks };
}

/** The profile „voll“ at the device's width: the board at rest, at the year's turn (KW 52 and KW 53 on top) and with the details. */
async function expectNoHardBreaks(page: Page, device: Device, label: string): Promise<void> {
  // r14-ks: below 768 px (744t) the board is the phone's page – only the states that exist there (rest; no year's turn, no details)
  const rows = VOLL_STATES.filter((r) => r.view === 'wochenboard' && (r.state === 'V' || r.state === 'Vj') && (!r.devices || r.devices.includes(device)));
  const wanted = rows.flatMap((r) => stepsFor(r, device)).filter((s) => s.key === 'V1' || s.key === 'V1j' || s.key === 'V1j53' || s.key === 'V2').length;
  await panelSideSwitch(page, { board: 'right' });
  await loadFullProfile(page);
  const report: string[] = [];
  let titles = 0;
  let stateCount = 0;
  for (const row of rows) {
    await openRow(page, row);
    for (const step of stepsFor(row, device)) {
      if (step.key !== 'V1' && step.key !== 'V1j' && step.key !== 'V1j53' && step.key !== 'V2') continue;
      await step.run({ page, device, touch: device !== 'maus' });
      await expect(page.locator(`${SCENE} [data-cardtitle]`).first()).toBeVisible();
      const r = await page.evaluate(readBoardBreaks, device === 'handy');
      titles += r.titles;
      stateCount += 1;
      const allowed = r.breaks.filter((b) => b.kind !== 'hart');
      const syllables = allowed.filter((b) => b.kind === 'silbe');
      report.push(
        `${step.key}: ${r.titles} Titel, ${r.hyphenated} mit Trennstellen; in URLs ${allowed.length - syllables.length}, Silbe zu breit ${syllables.length}${syllables.length ? ` (${syllables.map((b) => b.at).join(', ')})` : ''}` +
          `; Titelfeld ohne Trennstriche ${r.fieldBreaks.length}`,
      );
      // r14-kt (KE2; L-78): until then counted and noted only (R14-NA-B1 open)
      expect(r.fieldBreaks, `${label} ${step.key}: kein unverändertes Titelfeld, dessen Wort ohne Trennstrich bricht`).toEqual([]);
      expect(r.breaks.filter((b) => b.kind === 'hart').map((b) => `${b.id}: ${b.at}`), `${label} ${step.key}: kein Wort zwischen zwei Buchstaben ohne Trennstrich`).toEqual([]);
    }
  }
  test.info().annotations.push({ type: `Profil voll ${label}`, description: report.join(' · ') });
  expect(stateCount, `${label}: Ruhe, Jahreswechsel (zwei Lagen) und Details – am Handy-Layout nur Ruhe`).toBe(device === 'handy' ? 1 : 4);
  expect(stateCount).toBe(wanted);
  expect(titles).toBeGreaterThan(device === 'handy' ? 8 : 40);
}

test.describe('Silbentrennung im Profil voll (R14-L1) · Maus', { tag: ['@desktop', '@tablet', '@board'] }, () => {
  test('R14-L1: Wochenboard „voll“ ohne Wort zwischen zwei Buchstaben getrennt, mit und ohne Leiste (1440, Tablet 1024)', async ({ page }) => {
    const w = page.viewportSize()?.width ?? 0;
    await expectNoHardBreaks(page, 'maus', String(w));
  });
});

test.describe('Silbentrennung im Profil voll (R14-L1) · Touch', { tag: ['@ipad', '@board'] }, () => {
  test('R14-L1: Wochenboard „voll“ ohne Wort zwischen zwei Buchstaben getrennt, mit und ohne Leiste (820t)', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await expectNoHardBreaks(page, 'touch', '820t');
  });

  test('R14-L1: Wochenboard „voll“ ohne Wort zwischen zwei Buchstaben getrennt, mit und ohne Leiste (1180t)', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await expectNoHardBreaks(page, 'touch', '1180t');
  });

  // r14-ks (E21, Robin N222 „Schlitzer“; Abnahme (d)): the two further formats of the order – the iPad Pro 12.9″ across and the
  // iPad mini upright
  test('r14-ks (E21): Wochenboard „voll“ ohne Wort zwischen zwei Buchstaben getrennt, mit und ohne Leiste (1366t)', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 1024 });
    await expectNoHardBreaks(page, 'touch', '1366t');
  });

  test('r14-ks (E21): Wochenboard „voll“ ohne Wort zwischen zwei Buchstaben getrennt, mit und ohne Leiste (744t)', async ({ page }) => {
    await page.setViewportSize({ width: 744, height: 1133 });
    // below 768 px the phone's layout (gestaltungZustaende WIDTHS: 744t = device „handy“ with touch)
    await expectNoHardBreaks(page, 'handy', '744t');
  });

  // r14-ks (E21, E22; L-78): the stage column's title at 1180t is 168 px wide now (columns from 208 px, no grip) – before 50 px beside
  // the 44-px grip, readable only with two exceptions; the rule holds without them
  test('R14-L1: das lange Wort in der Stufen-Spalte lesbar (1180t)', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await loadFullProfile(page);
    const row = VOLL_STATES.find((r) => r.view === 'wochenboard' && r.state === 'Vj')!;
    await openRow(page, row);
    await stepsFor(row, 'touch').find((s) => s.key === 'V1j53')!.run({ page, device: 'touch', touch: true });
    // the stage column's card with the 78-letter word (seedVoll FULL_LONG_WORD), no URL in it: the helper's checks apply in full
    const card = page.locator(`${SCENE} [data-itemid$="-col-3-1"]`).filter({ visible: true }).first();
    const title = card.locator('[data-cardtitle]');
    await expect(title).toBeVisible();
    expect(await title.evaluate((el) => el.clientWidth), 'Titel der Stufen-Spalte mindestens 120 px').toBeGreaterThanOrEqual(120);
    await expectLesbar(title, { name: 'Stufen-Spalte, langes Wort' });
  });
});

test.describe('Silbentrennung Handy 390', { tag: ['@mobile', '@handy', '@kalender'] }, () => {
  test('SI-E1: 200 Titel ohne überlanges Wort – Text wie vor r13-si1, Höhe höchstens wie vorher (390)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await expectUnchanged(page, 'mobile-390');
  });

  test('100 Titel mit überlangem Wort sind getrennt nur an Silben (390)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await expectHyphenated(page, '390', false);
  });

  // R14-KT-B7: a window 1 to 4 px wider and back – the long word kept the breaks of the wider width and broke between two letters
  test('R14-KT-B7: Fenster 1 bis 4 px breiter und zurück – dieselben Zeilen wie vorher, nie ein Bruch zwischen Buchstaben', async ({ page }) => {
    const title = 'Kraftfahrzeughaftpflichtversicherung';
    await page.setViewportSize({ width: 390, height: 844 });
    await scene(page, [{ id: 'si-b7', title, columnId: COLUMNS[0], week: '2026-W41', sortKey: 'a1', createdAt: T, updatedAt: T }], '/');
    const text = page.locator(`${SCENE} [data-cardtitle]`).filter({ visible: true }).first();
    await expect(text).toBeVisible();
    /** The lines at `width` once they stand (two looks four frames apart the same). */
    const at = async (width: number): Promise<LineBreakCheck> => {
      await page.setViewportSize({ width, height: 844 });
      let last = '';
      await expect
        .poll(async () => {
          const was = last;
          await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r()))))));
          last = JSON.stringify((await text.evaluate(readLineBreaks)).lines);
          return last === was;
        })
        .toBe(true);
      return text.evaluate(readLineBreaks);
    };
    // the edge: the widest window where the word does not fit its line alone
    let edge = 0;
    for (let w = 430; w >= 320 && !edge; w -= 4) if ((await at(w)).lines.length > 1) for (let v = w + 4; v >= w && !edge; v -= 1) if ((await at(v)).lines.length > 1) edge = v;
    expect(edge, 'eine Breite, an der das Wort bricht').toBeGreaterThan(0);
    for (const d of [1, 2, 3, 4]) {
      await at(edge - 20);
      const ref = await at(edge);
      await at(edge + d);
      const back = await at(edge);
      expect(back.lines, `+${d} px und zurück`).toEqual(ref.lines);
      expect(back.hardBreaks, `+${d} px und zurück: kein Bruch zwischen Buchstaben`).toEqual([]);
    }
  });

  test('R13-K5-D15: Ganztags-Chips „Augenarzt“ und „Kino“ ohne Bruch zwischen Buchstaben', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await scene(
      page,
      [
        { id: 'si-d1', title: 'Augenarzt', columnId: 'col-1', week: '2026-W41', date: '2026-10-09', sortKey: 'a1', createdAt: T, updatedAt: T },
        { id: 'si-d2', title: 'Kino', columnId: 'col-3', week: '2026-W41', date: '2026-10-09', sortKey: 'a2', createdAt: T, updatedAt: T },
      ],
      '/calendar',
    );
    const hours = page.getByRole('button', { name: 'Stunden anzeigen' }).first();
    if (await hours.isVisible()) await hours.tap();
    const chip = page.locator(`${SCENE} [data-calpage="current"] [data-itemid="si-d1"]`).filter({ visible: true }).first();
    await expect(chip).toBeVisible();
    const text = byShownText(chip, 'Augenarzt').first();
    const check = await text.evaluate(readLineBreaks);
    test.info().annotations.push({ type: 'Zeilen', description: check.lines.join(' / ') });
    expect(check.hardBreaks, 'kein „Augenarz|t“').toEqual([]);
  });
});
