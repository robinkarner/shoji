// Paket r13-u8 – Fächer-Art „Projekt“ (Auftrag runde13-oberflaeche, Paket U8, Anforderungen 1 bis 11; Robin N061 V354, V356,
// V357, N072 Fragen 13 und 14; U-E12). Geprüft im Board, Maus 1440 × 900, dazu das iPad (820 × 1180, Touch) und das Handy (390):
// - Pfeil: in offenen Stufen ein Pfeil nach unten im Ring (ein Knopf „Weiter nach „Do““, Tooltip, gleiche Box wie der Kreis); er
//   schiebt ans Ende der nächsten Stufe, Toast „Nach „Do““ mit Rückgängig; aus der vorletzten in die letzte = erledigt.
// - Haken in „Done“: wieder offen, zurück in die gespeicherte Stufe; Abhaken anderswo (Taste D, Details, Ablage im Kalender) stellt
//   das Kasterl von selbst ans Ende von „Done“ und merkt sich den Rückweg (auch „Plan“, R13-U8-B1/B2).
// - Ziehen: in „Done“ = erledigt, heraus = offen; ein Termin landet nie in „Done“ (über „Done“ in „Do“); kein Band „Allgemein“;
//   kein React-Render je Drag-Frame (Gegenfall: der Drop rendert).
// - Neu: „+ Element“ und N (neben einem Kasterl in „Do“) legen am Ende von „Plan“ an.
// - Rest: Art „Projekt“ im Fächer-Fenster (Stufen umbenennen), „holen“ mit Rückgängig, „Done“ eingeklappt in vergangenen Wochen,
//   Tasten W und D, Pfeil im Kalender-Block, „Stufe“ in den Details, Handy-Abschnitte mit Stufen ohne „Allgemein“.
// - Nachbesserung (Prüfung 1): eine Routine mit Punkten geht nur über ihre Punkte nach „Done“ (W hakt heute ab, Ziehen auf „Done“
//   landet in „Do“; B4); D auf dem gewählten Kasterl einer vergangenen Woche klappt „Done“ auf (B6); am Handy öffnet ein Termin
//   über „Done“ die Lücke in „Do“ (B5).

import type { Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, detailsDoneBox, expect, gotoReady, holdUntilLifted, installRenderCounter, type Point, readRenderCount, startRenderCount, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41'; // the suite's week, today Fr 9 Oct 2026
const T = new Date('2026-10-09T08:00:00+02:00').getTime();
const toast = (page: Page) => page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Rückgängig' }) });
const STAGES = [
  { id: 'st-plan', label: 'Plan' },
  { id: 'st-do', label: 'Do' },
  { id: 'st-done', label: 'Done' },
];

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const center = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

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

/** Writes records into a store and deletes the ids in `remove` (one transaction), before the app reloads them. */
async function writeStore(page: Page, store: string, records: object[], remove: string[] = []): Promise<void> {
  await page.evaluate(
    ({ name, rows, gone }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          for (const id of gone) tx.objectStore(name).delete(id);
          for (const r of rows) tx.objectStore(name).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, rows: records, gone: remove },
  );
}

interface StoredColumn {
  id: string;
  name: string;
  order: number;
  slots?: { id: string; label: string }[];
  slotMode?: string;
}
interface StoredItem {
  id: string;
  title: string;
  columnId: string;
  week: string;
  sortKey: string;
  slotId?: string;
  doneAt?: number;
  kind?: string;
}

const storedItem = async (page: Page, id: string) => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id);

/**
 * The first column (seed, two columns) as a project „Plan · Do · Done“; its cell of KW 41 holds Konzept and Entwurf in Plan, Bauen
 * in Do, Fertig done (Done), and the appointment Termin in Plan. Returns the column's id.
 */
async function projectBoard(page: Page, extra: (base: { columnId: string; createdAt: number; updatedAt: number }) => object[] = () => []): Promise<string> {
  await gotoReady(page, '/?seed=42&cols=2&perCell=2');
  const columns = await readStore<StoredColumn>(page, 'columns');
  const col = columns.sort((a, b) => a.order - b.order)[0];
  await writeStore(page, 'columns', [{ ...col, slots: STAGES, slotMode: 'stages' }]);
  // the column holds only these cards (every week: no „holen“ line, no folded „Done“ from the seed)
  const old = (await readStore<StoredItem>(page, 'items')).filter((i) => i.columnId === col.id).map((i) => i.id);
  const base = { columnId: col.id, week: W41, createdAt: T, updatedAt: T };
  await writeStore(
    page,
    'items',
    [
      { ...base, id: 'u8-konzept', title: 'Konzept', sortKey: 'a0' },
      { ...base, id: 'u8-entwurf', title: 'Entwurf', sortKey: 'a1' },
      { ...base, id: 'u8-bauen', title: 'Bauen', sortKey: 'a2', slotId: 'st-do' },
      { ...base, id: 'u8-fertig', title: 'Fertig', sortKey: 'a3', slotId: 'st-do', doneAt: T },
      { ...base, id: 'u8-termin', title: 'Termin', sortKey: 'a4', kind: 'event' },
      ...extra({ columnId: col.id, createdAt: T, updatedAt: T }),
    ],
    old,
  );
  await gotoReady(page, '/');
  return col.id;
}

