// Kopfzeile und Menü „Ansicht“ in allen Ansichten (sechs seit r14-ph, N314; r13-gk3; Robin N187 „Und auch dieser Übergang nach unten, weg mit dem“,
// „Dann hast du einfach Ansicht bearbeiten, dieses Feld ganz nach links geschoben, ohne Grund“, „Macht da einfach ein
// Standard-Einstellungsmenü, das sich pro Seite einfach ändert, ganz rechts“; docs/runde13/n187/SPEZ.md §2.1, §2.8, §3, §9 A3, A8,
// R5-E3). Je Projekt und Ansicht:
//   k1 rechts dieselben Werkzeuge in derselben Folge (↶ ↷ Menü ◐ Konto; Touch ohne ◐, unter 1024 ohne ↷; Handy ↶ Menü Konto);
//      der Menüknopf in Ruhe ohne Fläche, Rand und Beschriftung, rechts von ihm nur Hell/Dunkel (Maus) und das Konto;
//   k2 nichts läuft über, nichts überdeckt sich, kein Text abgeschnitten, nichts unter der Haarlinie (A3);
//   k3 die Seite beginnt direkt unter der Haarlinie (Board: Spaltenköpfe, Kalender: Kopf, Pinnwand: Fläche, Markdown:
//      Dateiliste; ohne Tisch-Streifen, SPEZ §2.8);
//   k4 das Menü „Ansicht“ jeder Seite: Kopf „ANSICHT · <Seite>“, Zeilen nach SPEZ §3.2, min(B − 16, 320) breit (seit der
//      Sammelrunde Los 1.0.2-C, R14-SCHLUSS-B-P2; vorher 288 ab 768 px),
//      rechtsbündig mit dem Knopf, 6 px unter der Haarlinie; auf „Fotos“ gesperrt (bis r14-tp2 auch auf dem Tagesplan); am Touch
//      jede Zeile ≥ 44 px.
// Dazu jede Steuerung per Klick und Tipp: „Spalten bearbeiten …“ mit „Fertig“, die Spalten und Rückgängig/Wiederholen,
// „Zeitbereiche bearbeiten …“, „Details-Seite“ der Pinnwand (gleich in Einstellungen › Darstellung), „Markdown importieren …“,
// Anlegen und Verlauf auf Pinnwand und unter „Markdown“ (r14-ze, N315: vorher „Markdown-Editor“), und die Render-Probe.
// Überholt durch N187 (L-78, je Fall neu gefasst): r13-kz1 h1 „jede Steuerung von vorher direkt im Reiter“ (jetzt: im Menü
// „Ansicht“ bzw. auf der Seite), h3 „die Seite beginnt, wo sie vorher begann“ (jetzt: direkt unter der Haarlinie), h4 „Reiter und
// gewähltes Feld im Ton der Seite, die Hairline überdeckt“ (genau das verbietet N187), h5 „820: Ansicht mit Text“ (jetzt ein nackter
// Symbolknopf) und am Handy „kein Ansicht“ (jetzt hat jede Seite ihr Menü).

import type { Locator, Page } from '@playwright/test';

