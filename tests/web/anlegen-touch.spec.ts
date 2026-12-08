// Anlegen am Touch und ohne Auswahl (r14-gf5, Auftrag runde14-1.0.1 Paket GF5; Robin N214-2 „manchmal, wenn ich einfach in ein
// leeres Feld drücke … kommt es einfach nicht“, „Das getippte Feld soll sich dezent abheben“; N215-4 „dann sollte man dann schon
// automatisch vielleicht in der Titelspalte sein und ready sein“; Systemanalyse K1). What the browser can show of it – the native
// hit test, the keyboard and UIKit's focus are Jest (tests/components/anlegenTouch.test.tsx) and Robin's hand list:
// - iPad: a tap into an empty cell raises it one quiet step (laneRaised) and shows its field; a tap into another cell moves both;
//   the field's two buttons are 44-px targets and rest at full opacity (only their faces fade);
// - mouse: pointing at a cell shows its field, the cell keeps its tone;
// - without a selection the key N and the floating „+“ create in the week at the top of the view (not in the current week), the
//   new card stands in view with its title open and marked – a letter replaces „Neue Aufgabe“.
// r14-al1 (E47, E48; L-78 mit N283, N214-12): the tapped cell is the chosen area (its tone and its ring), the „+“ is one and opens
// the sheet „Neu“ (tests/web/flaeche-waehlen.spec.ts for the rest).