/** The project cell of KW 41: its frames (name, rectangle) with the cards in each, top to bottom. */
async function stageCell(page: Page, colId: string): Promise<{ label: string; box: Box; ids: string[] }[]> {
  return page.evaluate(
    ({ scene, week, col }) => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`)!;
      const cards = [...row.querySelectorAll('[data-itemid][data-inline="1"]')].map((c) => ({ id: c.getAttribute('data-itemid') ?? '', b: box(c) }));
      return [...row.querySelectorAll(`[data-slotframe^="${week}/${col}/"]`)].map((f) => {
        const b = box(f);
        const inside = cards.filter((c) => c.b.x >= b.x - 1 && c.b.x + c.b.w <= b.x + b.w + 1 && c.b.y >= b.y - 1 && c.b.y + c.b.h <= b.y + b.h + 1).sort((p, q) => p.b.y - q.b.y);
        return { label: (f.textContent ?? '').trim(), box: b, ids: inside.map((c) => c.id) };
      });
    },
    { scene: SCENE, week: W41, col: colId },
  );
}

/** Which stage a card stands in now (its frame's name; '' = in none). */
async function stageOf(page: Page, colId: string, id: string): Promise<string> {
  return (await stageCell(page, colId)).find((f) => f.ids.includes(id))?.label ?? '';
}

const control = (page: Page, id: string) => page.locator(`${SCENE} [data-checkfor="${id}"]`);
const cardOf = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
async function cardBox(page: Page, id: string): Promise<Box> {
  const b = await boxOf(cardOf(page, id));
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

/** Mouse: press, lift with four 1-px moves, follow in steps, release – as a hand (r12-fs-ziehen). */
async function mousePull(page: Page, from: Point, to: Point, during?: () => Promise<void>): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) {
    await page.mouse.move(from.x, from.y + i);
    await page.waitForTimeout(16);
  }
  const steps = 24;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + 4 + ((to.y - from.y - 4) * i) / steps);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(150);
  if (during) await during();
  await page.mouse.up();
}

/**
 * The board at rest after a change: no ghost, then the card's box the same over two looks 150 ms apart, then a pause for the end
 * of a drop (the controller lifts no card while a landing spring still runs – a press then stays a press, by design).
 */
async function settled(page: Page, id: string): Promise<void> {
  await expect(page.locator('[data-dragghost]')).toHaveCount(0);
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await cardBox(page, id));
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [150] })
    .toBe(true);
  await page.waitForTimeout(1000);
}

/** A grip point on the card's left part (the right part holds the arrow or the check), once the board rests. */
async function gripOf(page: Page, id: string): Promise<Point> {
  await settled(page, id);
  const b = await cardBox(page, id);
  return { x: b.x + Math.min(40, b.w * 0.25), y: b.y + b.h / 2 };
}

test.describe('r13-u8 · Projekt im Board, Maus 1440', { tag: ['@desktop', '@board', '@faecher'] }, () => {
  test('Pfeil durch alle Stufen ans Ende, Toast und Tooltip, gleiche Box wie der Kreis; Haken in „Done“ zurück in „Do“; Rückgängig', async ({ page }) => {
    const col = await projectBoard(page);
    expect((await stageCell(page, col)).map((f) => [f.label, f.ids])).toEqual([
      ['Plan', ['u8-konzept', 'u8-entwurf', 'u8-termin']],
      ['Do', ['u8-bauen']],
      ['Done', ['u8-fertig']],
    ]);
    // the arrow: a button at the circle's place, the same box as the check of a done card
    const arrow = control(page, 'u8-konzept');
    await expect(arrow).toHaveAttribute('role', 'button');
    await expect(arrow).toHaveAttribute('aria-label', 'Weiter nach „Do“');
    await expect(arrow).toHaveAttribute('data-stagearrow', '1');
    await expect(arrow).not.toHaveAttribute('aria-checked', /.*/);
    expect(await arrow.getAttribute('title')).toBe('Weiter nach „Do“ – Konzept');
    const check = control(page, 'u8-fertig');
    await expect(check).toHaveAttribute('role', 'checkbox');
    await expect(check).toHaveAttribute('aria-checked', 'true');
    const [a, c, ca, cc] = [await boxOf(arrow), await boxOf(check), await cardBox(page, 'u8-konzept'), await cardBox(page, 'u8-fertig')];
    expect([a.width, a.height]).toEqual([c.width, c.height]);
    expect(Math.abs(ca.x + ca.w - (a.x + a.width) - (cc.x + cc.w - (c.x + c.width)))).toBeLessThan(0.5);
    // an appointment has no arrow: the quiet calendar sign
    await expect(control(page, 'u8-termin')).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-eventmark="u8-termin"]`)).toHaveCount(1);

    // Plan → Do, at the end of Do
    await arrow.click();
    await expect(toast(page)).toContainText('Nach „Do“');
    await expect.poll(() => stageCell(page, col).then((f) => f[1].ids)).toEqual(['u8-bauen', 'u8-konzept']);
    expect((await storedItem(page, 'u8-konzept'))?.slotId).toBe('st-do');
    await expect(control(page, 'u8-konzept')).toHaveAttribute('aria-label', 'Weiter nach „Done“');
    // Do → Done: done, the stage stays stored for the way back
    await control(page, 'u8-konzept').click();
    await expect(toast(page)).toContainText('Nach „Done“');
    await expect.poll(() => stageOf(page, col, 'u8-konzept')).toBe('Done');
    await expect(control(page, 'u8-konzept')).toHaveAttribute('aria-checked', 'true');
    const done = await storedItem(page, 'u8-konzept');
    expect(done?.doneAt).toBeGreaterThan(0);
    expect(done?.slotId).toBe('st-do');
    // the check in Done: open again, back into Do
    await control(page, 'u8-konzept').click();
    await expect(toast(page)).toContainText('Wieder offen');
    await expect.poll(() => stageOf(page, col, 'u8-konzept')).toBe('Do');
    // undo: back into Done
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => stageOf(page, col, 'u8-konzept')).toBe('Done');
    expect((await storedItem(page, 'u8-konzept'))?.doneAt).toBeGreaterThan(0);
  });

  test('Abhaken anderswo landet am Ende von „Done“: Taste D, Details, Ablage im Kalender; wieder offen zurück in „Plan“', async ({ page }) => {
    const col = await projectBoard(page);
    // the D key on the focused card: at the end of Done (as the arrow, R13-U8-B2), the way back „Plan“ stored (R13-U8-B1)
    await cardOf(page, 'u8-entwurf').focus();
    await page.keyboard.press('d');
    await expect(toast(page)).toContainText('Erledigt');
    await expect.poll(() => stageCell(page, col).then((f) => f[2].ids)).toEqual(['u8-fertig', 'u8-entwurf']);
    expect((await storedItem(page, 'u8-entwurf'))?.slotId).toBe('st-plan');
    // D again: open, back where it came from
    await page.keyboard.press('d');
    await expect(toast(page)).toContainText('Wieder offen');
    await expect.poll(() => stageOf(page, col, 'u8-entwurf')).toBe('Plan');
    expect((await storedItem(page, 'u8-entwurf'))?.slotId).toBeUndefined();
    // the details' check
    await cardOf(page, 'u8-bauen').click({ position: { x: 12, y: 8 } });
    await page.keyboard.press('Escape');
    const box = detailsDoneBox(page);
    await expect(box).toBeVisible();
    await box.click();
    await expect.poll(() => stageOf(page, col, 'u8-bauen')).toBe('Done');
    // the calendar's tray (the card has no date): its circle is the arrow there too (requirement 8) – one stage on
    await gotoReady(page, '/calendar');
    const chip = page.locator(`${SCENE} [data-checkfor="u8-konzept"]`).first();
    await expect(chip).toHaveAttribute('data-stagearrow', '1');
    await chip.click();
    await expect(toast(page)).toContainText('Nach „Do“');
    await expect.poll(async () => (await storedItem(page, 'u8-konzept'))?.slotId).toBe('st-do');
    // the detail card's check: done, into Done by itself
    await page.locator(`${SCENE} [data-itemid="u8-konzept"]`).first().click({ position: { x: 12, y: 8 } });
    const cardCheck = page.locator('[data-detailcard]').getByRole('checkbox');
    await expect(cardCheck).toBeVisible();
    await cardCheck.click();
    await expect.poll(async () => (await storedItem(page, 'u8-konzept'))?.doneAt ?? 0).toBeGreaterThan(0);
    await gotoReady(page, '/');
    await expect.poll(() => stageOf(page, col, 'u8-konzept')).toBe('Done');
  });

  test('Ziehen in „Done“ und heraus, ein Termin landet nie in „Done“; kein Band „Allgemein“, kein Render je Drag-Frame', async ({ page }) => {
    const names = ['Board', 'WeekRowImpl', 'CardImpl', 'CellBackgroundImpl', 'AddFieldImpl', 'SlotFrameImpl', 'CardCheckboxImpl', 'DragLayer'];
    await installRenderCounter(page, names);
    // with the „holen“ line above the stages (an open task of KW 40) and a folded „Done“ in KW 40: they render no frame either
    const col = await projectBoard(page, (b) => [
      { ...b, id: 'u8-alt40', title: 'Alt 40', week: '2026-W40', sortKey: 'a0' },
      { ...b, id: 'u8-done40', title: 'Erledigt 40', week: '2026-W40', sortKey: 'a1', doneAt: T },
    ]);
    await expect(page.locator(`${SCENE} [data-stagecarry="${col}"]`)).toHaveCount(1);
    // Entwurf from Plan over Do into Done – counted while it moves
    const from = await gripOf(page, 'u8-entwurf');
    let frames = await stageCell(page, col);
    const doneAt = center(frames[2].box);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) {
      await page.mouse.move(from.x, from.y + i);
      await page.waitForTimeout(16);
    }
    // out of the source card's own box first: its Pressable's hover ends there with one render (pre-existing, not a frame's), the
    // count starts after it – as r12-fs-ziehen does (U7)
    const out = { x: from.x, y: from.y + 32 };
    for (let i = 1; i <= 4; i++) {
      await page.mouse.move(from.x, from.y + 4 + ((out.y - from.y - 4) * i) / 4);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(500);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);
    const doMid = center(frames[1].box);
    for (const [p, q] of [
      [out, { x: from.x, y: doMid.y }],
      [{ x: from.x, y: doMid.y }, { x: from.x, y: doneAt.y }],
    ] as const) {
      for (let i = 1; i <= 15; i++) {
        await page.mouse.move(p.x + ((q.x - p.x) * i) / 15, p.y + ((q.y - p.y) * i) / 15);
        await page.waitForTimeout(16);
      }
    }
    await page.waitForTimeout(200);
    // no band „Allgemein“ in a project cell
    expect(await page.locator(`${SCENE} [data-boardweek="${W41}"]`).getByText('Allgemein', { exact: true }).count()).toBe(0);
    const counts = await readRenderCount(page);
    expect(counts, `renders while dragging ${JSON.stringify(counts)}`).toEqual(Object.fromEntries([['commits', 0], ...names.map((n) => [n, 0])]));
    await page.mouse.up();
    await expect(toast(page)).toContainText('Nach „Done“');
    await expect.poll(async () => (await readRenderCount(page)).Board, 'the drop renders the board').toBeGreaterThan(0);
    await expect.poll(() => stageOf(page, col, 'u8-entwurf')).toBe('Done');
    expect((await storedItem(page, 'u8-entwurf'))?.doneAt).toBeGreaterThan(0);

    // Fertig out of Done into Plan: open again
    const fertig = await gripOf(page, 'u8-fertig');
    frames = await stageCell(page, col);
    await mousePull(page, fertig, center(frames[0].box));
    await expect(toast(page)).toContainText('Nach „Plan“');
    await expect.poll(() => stageOf(page, col, 'u8-fertig')).toBe('Plan');
    const open = await storedItem(page, 'u8-fertig');
    expect(open?.doneAt).toBeUndefined();
    expect(open?.slotId).toBeUndefined();

    // the appointment over Done: it lands in Do, never in Done, never done
    const termin = await gripOf(page, 'u8-termin');
    frames = await stageCell(page, col);
    await mousePull(page, termin, center(frames[2].box));
    await expect(toast(page)).toContainText('Nach „Do“');
    await expect.poll(() => stageOf(page, col, 'u8-termin')).toBe('Do');
    const event = await storedItem(page, 'u8-termin');
    expect(event?.doneAt).toBeUndefined();
    expect(event?.slotId).toBe('st-do');
    // and below the stages, beside the „+ Element“ field: still the last open stage, no „Allgemein“
    const again = await gripOf(page, 'u8-termin');
    frames = await stageCell(page, col);
    const last = frames[2].box;
    await mousePull(page, again, { x: last.x + last.w / 2, y: last.y + last.h + 3 });
    await page.waitForTimeout(300);
    expect(await stageOf(page, col, 'u8-termin')).toBe('Do');
    expect((await storedItem(page, 'u8-termin'))?.doneAt).toBeUndefined();
  });

  test('Neu landet am Ende von „Plan“: „+ Element“ und N neben einem Kasterl in „Do“', async ({ page }) => {
    const col = await projectBoard(page);
    // r13-g11 (G11-E5): „+ Aufgabe“ and N create „Neue Aufgabe“
    const fresh = async () => (await readStore<StoredItem>(page, 'items')).filter((i) => i.title === 'Neue Aufgabe' && i.columnId === col);
    // „+ Element“ of the project cell – since r13-g11 its left half „+ Aufgabe“ (the strip's middle is where the two buttons meet)
    const field = page.locator(`${SCENE} [data-deletezone="${W41}/${col}"]`);
    const f = await boxOf(field);
    await page.mouse.move(f.x + f.width / 2, f.y - 30);
    await page.waitForTimeout(250);
    await page.mouse.click(f.x + f.width / 4, f.y + f.height / 2);
    await expect.poll(async () => (await fresh()).length).toBe(1);
    const first = (await fresh())[0];
    await page.keyboard.press('Escape');
    expect(first.slotId).toBeUndefined();
    await expect.poll(() => stageCell(page, col).then((s) => s[0].ids)).toEqual(['u8-konzept', 'u8-entwurf', 'u8-termin', first.id]);
    // N beside a chosen card in Do: the new card starts in Plan too, at its end
    await cardOf(page, 'u8-bauen').click({ position: { x: 12, y: 8 } });
    await page.keyboard.press('Escape');
    await page.keyboard.press('n');
    await expect.poll(async () => (await fresh()).length).toBe(2);
    const second = (await fresh()).find((i) => i.id !== first.id)!;
    await page.keyboard.press('Escape');
    expect(second.slotId).toBeUndefined();
    await expect.poll(() => stageCell(page, col).then((s) => s[0].ids)).toEqual(['u8-konzept', 'u8-entwurf', 'u8-termin', first.id, second.id]);
  });
});

