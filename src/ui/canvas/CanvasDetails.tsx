// What the details panel shows for a chosen pinboard card (r12c/p17b requirement 6 „Was die Leiste zeigt“): for a note and a
// document the document pane in the panel's size (DocumentEditor `panel`, reading – the same as in „Editor & Dateien“), for an
// item the Inspector; the document pane's „⋯“ opens the card menu (an item's details have none since r12fs/fs8 – the chosen card
// carries its menu). While a note or a document is written in its card, the panel reads the same text along (one writer per
// document, 15b); since r13-u3 a document is written in its card too (U-E4), the panel opens only on „⋯ › Details“ or the key I.
// A card whose target is gone shows the placeholder's sentence with „Entfernen“.
// r13-g7 (G7-E1): the panel stands on the right like the board's – an item's details draw their edge line towards the surface (edge).

import { StyleSheet, View } from 'react-native';

import type { Id } from '@/core/domain/types';
import type { SideEdge } from '@/core/layout/breakpoints';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Inspector } from '@/ui/inspector/Inspector';
import { DocumentPane } from '@/ui/library/DocumentPane';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

import { openCardMenuBelow } from './CanvasCardMenu';
import { findCanvasCard } from './cardRoute';
import { ImageDetails } from './ImageDetails';

export function CanvasDetails({ cardId, onClose, edge }: { cardId: Id; onClose: () => void; edge?: SideEdge }) {
  const theme = useTheme();
  const card = useAppStore((s) => findCanvasCard(s.canvasCards, cardId));
  const exists = useAppStore((s) => (!card ? false : card.kind === 'item' ? !!s.items[card.refId] : card.kind === 'image' ? s.assets.has(card.refId) : s.docIndex.has(card.refId)));
  if (!card) return null;
  const onMenu = (anchor: { x: number; y: number; width: number; height: number }) => openCardMenuBelow(cardId, anchor);
  if (!exists) {
    return (
      <View style={styles.orphan}>
        <Text style={[styles.text, { color: theme.c.ink2, fontFamily: FONT.ui }]}>Das Ziel dieser Karte wurde gelöscht.</Text>
        <Chip theme={theme} label="Von der Pinnwand entfernen" onPress={() => void useAppStore.getState().removeCards([cardId])} />
      </View>
    );
  }
  // r12fs/fs8 (W12, FS-E12): no „⋯“ in an item's details – its card menu stays at the chosen card (CanvasCardControls)
  if (card.kind === 'item') return <Inspector itemId={card.refId} onClose={onClose} edge={edge} />;
  // r13-s6: an image card – the picture, its description, its measures
  if (card.kind === 'image') return <ImageDetails assetId={card.refId} onMenu={onMenu} onClose={onClose} />;
  return <DocumentPane docId={card.refId} place="panel" onMenu={onMenu} onClose={onClose} />;
}

const styles = StyleSheet.create({
  orphan: { padding: 16, gap: 12 },
  text: { fontSize: TYPE.body, lineHeight: LINE.body },
});
