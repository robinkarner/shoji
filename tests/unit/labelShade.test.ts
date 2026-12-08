// r13-g19 (Robin N091 V399 „standardmäßig eine abstufung … pro etikette … im nachhinein änderbar“, N096 V413 „Regler Stufe 1–10“;
// G19-E3): the shade of a label in the core – the order of the defaults from its rule, the default of each label by the order of
// creation in its sequence (a column's labels; the labels without a column their own), the shade a new label stores, the edits that
// keep the later labels' defaults when a shade changes or a label goes (no tone changes without an action on its label), and the shade
// a card shows (0 without a shown label, also for a label of another column).

import { describe, expect, it } from 'vitest';

import {
  frozenShadePatches,
  LABEL_SHADES,
  labelShades,
  labelShadeToast,
  newLabel,
  newLabelShade,
  NO_SHADE,
  SHADE_ORDER,
  shadeOf,
  shadeOrderOf,
  shadePeers,
  shownShadeOf,
} from '../../src/core/domain/labels';
import type { Item, Label } from '../../src/core/domain/types';
import { validateLabel } from '../../src/core/domain/validate';

const T = 1_000;

/** A label of `columnId` (undefined: for every column) created at T + `at`. */
function label(id: string, columnId: string | undefined, at: number, extra: Partial<Label> = {}): Label {
  return { id, name: id.toUpperCase(), icon: 'star', ...(columnId ? { columnId } : {}), order: at, createdAt: T + at, updatedAt: T + at, ...extra };
}

function item(id: string, columnId: string, labelId?: string): Pick<Item, 'labelId' | 'columnId'> {
  return { columnId, ...(labelId ? { labelId } : {}) };
}

const shadesBy = (labels: Label[]) => labels.map((l) => shadeOf(l, labels));

describe('the order of the default shades (G19-E3)', () => {
  it('1–10, 0 is the tone without a category', () => {
    expect(LABEL_SHADES).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(NO_SHADE).toBe(0);
  });

  it('computed from the rule: 5 first, then the farthest from the taken ones and 0 (a tie: the stronger), 10 and 1 last', () => {
    expect(shadeOrderOf(LABEL_SHADES, 5)).toEqual([5, 9, 7, 3, 8, 6, 4, 2, 10, 1]);
    expect(SHADE_ORDER).toEqual([5, 9, 7, 3, 8, 6, 4, 2, 10, 1]);
    // the rule, not a table: another range or start gives its own order
    expect(shadeOrderOf([1, 2, 3, 4, 5], 3)).toEqual([3, 4, 2, 5, 1]);
  });
});

describe('the default shade of a label (G19-E3)', () => {
  it('a column’s labels in the order of creation take 5, 9, 7, … – not in the order of the list', () => {
    const a = label('a', 'uni', 0);
    const b = label('b', 'uni', 1, { order: 9 });
    const c = label('c', 'uni', 2, { order: -1 });
    expect(shadesBy([c, a, b])).toEqual([7, 5, 9]);
  });

  it('a stored shade wins; a later label without one takes the first default no earlier label bears', () => {
    const a = label('a', 'uni', 0, { shade: 9 });
    const b = label('b', 'uni', 1);
    const c = label('c', 'uni', 2);
    // a bears 9: b takes 5, c then 7
    expect(shadesBy([a, b, c])).toEqual([9, 5, 7]);
    // an earlier label counts, a later one's stored shade does not (c stores 5 – b still takes 5)
    const c5 = { ...c, shade: 5 };
    expect(shadesBy([a, b, c5])).toEqual([9, 5, 5]);
  });

  it('the same moment: the id decides', () => {
    const x = label('x', 'uni', 0);
    const y = label('y', 'uni', 0);
    expect(shadeOf(y, [y, x])).toBe(9);
    expect(shadeOf(x, [y, x])).toBe(5);
  });

  it('all ten borne: from the front again (12 labels: 5, 9, …, 1, 5, 9)', () => {
    const twelve = Array.from({ length: 12 }, (_, i) => label(`l${String(i).padStart(2, '0')}`, 'uni', i));
    expect(shadesBy(twelve)).toEqual([5, 9, 7, 3, 8, 6, 4, 2, 10, 1, 5, 9]);
  });

  it('only the label’s own sequence counts: other columns and the labels for every column have their own', () => {
    const uniA = label('uniA', 'uni', 0);
    const sportA = label('sportA', 'sport', 1);
    const allA = label('allA', undefined, 2);
    const uniB = label('uniB', 'uni', 3);
    const allB = label('allB', undefined, 4);
    const every = [uniA, sportA, allA, uniB, allB];
    expect(every.map((l) => shadeOf(l, every))).toEqual([5, 5, 5, 9, 9]);
    // a column's choice holds its labels and the ones for every column – each still counts only in its sequence
    expect(shadePeers(every, 'uni').map((l) => l.id)).toEqual(['uniA', 'uniB']);
    expect(shadePeers(every, undefined).map((l) => l.id)).toEqual(['allA', 'allB']);
    expect(labelShades(every)).toEqual(new Map([['uniA', 5], ['sportA', 5], ['allA', 5], ['uniB', 9], ['allB', 9]]));
  });

  it('an invalid stored shade counts as none', () => {
    const a = label('a', 'uni', 0, { shade: 11 });
    const b = label('b', 'uni', 1, { shade: 2.5 });
    expect(shadesBy([a, b])).toEqual([5, 9]);
  });
});

