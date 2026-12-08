// The error text of the error page (r14-gf14, Auftrag runde14-1.0.1 Paket GF14 requirement 3, Systemanalyse Z-7): what a view that
// failed while drawing shows and what „Fehlertext teilen“ hands on – name and message, where (the view or route), the version
// line, the time and the first lines of the stack. Pure TypeScript (Plan §4.3 rule 4); the page is src/ui/app/ErrorPage.tsx.

/** Lines of the stack in the shared text: enough to find the place, short enough for a message. */
export const REPORT_STACK_LINES = 12;

export interface ErrorFacts {
  /** The error as thrown (anything can be thrown; an Error has name, message and stack). */
  error: unknown;
  /** Where it happened: the view or route (`Kalender`, `/settings`). */
  where: string;
  /** The app's version line (core/domain/versionLine). */
  version: string;
  /** When, as an ISO time. */
  at: string;
}

/** The error's one-line summary: „TypeError: x is undefined“; a thrown non-Error as its text. */
export function errorSummary(error: unknown): string {
  if (error instanceof Error) {
    const name = error.name || 'Error';
    return error.message ? `${name}: ${error.message}` : name;
  }
  if (typeof error === 'string') return error || 'Unbekannter Fehler';
  try {
    const text = JSON.stringify(error);
    return text && text !== '{}' ? text : String(error);
  } catch {
    return String(error);
  }
}

/** The stack's first REPORT_STACK_LINES lines without the summary line it repeats (V8 starts the stack with it). */
function stackLines(error: unknown): string[] {
  if (!(error instanceof Error) || typeof error.stack !== 'string') return [];
  const lines = error.stack.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
  if (lines.length > 0 && lines[0].trim() === errorSummary(error)) lines.shift();
  return lines.slice(0, REPORT_STACK_LINES);
}

/** The text to share: summary, place, version, time, then the stack's first lines. */
export function errorReportText({ error, where, version, at }: ErrorFacts): string {
  const head = [errorSummary(error), `Ansicht: ${where}`, `Version: ${version}`, `Zeit: ${at}`];
  const stack = stackLines(error);
  return stack.length ? [...head, '', ...stack].join('\n') : head.join('\n');
}
