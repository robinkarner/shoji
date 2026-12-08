// The photos page in 1.1 (r14-ph, ME20, ADR 0025; Robin N314 „Und dann fügst du noch jetzt einmal in der 1.1 eine Comes Later, wie
// wir es ursprünglich auch dann in Tagesplan hatten“, N319 „das Foto ist mir wurscht. Ja, mach einfach irgendwas halbwegs hin.“):
// only a page that says the view comes later – the one PlaceholderPage of the day plan with a sketch of a timeline with picture
// tiles (the mock-up .werkstatt/n314/fuer-robin/5-platzhalter.png, drawn by .werkstatt/n314/symbole/platzhalter.mjs): three days
// (Sa, So, Mi) on the same rail, each with a few tiles in the categories' soft fills – a sun and one hill line in the category's
// colour, one tile a video with a play sign – and under the first row a note bar like a block. No photo function, no permission,
// no data. Name, sentence and sketch are proposals of the lead, unconfirmed (Robin: „egal“).

import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import type { CategoryColorKey } from '@/core/domain/types';
import { PlaceholderPage, SKETCH_RAIL_W, SKETCH_TIME_W, SketchCard } from '@/ui/app/PlaceholderPage';
import { Text } from '@/ui/common/AppText';
import { categorySoft, FONT, RADIUS } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

/** The page's sentence (ME20, wörtlich). */
export const PHOTOS_TEXT = 'Hier bekommen deine Fotos und Videos einen Platz: auf einer Zeitleiste, leicht zu finden und verbunden mit deinen Wochen, Terminen und Dokumenten.';

/** The page (web mark `data-photos`, set by PlaceholderPage). */
export function PhotosPage({ compact }: { compact: boolean }) {
  const theme = useTheme();
  return <PlaceholderPage view="photos" text={PHOTOS_TEXT} sketch={<PhotosSketch theme={theme} />} compact={compact} />;
}

/** One tile: its share of the row, the category, a video (play sign instead of the sun). */
interface Tile {
  share: number;
  category: CategoryColorKey;
  video?: boolean;
}

/** A day of the sketch: its short name, the height and tiles of its row, and the category of a note bar under the row. */
const DAYS: readonly { day: string; h: number; tiles: readonly Tile[]; note?: CategoryColorKey }[] = [
  { day: 'Sa', h: 56, tiles: [{ share: 3, category: 'green' }, { share: 2, category: 'blue' }], note: 'green' },
  { day: 'So', h: 42, tiles: [{ share: 2, category: 'violet' }, { share: 2, category: 'green' }, { share: 3, category: 'blue', video: true }] },
  { day: 'Mi', h: 42, tiles: [{ share: 2, category: 'blue' }, { share: 3, category: 'violet' }] },
];
/** The index of each day's first tile, counted through the whole sketch (the pictures alternate by it). */
const FIRST_TILE = DAYS.map((_, i) => DAYS.slice(0, i).reduce((s, d) => s + d.tiles.length, 0));

/**
 * Width of the tiles' column in the card at its full 360 px: 360 − 2 (border) − 36 (padding) − 44 (days) − 14 (rail) = 264. The
 * tiles take their share of it (whole pixels, the mock-up's widths); on a narrower card (a phone, maxWidth 100 %) they shrink with
 * the row and their picture is cut at the right instead of squeezed.
 */
const TILES_W = 360 - 2 - 36 - SKETCH_TIME_W - SKETCH_RAIL_W;
const TILE_GAP = 6;
const DAY_GAP = 10;
const NOTE_H = 20;
const PLAY = 16;

/** Whole-pixel widths of a row's tiles by their shares (the mock-up: floor of the share of the room between the gaps). */
function tileWidths(tiles: readonly Tile[]): number[] {
  const sum = tiles.reduce((s, t) => s + t.share, 0);
  const room = TILES_W - TILE_GAP * (tiles.length - 1);
  return tiles.map((t) => Math.floor((room * t.share) / sum));
}

/**
 * The picture of tile `index` (counted through the whole sketch, as the mock-up does): a sun (not on every second tile of three, not
 * on a video) at 20 % or 74 % of the width, and one hill line whose top stands at 62 % or 34 % – in the category's colour, faint.
 */
function TilePicture({ w, h, color, index, video }: { w: number; h: number; color: string; index: number; video: boolean }) {
  const x = index % 2 ? 0.34 : 0.62;
  const sun = !video && index % 3 !== 1;
  const hill = `M0 ${h * 0.88} L${w * (x - 0.1)} ${h * 0.52} Q${w * x} ${h * 0.4} ${w * (x + 0.1)} ${h * 0.52} L${w} ${h * 0.8} V${h} H0z`;
  return (
    <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      {sun ? <Circle cx={w * (index % 2 ? 0.74 : 0.2)} cy={h * 0.3} r={Math.max(3, h * 0.11)} fill={color} opacity={0.45} /> : null}
      <Path d={hill} fill={color} opacity={0.32} />
    </Svg>
  );
}

/** The play sign of a video tile, in the middle of the tile. */
function PlaySign({ color }: { color: string }) {
  return (
    <View style={styles.play}>
      <Svg width={PLAY} height={PLAY} viewBox="0 0 16 16">
        <Path d="M5 3.5 L12.5 8 L5 12.5z" fill={color} stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

/** Three days of pictures on the rail of the sketch's card; no words but the days. */
function PhotosSketch({ theme }: { theme: Theme }) {
  const mono = { fontFamily: FONT.mono, color: theme.c.muted };
  return (
    <SketchCard theme={theme}>
      {DAYS.map((d, di) => {
        const widths = tileWidths(d.tiles);
        return (
          <View key={d.day} style={[styles.day, di < DAYS.length - 1 ? { marginBottom: DAY_GAP } : null]}>
            <Text style={[styles.dayName, mono]}>{d.day}</Text>
            <View style={styles.dayBody}>
              <View style={styles.row}>
                {d.tiles.map((t, ti) => {
                  const color = theme.cat(t.category);
                  return (
                    <View key={ti} style={[styles.tile, { width: widths[ti], height: d.h, backgroundColor: categorySoft(t.category, theme.name) }]}>
                      <TilePicture w={widths[ti]} h={d.h} color={color} index={FIRST_TILE[di] + ti} video={!!t.video} />
                      {t.video ? <PlaySign color={color} /> : null}
                    </View>
                  );
                })}
              </View>
              {d.note ? <View style={[styles.note, { backgroundColor: categorySoft(d.note, theme.name), borderLeftColor: theme.cat(d.note) }]} /> : null}
            </View>
          </View>
        );
      })}
    </SketchCard>
  );
}

const styles = StyleSheet.create({
  day: { flexDirection: 'row', alignItems: 'flex-start' },
  dayName: { width: SKETCH_TIME_W, paddingTop: 2, fontSize: 11, lineHeight: 16, textAlign: 'center' },
  dayBody: { flex: 1, marginLeft: SKETCH_RAIL_W, gap: TILE_GAP },
  row: { flexDirection: 'row', gap: TILE_GAP },
  // a tile keeps its share and shrinks with a narrower card; its picture is cut at the right, never squeezed
  tile: { flexShrink: 1, minWidth: 0, borderRadius: 4, overflow: 'hidden' },
  play: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  // the note bar under the first row: like a block of the day plan (the block's corner, a 3-px edge in the category's colour)
  note: { height: NOTE_H, width: '58%', borderRadius: RADIUS.block, borderLeftWidth: 3 },
});
