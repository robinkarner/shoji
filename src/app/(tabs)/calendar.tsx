// Kalender-Route (Plan §6.4): r14-ka1 (E14) Start mit der Woche, wo jeder Tag 88 px behält, sonst mit 3 Tagen; Tag | 3 Tage |
// Woche in jedem Format (überholt: Woche ab 768 px, 3-Tage/Tag darunter). Element-Leiste rechts wie am Board (N083 V389
// N095 V408; r13-g6 G6-E1 – r12s/p08 to r13-g5 it
// stood on the left after N037), nur offen oder zu, aus dem einen gemeinsamen Baustein (useSidePanel/
// DetailsSide): in-flow ab 1328 px (von links: Ablage-Seitenleiste | Raster | Details – the hull stands after the calendar, the
// grid gives its room from the right, its left edge and the tray stay; the tray is open or none, never a rail – without room
// beside the details it stands as the button in the calendar's head, Calendar.tsx), darunter als Overlay vom rechten Rand über
// dem Kalender, unter 768 px die Vollbild-Route (r12s/p10; vorher unter 1024 px).
// Reiter (D2, Prüfung 11): die Ansicht bleibt montiert – Woche, Modus und Scroll-Lage bleiben über einen Reiterwechsel
// erhalten. Ist ein anderer Reiter gewählt, zeigt sie keine Details (die Auswahl gehört der anderen Ansicht). – Overruled by
// N056 (r12fs/fs5, viewMemory.ts): the hidden calendar keeps its OWN selection and its panel open, unseen; it never shows the
// board's details (V061).
// r12c/p15a: URL ↔ Auswahl kommt aus useRoutedSelection (Anf. 4), Kopfzeile, Körper und Leiste aus der Seitenhülle ViewShell
// (Anf. 3) – gleich wie am Board; die Reiter-Aktionen meldet CalendarTabActions an (Anf. 2).
// r13-u2 (U-E7, requirement 4; N069): from 768 px a click selects and shows the detail card (Calendar.tsx, DetailCard);
// the panel and the address ?item= belong only to the OPEN panel – „Details“ in the card or the key I open it, then it follows
// the selection as before (detailCardState.ts). Below 768 px the tap opens the details route as before.

import { useEffect, useMemo } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Id } from '@/core/domain/types';
import { calendarStartView } from '@/core/layout/calendarStart';
import { viewWidthBeside } from '@/core/layout/viewWidth';
import { crashProbe } from '@/dev/crashSwitch';
import { useRenderProbe } from '@/dev/renderProbe';
import { type AddressGate, useRoutedSelection } from '@/ui/app/useRoutedSelection';
import { useIsShownView } from '@/ui/app/viewMemory';
import { ViewShell } from '@/ui/app/ViewShell';
import { editFirstTapped } from '@/ui/board/cardTap';
import { Calendar } from '@/ui/calendar/Calendar';
import { CalendarTabActions } from '@/ui/calendar/CalendarTabActions';
import { isTouchPointer } from '@/ui/common/IconButton';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { endCalendarPanel, panelFromAddress, useCalendarPanel } from '@/ui/calendar/detailCardState';
import { inspectorContent } from '@/ui/inspector/DetailsSide';
import { useSidePanel } from '@/ui/inspector/useSidePanel';
import { useAppStore } from '@/ui/state/appStore';

/**
 * The calendar's double action: the second tap writes the title of the item tapped first, in the item (as built in Los B P10;
 * r13-kd3, KD3-E3: also where the card shows it – the card has no title field any more); the third press of a triple tap (r13-u4)
 * marks the whole title.
 */
const editTitle = (id: Id, _at?: { x: number; y: number }, presses?: 3) => void editFirstTapped(id, presses === 3);
const ACTIONS = <CalendarTabActions />;

// r14-gf14 (requirement 3): a failure while drawing shows the error page inside the view's shell
export { ViewErrorBoundary as ErrorBoundary } from '@/ui/app/ErrorPage';

export default function CalendarScreen() {
  crashProbe('kalender');
  useRenderProbe('CalendarScreen');
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Die Auswahl gehört dem gewählten Reiter (Kopfkommentar); eine Route darüber lässt alles stehen.
  // „Heute“ trägt der Kalender selbst (‹ Heute ›, CalendarNav – auch am Handy, r12s/p06); die Kopfzeile hat keins mehr.
  // Schließen (X, Esc, Tipp daneben im Overlay) heißt Auswahl aufheben – es gibt nur offen oder zu (N038 Punkt 8): closePanel
  // r14-fo (E11): the phone's calendar also across below 500 px high (isPhoneLayout)
  const isMobile = usePhoneLayout();
  // r13-u2: the panel only when wanted (below 768 px the route as before – the gate does not apply there)
  const panelWanted = useCalendarPanel((s) => s.open);
  const panelOpen = isMobile || panelWanted;
  const gate = useMemo<AddressGate>(() => ({ open: panelOpen, onAddress: panelFromAddress }), [panelOpen]);
  const { selectedId, stale, select: onSelect, clear: closePanel } = useRoutedSelection('item', gate);
  // the wish for the panel ends with the selection (X, Esc, deleting) – the next click shows the card again; read live, an address
  // may have selected in this very commit
  const shown = useIsShownView('calendar');
  useEffect(() => {
    if (selectedId) return;
    if (shown && useAppStore.getState().selectedItemId) return;
    endCalendarPanel();
  }, [selectedId, shown]);
  // Details-Leiste: Platzierung, Breite einen gezeichneten Frame später, Inhalt bleibt beim Zugleiten (r12s/p08)
  const panel = useSidePanel({ windowWidth: width, windowHeight: height, view: 'calendar', selectedId: panelOpen ? selectedId : undefined, selectionStale: stale });
  const renderContent = useMemo(() => inspectorContent(closePanel), [closePanel]);

  // Der Kalender rechnet mit der gleitenden Breite der Leiste (Zielbreite, ein Relayout: Ablage-Leiste offen ↔ zu im selben
  // Rendern wie die Hülle, gleiche Dauer und Kurve; die Spaltenbreiten folgen aufgeschoben, Calendar.tsx) und rendert nur bei
  // eigenen Änderungen (Fokus- und Auswahlwechsel der Hülle reichen nicht hinunter)
  // r14-gl7 (KP-7): by the one rule of every view beside its panel (viewWidthBeside)
  const areaWidth = viewWidthBeside(width, insets.left, insets.right, panel.width);
  // the width after the glide: the tray sidebar decides on it in the same commit as the selection (Calendar.tsx)
  const areaTargetWidth = viewWidthBeside(width, insets.left, insets.right, panel.targetWidth);
  // r14-ka1 (E14, N235 Frage 1): the start view by the day width – the week where each day keeps 88 px (the window without
  // its safe sides and without an open panel), else three days; a choice in the session wins (Calendar, calendarMemory)
  const startView = calendarStartView({ width, insetLeft: insets.left, insetRight: insets.right, touch: isTouchPointer() });
  const calendar = useMemo(
    () => <Calendar onSelect={onSelect} startView={startView} areaWidth={areaWidth} areaTargetWidth={areaTargetWidth} />,
    [onSelect, startView, areaWidth, areaTargetWidth],
  );
  return (
    <ViewShell compact={isMobile} side={{ panel, onClose: closePanel, renderContent }} actions={ACTIONS} onSecondTap={editTitle}>
      {calendar}
    </ViewShell>
  );
}
