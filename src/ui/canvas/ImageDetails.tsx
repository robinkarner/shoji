// The details of an image card (r13-s6 requirements 4 and 5): the picture as large as the panel allows (the stored image; this
// device fetches it from the sync target when only the preview came along), its description – the text alternative a screen
// reader speaks for the card („Alternativtext bearbeitbar“, ONE undo entry per change: appStore.setAssetAlt) – and a quiet line
// with its measures, type and size. The head: in the side panel the details' (r14-bf, P17; überholt: like a document's, the title
// beside „⋯“ and „Schließen“). Sammelrunde 1.1-M (R14-BF-N2): no title in the body – a picture's title IS its description
// (imageTitle), so a long one stood twice, bold and again in the field; the head names it „Bild“, the field holds the text.
// R13-S6-B8: also the content of the route image/[id] below 768 px (src/app/image/[id].tsx) – there the route's head has „Zurück“
// and, opened from a card, „⋯“ (measureAnchor), so neither here.

import { MoreHorizontal, X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Image, Platform, ScrollView, StyleSheet, View } from 'react-native';

import type { Asset, Id } from '@/core/domain/types';
import { Text } from '@/ui/common/AppText';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { Field } from '@/ui/common/Field';
import { IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { DETAILS_HEAD_BTN, detailsHeadPadRight } from '@/ui/inspector/detailsRow';
import { PanelWidthToggle } from '@/ui/inspector/PanelWidthToggle';
import { ASSET_PLACEHOLDER_TEXT, useAssetUrl } from '@/ui/markdown/useAssetMarkdown';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

import { imageTitle } from './CanvasCardFace';

/** „2048 × 1536 · JPEG · 1,2 MB“ */
export function imageInfoLine(asset: Asset): string {
  const parts: string[] = [];
  if (asset.width && asset.height) parts.push(`${asset.width} × ${asset.height}`);
  parts.push(asset.mime === 'image/png' ? 'PNG' : asset.mime === 'image/jpeg' ? 'JPEG' : asset.mime.replace(/^image\//, '').toUpperCase());
  const kb = asset.bytes / 1000;
  parts.push(kb >= 1000 ? `${(kb / 1000).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(kb))} kB`);
  return parts.join(' · ');
}

const PANE_MARK = (Platform.OS === 'web' ? { dataSet: { imagepane: '' } } : {}) as object;
/** r13-gk1: a wanted scroll area (thin bar, src/ui/common/scrollArea.ts). */
const SCROLL_MARK = (Platform.OS === 'web' ? { dataSet: { scrollarea: '1' } } : {}) as object;
/** Web: the panel's head, as the details' (tests). */
const HEAD_MARK = (Platform.OS === 'web' ? { dataSet: { imagehead: '1' } } : {}) as object;
/** The picture's frame is at most this high (as before); its width follows the picture's proportions. */
const FRAME_MAX_H = 420;

export type MenuAnchor = { x: number; y: number; width: number; height: number };

/** Where a menu button stands on the screen (web: its box; native: measureInWindow) – the anchor its menu opens below. */
export function measureAnchor(view: View | null, then: (anchor: MenuAnchor) => void): void {
  const node = view as unknown as { getBoundingClientRect?: () => DOMRect; measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;
  const rect = node?.getBoundingClientRect?.();
  if (rect) then({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
  else node?.measureInWindow?.((x, y, width, height) => then({ x, y, width, height }));
}

export function ImageDetails({ assetId, onMenu, onClose }: { assetId: Id; onMenu?: (anchor: MenuAnchor) => void; onClose?: () => void }) {
  const theme = useTheme();
  const asset = useAppStore((s) => s.assets.get(assetId));
  const url = useAssetUrl(assetId, 'full');
  const saved = asset?.alt ?? '';
  // the draft belongs to the saved text it started from: a change from elsewhere (undo, another device) shows at once
  const [draft, setDraft] = useState({ base: saved, text: saved });
  const alt = draft.base === saved ? draft.text : saved;
  const setAlt = (text: string) => setDraft({ base: saved, text });
  const menuRef = useRef<View>(null);
  if (!asset) return null;
  const commit = () => void useAppStore.getState().setAssetAlt(assetId, alt);
  const openMenu = () => {
    if (onMenu) measureAnchor(menuRef.current, onMenu);
  };
  const aspect = asset.width && asset.height ? asset.width / asset.height : 4 / 3;
  const body = (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" {...SCROLL_MARK}>
      {/* Nachbesserung r14-sz (R14-SZ-G4; G4 „kein Rahmen im Rahmen“): the frame holds the picture – at most FRAME_MAX_H high and
          then as wide as the picture, at the content's left edge (before: the panel's whole width, at 720–800 px about 105 px of
          empty frame on either side of a picture capped in height) */}
      <View style={[styles.frame, { aspectRatio: aspect, maxWidth: FRAME_MAX_H * aspect, borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
        {url ? (
          <Image source={{ uri: url }} style={styles.image} resizeMode="contain" accessibilityLabel={imageTitle(asset)} />
        ) : (
          <Text style={[styles.muted, { color: theme.c.muted, fontFamily: FONT.ui }]}>{url === null ? ASSET_PLACEHOLDER_TEXT.missing : ASSET_PLACEHOLDER_TEXT.loading}</Text>
        )}
      </View>
      <Text style={[styles.label, { color: theme.c.ink2, fontFamily: FONT.uiSemibold }]} nativeID="image-alt-label">
        Beschreibung
      </Text>
      <Field
        theme={theme}
        value={alt}
        onChangeText={setAlt}
        onBlur={commit}
        onSubmitEditing={commit}
        onCancel={() => setAlt(saved)}
        placeholder="Was zeigt das Bild?"
        accessibilityLabel="Beschreibung des Bildes"
        returnKeyType="done"
        maxLength={300}
      />
      <Text style={[styles.muted, { color: theme.c.muted, fontFamily: FONT.ui }]}>Screenreader lesen sie anstelle des Bildes vor.</Text>
      <Text style={[styles.muted, { color: theme.c.muted, fontFamily: FONT.mono }]}>{imageInfoLine(asset)}</Text>
    </ScrollView>
  );
  if (!onClose) return <View style={styles.pane} {...PANE_MARK}>{body}</View>;
  // r14-bf (P17): in the side panel the details' head – 48 high with its line, buttons of 32 (44 at the touch) at the same places, the
  // X on the same axis; „Kartenmenü“ stands where an item's bin does (a picture's way off the pinboard is in it), the title in the body
  const touch = isTouchPointer();
  return (
    <View style={styles.pane} {...PANE_MARK}>
      <View style={[styles.head, { paddingRight: detailsHeadPadRight(touch), borderBottomColor: theme.c.border }]} {...HEAD_MARK}>
        <Eyebrow theme={theme}>Bild</Eyebrow>
        <View style={styles.headGap} />
        {/* r14-sl1 (requirement 3): in the side panel „Leiste breiter / schmaler“ – nothing on the image's page */}
        <PanelWidthToggle theme={theme} size={DETAILS_HEAD_BTN} />
        {onMenu ? (
          <IconButton ref={menuRef} onPress={openMenu} label="Kartenmenü" theme={theme} size={DETAILS_HEAD_BTN}>
            {(c) => <MoreHorizontal size={18} color={c} />}
          </IconButton>
        ) : null}
        <IconButton onPress={onClose} label="Schließen" theme={theme} size={DETAILS_HEAD_BTN}>
          {(c) => <X size={18} color={c} />}
        </IconButton>
      </View>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  pane: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 10 },
  // the details' head (Inspector styles.head)
  head: { height: 48, flexDirection: 'row', alignItems: 'center', paddingLeft: 16, gap: 2, borderBottomWidth: 1 },
  headGap: { flex: 1, minWidth: 8 },
  frame: { width: '100%', maxHeight: FRAME_MAX_H, alignSelf: 'flex-start', borderRadius: RADIUS.surface, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  label: { fontSize: TYPE.chip, lineHeight: LINE.chip, marginTop: 4 },
  muted: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
