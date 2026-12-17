// Paket r13-g11 – zwei Knöpfe „+ Aufgabe“ und „+ Termin“ im Board (V393,
// V410; Auftrag runde13-gestaltung, Paket G11, Abnahmen). Geprüft im Browser:
// desktop und tablet (Maus): das Zeigen zeigt beide Knöpfe nebeneinander (4 px zwischen den Flächen, die Trefferflächen stoßen ohne
// Lücke aneinander, jeder Knopf hat sein eigenes Hover); „+ Termin“ legt einen Termin an (`kind: 'event'` im Speicher, Termin-Zeichen
// statt Kreis, „Neuer Termin“ ganz markiert), „+ Aufgabe“ eine Aufgabe „Neue Aufgabe“; N und Umschalt+N; die Tab-Reihenfolge
// Kasterl → „+ Aufgabe“ → „+ Termin“, der Fokus zeigt das Feld; die Stufe bei 1440 px ist A; in einer Spalte von 168 px ist die
// gezeigte Stufe genau die, die addFieldFaces mit den im Browser gemessenen Textbreiten und der Innenbreite errechnet, und in jeder
// Stufe liegen Text und Knöpfe ohne Abschneiden in der Zelle; beim Heben eine Löschfläche über beiden; im Spalten-Modus beendet ein
// Klick nur den Modus; in einer Spalte mit Fächern legen beide in „Allgemein“ an, in einer Projekt-Spalte in der ersten Stufe;
// Render-Probe: Zeigen über beide Knöpfe vieler Zellen und eine Rad-Folge über 20 Wochen rendern weder AddField noch CellBackground
// (Gegenfall: eine neue Fensterbreite rendert sie).
// ipad (Touch 820): je Knopf ein Ziel von mindestens 44 × 44 px; der erste Tipp zeigt, der zweite legt an; in einer Spalte von
// 150 px (fünf Spalten bei 870 px) die errechnete Stufe, „+ Termin“ dann 44 px breit.
// Stufe C kommt mit den heutigen Mindestbreiten (168 bzw. 150 px) und Inter 12 px nicht vor (B gilt gemessen ab 110 px Innenbreite mit der Maus bzw. 126 px am Touch, je nach Schrift);
// sie ist in Vitest (tests/unit/addReveal.test.ts) und im Komponententest (tests/components/AddField.test.tsx) geprüft.
// r14-al1 (E47, L-78 mit N283 und N214-12): immer gleiche
// Hälften – Stufe B (das nackte „+ Termin“) gibt es nicht mehr, in schmalen Spalten zeigen beide nur ihr Zeichen (C); die Wörter in
// 13 px halbfett gemessen (ADD_BUTTON_FONT); am Touch zeigt der erste Tipp nicht nur, er wählt die Fläche der Zelle.

import type { Page } from '@playwright/test';

import { addFieldFaces, type AddTextWidths } from '../../src/core/layout/addReveal';
import { fertigKnopf, spaltenBearbeitenUmschalten } from './ansicht';
import { expect, gotoReady, installRenderCounter, mouseDrag, readRenderCount, startRenderCount, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
/** Padding of a cell on each side (core cellColumns CELL_PADDING): the field is the cell less 2 × 8. */
const CELL_PADDING = 8;
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface ButtonInfo {
  kind: string;
  label: string;
  title: string;
  box: Box;
  face: Box;
  faceBg: string;
  texts: { text: string; box: Box; overflow: boolean }[];
  icon: Box | null;
}
interface FieldInfo {
  faces: string;
  box: Box;
  cell: Box;
  opacity: number;
  buttons: ButtonInfo[];
  zone: { box: Box; opacity: number };
}

const mid = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Everything about one cell's field: stage, place, the faces' fade, both buttons with face, texts and icon, the delete zone. */
async function field(page: Page, key: string): Promise<FieldInfo> {
  return page.evaluate(
    ({ scene, key: k }) => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const wrap = document.querySelector(`${scene} [data-addcell="${k}"]:not([data-boardcell])`) as HTMLElement;
      const cell = document.querySelector(`${scene} [data-boardcell][data-addcell="${k}"]`) as HTMLElement;
      const zone = document.querySelector(`${scene} [data-deletezone="${k}"]`) as HTMLElement;
      // r14-gf5: the faces fade (both at once), the row and its buttons stay at full opacity
      const row = zone.previousElementSibling?.querySelector('[data-addface]') as HTMLElement;
      const buttons = [...wrap.querySelectorAll<HTMLElement>('[data-addkind]')].map((b) => {
        const face = b.firstElementChild as HTMLElement;
        const texts = [...face.querySelectorAll<HTMLElement>('[dir="auto"]')].map((t) => ({ text: t.textContent ?? '', box: box(t), overflow: t.scrollWidth > t.clientWidth + 0.5 || t.getClientRects().length > 1 }));
        const svg = face.querySelector('svg');
        return {
          kind: b.getAttribute('data-addkind') ?? '',
          label: b.getAttribute('aria-label') ?? '',
          title: b.getAttribute('title') ?? '',
          box: box(b),
          face: box(face),
          faceBg: getComputedStyle(face).backgroundColor,
          texts,
          icon: svg ? box(svg) : null,
        };
      });
      return {
        faces: wrap.getAttribute('data-addfaces') ?? '',
        box: box(wrap),
        cell: box(cell),
        opacity: Number(getComputedStyle(row).opacity),
        buttons,
        zone: { box: box(zone), opacity: Number(getComputedStyle(zone).opacity) },
      };
    },
    { scene: SCENE, key },
  );
}

