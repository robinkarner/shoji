// r13-g10 · gesammelte Verbesserungsrunde von Los G (docs/nachweise/runde13/los-g/NACHBESSERUNG-r13-g10.md): Fälle für die
// Kleinigkeiten, die keine eigene Spec haben. Geprüft im Browser:
// - Handy 390 (Touch): Dauer-Knöpfe in einer Zeile unter „Von – Bis“ (R13-K5-D7); der Kategorien-Hinweis ohne Rechtsklick (D8);
//   Einstellungen zuerst fürs Handy, die Zeilen breiter Fenster eingeklappt (D9); kein „Tastenkürzel“ im Konto-Menü (D10); der
//   Knopf „Aktuelle KW“ mit dem Pfeil außen (D11); ein Tipp unter den Text eines Dokuments schreibt am Ende (D12); der Hinweis
//   „Element angelegt“ (seit r14-gf17 „Aufgabe angelegt“) schließt mit dem gespeicherten Titel (D14); der Toast verdeckt die Frage eines Fächer-Wechsels nicht
//   (R13-G2-B1); ein Tipp in den Rand der Kurznotiz schreibt (R13-G9-B1).
// - Maus 1024 (schmale Leiste): Dauer-Knöpfe in einer Zeile (D7); Maus 1440: der Kategorien-Hinweis mit Rechtsklick (D8), die
//   Kurznotiz als Knopf mit ihrem Text als Beschreibung und beim Schreiben ohne Knopf um das Feld (R13-G9-B2).
// - iPad 820 (Touch): Kopf der Leiste – Spur des Schalters „Aufgabe · Termin“ mit Einzug, Mülleimer und X mit gleich großer
//   Fläche (R13-G8-B2, B3); ein Tipp in den Rand der Kurznotiz schreibt (R13-G9-B1).

