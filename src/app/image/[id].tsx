// An image card's details as a full-screen route (r13-s6 Nachbesserung, R13-S6-B8): below 768 px a tap on an image card opens
// this like the route of a note, a document or an item (src/ui/canvas/cardRoute.ts) – the picture, its description (the text
// alternative a screen reader speaks for the card, ONE undo entry per change) and its measures; opened from a card (?card=), the
// „⋯“ is the card menu. On the web it lies over the view like doc/[id] (src/app/_layout.tsx, `transparentModal`); back like
// src/app/doc/[id].tsx, Esc closes it once nothing above has the key (useKeyboardShortcuts.web.ts). The card taken off the
// pinboard while shown (its menu, an undo) closes the route; an unknown id shows a short empty state with the way back.

import { ChevronLeft, MoreHorizontal } from 'lucide-react-native';
import { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { type ErrorBoundaryProps, router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { crashProbe } from '@/dev/crashSwitch';
import { RouteErrorPage } from '@/ui/app/ErrorPage';
import { PAGE_ENTER_MARK, PAGE_GROUND, usePageEnter } from '@/ui/app/pageEnter';
import { VIEW_PATH } from '@/ui/app/views';
import { openCardMenuBelow } from '@/ui/canvas/CanvasCardMenu';
import { findCanvasCard } from '@/ui/canvas/cardRoute';
import { ImageDetails, measureAnchor } from '@/ui/canvas/ImageDetails';
import { Text } from '@/ui/common/AppText';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { IconButton } from '@/ui/common/IconButton';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

/** Leave the picture: back, or (opened directly, no history) to the pinboard. */
function leaveImage(): void {
  if (router.canGoBack()) router.back();
  else router.replace(VIEW_PATH.canvas);
}

/** r14-gf14 (requirement 3): a failure while drawing shows the error page instead of ending the app; R14-GF14-B2: with „Schließen“. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteErrorPage {...props} where="Bild" onClose={leaveImage} />;
}

export default function ImageScreen() {
  crashProbe('bild');
  const { id, card } = useLocalSearchParams<{ id: string; card?: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const ready = useAppStore((s) => s.ready);
  // the record of the picture and – opened from a card – that card still on a pinboard
  const exists = useAppStore((s) => s.assets.has(id) && (!card || !!findCanvasCard(s.canvasCards, card)));

  const leaving = useRef(false);
  const close = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    leaveImage();
  }, []);

  const menuRef = useRef<View>(null);
  const shownOnce = useRef(false);
  useEffect(() => {
    if (exists) shownOnce.current = true;
    else if (shownOnce.current) close();
  }, [exists, close]);

  // r14-kr3 (E60): the one entrance of the phone's pages
  const enter = usePageEnter();
  return (
    <View style={[{ flex: 1, backgroundColor: theme.c.surface2, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }, PAGE_GROUND]}>
      <View {...PAGE_ENTER_MARK} style={[styles.page, enter]}>
        <View style={[styles.head, { borderBottomColor: theme.c.border }]}>
          <IconButton onPress={close} label="Zurück" theme={theme}>
            {(c) => <ChevronLeft size={20} color={c} />}
          </IconButton>
          <Eyebrow theme={theme}>Bild</Eyebrow>
          {/* Sammelrunde 1.1-M (R14-BF-N2): the card menu in the head, as in the side panel's – the body has no title of its own */}
          {exists && card ? (
            <>
              <View style={styles.headGap} />
              <IconButton ref={menuRef} onPress={() => measureAnchor(menuRef.current, (anchor) => openCardMenuBelow(card, anchor))} label="Kartenmenü" theme={theme}>
                {(c) => <MoreHorizontal size={18} color={c} />}
              </IconButton>
            </>
          ) : null}
        </View>
        {exists ? (
          <View style={[styles.body, { paddingBottom: insets.bottom }]}>
            <ImageDetails assetId={id} />
          </View>
        ) : ready ? (
          <View style={styles.content}>
            <Text style={[styles.empty, { color: theme.c.muted, fontFamily: FONT.ui }]}>Bild nicht gefunden – vielleicht von der Pinnwand entfernt.</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  head: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, borderBottomWidth: 1 },
  headGap: { flex: 1 },
  body: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16 },
  empty: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
