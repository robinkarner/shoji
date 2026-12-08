// Styled writing on the web (r13-u14; U-E16, Robin N069 „Gestaltet, Zeichen leise“): the writing field is CodeMirror 6
// (CodeMirrorField.web.tsx). One way back stays: with `localStorage['boardy.schreiben'] = 'textfeld'` the field is the textarea
// as before r13-u14 (comparisons, the measuring tool tests/perf/tools/schreiben.cjs, a problem in a browser). Read once per field.

/** Key and values of the switch (tests and the measuring tool set them). */
export const STYLED_FIELD_KEY = 'boardy.schreiben';
export const STYLED_FIELD_ON = 'gestaltet';
export const STYLED_FIELD_OFF = 'textfeld';

export function styledFieldOn(): boolean {
  try {
    return globalThis.localStorage?.getItem(STYLED_FIELD_KEY) !== STYLED_FIELD_OFF;
  } catch {
    return true;
  }
}
