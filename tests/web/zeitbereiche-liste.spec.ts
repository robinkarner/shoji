// Zeitbereiche: the list in the settings behaves like the calendar's window (r13-kb1, KB1-E1, R13-KD1-B8; AS-34 (a) „Ja,
// Anschieben statt Sperren, die Einstellungsliste zieht nach“). Before r13-kb1 the list kept an overlap red and saved nothing
// (Ist-Aufnahme in the Nachweis), the window fitted the neighbour. Now both save through one rule (fitRangeEdit): the same input
// gives the same ranges in both (six inputs: overlap at the front, at the back, wholly inside, a neighbour below 15 min, a gap,
// the end 23:59), the list names the neighbour's new edge while typing like the window, one undo entry brings range and
// neighbour back, and a reload shows the same. At 390 (mobile) and 820 (iPad) the hint and the refusal are readable.
// Nachbesserung (R13-KB1-B2): the list saves a row once the focus leaves it, Von and Bis together like the window – a seventh
// input types „Bis“ first (before: its save alone pushed the neighbour, the result differed from the window).

import type { Locator, Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const NAMES = ['Vormittag', 'Nachmittagsschicht', 'Abendaktivität'] as const;
type Name = (typeof NAMES)[number];
const SEED = ['Vormittag 08:00–12:00', 'Nachmittagsschicht 13:00–17:00', 'Abendaktivität 18:00–22:00'];

interface Case {
  title: string;
  range: Name;
  /** The fields; the list gets them in one row (Von first, or Bis first with `toFirst`) and saves on leaving it. */
  from?: string;
  to?: string;
  toFirst?: boolean;
  /** The ranges afterwards, in time order; 'blocked' = nothing saved. */
  want: string[] | 'blocked';
  /** The hint while typing (window and list); for 'blocked' the reason. */
  hint: string;
}

const CASES: Case[] = [
  { title: 'overlap at the front', range: 'Nachmittagsschicht', from: '11:00', want: ['Vormittag 08:00–11:00', 'Nachmittagsschicht 11:00–17:00', 'Abendaktivität 18:00–22:00'], hint: 'Vormittag endet dann 11:00' },
  { title: 'overlap at the back', range: 'Vormittag', to: '13:30', want: ['Vormittag 08:00–13:30', 'Nachmittagsschicht 13:30–17:00', 'Abendaktivität 18:00–22:00'], hint: 'Nachmittagsschicht beginnt dann 13:30' },
  { title: 'wholly inside a neighbour', range: 'Abendaktivität', from: '14:00', to: '16:00', want: ['Vormittag 08:00–12:00', 'Nachmittagsschicht 13:00–14:00', 'Abendaktivität 14:00–16:00'], hint: 'Nachmittagsschicht endet dann 14:00' },
  { title: 'a neighbour would keep less than 15 min', range: 'Vormittag', to: '16:50', want: 'blocked', hint: '„Nachmittagsschicht“ hätte dann weniger als 15 Minuten' },
  { title: 'into the gap', range: 'Vormittag', to: '12:30', want: ['Vormittag 08:00–12:30', 'Nachmittagsschicht 13:00–17:00', 'Abendaktivität 18:00–22:00'], hint: '' },
  { title: 'the end 23:59', range: 'Abendaktivität', to: '23:59', want: ['Vormittag 08:00–12:00', 'Nachmittagsschicht 13:00–17:00', 'Abendaktivität 18:00–23:59'], hint: '' },
  // R13-KB1-B2: „Bis“ first – saved alone, 14:00 pushed „Nachmittagsschicht“ to 14:00–17:00
  { title: 'Bis first, wholly inside', range: 'Vormittag', from: '13:30', to: '14:00', toFirst: true, want: ['Nachmittagsschicht 13:00–13:30', 'Vormittag 13:30–14:00', 'Abendaktivität 18:00–22:00'], hint: 'Nachmittagsschicht endet dann 13:30' },
];

const listField = (page: Page, range: string, which: 'Von' | 'Bis') => page.getByRole('textbox', { name: `${range}: ${which}`, exact: true });

/** The stored ranges as the list shows them, in time order („Vormittag 08:00–12:00“). */
async function listRanges(page: Page): Promise<string[]> {
  const out: { at: string; text: string }[] = [];
  for (const name of NAMES) {
    const from = await listField(page, name, 'Von').inputValue();
    const to = await listField(page, name, 'Bis').inputValue();
    out.push({ at: from, text: `${name} ${from}–${to}` });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).map((r) => r.text);
}

/** Types into a list field (the whole value), checks the live hint, then leaves it with Enter (the list saves on leaving). */
async function typeInList(page: Page, field: Locator, text: string, hint: string | null, touch: boolean): Promise<void> {
  await field.scrollIntoViewIfNeeded();
  if (touch) await field.tap();
  else await field.click();
  // RN-Web selects the text only ~20 ms after the focus: set the value at once (as round11-einstellungen does)
  await field.fill(text);
  if (hint) await expect(page.getByText(hint, { exact: false }).first()).toBeVisible();
  await field.press('Enter');
  await expect(field).not.toBeFocused();
}

/**
 * One case in the list: the fields of one row in the case's order – moving between them keeps the focus in the row (Tab or
 * Shift+Tab, at the touch a tap), nothing is saved yet –, the window's hint checked with the last one typed, then Enter leaves the
 * row: one save (R13-KB1-B2).
 */
async function runInList(page: Page, c: Case, touch: boolean): Promise<void> {
  const fields: ['Von' | 'Bis', string][] = [];
  if (c.from) fields.push(['Von', c.from]);
  if (c.to) fields.push(['Bis', c.to]);
  if (c.toFirst) fields.reverse();
  for (let i = 0; i < fields.length; i++) {
    const [which, text] = fields[i];
    const field = listField(page, c.range, which);
    if (i === 0 || touch) {
      await field.scrollIntoViewIfNeeded();
      if (touch) await field.tap();
      else await field.click();
    } else await page.keyboard.press(which === 'Bis' ? 'Tab' : 'Shift+Tab');
    await expect(field).toBeFocused();
    // RN-Web selects the text only ~20 ms after the focus: set the value at once (as round11-einstellungen does)
    await field.fill(text);
  }
  if (c.hint) await expect(page.getByText(c.want === 'blocked' ? `${c.hint} – wird nicht gespeichert` : c.hint, { exact: true })).toBeVisible();
  const last = listField(page, c.range, fields[fields.length - 1][0]);
  await last.press('Enter');
  await expect(last).not.toBeFocused();
}

test.describe('Zeitbereiche: Liste wie Fenster (r13-kb1, KB1-E1)', { tag: ['@desktop', '@einstellungen', '@kalender'] }, () => {
  // each input twice from the same seed (a fresh page each): once in the window, once in the list – both must give `want`
  for (const c of CASES) {
    const want = c.want === 'blocked' ? SEED : c.want;
    test(`${c.title} · window: gives the expected ranges, also after a reload`, async ({ page }) => {
      await gotoReady(page, '/calendar');
      await page.locator(`[aria-label^="${c.range}, "][aria-label$=" – bearbeiten"]`).click();
      const dialog = page.getByRole('dialog', { name: new RegExp(`Zeitbereich ${c.range}`) });
      await expect(dialog).toBeVisible();
      if (c.from) await dialog.getByLabel('Von', { exact: true }).fill(c.from);
      if (c.to) await dialog.getByLabel('Bis', { exact: true }).fill(c.to);
      if (c.hint) await expect(dialog.getByText(c.hint, { exact: true })).toBeVisible();
      if (c.want === 'blocked') {
        await expect(dialog.getByRole('button', { name: 'Übernehmen', exact: true })).toBeDisabled();
        await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
      } else {
        await dialog.getByRole('button', { name: c.hint ? 'Übernehmen und anpassen' : 'Übernehmen', exact: true }).click();
      }
      await expect(dialog).toHaveCount(0);
      await gotoReady(page, '/settings');
      expect(await listRanges(page), 'window').toEqual(want);
    });

    test(`${c.title} · list: the same ranges as the window, the window's hint while typing, also after a reload`, async ({ page }) => {
      await gotoReady(page, '/settings');
      await runInList(page, c, false);
      // a refused draft stays in its field (it is not stored): the stored state shows after the reload below
      // the row saves a task after the focus left it
      if (c.want !== 'blocked') await expect.poll(() => listRanges(page), { message: 'list = window' }).toEqual(want);
      else {
        // red as before, nothing saved; the typed form stays with the window's reason
        await expect(listField(page, c.range, 'Bis')).toHaveValue(c.to!);
        await expect(page.getByText(`${c.hint} – wird nicht gespeichert`, { exact: true })).toBeVisible();
      }
      await gotoReady(page, '/settings');
      expect(await listRanges(page), 'after a reload').toEqual(want);
    });
  }

  test('one save, one undo entry: „Rückgängig“ brings the range and the fitted neighbour back together', async ({ page }) => {
    await gotoReady(page, '/settings');
    await typeInList(page, listField(page, 'Vormittag', 'Bis'), '13:30', 'Nachmittagsschicht beginnt dann 13:30', false);
    await expect(page.getByRole('alert')).toContainText('Zeitbereich geändert, Nachbar angepasst');
    expect(await listRanges(page)).toEqual(CASES[1].want);
    await page.getByRole('alert').getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => listRanges(page)).toEqual(SEED);
    await gotoReady(page, '/settings');
    expect(await listRanges(page), 'after a reload').toEqual(SEED);
  });

  test('R13-KB1-B2: Von and Bis of one row are one save – one „Rückgängig“ restores both and the neighbour', async ({ page }) => {
    await gotoReady(page, '/settings');
    const c = CASES.find((k) => k.toFirst)!;
    await runInList(page, c, false);
    await expect(page.getByRole('alert')).toContainText('Zeitbereich geändert, Nachbar angepasst');
    await expect.poll(() => listRanges(page)).toEqual(c.want);
    await page.getByRole('alert').getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => listRanges(page)).toEqual(SEED);
  });
});

