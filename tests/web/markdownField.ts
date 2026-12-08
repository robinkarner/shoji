// The document's writing field in the specs (r13-u14, U-E16): since U14 it is CodeMirror 6 on the web – a content element with
// role textbox, not a textarea. It answers scripts like the textarea it replaced (`value`, `selectionStart`/`selectionEnd`,
// `setSelectionRange`; CodeMirrorField.web.tsx), only Playwright's toHaveValue and inputValue insist on a real input: these
// helpers read `value` instead. The field itself: getByRole('textbox', { name: 'Dokument' }) as before.

import { expect, type Locator } from '@playwright/test';

/** The field's text (exactly what is saved). */
export const fieldValue = (field: Locator): Promise<string> => field.evaluate((el) => (el as HTMLTextAreaElement).value);

/** The field's text becomes `expected` (polled like toHaveValue). */
export async function expectFieldValue(field: Locator, expected: string | RegExp, options?: { timeout?: number }): Promise<void> {
  const poll = expect.poll(() => fieldValue(field), options);
  if (typeof expected === 'string') await poll.toBe(expected);
  else await poll.toMatch(expected);
}
