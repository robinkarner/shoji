// The interface of the styled web field (r13-u14; CodeMirrorField.web.tsx) – shared with its native stub CodeMirrorField.tsx, so
// MarkdownField types one component on both platforms (natively the styled field is the TextInput with Text pieces instead).
// The handle is an EditableField (editableField.ts): the writing comfort of textEdit.web.ts (HTML pasted as Markdown, images)
// works on it as on the textarea.

import type { LayoutChangeEvent } from 'react-native';

import type { TextState } from '@/core/domain/markdownEdit';
import type { Theme } from '@/ui/theme/useTheme';

import type { EditableField } from './editableField';
import type { MarkdownLook } from './markdownLook';

export interface CodeMirrorFieldHandle extends EditableField {
  /** Focus with the selection [start, end] (string offsets); the page stays where it is (the host keeps the place). */
  focusAt(start: number, end: number, keepScroll?: boolean): void;
  /** The text and the selection now (string offsets). */
  state(): TextState;
  /** `next` as one edit – one step of the field's undo; the field reports the new text like typing. */
  apply(next: TextState): void;
  hasFocus(): boolean;
  /**
   * The centre of the drawn line at `offset`, from the field's top (px); null while CodeMirror has not drawn it (R13-U1-B2: its
   * estimate for wrapped lines was hundreds of px off – a scroll on it jumped); undefined without an editor.
   */
  lineY(offset: number): number | null | undefined;
}

export interface CodeMirrorFieldProps {
  value: string;
  /** A change typed, pasted, undone or applied; the full text. */
  onChangeText: (value: string) => void;
  /** The selection after a change of it or of the text (string offsets). */
  onSelectionChange?: (sel: { start: number; end: number }) => void;
  theme: Theme;
  look: MarkdownLook;
  minHeight: number;
  /** r13-u3: the editor grows with its text up to this height, then scrolls inside (CodeMirror's own scroller). */
  maxHeight?: number;
  /** r13-u3: without a frame of its own (no border, ground, padding, focus ring) – a text written in its pinboard card. */
  bare?: boolean;
  /** r13-g10 (G10-E2): the read card's frame (hairline border, card radius, READ_CARD_FRAME padding) – the details write where they read. */
  card?: boolean;
  placeholder: string;
  accessibilityLabel: string;
  onFocus: () => void;
  /** The DOM blur (its relatedTarget says where the focus went). */
  onBlur: (e: FocusEvent) => void;
  /** Esc: the host saves and ends the writing; the blur that follows is not reported. */
  onEscape: () => void;
  /** A key in the field before the editor's own keys; true: handled (the editor does nothing more). */
  onKeyDown?: (e: KeyboardEvent) => boolean;
  onLayout?: (e: LayoutChangeEvent) => void;
  /** The host's size limit in UTF-8 bytes: a change over it is refused before it lands, `onTooLarge` says so. */
  maxBytes?: number;
  onTooLarge?: () => void;
  /** CodeMirror measured anew (heights, the visible part): a remembered place can be kept exactly. */
  onGeometry?: () => void;
}
