// The words of the menus (r14-gf17, Auftrag runde14-1.0.1 Paket GF17 requirements 1, 5 and 7; Systemanalyse N222 Überläufe Fund 6
// „K…“, Konsistenz K13, K16): a hint names a key, a current value is the row's `value`; the pinboard card's field window shows its
// values; one table of action names; the toast of a new item names its kind; the calendar's jump says „Heute“ in „Tag“ and
// „3 Tage“. The static case reads the two menus the requirement names: every `hint` there is a key.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createdLabel } from '@/core/domain/itemKind';
import { ACTION_NAMES, cardFieldValues, chooseRowName, isKeyHint, LIES_THERE, NEEDS_DAY_TEXT } from '@/core/domain/menuText';
import { HEAD_TEXT, navJumpText } from '@/core/layout/calendarHead';

/**
 * The menus of GF17 requirement 1; r14-bg (E31, R14-GF17-G6): the item menu and the column head's menu (ItemMenu.tsx: „Titel
 * bearbeiten“ and „Umbenennen“ without a gesture as hint).
 */
const MENU_FILES = ['src/ui/app/labelMenu.ts', 'src/ui/canvas/CanvasCardMenu.tsx', 'src/ui/app/ItemMenu.tsx'];

/**
 * The `hint` expressions of a source that are not a key: `hint: '<key>'` or `hint: touch ? undefined : '<key>'` pass (the key as
 * a string or template literal, `${MOD_KEY}` read as „Strg“), and so does `hint: touch ? undefined : r.hint` (the rows' own hints
 * handed on, checked where they are written); anything else – a name, a week, a count, a gesture – is listed.
 */