import { navPlacement, topbarRedo, topbarStage } from '../../src/core/layout/topbarFit';
import { type AnsichtName, ansicht, ansichtMenue, ansichtMenueKnopf, dateiNeu, dateiNeuKnopf, kalenderModus, kalenderModusJetzt, kalenderModusKnopf, kopfzeile, pinnwandWerkzeug } from './ansicht';
import { boxOf, expect, gotoReady, installRenderCounter, onScreen, readRenderCount, SEED_COLUMNS, startRenderCount, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const button = (page: Page, name: string | RegExp): Locator => kopfzeile(page).getByRole('button', { name, exact: typeof name === 'string' });
type ViewKey = 'dayplan' | 'board' | 'calendar' | 'canvas' | 'library' | 'photos';
// r14-ph (L-78 with Robin N314 „eine Comes Later“, ME20): „Fotos“ is the sixth view – a page that comes later like the day plan
const VIEWS: readonly { key: ViewKey; label: AnsichtName }[] = [
  { key: 'dayplan', label: 'Tagesplan' },
  { key: 'calendar', label: 'Kalender' },
  { key: 'board', label: 'Wochenboard' },
  { key: 'canvas', label: 'Pinnwand' },
  { key: 'library', label: 'Markdown' },
  { key: 'photos', label: 'Fotos' },
];
/** The views that are one page that comes later (no page start to measure, the menu „Ansicht“ disabled). */
// r14-tp2 (L-78 with N291 „einfügen in das Gesamtkonzept“): the day plan is a page of its own since 1.1 – only „Fotos“ comes later
const LATER: readonly ViewKey[] = ['photos'];

const touchProject = (): boolean => !!test.info().project.use.hasTouch;

/** The bar's tools on the right (k1) by project: mouse, touch from 1024, touch below 1024, phone. */
function expectedTools(width: number): string[] {
  if (width < 768) return ['Rückgängig', 'Ansicht', 'Konto'];
  if (!touchProject()) return ['Rückgängig', 'Wiederholen', 'Ansicht', 'Darstellung', 'Konto'];
  return width >= 1024 ? ['Rückgängig', 'Wiederholen', 'Ansicht', 'Konto'] : ['Rückgängig', 'Ansicht', 'Konto'];
}

const norm = (name: string): string =>
  name
    .replace(/^(Rückgängig|Wiederholen)\b.*$/, '$1')
    .replace(/^Ansicht\b(?! wechseln).*$/, 'Ansicht')
    .replace(/^(Helle|Dunkle) Darstellung$/, 'Darstellung')
    .replace(/^Konto und Einstellungen.*$/, 'Konto');

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface BarState {
  barBottom: number;
  barScroll: number;
  barClient: number;
  /** The tools right of the views (names normalised by `norm`), left to right. */
  tools: string[];
  buttons: (Rect & { name: string })[];
  /** The menu button at rest: its background, border width and its text. */
  menuButton: { bg: string; border: string; text: string; right: number } | null;
  /** Elements reaching below the hairline (A3). */
  below: string[];
  cut: string[];
  start: number | null;
}

/** One measurement of the visible scene's bar and its page start (getBoundingClientRect, computed styles). */
async function barState(page: Page, view: ViewKey): Promise<BarState> {
  return kopfzeile(page).evaluate((toolbar, v) => {
    const rect = (e: Element): Rect => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const shown = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const b = toolbar.getBoundingClientRect();
    const track = toolbar.querySelector('[role="tablist"]') ?? toolbar.querySelector('[data-viewswitch]');
    const trackRight = track ? track.getBoundingClientRect().right : b.left;
    const buttons = [...toolbar.querySelectorAll('[role="button"], [role="tab"]')].filter(shown);
    const tools = buttons.filter((x) => x.getAttribute('role') === 'button' && x.getBoundingClientRect().left >= trackRight - 0.5 && !x.closest('[data-viewswitch]'));
    // the menu button and its drawn face (IconButton: the face is its first child)
    const menuHit = toolbar.querySelector('[data-viewmenu]');
    const menu = (menuHit?.firstElementChild ?? menuHit) as Element | null;
    const root = toolbar.closest('[data-tabscene]')!;
    const minTop = (els: Element[]) => {
      const tops = els.filter(shown).map((e) => e.getBoundingClientRect().top);
      return tops.length ? Math.min(...tops) : null;
    };
    let start: number | null = null;
    // the phone's board (MobileBoard) has no column heads: its page starts with the week head (the row of „Vorwoche“)
    const phoneHead = root.querySelector('[aria-label="Vorwoche"]')?.parentElement;
    if (v === 'board') start = innerWidth < 768 ? minTop(phoneHead ? [phoneHead] : []) : minTop([...root.querySelectorAll('[data-colhead]')]);
    else if (v === 'calendar') start = minTop([...root.querySelectorAll('[data-calhead]')]);
    else if (v === 'canvas') start = minTop([...root.querySelectorAll('[data-canvas]')]);
    else if (v === 'library') start = minTop([...root.querySelectorAll('[data-library]')]);
    // r14-tp2: the day plan of 1.1 – its page (the head of the day) starts under the hairline
    else if (v === 'dayplan') start = minTop([...root.querySelectorAll('[data-dayplan="live"]')]);
    return {
      barBottom: b.bottom,
      barScroll: toolbar.scrollWidth,
      barClient: toolbar.clientWidth,
      tools: tools.map((x) => x.getAttribute('aria-label') ?? ''),
      buttons: buttons.map((x) => ({ name: x.getAttribute('aria-label') ?? (x.textContent ?? '').trim(), ...rect(x) })),
      menuButton: menu
        ? { bg: getComputedStyle(menu).backgroundColor, border: getComputedStyle(menu).borderTopWidth, text: (menu.textContent ?? '').trim(), right: menu.getBoundingClientRect().right }
        : null,
      below: [...toolbar.querySelectorAll('*')].filter((e) => shown(e) && e.getBoundingClientRect().bottom > b.bottom - 1 + 0.5).map((e) => `${e.tagName} ${(e.getAttribute('aria-label') ?? '').slice(0, 30)}`),
      cut: [...toolbar.querySelectorAll<HTMLElement>('[dir="auto"]')].filter((t) => shown(t) && t.scrollWidth > t.clientWidth + 0.5).map((t) => t.textContent ?? ''),
      start,
    };
  }, view);
}

/** A press as the project's pointer does it (a tap at the touch, a click with the mouse; the mouse leaves the bar again). */
async function press(page: Page, target: Locator): Promise<void> {
  if (touchProject()) await target.tap();
  else {
    await target.click();
    await page.mouse.move(5, 600);
  }
}

/** R13-KZ1-V1 (L-42): waits until the running render count stays the same over ten frames – a condition, no fixed pause. */
async function countsStill(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const before = JSON.stringify(await readRenderCount(page));
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              let n = 0;
              const step = () => (++n >= 10 ? resolve() : requestAnimationFrame(step));
              requestAnimationFrame(step);
            }),
        );
        return JSON.stringify(await readRenderCount(page)) === before;
      },
      { message: 'no render for ten frames' },
    )
    .toBe(true);
}

