// What a title field gives to and gets from the drawn title over it (r14-kt; titleLayer.web.tsx, titleLayer.tsx) – one surface for
// both variants.

import type { ReactNode, RefObject } from 'react';
import type { StyleProp, TextStyle } from 'react-native';

import type { ReportedLine } from '@/core/layout/titleLayer';
import type { TextInput } from '@/ui/common/AppText';

export interface TitleLayerOptions {
  /** The title's field. */
  field: RefObject<TextInput | null>;
  /** The title in the field. */
  text: string;
  /** The title as its element draws it at the field's text width (the same text with its break points). */
  shownAt: (width: number) => string;
  /** The field still holds the title it opened with. */
  unchanged: boolean;
  /** The element's title style (font, line height, colour, strike). */
  textStyle: StyleProp<TextStyle>;
  /**
   * r14-zz (R14-ZZ-B1): the item is done, its title struck through – on the web the layer draws a title of several lines also where the
   * field would break the same, with the strike that ends at each line's last letter (struckText.ts).
   */
  done: boolean;
  /** The marking's tone (the field's own: accentLine). */
  markColor: string;
  /** The field is as tall as its lines (web): now as the drawn ones. */
  grow?: boolean;
  /** Does a pull on the text mark it now (the title writes, U-E8)? Else it is the element's. */
  marks: () => boolean;
  /** Is the point of the window on the drawn text (the host's rectangles, U-E8)? */
  onText: (clientX: number, clientY: number) => boolean;
  /** A press set the caret, marked a word or a stretch. */
  onWrite: () => void;
  /** The system marked text in the field: from now on the normal field. */
  onLeave: () => void;
  /** Natively the field's box in its parent (an absolute child's coordinates); no layer before it is known. */
  box?: { x: number; y: number; width: number; height: number } | null;
  /** Natively: sets the field's caret. */
  select?: (at: number) => void;
  /** Natively: the drawn lines as the system reports them. */
  onLines?: (lines: readonly ReportedLine[]) => void;
}

export interface TitleLayer {
  /** The layer draws the title, the field is unseen. */
  on: boolean;
  /** What it draws (with its break points), else the title. */
  shown: string;
  /** The field's look and props while it is unseen. */
  fieldStyle: object | null;
  fieldProps: object | null;
  /** The layer, a sibling after the field. */
  node: ReactNode;
  /** Natively: the field's selection changed. */
  onSelection: (start: number, end: number) => void;
}
