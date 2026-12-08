// Web side of the editor's writing comfort (r12c/p16a requirement 4b): an edit of the core (markdownEdit.ts) goes into the
// textarea as ONE native edit (execCommand 'insertText' over the replaced range) – the browser's own text undo (Strg+Z inside the
// field) keeps working and the field reports the change like typing (RN-Web onChange). HTML from the clipboard becomes Markdown
// (paste listener on the textarea; RN-Web forwards no onPaste). Strg/Cmd+E switches Lesen | Schreiben also while reading (no field
// then): a document listener of the editor whose part of the page has the focus – or, with the focus on the page itself, the
// editor of the visible page variant.
// r13-u14: the same comfort for the styled field (CodeMirror 6, CodeMirrorField.web.tsx): both are an EditableField – the
// textarea wrapped, the styled field's handle as it is (its listeners run before CodeMirror's own, its edit is one step of its
// undo).

import { type RefObject, useCallback, useEffect, useRef } from 'react';

import { htmlToMarkdown, replacementOf, type TextState } from '@/core/domain/markdownEdit';
import type { AssetSource } from '@/core/domain/types';
import { insertImageLinks } from '@/core/media/assets';
import { pickImages } from '@/platform/assets';
import type { ImageSourceInput } from '@/platform/assets/types';
import { inHiddenScene } from '@/ui/common/useKeyboardShortcuts';

import type { EditableField } from './editableField';
import type { ImageInputHandlers } from './imageInput';

export type { EditableField } from './editableField';

function asTextarea(node: unknown): HTMLTextAreaElement | null {
  return node && typeof (node as HTMLTextAreaElement).setSelectionRange === 'function' && typeof (node as HTMLTextAreaElement).addEventListener === 'function' ? (node as HTMLTextAreaElement) : null;
}

const isEditable = (node: unknown): node is EditableField => !!node && typeof (node as EditableField).edit === 'function' && typeof (node as EditableField).listen === 'function';

/** The field behind a ref: the styled field's handle as it is, a textarea wrapped. */
function asField(node: unknown): EditableField | null {
  if (isEditable(node)) return node;
  const t = asTextarea(node);
  if (!t) return null;
  return {
    get value() {
      return t.value;
    },
    get selectionStart() {
      return t.selectionStart;
    },
    get selectionEnd() {
      return t.selectionEnd;
    },
    get isConnected() {
      return t.isConnected;
    },
    focus: () => t.focus(),
    listen: (type, fn) => {
      t.addEventListener(type, fn as EventListener);
      return () => t.removeEventListener(type, fn as EventListener);
    },
    edit: (next) => textareaEdit(t, next),
  };
}

/**
 * Puts `next` into the field as one native edit and selects its selection. false: no field or the browser refused the command –
 * the caller sets the text itself (then without the browser's undo step). The styled field takes it as one step of its undo.
 */
export function applyTextEdit(node: unknown, next: TextState): boolean {
  if (isEditable(node)) return node.edit(next);
  const field = asTextarea(node);
  return field ? textareaEdit(field, next) : false;
}

function textareaEdit(field: HTMLTextAreaElement, next: TextState): boolean {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  const prev = field.value;
  const r = replacementOf(prev, next.text);
  if (r.from !== r.to || r.insert) {
    field.setSelectionRange(r.from, r.to);
    // insertText with an empty string does not delete in every browser: 'delete' removes the selected range
    // execCommand is deprecated, but the one way to edit a textarea with an undo step of the browser
    const ok = r.insert ? document.execCommand('insertText', false, r.insert) : document.execCommand('delete');
    if (!ok || field.value !== next.text) return false;
  }
  field.setSelectionRange(next.start, next.end);
  return true;
}

/** Puts the caret (or a selection) into the field once it shows `text` (after a fallback edit set the text through React). */
export function selectInField(node: unknown, start: number, end: number): void {
  const field = asTextarea(node);
  if (field) field.setSelectionRange(start, end);
}

/**
 * Paste with text/html: the HTML as Markdown at the selection (one native edit); text/plain and everything else as the browser
 * pastes it. `enabled` while the field is mounted.
 */
export function usePasteAsMarkdown(inputRef: RefObject<unknown>, enabled: boolean, onFallback: (next: TextState) => void): void {
  const fallback = useRef(onFallback);
  useEffect(() => {
    fallback.current = onFallback;
  });
  useEffect(() => {
    const field = enabled ? asField(inputRef.current) : null;
    if (!field) return;
    const onPaste = (e: ClipboardEvent) => {
      // r13-s6: image files of the clipboard are media (useImageInput); a copied picture often brings an HTML <img> along; a
      // plain text with `data:` images is made media there too (R13-S6-B4)
      if (imageFilesOf(e.clipboardData).length || holdsDataImages(e.clipboardData?.getData('text/plain'))) return;
      const html = e.clipboardData?.getData('text/html');
      if (!html) return;
      const markdown = htmlToMarkdown(html);
      if (!markdown.trim()) return; // nothing usable in the HTML: the plain text as usual
      e.preventDefault();
      const start = field.selectionStart;
      const end = field.selectionEnd;
      const text = field.value.slice(0, start) + markdown + field.value.slice(end);
      const caret = start + markdown.length;
      const next = { text, start: caret, end: caret };
      if (!field.edit(next)) fallback.current(next);
    };
    return field.listen('paste', onPaste);
  }, [inputRef, enabled]);
}

