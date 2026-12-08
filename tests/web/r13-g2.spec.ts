// Paket r13-g2 – Wechsel zwischen den Fächer-Arten (Auftrag runde13-gestaltung, Paket G2; Robin N091 V400: „wenn eigene gewählt dann
// auf projekt wochentage das verhält sich noch komisch. ganzes menü reviewen überdenken überarbeiten.“). Geprüft im Browser:
// - Maus 1440 × 900, Board-Fenster: die 12 Wechsel von {keine Fächer, Eigene, Wochentage, Projekt} zu jeder anderen, je ohne und mit
//   Elementen. Nach jedem Wechsel zeigt das Fenster genau die gespeicherte Art, auch nach Schließen und Wiederöffnen (G2-E1); das Board
//   zeigt die gespeicherten Fächer; jede Frage liegt ganz im sichtbaren Teil des Fensters, die Frage eines Wechsels direkt unter den
//   Karten, ohne dass die Liste scrollt (G2-E2); kein Element, kein Datum, keine Zeit geht verloren; Rückgängig stellt Fächer, Art und
//   den Ort jedes Elements her.
// - Fokus nach der Wahl (G2-E1): „Eigene“ im Namensfeld, „Wochentage“ auf „Mo“, „Projekt“ auf dem Namen der ersten Stufe; die
//   angefragte Karte trägt die Marke, „Abbrechen“ gibt ihr den Fokus zurück (G2-E2); das letzte Fach entfernen (G2-E3).
// - Handy 390 × 844, Touch, Spalten-Manager: Eigene → Wochentage, Eigene → Projekt, Wochentage → Eigene, Projekt → Wochentage.

import type { Locator, Page } from '@playwright/test';

