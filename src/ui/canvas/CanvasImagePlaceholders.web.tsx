// The placeholders of pictures on their way onto the pinboard (r13-g15, G15-E2), drawn in the surface's world layer above the cards:
// each in its card's final rectangle (world units – the world's transform moves and scales them, nothing per frame), in the image
// card's look (its radius, hairline edge, shadow1), the picture itself from the file filling it, „wird eingefügt …“ small and quiet
// at its foot (muted on surface). A file the browser cannot decode shows a quiet surface2 in its place until its toast. Not
// choosable, not draggable: presses go through to the surface. Renders only when a placeholder comes or goes (its own store).

import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Id } from '@/core/domain/types';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { useImagePlaceholders } from './imagePlaceholders';

/** The foot's text (German UI). */
export const PLACEHOLDER_TEXT = 'wird eingefügt …';

const IMG_STYLE = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' } as const;
/** The Element Timing name of a placeholder's picture (r13-g15 measurement: event until the picture is painted). */
export const PLACEHOLDER_PAINT_NAME = 'bildplatzhalter';
const PAINT_MARK = { elementtiming: PLACEHOLDER_PAINT_NAME } as object;

export const CanvasImagePlaceholders = memo(function CanvasImagePlaceholders({ canvasId, theme }: { canvasId: Id; theme: Theme }) {
  useRenderProbe('CanvasImagePlaceholders');
  const list = useImagePlaceholders((s) => s.list);
  const shown = useMemo(() => list.filter((p) => p.canvasId === canvasId), [list, canvasId]);
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((p) => (
        <View
          key={p.key}
          style={[styles.box, { left: p.rect.x, top: p.rect.y, width: p.rect.width, height: p.rect.height, borderColor: theme.c.border, backgroundColor: theme.c.surface2, boxShadow: theme.c.shadow1 }]}
          {...({ dataSet: { imageplaceholder: p.url ? '1' : 'leer' }, role: 'img', 'aria-label': 'Bild wird eingefügt' } as object)}
        >
          {/* elementtiming: the measurement (bildvorschau.cjs) reads when the picture was painted (Element Timing) */}
          {p.url ? <img src={p.url} alt="" draggable={false} decoding="async" style={IMG_STYLE} {...PAINT_MARK} /> : null}
          <View style={styles.footRow}>
            <View style={[styles.foot, { backgroundColor: theme.c.surface }]}>
              <Text numberOfLines={1} style={[styles.footText, { color: theme.c.muted, fontFamily: FONT.ui }]}>
                {PLACEHOLDER_TEXT}
              </Text>
            </View>
          </View>
        </View>
      ))}
    </>
  );
});

const styles = StyleSheet.create({
  box: { position: 'absolute', borderRadius: RADIUS.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', pointerEvents: 'none' },
  // small and quiet at the foot: a pill 8 in from the bottom left, never wider than the card less its margins
  footRow: { position: 'absolute', left: 8, right: 8, bottom: 8, flexDirection: 'row' },
  foot: { flexShrink: 1, paddingHorizontal: 8, paddingVertical: 2, borderRadius: RADIUS.block },
  footText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