describe('a new label stores its shade (G19-E3, requirement 3)', () => {
  it('the default of the turn after all labels of its column – stored, valid', () => {
    expect(newLabelShade([])).toBe(5);
    const a = label('a', 'uni', 0, { shade: 5 });
    const b = label('b', 'uni', 1);
    expect(newLabelShade([a, b])).toBe(7);
    const fresh = newLabel({ id: 'n', columnId: 'uni', name: 'Referat' }, [a, b], T + 5)!;
    expect(fresh.shade).toBe(7);
    expect(validateLabel(fresh)).toEqual([]);
    // the new label is the latest: it changes no earlier label's shade
    expect(shadesBy([a, b, fresh])).toEqual([5, 9, 7]);
  });
});

describe('keeping the later labels’ defaults (G19-E3: frozenShadePatches)', () => {
  const a = label('a', 'uni', 0);
  const b = label('b', 'uni', 1);
  const c = label('c', 'uni', 2, { shade: 3 });
  const d = label('d', 'uni', 3);
  const own = [a, b, c, d];

  it('changing a shade: every later label without one stores the shade it shows now; earlier and stored ones stay', () => {
    expect(shadesBy(own)).toEqual([5, 9, 3, 7]);
    const edits = frozenShadePatches(own, 'a', T + 50);
    expect(edits.map((e) => [e.id, e.after?.shade])).toEqual([
      ['b', 9],
      ['d', 7],
    ]);
    for (const e of edits) {
      expect(e.before?.shade).toBeUndefined();
      expect(e.after?.updatedAt).toBe(T + 50);
    }
    // after the change of a (to 9) with the frozen edits: b and d keep their tones
    const after = [{ ...a, shade: 9 }, ...own.slice(1).map((l) => edits.find((e) => e.id === l.id)?.after ?? l)] as Label[];
    expect(shadesBy(after)).toEqual([9, 9, 3, 7]);
    // without the frozen edits b would have moved (the counter case)
    expect(shadesBy([{ ...a, shade: 9 }, b, c, d])).toEqual([9, 5, 3, 7]);
  });

  it('removing a label: the later ones keep theirs; 0 other tones change', () => {
    const edits = frozenShadePatches(own, 'b', T + 50);
    expect(edits.map((e) => [e.id, e.after?.shade])).toEqual([['d', 7]]);
    const before = labelShades(own);
    const rest = [a, c, edits[0].after!];
    const after = labelShades(rest);
    for (const l of rest) expect(after.get(l.id), l.id).toBe(before.get(l.id));
    // without the frozen edit d would have moved up to 9 (the counter case)
    expect(labelShades([a, c, d]).get('d')).toBe(9);
  });

  it('the latest label or an unknown id: nothing to keep', () => {
    expect(frozenShadePatches(own, 'd', T)).toEqual([]);
    expect(frozenShadePatches(own, 'zz', T)).toEqual([]);
  });
});

describe('the shade a card shows (G19-E1, requirement 4)', () => {
  const uniA = label('uniA', 'uni', 0);
  const uniB = label('uniB', 'uni', 1, { shade: 2 });
  const allA = label('allA', undefined, 2);
  const labels = new Map([uniA, uniB, allA].map((l) => [l.id, l] as const));
  const shades = labelShades(labels.values());

  it('its shown label’s shade; none: 0', () => {
    expect(shownShadeOf(labels, item('x', 'uni', 'uniA'), shades)).toBe(5);
    expect(shownShadeOf(labels, item('x', 'uni', 'uniB'), shades)).toBe(2);
    expect(shownShadeOf(labels, item('x', 'uni'), shades)).toBe(NO_SHADE);
    expect(shownShadeOf(labels, item('x', 'uni', 'gone'), shades)).toBe(NO_SHADE);
  });

  it('a label of another column shows nowhere: the tone without a category (0)', () => {
    expect(shownShadeOf(labels, item('x', 'sport', 'uniA'), shades)).toBe(NO_SHADE);
  });

  it('a label for every column: its shade in whatever column the card stands (the tone from the card’s column colour)', () => {
    expect(shownShadeOf(labels, item('x', 'uni', 'allA'), shades)).toBe(5);
    expect(shownShadeOf(labels, item('x', 'sport', 'allA'), shades)).toBe(5);
  });

  it('the toast of a new shade', () => {
    expect(labelShadeToast('Prüfung', 7)).toBe('Kategorie „Prüfung“: Stufe 7');
  });
});
