// The text rules of the styled web field (r13-u14; CodeMirrorField.web.tsx) on CodeMirror's state alone – no view, no DOM, so
// Vitest checks them (tests/unit/codeMirrorText.test.ts). Imported only by the web field (natively not bundled).
// - A text set by the host (a document loaded, a foreign version adopted, a draft discarded) goes in as the smallest
//   replacement, is not reported back as typing and starts a new undo history – as a value set on the textarea does: Strg+Z never
//   brings back a text that was not typed in this field (R13-U14-B2).
// - A change over the host's size limit (UTF-8 bytes) is refused before it lands; the selection maps back. The text's size is
//   kept along per change (a 200-kB document is not counted again per keystroke).

import { history, isolateHistory } from '@codemirror/commands';
import { Annotation, type Compartment, EditorState, type Extension, StateField, Transaction, type TransactionSpec } from '@codemirror/state';

import { utf8Size } from '@/core/domain/markdownBlocks';
import { replacementOf, type TextState } from '@/core/domain/markdownEdit';

/** A change set by the host (its value), not typed: not reported back as a change, never refused. */
export const FROM_HOST = Annotation.define<boolean>();

/** A string offset as a position in a text of `length` (offsets and positions are the same: line breaks are `\n`). */
export const clampTo = (length: number, offset: number) => Math.max(0, Math.min(length, offset));

/** The undo history in its slot (a host text replaces it with a new one). */
export const historyIn = (slot: Compartment): Extension => slot.of(history());

/**
 * The host's text into the field: the smallest replacement without an undo step, the history removed with it – and the second
 * spec puts a new, empty history back. null: the field shows `value` already.
 */
export function hostText(state: EditorState, value: string, slot: Compartment): [TransactionSpec, TransactionSpec] | null {
  const now = state.sliceDoc();
  if (now === value) return null;
  const r = replacementOf(now, value);
  return [
    { changes: { from: r.from, to: r.to, insert: r.insert }, annotations: [FROM_HOST.of(true), Transaction.addToHistory.of(false)], effects: slot.reconfigure([]) },
    { effects: slot.reconfigure(history()) },
  ];
}

/**
 * An edit of the toolbar, a key (Strg/Cmd+B …) or a paste as ONE undo step of its own: the smallest replacement and the new
 * selection, isolated in the history – CodeMirror would join it with typing right before or after it (within 500 ms) into one
 * step; the textarea it replaced kept them apart (R13-U14-B6).
 */
export function oneEdit(state: EditorState, next: TextState): TransactionSpec {
  const r = replacementOf(state.sliceDoc(), next.text);
  const changes = r.from === r.to && !r.insert ? [] : [{ from: r.from, to: r.to, insert: r.insert }];
  const length = next.text.length;
  return { changes, selection: { anchor: clampTo(length, next.start), head: clampTo(length, next.end) }, scrollIntoView: true, userEvent: 'input', annotations: isolateHistory.of('full') };
}

/** How many UTF-8 bytes a transaction adds (negative: removes) – counted over its changes only. */
function bytesAdded(tr: Transaction): number {
  let delta = 0;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    delta += utf8Size(inserted.toString()) - utf8Size(tr.startState.sliceDoc(fromA, toA));
  });
  return delta;
}

/** The text's size in UTF-8 bytes, kept along per change. */
export const docBytes = StateField.define<number>({
  create: (state) => utf8Size(state.sliceDoc()),
  update: (bytes, tr) => (tr.docChanged ? bytes + bytesAdded(tr) : bytes),
});

/**
 * Refuses a change that would make the text larger than `maxBytes()` UTF-8 bytes (undefined: no limit) and calls `onRefused`;
 * changes set by the host pass.
 */
export function sizeLimit(maxBytes: () => number | undefined, onRefused: () => void): Extension {
  return [
    docBytes,
    EditorState.changeFilter.of((tr) => {
      const max = maxBytes();
      if (max === undefined || tr.annotation(FROM_HOST)) return true;
      if (tr.startState.field(docBytes) + bytesAdded(tr) <= max) return true;
      onRefused();
      return false;
    }),
  ];
}
