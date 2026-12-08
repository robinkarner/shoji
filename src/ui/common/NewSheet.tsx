// The sheet „Neu“ of the one floating „+“ (r14-al1, Auftrag runde14-1.0.2-teil-d Paket AL1, E48, E49; Robin N214 „Ich würde auf
// jeden Fall das Plus unten in irgendeiner Form lassen, weil das ist dann die Notlösung“, N283 „Vom Gefühl her macht es da vielleicht
// schon Sinn, weiter über das Plus unten im Eck zu bleiben“, N215-8): on top the columns as chips (the one offered first chosen –
// core/layout/newSheet newSheetColumn), below two large buttons „Aufgabe“ and „Termin“ with the symbols the elements carry (the
// task's circle, the appointment's calendar); a press creates in the shown week and the chosen column and closes the sheet. The build
// of the sheet „Verschieben nach“ (MoveSheet: head with X, a section „Spalte“ with the details' column chips, frame and scrim) and its
// place (E24, placeMoveSheet: over the „+“, else beside it; in the phone's operation from below over the whole width) – no rule of
// its own. Esc, X and a press beside close it. It is the way that is always there (N214 „Notlösung“), never a pop-up on a tap on a
// free area (N283 „für was brauche ich da direkt ein Pop-up?“).

import { Calendar, Circle, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { type LayoutChangeEvent, Modal, Platform, Pressable, type PressableStateCallbackType, StyleSheet, useWindowDimensions, View } from 'react-native';

import { weekLabel } from '@/core/domain/isoWeek';
import type { KindChoice } from '@/core/domain/itemKind';
import type { Column, Id, IsoWeek } from '@/core/domain/types';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { bottomSheetHeight, MOVE_SHEET_FRAME, MOVE_SHEET_PAD, moveSheetWidth, placeMoveSheet } from '@/core/layout/moveSheet';
import { topbarHeight } from '@/core/layout/topbarFit';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { ALL_ORIENTATIONS } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { useScrimGuard } from '@/ui/common/scrimGuard';
import { Section } from '@/ui/common/Section';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { usePhoneLayout, useSafeInsets } from '@/ui/common/usePhoneLayout';
import { DETAILS_ROW_H } from '@/ui/inspector/detailsRow';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** The sheet's name (its heading and, for assistive technology, the dialog's; E31 „Neu“). */
export const NEW_SHEET_TITLE = 'Neu';
/** The head: 44 px with a mouse, 52 at the touch (the X's 44-px target with room) – as „Verschieben nach“. */
const HEAD_H = { mouse: 44, touch: 52 } as const;
/** The bottom sheet's grip over its head (the phone's sheets). */
const GRIP = { width: 36, height: 4, top: 8 } as const;
/** The two large buttons (E48 „zwei große Knöpfe“): 48 px – above the touch's 44, the mock-up's height. */
export const NEW_SHEET_KIND_H = 48;
/** Between the column chips and the two buttons, and below them. */
const KIND_GAP = 16;

const KIND: Record<KindChoice, { word: string; Icon: typeof Circle }> = {
  task: { word: 'Aufgabe', Icon: Circle },
  event: { word: 'Termin', Icon: Calendar },
};

/** A button's name for assistive technology (E31; Anforderung 6 „Aufgabe in Sport, KW 48 anlegen“). */
export function newSheetKindLabel(kind: KindChoice, columnName: string, week: IsoWeek): string {
  return `${KIND[kind].word} in ${columnName}, ${weekLabel(week)} anlegen`;
}

/** The column chosen last in the sheet in this session (E48 „vorgewählt: die zuletzt beim Anlegen gewählte“) – not stored. */
let lastColumnId: Id | undefined;
export function lastNewSheetColumn(): Id | undefined {
  return lastColumnId;
}
function rememberColumn(id: Id): void {
  lastColumnId = id;
}

