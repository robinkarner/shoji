// The board's rows: the loaded window, from the store's loadedFrom (core/layout/weekWindow boardFirstWeek: 52 weeks back since
// r14-gf15, widened by a jump to an older element – appStore reachBoardWeek) to loadedTo.

import { useMemo } from 'react';

import type { IsoWeek } from '@/core/domain/types';
import { boardWeeks } from '@/core/layout/weekWindow';
import { useAppStore } from '@/ui/state/appStore';

export function useWeekList(): IsoWeek[] {
  const from = useAppStore((s) => s.loadedFrom);
  const to = useAppStore((s) => s.loadedTo);
  return useMemo(() => boardWeeks(from, to), [from, to]);
}