function valueHints(source: string): string[] {
  // (r14-bf: SHIFT_KEY as well, read as „Umschalt“)
  const text = source.replace(/\$\{MOD_KEY\}/g, 'Strg').replace(/\$\{SHIFT_KEY\}/g, 'Umschalt');
  const out: string[] = [];
  for (const m of text.matchAll(/\bhint:\s*([^,}\n]+)/g)) {
    const expr = m[1].trim().replace(/^touch\s*\?\s*undefined\s*:\s*/, '');
    if (/^\w+\.hint$/.test(expr)) continue;
    const literal = expr.match(/^(['`])([^'`]*)\1$/);
    if (!literal || !isKeyHint(literal[2])) out.push(m[0].trim());
  }
  return out;
}

describe('menu words (GF17)', () => {
  it('isKeyHint: keys and shortcuts pass, values and gestures do not', () => {
    for (const key of ['D', 'I', 'H', '1', 'Enter', 'Entf', 'Esc', 'Strg+D', '⌘+D', '⇧D', 'Umschalt+D', 'Alt+1', 'Alt+0', 'F10']) expect(isKeyHint(key), key).toBe(true);
    for (const value of ['Langfristige Planung 12x', 'KW 47', 'Mi 18. Nov', 'keiner', 'keine', NEEDS_DAY_TEXT, 'leer', 'bald', 'JSON', LIES_THERE, '']) expect(isKeyHint(value), value).toBe(false);
    // r14-bg (E31; N237; L-78: until 1.0.2 „Klick“ and „Doppelklick“ passed as keys): a gesture is no key
    for (const gesture of ['Klick', 'Doppelklick', 'Rechtsklick', 'Halten', 'Strg+Klick']) expect(isKeyHint(gesture), gesture).toBe(false);
  });

  it('cardFieldValues: week, day, time range, column and documents of an item card', () => {
    expect(cardFieldValues({ week: '2026-W47', date: '2026-11-18', rangeName: 'Vormittag', columnName: 'Interessen, Projekte und Weiterbildung', docs: 2 })).toEqual({
      week: 'KW 47',
      day: 'Mi 18. Nov',
      range: 'Vormittag',
      column: 'Interessen, Projekte und Weiterbildung',
      docs: '2',
    });
    // without a day: no range is possible yet; with a day and no range: „keiner“
    expect(cardFieldValues({ week: '2026-W47', docs: 0 })).toEqual({ week: 'KW 47', day: 'kein Tag', range: NEEDS_DAY_TEXT, column: undefined, docs: 'keine' });
    expect(cardFieldValues({ week: '2026-W47', date: '2026-11-18', docs: 0 }).range).toBe('keiner');
  });

  it('labelMenu, CanvasCardMenu and ItemMenu use `hint` for keys only (values are `value`, gestures nothing)', () => {
    for (const file of MENU_FILES) {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      expect(valueHints(source), file).toEqual([]);
    }
  });

  it('counter-case: a value as hint is found (the old „Kategorie“ row and the field window)', () => {
    expect(valueHints("    label: 'Kategorie',\n    hint: current?.name,\n")).toEqual(['hint: current?.name']);
    expect(valueHints("{ key: 'f-week', label: 'Woche', hint: weekLabel(item.week), ruleBefore: true }")).toEqual(['hint: weekLabel(item.week)']);
    expect(valueHints("{ key: 'f-range', hint: MOVE_NEEDS_DAY }")).toEqual(['hint: MOVE_NEEDS_DAY']);
    expect(valueHints("{ key: 'edit', hint: touch ? undefined : 'Enter' }, { key: 'dup', hint: touch ? undefined : `${MOD_KEY}+D` }")).toEqual([]);
    // r14-bg: a gesture as hint (the column head's „Umbenennen“ until 1.0.2) is found; handing on a row's own hint passes
    expect(valueHints("{ Icon: Pencil, label: 'Umbenennen', hint: 'Doppelklick', onPress }")).toEqual(["hint: 'Doppelklick'"]);
    expect(valueHints('entries = rows.map((r) => ({ ...r, hint: touch ? undefined : r.hint }));')).toEqual([]);
  });

  it('one table of action names for details and menus (K16)', () => {
    // r14-ma1 (E53, Robin N283): „Auswählen“ and „Abwählen“ of the element's menu (L-78)
    expect(ACTION_NAMES).toEqual({ duplicate: 'Duplizieren', duplicateNextWeek: 'Kopie nächste Woche', placeOnCanvas: 'Auf Pinnwand legen …', choose: 'Auswählen', unchoose: 'Abwählen', copyToCanvas: 'Auf Pinnwand kopieren …', moveToCanvas: 'Auf Pinnwand verschieben …', chooseAll: 'Alle auswählen' });
    // the details' chips and the item menu read the table – no own spelling of the same action left
    for (const file of ['src/ui/inspector/Inspector.tsx', 'src/ui/app/ItemMenu.tsx', 'src/ui/canvas/placeOnCanvas.ts']) {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      expect(source, file).not.toMatch(/label[=:]\s*["'](Kopie nächste Woche|In nächste Woche duplizieren|Auf Pinnwand …|Auf Pinnwand legen …)["']/);
    }
  });

  it('r14-ma1 (E53): the row of the multiple choice – none where the view has none, „Auswählen“, at a chosen element „Abwählen“', () => {
    expect(chooseRowName(false, false)).toBeNull();
    expect(chooseRowName(false, true)).toBeNull();
    expect(chooseRowName(true, false)).toBe('Auswählen');
    expect(chooseRowName(true, true)).toBe('Abwählen');
    // the element's menu takes the word from here: no own spelling in its file
    const source = readFileSync(join(process.cwd(), 'src/ui/app/ItemMenu.tsx'), 'utf8');
    expect(source).toContain('chooseRowName(');
    expect(source).not.toMatch(/label[=:]\s*["'](Auswählen|Abwählen)["']/);
  });

  it('the toast of a new item names its kind (K13)', () => {
    expect(createdLabel({})).toBe('Aufgabe angelegt');
    expect(createdLabel({ kind: 'event' })).toBe('Termin angelegt');
  });

  it('the calendar’s jump: „Aktuelle KW“ in the week, „Heute“ in „Tag“ and „3 Tage“ (K16)', () => {
    expect(navJumpText('week')).toEqual({ text: HEAD_TEXT.currentWeek, name: 'Zur aktuellen KW' });
    expect(navJumpText('day')).toEqual({ text: 'Heute', name: 'Zu heute' });
    expect(navJumpText('3day')).toEqual({ text: 'Heute', name: 'Zu heute' });
  });
});
