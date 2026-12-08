// Editor & Dateien (r12c/p16a; Konzept §15 „Bibliothek“; Robin N001, N018 „datein zu Editor&Datein“, N037: the new pages
// structurally in the system): the library as the persistent panel on the left of the page shell (`mode: 'persistent'`,
// libraryWidthFor; from 1024 px always in flow beside the editor – never an overlay, no X, C-E3) and the editor in the full rest
// (DocumentPane). Below 1024 px the library is the page and a tap opens the route doc/[id]. The open document is the address
// parameter ?doc= (useRoutedSelection); it stays open over a view switch (libraryUi). Keys: useLibraryKeys.

import { useCallback, useEffect, useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

import type { Id } from '@/core/domain/types';
import { libraryWidthFor } from '@/core/layout/breakpoints';
import { crashProbe } from '@/dev/crashSwitch';
import { useRenderProbe } from '@/dev/renderProbe';
import { useRoutedSelection } from '@/ui/app/useRoutedSelection';
import { ViewShell } from '@/ui/app/ViewShell';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { useSidePanel } from '@/ui/inspector/useSidePanel';
import { DocumentPane } from '@/ui/library/DocumentPane';
import { Library } from '@/ui/library/Library';
import { editorBeside, libraryOrder, openDocument, setLibrarySelect } from '@/ui/library/libraryActions';
import { LibraryTabActions } from '@/ui/library/LibraryTabActions';
import { useLibraryKeys } from '@/ui/library/useLibraryKeys';
import { useAppStore } from '@/ui/state/appStore';
import { useLibraryUi } from '@/ui/state/libraryUi';

/** A document of the index (the panel's glide keeps the last id only while it exists). */
const documentExists = (id: Id) => useAppStore.getState().docIndex.has(id);

// r14-gf14 (requirement 3): a failure while drawing shows the error page inside the view's shell
export { ViewErrorBoundary as ErrorBoundary } from '@/ui/app/ErrorPage';

export default function DateienScreen() {
  crashProbe('editor');
  useRenderProbe('DateienScreen');
  const { width, height } = useWindowDimensions();
  // r14-fo (E11): the phone's form also across below 500 px high – the library is the page then, a document its route
  const compact = usePhoneLayout();
  const beside = editorBeside(width, height);
  const { stale, select } = useRoutedSelection('doc');
  // the open document stays open while another view is chosen (the library is a place): read from libraryUi, not gated by the tab
  const openId = useLibraryUi((s) => s.selectedDocId);
  const panel = useSidePanel({ windowWidth: width, windowHeight: height, view: 'library', mode: 'persistent', selectedId: openId, exists: documentExists, selectionStale: stale });

  // actions elsewhere (tab actions, keys, menu) select through the address
  useEffect(() => {
    setLibrarySelect(select);
    return () => setLibrarySelect(undefined);
  }, [select]);

  const onOpen = useCallback((id: Id, write: boolean) => openDocument(id, write ? 'write' : undefined), []);
  /** ↑/↓: beside the editor the next document opens (reading); on the page only the highlight moves (Enter opens). */
  const onStep = useCallback(
    (dir: -1 | 1) => {
      const order = libraryOrder();
      if (order.length === 0) return;
      const current = useLibraryUi.getState().selectedDocId;
      const i = current ? order.indexOf(current) : -1;
      const next = order[i < 0 ? (dir > 0 ? 0 : order.length - 1) : Math.max(0, Math.min(order.length - 1, i + dir))];
      if (next === current) return;
      if (beside) select(next);
      else useLibraryUi.getState().select(next);
    },
    [beside, select],
  );
  const enter = useCallback(() => {
    const order = libraryOrder();
    const current = useLibraryUi.getState().selectedDocId;
    const id = current && order.includes(current) ? current : order[0];
    if (id) openDocument(id, 'write');
  }, []);
  const release = useCallback(() => select(undefined), [select]);
  useLibraryKeys({ step: onStep, enter, release });

  const libraryWidth = libraryWidthFor(width);
  const renderContent = useCallback(() => <Library width={libraryWidth} onOpen={onOpen} onStep={onStep} />, [libraryWidth, onOpen, onStep]);
  const actions = useMemo(() => <LibraryTabActions />, []);
  const side = useMemo(() => (beside ? { panel, onClose: release, renderContent } : undefined), [beside, panel, release, renderContent]);
  return (
    <ViewShell compact={compact} side={side} actions={actions}>
      {beside ? <DocumentPane docId={openId} place="view" /> : <Library onOpen={onOpen} onStep={onStep} />}
    </ViewShell>
  );
}
