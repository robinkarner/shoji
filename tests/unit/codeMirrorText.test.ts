// The text rules of the styled web field (r13-u14; src/ui/markdown/codeMirrorText.ts) on CodeMirror's state: a text set by the
// host starts a new undo history – typed edits before it are not undone into the new text (R13-U14-B2) – and is not a typed
// change; a change over the size limit is refused before it lands, the selection maps back; host texts pass the limit.

import { undo, undoDepth } from '@codemirror/commands';
import { Compartment, EditorState, type TransactionSpec } from '@codemirror/state';
import { describe, expect, it, vi } from 'vitest';

import { FROM_HOST, historyIn, hostText, oneEdit, sizeLimit } from '@/ui/markdown/codeMirrorText';

/** A state with the field's history and size limit; `apply` dispatches like the view (one transaction after the other). */
function field(doc: string, maxBytes?: number) {
  const slot = new Compartment();
  const refused = vi.fn();
  let state = EditorState.create({ doc, extensions: [historyIn(slot), sizeLimit(() => maxBytes, refused)] });
  const apply = (spec: TransactionSpec) => {
    const tr = state.update(spec);
    state = tr.state;
    return tr;
  };
  const type = (at: number, text: string) => apply({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: 'input.type' });
  const undoOnce = () => undo({ state, dispatch: (tr) => (state = tr.state) });
  return { slot, refused, apply, type, undoOnce, get state() { return state; } };
}

describe('codeMirrorText (r13-u14)', () => {
  it('a typed edit is one step of the undo', () => {
    const f = field('Text');
    f.type(4, ' mehr');
    expect(undoDepth(f.state)).toBe(1);
    expect(f.undoOnce()).toBe(true);
    expect(f.state.sliceDoc()).toBe('Text');
  });

  it('a host text: the smallest replacement, marked as the host’s, and a new history – Strg+Z brings nothing back (R13-U14-B2)', () => {
    const f = field('Alt');
    f.type(3, ' getippt');
    expect(undoDepth(f.state)).toBe(1);
    const specs = hostText(f.state, 'Neu von woanders', f.slot)!;
    expect(specs).toHaveLength(2);
    const tr = f.apply(specs[0]);
    expect(tr.annotation(FROM_HOST)).toBe(true);
    f.apply(specs[1]);
    expect(f.state.sliceDoc()).toBe('Neu von woanders');
    expect(undoDepth(f.state)).toBe(0);
    expect(f.undoOnce()).toBe(false);
    expect(f.state.sliceDoc()).toBe('Neu von woanders');
    // typing after it is undone as usual
    f.type(3, '!');
    expect(f.undoOnce()).toBe(true);
    expect(f.state.sliceDoc()).toBe('Neu von woanders');
  });

  it('the same text from the host: nothing to do', () => {
    const f = field('gleich');
    expect(hostText(f.state, 'gleich', f.slot)).toBeNull();
  });

  it('over the size limit (UTF-8 bytes): refused before it lands, the selection maps back; within it, it lands', () => {
    const f = field('abc', 10);
    // ä is two bytes: 3 + 4 × 2 = 11 > 10
    f.type(3, 'ääää');
    expect(f.state.sliceDoc()).toBe('abc');
    expect(f.state.selection.main.head).toBe(3);
    expect(f.refused).toHaveBeenCalledTimes(1);
    f.type(3, 'äää');
    expect(f.state.sliceDoc()).toBe('abcäää');
    expect(f.refused).toHaveBeenCalledTimes(1);
  });

  it('a host text passes the limit (a document loaded is never refused); without a limit nothing is refused', () => {
    const f = field('a', 4);
    for (const spec of hostText(f.state, 'ein langer Text', f.slot)!) f.apply(spec);
    expect(f.state.sliceDoc()).toBe('ein langer Text');
    const g = field('a');
    g.type(1, 'x'.repeat(10_000));
    expect(g.state.doc.length).toBe(10_001);
    expect(g.refused).not.toHaveBeenCalled();
  });
  it('a toolbar or key edit is one undo step of its own – the typing right before and right after it are others (R13-U14-B6)', () => {
    const f = field('Anfang Ende');
    f.type(11, '!');
    // the toolbar's „Fett“ at the caret after „Anfang “, then a letter typed at once (all within CodeMirror's 500-ms grouping)
    f.apply(oneEdit(f.state, { text: 'Anfang  **fett**Ende!', start: 16, end: 16 }));
    expect(f.state.selection.main.head).toBe(16);
    f.type(16, 'X');
    expect(f.state.sliceDoc()).toBe('Anfang  **fett**XEnde!');
    f.undoOnce();
    expect(f.state.sliceDoc()).toBe('Anfang  **fett**Ende!');
    f.undoOnce();
    expect(f.state.sliceDoc()).toBe('Anfang Ende!');
    f.undoOnce();
    expect(f.state.sliceDoc()).toBe('Anfang Ende');
  });

  it('an edit that changes nothing in the text only sets the selection', () => {
    const f = field('gleich');
    const spec = oneEdit(f.state, { text: 'gleich', start: 1, end: 3 });
    f.apply(spec);
    expect(f.state.sliceDoc()).toBe('gleich');
    expect([f.state.selection.main.from, f.state.selection.main.to]).toEqual([1, 3]);
    expect(undoDepth(f.state)).toBe(0);
  });
});
