// The window's guard against drops nothing takes (r13-g15, G15-E4; web, every view): a file let go where no field and no surface
// takes it would make Chrome open the file in place of the app, a link would make it follow the link. On the window, after
// everything in the page had its turn (bubbling, the last listener): a drag that a field or the pinboard's surface took is left
// alone (defaultPrevented); else files everywhere and links and text outside fields get „nicht erlaubt“ (dropEffect none) and
// their drop is cancelled. Over an input, a text area or an editable element text and links stay the browser's – it puts them into
// the field as before (title, short note, search); files are turned away there too, unless a writing field took them (r13-s6:
// pictures into its text).

import { useEffect } from 'react';

import { guardsDrag } from '@/core/canvas/imageDrop';

/** Is the drag over a field the browser itself puts text into? */
function overEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.isContentEditable) return true;
  return !!el.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
}

export function useDropGuard(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const guard = (e: DragEvent) => {
      if (e.defaultPrevented) return;
      if (!guardsDrag(Array.from(e.dataTransfer?.types ?? []), overEditable(e.target))) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    return () => {
      window.removeEventListener('dragover', guard);
      window.removeEventListener('drop', guard);
    };
  }, []);
}