const overlap = (a: Rect, b: Rect): number => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * (Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5 ? 1 : 0);

/** k1 to k3 in all six views at the project's width (soft: one run names every deviation). */
async function checkAllViews(page: Page, width: number): Promise<BarState[]> {
  const states: BarState[] = [];
  for (const view of VIEWS) {
    await ansicht(page, view.label);
    await page.mouse.move(5, 600).catch(() => {});
    if (!LATER.includes(view.key)) await expect.poll(async () => (await barState(page, view.key)).start, { message: `${view.label}: the page stands` }).not.toBeNull();
    const s = await barState(page, view.key);
    const label = `${width} px ${view.label}`;
    // k1: the same tools in the same order; the bare menu button, only light/dark and the account right of it
    expect.soft(s.tools.map(norm), `${label}: the tools`).toEqual(expectedTools(width));
    expect.soft(s.menuButton, `${label}: the menu button`).not.toBeNull();
    if (s.menuButton) {
      expect.soft(s.menuButton.bg, `${label}: the menu button has no surface at rest`).toMatch(/^(transparent|rgba\(\d+, \d+, \d+, 0\))$/);
      expect.soft(s.menuButton.border, `${label}: no border`).toBe('0px');
      expect.soft(s.menuButton.text, `${label}: no label`).toBe('');
    }
    if (touchProject()) for (const bt of s.buttons) expect.soft(Math.min(bt.w, bt.h), `${label}: „${bt.name}“ ${bt.w.toFixed(1)} × ${bt.h.toFixed(1)} px`).toBeGreaterThanOrEqual(43.5);
    // k2: nothing runs over or overlaps, no text cut, nothing below the hairline
    expect.soft(s.barScroll, `${label}: the bar runs over`).toBeLessThanOrEqual(s.barClient);
    for (const bt of s.buttons) expect.soft(bt.x + bt.w, `${label}: „${bt.name}“ inside the window`).toBeLessThanOrEqual(width + 0.5);
    for (let i = 0; i < s.buttons.length; i++) for (let j = i + 1; j < s.buttons.length; j++) expect.soft(overlap(s.buttons[i], s.buttons[j]), `${label}: „${s.buttons[i].name}“ × „${s.buttons[j].name}“`).toBeLessThanOrEqual(0.5);
    expect.soft(s.cut, `${label}: cut texts`).toEqual([]);
    expect.soft(s.below, `${label}: A3 nothing below the hairline`).toEqual([]);
    // k3: the page starts right under the hairline (the day plan and the photos page are one page that comes later)
    if (!LATER.includes(view.key)) expect.soft(Math.abs((s.start ?? -1) - s.barBottom), `${label}: the page starts at ${s.start}, the bar ends at ${s.barBottom}`).toBeLessThanOrEqual(0.5);
    states.push(s);
  }
  await ansicht(page, 'Wochenboard');
  return states;
}

/** The menu's rows as the screen reader reads them (role and name). */
async function menuRows(menu: Locator): Promise<string[]> {
  return menu.locator('[role^="menuitem"]').evaluateAll((els) => els.map((e) => `${e.getAttribute('role')}: ${e.getAttribute('aria-label') ?? (e.textContent ?? '').trim()}`));
}

/**
 * k4: each page's menu – the head, its rows (SPEZ §3.2), its place (right edge = the button's, 6 px under the hairline) and width;
 * on the photos page the button is disabled. At the touch every row is a full target. r14-tp2 (TP-E11, L-78 with N291; überholt:
 * „auf dem Tagesplan gesperrt“): the day plan's menu – done items, short notes, the side of the details, its columns.
 */
