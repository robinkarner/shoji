// Board-Route: Matrix ab 768 px, darunter das Mobile-Board. Element-Details rechts (r13-g5, N083/V408; vorher links), nur mit Auswahl (Eigentümer 2026-10-10: ohne
// Auswahl nichts, auch keine Schiene; N038 Punkt 8: kein eingeklappter Streifen – nur offen oder zu): in-flow ab 1328 px,
// darunter als Overlay über dem Board, unter 768 px die Vollbild-Route (r12s/p10, E-06 A: vorher schon unter 1024 px). Hülle und Zustand der Leiste kommen aus dem einen
// gemeinsamen Baustein (useSidePanel/DetailsSide, r12s/p08), den jede Ansicht nutzt.
// Reiter (D2, Prüfung 11): die Ansicht bleibt montiert, auch während Kalender, Pinnwand oder eine Route oben liegen. Ist ein
// anderer Reiter gewählt, zeigt sie keine Details (die Auswahl gehört der anderen Ansicht); liegt nur eine Route darüber
// (Einstellungen), bleiben Auswahl und Leiste stehen – nach der Rückkehr bewegt sich nichts. Board und Kopfzeile sind als
// Elemente memoisiert, damit ein Fokuswechsel nur diese Hülle rendert. – Overruled by N056 (r12fs/fs5, viewMemory.ts): with
// another tab chosen the board keeps its OWN selection and its panel open, unseen – coming back nothing glides or lays out again.
// r12c/p15a: URL ↔ Auswahl kommt aus useRoutedSelection (Anf. 4), Kopfzeile, Körper und Leiste aus der Seitenhülle ViewShell
// (Anf. 3) – gleich wie im Kalender; die Reiter-Aktionen meldet BoardTabActions an (Anf. 2).

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import type { KindChoice } from '@/core/domain/itemKind';
import type { Id, IsoWeek } from '@/core/domain/types';
import { crashProbe } from '@/dev/crashSwitch';
import { logDevice } from '@/dev/deviceLog';
import { useRenderProbe } from '@/dev/renderProbe';
import { Board } from '@/ui/board/Board';
import { BoardTabActions } from '@/ui/board/BoardTabActions';
import { editFirstTapped } from '@/ui/board/cardTap';
import { useRoutedSelection } from '@/ui/app/useRoutedSelection';
import { ViewShell } from '@/ui/app/ViewShell';
import { handToSuccessor, readWeekOf } from '@/ui/app/weekViews';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { inspectorContent } from '@/ui/inspector/DetailsSide';
import { useSidePanel } from '@/ui/inspector/useSidePanel';
import { MobileBoard } from '@/ui/mobile/MobileBoard';
import { useAppStore } from '@/ui/state/appStore';
import { useValueAfterGlide } from '@/ui/theme/webTransition';

/**
 * The board's double action: the second tap edits the title of the card tapped first (as built in Los B P10); the third press of a
 * triple tap marks the whole title (r13-u4, R13-U4-B2).
 */
const editTitle = (id: Id, _at?: { x: number; y: number }, presses?: 3) => void editFirstTapped(id, presses === 3);

// r14-gf14 (requirement 3): a failure while drawing shows the error page inside the view's shell
export { ViewErrorBoundary as ErrorBoundary } from '@/ui/app/ErrorPage';