test.describe('r13-u8 · Projekt im Board, iPad 820 (Touch)', { tag: ['@ipad', '@board', '@faecher'] }, () => {
  test('Pfeil antippen: 44-px-Fläche, „Plan“ → „Do“ mit Toast; der Haken in „Done“ öffnet wieder', async ({ page }) => {
    const col = await projectBoard(page);
    const arrow = control(page, 'u8-konzept');
    const a = await boxOf(arrow);
    expect(Math.min(a.width, a.height)).toBeGreaterThanOrEqual(44);
    await arrow.tap();
    await expect(toast(page)).toContainText('Nach „Do“');
    await expect.poll(() => stageOf(page, col, 'u8-konzept')).toBe('Do');
    await control(page, 'u8-fertig').tap();
    await expect(toast(page)).toContainText('Wieder offen');
    await expect.poll(() => stageOf(page, col, 'u8-fertig')).toBe('Do');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// The rest of the package (requirements 1 and 6 to 11)
// ---------------------------------------------------------------------------------------------------------------------------

const W39 = '2026-W39';
const W40 = '2026-W40';

test.describe('r13-u8 · Projekt, Rest: Art, holen, Done eingeklappt, Tasten, Kalender, Details (Maus 1440)', { tag: ['@desktop', '@board', '@faecher'] }, () => {
  test('Art „Projekt“ im Fächer-Fenster legt „Plan · Do · Done“ an; Stufen umbenennen, die letzte heißt erledigt; Rückgängig', async ({ page }) => {
    await gotoReady(page, '/?seed=42&cols=2&perCell=2');
    const columns = (await readStore<StoredColumn>(page, 'columns')).sort((a, b) => a.order - b.order);
    const second = columns[1];
    // r13-gk3 (SPEZ N187 §3.3, L-78): „Spalten bearbeiten“ is a row of the menu „Ansicht“, „Fertig“ ends it (before: „Bearbeiten“)
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    // r13-fk1 (FK1-E1, FK1-E2): the half „Fächer“ and its window (before: „Fächer und Kategorien“)
    await page.locator(SCENE).getByRole('button', { name: `Fächer von „${second.name}“ bearbeiten`, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /^Fächer · / });
    const kinds = dialog.getByRole('radio');
    // r13-g22 (G22-E1): „Heute“ at the end
    expect(await kinds.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Eigene', 'Projekt', 'Wochentage', 'Heute']);
    await dialog.getByRole('radio', { name: 'Projekt' }).click();
    await expect(toast(page)).toContainText('Fächer: Projekt');
    await expect.poll(async () => (await readStore<StoredColumn>(page, 'columns')).find((c) => c.id === second.id)?.slotMode).toBe('stages');
    const stored = (await readStore<StoredColumn>(page, 'columns')).find((c) => c.id === second.id)!;
    expect(stored.slots?.map((s) => s.label)).toEqual(['Plan', 'Do', 'Done']);
    await expect(dialog.getByText('erledigt', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Stufe „Done“ entfernen' })).toBeDisabled();
    await dialog.screenshot({ path: test.info().outputPath('u8-fenster-projekt.png') });
    // rename „Do“ → „Bau“: the board's frame and the arrow say so
    const name = dialog.getByRole('textbox', { name: 'Name der Stufe „Do“' });
    await name.fill('Bau');
    await name.press('Enter');
    await expect(toast(page)).toContainText('Stufe umbenannt: Bau');
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await spaltenBearbeitenUmschalten(page);
    const frames = page.locator(`${SCENE} [data-boardweek="${W41}"] [data-slotframe^="${W41}/${second.id}/"]`);
    await expect.poll(async () => frames.evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()))).toEqual(['Plan', 'Bau', 'Done']);
    // the cards of that column stand in „Plan“ now, their arrow leads into „Bau“
    await expect.poll(() => page.locator(`${SCENE} [data-boardweek="${W41}"] [data-stagearrow="1"][aria-label="Weiter nach „Bau“"]`).count()).toBeGreaterThan(0);
  });

  test('„holen“: „2 offen aus früheren Wochen · holen“ bringt beide ans Ende ihrer Stufe, ein Rückgängig; Termin und Erledigtes bleiben', async ({ page }) => {
    const col = await projectBoard(page, (b) => [
      { ...b, id: 'u8-alt39', title: 'Alt 39', week: W39, sortKey: 'a0' },
      { ...b, id: 'u8-alt40', title: 'Alt 40', week: W40, sortKey: 'a0', slotId: 'st-do' },
      { ...b, id: 'u8-fertig40', title: 'Fertig 40', week: W40, sortKey: 'a1', doneAt: T },
      { ...b, id: 'u8-termin40', title: 'Termin 40', week: W40, sortKey: 'a2', kind: 'event' },
    ]);
    const line = page.locator(`${SCENE} [data-stagecarry="${col}"]`);
    await expect(line).toHaveCount(1);
    await expect(line).toContainText('2 offen aus früheren Wochen · holen');
    // the line stands above the stages, inside the current week's cell
    const frames = await stageCell(page, col);
    const l = await boxOf(line);
    expect(l.y + l.height).toBeLessThanOrEqual(frames[0].box.y + 0.5);
    await line.screenshot({ path: test.info().outputPath('u8-holen.png') });
    await line.getByRole('button', { name: '2 offen aus früheren Wochen holen' }).click();
    await expect(toast(page)).toContainText('2 aus früheren Wochen geholt');
    await expect.poll(() => stageCell(page, col).then((f) => [f[0].ids.slice(-1), f[1].ids.slice(-1)])).toEqual([['u8-alt39'], ['u8-alt40']]);
    await expect(line).toHaveCount(0);
    expect((await storedItem(page, 'u8-alt39'))?.week).toBe(W41);
    expect((await storedItem(page, 'u8-alt40'))?.slotId).toBe('st-do');
    expect((await storedItem(page, 'u8-fertig40'))?.week).toBe(W40);
    expect((await storedItem(page, 'u8-termin40'))?.week).toBe(W40);
    expect((await readStore<StoredItem>(page, 'items')).filter((i) => i.title.startsWith('Alt ')).length, 'moved, never copied').toBe(2);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => (await storedItem(page, 'u8-alt39'))?.week).toBe(W39);
    await expect(line).toContainText('2 offen aus früheren Wochen');
  });

  test('„Done“ ist in vergangenen Wochen eingeklappt („✓ Done · 2“), ein Tipp klappt auf; in der aktuellen Woche offen', async ({ page }) => {
    const col = await projectBoard(page, (b) => [
      { ...b, id: 'u8-d1', title: 'Erledigt eins', week: W40, sortKey: 'a0', doneAt: T },
      { ...b, id: 'u8-d2', title: 'Erledigt zwei', week: W40, sortKey: 'a1', doneAt: T },
      { ...b, id: 'u8-o1', title: 'Offen 40', week: W40, sortKey: 'a2', slotId: 'st-do' },
    ]);
    const row = page.locator(`${SCENE} [data-boardweek="${W40}"]`);
    await row.scrollIntoViewIfNeeded();
    const fold = page.locator(`${SCENE} [data-stagefold="${W40}/${col}"]`);
    await expect(fold).toHaveText('✓ Done · 2');
    await expect(page.locator(`${SCENE} [data-itemid="u8-d1"][data-inline="1"]`)).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-itemid="u8-o1"][data-inline="1"]`)).toHaveCount(1);
    // the current week: Done open, its card shown
    await expect(cardOf(page, 'u8-fertig')).toHaveCount(1);
    await expect(page.locator(`${SCENE} [data-stagefold="${W41}/${col}"]`)).toHaveCount(0);
    await row.screenshot({ path: test.info().outputPath('u8-done-eingeklappt.png') });
    await fold.click();
    await expect(fold).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-itemid="u8-d1"][data-inline="1"]`)).toHaveCount(1);
    await expect(page.locator(`${SCENE} [data-itemid="u8-d2"][data-inline="1"]`)).toHaveCount(1);
  });

  test('R13-U8-B6: D auf dem gewählten Kasterl einer vergangenen Woche klappt „Done“ auf – es bleibt sichtbar am Ende von „Done“, der Fokus bleibt an ihm', async ({ page }) => {
    const col = await projectBoard(page, (b) => [
      { ...b, id: 'u8-d1', title: 'Erledigt eins', week: W40, sortKey: 'a0', doneAt: T },
      { ...b, id: 'u8-o1', title: 'Offen 40', week: W40, sortKey: 'a1', slotId: 'st-do' },
    ]);
    const row = page.locator(`${SCENE} [data-boardweek="${W40}"]`);
    await row.scrollIntoViewIfNeeded();
    const fold = page.locator(`${SCENE} [data-stagefold="${W40}/${col}"]`);
    await expect(fold).toHaveText('✓ Done · 1');
    const card = page.locator(`${SCENE} [data-itemid="u8-o1"][data-inline="1"]`);
    await card.click({ position: { x: 12, y: 8 } });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Stufe: Do', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('d');
    await expect.poll(async () => (await storedItem(page, 'u8-o1'))?.doneAt ?? 0).toBeGreaterThan(0);
    await expect(fold, 'the chosen card opened its „Done“').toHaveCount(0);
    await expect(card).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-itemid') ?? '')).toBe('u8-o1');
    await expect(page.getByRole('button', { name: 'Stufe: Done', exact: true }), 'the details stay with it').toHaveAttribute('aria-pressed', 'true');
    // at the end of „Done“ once its spring has landed: after the card that was done before (below it, or beside it in a sub-column)
    await settled(page, 'u8-o1');
    const [d1, o1] = [await boxOf(page.locator(`${SCENE} [data-itemid="u8-d1"][data-inline="1"]`)), await boxOf(card)];
    expect(o1.y > d1.y + 1 || (Math.abs(o1.y - d1.y) <= 1 && o1.x > d1.x), `after „Erledigt eins“ ${JSON.stringify({ d1, o1 })}`).toBe(true);
  });

  test('R13-U8-B6: „Erledigt“ in den Details eines gewählten Kasterls einer vergangenen Woche klappt „Done“ auf, das Kasterl bleibt sichtbar', async ({ page }) => {
    const col = await projectBoard(page, (b) => [
      { ...b, id: 'u8-d1', title: 'Erledigt eins', week: W40, sortKey: 'a0', doneAt: T },
      { ...b, id: 'u8-o1', title: 'Offen 40', week: W40, sortKey: 'a1' },
    ]);
    await page.locator(`${SCENE} [data-boardweek="${W40}"]`).scrollIntoViewIfNeeded();
    const fold = page.locator(`${SCENE} [data-stagefold="${W40}/${col}"]`);
    await expect(fold).toHaveText('✓ Done · 1');
    const card = page.locator(`${SCENE} [data-itemid="u8-o1"][data-inline="1"]`);
    await card.click({ position: { x: 12, y: 8 } });
    await page.keyboard.press('Escape');
    // the details' check: the store change of the chosen card opens the fold (the selection's subscription in Board)
    await detailsDoneBox(page).click();
    await expect.poll(async () => (await storedItem(page, 'u8-o1'))?.doneAt ?? 0).toBeGreaterThan(0);
    await expect(fold).toHaveCount(0);
    await expect(card).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Stufe: Done', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('R13-U8-B4: eine Routine mit Punkten – W in „Do“ hakt den heutigen Punkt ab (die Woche bleibt offen, das Kasterl in „Do“); Ziehen auf „Done“ landet in „Do“', async ({ page }) => {
    const col = await projectBoard(page);
    // Mo and Fr, today Friday 9 Oct 2026: its week item in this week's project cell, in „Plan“
    await writeStore(page, 'recurrences', [{ id: 'u8r', seriesId: 'u8r', title: 'Laufen', columnId: col, unit: 'week', every: 1, from: '2026-09-14', weekdays: [1, 5], counts: true, createdAt: 1, updatedAt: 1 }]);
    await gotoReady(page, '/');
    const id = `u8r~${W41}`;
    await expect(cardOf(page, id)).toHaveCount(1);
    await expect.poll(() => stageOf(page, col, id)).toBe('Plan');
    await cardOf(page, id).focus();
    await page.keyboard.press('w');
    await expect(toast(page), 'a stage is the card’s progress, no rule change').toContainText('Nach „Do“');
    await expect.poll(() => stageOf(page, col, id)).toBe('Do');
    await cardOf(page, id).focus();
    await page.keyboard.press('w');
    await expect.poll(async () => (await readStore<{ seriesId: string; key: string; doneAt?: number }>(page, 'recurrence_days')).some((d) => d.seriesId === 'u8r' && d.key === '2026-10-09' && !!d.doneAt)).toBe(true);
    expect((await storedItem(page, id))?.doneAt, 'Monday is open – the week too').toBeUndefined();
    expect(await stageOf(page, col, id)).toBe('Do');
    // pulled onto „Done“: the last stage is closed to it – it lands in „Do“, open
    const from = await gripOf(page, id);
    const frames = await stageCell(page, col);
    await mousePull(page, from, center(frames[2].box));
    await settled(page, id);
    expect(await stageOf(page, col, id)).toBe('Do');
    expect((await storedItem(page, id))?.doneAt).toBeUndefined();
  });

  test('Tasten: W schiebt eine Stufe weiter (nur in Projekt-Spalten), D springt nach „Done“; Tastenhilfe nennt W', async ({ page }) => {
    const col = await projectBoard(page);
    await cardOf(page, 'u8-konzept').focus();
    await page.keyboard.press('w');
    await expect(toast(page)).toContainText('Nach „Do“');
    await expect.poll(() => stageOf(page, col, 'u8-konzept')).toBe('Do');
    await cardOf(page, 'u8-konzept').focus();
    await page.keyboard.press('w');
    await expect(toast(page)).toContainText('Nach „Done“');
    await expect.poll(() => stageOf(page, col, 'u8-konzept')).toBe('Done');
    // D on a card of Plan: straight into Done
    await cardOf(page, 'u8-entwurf').focus();
    await page.keyboard.press('d');
    await expect.poll(() => stageOf(page, col, 'u8-entwurf')).toBe('Done');
    // W in a column without stages: only a quiet word
    const otherId = (await readStore<StoredItem>(page, 'items')).find((i) => i.columnId !== col && i.week === W41 && !i.doneAt)!.id;
    await cardOf(page, otherId).focus();
    await page.keyboard.press('w');
    await expect(page.getByRole('alert').filter({ hasText: 'W schiebt nur in Projekt-Spalten weiter' })).toBeVisible();
    // the shortcuts dialog names W
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Tastenkürzel' }).click();
    await expect(page.getByRole('dialog', { name: 'Tastenkürzel' }).getByText('Eine Stufe weiter (Projekt-Spalten)')).toBeVisible();
  });

  test('Kalender-Block mit Pfeil: Antippen = nächste Stufe mit Toast; Details zeigen „Stufe“ ohne „Allgemein“', async ({ page }) => {
    const col = await projectBoard(page, (b) => [{ ...b, id: 'u8-zeit', title: 'Mit Zeit', week: W41, sortKey: 'a5', date: '2026-10-09', start: '10:00', end: '11:00' }]);
    await gotoReady(page, '/calendar');
    const arrow = page.locator(`${SCENE} [data-checkfor="u8-zeit"]`).first();
    await expect(arrow).toHaveAttribute('data-stagearrow', '1');
    await expect(arrow).toHaveAttribute('aria-label', 'Weiter nach „Do“');
    await arrow.click();
    await expect(toast(page)).toContainText('Nach „Do“');
    await expect.poll(async () => (await storedItem(page, 'u8-zeit'))?.slotId).toBe('st-do');
    await expect(page.locator(`${SCENE} [data-checkfor="u8-zeit"]`).first()).toHaveAttribute('aria-label', 'Weiter nach „Done“');
    // the details of a project card: „Stufe“ with its stages only
    await gotoReady(page, '/');
    await cardOf(page, 'u8-bauen').click({ position: { x: 12, y: 8 } });
    await page.keyboard.press('Escape');
    const stageChip = page.getByRole('button', { name: 'Stufe: Done' });
    await expect(stageChip).toBeVisible();
    await expect(page.getByRole('button', { name: 'Fach: Allgemein' })).toHaveCount(0);
    await stageChip.click();
    await expect.poll(() => stageOf(page, col, 'u8-bauen')).toBe('Done');
    expect((await storedItem(page, 'u8-bauen'))?.doneAt).toBeGreaterThan(0);
  });

  test('Render-Probe: ein Pfeil rendert nur das Kasterl, das weiterrückt, und die Zeile (Gegenfall: der Drop rendert das Board)', async ({ page }) => {
    const names = ['Board', 'WeekRowImpl', 'CardImpl', 'CellBackgroundImpl', 'AddFieldImpl', 'SlotFrameImpl', 'CardCheckboxImpl'];
    await installRenderCounter(page, names);
    await projectBoard(page);
    await settled(page, 'u8-konzept');
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);
    await control(page, 'u8-konzept').click();
    await expect(toast(page)).toContainText('Nach „Do“');
    await page.waitForTimeout(600);
    const counts = await readRenderCount(page);
    // the moved card's checkbox renders (its next stage), no other card's does (their primitives stay)
    expect(counts.CardCheckboxImpl, `checkbox renders ${JSON.stringify(counts)}`).toBeLessThanOrEqual(2);
    expect(counts.CardCheckboxImpl).toBeGreaterThan(0);
    expect(counts.SlotFrameImpl, 'frames follow the geometry, no render').toBe(0);
  });
});