/** The widths of „Aufgabe“ and „Termin“ in the buttons' font, measured in the browser with the loaded Inter (as labelWidth; r14-al1: 13 px semibold). */
async function measuredTexts(page: Page): Promise<AddTextWidths> {
  return page.evaluate(async () => {
    await document.fonts.load('13px Inter_600SemiBold');
    const c = document.createElement('canvas').getContext('2d')!;
    c.font = '13px Inter_600SemiBold';
    return { task: Math.ceil(c.measureText('Aufgabe').width), event: Math.ceil(c.measureText('Termin').width) };
  });
}

/**
 * Keys of the fields fully in view (below the heads, above the bottom inset), top to bottom and left to right, of any week; with
 * none the wheel brings the board on a little (narrow boards have tall rows: the current week's fields may lie below the screen).
 */
async function fieldsInView(page: Page, bottomInset = 120): Promise<string[]> {
  const vp = page.viewportSize()!;
  for (let i = 0; i < 12; i++) {
    const keys = await page.evaluate(
      ({ scene, inset }) =>
        [...document.querySelectorAll<HTMLElement>(`${scene} [data-addcell]:not([data-boardcell])`)]
          .map((e) => ({ key: e.getAttribute('data-addcell') ?? '', r: e.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && r.top >= 150 && r.bottom <= innerHeight - inset && r.left >= 0 && r.right <= innerWidth)
          .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
          .map(({ key }) => key),
      { scene: SCENE, inset: bottomInset },
    );
    if (keys.length) return keys;
    await page.mouse.move(vp.width / 2, vp.height / 2);
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(300);
  }
  throw new Error('no field in view');
}

/** Points the mouse at the field (its cell reveals it) and waits until its faces show. */
async function reveal(page: Page, key: string): Promise<FieldInfo> {
  let f = await field(page, key);
  const vh = page.viewportSize()!.height;
  if (f.box.y < 150 || f.box.y + f.box.h > vh - 120) {
    // out of view (tall rows on a smaller window): into the middle first
    await page.locator(`${SCENE} [data-addcell="${key}"]:not([data-boardcell])`).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(500);
    f = await field(page, key);
  }
  await page.mouse.move(f.box.x + 4, mid(f.box).y);
  await expect.poll(async () => (await field(page, key)).opacity, `the field of ${key} shows`).toBe(1);
  return field(page, key);
}

/** The item whose title field is open in its card (a new one: the title fully marked). */
async function openTitle(page: Page): Promise<{ id: string; value: string; selection: [number, number] }> {
  const input = page.locator(`${SCENE} [data-itemid] textarea`);
  await expect(input).toBeFocused();
  return input.evaluate((el) => {
    const t = el as HTMLTextAreaElement;
    return { id: t.closest('[data-itemid]')?.getAttribute('data-itemid') ?? '', value: t.value, selection: [t.selectionStart, t.selectionEnd] as [number, number] };
  });
}

interface Stored {
  id: string;
  title: string;
  columnId: string;
  week: string;
  kind?: string;
  slotId?: string;
  date?: string;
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
async function writeStore(page: Page, store: string, records: object[]): Promise<void> {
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
const stored = async (page: Page, id: string) => (await readStore<Stored>(page, 'items')).find((i) => i.id === id);

/** Both buttons side by side in the strip: faces 4 px apart, hit areas meeting without a gap, all inside the cell and the field. */
function expectSideBySide(f: FieldInfo): void {
  const [task, event] = f.buttons;
  expect(f.buttons.map((b) => b.kind)).toEqual(['task', 'event']);
  // r14-al1 (R14-AL1-B3, L-78 with N283; Anforderung 6): the names carry column and week – „Aufgabe in Sport, KW 41 anlegen“
  expect(f.buttons[0].label).toMatch(/^Aufgabe in .+, KW \d+ anlegen$/);
  expect(f.buttons[1].label).toMatch(/^Termin in .+, KW \d+ anlegen$/);
  expect(f.buttons[1].label.slice('Termin'.length), 'the same cell').toBe(f.buttons[0].label.slice('Aufgabe'.length));
  expect(Math.abs(task.box.x + task.box.w - event.box.x), 'the hit areas meet').toBeLessThanOrEqual(0.5);
  expect(Math.abs(event.face.x - (task.face.x + task.face.w) - 4), '4 px between the faces').toBeLessThanOrEqual(0.5);
  expect(Math.abs(task.box.x - f.box.x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(event.box.x + event.box.w - (f.box.x + f.box.w))).toBeLessThanOrEqual(0.5);
  for (const b of f.buttons) {
    expect(b.box.h, 'as tall as the hit area').toBeCloseTo(f.box.h, 0);
    for (const r of [b.face, ...b.texts.map((t) => t.box), ...(b.icon ? [b.icon] : [])]) {
      expect(r.x, `${b.kind} inside the cell`).toBeGreaterThanOrEqual(f.cell.x - 0.5);
      expect(r.x + r.w, `${b.kind} inside the cell`).toBeLessThanOrEqual(f.cell.x + f.cell.w + 0.5);
    }
    for (const t of b.texts) {
      expect(t.overflow, `„${t.text}“ not cut or wrapped`).toBe(false);
      expect(t.box.x, `„${t.text}“ inside its face`).toBeGreaterThanOrEqual(b.face.x);
      expect(t.box.x + t.box.w, `„${t.text}“ inside its face`).toBeLessThanOrEqual(b.face.x + b.face.w + 0.5);
      // r14-al1: the words 13 px on the chips' 18-px line (ADD_BUTTON_FONT, LINE.chip; before 12 px on 16)
      expect(t.box.h, `„${t.text}“ one line`).toBeLessThanOrEqual(19);
    }
    // Nachbesserung r14-al1 (R14-AL1-G3, L-78 with N283): stage W shows the words without their symbols – the word goes first
    if (f.faces === 'W') {
      expect(b.icon, `${b.kind}: the word without its symbol (W)`).toBeNull();
      expect(b.texts.length, `${b.kind}: its word (W)`).toBe(1);
      continue;
    }
    expect(b.icon, `${b.kind} has its symbol`).not.toBeNull();
    expect(b.icon!.x).toBeGreaterThanOrEqual(b.face.x);
    expect(b.icon!.x + b.icon!.w).toBeLessThanOrEqual(b.face.x + b.face.w + 0.5);
  }
}

/** What the faces show in their stage: A both texts, C none – always in equal halves (r14-al1). */
function expectStage(f: FieldInfo, stage: string): void {
  expect(f.faces).toBe(stage);
  const [task, event] = f.buttons;
  expect(task.texts.map((t) => t.text)).toEqual(stage === 'C' ? [] : ['Aufgabe']);
  expect(event.texts.map((t) => t.text)).toEqual(stage === 'C' ? [] : ['Termin']);
  expect(Math.abs(task.face.w - event.face.w), 'equal halves').toBeLessThanOrEqual(1);
}

test.describe('r13-g11 Maus: zwei Knöpfe „+ Aufgabe“ und „+ Termin“', { tag: ['@desktop', '@tablet', '@board'] }, () => {
  test('Zeigen zeigt beide nebeneinander (Stufe A, 4 px dazwischen, Treffer ohne Lücke); jeder Knopf hat sein eigenes Hover und seinen Tooltip', async ({ page }) => {
    await gotoReady(page, '/');
    const [key] = await fieldsInView(page);
    const rest = await field(page, key);
    expect(rest.opacity, 'at rest invisible').toBe(0);
    const f = await reveal(page, key);
    expectSideBySide(f);
    expectStage(f, addFieldFaces(f.cell.w - 2 * CELL_PADDING, await measuredTexts(page)));
    expect(f.buttons.map((b) => b.title)).toEqual(['Neue Aufgabe (N)', 'Neuer Termin (Umschalt+N)']);
    // r14-bf (P62): both words readable, at full opacity – at least 4.5:1 on the cell, light and dark
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      const read = await page.evaluate((k) => {
        const lum = (c: string) => {
          const [r, g, b] = c.match(/[\d.]+/g)!.slice(0, 3).map((v) => Number(v) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const alpha = (c: string) => Number(c.match(/[\d.]+/g)![3] ?? 1);
        const cell = [...document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-cell]')].find((e) => e.dataset.cell === k);
        return [...document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-addface]')]
          .filter((e) => Number(getComputedStyle(e).opacity) > 0.5)
          .map((face) => {
            const text = [...face.querySelectorAll<HTMLElement>('[dir="auto"]')][0];
            // what lies under the word: the nearest painted box behind its middle
            const r = text.getBoundingClientRect();
            let ground = 'rgb(255, 255, 255)';
            for (const e of document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).concat(cell ? [cell] : [])) {
              const bg = getComputedStyle(e).backgroundColor;
              if (alpha(bg) === 1) {
                ground = bg;
                break;
              }
            }
            const [x, y] = [lum(getComputedStyle(text).color), lum(ground)].sort((a, b) => b - a);
            return { word: text.textContent, opacity: getComputedStyle(face).opacity, ratio: (x + 0.05) / (y + 0.05) };
          });
      }, key);
      expect(read.map((r) => r.word), `${scheme}: both buttons show`).toEqual(['Aufgabe', 'Termin']);
      for (const r of read) {
        expect(r.opacity, `${scheme} ${r.word}: full opacity`).toBe('1');
        expect(r.ratio, `${scheme} ${r.word}: ${r.ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    }
    await page.emulateMedia({ colorScheme: null });
    await page.waitForTimeout(400);
    // the place did not move
    expect(f.box).toEqual(rest.box);
    // the pointer over „+ Termin“: its fill, not the other's
    await page.mouse.move(mid(f.buttons[1].face).x, mid(f.buttons[1].face).y);
    await expect.poll(async () => (await field(page, key)).buttons.map((b) => b.faceBg !== 'rgba(0, 0, 0, 0)')).toEqual([false, true]);
    await page.mouse.move(mid(f.buttons[0].face).x, mid(f.buttons[0].face).y);
    await expect.poll(async () => (await field(page, key)).buttons.map((b) => b.faceBg !== 'rgba(0, 0, 0, 0)')).toEqual([true, false]);
  });

  test('1440 px: Stufe A mit den Standardspalten', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'the width of the desktop project');
    await gotoReady(page, '/');
    const [key] = await fieldsInView(page);
    const f = await reveal(page, key);
    expect(addFieldFaces(f.cell.w - 2 * CELL_PADDING, await measuredTexts(page)), `inner width ${f.cell.w - 16}`).toBe('A');
    expectStage(f, 'A');
  });

  test('168-px-Spalte (Maus): die gezeigte Stufe ist die aus addFieldFaces mit den gemessenen Breiten, Text und Knöpfe passen', async ({ page }) => {
    // 780 px with four columns: narrow board (KW 56, margin 8) – (780 − 72 − 3 × 12) / 4 = 168
    await page.setViewportSize({ width: 780, height: 900 });
    await gotoReady(page, '/');
    const [key] = await fieldsInView(page);
    const f = await reveal(page, key);
    expect(f.cell.w, 'a column at its least width').toBe(168);
    const texts = await measuredTexts(page);
    const stage = addFieldFaces(f.cell.w - 2 * CELL_PADDING, texts);
    test.info().annotations.push({ type: 'stufe', description: `168 px Maus: ${stage} (Aufgabe ${texts.task} px, Termin ${texts.event} px)` });
    expectStage(f, stage);
    expectSideBySide(f);
  });

  test('„+ Termin“ legt einen Termin an: kind event im Speicher, Termin-Zeichen statt Kreis, „Neuer Termin“ ganz markiert', async ({ page }) => {
    await gotoReady(page, '/');
    const [key] = await fieldsInView(page);
    const f = await reveal(page, key);
    await page.mouse.click(mid(f.buttons[1].face).x, mid(f.buttons[1].face).y);
    const open = await openTitle(page);
    expect(open.value).toBe('Neuer Termin');
    expect(open.selection).toEqual([0, 'Neuer Termin'.length]);
    await expect.poll(async () => (await stored(page, open.id))?.kind).toBe('event');
    expect(await stored(page, open.id)).toMatchObject({ title: 'Neuer Termin', week: key.split('/')[0], columnId: key.split('/')[1] });
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-eventmark="${open.id}"]`)).toHaveCount(1);
    await expect(page.locator(`${SCENE} [data-checkfor="${open.id}"]`)).toHaveCount(0);
  });

  test('„+ Aufgabe“ legt wie bisher eine Aufgabe an: „Neue Aufgabe“ ganz markiert, mit Kreis, ohne Art im Speicher', async ({ page }) => {
    await gotoReady(page, '/');
    const [key] = await fieldsInView(page);
    const f = await reveal(page, key);
    await page.mouse.click(mid(f.buttons[0].face).x, mid(f.buttons[0].face).y);
    const open = await openTitle(page);
    expect(open.value).toBe('Neue Aufgabe');
    expect(open.selection).toEqual([0, 'Neue Aufgabe'.length]);
    await expect.poll(async () => (await stored(page, open.id))?.title).toBe('Neue Aufgabe');
    expect((await stored(page, open.id))?.kind).toBeUndefined();
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-checkfor="${open.id}"]`)).toHaveCount(1);
    await expect(page.locator(`${SCENE} [data-eventmark="${open.id}"]`)).toHaveCount(0);
  });

  test('N legt eine Aufgabe an, Umschalt+N einen Termin – derselbe Weg, der Titel ganz markiert', async ({ page }) => {
    await gotoReady(page, '/');
    await page.keyboard.press('n');
    const task = await openTitle(page);
    expect(task.value).toBe('Neue Aufgabe');
    expect(task.selection).toEqual([0, 'Neue Aufgabe'.length]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.keyboard.press('Shift+N');
    const event = await openTitle(page);
    expect(event.id).not.toBe(task.id);
    expect(event.value).toBe('Neuer Termin');
    expect(event.selection).toEqual([0, 'Neuer Termin'.length]);
    await expect.poll(async () => (await stored(page, event.id))?.kind).toBe('event');
    // the same cell as N without a selection: the current week × the first column
    const [t, e] = [await stored(page, task.id), await stored(page, event.id)];
    expect([e?.week, e?.columnId]).toEqual([t?.week, t?.columnId]);
    expect(e?.week).toBe(W41);
  });

  test('Tab: Kasterl → „+ Aufgabe“ → „+ Termin“; der Fokus auf einem der beiden zeigt das Feld', async ({ page }) => {
    await gotoReady(page, '/');
    await page.mouse.move(5, 5);
    const at = () =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return { label: el?.getAttribute('aria-label') ?? '', key: el?.closest('[data-addcell]')?.getAttribute('data-addcell') ?? '', card: !!el?.closest('[data-itemid]') };
      });
    let before = { label: '', key: '', card: false };
    let now = await at();
    // r14-al1 (R14-AL1-B3, L-78 with N283): the names carry column and week – „Aufgabe in Sport, KW 41 anlegen“
    for (let i = 0; i < 120 && !/^Aufgabe in .+ anlegen$/.test(now.label); i++) {
      before = now;
      await page.keyboard.press('Tab');
      now = await at();
    }
    expect(now.label, 'Tab reaches „+ Aufgabe“').toMatch(/^Aufgabe in .+, KW \d+ anlegen$/);
    expect(before.card, 'right after the cards of its row').toBe(true);
    const key = now.key;
    await expect.poll(async () => (await field(page, key)).opacity, 'the focus shows the field').toBe(1);
    await page.keyboard.press('Tab');
    expect(await at()).toMatchObject({ label: `Termin${now.label.slice('Aufgabe'.length)}`, key });
    await page.waitForTimeout(300);
    expect((await field(page, key)).opacity, 'still shown on „+ Termin“').toBe(1);
    // Enter on the focused „+ Termin“ creates an appointment
    await page.keyboard.press('Enter');
    const open = await openTitle(page);
    expect(open.value).toBe('Neuer Termin');
  });

  test('Beim Heben: eine Löschfläche über beiden Knöpfen, nur in der Zelle unter dem Zeiger, keine Knöpfe', async ({ page }) => {
    await gotoReady(page, '/');
    // a cell in view with a card well below the heads (its free bottom padding is the grip of the mouse)
    let key = '';
    let card: { x: number; y: number } | null = null;
    for (const k of await fieldsInView(page)) {
      card = await page.evaluate(
        ({ scene, key: kk }) => {
          const cell = (document.querySelector(`${scene} [data-boardcell][data-addcell="${kk}"]`) as HTMLElement).getBoundingClientRect();
          const row = document.querySelector(`${scene} [data-boardweek="${kk.split('/')[0]}"]`) as HTMLElement;
          for (const el of row.querySelectorAll<HTMLElement>('[data-itemid][data-inline="1"]')) {
            const r = el.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            if (cx > cell.left && cx < cell.right && r.top > 200) return { x: r.left + 12, y: r.top + r.height - 5 };
          }
          return null;
        },
        { scene: SCENE, key: k },
      );
      if (card) {
        key = k;
        break;
      }
    }
    expect(card, 'a card in a cell in view').not.toBeNull();
    const f = await field(page, key);
    let during: FieldInfo | undefined;
    let others: string[] = [];
    await mouseDrag(page, card!, { x: card!.x + 6, y: card!.y + 30 }, {
      steps: 10,
      during: async () => {
        await page.waitForTimeout(400);
        during = await field(page, key);
        others = await page.locator(`${SCENE} [data-deletezone]`).evaluateAll((els) => els.filter((e) => Number(getComputedStyle(e).opacity) > 0.5).map((e) => e.getAttribute('data-deletezone') ?? ''));
      },
    });
    expect(during!.zone.opacity, 'the armed cell shows its zone').toBe(1);
    expect(during!.opacity, 'no buttons while a card is lifted').toBe(0);
    expect(others, 'only that one').toEqual([key]);
    // one zone over the whole strip: from the left edge of „+ Aufgabe“ to the right edge of „+ Termin“
    expect(Math.abs(during!.zone.box.x - f.buttons[0].face.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(during!.zone.box.x + during!.zone.box.w - (f.buttons[1].face.x + f.buttons[1].face.w))).toBeLessThanOrEqual(0.5);
    await page.keyboard.press('Control+z');
  });

  test('Spalten-Modus: ein Klick auf „+ Termin“ beendet nur den Modus; danach legt er an', async ({ page }) => {
    await gotoReady(page, '/');
    const count = (await readStore<Stored>(page, 'items')).length;
    // r13-gk3 (SPEZ N187 §3.3): the menu „Ansicht“ starts the mode, „Fertig“ shows while it runs
    const edit = fertigKnopf(page);
    await spaltenBearbeitenUmschalten(page);
    await expect(edit).toHaveAccessibleName('Fertig');
    await page.waitForTimeout(300);
    const [key] = await fieldsInView(page, 60);
    const f = await field(page, key);
    await page.mouse.click(mid(f.buttons[1].face).x, mid(f.buttons[1].face).y);
    await expect(edit).toHaveCount(0);
    await page.waitForTimeout(500);
    expect((await readStore<Stored>(page, 'items')).length, 'nothing created').toBe(count);
    // L-78 with r14-gl3 Teil E (DS-1): the board moves back up by the room of the compartments row once the mode ends – the
    // button is measured again where it stands now
    const g = await field(page, key);
    await page.mouse.click(mid(g.buttons[1].face).x, mid(g.buttons[1].face).y);
    const open = await openTitle(page);
    expect(open.value).toBe('Neuer Termin');
  });

  test('Spalte mit Fächern: beide legen in „Allgemein“ an; Projekt-Spalte: der Termin steht in der ersten Stufe', async ({ page }) => {
    await gotoReady(page, '/');
    const columns = (await readStore<{ id: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order);
    const [withSlots, project] = [columns[0], columns[1]];
    await writeStore(page, 'columns', [
      { ...withSlots, slots: [{ id: 'g11-mo', label: 'Mo', weekday: 1 }, { id: 'g11-mi', label: 'Mi', weekday: 3 }], slotMode: 'weekdays', updatedAt: T },
      { ...project, slots: [{ id: 'g11-plan', label: 'Plan' }, { id: 'g11-do', label: 'Do' }, { id: 'g11-done', label: 'Done' }], slotMode: 'stages', updatedAt: T },
    ]);
    await gotoReady(page, '/');
    const keyOf = (col: string) => `${W41}/${col}`;
    // compartments: „+ Termin“ and „+ Aufgabe“ in none
    const made: string[] = [];
    for (const which of [1, 0]) {
      const f = await reveal(page, keyOf(withSlots.id));
      await page.mouse.click(mid(f.buttons[which].face).x, mid(f.buttons[which].face).y);
      const open = await openTitle(page);
      made.push(open.id);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
    for (const id of made) {
      const s = await stored(page, id);
      expect(s?.columnId).toBe(withSlots.id);
      expect(s?.slotId, 'in no compartment').toBeUndefined();
    }
    expect((await stored(page, made[0]))?.kind).toBe('event');
    // r14-al1 (E50, SA-K3; L-78): the appointment gets today (a Friday – no compartment of this column) and a clock time, the task
    // no day (until then neither had one)
    expect((await stored(page, made[0]))?.date, 'the appointment: today').toBe('2026-10-09');
    expect((await stored(page, made[1]))?.date, 'the task: no day').toBeUndefined();
    // the project: the appointment in the first stage (its frame holds the card)
    const p = await reveal(page, keyOf(project.id));
    await page.mouse.click(mid(p.buttons[1].face).x, mid(p.buttons[1].face).y);
    const open = await openTitle(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    expect(await stored(page, open.id)).toMatchObject({ kind: 'event', columnId: project.id });
    const inPlan = await page.evaluate(
      ({ scene, frame, id }) => {
        const f = document.querySelector(`${scene} [data-slotframe="${frame}"]`)?.getBoundingClientRect();
        const c = document.querySelector(`${scene} [data-itemid="${id}"][data-inline="1"]`)?.getBoundingClientRect();
        return !!f && !!c && c.top >= f.top - 1 && c.bottom <= f.bottom + 1 && c.left >= f.left - 1 && c.right <= f.right + 1;
      },
      { scene: SCENE, frame: `${W41}/${project.id}/g11-plan`, id: open.id },
    );
    expect(inPlan, 'the new appointment stands in „Plan“').toBe(true);
  });

  test('Render-Probe: Zeigen über beide Knöpfe vieler Zellen und eine Rad-Folge über 20 Wochen rendern weder AddField noch CellBackground; Gegenfall: eine neue Fensterbreite rendert sie', async ({ page }) => {
    await installRenderCounter(page, ['AddFieldImpl', 'CellBackgroundImpl']);
    await gotoReady(page, '/');
    await page.mouse.move(5, 5);
    const keys = (await fieldsInView(page, 40)).slice(0, 10);
    const fields = await Promise.all(keys.map((k) => field(page, k)));
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);
    for (const f of fields) {
      for (const b of f.buttons) {
        await page.mouse.move(mid(b.face).x, mid(b.face).y, { steps: 3 });
        await page.waitForTimeout(60);
      }
    }
    // the wheel: 20 weeks down and back (two notches a week at the standard seed's row height)
    const vp = page.viewportSize()!;
    await page.mouse.move(vp.width / 2, vp.height / 2);
    for (const dir of [1, -1]) {
      for (let i = 0; i < 40; i++) {
        await page.mouse.wheel(0, dir * 120);
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(400);
    }
    const counts = await readRenderCount(page);
    expect(counts.AddFieldImpl, `renders ${JSON.stringify(counts)}`).toBe(0);
    expect(counts.CellBackgroundImpl, `renders ${JSON.stringify(counts)}`).toBe(0);
    // counter case: another window width lays the board out anew – the fields render
    await startRenderCount(page);
    await page.setViewportSize({ width: vp.width - 120, height: vp.height });
    await expect.poll(async () => (await readRenderCount(page)).AddFieldImpl, 'a relayout renders the fields').toBeGreaterThan(0);
  });
});

test.describe('r13-g11 iPad (Touch): zwei Ziele je ≥ 44 px, erster Tipp zeigt, zweiter legt an', { tag: ['@ipad', '@board'] }, () => {
  test('je Knopf mindestens 44 × 44 px; ein Tipp auf das unsichtbare „+ Termin“ zeigt nur, der zweite legt einen Termin an', async ({ page }) => {
    // r14-gf11 (iOS hit rule, fixtures.ts): the first tap lands on „+ Termin“ at full opacity – only its face rests at 0 (r14-gf5,
    // N214-2: before, the row of both buttons rested at 0, which UIKit leaves out of the hit test)
    await gotoReady(page, '/');
    const [key] = await fieldsInView(page);
    const rest = await field(page, key);
    expect(rest.opacity).toBe(0);
    expectSideBySide(rest);
    expectStage(rest, addFieldFaces(rest.cell.w - 2 * CELL_PADDING, await measuredTexts(page)));
    for (const b of rest.buttons) {
      expect(b.box.w, `${b.kind} wide enough`).toBeGreaterThanOrEqual(44);
      expect(b.box.h, `${b.kind} tall enough`).toBeGreaterThanOrEqual(44);
    }
    const count = (await readStore<Stored>(page, 'items')).length;
    const at = mid(rest.buttons[1].box);
    await page.touchscreen.tap(at.x, at.y);
    await expect.poll(async () => (await field(page, key)).opacity, 'the first tap shows').toBe(1);
    await page.waitForTimeout(500);
    expect((await readStore<Stored>(page, 'items')).length, 'nothing created yet').toBe(count);
    await page.touchscreen.tap(at.x, at.y);
    await expect.poll(async () => (await readStore<Stored>(page, 'items')).length, 'the second creates').toBe(count + 1);
    const made = (await readStore<Stored>(page, 'items')).find((i) => i.title === 'Neuer Termin');
    expect(made).toMatchObject({ kind: 'event', week: W41, columnId: key.split('/')[1] });
    // r14-al1 (E47, L-78 mit N283; until then): creating lets the area go – the next tap
    // on „Aufgabe“ chooses the cell again, the one after it creates the task
    await page.waitForTimeout(400);
    const f = await field(page, key);
    const t = mid(f.buttons[0].box);
    await page.touchscreen.tap(t.x, t.y);
    await expect.poll(async () => (await field(page, key)).opacity, 'chosen again').toBe(1);
    await page.waitForTimeout(400);
    expect((await readStore<Stored>(page, 'items')).filter((i) => i.title === 'Neue Aufgabe').length, 'no task yet').toBe(0);
    await page.touchscreen.tap(t.x, t.y);
    await expect.poll(async () => (await readStore<Stored>(page, 'items')).filter((i) => i.title === 'Neue Aufgabe').length).toBe(1);
  });

  // r14-ks (E21, L-78): the touch least width is 208 px (überholt: 150 px, five columns at 870) – four whole columns at 940 px
  // (56 + 2 × 8 + 4 × 208 + 3 × 12)
  test('208-px-Spalte (vier Spalten bei 940 px): die errechnete Stufe, „+ Termin“ ein 44-px-Ziel, alles passt in die Zelle', async ({ page }) => {
    await page.setViewportSize({ width: 940, height: 1180 });
    await gotoReady(page, '/?seed=42&cols=5&perCell=2');
    await gotoReady(page, '/');
    const [key] = await fieldsInView(page);
    const f = await field(page, key);
    expect(f.cell.w, 'a column at the touch least width').toBe(208);
    const texts = await measuredTexts(page);
    const stage = addFieldFaces(f.cell.w - 2 * CELL_PADDING, texts);
    test.info().annotations.push({ type: 'stufe', description: `208 px Touch: ${stage} (Aufgabe ${texts.task} px, Termin ${texts.event} px)` });
    expectStage(f, stage);
    expectSideBySide(f);
    for (const b of f.buttons) {
      expect(b.box.w, `${b.kind} wide enough`).toBeGreaterThanOrEqual(44);
      expect(b.box.h, `${b.kind} tall enough`).toBeGreaterThanOrEqual(44);
    }
  });
});
