// r13-k1 (R13-K1-B1): what the card's and the pinboard's title field take from an input – one rule (core/layout/titleDraft
// titleEdit): a pasted run of breaks is one space, at most TITLE_MAX_CHARS characters counted after that cleaning, the text after
// the caret stays. On the web the field has no maxLength (it counted the raw paste, every break of a list with blank lines, and cut
// it early); a keystroke into a full title is refused here, and the caret goes back where the input put it. Natively maxLength
// stays (no caret is reported with the input; a full field refuses the keystroke itself).

import { Platform } from 'react-native';

import { TITLE_MAX_CHARS } from '@/core/domain/limits';
import { titleEdit } from '@/core/layout/titleDraft';

/** The maxLength of a title field: none on the web (titleEdit counts there), TITLE_MAX_CHARS natively. */
export const TITLE_FIELD_MAX_LENGTH = Platform.OS === 'web' ? undefined : TITLE_MAX_CHARS;

/**
 * The text a title field keeps from the input `raw` (`current`: its text before; `el`: the web's textarea, else null). When the
 * kept text differs from the input, `caretBack` gets the caret for the field's next layout effect; a refused keystroke (the text
 * stays `current`, React writes it back and the browser puts the caret at the end) sets the caret right after that.
 */
export function takeTitleInput(raw: string, current: string, el: HTMLTextAreaElement | null, caretBack: { current: number | null }): string {
  const edit = titleEdit(raw, el?.selectionEnd ?? raw.length);
  if (el && edit.text !== raw) {
    if (edit.text === current) {
      const at = edit.caret;
      queueMicrotask(() => el.setSelectionRange?.(at, at));
    } else caretBack.current = edit.caret;
  }
  return edit.text;
}
