// What the editor's writing comfort (textEdit.web.ts: HTML pasted as Markdown, images pasted or dropped) needs of a writing field
// (r13-u14): the textarea wrapped, or the styled field's handle (CodeMirrorField.web.tsx) as it is – one shape, so the comfort is
// wired once for both.

import type { TextState } from '@/core/domain/markdownEdit';

export interface EditableField {
  readonly value: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  readonly isConnected: boolean;
  focus(): void;
  /** Listens to `type` on the field before its own handling; returns the removal. */
  listen<K extends 'paste' | 'dragover' | 'drop'>(type: K, fn: (e: HTMLElementEventMap[K]) => void): () => void;
  /** `next` as one edit with an undo step; false: refused (the caller sets the text). */
  edit(next: TextState): boolean;
}
