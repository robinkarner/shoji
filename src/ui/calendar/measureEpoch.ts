// When the calendar measures its compact blocks anew (`measureEpoch`, a dependency of every size): once the title font arrived after
// a provisional one (as the board's), and (r13-g24, G24-E7, requirement 3) once a series' note comes or goes – its sign takes room at
// a block's title end, and compactItemSize reads the noted series from the store (notedSeriesNow). A number that changes whenever
// either does; a note's text changes neither.

import { useEffect, useState } from 'react';

import { subscribeTitleMetrics } from '@/ui/common/measureText';
import { useAppStore } from '@/ui/state/appStore';
import { selectNotedSeriesEpoch } from '@/ui/state/seriesNotes';

export function useMeasureEpoch(): number {
  const [fontEpoch, setFontEpoch] = useState(0);
  useEffect(() => subscribeTitleMetrics(() => setFontEpoch((n) => n + 1)), []);
  const notedEpoch = useAppStore(selectNotedSeriesEpoch);
  return fontEpoch + notedEpoch;
}
