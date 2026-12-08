// What the editor hands its image input (r13-s6 requirements 3 and 4; textEdit.web.ts and textEdit.ts): one shape on both
// platforms, so the editor wires it once.

import type { TextState } from '@/core/domain/markdownEdit';
import type { AssetSource } from '@/core/domain/types';
import type { ImageSourceInput } from '@/platform/assets/types';

export interface ImageInputHandlers {
  /** Make the inputs media; the links to put into the text (refused ones are named in a toast by the caller). */
  add: (inputs: readonly ImageSourceInput[], source: AssetSource) => Promise<string[]>;
  /** A plain text with `data:` images (R13-S6-B4) → the same text with the app's links instead. */
  convertText: (text: string) => Promise<string>;
  /** How many inputs are being made smaller right now (R13-S6-B2: the editor shows „Bild wird eingefügt …“ meanwhile). */
  onBusy: (count: number) => void;
  /** The text and selection now (natively there is no field to ask). */
  current: () => TextState;
}