async function checkMenus(page: Page, width: number): Promise<void> {
  const phone = width < 768;
  const touch = touchProject();
  // r14-ph (ME20): the photos page has no menu
  await ansicht(page, 'Fotos');
  await expect(ansichtMenueKnopf(page)).toHaveAttribute('aria-disabled', 'true');
  if (!touch) await expect(ansichtMenueKnopf(page)).toHaveAttribute('title', 'Für „Fotos“ gibt es noch keine Einstellungen');
  const expected: Record<Exclude<AnsichtName, 'Fotos'>, RegExp[]> = {
    Tagesplan: [/^menuitemcheckbox: Erledigte anzeigen/, /^menuitemcheckbox: Kurznotizen im Element$/, ...(phone ? [] : [/^menuitemradio: Details links$/, /^menuitemradio: Details rechts$/]), /^menuitemcheckbox: Spalte /],
    Kalender: [/^menuitemcheckbox: Erledigte anzeigen/, ...(phone ? [] : [/^menuitemradio: Details links$/, /^menuitemradio: Details rechts$/]), /^menuitemcheckbox: Spalte /, /^menuitem: Zeitbereiche bearbeiten …$/],
    // r14-hw Nachbesserung (R14-HW-B2, N222): „Woche wählen …“ from 768 px (the phone has its week title)
    Wochenboard: [...(phone ? [] : [/^menuitem: Spalten bearbeiten …$/]), ...(touch ? [/^menuitem: Mehrere auswählen$/] : []), ...(phone ? [] : [/^menuitem: Woche wählen …$/]), /^menuitemcheckbox: Erledigte anzeigen/, /^menuitemcheckbox: Kurznotizen im Element$/, ...(phone ? [] : [/^menuitemradio: Details links$/]), /^menuitemcheckbox: Spalte /],
    // r14-pt (E61, L-78): „Alle auswählen“ in every width
    Pinnwand: [...(phone ? [/^menuitem: Pinnwand · /] : []), /^menuitemcheckbox: Als Liste zeigen$/, /^menuitem: Alles zeigen$/, ...(touch ? [/^menuitem: Mehrere auswählen$/] : []), /^menuitem: Alle auswählen$/, ...(phone ? [] : [/^menuitemradio: Details links$/])],
    Markdown: [/^menuitem: Markdown importieren …$/],
  };
  for (const [name, rows] of Object.entries(expected) as [Exclude<AnsichtName, 'Fotos'>, RegExp[]][]) {
    await ansicht(page, name);
    const knopf = await boxOf(ansichtMenueKnopf(page));
    const menu = await ansichtMenue(page);
    await expect(menu.getByText(`Ansicht · ${name}`, { exact: true }), `${name}: the head`).toBeVisible();
    await expect(menu.getByText(`Ansicht · ${name}`, { exact: true })).toHaveCSS('text-transform', 'uppercase');
    const seen = await menuRows(menu);
    for (const want of rows) expect.soft(seen.some((r) => want.test(r)), `${width} ${name}: a row ${want} in ${seen.join(' | ')}`).toBe(true);
    // the order of the rows of the expectation (each found after the one before)
    let at = -1;
    for (const want of rows) {
      const i = seen.findIndex((r, k) => k > at && want.test(r));
      expect.soft(i, `${width} ${name}: ${want} after row ${at} (${seen.join(' | ')})`).toBeGreaterThan(at);
      at = Math.max(at, i);
    }
    const box = await boxOf(menu);
    expect.soft(Math.abs(box.x + box.width - (knopf.x + knopf.width)), `${width} ${name}: right-aligned with the button`).toBeLessThanOrEqual(0.5);
    const barBottom = (await boxOf(kopfzeile(page))).y + (await boxOf(kopfzeile(page))).height;
    expect.soft(Math.abs(box.y - (barBottom + 6)), `${width} ${name}: 6 px under the hairline (menu ${box.y}, bar ${barBottom})`).toBeLessThanOrEqual(0.5);
    // Sammelrunde Los 1.0.2-C (R14-SCHLUSS-B-P2, L-78; überholt: „288 from 768 px“): one width in every format and view
    expect.soft(box.width, `${width} ${name}: its width`).toBe(Math.min(width - 16, 320));
    if (touch) for (const row of await menu.locator('[role^="menuitem"]').all()) await expectTouchZiel(row, 44, { name: `${width} ${name}: ${await row.getAttribute('aria-label')}` });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  }
  await ansicht(page, 'Wochenboard');
}

