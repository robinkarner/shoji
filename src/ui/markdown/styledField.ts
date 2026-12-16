// Styled writing natively (r13-u14; web: styledField.web.ts): the multi-line TextInput with styled Text pieces
// (StyledMarkdownText.tsx in MarkdownField) – no native module, so it runs in Expo Go and in today's IPA. On the device not yet
// checked (Handtest H-31): the way back is this function returning false.

export const STYLED_FIELD_KEY = 'boardy.schreiben';
export const STYLED_FIELD_ON = 'gestaltet';
export const STYLED_FIELD_OFF = 'textfeld';

export function styledFieldOn(): boolean {
  return true;
}
