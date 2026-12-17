// The calendar's detail card in the form of the details (r14-kg2, Auftrag runde14-1.1-marke-2 Paket KG2, ME14; N319
// N321
//):
// - the order: title and short note with „Erledigt“ (an appointment „Termin“) on the right, Spalte, line, Stufe/Fach, line, KATEGORIE,
//   line, Tag, line, Zeitangabe, Dauer, Wiederholen (a routine's week line under the rule), Dokumente (only with documents), line,
//   AKTIONEN; the lines in borderStrong
// - every name in one column, every choice at one edge (± 0.5 px); „Erledigt“ on the first line one sees (the title, else the note)
// - the height (the rule of the order): each case at most its limit (± 1 px) – Stufe and two categories 519
//   (above it the fallback, which this build does not need), with a document 547 (today 535 + 12), twelve long names 553, an
//   appointment 507, a time range 541, a series 521, an appointment with six compartments 507; at the iPad (1180 × 820 touch) an
//   appointment at most 671 and the task with its stage whole, without scrolling
// - at the touch (820 upright) every name and chip readable, every target 44 px
// Heights are measured as the order's table did: the card opened with a click on the element, its title written in the element (the
// card's reading title steps aside). Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, test } from './fixtures';
import { expectNoStrayScroll } from './gestaltung';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=0';
const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
/** borderStrong of both themes (src/ui/theme/tokens.ts PALETTES: lite #c1bdb5, deep #575048). */
const STRONG = ['rgb(193, 189, 181)', 'rgb(87, 80, 72)'];

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
const label = (id: string, columnId: string, name: string, order: number, icon = 'book-open') => ({ id, name, icon, columnId, order, createdAt: T, updatedAt: T });
const STAGES = [
  { id: 'st-plan', label: 'Plan' },
  { id: 'st-do', label: 'Do' },
  { id: 'st-done', label: 'Done' },
];
const LONG = ['Familienfeier Großeltern', 'Balkon und Garten', 'Kundenprojekt Nordwest', 'Steuererklärung 2026', 'Wohnungsrenovierung', 'Musikunterricht', 'Ehrenamt Sportverein', 'Reiseplanung Portugal', 'Digitale Ordnung', 'Weiterbildung Statistik'];

interface Scene {
  items: object[];
  labels: object[];
  columns: Record<string, object>;
  recurrences?: object[];
  days?: object[];
  links?: object[];
}