export default function BoardScreen() {
  crashProbe('wochenboard');
  useRenderProbe('BoardScreen');
  const { width, height } = useWindowDimensions();
  const addFreshItem = useAppStore((s) => s.addFreshItem);
  // Die Auswahl gehört dem gewählten Reiter: ist der Kalender gewählt, öffnet hier keine Leiste und kein Overlay. Liegt nur
  // eine Route darüber (Einstellungen), bleibt alles stehen – nach der Rückkehr bewegt sich nichts.
  const { selectedId, stale, select: onSelect, clear: closePanel } = useRoutedSelection('item');
  // Details-Leiste: Platzierung, Breite einen gezeichneten Frame später, Inhalt bleibt beim Zugleiten (r12s/p08)
  // r14-gl1 (G-E8; N367): the hull takes its width in the first frame and glides at once – überholt: r13-g5
  // (R13-G5-B1) gave it in the board's deferred relayout (deferWidth), so the hull waited for the board (0.8 s at the iPad ×4)
  const panel = useSidePanel({ windowWidth: width, windowHeight: height, view: 'board', selectedId, selectionStale: stale });
  // r14-fo (E11): the phone's board also across below 500 px high (isPhoneLayout)
  // r14-gl5 (KP-8, Anf. 2): the swap of the two trees in two steps – the window crosses 768 px (Split View, Stage Manager) or 500 px
  // high: the commit of the new size keeps the tree shown, its layout effect reads that tree's week in view while it is still mounted
  // and hands it to the successor (weekViews handToSuccessor), then the swap renders – before the paint (a state set in a layout
  // effect), the old tree never shows at the new size. Before, the phone's board stood on the current week and the board, back
  // across 768 px, somewhere else (reproduced: tests/web/vergangenheit-laderand.spec.ts, „KP-8“).
  const phoneLayout = usePhoneLayout();
  const [isMobile, setIsMobile] = useState(phoneLayout);
  useLayoutEffect(() => {
    if (phoneLayout === isMobile) return;
    const week = readWeekOf('board');
    handToSuccessor('board', week);
    logDevice('board', 'swapTree', { to: phoneLayout ? 'handy' : 'board', week });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the swap after the leaving tree's week is read, before the paint
    setIsMobile(phoneLayout);
  }, [phoneLayout, isMobile]);
  // r14-gl5 (requirement 5): the window's size and rotation in the device log (this route stays mounted; nothing while it is off)
  useEffect(() => logDevice('app', 'window', { width, height, turn: width > height ? 'quer' : 'hoch' }), [width, height]);

  // Zur aktuellen Woche (r12s/p06): kein „Heute“ mehr in der Kopfzeile – das Board trägt den Weg selbst (Ecke „Aktuelle KW“,
  // am Handy der Wochenkopf des Pagers).

  // The phone creates on the board's way (appStore addFreshItem): in a compartment with the day of a weekday compartment (r12s/p13),
  // at the end of the cell, the details open with the new title fully selected – typing replaces it (r12s/p10 requirement 2). r13-g12
  // (G12-E2): `kind` an appointment „Neuer Termin“ or a task „Neue Aufgabe“ (freshTitle); an invalid item (I1–I8) writes nothing
  // and the store has shown the reason as a toast.
  const onAddItem = useCallback(
    async (week: IsoWeek, columnId: Id, slotId?: Id, kind?: KindChoice) => {
      const item = await addFreshItem(week, columnId, 'details', slotId, kind);
      if (item) onSelect(item.id);
    },
    [addFreshItem, onSelect],
  );

  // Schließen (X, Esc) heißt Auswahl aufheben – es gibt nur offen oder zu (N038 Punkt 8): closePanel aus useRoutedSelection
  const renderContent = useMemo(() => inspectorContent(closePanel), [closePanel]);
  const actions = useMemo(() => <BoardTabActions />, []);

  // Das Board rechnet mit der gleitenden Breite der Leiste (Zielbreite, ein Relayout; Lanes und Köpfe gleiten per webTransition)
  // und rendert nur bei eigenen Änderungen (Fokus- und Auswahlwechsel der Hülle reichen nicht hinunter)
  // r14-gl1 (G-E8, Weg b – the rule's fallback: Weg a, laying out while the hull glides, dropped more frames at the iPad ×4; Nachweis
  // r14-gl1): web – the small commit of the hull's width renders no board, the hull glides from the next frame on; the board takes
  // the new width once the hull stands (useValueAfterGlide) and orders itself in its own glide – until then it runs under the hull
  // (its scroll area clips it at the hull's edge), never over it; at the end nothing lies under it. Überholt: r13-g5 (R13-G5-B1) –
  // hull and board in one commit, the hull never ahead of the board. Natively the board takes the width in the same commit as the
  // panel (G-E7; the hook gives it at once there). Nachbesserung (R14-GL1-B3): that commit is drawn in one long frame; the board
  // starts the columns' glides after it, from where they are drawn (Board, webTransition glidesFromWhereDrawn).
  const sideWidth = useValueAfterGlide(panel.width);
  const board = useMemo(
    () => (isMobile ? <MobileBoard onAddItem={onAddItem} onSelect={onSelect} /> : <Board inspectorWidth={sideWidth} onSelect={onSelect} />),
    [isMobile, sideWidth, onAddItem, onSelect],
  );

  return (
    <ViewShell compact={isMobile} side={{ panel, onClose: closePanel, renderContent }} actions={actions} onSecondTap={editTitle}>
      {board}
    </ViewShell>
  );
}