import type { Locator, Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';
import { expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
/** laneRaised in src/ui/theme/tokens.ts (Lite white, Deep the lane's edge tone – one tone for every week, R14-GF5-G1). */
const RAISED = { light: 'rgb(255, 255, 255)', dark: 'rgb(53, 48, 42)' } as const;
/** accentLine in src/ui/theme/tokens.ts – the marked title's highlight (R14-GF5-G3; r14-fa, N292: Bengara B, L-78). */
const SELECTION = { light: 'rgb(230, 203, 195)', dark: 'rgb(90, 58, 50)' } as const;

type Stored = { id: string; title: string; week?: string; columnId: string };

/** Every item of the browser data (the app's IndexedDB „boardy“). */
async function storedItems(page: Page): Promise<Stored[]> {
  return page.evaluate(
    () =>
      new Promise<Stored[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('items').objectStore('items').getAll();
          all.onsuccess = () => {
            db.close();
            resolve(all.result as Stored[]);
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

/** The scheme the page shows (light or dark). */
const scheme = (page: Page): Promise<'light' | 'dark'> => page.evaluate(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

/** Cells in view with free room below their cards: key and a free point (centre of the free room). */
async function freeCells(page: Page): Promise<{ key: string; x: number; y: number }[]> {
  return page.evaluate((scene) => {
    const out: { key: string; x: number; y: number }[] = [];
    for (const cell of document.querySelectorAll<HTMLElement>(`${scene} [data-boardcell][data-addcell]`)) {
      const r = cell.getBoundingClientRect();
      if (r.width < 40) continue;
      let lowest = r.top;
      for (const c of cell.closest('[data-boardweek]')!.querySelectorAll<HTMLElement>('[data-itemid]')) {
        const b = c.getBoundingClientRect();
        if (b.width > 0 && b.left >= r.left - 1 && b.right <= r.right + 1) lowest = Math.max(lowest, b.bottom);
      }
      // free room above the field (the lower 44 px are its hit area), inside the window and below the heads
      const top = Math.max(lowest + 4, 140);
      const bottom = Math.min(r.bottom - 50, innerHeight - 140);
      if (bottom - top >= 16 && r.left >= 0 && r.right <= innerWidth) out.push({ key: cell.getAttribute('data-addcell') ?? '', x: r.left + r.width / 2, y: (top + bottom) / 2 });
    }
    return out;
  }, SCENE);
}

const cellBg = (page: Page, key: string) => page.locator(`${SCENE} [data-boardcell][data-addcell="${key}"]`).evaluate((el) => getComputedStyle(el).backgroundColor);
const faceOpacity = (page: Page, key: string) =>
  page.locator(`${SCENE} [data-addcell="${key}"]:not([data-boardcell]) [data-addface]`).first().evaluate((el) => Number(getComputedStyle(el).opacity));

/** Scrolls the board so that the row of `week` starts right below the heads (mounting it first). */
async function weekToTop(page: Page, week: string): Promise<void> {
  const row = page.locator(`${SCENE} [data-boardweek="${week}"]`);
  for (let i = 0; i < 40 && (await row.count()) === 0; i++) {
    await page.evaluate((scene) => {
      const nodes = [...document.querySelectorAll(`${scene} div`)].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      nodes.sort((a, b) => b.scrollHeight - a.scrollHeight);
      nodes[0]?.scrollBy(0, 500);
    }, SCENE);
    await page.waitForTimeout(80);
  }
  await page.evaluate(
    ({ scene, w }) => {
      const r = document.querySelector<HTMLElement>(`${scene} [data-boardweek="${w}"]`)!;
      const nodes = [...document.querySelectorAll(`${scene} div`)].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      nodes.sort((a, b) => b.scrollHeight - a.scrollHeight);
      const area = nodes[0];
      // the heads' strip: the column heads stand sticky at the area's top
      const head = document.querySelector<HTMLElement>(`${scene} [data-colhead]`)?.getBoundingClientRect().bottom ?? area.getBoundingClientRect().top + 44;
      area.scrollTop += r.getBoundingClientRect().top - head;
    },
    { scene: SCENE, w: week },
  );
  await expect.poll(() => row.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeGreaterThan(0);
  await page.waitForTimeout(300);
}

/** The new item (not among `before`), once written. */
async function newItem(page: Page, before: Stored[]): Promise<Stored> {
  const known = new Set(before.map((i) => i.id));
  let fresh: Stored | undefined;
  await expect
    .poll(async () => {
      fresh = (await storedItems(page)).find((i) => !known.has(i.id));
      return !!fresh;
    }, { message: 'a new item is written' })
    .toBe(true);
  return fresh!;
}

/** The open title field: focused, its whole text marked. */
async function titleMarked(field: Locator): Promise<{ focused: boolean; value: string; start: number; end: number }> {
  return field.evaluate((el: HTMLTextAreaElement) => ({ focused: document.activeElement === el, value: el.value, start: el.selectionStart, end: el.selectionEnd }));
}

test.describe('Anlegen am Touch · iPad (r14-gf5)', { tag: ['@ipad', '@board'] }, () => {
  test('ein Tipp in eine leere Zelle hebt sie leise ab und zeigt ihr Feld; ein Tipp in eine andere Zelle wechselt beides', async ({ page }) => {
    await gotoReady(page, '/');
    const cells = await freeCells(page);
    expect(cells.length, 'two cells with free room in view').toBeGreaterThanOrEqual(2);
    const [a, b] = cells;
    const restA = await cellBg(page, a.key);
    const raised = RAISED[await scheme(page)];
    expect(restA, 'at rest the cell keeps its lane').not.toBe(raised);
    await page.touchscreen.tap(a.x, a.y);
    await expect.poll(() => cellBg(page, a.key), { message: 'the tapped cell is raised' }).toBe(raised);
    await expect.poll(() => faceOpacity(page, a.key)).toBe(1);
    // the field's buttons: whole 44-px targets, at full opacity (only their faces fade)
    const field = page.locator(`${SCENE} [data-addcell="${a.key}"]:not([data-boardcell])`);
    for (const kind of ['task', 'event'] as const) {
      const button = field.locator(`[data-addkind="${kind}"]`);
      await expectTouchZiel(button, 44, { name: `${kind} in ${a.key}` });
      expect(await button.evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(1);
    }
    await page.touchscreen.tap(b.x, b.y);
    await expect.poll(() => cellBg(page, b.key), { message: 'the other cell is raised now' }).toBe(raised);
    await expect.poll(() => cellBg(page, a.key), { message: 'the first one is back at its lane' }).toBe(restA);
    await expect.poll(() => faceOpacity(page, a.key)).toBe(0);
  });

  // r14-al1 (E48, L-78 mit N214-12/N283): the one „+“ opens the sheet „Neu“ – the chip „Sport“, then „Aufgabe“ (until then the pair's
  // column choice „Aufgabe in Sport anlegen“)
  test('das „+“ ohne Auswahl legt in der Woche oben im Bild an (nicht in der aktuellen KW); das Kasterl steht im Bild, der Titel ist bereit', async ({ page }) => {
    await gotoReady(page, '/');
    await weekToTop(page, '2026-W44');
    const before = await storedItems(page);
    const fab = page.locator('[data-createnew]').filter({ visible: true }).first();
    const fb = (await fab.boundingBox())!;
    await page.touchscreen.tap(fb.x + fb.width / 2, fb.y + fb.height / 2);
    const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
    const sport = sheet.getByRole('button', { name: 'Sport', exact: true });
    const sb = (await sport.boundingBox())!;
    await page.touchscreen.tap(sb.x + sb.width / 2, sb.y + sb.height / 2);
    const chip = sheet.getByRole('button', { name: 'Aufgabe in Sport, KW 44 anlegen', exact: true });
    const cb = (await chip.boundingBox())!;
    await page.touchscreen.tap(cb.x + cb.width / 2, cb.y + cb.height / 2);
    const item = await newItem(page, before);
    expect(item.week, 'the week at the top of the view').toBe('2026-W44');
    expect(item.title).toBe('Neue Aufgabe');
    const card = page.locator(`${SCENE} [data-itemid="${item.id}"]`);
    await expect(card).toBeInViewport();
  });
});

test.describe('Anlegen ohne Auswahl · Maus (r14-gf5)', { tag: ['@desktop', '@board'] }, () => {
  test('mit der Maus zeigt das Zeigen auf eine Zelle ihr Feld, die Zelle behält ihren Ton', async ({ page }) => {
    await gotoReady(page, '/');
    const [a] = await freeCells(page);
    const rest = await cellBg(page, a.key);
    await page.mouse.move(a.x, a.y);
    await expect.poll(() => faceOpacity(page, a.key), { message: 'pointing shows the field' }).toBe(1);
    expect(await cellBg(page, a.key), 'the cell keeps its tone with the mouse').toBe(rest);
  });

  test('Taste N ohne Auswahl legt in der Woche oben im Bild an; das Kasterl steht im Bild, „Neue Aufgabe“ markiert – ein Buchstabe ersetzt es', async ({ page }) => {
    await gotoReady(page, '/');
    await weekToTop(page, '2026-W44');
    const before = await storedItems(page);
    await page.keyboard.press('n');
    const item = await newItem(page, before);
    expect(item.week, 'the week at the top of the view, not the current KW 41').toBe('2026-W44');
    const card = page.locator(`${SCENE} [data-itemid="${item.id}"]`);
    await expect(card).toBeInViewport();
    const field = card.locator('textarea[aria-label="Titel bearbeiten"]');
    await expect.poll(() => titleMarked(field)).toEqual({ focused: true, value: 'Neue Aufgabe', start: 0, end: 'Neue Aufgabe'.length });
    // R14-GF5-G3: the marking in the palette's tone (accentLine, as natively), never the browser's system blue
    const mark = await field.evaluate((el) => getComputedStyle(el, '::selection').backgroundColor);
    expect(mark, 'the marked title in accentLine').toBe(SELECTION[await scheme(page)]);
    await page.keyboard.type('K');
    await expect(field).toHaveValue('K');
  });
});
