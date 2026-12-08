// The strong left edge of a board or phone card chosen together with others (r14-ma1, E52; Robin N283 „auf der linken Seite von einem
// Element bisschen was, dass es ausgewählt ist“). A sibling over the card like its checkbox: it asks the choice itself, so a change
// renders this layer only – never the card, the row or the board – and an unchosen card carries nothing but the question.

import { memo } from 'react';

import type { Id } from '@/core/domain/types';
import { ChoiceEdge } from '@/ui/common/selectionSign';
import { useChoiceMarked } from '@/ui/state/boardSelection';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

interface CardChoiceEdgeProps {
  itemId: Id;
  theme: Theme;
}

function CardChoiceEdgeImpl({ itemId, theme }: CardChoiceEdgeProps) {
  return useChoiceMarked(itemId) ? <ChoiceEdge theme={theme} radius={RADIUS.card} /> : null;
}

export const CardChoiceEdge = memo(CardChoiceEdgeImpl);