test.describe('Zeitbereiche: Liste am Handy (r13-kb1, KB1-E1)', { tag: ['@mobile', '@einstellungen', '@handy'] }, () => {
  test('390: the neighbour’s new start is named while typing and readable; the save fits it; one tap on „Rückgängig“ undoes both', async ({ page }) => {
    await gotoReady(page, '/settings');
    const bis = listField(page, 'Vormittag', 'Bis');
    await bis.scrollIntoViewIfNeeded();
    await bis.tap();
    await bis.fill('13:30');
    await expectLesbar(page.getByText('Nachmittagsschicht beginnt dann 13:30', { exact: true }));
    await bis.press('Enter');
    await expect(bis).not.toBeFocused();
    await expect.poll(() => listRanges(page)).toEqual(CASES[1].want);
    const undo = page.getByRole('button', { name: 'Rückgängig', exact: true });
    await expectTouchZiel(undo);
    await undo.tap();
    await expect.poll(() => listRanges(page)).toEqual(SEED);
  });

  test('390: a neighbour below 15 min stays red with the window’s reason, readable; nothing saved', async ({ page }) => {
    await gotoReady(page, '/settings');
    await runInList(page, CASES[3], true);
    await expectLesbar(page.getByText(`${CASES[3].hint} – wird nicht gespeichert`, { exact: true }));
    await gotoReady(page, '/settings');
    expect(await listRanges(page)).toEqual(SEED);
  });
});

test.describe('Zeitbereiche: Liste am iPad (r13-kb1, KB1-E1)', { tag: ['@ipad', '@einstellungen'] }, () => {
  test('820: hint and refusal readable; the fields stay 44 px', async ({ page }) => {
    await gotoReady(page, '/settings');
    const bis = listField(page, 'Vormittag', 'Bis');
    await bis.scrollIntoViewIfNeeded();
    await bis.tap();
    await bis.fill('13:30');
    await expectLesbar(page.getByText('Nachmittagsschicht beginnt dann 13:30', { exact: true }));
    await expectTouchZiel(bis);
    await bis.fill('16:50');
    await expectLesbar(page.getByText(`${CASES[3].hint} – wird nicht gespeichert`, { exact: true }));
    await bis.press('Enter');
    await gotoReady(page, '/settings');
    expect(await listRanges(page)).toEqual(SEED);
  });
});
