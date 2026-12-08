// The details' form from „Zeit“ on (r14-dz, Auftrag runde14-1.0.2-teil-d Paket DZ, E45; Robin N268 „als hätte man einfach die
// Buttons da reingeworfen … Entweder sind die Trenner zu dezent“, N283 „C, aber etwas noch krasser verbessert“): one block under a
// line in `borderStrong`, without the headings „Zeit“ and „Wiederholen“ – per thing a row, its name in a column of its own (`ink2`,
// as wide as the longest name) and its control beside it; where the time switch would have to cut a label there, every name stands
// above its control (core/layout/detailsForm formLayout, decided from the width before the paint). Every control of the block has
// the details' one height (32 with a mouse, 44 at the touch, detailsRow) and – choices and fields – the field's edge `controlEdge`.
// Web: the block carries `data-timeform="left|above"`, each row `data-formrow="<name>"` and is a group named by its name (the name's
// text is hidden from assistive technology there, the group says it once).

import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { PixelRatio, Platform, StyleSheet, View } from 'react-native';

import { formLayout, type FormLayout, nameColumnWidth, type NamePlace, type SubGrid, subGrid, switchNeed, TIME_FORM_NAMES, TIME_MODE_LABELS } from '@/core/layout/detailsForm';
import { Text } from '@/ui/common/AppText';
import { controlSize } from '@/ui/common/IconButton';
import { chipTextWidth } from '@/ui/common/measureText';
import { FONT, LINE, MAX_FONT_SCALE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { detailsRowHeight } from './detailsRow';

/** Gap between the rows: 8 beside the names, 12 where each name stands above its control (a name belongs to the control under it). */
const ROW_GAP = { left: 8, above: 12 } as const;
/** Between a name above and its control. */
const NAME_ABOVE_GAP = 4;

interface FormState {
  layout: FormLayout;
  touch: boolean;
  /** r14-kg1 (ME13): the visible height of the rows' controls where it is not detailsRowHeight (chips of 32 at the touch). */
  rowHeight?: number;
}

const FormContext = createContext<FormState | null>(null);

/** The layout of the block around (null outside one: a row then stands as „above“, the whole width). */
export function useFormLayout(): FormLayout | null {
  return useContext(FormContext)?.layout ?? null;
}

/**
 * Nachbesserung r14-dz (R14-DZ-B1, -G1): the grid of the rows under „Wiederholen“ – where the names stand left, their labels in the
 * form's name column and their controls at the controls' edge; else their own column of 52 px at the block's edge (subGrid).
 */
export function useSubGrid(): SubGrid {
  const layout = useFormLayout();
  return useMemo(() => subGrid(layout), [layout]);
}

const columnCache = new Map<string, number>();

/**
 * The name column of a form's names in the names' size (TYPE.chip). Sammelrunde 1.1-M (NATIV-7): natively as the device draws them –
 * the system's text size (capped as AppText caps it) and Android's size rounded up to whole device pixels (chipTextWidth); the plain
 * table width cut „Wiederholen“ to „Wiederhol…“ on Android. On the web the same width as before (nameColumnWidth).
 */
export function drawnNameColumn(names: readonly string[]): number {
  if (Platform.OS === 'web') return nameColumnWidth(names, TYPE.chip);
  const scale = Math.min(PixelRatio.getFontScale(), MAX_FONT_SCALE);
  const key = `${scale}|${PixelRatio.get()}|${names.join('|')}`;
  let width = columnCache.get(key);
  if (width === undefined) {
    width = Math.ceil(Math.max(0, ...names.map((n) => chipTextWidth(n, TYPE.chip * scale))));
    columnCache.set(key, width);
  }
  return width;
}

/** The form's layout for `width` px of content (the column of the longest name, the time switch whole beside it); no hook. */
export function timeFormLayout(width: number, touch: boolean): FormLayout {
  return formLayout(width, drawnNameColumn(TIME_FORM_NAMES), switchNeed(TIME_MODE_LABELS, TYPE.chip, touch));
}

const webMark = (data: Record<string, string>): object => (Platform.OS === 'web' ? { dataSet: data } : {});
/** Web: the row is a group with its name; the visible name is said once, by the group. */
const groupOf = (name: string): object => (Platform.OS === 'web' ? { role: 'group', 'aria-label': name, dataSet: { formrow: name } } : {});
const NAME_HIDDEN = (Platform.OS === 'web' ? { 'aria-hidden': true } : {}) as object;

/**
 * Nachbesserung r14-dz (R14-DZ-G4, mock-up C): a field's text in the form in the size of the choices' values (TYPE.chip) – one
 * size for „10:00“, „45 min“ and „Nicht wiederholen“ (the field's own TYPE.input stays everywhere else, the sheet included).
 */
export const FORM_FIELD_TEXT = { fontSize: TYPE.chip } as const;

/**
 * Nachbesserung r14-dz (R14-DZ-B1, -B3): a ghost chip at the start of a row („Ändern …“ under the rule, „Pausieren …“) stands with
 * its text at the controls' edge – its face's padding (10) and frame (1) reach into the gap before it; a text button aligns by its
 * text, as the values above and below it.
 */
export const GHOST_ALIGN = { marginLeft: -(10 + 1), alignSelf: 'flex-start' } as const;

/** The block's own distances where they are not the details' (r14-kg2, the calendar's detail card: 8 around a line, 6 between rows). */
export interface FormSpacing {
  rowGap?: number;
  padTop?: number;
  padBottom?: number;
  /** false: the first block of the card, without the line above. */
  line?: boolean;
}

/** The block: a line in `borderStrong` above it, the rows under each other. */
export function TimeForm({ theme, layout, touch, rowHeight, mark = 'timeform', spacing, children }: { theme: Theme; layout: FormLayout; touch: boolean; rowHeight?: number; /** r14-kg1: the web mark's name (the row „Stufe“ is `placeform`). */ mark?: string; spacing?: FormSpacing; children: ReactNode }) {
  const state = useMemo(() => ({ layout, touch, rowHeight }), [layout, touch, rowHeight]);
  const own = spacing ? { paddingTop: spacing.padTop ?? 12, paddingBottom: spacing.padBottom ?? 12, borderTopWidth: spacing.line === false ? 0 : 1 } : null;
  return (
    <FormContext.Provider value={state}>
      <View style={[styles.block, own, { borderTopColor: theme.c.borderStrong, gap: spacing?.rowGap ?? ROW_GAP[layout.place] }]} {...webMark({ [mark]: layout.place })}>
        {children}
      </View>
    </FormContext.Provider>
  );
}

/** The height of a row's tool (an IconButton of FORM_TOOL: 24 with a mouse, 44 at the touch). */
export const FORM_TOOL = 24;

/**
 * A row of the form: the name left in its column (centred on the control's first line) or above it, the control beside or under it.
 * `place` 'above' (Nachbesserung r14-dz, R14-DZ-G3; core rowPlace): this row alone puts its name above and takes the whole width.
 * `tool` (r14-ko, KE4: the „+“ of „Bereich“): a small button of FORM_TOOL at the end of the name – of its column on the line of the
 * control's first row, or of the line above it –, laid over, so the row is as high and its control as wide as without it (at the touch
 * its 44-px target reaches into the gaps around it).
 */
export function FormRow({ theme, name, place, tool, children }: { theme: Theme; name: string; place?: NamePlace; tool?: ReactNode; children: ReactNode }) {
  const form = useContext(FormContext);
  const nameStyle = [styles.name, { color: theme.c.ink2, fontFamily: FONT.ui }];
  if (!form || form.layout.place === 'above' || place === 'above') {
    const line = (
      <Text {...NAME_HIDDEN} numberOfLines={1} style={nameStyle}>
        {name}
      </Text>
    );
    return (
      <View style={styles.above} {...groupOf(name)}>
        {tool ? (
          <View style={styles.nameLine}>
            {line}
            <View style={[styles.tool, { right: (FORM_TOOL - controlSize(FORM_TOOL)) / 2 }]}>{tool}</View>
          </View>
        ) : (
          line
        )}
        {children}
      </View>
    );
  }
  const { layout, touch } = form;
  const rowHeight = form.rowHeight ?? detailsRowHeight(touch);
  return (
    <View style={styles.row} {...groupOf(name)}>
      <Text {...NAME_HIDDEN} numberOfLines={1} style={[nameStyle, { width: layout.column, marginTop: (rowHeight - LINE.chip) / 2 }]}>
        {name}
      </Text>
      <View style={[styles.control, { marginLeft: layout.gap }]}>{children}</View>
      {tool ? <View style={[styles.tool, styles.toolInRow, { height: rowHeight, left: layout.column - (FORM_TOOL + controlSize(FORM_TOOL)) / 2 }]}>{tool}</View> : null}
    </View>
  );
}

/** A message under a row (a wrong clock time), at the controls' edge, announced politely. */
export function FormNote({ theme, text }: { theme: Theme; text: string }) {
  const layout = useFormLayout();
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.note, { color: theme.c.bad, fontFamily: FONT.ui, marginLeft: layout?.indent ?? 0 }]}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  // as a Section's frame (12 above and below), the line one step stronger
  block: { borderTopWidth: 1, paddingTop: 12, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  control: { flex: 1, minWidth: 0 },
  above: { gap: NAME_ABOVE_GAP },
  // a name above with a tool at its end: the line keeps its height, the tool stands centred on it
  nameLine: { justifyContent: 'center' },
  tool: { position: 'absolute', justifyContent: 'center' },
  toolInRow: { top: 0 },
  name: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  note: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
