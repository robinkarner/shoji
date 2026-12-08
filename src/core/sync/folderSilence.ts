// A picked sync folder that does not answer (r14-ko, Auftrag runde14-1.1-marke-1 Paket KO, KE5; Robin N214 to an iCloud folder at the
// PC: „man kann es auswählen, aber dann passiert halt nichts. Also auch in der UI nicht von Sushi.“): 20 seconds without an answer of
// the folder the page says so in one sentence, and takes it back as soon as the folder answers. Only watched, never touched: nothing is
// cancelled, retried or stored, every call goes through as it is and gives what it gave (watchedTransport).
// - The time starts when the folder dialog closes (`chosen`) – however long one picks, no message while the dialog is open.
// - Every answer (a result or an error) starts it anew for what is still open; while nothing is asked the folder cannot be silent (the
//   app reckons, or waits for its second look at an empty folder) – a long first sync with many answers never says it.
// - It ends with the run of the pick (`end`). Pure: the platform gives the timer (FolderTimer), so a test moves its own clock.

import type { FolderTimer } from './folderStore';

/** So long a picked folder may be silent. */
export const FOLDER_SILENT_MS = 20_000;

/** What the page says then; `windows`: the computer runs Windows (there iCloud fetches a file when it is read). */
export function folderSilentText(windows: boolean): string {
  return `Der Ordner antwortet nicht. Liegt er in iCloud, ${windows ? 'lädt Windows ihn vielleicht noch' : 'wird er vielleicht noch geladen'}. Versuch es später noch einmal.`;
}

export interface FolderSilence {
  /** The dialog closed with a folder: the time starts. */
  chosen(): void;
  /** A call to the folder begins. */
  asked(): void;
  /** A call came back – with a result or an error. */
  answered(): void;
  /** The pick's run is over: no message any more. */
  end(): void;
}

/** `show` gets true once the folder was silent for `limitMs`, false as soon as it answers or the run is over. */
export function folderSilence(after: FolderTimer, show: (silent: boolean) => void, limitMs: number = FOLDER_SILENT_MS): FolderSilence {
  let watching = false;
  /** Calls that have not come back; the pick itself counts until the first answer (remembering the folder asks it too). */
  let open = 0;
  let answeredOnce = false;
  let shown = false;
  let stop: (() => void) | undefined;
  const say = (silent: boolean) => {
    if (shown === silent) return;
    shown = silent;
    show(silent);
  };
  const rest = () => {
    stop?.();
    stop = undefined;
  };
  const start = () => {
    rest();
    stop = after(limitMs, () => say(true));
  };
  return {
    chosen() {
      watching = true;
      open = 1;
      answeredOnce = false;
      start();
    },
    asked() {
      if (!watching) return;
      open += 1;
      if (open === 1) start();
    },
    answered() {
      if (!watching) return;
      open = Math.max(0, open - 1);
      if (!answeredOnce) {
        answeredOnce = true;
        open = Math.max(0, open - 1);
      }
      say(false);
      rest();
      if (open > 0) start();
    },
    end() {
      if (!watching) return;
      watching = false;
      rest();
      say(false);
    },
  };
}

/**
 * The same transport, every call reported to `silence`: the call goes to `transport` as it is and its own promise comes back – same
 * arguments, same result, same error, same time.
 */
export function watchedTransport<T extends object>(transport: T, silence: Pick<FolderSilence, 'asked' | 'answered'>): T {
  return new Proxy(transport, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]): unknown => {
        const result: unknown = Reflect.apply(value, target, args);
        if (result instanceof Promise) {
          silence.asked();
          void result.then(silence.answered, silence.answered);
        }
        return result;
      };
    },
  });
}
