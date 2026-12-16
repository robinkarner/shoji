// Where each column head of the week board stands (r14-kg1, Auftrag runde14-1.1-marke-2 Paket KG1, ME15): the column head's menu
// opens the windows „Fächer“ and „Kategorien“ under the head it was opened on (from 768 px) – the menu's request knows only the
// pointer, so each head leaves a view of its own size here (HeadCell), measured when the window opens (measureView: the DOM box on the
// web, measureInWindow natively). One view per column; a head that goes takes its entry along.

import type { View } from 'react-native';

import type { Id } from '@/core/domain/types';

const heads = new Map<Id, View>();

/** HeadCell's ref callback: the view over the whole head of `columnId` (null when it goes). */
export function registerColumnHead(columnId: Id, node: View | null): void {
  if (node) heads.set(columnId, node);
  else heads.delete(columnId);
}

/** The view over the head of `columnId`, null where the board shows none (the phone, another view). */
export function columnHeadView(columnId: Id): View | null {
  return heads.get(columnId) ?? null;
}
