// r13-g16 (Robin N098 V420; Auftrag runde13-gestaltung, Paket G16): the list structure as the reader reads it (CommonMark like
// md4c) – markers and their content column, depth and parent per line, lazy and continuation lines, fences, a paragraph ending
// the list, an ordered list after a paragraph only from 1.

import { describe, expect, it } from 'vitest';

import { itemMarker, leadColumns, listRole, type ListRole, newListState } from '../../src/core/domain/markdownLists';

/** The role of every line, compact: „i<depth>^<parent>“ an item, „in<owner>“ (lazy „lz<owner>“) inside, „_“ blank, „-“ outside. */
function roles(text: string): string[] {
  const st = newListState();
  return text.split('\n').map((l, i) => {
    const r: ListRole = listRole(st, l, i);
    if (r.kind === 'item') return `i${r.depth}^${r.parent}`;
    if (r.kind === 'inside') return `${r.lazy ? 'lz' : 'in'}${r.owner}`;
    return r.kind === 'blank' ? '_' : '-';
  });
}

describe('itemMarker', () => {
  it('bullets, numbers with „.“ and „)“, tasks: indentation and content column (CommonMark)', () => {
    expect(itemMarker('- a')).toMatchObject({ indent: 0, lead: 0, bullet: '-', content: 2, empty: false });
    expect(itemMarker('  * a')).toMatchObject({ indent: 2, bullet: '*', content: 4 });
    expect(itemMarker('12. a')).toMatchObject({ digits: '12', delim: '.', content: 4 });
    expect(itemMarker('    1) a')).toMatchObject({ indent: 4, digits: '1', delim: ')', content: 7 });
    expect(itemMarker('- [ ] a')).toMatchObject({ content: 2, empty: false });
    expect(itemMarker('\t- a')).toMatchObject({ indent: 4, lead: 1, content: 6 });
  });

  it('an empty item (only the marker, a task box) and 5 spaces after the marker (code inside): one column past the marker', () => {
    expect(itemMarker('- ')).toMatchObject({ content: 2, empty: true });
    expect(itemMarker('- [ ] ')).toMatchObject({ empty: true });
    expect(itemMarker('-      code')).toMatchObject({ content: 2 });
  });

  it('no item: no space after the marker, a thematic break, text', () => {
    expect(itemMarker('-a')).toBeUndefined();
    expect(itemMarker('- - -')).toBeUndefined();
    expect(itemMarker('Text')).toBeUndefined();
    expect(itemMarker('1.5 kg')).toBeUndefined();
  });

  it('leadColumns: a tab to the next multiple of 4', () => {
    expect(leadColumns('  \tx')).toBe(4);
    expect(leadColumns('x')).toBe(0);
  });
});

describe('listRole', () => {
  it('depth and parent: a sub-item reaches its parent’s content column, at most three columns past it', () => {
    expect(roles('- a\n    - b\n        - c\n    - d\n- e')).toEqual(['i0^-1', 'i1^0', 'i2^1', 'i1^0', 'i0^-1']);
    expect(roles('- a\n  - b\n1. c\n  2. d\n   3. e')).toEqual(['i0^-1', 'i1^0', 'i0^-1', 'i0^-1', 'i0^-1']);
  });

  it('blank lines stay inside the list; a paragraph without indentation after one ends it; continuation lines belong to their item', () => {
    expect(roles('- a\n\n  weiter\n- b\n\nText')).toEqual(['i0^-1', '_', 'in0', 'i0^-1', '_', '-']);
  });

  it('a lazy line continues the paragraph above; a heading or a quote is never lazy', () => {
    expect(roles('- a\nlazy\n# T')).toEqual(['i0^-1', 'lz0', '-']);
    expect(roles('- a\n> q')).toEqual(['i0^-1', '-']);
  });

  it('a marker 4 columns past the content is no item; an ordered list after a paragraph starts only with 1', () => {
    expect(roles('- a\n          - b')).toEqual(['i0^-1', 'in0']);
    expect(roles('Absatz\n2. b\n\n2. c')).toEqual(['-', '-', '-', 'i0^-1']);
    expect(roles('- a\n    2. b\n    1. c')).toEqual(['i0^-1', 'in0', 'i1^0']);
  });

  it('R13-G16-B3: the 4 columns count from the content of the item the marker would stand in, not from the deepest one', () => {
    // „    - c“ does not reach the content of „  2. b“ (column 5); at the margin 4 columns are too many – a lazy line of „b“ (md4c)
    expect(roles('1. a\n  2. b\n    - [ ] c\n- [ ] d')).toEqual(['i0^-1', 'i0^-1', 'lz1', 'i0^-1']);
    // after a blank line the same line is indented code: it ends the list
    expect(roles('1. a\n  2. b\n\n    - c')).toEqual(['i0^-1', 'i0^-1', '_', '-']);
    // a marker that reaches the item's content stays a sub-item
    expect(roles('1. a\n  2. b\n     - c')).toEqual(['i0^-1', 'i0^-1', 'i1^1']);
  });

  it('r13-ms1 (R13-K5-D16): „- Milch“ and „- Brot“ are two items of one list; a sub-item with four spaces is level 1', () => {
    expect(roles('- Milch\n- Brot')).toEqual(['i0^-1', 'i0^-1']);
    expect(roles('- Milch\n    - fettarm\n- Brot')).toEqual(['i0^-1', 'i1^0', 'i0^-1']);
  });

  it('a fence: its lines are code (inside the item it stands in), never items', () => {
    expect(roles('```\n- a\n```\n- b')).toEqual(['-', '-', '-', 'i0^-1']);
    expect(roles('- a\n  ```\n  - x\n  ```\n  - b')).toEqual(['i0^-1', 'in0', 'in0', 'in0', 'i1^0']);
  });
});
