// Paket r13-u7 – Fächer-Art „Wochentage“ (Auftrag runde13-oberflaeche, Paket U7; Robin N061 V334: Wochentage mit eindeutigem
// Datum; FT §2.1, §2.2). Geprüft im Browser, Maus 1440 × 900, dazu das Handy (390 × 844, Touch):
// - Art wählen: das Fächer-Fenster zeigt „Fächer-Arten“ als Karten (Projekt seit U8, Wochentage, Eigene), nichts gewählt; nach
//   „Wochentage“ Mo bis So als Schalter in fester Reihenfolge, ohne Namensfelder; ein Tag legt sein Fach an, die Art wird mit ihm
//   gespeichert. Seit r13-g2 (G2-E1, absichtlich geändert) legt die Wahl selbst Mo bis Fr an, und „Eigene“ ein Fach „Neues Fach“
//   (vorher speicherte die Wahl nichts, bis zum ersten Fach). Im Board steht das Datum der Zeile am Fach („Mi 7.“), heute (Fr 9.)
//   leise stärker; in der nächsten Woche „Mi 14.“.
// - Art wechseln fragt („Zu „Eigene“ wechseln?“ seit r13-g2) und nennt, was mit den Kasterl geschieht; Rückgängig stellt Art und
//   Fächer wieder her. In „Eigene“ bindet ein Name keinen Tag (eine Umbenennung fragt nie, das Datum bleibt).
// - Ziehen: in ein Tagesfach = dieser Tag der Zeilenwoche; nach „Allgemein“ = das Datum geht mit Toast, Rückgängig; in die nächste
//   Woche = derselbe Wochentag. Die Details einer Wochentage-Spalte zeigen keine Fach-Chips (die Tag-Leiste sagt dasselbe).
// - Handy: die Abschnitte tragen dieselben Namen mit Datum; im Spalten-Manager dieselbe Wahl mit 44-px-Schaltern.

import type { Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, gotoReady, mouseDrag, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41'; // the suite's week: Mo 5 … So 11 Oct 2026, today Fr 9
const W42 = '2026-W42';
const WEDNESDAY = '2026-10-07';
const NEXT_WEDNESDAY = '2026-10-14';
// r13-fk1 (FK1-E1, FK1-E2): the half „Fächer“ of the row and its window „Fächer · <Spalte>“ (before: „Fächer und Kategorien“)
const slotsButton = (page: Page, name: string) => page.locator(SCENE).getByRole('button', { name: `Fächer von „${name}“ bearbeiten`, exact: true });
const dialogOf = (page: Page) => page.getByRole('dialog', { name: /^Fächer · / });
const toast = (page: Page) => page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Rückgängig' }) });
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const center = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const inside = (a: Box, b: Box) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1;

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

interface StoredColumn {
  id: string;
  name: string;
  slots?: { id: string; label: string; weekday?: number }[];
  slotMode?: string;
}
interface StoredItem {
  id: string;
  columnId: string;
  date?: string;
  slotId?: string;
  title: string;
}

const storedColumn = async (page: Page, name: string) => (await readStore<StoredColumn>(page, 'columns')).find((c) => c.name === name)!;
const storedItem = async (page: Page, id: string) => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id);

/** Sport as a „Wochentage“ column (default Mo–Fr), written to the database and the app reloaded. */
async function weekdaysSport(page: Page, days: readonly number[] = [1, 2, 3, 4, 5]): Promise<string> {
  await gotoReady(page, '/');
  const col = await storedColumn(page, 'Sport');
  const slots = days.map((wd) => ({ id: `wd-${wd}`, label: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][wd - 1], weekday: wd }));
  await putRecords(page, 'columns', [{ ...col, slots, slotMode: 'weekdays' }]);
  await gotoReady(page, '/');
  return col.id;
}

/** The frames of a cell with their shown name, rectangle and today's mark. */
async function frames(page: Page, week: string, colId: string): Promise<{ id: string; label: string; today: boolean; face: string; box: Box }[]> {
  return page.evaluate(
    ({ scene, prefix }) =>
      [...document.querySelectorAll<HTMLElement>(`${scene} [data-slotframe^="${prefix}"]`)].map((el) => {
        const r = el.getBoundingClientRect();
        const text = el.querySelector<HTMLElement>('div[dir], div') ?? el;
        return {
          id: (el.getAttribute('data-slotframe') ?? '').split('/')[2],
          label: (el.textContent ?? '').trim(),
          today: el.getAttribute('data-slottoday') === '1',
          face: getComputedStyle(text).fontFamily + ' ' + getComputedStyle(text).color,
          box: { x: r.left, y: r.top, w: r.width, h: r.height },
        };
      }),
    { scene: SCENE, prefix: `${week}/${colId}/` },
  );
}

