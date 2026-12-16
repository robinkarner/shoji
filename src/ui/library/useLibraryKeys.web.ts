// Keys of „Editor & Dateien“ (r12c/p16a requirement 3; Bedienmuster BM-02 to BM-05), web only, while the view is visible and no
// route lies on top: N new document, F (and Strg/Cmd+F) into the search field, Strg/Cmd+D duplicates the open document, Entf
// deletes it by the one deletion rule (the Rücktaste only on a focused row, as on the board), ↑/↓ choose in the list, Enter opens
// the chosen one in writing, Esc empties the search, then lets go of the open document. Never from a text field (the editor's and
// the search field's keys are their own), a menu or a dialog. The global keys (Strg+Z, Strg+Y) stay with useKeyboardShortcuts.

import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';

import { VIEW_PATH } from '@/ui/app/views';
import { useViewSceneActive } from '@/ui/app/viewScene';
import { useLibraryUi } from '@/ui/state/libraryUi';

import { createAndOpen, deleteByRule, duplicateAndOpen } from './libraryActions';

function isEditable(el: Element | null): boolean {
  const h = el as HTMLElement | null;
  if (!h || typeof h.tagName !== 'string') return false;
  return h.tagName === 'INPUT' || h.tagName === 'TEXTAREA' || h.tagName === 'SELECT' || h.isContentEditable;
}

/** A menu, a dialog or a popup holds the focus (its own keys). */
function inLayer(el: Element | null): boolean {
  return !!(el as HTMLElement | null)?.closest?.('[role="menu"],[role="dialog"],[role="alertdialog"],[aria-modal="true"]');
}

export interface LibraryKeyHandlers {
  /** ↑ (-1) / ↓ (+1): the selection moves in the list. */
  step: (dir: -1 | 1) => void;
  /** Enter: the chosen document in writing. */
  enter: () => void;
  /** Esc without a search: let go of the open document (the editor shows its empty state). */
  release: () => void;
}

export function useLibraryKeys(handlers: LibraryKeyHandlers): void {
  const active = useViewSceneActive();
  const pathname = usePathname();
  const visible = active && pathname === VIEW_PATH.library;
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    if (!visible || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return;
      const target = (e.target as Element | null) ?? document.activeElement;
      if (isEditable(target) || inLayer(document.activeElement)) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const ui = useLibraryUi.getState();
      const consume = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (mod) {
        if (e.shiftKey) return;
        if (key === 'f') {
          consume();
          ui.focusSearch();
        } else if (key === 'd' && ui.selectedDocId) {
          consume();
          if (!e.repeat) void duplicateAndOpen(ui.selectedDocId);
        }
        return;
      }
      if (e.shiftKey && key !== 'Tab') return;
      switch (key) {
        case 'n':
          consume();
          if (!e.repeat) void createAndOpen('document');
          return;
        case 'f':
          consume();
          ui.focusSearch();
          return;
        case 'ArrowDown':
        case 'ArrowUp':
          consume();
          latest.current.step(key === 'ArrowDown' ? 1 : -1);
          return;
        case 'Enter': {
          // a focused control (a button, a chip) keeps its own Enter
          const el = document.activeElement as HTMLElement | null;
          if (el && el !== document.body && !el.closest('[data-docrow]')) return;
          consume();
          if (!e.repeat) latest.current.enter();
          return;
        }
        case 'Delete':
        case 'Backspace': {
          const el = document.activeElement as HTMLElement | null;
          const row = el?.closest?.('[data-docrow]')?.getAttribute('data-docrow') ?? undefined;
          // Entf: the open document; the Rücktaste only a focused row (never the bare selection after a click elsewhere)
          const id = key === 'Delete' ? (row ?? ui.selectedDocId) : row;
          if (!id) return;
          consume();
          if (!e.repeat) deleteByRule(id);
          return;
        }
        case 'Escape':
          if (ui.query) {
            consume();
            ui.clearSearch();
          } else if (ui.selectedDocId) {
            consume();
            latest.current.release();
          }
          return;
        default:
          return;
      }
    };
    // capture: before the focused row's own Enter (RN-Web's press responder would open it in reading)
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [visible]);
}