/** A key of the flag store (IndexedDB „boardy“, table settings), read only (as in leiste-seite.spec.ts). */
async function storedFlag(page: Page, key: string): Promise<string | undefined> {
  return page.evaluate(
    (k) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('settings', 'readonly').objectStore('settings').get(k);
          get.onsuccess = () => {
            db.close();
            resolve((get.result as { value?: string } | undefined)?.value);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    key,
  );
}

/**
 * The pinboard's menu „Ansicht“: the row „Details-Seite“ (Rechts by default) – „Links“ acts at once on the pinboard's details and is
 * the same choice as Einstellungen › Darstellung („Details auf der Pinnwand“); the menu stays open.
 */
async function pinboardDetailsSide(page: Page): Promise<void> {
  await ansicht(page, 'Pinnwand');
  await expect(ansichtMenueKnopf(page)).toHaveAttribute('aria-haspopup', 'menu');
  const menu = await ansichtMenue(page);
  const rows = await menuRows(menu);
  const left = rows.indexOf('menuitemradio: Details links');
  expect(left, rows.join(' | ')).toBeGreaterThan(0);
  expect(rows[left + 1]).toBe('menuitemradio: Details rechts');
  await expect(menu.getByText('Details-Seite', { exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitemradio', { name: 'Details rechts' })).toHaveAttribute('aria-checked', 'true');
  await press(page, menu.getByRole('menuitemradio', { name: 'Details links' }));
  // the choice acts at once and the menu stays open
  await expect(menu.getByRole('menuitemradio', { name: 'Details links' })).toHaveAttribute('aria-checked', 'true');
  await expect(menu).toBeVisible();
  await expect.poll(() => storedFlag(page, 'view.panelSide.canvas')).toBe('left');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  // the pinboard's details open on the left
  const cards = page.locator(`${SCENE} [data-canvascard]`);
  await expect.poll(() => cards.count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
  const one = await onScreen(cards, { inset: { top: 120, bottom: 40 } });
  await press(page, one);
  await expect(one).toHaveAttribute('data-chosen', '1');
  await page.keyboard.press('i');
  await expect(page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`)).toHaveAttribute('data-overlayedge', 'left');
  await page.keyboard.press('Escape');
  // the same choice in Einstellungen › Darstellung
  await press(page, page.getByRole('button', { name: /^Konto und Einstellungen/ }));
  await press(page, page.getByRole('menuitem', { name: 'Einstellungen' }));
  await expect(page.getByRole('button', { name: 'Details auf der Pinnwand: Links' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Details auf der Pinnwand: Rechts' })).toHaveAttribute('aria-pressed', 'false');
}

/** Board: hide a column in the menu „Ansicht“, then Rückgängig and Wiederholen with their names and tooltips (historyName). */
async function boardHistory(page: Page, redoButton: boolean): Promise<void> {
  const column = SEED_COLUMNS[1];
  const head = page.locator(`${SCENE} [data-colhead]`).filter({ hasText: column });
  await ansichtMenue(page, `${column}`);
  await expect(head).toHaveCount(0);
  await page.keyboard.press('Escape');
  const undoName = 'Rückgängig: Spalte ausgeblendet (Wochenboard)';
  await expect(button(page, /^Rückgängig/)).toHaveAccessibleName(undoName);
  if (!touchProject()) await expect(button(page, /^Rückgängig/)).toHaveAttribute('title', `${undoName} · Strg+Z`);
  await press(page, button(page, /^Rückgängig/));
  await expect(head.first()).toBeVisible();
  if (!redoButton) return;
  const redoName = 'Wiederholen: Spalte ausgeblendet (Wochenboard)';
  await expect(button(page, /^Wiederholen/)).toHaveAccessibleName(redoName);
  if (!touchProject()) await expect(button(page, /^Wiederholen/)).toHaveAttribute('title', `${redoName} · Strg+Y`);
  await press(page, button(page, /^Wiederholen/));
  await expect(head).toHaveCount(0);
  await press(page, button(page, /^Rückgängig/));
  await expect(head.first()).toBeVisible();
}

/**
 * „Spalten bearbeiten …“ (SPEZ §3.3, R5-E3): the menu row starts the mode, „Fertig“ stands 12 px before ↶; the views keep their
 * pixels where the stage fits with „Fertig“ (R13-GK3-B2; with six views from 1434 px with a mouse); „Fertig“ ends the mode, the
 * row starts it again and Esc ends it too.
 */
async function columnsMode(page: Page): Promise<void> {
  const tabs = kopfzeile(page).getByRole('tablist');
  const before = await boxOf(tabs);
  await ansichtMenue(page, 'Spalten bearbeiten');
  const fertig = button(page, 'Fertig');
  await expect(fertig).toBeVisible();
  await expect(page.locator(`${SCENE} input[aria-label^="Spaltenname "]`).first()).toBeVisible();
  const [done, undo] = [await boxOf(fertig), await boxOf(button(page, /^Rückgängig/))];
  expect(Math.abs(undo.x - (done.x + done.width) - 12), `„Fertig“ 12 px before ↶ (${done.x + done.width} → ${undo.x})`).toBeLessThanOrEqual(0.5);
  // R13-GK3-B2: where the stage fits with „Fertig“ (without the reserve) the views keep their pixels; narrower the stage depends on
  // „Fertig“ (SPEZ §2.4) and comes back with the end of the mode. r14-ph (L-78 with N314, six views): the rule of the core says
  // where – with a mouse from 1434 px („Fertig“ 60 px, Nachbesserung R14-PH-B2), so at 1440 nothing moves. Nachbesserung
  // (R14-PH-B1): the stage as the app reckons it – at the touch with the touch's tools and, below 1024 px, ↷ where the bar has it
  // (820 at the iPad goes from stage 8, centred, to stage 9, left; before, the spec reckoned with a mouse there)
  const width = page.viewportSize()!.width;
  const touch = touchProject();
  const stage = topbarStage({ width, touch });
  const inMode = topbarStage({ width, touch, done: true, prev: stage, prevWidth: width });
  const redoBelow = topbarRedo({ width, touch, done: true, stage: inMode });
  if (inMode === stage) expect(await boxOf(tabs), 'the views stay where they stood (R13-GK3-B2)').toEqual(before);
  else {
    // Sammelrunde 1.1-M (R14-PH-B4): width AND place – stages 8 (centred) and 9 (left) are equally wide, only x tells them apart
    // (at 820t 62 px: the bar's padding 16, the mark 22, the gap 24); the web has no safe area, so the bar's left is the page's
    const want = navPlacement(inMode, width, touch, 'board', true, redoBelow);
    const got = await boxOf(tabs);
    expect(Math.abs(got.width - want.width), `${width} px: stage ${inMode} in the mode`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(got.x - want.left), `${width} px: stage ${inMode} in the mode stands at ${want.left} (${want.anchor})`).toBeLessThanOrEqual(0.5);
  }
  // Robin's width (desktop, 1440 px): entering the mode keeps stage 1 – no tab moves (R14-PH-B2)
  if (width === 1440 && !touch) expect(inMode, '1440 px: stage 1 in the mode').toBe(1);
  await press(page, fertig);
  await expect(fertig).toHaveCount(0);
  await expect.poll(() => boxOf(tabs), { message: 'after the mode the views stand where they stood' }).toEqual(before);
  await expect(page.locator(`${SCENE} input[aria-label^="Spaltenname "]`)).toHaveCount(0);
  await ansichtMenue(page, 'Spalten bearbeiten');
  await expect(fertig).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fertig).toHaveCount(0);
}

/** Calendar: „Zeitbereiche bearbeiten …“ only in the mode Zeitbereiche – it opens the list of ranges; the head's switch acts. */
async function calendarRanges(page: Page): Promise<void> {
  await ansicht(page, 'Kalender');
  await expect(page.locator(`${SCENE} [data-calhead]`).getByRole('button', { name: 'Zeitbereiche bearbeiten' }), 'the slider left the head').toHaveCount(0);
  await ansichtMenue(page, 'Zeitbereiche bearbeiten');
  const list = page.getByRole('dialog', { name: 'Zeitbereiche', exact: true });
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await press(page, kalenderModusKnopf(page, 'Stunden'));
  await expect(kalenderModusKnopf(page, 'Stunden')).toHaveAttribute('aria-pressed', 'true');
  const menu = await ansichtMenue(page);
  await expect(menu.getByRole('menuitem', { name: 'Zeitbereiche bearbeiten …' }), 'in Stunden no row').toHaveCount(0);
  await page.keyboard.press('Escape');
  await press(page, kalenderModusKnopf(page, 'Zeitbereiche'));
  await expect(kalenderModusKnopf(page, 'Zeitbereiche')).toHaveAttribute('aria-pressed', 'true');
  await ansicht(page, 'Wochenboard');
}

/**
 * The pinboard's and the files' controls act from their page – each „create“ adds one, Rückgängig and Wiederholen name it with the
 * view („… (Pinnwand)“, „… (Markdown)“) and take it back and again.
 */
async function createAndHistory(page: Page, view: 'Pinnwand' | 'Markdown', create: readonly string[], count: () => Promise<number>): Promise<void> {
  await ansicht(page, view);
  await expect.poll(count, { timeout: 60_000, message: `${view}: loaded` }).toBeGreaterThan(0);
  for (const name of create) {
    const before = await count();
    if (view === 'Pinnwand') await press(page, pinnwandWerkzeug(page, name as '+ Notiz'));
    else await dateiNeu(page, name === 'Neue Notiz' ? 'Notiz' : 'Dokument');
    await expect.poll(count, { message: `${view}: „${name}“ adds one` }).toBe(before + 1);
    // a new note or document may open for writing: Esc ends it (the bar's history stays)
    for (let i = 0; i < 2; i++) await page.keyboard.press('Escape');
    const undo = button(page, /^Rückgängig/);
    await expect(undo).toHaveAccessibleName(new RegExp(`^Rückgängig: .+ \\(${view}\\)$`));
    await press(page, undo);
    await expect.poll(count, { message: `${view}: Rückgängig takes „${name}“ back` }).toBe(before);
    const redo = button(page, /^Wiederholen/);
    await expect(redo).toHaveAccessibleName(new RegExp(`^Wiederholen: .+ \\(${view}\\)$`));
    await press(page, redo);
    await expect.poll(count, { message: `${view}: Wiederholen again` }).toBe(before + 1);
    await press(page, button(page, /^Rückgängig/));
    await expect.poll(count).toBe(before);
  }
  await ansicht(page, 'Wochenboard');
}

test.describe('kopfzeile-ansicht Maus 1440', { tag: ['@desktop', '@kopfzeile'] }, () => {
  test('sechs Ansichten: dieselben Werkzeuge rechts, der Menüknopf nackt, nichts läuft über oder unter die Haarlinie, die Seite beginnt direkt darunter', async ({ page }) => {
    await gotoReady(page, '/');
    await checkAllViews(page, 1440);
  });

  test('das Menü „Ansicht“ jeder Seite: Kopf, Zeilen, Lage und Breite; auf „Fotos“ gesperrt', async ({ page }) => {
    await gotoReady(page, '/');
    await checkMenus(page, 1440);
  });

  test('jede Steuerung per Klick: Spalten im Menü mit Rückgängig und Wiederholen, „Spalten bearbeiten …“ mit „Fertig“, „Zeitbereiche bearbeiten …“', async ({ page }) => {
    await gotoReady(page, '/');
    await boardHistory(page, true);
    await columnsMode(page);
    await calendarRanges(page);
  });

  test('Pinnwand: „Details-Seite“ im Menü „Ansicht“ per Klick – wirkt sofort, steht danach gleich in Einstellungen › Darstellung', async ({ page }) => {
    await gotoReady(page, '/');
    await pinboardDetailsSide(page);
  });

  test('Pinnwand per Klick: „+ Notiz“ auf der Fläche legt eine Karte an, „+ Dokument“ öffnet „Dokument einfügen“, Rückgängig und Wiederholen nennen die Pinnwand', async ({ page }) => {
    await gotoReady(page, '/');
    await createAndHistory(page, 'Pinnwand', ['+ Notiz'], () => page.locator(`${SCENE} [data-canvascard]`).count());
    // „+ Dokument“ opens the choice of a document (openCanvasPicker), Esc closes it
    await ansicht(page, 'Pinnwand');
    await press(page, pinnwandWerkzeug(page, '+ Dokument'));
    const picker = page.getByRole('dialog', { name: 'Dokument einfügen' });
    await expect(picker).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
  });

  test('Markdown per Klick: „+ Neu ▾“ legt je eine Zeile an, Rückgängig und Wiederholen nennen die Ansicht; „Markdown importieren …“ öffnet die Dateiwahl', async ({ page }) => {
    await gotoReady(page, '/');
    // the list mounts only its rows in view: the number in its head („DATEIEN · 127“) counts them all
    const files = async () => Number(/(\d+)\s*$/.exec((await page.locator(SCENE).getByText(/^dateien · \d+$/i).first().textContent()) ?? '')?.[1] ?? 0);
    await createAndHistory(page, 'Markdown', ['Neues Dokument', 'Neue Notiz'], files);
    await ansicht(page, 'Markdown');
    const chooser = page.waitForEvent('filechooser');
    await ansichtMenue(page, 'Markdown importieren');
    expect((await chooser).isMultiple(), 'several Markdown files at once').toBe(true);
  });

  test('Render-Probe: ein Ansichtswechsel rendert keine Kopfzeile; „Spalten bearbeiten“ rendert die des Boards (Gegenfall > 0)', async ({ page }) => {
    await installRenderCounter(page, ['Topbar']);
    await gotoReady(page, '/');
    // every view mounted once (the views mount on their first visit)
    for (const v of VIEWS) await ansicht(page, v.label);
    await ansicht(page, 'Wochenboard');
    await startRenderCount(page);
    await countsStill(page);
    await startRenderCount(page);
    for (const v of VIEWS) await ansicht(page, v.label);
    await ansicht(page, 'Wochenboard');
    await countsStill(page);
    const switching = await readRenderCount(page);
    console.log(`[gk3] renders while switching through the six views: ${JSON.stringify(switching)}`);
    expect(switching.Topbar ?? 0, 'the bars render nothing for a view switch').toBe(0);
    // A13: scrolling the board renders no bar either
    await page.mouse.move(700, 500);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 240);
    await countsStill(page);
    expect((await readRenderCount(page)).Topbar ?? 0, 'no bar render while the board scrolls').toBe(0);
    await startRenderCount(page);
    await ansichtMenue(page, 'Spalten bearbeiten');
    await expect(button(page, 'Fertig')).toBeVisible();
    await press(page, button(page, 'Fertig'));
    await expect(button(page, 'Fertig')).toHaveCount(0);
    await countsStill(page);
    const editing = await readRenderCount(page);
    console.log(`[gk3] renders for the columns mode on and off: ${JSON.stringify(editing)}`);
    expect(editing.Topbar, 'counter case: the board`s bar renders for „Fertig“').toBeGreaterThan(0);
  });
});

test.describe('kopfzeile-ansicht Tablet 1024 (Maus)', { tag: ['@tablet', '@kopfzeile'] }, () => {
  test('sechs Ansichten: dieselben Werkzeuge, der Menüknopf nackt, nichts läuft über, die Seite beginnt unter der Haarlinie', async ({ page }) => {
    await gotoReady(page, '/');
    await checkAllViews(page, 1024);
  });
});

/** r13-gk2: „+ Neu ▾“ in the head of the file list at the touch – a full target, its word whole, both rows of its menu full targets. */
async function newButtonAtTouch(page: Page, width: number): Promise<void> {
  await ansicht(page, 'Markdown');
  const neu = dateiNeuKnopf(page);
  await expectTouchZiel(neu, 44, { name: `${width} „+ Neu“` });
  await expectLesbar(neu.locator('[dir="auto"]').first(), { name: `${width} „+ Neu“` });
  await press(page, neu);
  const menu = page.getByRole('menu').filter({ visible: true });
  for (const row of ['Neues Dokument', 'Neue Notiz']) await expectTouchZiel(menu.getByRole('menuitem', { name: row }), 44, { name: `${width} „${row}“` });
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
}

/** Readability at the touch: the menu's head and rows whole on one line, the bar's targets 44 px with a free middle. */
async function readableMenu(page: Page, width: number): Promise<void> {
  const menu = await ansichtMenue(page);
  await expectLesbar(menu.getByText('Ansicht · Wochenboard', { exact: true }), { name: `${width} Kopf des Menüs` });
  // r14-bg (E31, N237; L-78: before „Kurznotizen im Kasterl“)
  for (const row of ['Erledigte anzeigen', 'Kurznotizen im Element']) await expectLesbar(menu.getByText(row, { exact: true }), { name: `${width} „${row}“` });
  await page.keyboard.press('Escape');
  for (const name of [/^Rückgängig/, /^Ansicht(?! wechseln)/]) await expectTouchZiel(button(page, name), 44, { name: `${width} ${name}` });
}

test.describe('kopfzeile-ansicht iPad (Touch 820 und 768)', { tag: ['@ipad', '@kopfzeile'] }, () => {
  test('Markdown: „+ Neu ▾“ im Kopf der Liste ist ein volles 44-px-Ziel und ganz lesbar, die zwei Zeilen seines Menüs ebenso', async ({ page }) => {
    await gotoReady(page, '/');
    await newButtonAtTouch(page, 820);
  });

  test('820: sechs Ansichten, jede Taste ≥ 44 px, das Menü jeder Seite mit 44-px-Zeilen, lesbar', async ({ page }) => {
    await gotoReady(page, '/');
    await checkAllViews(page, 820);
    await checkMenus(page, 820);
    await readableMenu(page, 820);
    await expectTouchZiel(kopfzeile(page).getByRole('tab', { name: 'Wochenboard' }), 44, { name: '820 Reiter Wochenboard' });
  });

  test('768: nichts läuft über, die Seite beginnt unter der Haarlinie', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await gotoReady(page, '/');
    await checkAllViews(page, 768);
  });

  test('jede Steuerung per Tipp: Spalten im Menü mit Rückgängig, „Spalten bearbeiten …“ mit „Fertig“, „Mehrere auswählen“, „Zeitbereiche bearbeiten …“', async ({ page }) => {
    await gotoReady(page, '/');
    await boardHistory(page, false);
    await columnsMode(page);
    // „Mehrere auswählen“ starts the touch mode; its bar at the bottom ends it („Fertig“), no second „Fertig“ in the bar (SPEZ §3.3)
    await ansichtMenue(page, 'Mehrere auswählen');
    const finish = page.locator(`${SCENE} [data-selectionaction="finish"]`).filter({ visible: true });
    await expect(finish).toBeVisible();
    await expect(button(page, 'Fertig')).toHaveCount(0);
    await press(page, finish);
    await expect(finish).toHaveCount(0);
    await calendarRanges(page);
  });

  test('Pinnwand: „Details-Seite“ im Menü „Ansicht“ per Tipp – wirkt sofort, gleich in Einstellungen › Darstellung', async ({ page }) => {
    await gotoReady(page, '/');
    await pinboardDetailsSide(page);
  });
});

test.describe('kopfzeile-ansicht Handy 390', { tag: ['@mobile', '@kopfzeile'] }, () => {
  test('Markdown am Handy: „+ Neu ▾“ im Kopf der Liste ist ein volles 44-px-Ziel und ganz lesbar, die zwei Zeilen seines Menüs ebenso', async ({ page }) => {
    await gotoReady(page, '/');
    await newButtonAtTouch(page, 390);
  });

  test('sechs Ansichten: Umschalter, ↶, Menü, Konto; das Menü jeder Seite (ohne Details-Seite, die Pinnwand mit ihrer Wahl), lesbar und 44 px', async ({ page }) => {
    await gotoReady(page, '/');
    await checkAllViews(page, 390);
    await checkMenus(page, 390);
    await readableMenu(page, 390);
    // the pinboards: „Ansicht“ › „Pinnwand · Allgemein ›“ – the submenu stands in the menu's place and leads back
    await ansicht(page, 'Pinnwand');
    const menu = await ansichtMenue(page);
    await press(page, menu.getByRole('menuitem', { name: /^Pinnwand · / }));
    const sub = page.getByRole('menu', { name: /^Pinnwand · / });
    await expect(sub.getByRole('menuitemradio', { name: 'Allgemein' })).toBeVisible();
    await expect(sub.getByRole('menuitem', { name: 'Neue Pinnwand …' })).toBeVisible();
    await expect(page.getByRole('menuitemradio', { name: /^Details / })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(sub).toHaveCount(0);
    // the calendar's switch: r14-ka1 (E14, requirement 5; L-78, found in r14-ka2's Nachbesserung): at 390 px the pair yields to
    // Tag | 3 Tage | Woche and stands as the row „Raster“ of the menu „Ansicht“ (überholt: the pair of symbols in the head)
    await ansicht(page, 'Kalender');
    await expect(kalenderModusKnopf(page, 'Stunden'), 'no pair in the phone’s head at 390').toHaveCount(0);
    await kalenderModus(page, 'Stunden');
    expect(await kalenderModusJetzt(page)).toBe('Stunden');
    await kalenderModus(page, 'Zeitbereiche');
    expect(await kalenderModusJetzt(page)).toBe('Zeitbereiche');
  });
});