async function frameBox(page: Page, week: string, colId: string, label: string): Promise<Box> {
  const f = (await frames(page, week, colId)).find((x) => x.label === label);
  expect(f, `frame ${label}`).toBeTruthy();
  return f!.box;
}

async function cardBox(page: Page, id: string): Promise<Box> {
  const b = await boxOf(page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`));
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

/** An undated card of the current week in column `name`, in view. */
async function undatedCardIn(page: Page, name: string): Promise<{ id: string; box: Box }> {
  const col = await boxOf(page.locator(`${SCENE} [data-colhead]`).filter({ hasText: name }).first());
  const found = await page.evaluate(
    ({ scene, week, x0, x1 }) => {
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`);
      for (const el of row?.querySelectorAll('[data-itemid][data-inline="1"]') ?? []) {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        if (cx < x0 || cx > x1 || r.top < 150 || r.bottom > innerHeight - 120) continue;
        if (/, (Mo|Di|Mi|Do|Fr|Sa|So)\b/.test(el.getAttribute('aria-label') ?? '')) continue;
        return { id: el.getAttribute('data-itemid') ?? '', box: { x: r.left, y: r.top, w: r.width, h: r.height } };
      }
      return null;
    },
    { scene: SCENE, week: W41, x0: col.x, x1: col.x + col.width },
  );
  expect(found, `an undated card of ${name} in view`).not.toBeNull();
  return found!;
}

/** Scrolls the board so that the element's top stands at `top` px. */
async function scrollBoardTo(page: Page, selector: string, top: number): Promise<void> {
  await page.evaluate(
    ({ sel, y }) => {
      const el = document.querySelector(sel)!;
      let n = el.parentElement;
      while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
      n!.scrollTop += el.getBoundingClientRect().top - y;
    },
    { sel: selector, y: top },
  );
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
}

