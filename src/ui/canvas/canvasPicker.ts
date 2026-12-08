// „+ Dokument“ on the pinboard (r12c/p17b requirements 1b and 2: „„+ Dokument“ (Bibliothek-Picker)“): the library picker of
// the chosen pinboard – each row lays its document on the pinboard (from the middle of the view on, each next one a little
// lower right) or takes its card off again; one undo entry per row, as in the picker of an item.

import { useDocumentDialogs } from '@/ui/library/libraryActions';

import { activeCanvasId, canvasHost } from './canvasActions';

export function openCanvasPicker(): void {
  const host = canvasHost();
  let at = { x: 0, y: 0 };
  if (host) {
    const cam = host.camera();
    const size = host.size();
    // the first card's top-left a little left and above the middle, so it lies in the middle of the view
    at = { x: cam.x + (size.width / 2 - 160) / cam.zoom, y: cam.y + (size.height / 2 - 100) / cam.zoom };
  }
  useDocumentDialogs.getState().openCanvasDocPicker(activeCanvasId(), at);
}
