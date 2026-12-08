// A column's group in the calendar's tray (r13-kd4; r14-kr2, Auftrag runde14-1.0.2-teil-d Paket KR2, E57; Robin N310 to N211 „ich möchte
// da auf der Seitenansicht … schon auch verschiedene Kategorien erstellen, wie bei Wochenboard … du musst bedenken, dass sehr, sehr
// viele To-Dos in dieser Leiste schon drin sein können“): the head line (swatch, name, count) and right under it a second line with two
// quiet text buttons that always stand there. Both stand in the group's head, so they are in the same place however many elements
// follow; a column without elements has the same head without a count and without chips.
// r14-kg2 (Auftrag runde14-1.1-marke-2 Paket KG2, ME16; Robin N319 „Anlegen. Das ist eh dasselbe.“, N321 „keine ahnung entscheide
// selbst“; Begründung `.werkstatt/n319/ergebnis.json` ent.ablage): „+ Aufgabe  + Kategorie“, the same at the PC, the iPad and the phone –
// both make something at once, no window, no three dots:
// - „+ Aufgabe“ always left, still one tap: a task of this column in the tray's week (createFlow createTask);
// - „+ Kategorie“ puts a field with the focus and ✓ in place of the second line, over its whole width and as high as the line (24 with
//   a mouse, 44 at the touch: the elements under it move at most 1 px). Enter, ✓ or leaving it with a name makes the category in this
//   column (store createLabel with the name: the same name, case aside, makes none and says „Kategorie „Reise“ gibt es schon“; at 12
//   „Höchstens 12 Kategorien je Spalte“; else the toast „Kategorie „Reise“ in „Projekte“ angelegt“ with „Rückgängig“ – one undo
//   entry, never a column). Esc or an empty name makes nothing. The field is this group's own state: opening it renders the group,
//   never its chips or the calendar.
// Where both words do not fit beside each other (the system's text size), „+ Kategorie“ goes whole into a line of its own.
// At rest the plus stands under the swatch and the word „Aufgabe“ under the column's name; the face of hovering and pressing hangs
// 4 px out to the left of them (R14-KR2-G3). With the mouse the line is 24 px high, at the touch 44. There its target reaches 10 px up
// into the name's row, where nothing is to be tapped, and those 10 px stand over the name instead: name, buttons and elements read as
// one group (R14-KR2-G2); the head over the line is 24 (before 44), the group as high as before. An empty group's line ends at the
// next group's edge, so that every name has the same room over it. Hovering and pressing render only the one button, never the group,
// its chips or the calendar.
// Überholt durch r14-kg2 (ME16): „Kategorien …“, which opened the column's window of categories beside the tray (TrayPartHost) – the
// last way to that window in the calendar; there one manages categories in Konto › Einstellungen › Spalten.
// Überholt durch r14-kr2 (E57 (1)): „+ Aufgabe“ as an invisible button over the count that came with hovering, at the touch only with
// a first tap on it (core/layout/addReveal – it stays the board's), so one hardly found it; no way to a column without elements.

