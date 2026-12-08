// Pinnwand (View 3, KONZEPT-LEINWAND.md; r12c/p17b): in der Seitenhülle (r12c/p15a, Anf. 3) – Kopfzeile mit den Reiter-Aktionen
// der Pinnwand (CanvasTabActions: Pinnwand-Wahl, Zoom, „+ Notiz“, „+ Dokument“, „Liste“, am Touch „Auswählen“), Körper im
// Tisch-Ton mit der Fläche (src/ui/canvas/CanvasSurface.tsx) oder der Liste (CanvasList), und die Leiste: die Details der
// gewählten Karte, ab 768 px immer als Overlay (`overlayOnly`, C-E3) – auch am Touch, keine Route –, darunter öffnet ein Tipp
// die Route des Ziels (doc/[id], item/[id]). Auswahl ↔ Adresse über useRoutedSelection('card') (?card=). Die Doppel-Aktion der
// Pinnwand (der zweite Tipp, den der Schutz aus B P8+9 der zuerst getippten Karte gibt): Notiz und Dokument schreiben in der
// Karte, Elementkarte bekommt den Cursor im Titel (canvasActions.doubleAction).
// r13-u3 (U-E4, Robin N061 V349): ab 768 px wählt ein Tipp ohne Leiste; die Leiste kommt nur über „⋯ › Details“ oder die Taste I
// (canvasUi.panelOpen) und folgt dann der Auswahl; nur dann trägt die Adresse ?card= (Tor wie im Kalender, r13-u2). Am Handy
// bleibt die Route.
// r13-g7 (G7-E1, Robin N083 V389 „element seitenmenü … bitte rechts“, N095 V408): die Leiste steht rechts wie in Board und
// Kalender, für jede Kartenart (Element, Notiz, Dokument, Bild); die Kante zur Fläche zeichnet der Inhalt (edge).

import { useCallback, useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { DEFAULT_CANVAS_ID } from '@/core/canvas/cardRules';
import type { Id } from '@/core/domain/types';
import type { SideEdge } from '@/core/layout/breakpoints';
import { crashProbe } from '@/dev/crashSwitch';
import { useRenderProbe } from '@/dev/renderProbe';
import { type AddressGate, useRoutedSelection } from '@/ui/app/useRoutedSelection';
import { ViewShell } from '@/ui/app/ViewShell';
import { secondTapAction } from '@/ui/canvas/canvasActions';
import { CanvasDetails } from '@/ui/canvas/CanvasDetails';
import { CanvasList } from '@/ui/canvas/CanvasList';
import { CanvasSurface } from '@/ui/canvas/CanvasSurface';
import { CanvasTabActions } from '@/ui/canvas/CanvasTabActions';
import { CanvasIslands } from '@/ui/canvas/CanvasToolbar';
import { useCanvasUi } from '@/ui/canvas/canvasUi';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { loadActiveCanvas, useCanvasView } from '@/ui/canvas/canvasViewStore';
import { findCanvasCard } from '@/ui/canvas/cardRoute';
import type { SideWhere } from '@/ui/inspector/DetailsSide';
import { useSidePanel } from '@/ui/inspector/useSidePanel';
import { useAppStore } from '@/ui/state/appStore';

/** A card of any pinboard (the panel's glide keeps the last id only while it exists). */
const cardExists = (id: Id) => !!findCanvasCard(useAppStore.getState().canvasCards, id);
// the third press of a triple tap (r13-u4) changes nothing on the pinboard: its note marks the text itself
const onSecondTap = (id: Id, at?: { x: number; y: number }, presses?: 3) => {
  if (presses !== 3) secondTapAction(id, at);
};
/** An address with ?card= brought the choice (a link, back or forward): the panel opens with it. */
const openPanelFromAddress = () => useCanvasUi.getState().setPanelOpen(true);

// r14-gf14 (requirement 3): a failure while drawing shows the error page inside the view's shell
export { ViewErrorBoundary as ErrorBoundary } from '@/ui/app/ErrorPage';

export default function PinnwandScreen() {
  crashProbe('pinnwand');
  useRenderProbe('PinnwandScreen');
  const { width, height } = useWindowDimensions();
  // r14-fo (E11): the phone's pinboard also across below 500 px high
  const compact = usePhoneLayout();
  // r13-u3: the panel only when wanted (below 768 px the route as before – the gate does not apply there); „Liste“ has no card
  // to write in: a row's tap opens the details as before
  const listMode = useCanvasUi((s) => s.listMode);
  const panelWanted = useCanvasUi((s) => s.panelOpen);
  const panelOpen = compact || listMode || panelWanted;
  const gate = useMemo<AddressGate>(() => ({ open: panelOpen, onAddress: openPanelFromAddress }), [panelOpen]);
  const { selectedId, stale, select, clear } = useRoutedSelection('card', gate);
  const chosen = useCanvasView((s) => s.activeCanvasId);
  const known = useAppStore((s) => s.canvases.some((c) => c.id === chosen));
  const first = useAppStore((s) => s.canvases[0]?.id);
  const canvasId = known ? chosen : (first ?? DEFAULT_CANVAS_ID);
  useEffect(() => {
    void loadActiveCanvas();
  }, []);
  const panel = useSidePanel({ windowWidth: width, windowHeight: height, view: 'canvas', selectedId: panelOpen ? selectedId : undefined, exists: cardExists, selectionStale: stale, overlayOnly: true });
  const renderContent = useCallback((id: Id | undefined, _where: SideWhere, edge: SideEdge) => (id ? <CanvasDetails cardId={id} onClose={clear} edge={edge} /> : null), [clear]);
  const side = useMemo(() => ({ panel, onClose: clear, renderContent }), [panel, clear, renderContent]);
  const actions = useMemo(() => <CanvasTabActions canvasId={canvasId} />, [canvasId]);
  // r13-gk2 (N187, SPEZ §6.1): the surface carries its islands itself (beside its gestures); „Liste“ has no surface – the pinboard's
  // name and the tools stand over the list, so nothing is lost there (a new note, a document, a picture)
  const body = useMemo(
    () =>
      listMode ? (
        <View style={styles.fill}>
          <CanvasList canvasId={canvasId} select={select} />
          <CanvasIslands canvasId={canvasId} list />
        </View>
      ) : (
        <CanvasSurface canvasId={canvasId} select={select} />
      ),
    [listMode, canvasId, select],
  );
  return (
    <ViewShell compact={compact} side={side} actions={actions} onSecondTap={onSecondTap}>
      {body}
    </ViewShell>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