test.describe('r13-u7 · Fächer-Art „Wochentage“, Maus 1440', { tag: ['@desktop', '@faecher'] }, () => {
  test('Art wählen ohne Vorwahl, Tage schalten, „Mi 7.“ in der Zeile und heute markiert; Art wechseln fragt, Rückgängig', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = (await storedColumn(page, 'Sport')).id;
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, 'Sport').click();
    const dialog = dialogOf(page);
    // r13-g3 (G3-E2): the heading says „Fächer“ (the introduction above says „Fächer“ too – the heading itself, exactly)
    await expect(dialog.getByText('FÄCHER', { exact: true })).toBeVisible();
    const kinds = dialog.getByRole('radio');
    // r13-g3 (G3-E3, Robin N091 V400 „eigene ganz oben“): „Eigene“ first, then „Projekt“ and „Wochentage“; r13-g22 (G22-E1): „Heute“
    await expect(kinds).toHaveCount(4);
    expect(await kinds.evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label'), e.getAttribute('aria-checked')]))).toEqual([
      ['Eigene', 'false'],
      ['Projekt', 'false'],
      ['Wochentage', 'false'],
      ['Heute', 'false'],
    ]);
    // the first focus is the first card (nothing chosen yet)
    await expect(kinds.first()).toBeFocused();
    await dialog.getByRole('radio', { name: 'Wochentage' }).click();
    await expect(dialog.getByRole('radio', { name: 'Wochentage' })).toHaveAttribute('aria-checked', 'true');
    // Mo to So as switches in fixed order, no name fields; r13-g2 (G2-E1): the choice lays out Mo–Fr at once, the focus on „Mo“
    const switches = dialog.getByRole('button', { name: new RegExp(`^(${DAYS.join('|')})$`) });
    expect(await switches.evaluateAll((els) => els.map((e) => e.textContent))).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
    await expect(dialog.getByRole('textbox')).toHaveCount(0);
    await expect(toast(page)).toContainText('Fächer: Wochentage');
    await expect(dialog.getByRole('button', { name: 'Montag', exact: true })).toBeFocused();
    expect(await switches.evaluateAll((els) => els.map((e) => e.getAttribute('aria-pressed')))).toEqual(['true', 'true', 'true', 'true', 'true', 'false', 'false']);
    expect((await storedColumn(page, 'Sport')).slots?.map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
    // Di and Do off: Mo, Mi, Fr remain
    for (const [day, short] of [['Dienstag', 'Di'], ['Donnerstag', 'Do']]) {
      await dialog.getByRole('button', { name: day, exact: true }).click();
      // a day with cards asks first (Sport has seeded dated cards in some week)
      const verb = dialog.getByRole('alert').getByRole('button', { name: 'Entfernen', exact: true });
      const done = toast(page).filter({ hasText: `Fach „${short}“ entfernt` });
      await expect(verb.or(done)).toBeVisible();
      if (await verb.count()) await verb.click();
      await expect(done).toBeVisible();
    }
    await expect(dialog.getByRole('button', { name: 'Mittwoch', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await storedColumn(page, 'Sport')).slots?.length).toBe(3);
    expect((await storedColumn(page, 'Sport')).slotMode).toBe('weekdays');
    expect((await storedColumn(page, 'Sport')).slots?.map((s) => [s.label, s.weekday])).toEqual([
      ['Mo', 1],
      ['Mi', 3],
      ['Fr', 5],
    ]);
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(500);
    // the row's date at each compartment, today a step stronger (ink, semibold) – only in the current week
    const now = await frames(page, W41, sport);
    expect(now.map((f) => f.label)).toEqual(['Mo 5.', 'Mi 7.', 'Fr 9.']);
    expect(now.map((f) => f.today)).toEqual([false, false, true]);
    // a step stronger: another face (semibold) and colour (ink) than the other days' names
    expect(now[2].face).not.toBe(now[0].face);
    expect(now[1].face).toBe(now[0].face);
    const next = await frames(page, W42, sport);
    expect(next.map((f) => f.label)).toEqual(['Mo 12.', 'Mi 14.', 'Fr 16.']);
    expect(next.some((f) => f.today)).toBe(false);
    // the name with its date is never cut: on the side of a frame with cards (the frame at least as tall as the name is long), across
    // the narrow row of an empty one (r13-u9, U-E13: 20 px, the name's box as wide as its text)
    const names = await page.evaluate(
      ({ scene, prefix }) =>
        [...document.querySelectorAll<HTMLElement>(`${scene} [data-slotframe^="${prefix}"]`)].map((el) => {
          const t = el.firstElementChild as HTMLElement | null;
          return { h: el.getBoundingClientRect().height, cut: !!t && t.scrollWidth > t.clientWidth + 1 };
        }),
      { scene: SCENE, prefix: `${W41}/${sport}/` },
    );
    for (const [k, f] of now.entries()) {
      expect(names[k].cut, `${f.label}: the name whole`).toBe(false);
      if (f.box.h > 21) expect(f.box.h, `${f.label}: frame height`).toBeGreaterThanOrEqual(36);
      else expect(f.box.h, `${f.label}: an empty compartment, one narrow row`).toBeCloseTo(20, 0);
    }
    // the evidence's picture: the cell of the current week with its three days
    const top = Math.min(...now.map((f) => f.box.y)) - 10;
    const bottom = Math.max(...now.map((f) => f.box.y + f.box.h)) + 10;
    await page.screenshot({ path: test.info().outputPath('u7-board-zelle.png'), clip: { x: now[0].box.x - 12, y: top, width: now[0].box.w + 24, height: bottom - top } });

    // change the kind: asked first, naming what happens; undo brings kind and days back
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, 'Sport').click();
    await dialog.getByRole('radio', { name: 'Eigene' }).click();
    await expect(dialog.getByText(/^Zu „Eigene“ wechseln\? Die Fächer behalten ihre Namen und hängen an keinem Tag mehr\. .*Datum und Zeit bleiben\.$/)).toBeVisible();
    await expect(dialog.getByRole('radio', { name: 'Wochentage' }), 'nothing changed before the answer').toHaveAttribute('aria-checked', 'true');
    await dialog.getByRole('button', { name: 'Wechseln' }).click();
    await expect(toast(page)).toContainText('Fächer: Eigene');
    await expect(dialog.getByRole('radio', { name: 'Eigene' })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByRole('textbox', { name: 'Name des Fachs „Mi“' })).toBeVisible();
    await expect.poll(async () => (await storedColumn(page, 'Sport')).slotMode).toBeUndefined();
    expect((await storedColumn(page, 'Sport')).slots?.map((s) => s.weekday)).toEqual([undefined, undefined, undefined]);
    await dialog.screenshot({ path: test.info().outputPath('u7-fenster-eigene.png') });
    // the toast lies under the window's scrim: „Fertig“, then „Rückgängig“
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => (await storedColumn(page, 'Sport')).slotMode).toBe('weekdays');
    await slotsButton(page, 'Sport').click();
    await expect(dialog.getByRole('radio', { name: 'Wochentage' })).toHaveAttribute('aria-checked', 'true');
    await dialog.screenshot({ path: test.info().outputPath('u7-fenster-wochentage.png') });
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(500);
    expect((await frames(page, W41, sport)).map((f) => f.label)).toEqual(['Mo 5.', 'Mi 7.', 'Fr 9.']);
  });

  test('R13-U7-B1: Arten-Karten mit der Tastatur – Pfeile wandern ohne zu wählen, Leertaste und Enter wählen, ein Tab-Halt', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, 'Sport').click();
    const dialog = dialogOf(page);
    const card = (name: string) => dialog.getByRole('radio', { name });
    const checked = () => dialog.getByRole('radio').evaluateAll((els) => els.map((e) => e.getAttribute('aria-checked')));
    // r13-g3 (G3-E3): the order is Eigene · Projekt · Wochentage – the first focus and the arrows follow it
    await expect(card('Eigene')).toBeFocused();
    // one tab stop: the first card while nothing is chosen
    // r13-g22 (G22-E1): four cards, „Heute“ the last
    expect(await dialog.getByRole('radio').evaluateAll((els) => els.map((e) => e.getAttribute('tabindex')))).toEqual(['0', '-1', '-1', '-1']);
    await page.keyboard.press('ArrowRight');
    await expect(card('Projekt')).toBeFocused();
    expect(await checked(), 'the arrows choose nothing').toEqual(['false', 'false', 'false', 'false']);
    await page.keyboard.press('ArrowRight');
    await expect(card('Wochentage')).toBeFocused();
    expect(await checked(), 'the arrows choose nothing').toEqual(['false', 'false', 'false', 'false']);
    await page.keyboard.press(' ');
    await expect(card('Wochentage')).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByRole('button', { name: 'Mittwoch', exact: true })).toBeVisible();
    // the chosen card is the tab stop now; r13-g2 (G2-E1): Mo–Fr are laid out and „Mo“ has the focus – Shift+Tab leads back
    await expect(card('Wochentage')).toHaveAttribute('tabindex', '0');
    await expect(card('Eigene')).toHaveAttribute('tabindex', '-1');
    await expect(dialog.getByRole('button', { name: 'Montag', exact: true })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(card('Wochentage')).toBeFocused();
    // r13-g22: „Heute“ after „Wochentage“, then around to „Eigene“
    await page.keyboard.press('ArrowRight');
    await expect(card('Heute')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(card('Eigene'), 'wraps around').toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(card('Heute'), 'wraps back').toBeFocused();
    await page.keyboard.press('Home');
    await expect(card('Eigene')).toBeFocused();
    await page.keyboard.press('End');
    await expect(card('Heute')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(card('Wochentage')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(card('Projekt')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(card('Eigene')).toBeFocused();
    expect(await checked()).toEqual(['false', 'false', 'true', 'false']);
    // no project stages were laid out on the way: the column holds Mo–Fr
    expect((await storedColumn(page, 'Sport')).slotMode).toBe('weekdays');
    // r13-g2 (G2-E2): Enter on „Eigene“ asks right under the cards; the card wears the mark, Esc gives the focus back to it
    await page.keyboard.press('Enter');
    await expect(dialog.getByText(/^Zu „Eigene“ wechseln\? /)).toBeVisible();
    await expect(card('Eigene')).toHaveAttribute('data-slotkindasked', '1');
    await expect(card('Wochentage')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(dialog.getByText(/^Zu „Eigene“ wechseln\? /)).toHaveCount(0);
    await expect(card('Eigene')).toBeFocused();
    await expect(card('Eigene')).not.toHaveAttribute('data-slotkindasked', '1');
    expect((await storedColumn(page, 'Sport')).slotMode).toBe('weekdays');
  });

  test('„Eigene“: ein Fach „Mo“ bindet keinen Tag – ein Kasterl vom Montag bleibt bei den Kasterl ohne Fach, Umbenennen fragt nie', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = (await storedColumn(page, 'Sport')).id;
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, 'Sport').click();
    const dialog = dialogOf(page);
    // r13-g2 (G2-E1): „Eigene“ lays out „Neues Fach“ at once, its name focused (before: „+ Fach“ after the choice)
    await dialog.getByRole('radio', { name: 'Eigene' }).click();
    await expect(toast(page)).toContainText('Fächer: Eigene');
    const name = dialog.getByRole('textbox', { name: 'Name des Fachs „Neues Fach“' });
    await expect(name).toBeFocused();
    await page.keyboard.type('Mo');
    await page.keyboard.press('Enter');
    await expect(toast(page)).toContainText('Fach umbenannt: Mo');
    await expect(dialog.getByText(/verschieben\?$/)).toHaveCount(0);
    expect((await storedColumn(page, 'Sport')).slots).toEqual([{ id: expect.any(String), label: 'Mo' }]);
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(500);
    expect((await frames(page, W41, sport)).map((f) => f.label)).toEqual(['Mo']);
    // a Monday card of Sport (seeded dated cards) stays below the frame: the name binds no day
    const monday = (await readStore<StoredItem>(page, 'items')).find((i) => i.columnId === sport && i.date === '2026-10-05');
    if (monday) {
      const frame = await frameBox(page, W41, sport, 'Mo');
      expect((await cardBox(page, monday.id)).y, 'below the frame').toBeGreaterThan(frame.y + frame.h - 1);
    }
  });

  test('Ziehen ins Tagesfach, nach „Allgemein“ (Toast, Rückgängig) und in die nächste Woche; keine Fach-Chips in den Details', async ({ page }) => {
    // Mo and Mi only: the row stays short enough that the next week's „Mi“ is in view beside this week's
    const sport = await weekdaysSport(page, [1, 3]);
    const card = await undatedCardIn(page, 'Interessen/Projekte');
    await mouseDrag(page, center(card.box), center(await frameBox(page, W41, sport, 'Mi 7.')), { steps: 30 });
    await expect.poll(async () => (await storedItem(page, card.id))?.date).toBe(WEDNESDAY);
    expect(await storedItem(page, card.id)).toMatchObject({ columnId: sport });
    expect((await storedItem(page, card.id))?.slotId, 'nothing stored twice: the date says the compartment').toBeUndefined();
    await page.waitForTimeout(500);
    expect(inside(await cardBox(page, card.id), await frameBox(page, W41, sport, 'Mi 7.')), 'the card stands in „Mi 7.“').toBe(true);

    // the details: no compartment chips in a „Wochentage“ column – the day row says it
    await page.locator(`${SCENE} [data-itemid="${card.id}"][data-inline="1"]`).click();
    const details = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    await expect(details.getByText('TAG', { exact: true })).toBeVisible();
    await expect(details.getByText('FACH', { exact: true })).toHaveCount(0);
    await expect(details.getByRole('button', { name: /^Fach: / })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // r13-g5: the details glide shut and the columns widen again (a CSS transition) – under the load of a whole suite that took
    // longer than a fixed 400 ms, and the drag below aimed at the narrow board of the open details; measure once all stands
    await expect.poll(() => page.locator(`${SCENE} [data-side="details"]`).first().evaluate((el) => el.getBoundingClientRect().width)).toBe(0);
    await expect
      .poll(async () => {
        const a = await cardBox(page, card.id);
        await page.waitForTimeout(120);
        return JSON.stringify(a) === JSON.stringify(await cardBox(page, card.id));
      })
      .toBe(true);

    // into „Allgemein“: below the frames – the date goes with a toast; undo gives it back
    const from = await cardBox(page, card.id);
    const mi = await frameBox(page, W41, sport, 'Mi 7.');
    await mouseDrag(page, center(from), { x: from.x + from.w / 2, y: mi.y + mi.h + 6 + 14 }, { steps: 40 });
    await expect(toast(page)).toContainText('Aus Fach „Mi“ genommen · Datum entfernt');
    await expect.poll(async () => (await storedItem(page, card.id))?.date).toBeUndefined();
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => (await storedItem(page, card.id))?.date).toBe(WEDNESDAY);
    await page.waitForTimeout(500);

    // into the next week's „Mi“: the same weekday
    await scrollBoardTo(page, `${SCENE} [data-itemid="${card.id}"][data-inline="1"]`, 170);
    const nextMi = await frameBox(page, W42, sport, 'Mi 14.');
    expect(nextMi.y + nextMi.h, 'the next week\'s „Mi“ in view').toBeLessThan(880);
    // r13-u9: the next week's cell opens from its first compartment when the card enters it from above (narrow rows at rest) –
    // the hand goes into „Mo 12.“ first, then on to „Mi 14.“ where it stands now (it follows what it sees)
    const start = center(await cardBox(page, card.id));
    const mo = center(await frameBox(page, W42, sport, 'Mo 12.'));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let i = 1; i <= 30; i++) {
      await page.mouse.move(start.x + ((mo.x - start.x) * i) / 30, start.y + ((mo.y - start.y) * i) / 30);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(400);
    const miNow = center(await frameBox(page, W42, sport, 'Mi 14.'));
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(mo.x + ((miNow.x - mo.x) * i) / 15, mo.y + ((miNow.y - mo.y) * i) / 15);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await expect.poll(async () => (await storedItem(page, card.id))?.date).toBe(NEXT_WEDNESDAY);
    await page.waitForTimeout(500);
    expect(inside(await cardBox(page, card.id), await frameBox(page, W42, sport, 'Mi 14.')), 'it stands in „Mi 14.“').toBe(true);
  });

  test('R13-U7-B2: Altbestand „Mittwoch“ heißt auch in der Frage beim Abwählen und im Toast „Mi“', async ({ page }) => {
    await gotoReady(page, '/');
    const col = await storedColumn(page, 'Sport');
    const slots = [
      { id: 'old-mo', label: 'Montag', weekday: 1 },
      { id: 'old-mi', label: 'Mittwoch', weekday: 3 },
    ];
    // one card of the week on Wednesday in Sport: switching „Mittwoch“ off asks
    const card = (await readStore<StoredItem & { week: string }>(page, 'items')).find((i) => i.week === W41 && !i.date)!;
    await putRecords(page, 'columns', [{ ...col, slots, slotMode: 'weekdays' }]);
    await putRecords(page, 'items', [{ ...card, columnId: col.id, date: WEDNESDAY }]);
    await gotoReady(page, '/');
    expect((await frames(page, W41, col.id)).map((f) => f.label)).toEqual(['Mo 5.', 'Mi 7.']);
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, 'Sport').click();
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: 'Mittwoch', exact: true }).click();
    await expect(dialog.getByText(/^Fach „Mi“ entfernen\? /)).toBeVisible();
    await dialog.getByRole('button', { name: 'Entfernen' }).click();
    await expect(toast(page)).toContainText('Fach „Mi“ entfernt');
  });
});