import { Plus } from 'lucide-react-native';
import { type ReactNode, type Ref, useCallback, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import type { Column, Id } from '@/core/domain/types';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { controlSize } from '@/ui/common/IconButton';
import { CategoryNameField } from '@/ui/common/LabelChips';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { TRAY_GAP } from './TrayChip';
import { TrayGroupHead } from './trayReveal';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Height of the head line with the mouse and at the touch (E57 (1)). */
const HEAD_H = 22;
const HEAD_H_TOUCH = 24;
/** At the touch: how far the second line's 44-px target reaches up into the name's row (R14-KR2-G2); the row has as much room over it. */
const TOUCH_REACH = 10;
/** The room between two groups in the list (Calendar sideList); at the touch an empty group's target takes it. */
export const TRAY_GROUP_GAP = 14;
/** Height of a button's face; with the mouse the second line's height, at the touch its target is 44 (controlSize). */
const ACTION_H = 24;
const ICON_PX = 13;
/** How far the face of „+ Aufgabe“ hangs out to the left of the plus and the swatch over it (R14-KR2-G3). */
const FACE_OUT = 4;
/** The field's face at the touch: the line's own height below the name (its 44-px target less the reach into the name's row). */
const FIELD_H_TOUCH = 44 - TOUCH_REACH;

/**
 * Web: the group and its buttons (tests): `data-traygroup` = the column's id, `data-trayaction` (task | label), the field's row
 * `data-traylabelfield`. The focus ring is the face's, inside its rounded edge (data-focusinside, data-focusface in _layout.tsx) –
 * outside it would lie on the column's name right over it.
 */
const groupMark = (columnId: string): object => (Platform.OS === 'web' ? { dataSet: { traygroup: columnId } } : {});
const actionMark = (action: 'task' | 'label'): object => (Platform.OS === 'web' ? { dataSet: { trayaction: action, focusinside: '1' } } : {});
const FACE_MARK = (Platform.OS === 'web' ? { dataSet: { focusface: '1' } } : {}) as object;

export interface TrayColumnGroupProps {
  column: Column;
  /** Its elements in the tray; absent: the column has none. */
  count?: number;
  theme: Theme;
  touch: boolean;
  onAdd: () => void;
  /** The measured height of its head – name and buttons (the drag's auto-scroll, R14-KR2-B1). */
  onHead?: (columnId: Id, height: number) => void;
  children?: ReactNode;
}

export function TrayColumnGroup({ column, count, theme, touch, onAdd, onHead, children }: TrayColumnGroupProps) {
  useRenderProbe('TrayColumnGroup');
  const headRef = useRef<View>(null);
  const labelRef = useRef<View>(null);
  const columnId = column.id;
  const onHeadLayout = useCallback((e: LayoutChangeEvent) => onHead?.(columnId, e.nativeEvent.layout.height), [onHead, columnId]);
  // the second line's width (the field takes all of it) and whether the field is open
  const [lineWidth, setLineWidth] = useState(0);
  const [writing, setWriting] = useState(false);
  const close = (refocus: boolean) => {
    setWriting(false);
    // the focus back on „+ Kategorie“ after Enter, ✓ or Esc (a click beside keeps its own target)
    if (refocus && Platform.OS === 'web') requestAnimationFrame(() => (labelRef.current as unknown as HTMLElement | null)?.focus?.());
  };
  return (
    <View style={[styles.group, touch && !count && styles.emptyTouch]} {...groupMark(column.id)}>
      <View ref={headRef} onLayout={onHead ? onHeadLayout : undefined}>
        <View style={[styles.head, touch ? styles.headTouch : styles.headMouse]}>
          <View style={[styles.square, { backgroundColor: theme.cat(column.colorKey) }]} />
          {/* Nachbesserung r14-ka2 (R14-KA2-G4; N222 „Schlitzer“, Attrappe A): the name takes the whole row up to the count and
              wraps between words (before: cut at about 110 px beside the hidden button's room) */}
          <Text numberOfLines={2} style={[styles.name, { fontFamily: FONT.uiMedium, color: theme.c.ink2 }]}>
            {column.name}
          </Text>
          {count ? <Text style={[styles.count, { fontFamily: FONT.mono, color: theme.c.muted }]}>{count}</Text> : null}
        </View>
        <View style={[styles.actions, touch && styles.actionsTouch]} onLayout={(e) => setLineWidth(e.nativeEvent.layout.width)}>
          {writing ? (
            <View style={touch ? styles.fieldLineTouch : null}>
              <CategoryNameField
                theme={theme}
                height={touch ? FIELD_H_TOUCH : ACTION_H}
                width={Math.max(lineWidth, 120)}
                checkSize={ACTION_H}
                onClose={close}
                onCommit={(name) => void useAppStore.getState().createLabel(columnId, { name })}
                checkLabel="Kategorie anlegen"
                mark={{ traylabelfield: columnId }}
              />
            </View>
          ) : (
            <>
              <GroupAction kind="task" label="Aufgabe" name={`Aufgabe in ${column.name} anlegen`} theme={theme} touch={touch} onPress={onAdd} />
              <GroupAction viewRef={labelRef} kind="label" label="Kategorie" name={`Kategorie in ${column.name} anlegen`} theme={theme} touch={touch} onPress={() => setWriting(true)} />
            </>
          )}
        </View>
      </View>
      <TrayGroupHead.Provider value={headRef}>{children}</TrayGroupHead.Provider>
    </View>
  );
}

interface GroupActionProps {
  viewRef?: Ref<View>;
  kind: 'task' | 'label';
  label: string;
  /** Its name for assistive technology. */
  name: string;
  theme: Theme;
  touch: boolean;
  onPress: () => void;
}

/** One quiet text button of the second line: the plus sign (the strokes of the signs beside it), the word, its face on the control tones. */
function GroupAction({ viewRef, kind, label, name, theme, touch, onPress }: GroupActionProps) {
  return (
    <Pressable
      ref={viewRef}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={name}
      {...actionMark(kind)}
      style={[styles.action, kind === 'task' && styles.actionTask, { minHeight: controlSize(ACTION_H, touch) }]}
    >
      {({ hovered, pressed }: HoverState) => {
        const lit = hovered || pressed;
        const ink = lit ? theme.c.ink2 : theme.c.muted;
        return (
          <View {...FACE_MARK} style={[styles.face, kind === 'task' && styles.faceTask, { backgroundColor: pressed ? theme.c.controlPressed : lit ? theme.c.controlHover : 'transparent' }]}>
            <Plus size={ICON_PX} color={ink} strokeWidth={2.2} />
            <Text style={[styles.actionText, { fontFamily: FONT.uiMedium, color: ink }]}>{label}</Text>
          </View>
        );
      }}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { gap: TRAY_GAP },
  // the word of an empty group's line ends as far over the next name as the last element of a filled one
  emptyTouch: { marginBottom: -TRAY_GROUP_GAP },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headMouse: { minHeight: HEAD_H, paddingTop: 2 },
  headTouch: { minHeight: HEAD_H_TOUCH + TOUCH_REACH, paddingTop: 2 + TOUCH_REACH },
  square: { width: 8, height: 8, borderRadius: RADIUS.part },
  name: { flex: 1, fontSize: TYPE.chip, lineHeight: LINE.chip },
  count: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, fontVariant: ['tabular-nums'], flexShrink: 0 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 4 },
  actionsTouch: { marginTop: -TOUCH_REACH },
  action: { justifyContent: 'center' },
  actionTask: { marginLeft: -FACE_OUT },
  // Sammelrunde 1.1-M (R14-KG2-G2, G2 Raster): the field over the line's whole width on the content's edge (16, as the column's swatch,
  // the elements and „Alle Spalten“; before 4 px further left, where the face of „+ Aufgabe“ hangs out). At the touch its face
  // fills the line's own 34 px below the name (its 44-px target reaches 10 px into the name's row, the face starts under it): before
  // a 24-px sliver beside the 44-px elements. The target shifts by half the reach, the line's height stays – nothing moves.
  fieldLineTouch: { marginTop: TOUCH_REACH / 2, marginBottom: -TOUCH_REACH / 2 },
  face: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: ACTION_H, paddingHorizontal: 6, borderRadius: RADIUS.control },
  // the plus under the swatch (its middle at 16 − 4 + 2 + 6.5 = 20.5, the swatch's at 20), the word under the name (12 + 2 + 13 + 5 = 32)
  faceTask: { paddingLeft: 2, gap: 5 },
  actionText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
});