/** The image files of a clipboard or a drop (r13-s6): files with an image type. */
function imageFilesOf(data: DataTransfer | null | undefined): File[] {
  return Array.from(data?.files ?? []).filter((f) => f.type.toLowerCase().startsWith('image/'));
}

/** Does a drag carry files? (a text drag inside the field keeps the browser's behaviour) */
const carriesFiles = (data: DataTransfer | null | undefined) => Array.from(data?.types ?? []).includes('Files');

/** A pasted plain text that holds a `data:` image link (R13-S6-B4). */
const holdsDataImages = (text: string | undefined) => !!text && text.includes('data:image/') && text.includes('![');

/**
 * Images into the field (r13-s6 requirements 3 and 4): pasted image files, files dropped on the field and the picker the
 * returned function opens. `add` makes them media and gives their links; they go in at the field's selection as paragraphs of
 * their own – one native edit (the browser's text undo keeps it), else through `onFallback`. A pasted plain text with `data:`
 * images goes in with the app's links instead (R13-S6-B4). While the images are made smaller `onBusy` says how many (R13-S6-B2).
 * `enabled` while the field is mounted. A field gone meanwhile (switched to reading) gets nothing; its media stay without a link
 * until their cleanup.
 */
export function useImageInput(inputRef: RefObject<unknown>, enabled: boolean, handlers: ImageInputHandlers, onFallback: (next: TextState) => void): () => void {
  const latest = useRef({ handlers, onFallback });
  useEffect(() => {
    latest.current = { handlers, onFallback };
  });
  const busy = useRef(0);
  const working = useCallback(async <T>(count: number, job: () => Promise<T>): Promise<T> => {
    busy.current += count;
    latest.current.handlers.onBusy(busy.current);
    try {
      return await job();
    } finally {
      busy.current -= count;
      latest.current.handlers.onBusy(busy.current);
    }
  }, []);
  const insert = useCallback(
    async (field: EditableField, inputs: ImageSourceInput[], source: AssetSource) => {
      const links = await working(inputs.length, () => latest.current.handlers.add(inputs, source));
      if (links.length === 0 || !field.isConnected) return;
      // the selection as it is now (the person may have typed on while the image was made smaller)
      field.focus();
      const next = insertImageLinks(field.value, field.selectionStart, field.selectionEnd, links);
      if (!field.edit(next)) latest.current.onFallback(next);
    },
    [working],
  );
  const insertText = useCallback(
    async (field: EditableField, text: string, start: number, end: number) => {
      const markdown = await working(1, () => latest.current.handlers.convertText(text));
      if (!field.isConnected) return;
      field.focus();
      // at the selection of the paste (typed on meanwhile: at the caret now)
      const same = field.selectionStart === start && field.selectionEnd === end;
      const a = same ? start : field.selectionStart;
      const b = same ? end : field.selectionEnd;
      const caret = a + markdown.length;
      const next = { text: field.value.slice(0, a) + markdown + field.value.slice(b), start: caret, end: caret };
      if (!field.edit(next)) latest.current.onFallback(next);
    },
    [working],
  );
  useEffect(() => {
    const field = enabled ? asField(inputRef.current) : null;
    if (!field) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = imageFilesOf(e.clipboardData);
      if (files.length === 0) {
        const plain = e.clipboardData?.getData('text/plain');
        if (!holdsDataImages(plain)) return;
        e.preventDefault();
        void insertText(field, plain!, field.selectionStart, field.selectionEnd);
        return;
      }
      e.preventDefault();
      void insert(field, files.map(asInput), 'paste');
    };
    const onDragOver = (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer)) return;
      // files never become text in the field (the browser would put their path or nothing)
      e.preventDefault();
      const files = imageFilesOf(e.dataTransfer);
      if (files.length) void insert(field, files.map(asInput), 'drop');
    };
    const off = [field.listen('paste', onPaste), field.listen('dragover', onDragOver), field.listen('drop', onDrop)];
    return () => off.forEach((f) => f());
  }, [inputRef, enabled, insert, insertText]);
  return useCallback(() => {
    const field = asField(inputRef.current);
    if (!field) return;
    void pickImages().then((inputs) => (inputs.length ? insert(field, inputs, 'picker') : undefined));
  }, [inputRef, insert]);
}

const asInput = (file: File): ImageSourceInput => ({ blob: file, name: file.name });

/**
 * Strg/Cmd+E (and Strg/Cmd+Umschalt+E) while reading: switches to writing. Only the editor whose part of the page holds the focus
 * – or, with the focus on the page itself, a `primary` editor (the page variant) in the visible view.
 */
export function useModeKey(wrapRef: RefObject<unknown>, enabled: boolean, primary: boolean, onToggle: () => void): void {
  const toggle = useRef(onToggle);
  useEffect(() => {
    toggle.current = onToggle;
  });
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'e' || e.defaultPrevented) return;
      const wrap = wrapRef.current as HTMLElement | null;
      if (!wrap || typeof wrap.contains !== 'function' || inHiddenScene(wrap)) return;
      const active = document.activeElement;
      const mine = !!active && wrap.contains(active);
      const onPage = !active || active === document.body;
      if (!mine && !(onPage && primary)) return;
      e.preventDefault();
      toggle.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [wrapRef, enabled, primary]);
}