test.describe('r13-u7 · Fächer-Art „Wochentage“ am Handy, Touch 390', { tag: ['@mobile', '@faecher', '@handy'] }, () => {
  test('Abschnitte mit Datum, heute markiert; im Spalten-Manager dieselbe Wahl mit 44-px-Schaltern', async ({ page }) => {
    await weekdaysSport(page);
    const frameSel = `${SCENE} [data-mpage="${W41}"] [data-mslotframe^="${W41}/"]`;
    await page.locator(frameSel).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const looks = await page.locator(frameSel).evaluateAll((els) => els.map((e) => ({ label: (e.textContent ?? '').trim(), today: e.getAttribute('data-slottoday') === '1' })));
    expect(looks.map((l) => l.label)).toEqual(['Mo 5.', 'Di 6.', 'Mi 7.', 'Do 8.', 'Fr 9.']);
    expect(looks.map((l) => l.today)).toEqual([false, false, false, false, true]);
    // the names are not cut (the frame's strip holds „Mi 7.“)
    const cut = await page.locator(frameSel).evaluateAll((els) => els.filter((e) => { const t = e.firstElementChild as HTMLElement | null; return !!t && t.scrollWidth > t.clientWidth + 1; }).length);
    expect(cut).toBe(0);
    await page.locator(frameSel).filter({ hasText: 'Mi 7.' }).screenshot({ path: test.info().outputPath('u7-handy-mi.png') });

    await gotoReady(page, '/settings');
    // r13-fk1 (FK1-E5): the phone's trigger „Fächer“ and its sheet
    await page.getByRole('button', { name: 'Fächer von „Sport“ bearbeiten', exact: true }).tap();
    await expect(page.getByRole('radio', { name: 'Wochentage' })).toHaveAttribute('aria-checked', 'true');
    for (const day of DAYS) {
      const b = await boxOf(page.getByRole('button', { name: day, exact: true }));
      expect(Math.min(b.width, b.height), `${day}: a 44-px target`).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole('button', { name: 'Samstag', exact: true }).tap();
    await expect(page.getByRole('alert')).toContainText('Fach „Sa“ angelegt');
    await expect.poll(async () => (await storedColumn(page, 'Sport')).slots?.map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']);
  });
});
