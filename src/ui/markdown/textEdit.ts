// Native side of the editor's writing comfort (r12c/p16a requirement 4b; web variant textEdit.web.ts): no DOM – edits go through
// the field's text (the caller sets it), the clipboard pastes text/plain as the system does (whether it hands out HTML without a
// package is not verified), and there is no hardware-keyboard shortcut for Lesen | Schreiben (the switch in the head does it).

import { type RefObject, useCallback, useEffect, useRef } from 'react';

import type { TextState } from '@/core/domain/markdownEdit';
import { insertImageLinks } from '@/core/media/assets';
import { pickImages } from '@/platform/assets';

import type { ImageInputHandlers } from './imageInput';

export function applyTextEdit(_node: unknown, _next: TextState): boolean {
  return false;
}

/**
 * Puts the caret (or a selection) into the field once it shows the text set through React – a list continued with Enter
 * (listEnterFromChange) leaves the caret after „- “ (P16A-B4). TextInput.setSelection; on the device: Handtest H-3.
 */
export function selectInField(node: unknown, start: number, end: number): void {
  (node as { setSelection?: (start: number, end: number) => void } | null)?.setSelection?.(start, end);
}

export function usePasteAsMarkdown(_inputRef: RefObject<unknown>, _enabled: boolean, _onFallback: (next: TextState) => void): void {}

/**
 * r13-s6: natively an image comes from the system's file dialog (the „Bild einfügen“ chip; a text field takes no pasted
 * picture): made smaller with expo-image-manipulator, its link goes in at the selection the editor holds – through `onFallback`
 * (the field's text is set by the caller). While it is made smaller `onBusy` says so.
 */
export function useImageInput(_inputRef: RefObject<unknown>, enabled: boolean, handlers: ImageInputHandlers, onFallback: (next: TextState) => void): () => void {
  const latest = useRef({ handlers, onFallback, enabled });
  useEffect(() => {
    latest.current = { handlers, onFallback, enabled };
  });
  return useCallback(() => {
    void (async () => {
      const inputs = await pickImages().catch(() => []);
      if (inputs.length === 0) return;
      const { handlers: h } = latest.current;
      h.onBusy(inputs.length);
      let links: string[] = [];
      try {
        links = await h.add(inputs, 'picker');
      } finally {
        h.onBusy(0);
      }
      if (links.length === 0 || !latest.current.enabled) return;
      const now = latest.current.handlers.current();
      latest.current.onFallback(insertImageLinks(now.text, now.start, now.end, links));
    })();
  }, []);
}

export function useModeKey(_wrapRef: RefObject<unknown>, _enabled: boolean, _primary: boolean, _onToggle: () => void): void {}