/** Web: the dialog (RN's View passes role and aria-* through), the sheet and its two buttons for the tests. */
const DIALOG = (Platform.OS === 'web' ? { role: 'dialog', 'aria-modal': true, 'aria-label': NEW_SHEET_TITLE } : { accessibilityViewIsModal: true, accessibilityLabel: NEW_SHEET_TITLE }) as object;
const sheetMark = (bottom: boolean): object => (Platform.OS === 'web' ? { dataSet: { newsheet: bottom ? 'bottom' : 'one' } } : { testID: 'newsheet' });
const kindMark = (kind: KindChoice): object => (Platform.OS === 'web' ? { dataSet: { newkind: kind } } : { testID: `newsheet-${kind}` });

export interface NewSheetProps {
  theme: Theme;
  /** The shown columns (board order) – the chips. */
  columns: readonly Column[];
  /** The week the new item goes into (the board's week in view, the chosen card's, the phone's page). */
  week: IsoWeek;
  /** The column chosen when the sheet opens. */
  columnId: Id | undefined;
  /** The floating „+“ in the window (E24: the sheet stands over it, else beside it). */
  anchor: AnchorRect;
  /** A button pressed: the host creates `kind` in `columnId` (the sheet has closed already). */
  onCreate: (kind: KindChoice, columnId: Id) => void;
  onClose: () => void;
}

type PressState = PressableStateCallbackType & { hovered?: boolean };