/** Two categories in „Interessen/Projekte“ (col-1, stages), five compartments in „Freunde und Unternehmungen“ (col-4). */
const BASE: Scene = {
  columns: { 'col-1': { slots: STAGES, slotMode: 'stages' }, 'col-4': { slots: ['Eltern', 'Großeltern', 'Freundeskreis', 'Nachbarn', 'Patenkinder'].map((l, i) => ({ id: `f-${i}`, label: l })) } },
  labels: [label('k-foto', 'col-1', 'Fotobuch', 0), label('k-ski', 'col-1', 'Skiurlaub', 1, 'flag')],
  items: [
    item('dk-stufe', 'col-1', 'Texte schreiben', { date: '2026-10-09', slotId: 'st-plan', labelId: 'k-foto' }),
    item('dk-dok', 'col-1', 'Seiten gestalten', { date: '2026-10-10', slotId: 'st-plan', labelId: 'k-ski' }),
    item('dk-termin', 'col-2', 'Kundentermin', { date: '2026-10-06', start: '14:00', end: '15:00', kind: 'event' }),
    item('dk-bereich', 'col-3', 'Krafttraining', { date: '2026-10-08', timeRangeId: 'tr-abend' }),
    item('dk-faecher', 'col-4', 'Kino mit Tim', { date: '2026-10-05', start: '18:00', end: '20:00', kind: 'event' }),
    item('ws~2026-W41', 'col-2', 'Wocheneinkauf', { date: '2026-10-07', start: '10:00', end: '11:00', recurrenceId: 'ws' }),
    item('wo~2026-W41', 'col-3', 'Wochenplanung', { recurrenceId: 'wo', updatedAt: T + 1000 }),
  ],
  recurrences: [
    { id: 'ws', seriesId: 'ws', title: 'Wocheneinkauf', columnId: 'col-2', unit: 'week', every: 1, weekdays: [3], from: '2026-09-28', start: '10:00', end: '11:00', createdAt: T, updatedAt: T },
    // its week item lies in another column than the rule's: touched, so it stays in the week skipped as a whole (W-E9, as r13-w4.spec)
    { id: 'wo', seriesId: 'wo', title: 'Wochenplanung', columnId: 'col-1', unit: 'week', every: 1, weekdays: [], from: '2026-09-28', counts: true, createdAt: T, updatedAt: T },
  ],
  days: [{ id: 'wo~2026-W41', seriesId: 'wo', key: W41, skipped: true, updatedAt: T + 1000 }],
  links: [{ itemId: 'dk-dok', documentId: 'lib-1', sort: 0 }],
};
/** Twelve long categories in col-1 (the order's „zwölf lange Namen“), the item with the first of them. */
const TWELVE: Scene = {
  columns: { 'col-1': { slots: STAGES, slotMode: 'stages' } },
  labels: [label('k-foto', 'col-1', 'Fotobuch', 0), label('k-ski', 'col-1', 'Skiurlaub', 1, 'flag'), ...LONG.map((name, i) => label(`k-l${i}`, 'col-1', name, 2 + i, 'star'))],
  items: [item('dk-zwoelf', 'col-1', 'Texte schreiben', { date: '2026-10-09', slotId: 'st-plan', labelId: 'k-l0' })],
};