test.describe('r13-u8 · Projekt am Handy, Touch 390', { tag: ['@mobile', '@faecher', '@handy'] }, () => {
  test('Abschnitte mit Stufen ohne „Allgemein“; der Pfeil schiebt weiter', async ({ page }) => {
    const col = await projectBoard(page);
    const frameSel = `${SCENE} [data-mpage="${W41}"] [data-mslotframe^="${W41}/${col}/"]`;
    await page.locator(frameSel).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    expect(await page.locator(frameSel).evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()))).toEqual(['Plan', 'Do', 'Done']);
    const arrow = page.locator(`${SCENE} [data-mpage="${W41}"] [data-checkfor="u8-konzept"]`);
    await expect(arrow).toHaveAttribute('data-stagearrow', '1');
    const a = await boxOf(arrow);
    expect(Math.min(a.width, a.height)).toBeGreaterThanOrEqual(44);
    await page.locator(frameSel).first().screenshot({ path: test.info().outputPath('u8-handy-plan.png') });
    await arrow.tap();
    await expect(page.getByRole('alert')).toContainText('Nach „Do“');
    await expect.poll(async () => (await storedItem(page, 'u8-konzept'))?.slotId).toBe('st-do');
  });

  test('R13-U8-B5: ein Termin, über „Done“ gezogen, öffnet die Lücke in „Do“ und landet dort – „Done“ bleibt gleich hoch', async ({ page }) => {
    const col = await projectBoard(page);
    const frameSel = `${SCENE} [data-mpage="${W41}"] [data-mslotframe^="${W41}/${col}/"]`;
    await page.locator(frameSel).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const heights = () => page.locator(frameSel).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    const rest = await heights();
    // where the finger holds the appointment (a touch card carries no id: its label begins with the title) – its body's left part
    // (r14-ks, E22, L-78: no grip any more; before the middle of its 44-px grip)
    const grip = await page.evaluate(
      ({ scene, week }) => {
        for (const card of document.querySelectorAll(`${scene} [data-mpage="${week}"] [role="button"][aria-label]`)) {
          const label = card.getAttribute('aria-label') ?? '';
          if (label !== 'Termin' && !label.startsWith('Termin,')) continue;
          if (!card.querySelector('[data-cardtitle]')) continue;
          const r = card.getBoundingClientRect();
          return { x: r.left + 40, y: r.top + r.height / 2 };
        }
        return null;
      },
      { scene: SCENE, week: W41 },
    );
    expect(grip, 'the appointment’s card').not.toBeNull();
    const done = await boxOf(page.locator(frameSel).nth(2));
    const to = { x: done.x + done.width / 2, y: done.y + done.height / 2 };
    let during: number[] = [];
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: grip!.x, y: grip!.y, id: 1 }] });
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      for (let i = 1; i <= 30; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: grip!.x + ((to.x - grip!.x) * i) / 30, y: grip!.y + ((to.y - grip!.y) * i) / 30, id: 1 }] });
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(500);
      during = await heights();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    expect(Math.abs(during[2] - rest[2]), `„Done“ opens no gap (${JSON.stringify({ rest, during })})`).toBeLessThanOrEqual(2);
    expect(during[1] - rest[1], 'the gap is in „Do“').toBeGreaterThan(20);
    await expect.poll(async () => (await storedItem(page, 'u8-termin'))?.slotId).toBe('st-do');
    expect((await storedItem(page, 'u8-termin'))?.doneAt).toBeUndefined();
  });

  // R13-U8-B5 (U8 requirements 6 and 7 „auch am Handy“): the board's line „holen“ and its folded „Done“ on the phone pages
  test('R13-U8-B5: „holen“ über den Stufen (44 px), in der Vorwoche „✓ Done · 2“ als 44-px-Zeile – Ziel beim Ziehen, ein Tipp klappt auf', async ({ page }) => {
    const col = await projectBoard(page, (b) => [
      { ...b, id: 'u8-alt39', title: 'Alt 39', week: W39, sortKey: 'a0' },
      { ...b, id: 'u8-alt40', title: 'Alt 40', week: W40, sortKey: 'a0', slotId: 'st-do' },
      { ...b, id: 'u8-d1', title: 'Erledigt eins', week: W40, sortKey: 'a1', doneAt: T },
      { ...b, id: 'u8-d2', title: 'Erledigt zwei', week: W40, sortKey: 'a2', doneAt: T },
    ]);
    const pageOf = (w: string) => `${SCENE} [data-mpage="${w}"]`;
    const frames = (w: string) => page.locator(`${pageOf(w)} [data-mslotframe^="${w}/${col}/"]`);
    const labels = (w: string) => page.locator(`${pageOf(w)} [role="button"][aria-label]`).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    await frames(W41).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    // the current week: the line between the head and „Plan“, its „holen“ a 44-px target
    const line = page.locator(`${pageOf(W41)} [data-stagecarry="${col}"]`);
    await expect(line).toContainText('2 offen aus früheren Wochen · holen');
    const l = await boxOf(line);
    const plan = await boxOf(frames(W41).first());
    expect(l.y + l.height, 'the line above „Plan“').toBeLessThanOrEqual(plan.y + 0.5);
    expect(plan.y - (l.y + l.height), 'and right above it').toBeLessThanOrEqual(1);
    const fetch = line.getByRole('button', { name: '2 offen aus früheren Wochen holen' });
    const fb = await boxOf(fetch);
    expect(Math.min(fb.width, fb.height), '„holen“: a 44-px target').toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: test.info().outputPath('u8-handy-holen.png') });
    // „Done“ closes the panel, its hollow ends 4 px below its last card like every frame (the panel's bottom padding is not part of it)
    const doneNow = await boxOf(frames(W41).nth(2));
    const fertig = await boxOf(page.locator(`${pageOf(W41)} [role="button"][aria-label^="Fertig"]`).first());
    expect(Math.abs(doneNow.y + doneNow.height - (fertig.y + fertig.height + 4)), `„Done“ ${JSON.stringify(doneNow)} around „Fertig“ ${JSON.stringify(fertig)}`).toBeLessThanOrEqual(1);
    // the week before: „Done“ folded into one 44-px row, its done tasks not laid out
    await page.getByRole('button', { name: 'Vorwoche' }).tap();
    const fold = page.locator(`${pageOf(W40)} [data-stagefold="${W40}/${col}"]`);
    await expect(fold).toHaveText('✓ Done · 2');
    await fold.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const f = await boxOf(fold);
    expect(f.height, 'a 44-px row at the touch').toBeCloseTo(44, 0);
    const doneFrame = await boxOf(page.locator(`${pageOf(W40)} [data-mslotframe="${W40}/${col}/st-done"]`));
    expect(Math.abs(doneFrame.y - f.y) <= 1 && Math.abs(doneFrame.height - f.height) <= 1, `the face covers its row (${JSON.stringify({ f, doneFrame })})`).toBe(true);
    expect((await labels(W40)).filter((t) => t.startsWith('Erledigt ')), 'folded: no done card laid out').toEqual([]);
    await page.screenshot({ path: test.info().outputPath('u8-handy-done-eingeklappt.png') });
    // dragged onto the folded row an open card lands in „Done“ (done), the row stays folded and counts it
    // r14-ks (E22, L-78): held at the card's body (its left part) – no grip any more
    const grip = await page.evaluate(
      ({ sel }) => {
        for (const card of document.querySelectorAll(`${sel} [role="button"][aria-label]`)) {
          if (!(card.getAttribute('aria-label') ?? '').startsWith('Alt 40')) continue;
          if (!card.querySelector('[data-cardtitle]')) continue;
          const r = card.getBoundingClientRect();
          return { x: r.left + 40, y: r.top + r.height / 2 };
        }
        return null;
      },
      { sel: pageOf(W40) },
    );
    expect(grip, 'the card „Alt 40“').not.toBeNull();
    const cdp = await page.context().newCDPSession(page);
    try {
      const move = async (a: Point, b: Point, steps: number) => {
        for (let i = 1; i <= steps; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps, id: 1 }] });
          await page.waitForTimeout(16);
        }
      };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: grip!.x, y: grip!.y, id: 1 }] });
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      const first = center({ x: f.x, y: f.y, w: f.width, h: f.height });
      await move(grip!, first, 30);
      await page.waitForTimeout(400);
      // the source closed on the way (its gap left „Do“): on to where the row stands now – one look, as a hand does it
      const now = await boxOf(fold);
      await move(first, center({ x: now.x, y: now.y, w: now.width, h: now.height }), 10);
      await page.waitForTimeout(400);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await expect.poll(async () => (await storedItem(page, 'u8-alt40'))?.doneAt).toBeGreaterThan(0);
    await expect(fold).toHaveText('✓ Done · 3');
    // back in the current week one card is left to fetch; „holen“ brings it, one undo entry
    await page.getByRole('button', { name: 'Folgewoche' }).tap();
    await expect(line).toContainText('1 offen aus KW 39 · holen');
    await line.getByRole('button', { name: '1 offen aus KW 39 holen' }).tap();
    await expect(page.getByRole('alert')).toContainText('1 aus KW 39 geholt');
    await expect(line).toHaveCount(0);
    expect((await storedItem(page, 'u8-alt39'))?.week).toBe(W41);
    // the frames move up by the line: „Plan“ starts right below the head again
    await expect.poll(async () => (await boxOf(frames(W41).first())).y).toBeLessThan(plan.y - 30);
    // the week before: a tap opens „Done“ – its three done cards are laid out, the face is gone
    await page.getByRole('button', { name: 'Vorwoche' }).tap();
    await fold.tap();
    await expect(fold).toHaveCount(0);
    await expect.poll(async () => (await labels(W40)).filter((t) => t.startsWith('Erledigt ') || t.startsWith('Alt 40')).length).toBe(3);
  });
});
