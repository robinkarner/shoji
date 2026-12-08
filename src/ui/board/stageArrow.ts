// The arrow of a project card with its press (r13-u8, U8 requirements 2 and 8): the same at every place that shows the circle –
// board, phone and pinboard through CardCheckbox, the calendar's block and tray chip. Apart from stageView.ts because the press
// (cardTap) reaches the router; the face alone (the ghost) reads useStageNext.

import { useCallback, useMemo } from 'react';

import { stageAdvanceTitle } from '@/core/domain/stages';
import type { Id } from '@/core/domain/types';
import { useStageNext } from '@/ui/state/stageView';

import { advanceStageFromView } from './cardTap';

/** The arrow of a card as Checkbox takes it (`advance`): its name „Weiter nach „Do““ and the press; undefined = no arrow. */
export function useStageAdvance(itemId: Id): { label: string; onAdvance: () => void } | undefined {
  const next = useStageNext(itemId);
  const onAdvance = useCallback(() => advanceStageFromView(itemId), [itemId]);
  return useMemo(() => (next === null ? undefined : { label: stageAdvanceTitle({ label: next }), onAdvance }), [next, onAdvance]);
}