import { fertigKnopf, spaltenBearbeitenUmschalten } from './ansicht';
import { expect, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41'; // Mo 5 … So 11 Oct 2026, today Fr 9
const WED = '2026-10-07';
const COLUMN = 'Sport';

type Start = 'none' | 'free' | 'weekdays' | 'stages';
type Target = 'free' | 'weekdays' | 'stages' | 'none';
const TITLE: Record<Exclude<Target, 'none'>, string> = { free: 'Eigene', weekdays: 'Wochentage', stages: 'Projekt' };

interface StoredColumn {
  id: string;
  name: string;
  slots?: { id: string; label: string; weekday?: number }[];
  slotMode?: string;
}
interface StoredItem {
  id: string;
  columnId: string;
  week: string;
  title: string;
  date?: string;
  start?: string;
  end?: string;
  slotId?: string;
  doneAt?: number;
  sortKey: string;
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

async function writeStore(page: Page, store: string, put: object[], remove: string[] = []): Promise<void> {
  await page.evaluate(
    ({ name, rows, gone }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          for (const r of rows) tx.objectStore(name).put(r);
          for (const id of gone) tx.objectStore(name).delete(id);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, rows: put, gone: remove },
  );
}

const START_SLOTS: Record<Exclude<Start, 'none'>, Pick<StoredColumn, 'slots' | 'slotMode'>> = {
  free: { slots: [{ id: 'e-uni', label: 'Uni' }, { id: 'e-arb', label: 'Arbeit' }] },
  weekdays: { slots: ['Mo', 'Di', 'Mi', 'Do', 'Fr'].map((label, i) => ({ id: `wd-${i + 1}`, label, weekday: i + 1 })), slotMode: 'weekdays' },
  stages: { slots: [{ id: 's-plan', label: 'Plan' }, { id: 's-do', label: 'Do' }, { id: 's-done', label: 'Done' }], slotMode: 'stages' },
};

/**
 * Sport as `start`: with cards – three of W41 placed for the kind (one undated, one on Wednesday 09:00–10:00, one done) beside the
 * column's seeded cards of other weeks –, or without any card. The app reloaded at `url`.
 */
async function setUp(page: Page, start: Start, withCards: boolean, url: string): Promise<string> {
  await gotoReady(page, '/');
  const col = (await readStore<StoredColumn>(page, 'columns')).find((c) => c.name === COLUMN)!;
  const items = await readStore<StoredItem>(page, 'items');
  const own = items.filter((i) => i.columnId === col.id);
  const { slots: _s, slotMode: _m, ...plain } = col;
  await writeStore(page, 'columns', [start === 'none' ? plain : { ...plain, ...START_SLOTS[start] }]);
  if (!withCards) {
    await writeStore(page, 'items', [], own.map((i) => i.id));
  } else {
    const pick = [...own.filter((i) => i.week === W41), ...items.filter((i) => i.week === W41 && i.columnId !== col.id)].slice(0, 3);
    const [a, b, c] = pick.map((i) => {
      const { date: _d, start: _st, end: _e, slotId: _sl, doneAt: _dn, ...rest } = i;
      return { ...rest, columnId: col.id } as StoredItem;
    });
    Object.assign(b, { date: WED, start: '09:00', end: '10:00' });
    c.doneAt = Date.UTC(2026, 9, 8);
    if (start === 'free') {
      a.slotId = 'e-uni';
      b.slotId = 'e-arb';
    }
    if (start === 'stages') a.slotId = 's-do';
    await writeStore(page, 'items', [a, b, c]);
  }
  await gotoReady(page, url);
  return col.id;
}

const columnOf = async (page: Page, id: string) => (await readStore<StoredColumn>(page, 'columns')).find((c) => c.id === id)!;
/** Compartments and kind of the column (undo writes a new updatedAt). */
const slotsOfColumn = async (page: Page, id: string) => {
  const { slots, slotMode } = await columnOf(page, id);
  return { slots: slots ?? null, slotMode: slotMode ?? null };
};
/** Where every card of the column stands and what it carries (compared before and after a change and its undo). */
async function cardsOf(page: Page, id: string) {
  const items = (await readStore<StoredItem>(page, 'items')).filter((i) => i.columnId === id).sort((a, b) => a.id.localeCompare(b.id));
  return items.map((i) => ({ id: i.id, week: i.week, date: i.date ?? null, start: i.start ?? null, end: i.end ?? null, doneAt: i.doneAt ?? null, slotId: i.slotId ?? null, sortKey: i.sortKey }));
}
/** The fields a change of the kind never touches (G2 rough criterion c: no card, date or time lost). */
const kept = (cards: Awaited<ReturnType<typeof cardsOf>>) => cards.map(({ id, week, date, start, end, doneAt }) => ({ id, week, date, start, end, doneAt }));

/** The kind the column holds: its slotMode, „free“ with compartments and without one, null without compartments. */
const storedKind = (c: StoredColumn): Target => (!c.slots?.length ? 'none' : ((c.slotMode as Target | undefined) ?? 'free'));

/** What the editor shows: the checked card (none = no card), the card asked about, the hint for no compartments. */
async function shown(scope: Locator): Promise<{ checked: Target; asked: string | null; hint: boolean }> {
  return scope.evaluate((root) => {
    const radios = [...root.querySelectorAll<HTMLElement>('[role="radio"]')];
    const on = radios.find((r) => r.getAttribute('aria-checked') === 'true');
    const kind = (label: string | null | undefined) => (label === 'Projekt' ? 'stages' : label === 'Wochentage' ? 'weekdays' : label === 'Eigene' ? 'free' : 'none');
    const asked = radios.find((r) => r.dataset.slotkindasked === '1')?.getAttribute('aria-label') ?? null;
    const hint = [...root.querySelectorAll('div[dir]')].some((d) => /^Noch keine Fächer\. Wähle, wie diese Spalte ihre Elemente ordnet\.$/.test(d.textContent ?? ''));
    return { checked: kind(on?.getAttribute('aria-label')) as Target, asked, hint };
  });
}

/**
 * The open question (role alert with „?“) and where it stands: whole inside every scrolling box around it and the window; `under` –
 * px between the bottom of the cards and its top.
 */
async function questionPlace(scope: Locator) {
  return scope.evaluate((root) => {
    const q = [...root.querySelectorAll<HTMLElement>('[role="alert"]')].find((el) => /\?/.test(el.textContent ?? ''));
    if (!q) return null;
    const r = q.getBoundingClientRect();
    let clip = { top: 0, bottom: innerHeight };
    for (let n = q.parentElement; n; n = n.parentElement) {
      if (/(auto|scroll|hidden)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) {
        const b = n.getBoundingClientRect();
        clip = { top: Math.max(clip.top, b.top), bottom: Math.min(clip.bottom, b.bottom) };
      }
    }
    const group = root.querySelector('[role="radiogroup"]')!.getBoundingClientRect();
    return { text: (q.textContent ?? '').replace(/Abbrechen.*$/, ''), whole: r.top >= clip.top - 1 && r.bottom <= clip.bottom + 1, under: Math.round(r.top - group.bottom) };
  });
}

/** The scroll position of the window's list (the dialog's scrolling body). */
const listScroll = (dialog: Locator) =>
  dialog.evaluate((el) => {
    for (const n of el.querySelectorAll<HTMLElement>('*')) if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) return n.scrollTop;
    return 0;
  });

const toast = (page: Page) => page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Rückgängig' }) });
// r13-gk3 (SPEZ N187 §3.3): on through the menu „Ansicht“, off with „Fertig“ – `editButton` is „Fertig“ (only while the mode runs)
const editButton = (page: Page) => fertigKnopf(page);
// r13-fk1 (FK1-E1, FK1-E2): the half „Fächer“ and its window „Fächer · <Spalte>“ (until r13-fk1 „Fächer und Kategorien“ for both)
const slotsButton = (page: Page) => page.locator(SCENE).getByRole('button', { name: `Fächer von „${COLUMN}“ bearbeiten`, exact: true });
const dialogOf = (page: Page) => page.getByRole('dialog', { name: /^Fächer · / });

async function openWindow(page: Page): Promise<Locator> {
  if ((await editButton(page).count()) === 0) await spaltenBearbeitenUmschalten(page);
  await slotsButton(page).click();
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

const CASES: { start: Start; target: Target }[] = [];
for (const start of ['none', 'free', 'weekdays', 'stages'] as Start[]) for (const target of ['stages', 'weekdays', 'free', 'none'] as Target[]) if (start !== target) CASES.push({ start, target });

test.describe('r13-g2 · Wechsel der Fächer-Arten im Board-Fenster, Maus 1440', { tag: ['@desktop', '@faecher'] }, () => {
  for (const { start, target } of CASES) {
    test(`${start} → ${target}: das Fenster zeigt die gespeicherte Art, auch wiedergeöffnet; Frage sichtbar; Daten bleiben; Rückgängig`, async ({ page }) => {
      for (const withCards of [false, true]) {
        const colId = await setUp(page, start, withCards, '/');
        const before = { column: await slotsOfColumn(page, colId), cards: await cardsOf(page, colId) };
        const dialog = await openWindow(page);
        expect((await shown(dialog)).checked, 'opened: the stored kind').toBe(start);
        const scrolled = await listScroll(dialog);
        if (target === 'none') await dialog.getByRole('button', { name: 'Alle Fächer entfernen' }).click();
        else await dialog.getByRole('radio', { name: TITLE[target] }).click();
        // a column with compartments asks first: the question whole in view; a change of the kind right under the cards, the list
        // where it was, the card asked about marked and the stored one still chosen
        // r13-g10 (R13-G2-B2): the untouched start of a kind (Mo–Fr, Plan · Do · Done) without cards changes without a question
        const untouched = !withCards && (start === 'weekdays' || start === 'stages');
        const asks = start !== 'none' && !(untouched && target !== 'none');
        if (asks) {
          await expect(dialog.getByRole('alert')).toBeVisible();
          const q = await questionPlace(dialog);
          expect(q?.whole, `${withCards ? 'mit' : 'ohne'}: the question whole in view (${q?.text})`).toBe(true);
          if (target !== 'none') {
            expect(q!.under, 'right under the cards').toBeGreaterThanOrEqual(0);
            expect(q!.under, 'right under the cards').toBeLessThanOrEqual(16);
            expect(await listScroll(dialog), 'the list did not scroll').toBe(scrolled);
            expect(q!.text).toMatch(new RegExp(`^Zu „${TITLE[target]}“ wechseln\\? `));
            expect(await shown(dialog)).toMatchObject({ checked: start, asked: TITLE[target] });
            if (withCards) expect(q!.text).toMatch(/Datum und Zeit bleiben\.$/);
          }
          expect(await slotsOfColumn(page, colId), 'nothing stored before the answer').toEqual(before.column);
          await dialog.getByRole('alert').getByRole('button', { name: target === 'none' ? 'Alle entfernen' : 'Wechseln', exact: true }).click();
        }
        await expect.poll(async () => storedKind(await columnOf(page, colId))).toBe(target);
        const after = await columnOf(page, colId);
        if (target !== 'none') expect(after.slots!.length, 'a change never ends without compartments').toBeGreaterThan(0);
        if (target === 'weekdays' && start !== 'free') expect(after.slots!.map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
        // the window shows what is stored – now and after closing and opening it again (0 deviations)
        await expect.poll(async () => (await shown(dialog)).checked).toBe(target);
        expect((await shown(dialog)).hint, 'the hint only without compartments').toBe(target === 'none');
        expect((await shown(dialog)).asked).toBeNull();
        await dialog.getByRole('button', { name: 'Fertig' }).click();
        await expect(dialog).toHaveCount(0);
        await slotsButton(page).click();
        expect(await shown(dialogOf(page)), 'reopened').toMatchObject({ checked: target, hint: target === 'none' });
        await dialogOf(page).getByRole('button', { name: 'Fertig' }).click();
        // the board shows the stored compartments
        await spaltenBearbeitenUmschalten(page);
        await expect
          .poll(async () => page.locator(`${SCENE} [data-slotframe^="${W41}/${colId}/"]`).count(), 'the board: one frame per stored compartment')
          .toBe(after.slots?.length ?? 0);
        // no card, date or time lost
        expect(kept(await cardsOf(page, colId))).toEqual(kept(before.cards));
        // undo (Strg+Z – the toast is gone after its 5 s): compartments, kind and the place of every card as before
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.keyboard.press('Control+z');
        await expect.poll(async () => slotsOfColumn(page, colId)).toEqual(before.column);
        await expect.poll(async () => cardsOf(page, colId)).toEqual(before.cards);
      }
    });
  }
});

test.describe('r13-g2 · Fokus, Marke und das letzte Fach, Maus 1440', { tag: ['@desktop', '@faecher'] }, () => {
  test('G2-E1: nach der Wahl liegt der Fokus auf dem Ersten, das man ändert – Namensfeld, „Mo“, Name der ersten Stufe', async ({ page }) => {
    for (const [target, focus] of [
      ['free', 'Name des Fachs „Neues Fach“'],
      ['weekdays', 'Montag'],
      ['stages', 'Name der Stufe „Plan“'],
    ] as const) {
      await setUp(page, 'none', false, '/');
      const dialog = await openWindow(page);
      await dialog.getByRole('radio', { name: TITLE[target] }).click();
      await expect(toast(page)).toContainText(`Fächer: ${TITLE[target]}`);
      await expect(dialog.getByLabel(focus, { exact: true })).toBeFocused();
      if (target === 'free') await expect(dialog.getByRole('textbox', { name: focus })).toHaveJSProperty('selectionEnd', 'Neues Fach'.length);
    }
  });

  test('G2-E2: „Abbrechen“ – nichts gespeichert, Marke weg, der Fokus zurück auf der angefragten Karte; Bild des Fensters', async ({ page }) => {
    const colId = await setUp(page, 'free', true, '/');
    const before = await columnOf(page, colId);
    const dialog = await openWindow(page);
    await dialog.getByRole('radio', { name: 'Wochentage' }).click();
    const question = dialog.getByRole('alert');
    await expect(question).toContainText(/^Zu „Wochentage“ wechseln\? Die Fächer „Uni“ und „Arbeit“ gehen, neu sind Mo bis Fr\. /);
    await expect(dialog.getByRole('radio', { name: 'Wochentage' })).toHaveAttribute('data-slotkindasked', '1');
    // the dashed accent frame of the card asked about
    expect(await dialog.getByRole('radio', { name: 'Wochentage' }).evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');
    await expect(question.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await dialog.screenshot({ path: test.info().outputPath('g2-fenster-frage.png') });
    await question.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(question).toHaveCount(0);
    await expect(dialog.getByRole('radio', { name: 'Wochentage' })).toBeFocused();
    await expect(dialog.getByRole('radio', { name: 'Wochentage' })).not.toHaveAttribute('data-slotkindasked', '1');
    expect(await dialog.getByRole('radio', { name: 'Wochentage' }).evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('solid');
    expect(await columnOf(page, colId)).toEqual(before);
  });

  test('G2-E3: das letzte Fach – leer sofort weg, mit Elementen fragt es wie „Alle entfernen“; danach keine Art, der Hinweis, der Fokus auf den Karten', async ({ page }) => {
    // the last day switched off, without cards: at once
    let colId = await setUp(page, 'weekdays', false, '/');
    const [mo, ...rest] = (await columnOf(page, colId)).slots!;
    await writeStore(page, 'columns', [{ ...(await columnOf(page, colId)), slots: [mo] }]);
    expect(rest.length).toBe(4);
    await gotoReady(page, '/');
    let dialog = await openWindow(page);
    await dialog.getByRole('button', { name: 'Montag', exact: true }).click();
    await expect(toast(page)).toContainText('Fach „Mo“ entfernt');
    await expect.poll(async () => storedKind(await columnOf(page, colId))).toBe('none');
    expect(await shown(dialog)).toMatchObject({ checked: 'none', hint: true });
    await expect(dialog.getByRole('button', { name: 'Montag', exact: true })).toHaveCount(0);
    // the cards' tab stop is the first card – „Eigene“ since r13-g3 (G3-E3)
    await expect(dialog.getByRole('radio', { name: 'Eigene' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await slotsButton(page).click();
    expect(await shown(dialogOf(page)), 'reopened').toMatchObject({ checked: 'none', hint: true });

    // the X of the last own compartment, with a card in it: asks like „Alle entfernen“, then no kind
    colId = await setUp(page, 'free', true, '/');
    await writeStore(page, 'columns', [{ ...(await columnOf(page, colId)), slots: [{ id: 'e-uni', label: 'Uni' }] }]);
    await gotoReady(page, '/');
    const cardsBefore = await cardsOf(page, colId);
    dialog = await openWindow(page);
    await dialog.getByRole('button', { name: 'Fach „Uni“ entfernen' }).click();
    const question = dialog.getByRole('alert');
    await expect(question).toContainText(/^Das Fach „Uni“ entfernen\? 1 Element kommt nach „Allgemein“, Datum und Zeit bleiben\./);
    await question.getByRole('button', { name: 'Entfernen', exact: true }).click();
    await expect(toast(page)).toContainText('Fach „Uni“ entfernt · 1 Element in „Allgemein“');
    await expect.poll(async () => storedKind(await columnOf(page, colId))).toBe('none');
    expect(await shown(dialog)).toMatchObject({ checked: 'none', hint: true });
    // the cards' tab stop is the first card – „Eigene“ since r13-g3 (G3-E3)
    await expect(dialog.getByRole('radio', { name: 'Eigene' })).toBeFocused();
    expect(kept(await cardsOf(page, colId))).toEqual(kept(cardsBefore));
  });
});

test.describe('r13-g2 · Wechsel im Spalten-Manager am Handy, Touch 390', { tag: ['@mobile', '@faecher', '@handy'] }, () => {
  for (const [start, target] of [
    ['free', 'weekdays'],
    ['free', 'stages'],
    ['weekdays', 'free'],
    ['stages', 'weekdays'],
  ] as const) {
    test(`${start} → ${target}: die Frage unter den Karten ganz sichtbar; danach und wiedergeöffnet die gespeicherte Art; Rückgängig`, async ({ page }) => {
      const colId = await setUp(page, start, true, '/settings');
      const before = { column: await slotsOfColumn(page, colId), cards: await cardsOf(page, colId) };
      // r13-fk1 (FK1-E5): the phone's trigger „Fächer“ opens its sheet (before: one button for both parts under the row)
      const open = page.getByRole('button', { name: `Fächer von „${COLUMN}“ bearbeiten`, exact: true });
      await open.tap();
      const card = page.getByRole('radio', { name: TITLE[target] });
      await card.scrollIntoViewIfNeeded();
      await card.tap();
      const body = page.locator('body');
      await expect(page.getByRole('alert').filter({ hasText: /^Zu „/ })).toBeVisible();
      const q = await questionPlace(body);
      expect(q?.whole, `the question whole in view (${q?.text})`).toBe(true);
      expect(q!.under).toBeGreaterThanOrEqual(0);
      expect(q!.under).toBeLessThanOrEqual(16);
      expect(await shown(body)).toMatchObject({ checked: start, asked: TITLE[target] });
      if (target === 'weekdays') await page.screenshot({ path: test.info().outputPath(`g2-handy-${start}-${target}.png`) });
      const verb = page.getByRole('alert').getByRole('button', { name: 'Wechseln', exact: true });
      const b = await verb.boundingBox();
      expect(Math.min(b!.width, b!.height), 'a 44-px target').toBeGreaterThanOrEqual(44);
      await verb.tap();
      await expect.poll(async () => storedKind(await columnOf(page, colId))).toBe(target);
      expect((await shown(body)).checked).toBe(target);
      expect(kept(await cardsOf(page, colId))).toEqual(kept(before.cards));
      await page.getByRole('button', { name: `Fächer von „${COLUMN}“ schließen`, exact: true }).tap();
      await open.tap();
      expect((await shown(body)).checked, 'reopened').toBe(target);
      await toast(page).getByRole('button', { name: 'Rückgängig' }).tap();
      await expect.poll(async () => slotsOfColumn(page, colId)).toEqual(before.column);
      await expect.poll(async () => cardsOf(page, colId)).toEqual(before.cards);
      expect((await shown(body)).checked, 'undone').toBe(start);
    });
  }
});
