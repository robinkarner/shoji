// Tagesplan (r13-gk3; Robin N187 „das soll dann diese Tagesansicht sein, dieser Tagesfokus, ähnlich zu Structured“): the view of
// the day. r14-tp2 (Auftrag runde14-1.1-tagesplan Paket TP2; Robin N291 „dann direkt die implementierte Editor- und Tagesplan einfügen
// in das Gesamtkonzept“): with DAYPLAN_LIVE the day plan of 1.1 (DayPlanScreen: head, day choice, details, menu „Ansicht“); with
// false the page of 1.0 („Kommt in einer späteren Version“, its menu „Ansicht“ disabled; DayPlanPage, unchanged – TP-E2, the way
// back until 1.1.1). `/` stays the week board (R5-E2). The route stays thin: probes and the error boundary here, the rest in
// src/ui/dayplan/.

import { DAYPLAN_LIVE } from '@/core/dayplan/stage';
import { crashProbe } from '@/dev/crashSwitch';
import { useRenderProbe } from '@/dev/renderProbe';
import { DayPlanPage } from '@/ui/app/DayPlanPage';
import { ViewShell } from '@/ui/app/ViewShell';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { DayPlanLive } from '@/ui/dayplan/DayPlanScreen';

// r14-gf14 (requirement 3): a failure while drawing shows the error page inside the view's shell
export { ViewErrorBoundary as ErrorBoundary } from '@/ui/app/ErrorPage';

export default function DayPlanScreen() {
  crashProbe('tagesplan');
  useRenderProbe('DayPlanScreen');
  return DAYPLAN_LIVE ? <DayPlanLive /> : <ComingLater />;
}

/** The page of 1.0 (TP-E2: behind DAYPLAN_LIVE = false). r14-fo (E11): the phone's form also across below 500 px high. */
function ComingLater() {
  const compact = usePhoneLayout();
  return (
    <ViewShell compact={compact}>
      <DayPlanPage compact={compact} />
    </ViewShell>
  );
}
