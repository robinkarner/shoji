// Palette of a column's colour dot in the edit mode (r12s/p12, req. 3; Robin N024 „Spalten färben“): the eight category colours
// from the tokens as a radio group under the dot. A pick recolours the column through the store (setColumnColor: toast
// „Spaltenfarbe geändert · Rückgängig“) and closes. Keyboard: the current colour has the focus, arrows move, Enter or the space
// bar picks, Esc closes (top Esc layer, D18). Touch: every swatch is a 44-px target (D7). Clicks inside belong to the edit mode
// (data-coleditor: the mode's „click outside“ does not end it). One instance per board header, mounted while the mode is on.
// r14-gf17 (GF17 requirement 3, Gleichheit F-5): the panel (ColorPalettePanel) also serves the settings' column manager – the same
// palette in both places, on the phone the only way to colour a column (before, each tap there stepped to the next colour).

import { Check } from 'lucide-react-native';
import { useRef } from 'react';
import { Modal, Platform, Pressable, type PressableStateCallbackType, StyleSheet, useWindowDimensions, View } from 'react-native';

import { CATEGORY_COLOR_KEYS, type CategoryColorKey, type Column } from '@/core/domain/types';
import { type AnchorRect, placeMenuAtAnchor } from '@/core/layout/menuPlacement';
import { Text } from '@/ui/common/AppText';
import { useScrimGuard } from '@/ui/common/ghostClickShield';
import { ALL_ORIENTATIONS, EDITOR_MARK } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { isTouchPointer } from '@/ui/common/IconButton';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { useColumnPopover } from '@/ui/state/itemUi';
import { CATEGORY, FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

import { usePopupFocus } from './popupFocus';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Four swatches a row, two rows. */
const COLS = 4;
const PAD = 10;
const GAP = 4;
/** Swatch with the mouse; at the touch the 44-px target. */
const SWATCH_MOUSE = 32;
const TITLE_H = 24;
/** Web marks: the panel and the scrim belong to the edit mode; the grid knows its number of columns for the arrow keys. */
const PANEL_MARK = (Platform.OS === 'web' ? { dataSet: { coleditor: '1', cols: String(COLS) } } : {}) as object;
/** Outside the edit mode (the settings): only the grid's number of columns. */
const GRID_MARK = (Platform.OS === 'web' ? { dataSet: { cols: String(COLS) } } : {}) as object;
const CURRENT_MARK = (Platform.OS === 'web' ? { dataSet: { current: '1' } } : {}) as object;

/** The board's palette: the edit mode's colour dot asks for it (useColumnPopover, kind `color`). */
export function ColumnColorPalette() {
  const request = useColumnPopover((s) => (s.request?.kind === 'color' ? s.request : undefined));
  const hide = useColumnPopover((s) => s.hide);
  const column = useAppStore((s) => (request ? s.columns.find((c) => c.id === request.columnId) : undefined));
  if (!request || !column) return null;
  return <ColorPalettePanel column={column} anchor={request.anchor} returnTo={request.returnTo} onClose={hide} editorMarks useEscape={useEscapeLayer} />;
}

export interface ColorPalettePanelProps {
  column: Column;
  /** The trigger's rectangle in the window: the panel stands left-aligned under it. */
  anchor: AnchorRect;
  /** Web: the trigger, which gets the focus back. */
  returnTo: HTMLElement | null;
  onClose: () => void;
  /** The board's edit mode: panel and scrim carry its marks (a click inside does not end the mode). */
  editorMarks?: boolean;
  /** The Esc stack the panel joins (the board's global one; the settings have their own, escapeLayers). */
  useEscape: (active: boolean, onEscape: () => void) => void;
}

/**
 * r14-gf17 (GF17 requirement 3, Gleichheit F-5): the one palette – the board's edit mode and the settings' column manager (on the
 * phone the only way) show the same panel; a pick is the same store action (setColumnColor, one undo entry).
 */
export function ColorPalettePanel({ column, anchor: trigger, returnTo, onClose, editorMarks = false, useEscape }: ColorPalettePanelProps) {
  const theme = useTheme();
  const { width: vw, height: vh } = useWindowDimensions();
  const panelRef = useRef<View>(null);
  useEscape(true, onClose);
  usePopupFocus(true, panelRef, { initial: '[data-current="1"]', returnTo, radios: true });
  const closeFromScrim = useScrimGuard(true, onClose);

  const touch = isTouchPointer();
  const swatch = touch ? TOUCH_TARGET_MIN : SWATCH_MOUSE;
  // + 2: the panel's 1-px border on both sides (else the fourth swatch wraps)
  const width = 2 * PAD + COLS * swatch + (COLS - 1) * GAP + 2;
  const height = 2 * PAD + TITLE_H + 2 * swatch + GAP + 2;
  // left-aligned under the dot (the dot sits at the head's left edge), always inside the window
  const anchor = { ...trigger, x: trigger.x - PAD + 4, width: width };
  const { left, top } = placeMenuAtAnchor(anchor, { width, height }, { width: vw, height: vh });
  const pick = (key: CategoryColorKey) => {
    onClose();
    void useAppStore.getState().setColumnColor(column.id, key);
  };

  return (
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={onClose}>
      <Scrim onPress={closeFromScrim} label="Farbwahl schließen" mark={editorMarks ? EDITOR_MARK : undefined} />
      <View
        ref={panelRef}
        role="radiogroup"
        aria-label={`Farbe von „${column.name}“`}
        {...(editorMarks ? PANEL_MARK : GRID_MARK)}
        style={[styles.panel, { left, top, width, backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]}
      >
        {/* Sammelrunde Los 1.0.1 (R14-GF17-B2, G4): the title says „Farbe“ only – the column's name stands right above the palette
            (head or manager row) and a long one was cut to „Farbe von „Gesundh…“ (no word said); the group's label keeps the name */}
        <Text numberOfLines={1} style={[styles.title, { fontFamily: FONT.uiSemibold, color: theme.c.ink2 }]}>Farbe</Text>
        <View style={styles.grid}>
          {CATEGORY_COLOR_KEYS.map((key) => {
            const current = key === column.colorKey;
            return (
              <Pressable
                key={key}
                role="radio"
                aria-checked={current}
                accessibilityLabel={CATEGORY[key].label}
                onPress={() => pick(key)}
                tabIndex={Platform.OS === 'web' ? (current ? 0 : -1) : undefined}
                {...(current ? CURRENT_MARK : null)}
                style={[styles.swatchHit, { width: swatch, height: swatch }]}
              >
                {({ hovered, pressed }: HoverState) => (
                  <View style={[styles.swatchFace, { borderColor: current ? theme.c.ink : hovered || pressed ? theme.c.controlEdge : 'transparent' }]}>
                    <View style={[styles.swatch, { backgroundColor: theme.cat(key) }]}>{current ? <Check size={12} color={theme.c.surface} strokeWidth={3} /> : null}</View>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', padding: PAD, borderWidth: 1, borderRadius: RADIUS.surface },
  title: { height: TITLE_H, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, paddingHorizontal: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  swatchHit: { alignItems: 'center', justifyContent: 'center' },
  // selected: a ring in ink around the swatch and a tick – the choice shows in form, not in colour alone (Plan §7.1)
  swatchFace: { width: 28, height: 28, borderRadius: RADIUS.control, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 20, height: 20, borderRadius: RADIUS.part, alignItems: 'center', justifyContent: 'center' },
});