import type { Locator, Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const details = (page: Page): Locator => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const touch = (): boolean => !!test.info().project.use.hasTouch;
async function press(page: Page, target: Locator): Promise<void> {
  if (touch()) await target.tap();
  else await target.click();
}

interface StoredItem {
  id: string;
  week: string;
  columnId: string;
  date?: string;
  start?: string;
  note?: string;
  doneAt?: number;
  recurrenceId?: string;
}
async function items(page: Page): Promise<StoredItem[]> {
  return page.evaluate(
    () =>
      new Promise<StoredItem[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('items', 'readonly').objectStore('items').getAll();
          all.onsuccess = () => {
            db.close();
            resolve(all.result as StoredItem[]);
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}
/** An open item of KW 41 with a day and without a time or a rule (its details show „Zeit“). */
async function datedItem(page: Page): Promise<string> {
  await gotoReady(page, '/');
  const it = (await items(page)).find((i) => i.week === '2026-W41' && i.date && !i.start && !i.doneAt && !i.recurrenceId);
  expect(it, 'a dated item in KW 41').toBeTruthy();
  return it!.id;
}

/**
 * D7: „Uhrzeit“ in the details: the duration under „Von – Bis“. r14-dz (E45, Robin N283; L-78, überholt: „the four durations in one
 * row“): it is one choice in its row – one line, never wrapped – and its menu holds 30 min, 1 h, 1 h 30 and 2 h.
 */
async function expectDurationsOneRow(page: Page, d: Locator): Promise<void> {
  await press(page, d.getByRole('button', { name: 'Uhrzeit', exact: true }));
  const von = d.getByLabel('Von', { exact: true });
  await expect(von).toBeVisible();
  const vb = await boxOf(von);
  const pick = d.getByRole('button', { name: /^Dauer, / });
  const pb = await boxOf(pick);
  test.info().annotations.push({ type: 'durations y', description: JSON.stringify({ von: Math.round(vb.y), pick: Math.round(pb.y), h: pb.height }) });
  expect(pb.height, 'one line').toBeLessThanOrEqual(44.5);
  expect(pb.y, 'under „Von – Bis“').toBeGreaterThanOrEqual(vb.y + vb.height);
  await press(page, pick);
  const menu = page.getByRole('menu', { name: 'Dauer' });
  for (const name of ['30 Minuten', '1 Stunde', '1 Stunde 30 Minuten', '2 Stunden']) await expect(menu.getByRole('menuitemradio', { name, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
}

test.describe('r13-g-sammel · Handy 390 (Touch)', { tag: ['@mobile', '@handy', '@details', '@kopfzeile'] }, () => {
  test('D7: Details › Zeit › Uhrzeit – die Dauer als eine Auswahl unter „Von – Bis“, ihr Menü mit den Dauern (N283)', async ({ page }) => {
    const id = await datedItem(page);
    await gotoReady(page, `/item/${id}`);
    await expectDurationsOneRow(page, details(page));
  });

  test('D8, D9: Einstellungen – „Handy“ gleich unter „Darstellung“, breite Zeilen eingeklappt; der Kategorien-Hinweis ohne Rechtsklick', async ({ page }) => {
    await gotoReady(page, '/settings');
    const title = (name: string) => page.getByText(new RegExp(`^${name}$`, 'i')).first();
    const [dar, handy, board] = [await boxOf(title('Darstellung')), await boxOf(title('Handy')), await boxOf(title('Board'))];
    expect(handy.y, '„Handy“ under „Darstellung“').toBeGreaterThan(dar.y);
    expect(handy.y, '„Handy“ before „Board“').toBeLessThan(board.y);
    await expect(page.getByText('Unterspalten', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/wirkt ab Tablet-Breite/)).toBeVisible();
    // r13-g14: the mouse wheel's snap folds with them (it works from 768 px on), so the button names it as well
    await expect(page.getByText('Mausrad rastet an Wochen ein', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Unterspalten, Standardbreite und Mausrad zeigen' }).tap();
    await expect(page.getByText('Unterspalten', { exact: true })).toBeVisible();
    await expect(page.getByText('Standardbreite', { exact: true })).toBeVisible();
    await expect(page.getByText('Mausrad rastet an Wochen ein', { exact: true })).toBeVisible();
    // D8: a column without categories (r13-fk1, FK1-E5: the phone's trigger „Kategorien“ and its sheet)
    await page.getByRole('button', { name: 'Kategorien von „Sport“ bearbeiten', exact: true }).tap();
    const hint = page.getByText(/^Noch keine Kategorien\./);
    await expect(hint).toBeVisible();
    await expect(hint).toContainText('gewählt in den Details.');
    await expect(hint).not.toContainText('Rechtsklick');
  });

  test('D10, D11: kein „Tastenkürzel“ im Konto-Menü; „Aktuelle KW“ in zwei Zeilen mit dem Pfeil außen', async ({ page }) => {
    await gotoReady(page, '/');
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).tap();
    await expect(page.getByRole('menuitem', { name: 'Einstellungen' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Tastenkürzel' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Einstellungen' }).press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    for (const [flip, side] of [
      ['Folgewoche', 'left'],
      ['Vorwoche', 'right'],
    ] as const) {
      await page.getByRole('button', { name: flip }).tap();
      const pill = page.getByRole('button', { name: /^Aktuelle KW 41,/ });
      await expect(pill).toBeVisible();
      const parts = await pill.evaluate((el) => {
        const box = (n: Element | null) => (n ? n.getBoundingClientRect().toJSON() : null);
        const words = [...el.querySelectorAll('div[dir]')].filter((n) => /^(Aktuelle|KW)$/.test(n.textContent ?? ''));
        return { svg: box(el.querySelector('svg')), aktuelle: box(words.find((w) => w.textContent === 'Aktuelle') ?? null), kw: box(words.find((w) => w.textContent === 'KW') ?? null) };
      });
      test.info().annotations.push({ type: `pill ${side}`, description: JSON.stringify(parts) });
      const { svg, aktuelle, kw } = parts as { svg: DOMRect; aktuelle: DOMRect; kw: DOMRect };
      expect(Math.abs(kw.x - aktuelle.x), '„KW“ under „Aktuelle“').toBeLessThanOrEqual(1);
      if (side === 'left') expect(svg.x + svg.width, 'the arrow left of both lines').toBeLessThanOrEqual(aktuelle.x);
      else expect(svg.x, 'the arrow right of both lines').toBeGreaterThanOrEqual(aktuelle.x + aktuelle.width);
      const mid = svg.y + svg.height / 2;
      expect(mid, 'the arrow beside both lines').toBeGreaterThan(aktuelle.y + aktuelle.height / 2);
      expect(mid).toBeLessThan(kw.y + kw.height / 2);
      await pill.tap();
      await expect(pill).toHaveCount(0);
    }
  });

  test('D12: ein Tipp auf die freie Fläche unter dem Text eines Dokuments schreibt am Ende', async ({ page }) => {
    // the route alone (no view below it on a direct load): waits for the document, not for the board (as r12-p15b)
    await gotoReady(page, '/');
    await page.goto('/doc/note-01');
    const tail = page.locator('[data-doctail]').filter({ visible: true }).first();
    await expect(tail).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(500);
    const t = await boxOf(tail);
    expect(t.height, 'the free area at least a finger high').toBeGreaterThanOrEqual(48);
    await page.touchscreen.tap(t.x + t.width / 2, t.y + Math.min(t.height / 2, 60));
    const field = page.getByRole('textbox', { name: 'Dokument' }).filter({ visible: true }).first();
    await expect(field).toBeFocused();
    const at = await field.evaluate((el: HTMLTextAreaElement) => ({ start: el.selectionStart, length: el.value.length }));
    expect(at.length).toBeGreaterThan(0);
    expect(at.start, 'the caret at the end').toBe(at.length);
  });

  // r14-gf17 (GF17 requirement 5, K13): the toast names the kind – „Aufgabe angelegt“ (before „Element angelegt“)
  test('D14: „Aufgabe angelegt“ schließt, sobald der neue Titel gespeichert ist (nie ohne „Rückgängig“ stehen)', async ({ page }) => {
    await gotoReady(page, '/');
    await page.locator(`${SCENE} [data-createfab="task"] [role="button"]`).tap();
    await page.waitForTimeout(350);
    // r14-al1 (E48, L-78): the sheet „Neu“ – the chip „Sport“, then „Aufgabe“ (until then the chip „Aufgabe in Sport anlegen“)
    const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
    await sheet.getByRole('button', { name: 'Sport', exact: true }).tap();
    await sheet.getByRole('button', { name: /^Aufgabe in Sport, KW \d+ anlegen$/ }).tap();
    await expect(page).toHaveURL(/\/item\//);
    const created = page.getByRole('alert').filter({ hasText: 'Aufgabe angelegt' });
    await expect(created.getByRole('button', { name: 'Rückgängig' })).toBeVisible();
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expect(created, 'closed with the saved title').toHaveCount(0);
  });

  test('R13-G2-B1: nach einer ersten Wahl verdeckt ihr Toast die Knöpfe der Frage nicht', async ({ page }) => {
    await gotoReady(page, '/settings');
    // r13-fk1 (FK1-E5): the phone's trigger „Fächer“ and its sheet
    await page.getByRole('button', { name: 'Fächer von „Sport“ bearbeiten', exact: true }).tap();
    const projekt = page.getByRole('radio', { name: 'Projekt' });
    await projekt.scrollIntoViewIfNeeded();
    await projekt.tap();
    const asked = page.getByRole('alert').filter({ hasText: /^Zu „Projekt“/ });
    if ((await asked.count()) > 0) await asked.getByRole('button', { name: 'Wechseln', exact: true }).tap();
    await expect(page.getByRole('alert').filter({ hasText: 'Fächer: Projekt' })).toBeVisible();
    await page.getByRole('radio', { name: 'Eigene' }).tap();
    const question = page.getByRole('alert').filter({ hasText: /^Zu „Eigene“ wechseln\?/ });
    await expect(question).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Fächer: Projekt' }), 'the toast still stands').toBeVisible();
    await page.waitForTimeout(400);
    const verb = question.getByRole('button', { name: 'Wechseln', exact: true });
    const hit = await verb.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!at && el.contains(at);
    });
    expect(hit, '„Wechseln“ takes the tap (not the toast above it)').toBe(true);
  });
});

/** R13-G9-B1: a tap into the note row's margin (above the text) or on its sign writes – the field stays open. */
async function noteMarginWrites(page: Page): Promise<void> {
  const id = await datedItem(page);
  await gotoReady(page, touch() && page.viewportSize()!.width < 768 ? `/item/${id}` : `/?item=${id}`);
  const d = details(page);
  const row = d.getByRole('button', { name: 'Kurznotiz bearbeiten' });
  await expect(row).toBeVisible();
  const r = await boxOf(row);
  const text = await boxOf(d.locator('[data-notetext]'));
  expect(text.y - r.y, 'a margin above the text').toBeGreaterThan(4);
  for (const [what, x, y] of [
    ['the margin above the text', text.x + 20, r.y + 3],
    ['the sign', r.x + 8, text.y + text.height / 2],
  ] as const) {
    await page.touchscreen.tap(x, y);
    const field = d.getByRole('textbox', { name: 'Kurznotiz' });
    await expect(field, `${what}: writing`).toBeFocused();
    await page.waitForTimeout(400);
    await expect(field, `${what}: still writing`).toBeFocused();
    await expect(d.locator('[data-shortnote="write"]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(d.locator('[data-shortnote="rest"]')).toHaveCount(1);
  }
}

test.describe('r13-g-sammel · Kurznotiz am Touch', { tag: ['@mobile', '@ipad', '@details'] }, () => {
  test('R13-G9-B1: ein Tipp in den Rand oder auf das Zeichen der Kurznotiz schreibt', async ({ page }) => {
    await noteMarginWrites(page);
  });
});

test.describe('r13-g-sammel · iPad 820 (Touch): Kopf der Leiste', { tag: ['@ipad', '@details'] }, () => {
  test('R13-G8-B2, B3: die Spur „Aufgabe · Termin“ steht mit Einzug im Kopf; Mülleimer und X mit gleich großer Fläche in 44-px-Tasten', async ({ page }) => {
    const id = await datedItem(page);
    await gotoReady(page, `/?item=${id}`);
    const d = details(page);
    const head = d.locator('[data-detailshead]');
    await expect(head).toBeVisible();
    const h = await boxOf(head);
    const group = d.getByRole('group', { name: 'Aufgabe oder Termin' });
    const track = await group.evaluate((el) => (el.firstElementChild as HTMLElement).getBoundingClientRect().toJSON() as DOMRect);
    const cell = await boxOf(group.getByRole('button', { name: 'Aufgabe', exact: true }));
    test.info().annotations.push({ type: 'head', description: JSON.stringify({ head: h, track, cell }) });
    expect(Math.round(cell.height), 'the cell 44 px (touch target)').toBeGreaterThanOrEqual(44);
    expect(Math.round(track.height), 'the drawn track 38 px').toBe(38);
    expect(track.y - h.y, 'room above the track').toBeGreaterThanOrEqual(4);
    expect(h.y + h.height - (track.y + track.height), 'room below the track').toBeGreaterThanOrEqual(4);
    for (const name of ['Element löschen', 'Schließen']) {
      const b = head.getByRole('button', { name, exact: true });
      const key = await boxOf(b);
      const face = await b.evaluate((el) => (el.firstElementChild as HTMLElement).getBoundingClientRect().toJSON() as DOMRect);
      expect(Math.round(key.width), `${name}: the key`).toBe(44);
      expect(Math.round(face.width), `${name}: the face`).toBe(32);
      expect(Math.round(face.height)).toBe(32);
    }
  });
});

test.describe('r13-g-sammel · Maus', { tag: ['@desktop', '@details', '@faecher'] }, () => {
  test('D7: in der schmalen Leiste (1024) die Dauer als eine Auswahl unter „Von – Bis“ (N283)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    const id = await datedItem(page);
    await gotoReady(page, `/?item=${id}`);
    await expectDurationsOneRow(page, details(page));
  });

  test('D8: mit der Maus nennt der Kategorien-Hinweis den Rechtsklick', async ({ page }) => {
    await gotoReady(page, '/');
    // r13-gk3 (SPEZ N187 §3.3): the menu „Ansicht“ › „Spalten bearbeiten …“ starts the mode
    await spaltenBearbeitenUmschalten(page);
    // r13-fk1 (FK1-E1, FK1-E2): the categories' half and window
    await page.locator(SCENE).getByRole('button', { name: 'Kategorien von „Sport“ bearbeiten', exact: true }).click();
    const hint = page.getByRole('dialog', { name: /^Kategorien · / }).getByText(/^Noch keine Kategorien\./);
    await expect(hint).toContainText('gewählt in den Details oder per Rechtsklick.');
  });

  test('R13-G9-B2: in Ruhe ein Knopf „Kurznotiz bearbeiten“ mit dem Notiztext als Beschreibung; beim Schreiben liegt das Feld in keinem Knopf', async ({ page }) => {
    const id = await datedItem(page);
    await gotoReady(page, `/?item=${id}`);
    const d = details(page);
    const row = d.getByRole('button', { name: 'Kurznotiz bearbeiten' });
    await row.click();
    const field = d.getByRole('textbox', { name: 'Kurznotiz' });
    await expect(field).toBeFocused();
    await page.keyboard.insertText('Mit Anna ins Kino');
    expect(await field.evaluate((el) => !!el.closest('[role="button"], button')), 'the field in no button').toBe(false);
    await page.keyboard.press('Enter');
    await expect(row).toBeFocused();
    await expect(row).toHaveAccessibleDescription('Mit Anna ins Kino');
  });
});