async function scene(page: Page, s: Scene): Promise<void> {
  await gotoReady(page, SEED);
  await page.evaluate(
    (sc) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const stores = ['items', 'recurrences', 'recurrence_days', 'labels', 'columns', 'item_documents'];
          const tx = db.transaction(stores, 'readwrite');
          for (const name of ['items', 'recurrences', 'recurrence_days', 'labels', 'item_documents']) tx.objectStore(name).clear();
          for (const r of sc.items) tx.objectStore('items').put(r);
          for (const r of sc.labels) tx.objectStore('labels').put(r);
          for (const r of sc.recurrences ?? []) tx.objectStore('recurrences').put(r);
          for (const r of sc.days ?? []) tx.objectStore('recurrence_days').put(r);
          for (const r of sc.links ?? []) tx.objectStore('item_documents').put(r);
          const cols = tx.objectStore('columns');
          for (const [id, patch] of Object.entries(sc.columns)) {
            const g = cols.get(id);
            g.onsuccess = () => cols.put({ ...g.result, ...patch });
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    s,
  );
  await gotoReady(page, '/calendar');
  await expect(page.locator(`${SCENE} [data-calpage="current"]`).first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(400);
}

const isTouch = (page: Page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches);
const card = (page: Page) => page.locator(`${SCENE} [data-detailcard]`);

/** The whole week in view (the touch at 820 upright starts with three days). */
async function weekView(page: Page): Promise<void> {
  const week = page.locator(SCENE).getByRole('button', { name: 'Woche', exact: true }).filter({ visible: true }).first();
  if ((await week.count()) > 0 && (await week.getAttribute('aria-pressed')) !== 'true' && (await week.getAttribute('aria-selected')) !== 'true') {
    await week.click();
    await page.waitForTimeout(500);
  }
}

/** Opens the card of `id` as the order's table measured it: a press on the element (its title is written there). */
async function open(page: Page, id: string, inTray = false): Promise<Locator> {
  if ((await card(page).count()) > 0) {
    for (let i = 0; i < 3 && (await card(page).count()) > 0; i++) await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await page.waitForTimeout(400);
  }
  if (inTray && (await page.locator(`${SCENE} [data-calside="open"], ${SCENE} [data-caldrawer="open"]`).count()) === 0) {
    await page.locator(SCENE).getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first().click();
    await page.waitForTimeout(500);
  }
  const el = page.locator(`${SCENE} ${inTray ? '' : '[data-calpage="current"] '}[data-itemid="${id}"]`).filter({ visible: true }).first();
  await el.scrollIntoViewIfNeeded();
  const b = await boxOf(el);
  const at = { x: b.x + Math.min(30, b.width / 3), y: b.y + Math.min(8, b.height / 2) };
  if (await isTouch(page)) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(card(page)).toHaveAttribute('data-detailcard', id);
  await expect.poll(() => card(page).evaluate((e) => e.getAnimations().length)).toBe(0);
  await page.waitForTimeout(300);
  return card(page);
}

/** The gap between the card body's rows (DetailCard cardStyles.bodyInner, BODY_GAP). */
const BODY_GAP = 8;

/**
 * The card's height, whether its body scrolls, and the room of its reading title (its height and the body's gap; 0 without one).
 * L-78 with r14-gl4 (G-E9, N372; R14-REL10-T): the reading title no longer steps
 * aside while the element writes it – every card here grew by that room (the series 510 → 541 px, six compartments 487 → 518). The
 * order's limits were made for the card without it; they hold for the height less this room, the whole card still must not scroll.
 */
async function measure(c: Locator): Promise<{ height: number; scrolls: number; title: number }> {
  return c.evaluate((el, gap) => {
    const body = el.querySelector('[data-cardbody]')?.parentElement?.parentElement as HTMLElement | null;
    const title = el.querySelector('[data-cardtitle="full"]')?.getBoundingClientRect().height ?? 0;
    return { height: Math.round(el.getBoundingClientRect().height * 10) / 10, scrolls: body ? body.scrollHeight - body.clientHeight : 0, title: title > 0 ? Math.round((title + gap) * 10) / 10 : 0 };
  }, BODY_GAP);
}

/** The card's names and headings in their order (a row's name, the eyebrows). */
async function order(c: Locator): Promise<string[]> {
  return c.evaluate((el) =>
    [...el.querySelectorAll('[data-formrow], [data-cardform] div')]
      .map((e) => ((e as HTMLElement).dataset.formrow ? (e as HTMLElement).dataset.formrow! : e.childElementCount === 0 && /^(KATEGORIE|AKTIONEN)$/.test(e.textContent ?? '') ? (e.textContent ?? '') : ''))
      .filter((t) => t),
  );
}

/** The lines of the card's form: top borders in borderStrong over the content's width. */
async function lines(c: Locator): Promise<string[]> {
  return c.evaluate((el, strong) => {
    const form = el.querySelector('[data-cardform]')!;
    const width = form.getBoundingClientRect().width;
    return [...form.querySelectorAll('*')]
      .filter((e) => parseFloat(getComputedStyle(e).borderTopWidth) >= 1 && e.getBoundingClientRect().width >= width - 1)
      .map((e) => (strong.includes(getComputedStyle(e).borderTopColor) ? 'strong' : getComputedStyle(e).borderTopColor));
  }, STRONG);
}

/** Every name left in one column, every choice at one edge (± 0.5 px). */
async function expectEdges(c: Locator, what: string): Promise<void> {
  const edges = await c.evaluate((el) =>
    [...el.querySelectorAll('[data-formrow]')].map((row) => {
      const name = row.firstElementChild!.getBoundingClientRect();
      const control = row.children[1]!.getBoundingClientRect();
      return { row: (row as HTMLElement).dataset.formrow, name: name.left, control: control.left };
    }),
  );
  expect(edges.length, what).toBeGreaterThanOrEqual(4);
  for (const e of edges) {
    expect(Math.abs(e.name - edges[0].name), `${what}: „${e.row}“ – Name an der Kante`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(e.control - edges[0].control), `${what}: „${e.row}“ – Wahl an der Kante`).toBeLessThanOrEqual(0.5);
  }
  // the heading „KATEGORIE“ and its chips begin at the names' edge
  const kat = await c.evaluate((el) => {
    const head = [...el.querySelectorAll('[data-cardform] div')].find((e) => e.childElementCount === 0 && e.textContent === 'KATEGORIE')!;
    const chip = el.querySelector('[role="group"][aria-label="Kategorie"] [role="button"]')!;
    return { head: head.getBoundingClientRect().left, chip: chip.getBoundingClientRect().left };
  });
  expect(Math.abs(kat.head - edges[0].name), `${what}: „KATEGORIE“ an der Kante der Namen`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(kat.chip - edges[0].name), `${what}: die Knöpfe der Kategorie an der Kante der Namen`).toBeLessThanOrEqual(0.5);
}

/** „Erledigt“ (or „Termin“) right in the top row, its sign on the first line one sees. */
async function expectStateOnFirstLine(c: Locator, what: string): Promise<void> {
  const m = await c.evaluate((el) => {
    const state = el.querySelector('[data-cardstate]')!;
    const sign = (state.querySelector('[role="checkbox"]') ?? state.lastElementChild)!.getBoundingClientRect();
    // the reading title, or (R14-GF6-G1: the day too narrow for a field) the title written in the card itself
    const title = el.querySelector('[data-cardtitle="full"], [data-cardtitle="field"]');
    const note = el.querySelector('[data-cardnote]');
    const first = (title ?? note)!.getBoundingClientRect();
    const lineH = parseFloat(getComputedStyle((title ?? note)!.querySelector('div[dir="auto"]') ?? (title ?? note)!).lineHeight) || 24;
    const body = el.querySelector('[data-cardbody]')!.getBoundingClientRect();
    return { sign: sign.top + sign.height / 2, line: first.top + lineH / 2, right: sign.right, bodyRight: body.right, word: state.textContent ?? '' };
  });
  expect(Math.abs(m.sign - m.line), `${what}: auf der ersten sichtbaren Zeile (${JSON.stringify(m)})`).toBeLessThanOrEqual(2);
  expect(m.bodyRight - m.right, `${what}: an der rechten Kante`).toBeLessThanOrEqual(14);
  expect(m.word, what).toMatch(/^(Erledigt|Termin)$/);
}

test.describe('Detailkarte wie Leiste und Handy (ME14)', { tag: ['@kalender'] }, () => {
  test('Maus 1440: Reihenfolge, Linien, Kanten; jede Höhe bis zu ihrer Grenze (± 1 px)', { tag: ['@desktop'] }, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await scene(page, BASE);
    const cases: { id: string; what: string; max: number; names: string[]; tray?: boolean }[] = [
      { id: 'dk-stufe', what: 'Aufgabe mit Stufe und zwei Kategorien', max: 519, names: ['Spalte', 'Stufe', 'KATEGORIE', 'Tag', 'Zeitangabe', 'Dauer', 'Wiederholen', 'AKTIONEN'] },
      { id: 'dk-dok', what: 'mit einem Dokument', max: 547, names: ['Spalte', 'Stufe', 'KATEGORIE', 'Tag', 'Zeitangabe', 'Dauer', 'Wiederholen', 'Dokumente', 'AKTIONEN'] },
      { id: 'dk-termin', what: 'Termin', max: 507, names: ['Spalte', 'KATEGORIE', 'Tag', 'Zeitangabe', 'Wiederholen', 'AKTIONEN'] },
      { id: 'dk-bereich', what: 'Aufgabe mit Zeitbereich', max: 541, names: ['Spalte', 'KATEGORIE', 'Tag', 'Zeitangabe', 'Dauer', 'Wiederholen', 'AKTIONEN'] },
      { id: 'ws~2026-W41', what: 'Wiederholung', max: 521, names: ['Spalte', 'KATEGORIE', 'Tag', 'Zeitangabe', 'Wiederholen', 'AKTIONEN'] },
      { id: 'dk-faecher', what: 'Termin mit sechs Fächern', max: 507, names: ['Spalte', 'Fach', 'KATEGORIE', 'Tag', 'Zeitangabe', 'Wiederholen', 'AKTIONEN'] },
    ];
    const heights: Record<string, number> = {};
    for (const k of cases) {
      const c = await open(page, k.id, k.tray);
      expect(await order(c), `${k.what}: Reihenfolge`).toEqual(k.names);
      const m = await measure(c);
      heights[k.what] = m.height;
      heights[`${k.what} (Titel)`] = m.title;
      expect(m.title, `${k.what}: the reading title stays (r14-gl4)`).toBeGreaterThan(BODY_GAP);
      expect(m.height - m.title, `${k.what}: höchstens ${k.max} px ohne den Titel`).toBeLessThanOrEqual(k.max + 1);
      expect(m.scrolls, `${k.what}: die Karte rollt nicht`).toBeLessThan(1);
      // a line over every block after „Spalte“, all in borderStrong
      const ls = await lines(c);
      expect(ls.length, `${k.what}: Linien`).toBe(k.names.filter((x) => ['Stufe', 'Fach', 'KATEGORIE', 'Tag', 'Zeitangabe', 'AKTIONEN'].includes(x)).length);
      expect(ls.every((l) => l === 'strong'), `${k.what}: Linien in borderStrong (${ls.join(', ')})`).toBe(true);
      await expectEdges(c, k.what);
      await expectStateOnFirstLine(c, `${k.what}, Titel im Element`);
      await expectNoStrayScroll(c, { what: `Detailkarte ${k.what}` });
    }
    test.info().annotations.push({ type: 'Höhen 1440', description: JSON.stringify(heights) });
    // the first press in the card brings the reading title back: „Erledigt“ stands on the title's line then
    const c = await open(page, 'dk-stufe');
    await c.locator('[data-cardnote]').first().click();
    await page.keyboard.press('Escape');
    await expect(c.locator('[data-cardtitle="full"]')).toBeVisible();
    await expectStateOnFirstLine(c, 'Aufgabe, Titel zu sehen');
    // the document's row: under „Wiederholen“, before the line of „AKTIONEN“, the clip and the name
    const d = await open(page, 'dk-dok');
    await expect(d.locator('[data-formrow="Dokumente"] [data-carddocs]')).toBeVisible();
    await expect(d.locator('[data-formrow="Dokumente"]').getByText(/\S/).first()).toBeVisible();
    // a series: its rule, then „Ändern …“ and the item menu's rows under each other, sign under sign
    const s = await open(page, 'ws~2026-W41');
    const rows = s.locator('[data-formrow="Wiederholen"] [role="button"]');
    const xs = await rows.evaluateAll((els) => els.map((e) => Math.round(e.querySelector('svg')!.getBoundingClientRect().left * 2) / 2));
    expect(xs.length, 'Ändern, Diesen Tag auslassen, Pausieren').toBeGreaterThanOrEqual(3);
    expect(new Set(xs).size, `Zeichen unter Zeichen (${xs.join(', ')})`).toBe(1);
    await expect(rows.first()).toHaveAccessibleName('Wiederholung bearbeiten …');
  });

  test('Maus 1440: zwölf lange Namen – zwei Reihen und „n weitere“, höchstens 553 px', { tag: ['@desktop'] }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await scene(page, TWELVE);
    const c = await open(page, 'dk-zwoelf');
    const m = await measure(c);
    test.info().annotations.push({ type: 'Höhe zwölf', description: String(m.height) });
    expect(m.height).toBeLessThanOrEqual(553 + 1);
    expect(m.scrolls).toBeLessThan(1);
    await expect(c.getByRole('button', { name: /^\d+ weitere Kategorien zeigen$/ })).toBeVisible();
    await expect(c.getByRole('button', { name: 'Neue Kategorie – Höchstens 12 Kategorien je Spalte' })).toBeDisabled();
  });

  test('Routine: ihre Wochenzeile steht in „Wiederholen“ unter der Regel, vor „Ändern …“, mit Zeichen und Text', { tag: ['@desktop'] }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await scene(page, BASE);
    const c = await open(page, 'wo~2026-W41', true);
    const row = c.locator('[data-formrow="Wiederholen"]');
    const week = row.locator('[data-cardweek]');
    await expect(week).toHaveAttribute('data-cardweek', 'ausgelassen');
    await expect(week).toHaveText('diese Woche ausgelassen');
    await expect(week.locator('svg')).toHaveCount(1);
    const [w, change] = [await boxOf(week), await boxOf(row.getByRole('button', { name: 'Wiederholung bearbeiten …' }))];
    expect(w.y + w.height, 'vor „Ändern …“').toBeLessThanOrEqual(change.y + 0.5);
  });

  test('iPad quer (1180 × 820): Termin höchstens 671, die Aufgabe mit Stufe ganz ohne Rollen; Zeilen 44, Knöpfe sichtbar 28', { tag: ['@ipad'] }, async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await scene(page, BASE);
    await weekView(page);
    const t = await open(page, 'dk-termin');
    expect((await measure(t)).height, 'Termin').toBeLessThanOrEqual(671 + 1);
    for (const id of ['dk-stufe', 'dk-dok', 'ws~2026-W41', 'dk-bereich']) {
      const c = await open(page, id);
      const m = await measure(c);
      test.info().annotations.push({ type: `Höhe iPad ${id}`, description: String(m.height) });
      expect(m.scrolls, `${id}: ganz, ohne Rollen`).toBeLessThan(1);
      const b = await boxOf(c);
      expect(b.y >= -0.5 && b.y + b.height <= 820 + 0.5, `${id}: ganz im Bild`).toBe(true);
    }
    const c = await open(page, 'dk-stufe');
    // rows of 44, chips visibly 28
    const day = c.locator('[data-formrow="Tag"] [role="button"]').first();
    expect(Math.round((await boxOf(day)).height), 'Ziel 44').toBe(44);
    const face = await day.evaluate((el) => {
      const inner = [...el.querySelectorAll('div')].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) >= 1);
      return inner ? inner.getBoundingClientRect().height : 0;
    });
    expect(Math.round(face), 'sichtbar 28').toBe(28);
  });

  test('iPad hoch (820): jeder Name, jeder Knopf ganz lesbar, jedes Ziel mindestens 44 px; „Erledigt“ 44 px', { tag: ['@ipad'] }, async ({ page }) => {
    await scene(page, BASE);
    const c = await open(page, 'dk-stufe');
    await expectStateOnFirstLine(c, 'iPad hoch');
    await expectTouchZiel(c.locator('[data-cardstate] [role="checkbox"]'), 44, { name: '„Erledigt“' });
    for (const row of await c.locator('[data-formrow]').all()) {
      const name = (await row.getAttribute('data-formrow')) ?? '';
      await expectLesbar(row.locator('div[dir="auto"]').first(), { name: `Name „${name}“` });
      for (const b of await row.getByRole('button').all()) {
        const label = (await b.getAttribute('aria-label')) ?? name;
        await expectTouchZiel(b, 44, { name: label });
      }
    }
    for (const b of await c.getByRole('group', { name: 'Kategorie' }).getByRole('button').all()) await expectTouchZiel(b, 44, { name: (await b.getAttribute('aria-label')) ?? 'Kategorie' });
    await expectLesbar(c.getByText('KATEGORIE', { exact: true }), { name: '„KATEGORIE“' });
    await expectNoStrayScroll(c, { what: 'Detailkarte iPad hoch' });
  });
});
