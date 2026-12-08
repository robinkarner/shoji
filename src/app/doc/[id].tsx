// A document as a full-screen route (r12c/p15b requirement 5): used below 768 px everywhere and from the library page below
// 1024 px (16a requirement 1); on the web it lies transparently over the view like the details route (src/app/_layout.tsx,
// `transparentModal`). Back like src/app/item/[id].tsx: with history back, without onto the board; Esc closes it once nothing above
// has the key (the editor's Esc first ends the writing, C-E14 (c)). r12c/p16a: the content is the same pane as beside the library
// (DocumentPane: title field, meta line, task chips with the picker, Lesen | Schreiben, the document's menu). The document is read
// into the preload store on opening; an unknown id shows a short empty state with the way back, a document deleted while shown
// closes the route.

import { ChevronLeft } from 'lucide-react-native';
import { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { type ErrorBoundaryProps, router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { crashProbe } from '@/dev/crashSwitch';
import { RouteErrorPage } from '@/ui/app/ErrorPage';
import { PAGE_ENTER_MARK, PAGE_GROUND, usePageEnter } from '@/ui/app/pageEnter';
import { VIEW_PATH } from '@/ui/app/views';
import { Text } from '@/ui/common/AppText';
import { IconButton } from '@/ui/common/IconButton';
import { openCardMenuBelow } from '@/ui/canvas/CanvasCardMenu';
import { useCloseWithCard } from '@/ui/canvas/useCardPage';
import { DocumentPane, PaneEyebrow } from '@/ui/library/DocumentPane';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

/** Leave the document: back, or (opened directly, no history) to the board. */
function leaveDocument(): void {
  if (router.canGoBack()) router.back();
  else router.replace(VIEW_PATH.board);
}

/** r14-gf14 (requirement 3): a failure while drawing shows the error page instead of ending the app; R14-GF14-B2: with „Schließen“. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteErrorPage {...props} where="Dokument" onClose={leaveDocument} />;
}

export default function DocumentScreen() {
  crashProbe('dokument');
  // r12c/p17b requirement 6: opened from a pinboard card (?card=), the head's „⋯“ is the card menu
  const { id, card } = useLocalSearchParams<{ id: string; card?: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const ready = useAppStore((s) => s.ready);
  const exists = useAppStore((s) => s.docIndex.has(id));

  // once: a document deleted takes its card along (R14-PT-B4) – both ask to close, the history goes back one step
  const leaving = useRef(false);
  const close = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    // a card's page opened directly (no history) leads to its pinboard
    if (card && !router.canGoBack()) router.replace(VIEW_PATH.canvas);
    else leaveDocument();
  }, [card]);
  // R14-PT-B4: opened from a pinboard card, the page goes with that card (moved or taken off), as the picture's page does
  useCloseWithCard(card, close);

  useEffect(() => {
    if (id) void useAppStore.getState().preloadDocument(id);
  }, [id]);

  // deleted while shown (its menu, an undo): the route closes – the toast with „Rückgängig“ stays; an unknown id keeps its note
  const shownOnce = useRef(false);
  useEffect(() => {
    if (exists) shownOnce.current = true;
    else if (shownOnce.current) close();
  }, [exists, close]);

  // r14-kr3 (E60): the one entrance of the phone's pages – also from the library between 768 and 1023 px, where it is a page too
  const enter = usePageEnter();
  return (
    <View style={[{ flex: 1, backgroundColor: theme.c.surface2, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }, PAGE_GROUND]}>
      <View {...PAGE_ENTER_MARK} style={[styles.page, enter]}>
        <View style={[styles.head, { borderBottomColor: theme.c.border }]}>
          <IconButton onPress={close} label="Zurück" theme={theme}>
            {(c) => <ChevronLeft size={20} color={c} />}
          </IconButton>
          {exists ? <PaneEyebrow docId={id} theme={theme} /> : null}
        </View>
        {exists ? (
          <View style={[styles.body, { paddingBottom: insets.bottom }]}>
            <DocumentPane docId={id} place="route" onMenu={card ? (anchor) => openCardMenuBelow(card, anchor) : undefined} />
          </View>
        ) : ready ? (
          <View style={styles.content}>
            <Text style={[styles.empty, { color: theme.c.muted, fontFamily: FONT.ui }]}>Dokument nicht gefunden – vielleicht gelöscht.</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  head: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, borderBottomWidth: 1 },
  body: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16 },
  empty: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