export function NewSheet({ theme, columns, week, columnId: initial, anchor, onCreate, onClose }: NewSheetProps) {
  const touch = isTouchPointer();
  const phone = usePhoneLayout();
  const safe = useSafeInsets();
  const viewport = useWindowDimensions();
  const [columnId, setColumnId] = useState<Id | undefined>(initial);
  useEscapeLayer(true, onClose);
  const closeFromScrim = useScrimGuard(true, onClose);
  const bottom = phone;
  const width = bottom ? viewport.width - safe.left - safe.right : moveSheetWidth('one');
  const headH = (touch ? HEAD_H.touch : HEAD_H.mouse) + (bottom ? GRIP.top + GRIP.height : 0);
  // its natural height (head and content) once measured; until then it stands unseen
  const [contentH, setContentH] = useState<number | undefined>(undefined);
  const onContentLayout = useCallback((e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    setContentH((m) => (m !== undefined && Math.abs(m - h) < 0.5 ? m : h));
  }, []);
  const natural = contentH === undefined ? undefined : headH + contentH + 2 * MOVE_SHEET_FRAME;
  const topLimit = safe.top + topbarHeight(touch, phone);
  const frame =
    natural === undefined
      ? { left: 0, top: 0, width }
      : bottom
        ? { left: safe.left, right: safe.right, bottom: 0, height: bottomSheetHeight(natural, viewport.height, topLimit) }
        : (() => {
            const s = placeMoveSheet({ button: anchor }, { width, height: natural }, viewport, safe);
            return { left: s.left, top: s.top, width, height: s.height };
          })();
  const column = columns.find((c) => c.id === columnId);
  const create = (kind: KindChoice) => {
    if (!column) return;
    rememberColumn(column.id);
    onClose();
    onCreate(kind, column.id);
  };
  return (
    // web: no onRequestClose – RN-Web's modal closes on every Esc keyup, past the escape layers (P13-B7); natively Android's back
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={Platform.OS === 'web' ? undefined : onClose}>
      {bottom ? <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.c.scrim, pointerEvents: 'none' }]} /> : null}
      <Scrim onPress={closeFromScrim} label={`${NEW_SHEET_TITLE} schließen`} />
      <View
        {...DIALOG}
        {...sheetMark(bottom)}
        // natively the sheet keeps open details open (a press on it creates beside the chosen card, the details follow – keepOpen);
        // in the web its role „dialog“ does
        {...KEEP_OPEN_TOUCH}
        // web: until it is measured and placed it stands unseen at the top – no press and no screen reader reaches it there (the
        // measuring comes after a paint there; natively the layout pass places it before one)
        aria-hidden={Platform.OS === 'web' && natural === undefined}
        style={[styles.sheet, bottom ? styles.bottomSheet : styles.popover, frame, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }, natural === undefined && styles.unplaced]}
      >
        {bottom ? <View style={[styles.grip, { backgroundColor: theme.c.borderStrong }]} /> : null}
        <View style={[styles.head, { height: touch ? HEAD_H.touch : HEAD_H.mouse, borderBottomColor: theme.c.border }]}>
          <Text numberOfLines={1} style={[styles.heading, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
            {NEW_SHEET_TITLE}
          </Text>
          {/* where it goes: the week (the column is the chosen chip) */}
          <Text numberOfLines={1} style={[styles.where, { color: theme.c.muted, fontFamily: FONT.uiMedium }]}>
            {weekLabel(week)}
          </Text>
          <IconButton onPress={onClose} label="Schließen" theme={theme} surface="surface" size={32}>
            {(c) => <X size={18} color={c} />}
          </IconButton>
        </View>
        <View onLayout={onContentLayout} style={[styles.content, { paddingBottom: KIND_GAP + (bottom ? safe.bottom : 0) }]}>
          <Section theme={theme} title="Spalte" first>
            <View style={styles.chips} {...(Platform.OS === 'web' ? { dataSet: { placepart: 'columns' } } : null)}>
              {columns.map((c) => (
                <Chip key={c.id} label={c.name} color={theme.cat(c.colorKey)} theme={theme} height={DETAILS_ROW_H} active={c.id === columnId} onPress={() => setColumnId(c.id)} />
              ))}
            </View>
          </Section>
          <View style={styles.kinds}>
            {(['task', 'event'] as const).map((kind) => {
              const { word, Icon } = KIND[kind];
              return (
                <Pressable
                  key={kind}
                  onPress={() => create(kind)}
                  disabled={!column}
                  accessibilityRole="button"
                  accessibilityLabel={column ? newSheetKindLabel(kind, column.name, week) : word}
                  style={({ hovered, pressed }: PressState) => [
                    styles.kind,
                    { borderColor: theme.c.controlBorder, backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : theme.c.controlBg },
                  ]}
                  {...kindMark(kind)}
                >
                  <Icon size={18} color={theme.c.ink2} strokeWidth={2} />
                  <Text numberOfLines={1} style={[styles.kindText, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
                    {word}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', borderWidth: MOVE_SHEET_FRAME, overflow: 'hidden', flexDirection: 'column' },
  popover: { borderRadius: RADIUS.surface },
  // the phone: from the bottom edge over the whole width, rounded at the top, no frame below
  bottomSheet: { borderTopLeftRadius: RADIUS.surface, borderTopRightRadius: RADIUS.surface, borderBottomWidth: 0 },
  // until its content is measured and placed (web: before the paint; natively one frame)
  unplaced: Platform.OS === 'web' ? { opacity: 0, pointerEvents: 'none' } : { opacity: 0 },
  grip: { alignSelf: 'center', width: GRIP.width, height: GRIP.height, borderRadius: GRIP.height / 2, marginTop: GRIP.top },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: MOVE_SHEET_PAD, paddingRight: 6, borderBottomWidth: 1, flexShrink: 0 },
  heading: { flexShrink: 0, fontSize: TYPE.control, lineHeight: LINE.control },
  where: { flex: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  content: { paddingHorizontal: MOVE_SHEET_PAD, paddingTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  kinds: { flexDirection: 'row', gap: 8, marginTop: KIND_GAP },
  kind: { flex: 1, flexBasis: 0, minWidth: 0, height: NEW_SHEET_KIND_H, borderWidth: 1, borderRadius: RADIUS.control, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  kindText: { fontSize: TYPE.control, lineHeight: LINE.control },
});
