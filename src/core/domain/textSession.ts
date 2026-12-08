// Text versions over the undo log (r12c/p15b requirement 3; Konzept §15, Robin's document: „Versionen über das Undo-Log
// (Abschnitt 9), 50 Schritte“): no entry per autosave, but one entry per editing session of a document, holding the text before
// and after (section `documents`, C-E12). A session ends on blur, on a switch to another document (or the editor going away), on
// Esc, or after TEXT_SESSION_IDLE_MS without input. Pure TypeScript: the store keeps the open session and its timer.

import { displayTitle, documentLinkKey } from './documents';
import type { Document, DocumentSnapshot, Id, ItemDocument, Millis, UndoEntry, ViewKey } from './types';

/** A session ends after this long without input (requirement 3: „nach 30 s ohne Eingabe“). */
export const TEXT_SESSION_IDLE_MS = 30_000;

/** Why a session ended. */
export type TextSessionEnd = 'blur' | 'switch' | 'escape' | 'idle';

/** The open session: which document, and when the last input came. */
export interface TextSessionClock {
  docId: Id;
  lastInputAt: Millis;
}

export type TextSessionEvent = { type: 'input'; docId: Id; at: Millis } | { type: 'blur' | 'switch' | 'escape'; docId?: Id } | { type: 'tick'; at: Millis };

export interface TextSessionStep {
  /** The session after the event (undefined = none open). */
  session: TextSessionClock | undefined;
  /** The session open before the event ended, and why. */
  ended?: TextSessionEnd;
}

/**
 * One event against the open session:
 * - input: continues the session of the same document within the idle time; else the open session ends ('switch' for another
 *   document, 'idle' after the idle time) and a new one starts;
 * - blur, switch, escape: end the open session (with `docId`: only a session of that document);
 * - tick: ends the session once the idle time has passed since its last input.
 */
export function textSessionStep(session: TextSessionClock | undefined, event: TextSessionEvent): TextSessionStep {
  switch (event.type) {
    case 'input': {
      if (session && session.docId === event.docId && event.at - session.lastInputAt < TEXT_SESSION_IDLE_MS) {
        return { session: { docId: session.docId, lastInputAt: Math.max(session.lastInputAt, event.at) } };
      }
      const next = { docId: event.docId, lastInputAt: event.at };
      if (!session) return { session: next };
      return { session: next, ended: session.docId === event.docId ? 'idle' : 'switch' };
    }
    case 'tick':
      if (session && event.at - session.lastInputAt >= TEXT_SESSION_IDLE_MS) return { session: undefined, ended: 'idle' };
      return { session };
    default:
      if (!session || (event.docId !== undefined && event.docId !== session.docId)) return { session };
      return { session: undefined, ended: event.type };
  }
}

/** When the open session ends without further input. */
export function textSessionDeadline(session: TextSessionClock): Millis {
  return session.lastInputAt + TEXT_SESSION_IDLE_MS;
}

const withText = (doc: Document): DocumentSnapshot => ({ ...doc });

/**
 * The undo entry of a finished session: the document before (null = the session created it, with `link` to the item it was
 * created for) and after. Label „Text bearbeitet: <Titel>“ (a created document: „Dokument angelegt: <Titel>“). No entry when
 * nothing changed.
 */
export function textSessionEntry(input: { id: Id; at: Millis; before: Document | null; after: Document; link?: ItemDocument; view?: ViewKey }): UndoEntry | undefined {
  const { before, after, link } = input;
  if (before && before.markdown === after.markdown) return undefined;
  if (!before && after.markdown === '' && !link) return undefined;
  const title = displayTitle(after);
  const entry: UndoEntry = {
    id: input.id,
    at: input.at,
    label: before ? `Text bearbeitet: ${title}` : `Dokument angelegt: ${title}`,
    patches: [],
    documents: [{ id: after.id, before: before ? withText(before) : null, after: withText(after) }],
  };
  if (!before && link) entry.documentLinks = [{ id: documentLinkKey(link), before: null, after: link }];
  if (input.view) entry.view = input.view;
  return entry;
}
