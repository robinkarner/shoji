// Spalten-Manager (Plan §6.5): anlegen, umbenennen, Farbe, ausblenden, Reihenfolge, löschen mit Zielspalte.
// „+ Spalte“ heißt immer so; erst der Versuch, die 9. anzulegen, meldet „Höchstens 8 Spalten“ (Entscheidung D16, Eigentümer
// 2026-10-14) – vorher stand die Grenze dauerhaft als Beschriftung da. Die neue Spalte fokussiert ihren Namen (markiert).
// Löschen: ohne Elemente sofort (der Store legt Undo und Toast „Spalte gelöscht · Rückgängig“ an), mit Elementen die
// Rückfrage „wohin?“ – Esc bricht sie ab (Esc-Ebene der Einstellungen); die letzte Spalte bleibt. The choices are the shared
// ColumnDeleteChoices (also in the board's edit mode, r12s/p12); the arrows move through the store's undoable moveColumn.
// Layout: breit eine Zeile; gestapelt (< 560 px, Handy) zwei – Farbe + Name oben, darunter Zahl und die vier Knöpfe – damit
// nichts über den Rand ragt (Befund handy-05). Am Touch alle Tasten 44 × 44 (D7, IconButton), das Namensfeld 44 hoch.
// r12s/p13 (requirement 6 „Dasselbe im Spalten-Manager der Einstellungen“): a fifth button „Fächer“ opens the compartments of
// the column right under its row – the same block as in the board's edit mode (SlotEditor), with the settings' Esc stack.
// r13-u11: under the compartments the column's labels (LabelEditor), as in the board's window.
// r13-u10: the introduction „Möchtest du sehen, wie Fächer funktionieren?“ comes with the SlotEditor here as in the board's window.
// r13-fk1 (FK1-E2, FK1-E5; Robin N159 V519, N161 V525): from 768 px the button „Fächer und Kategorien“ opens both parts side by side
// under the row, each a section with its own heading („Fächer“, „Kategorien“ – the same rank; „+ Kategorie“ on top of its section).
// Below 768 px (the phone) the row has two triggers of the same rank instead, „Fächer“ and „Kategorien“, each opening a sheet with a
// fixed head (title, „+ Fach“ or „+ Kategorie“, „Schließen“) whose list scrolls under it (ColumnPartWindow); Esc and Android's back
// close it, the focus goes back to its trigger.
// r14-gf17 (GF17 requirement 3, Gleichheit F-5): the colour square opens the board's palette under it (ColorPalettePanel; on the
// phone the only way to colour a column) – one tap picks a colour, the same store action as the board (setColumnColor, undo).

import { ChevronDown, ChevronUp, Eye, EyeOff, LayoutList, Tag, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { type NativeSyntheticEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, type TextInputKeyPressEventData, useWindowDimensions, View } from 'react-native';

import { canAddColumn, canRemoveColumn, MAX_COLUMNS, nextColumnColorKey, removalTargets } from '@/core/domain/columns';
import { ownLabelIconsKey } from '@/core/domain/labels';
import { byOrderThenId } from '@/core/domain/order';
import type { Column } from '@/core/domain/types';
import { type ColumnPart, columnPartsButtonLabel, partButtonLabel } from '@/core/layout/columnEditor';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { newId } from '@/platform/ids';
import { ColorPalettePanel } from '@/ui/board/ColumnColorPalette';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text, TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { ColumnDeleteChoices, elementsLabel } from '@/ui/common/ColumnDeleteChoices';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { ColumnPartWindow } from '@/ui/common/ColumnPartWindow';
import { controlSize, IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { LabelEditor } from '@/ui/common/LabelEditor';
import { PLUS_SIGN_PX, plusGlyph } from '@/ui/common/PlusSign';
import { SlotEditor } from '@/ui/common/SlotEditor';
import { useEscapeLayer } from '@/ui/settings/escapeLayers';
import { SETTINGS_STACK_BELOW } from '@/ui/settings/IcsExportRow';
import { useAppStore } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN, useTouchTarget } from '@/ui/state/density';
import { loadSlotKindsIntro } from '@/ui/state/slotKindsIntro';
import { CATEGORY, FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };
/** Web: the colour square opens a dialog (the palette), as the board's dot. */
const HAS_POPUP_DIALOG = (Platform.OS === 'web' ? { 'aria-haspopup': 'dialog' } : {}) as object;

/** Text der Taste „Spalte anlegen“ – bleibt auch an der Grenze gleich (D16). */
/** r14-kg2 (ME17): the word after the plus sign (before: the typed „+ Spalte“). */
export const ADD_COLUMN_LABEL = 'Spalte';
/** Meldung beim Versuch, über die Grenze hinaus anzulegen. */
export const MAX_COLUMNS_TOAST = `Höchstens ${MAX_COLUMNS} Spalten`;

/** Farbfeld: sichtbar 14 px, die Taste 24 px bzw. am Touch 44 px. */
const SQUARE = 14;
const SQUARE_HIT = 24;

interface RowProps {
  column: Column;
  index: number;
  last: boolean;
  count: number;
  hidden: boolean;
  lastVisible: boolean;
  /** The column may not be removed (core canRemoveColumn: the last visible one, the only one – the same rule as the board's X). */
  locked: boolean;
  stacked: boolean;
  fresh: boolean;
  /** From 768 px: compartments and categories are open under this row, side by side (r12s/p13; r13-fk1 FK1-E2). */
  slotsOpen: boolean;
  onToggleSlots: () => void;
  /** r13-fk1 (FK1-E5): below 768 px each part has its own trigger, opening its sheet; `openPart` = the part whose sheet is open. */
  sheets: boolean;
  openPart: ColumnPart | null;
  onOpenPart: (part: ColumnPart, trigger: HTMLElement | null) => void;
  onRename: (n: string) => void;
  /** The colour square was pressed: the palette opens under it (r14-gf17). */
  onColor: (anchor: AnchorRect, returnTo: HTMLElement | null) => void;
  /** The palette of this column is open. */
  colorOpen: boolean;
  onMove: (dir: -1 | 1) => void;
  onHide: () => void;
  onDelete: () => void;
  onFreshDone: () => void;
}

/** Web: the name field at rest ends a name that does not fit in „…“ (Chrome draws text-overflow in an unfocused input). */
const NAME_ELLIPSIS = (Platform.OS === 'web' ? { textOverflow: 'ellipsis' } : {}) as object;

function Row({ column, index, last, count, hidden, lastVisible, locked, stacked, fresh, slotsOpen, onToggleSlots, sheets, openPart, onOpenPart, onRename, onColor, colorOpen, onMove, onHide, onDelete, onFreshDone }: RowProps) {
  const theme = useTheme();
  const target = useTouchTarget();
  const touch = isTouchPointer();
  const [name, setName] = useState(column.name);
  const input = useRef<TextInput>(null);
  const slotsTrigger = useRef<View>(null);
  const labelsTrigger = useRef<View>(null);
  const hasLabels = useAppStore((s) => ownLabelIconsKey(s.labels.values(), column.id) !== '');
  const openSheet = (part: ColumnPart) => onOpenPart(part, Platform.OS === 'web' ? ((part === 'slots' ? slotsTrigger : labelsTrigger).current as unknown as HTMLElement | null) : null);
  // Das Blur nach Esc verwirft – es darf den eben verworfenen Namen nicht speichern
  const cancelling = useRef(false);
  // Name ändert sich auch ohne Eingabe (Undo, Testdaten, Import) — das Feld zieht nach
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Entwurfsfeld folgt dem gespeicherten Wert; ein key-Reset würde den Fokus beim Tippen verlieren
  useEffect(() => setName(column.name), [column.name]);
  const commit = () => {
    onFreshDone();
    if (cancelling.current) {
      cancelling.current = false;
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) setName(column.name); // leer verlassen: der gespeicherte Name kommt zurück
    else if (trimmed !== column.name) onRename(trimmed);
  };
  const keyPress = (e: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
    if (e.nativeEvent.key !== 'Escape') return;
    e.preventDefault?.();
    cancelling.current = true;
    setName(column.name);
    input.current?.blur();
  };
  const iconSize = target.minSize - 8;
  const squareHit = controlSize(SQUARE_HIT, touch);
  const colorRef = useRef<View>(null);
  // r14-gf17 (GF17 requirement 3, Gleichheit F-5): the board's palette under the square – one tap opens it, one tap picks
  const color = (
    <Pressable
      ref={colorRef}
      onPress={() => anchorOf(colorRef.current, onColor)}
      style={({ hovered, pressed }: HoverState) => [styles.squareHit, { width: squareHit, height: squareHit, backgroundColor: pressed ? theme.c.controlPressed : hovered || colorOpen ? theme.c.controlHover : 'transparent' }]}
      accessibilityRole="button"
      accessibilityLabel={`Farbe von „${column.name}“ ändern, jetzt ${CATEGORY[column.colorKey].label}`}
      {...HAS_POPUP_DIALOG}
      aria-expanded={colorOpen}
    >
      <View style={[styles.square, { backgroundColor: theme.cat(column.colorKey) }]} />
    </Pressable>
  );
  const field = (
    <TextInput
      ref={input}
      value={name}
      onChangeText={setName}
      onBlur={commit}
      onKeyPress={keyPress}
      autoFocus={fresh}
      selectTextOnFocus={fresh}
      accessibilityLabel="Spaltenname"
      // Sammelrunde Los 1.0.1 (R14-GF17-G3, N222 „brutale Schlitzer“): at rest a long name ends in „…“ instead of being cut at the
      // card's edge (web: Chrome draws text-overflow in an unfocused field, as the board's head does – NAME_ELLIPSIS)
      style={[styles.name, { minHeight: touch ? TOUCH_TARGET_MIN : 36, fontFamily: FONT.ui, color: theme.c.ink }, NAME_ELLIPSIS]}
    />
  );
  const buttons = (
    <View style={[styles.buttons, { gap: touch ? 0 : 6 }]}>
      <IconButton onPress={() => onMove(-1)} label="Nach oben" theme={theme} surface="surface" size={iconSize} disabled={index === 0}>
        {() => <ChevronUp size={16} color={theme.c.ink2} />}
      </IconButton>
      <IconButton onPress={() => onMove(1)} label="Nach unten" theme={theme} surface="surface" size={iconSize} disabled={last}>
        {() => <ChevronDown size={16} color={theme.c.ink2} />}
      </IconButton>
      {sheets ? (
        // r13-fk1 (FK1-E5): the phone – two triggers of the same rank, each opening its sheet (the symbols of the board's halves)
        <>
          <IconButton ref={slotsTrigger} onPress={() => openSheet('slots')} label={partButtonLabel('slots', column.name)} theme={theme} surface="surface" size={iconSize} active={openPart === 'slots'} webData={SHEET_TRIGGER}>
            {() => <LayoutList size={16} color={column.slots?.length ? theme.c.accent : theme.c.ink2} />}
          </IconButton>
          <IconButton ref={labelsTrigger} onPress={() => openSheet('labels')} label={partButtonLabel('labels', column.name)} theme={theme} surface="surface" size={iconSize} active={openPart === 'labels'} webData={SHEET_TRIGGER}>
            {() => <Tag size={16} color={hasLabels ? theme.c.accent : theme.c.ink2} />}
          </IconButton>
        </>
      ) : (
        <IconButton onPress={onToggleSlots} label={columnPartsButtonLabel(column.name, slotsOpen)} theme={theme} surface="surface" size={iconSize} active={slotsOpen}>
          {() => <LayoutList size={16} color={column.slots?.length ? theme.c.accent : theme.c.ink2} />}
        </IconButton>
      )}
      {/* Die letzte sichtbare Spalte bleibt sichtbar (R36), sonst zeigte das Board keine Lane mehr; die Sperre selbst hält der Store */}
      <IconButton onPress={onHide} label={hidden ? 'Einblenden' : lastVisible ? 'Ausblenden – mindestens eine Spalte bleibt sichtbar' : 'Ausblenden'} theme={theme} surface="surface" size={iconSize} disabled={lastVisible}>
        {() => (hidden ? <EyeOff size={16} color={theme.c.ink2} /> : <Eye size={16} color={theme.c.ink2} />)}
      </IconButton>
      <IconButton onPress={onDelete} label={locked ? 'Spalte löschen – die letzte sichtbare Spalte bleibt' : 'Spalte löschen'} theme={theme} surface="surface" size={iconSize} disabled={locked}>
        {() => <Trash2 size={16} color={theme.c.bad} />}
      </IconButton>
    </View>
  );
  const frame = { borderColor: theme.c.border, backgroundColor: theme.c.surface, opacity: hidden ? 0.6 : 1 };
  if (stacked) {
    return (
      <View style={[styles.row, styles.rowStacked, touch && styles.rowTouch, frame]}>
        <View style={styles.line}>
          {color}
          {field}
        </View>
        {/* the count flush under the colour square, the buttons at the right (r12s/p13: with the fifth button „Fächer“ the count
            indented to the name had 46 px at 390 and broke inside „Elemente“). Sammelrunde Los 1.0.1 (R14-GF17-G3): the number
            alone, in mono, as in the wide row (820, 1440) – „39 Ele…“ said less; the word stays its accessible name */}
        <View style={styles.line}>
          <Text accessibilityLabel={elementsLabel(count)} numberOfLines={1} style={[styles.countStacked, { marginLeft: (squareHit - SQUARE) / 2, fontFamily: FONT.mono, color: theme.c.muted }]}>
            {count}
          </Text>
          {buttons}
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.row, styles.line, touch && styles.rowTouch, frame]}>
      {color}
      {field}
      <Text accessibilityLabel={elementsLabel(count)} style={[styles.count, { fontFamily: FONT.mono, color: theme.c.muted }]}>
        {count}
      </Text>
      {buttons}
    </View>
  );
}

export function ColumnManager({ stacked }: { stacked?: boolean } = {}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isStacked = stacked ?? width < SETTINGS_STACK_BELOW;
  const columns = useAppStore((s) => s.columns);
  const items = useAppStore((s) => s.items);
  const hidden = useAppStore((s) => s.settings.hiddenColumnIds);
  const putColumn = useAppStore((s) => s.putColumn);
  const moveColumn = useAppStore((s) => s.moveColumn);
  const deleteColumn = useAppStore((s) => s.deleteColumn);
  const toggleHidden = useAppStore((s) => s.toggleHiddenColumn);
  const showToast = useAppStore((s) => s.showToast);
  const [confirm, setConfirm] = useState<string | null>(null);
  // r14-gf17 (GF17 requirement 3): the column whose palette is open, under its colour square
  const [colorOf, setColorOf] = useState<{ columnId: string; anchor: AnchorRect; returnTo: HTMLElement | null } | null>(null);
  const colorColumn = colorOf ? columns.find((c) => c.id === colorOf.columnId) : undefined;
  // the column whose compartments and categories are open under its row (r12s/p13; from 768 px)
  const [slotsOf, setSlotsOf] = useState<string | null>(null);
  // r13-fk1 (FK1-E5): below 768 px the sheet of one part of one column (one at a time), with its trigger for the focus back;
  // r14-fo (E11): in the phone's operation, also across below 500 px high
  const sheets = usePhoneLayout();
  const [sheet, setSheet] = useState<{ part: ColumnPart; columnId: string; returnTo: HTMLElement | null } | null>(null);
  const sheetColumn = sheet && sheets ? columns.find((c) => c.id === sheet.columnId) : undefined;
  // Gerade angelegt: diese Zeile fokussiert ihren Namen (einmal, beim Montieren)
  const [freshId, setFreshId] = useState<string | null>(null);
  // Esc schließt zuerst die Rückfrage „wohin?“ (Esc-Ebene über den Einstellungen)
  useEscapeLayer(confirm !== null, () => setConfirm(null));
  // r13-u10 (U10 requirement 4 „am Handy im Spalten-Manager gleich“): the introduction's flag is read before a column's compartments open
  useEffect(() => loadSlotKindsIntro(), []);
  const sorted = [...columns].sort(byOrderThenId);
  const visibleCount = sorted.filter((c) => !hidden.includes(c.id)).length;
  const counts: Record<string, number> = {};
  for (const it of Object.values(items)) counts[it.columnId] = (counts[it.columnId] ?? 0) + 1;

  // one step up or down through the store (r12s/p12): the same undoable move as dragging a head in the board's edit mode – orders
  // 0..n-1 afterwards (equal orders after deletions used to move nothing, Befund 23), toast „Spalte verschoben · Rückgängig“
  const move = (col: Column, dir: -1 | 1) => {
    const idx = sorted.findIndex((c) => c.id === col.id);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= sorted.length) return;
    void moveColumn(col.id, j);
  };

  const add = () => {
    // Die Grenze meldet sich erst beim Versuch (D16) – kein Dauerhinweis, keine gesperrte Taste
    if (!canAddColumn(columns.length)) {
      showToast(MAX_COLUMNS_TOAST);
      return;
    }
    const now = Date.now();
    const order = Math.max(-1, ...columns.map((c) => c.order)) + 1;
    const id = newId();
    setFreshId(id);
    void putColumn({ id, name: 'Neue Spalte', colorKey: nextColumnColorKey(columns), order, createdAt: now, updatedAt: now });
  };

  // always a question first, an empty column too – as the board's X does (P12-B5; before, an empty one went at once)
  const askDelete = (c: Column) => setConfirm(c.id);

  return (
    <View style={{ gap: 6 }}>
      {sorted.map((c, i) => (
        <View key={c.id} style={{ gap: 4 }}>
          <Row
            column={c}
            index={i}
            last={i === sorted.length - 1}
            count={counts[c.id] ?? 0}
            hidden={hidden.includes(c.id)}
            lastVisible={!hidden.includes(c.id) && visibleCount <= 1}
            locked={!canRemoveColumn(hidden.includes(c.id), visibleCount, sorted.length)}
            stacked={isStacked}
            fresh={c.id === freshId}
            slotsOpen={slotsOf === c.id}
            onToggleSlots={() => setSlotsOf((cur) => (cur === c.id ? null : c.id))}
            sheets={sheets}
            openPart={sheet?.columnId === c.id ? sheet.part : null}
            onOpenPart={(part, returnTo) => setSheet({ part, columnId: c.id, returnTo })}
            onRename={(name) => void putColumn({ ...c, name, updatedAt: Date.now() })}
            onColor={(anchor, returnTo) => setColorOf({ columnId: c.id, anchor, returnTo })}
            colorOpen={colorOf?.columnId === c.id}
            onMove={(dir) => move(c, dir)}
            onHide={() => void toggleHidden(c.id)}
            onDelete={() => askDelete(c)}
            onFreshDone={() => {
              if (freshId === c.id) setFreshId(null);
            }}
          />
          {slotsOf === c.id && !sheets ? (
            // r13-fk1 (FK1-E2; Robin N159 V519 „nicht unter fächer, gespaltene ansicht pro spalte“): from 768 px the two parts side by
            // side, each a section headed by its own word („Fächer“, „Kategorien“ – the same rank), a line between them
            <View style={[styles.slots, styles.parts, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
              <View style={styles.part} {...PART_MARK.slots}>
                <SlotEditor columnId={c.id} theme={theme} useEscape={useEscapeLayer} />
              </View>
              <View style={[styles.partLine, { backgroundColor: theme.c.border }]} />
              <View style={styles.part} {...PART_MARK.labels}>
                <LabelEditor columnId={c.id} theme={theme} useEscape={useEscapeLayer} />
              </View>
            </View>
          ) : null}
          {confirm === c.id ? (
            <View style={styles.confirm} accessibilityRole="alert">
              {(counts[c.id] ?? 0) > 0 ? (
                <ColumnDeleteChoices
                  others={removalTargets(sorted, hidden, c.id)}
                  count={counts[c.id] ?? 0}
                  theme={theme}
                  onMoveTo={(target) => {
                    setConfirm(null);
                    void deleteColumn(c.id, target);
                  }}
                  onDeleteAll={() => {
                    setConfirm(null);
                    void deleteColumn(c.id);
                  }}
                  onCancel={() => setConfirm(null)}
                />
              ) : (
                <View style={styles.confirmRow}>
                  <Text style={[styles.confirmText, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{`Spalte „${c.name}“ ist leer — entfernen?`}</Text>
                  <Chip label="Entfernen" theme={theme} tone="danger" onPress={() => {
                    setConfirm(null);
                    void deleteColumn(c.id);
                  }} />
                  <Chip label="Abbrechen" theme={theme} onPress={() => setConfirm(null)} />
                </View>
              )}
            </View>
          ) : null}
        </View>
      ))}
      <View style={{ flexDirection: 'row' }}>
        <Chip label={ADD_COLUMN_LABEL} glyph={plusGlyph()} glyphSize={PLUS_SIGN_PX} accessibilityLabel="Spalte anlegen" theme={theme} onPress={add} />
      </View>
      {colorOf && colorColumn ? (
        <ColorPalettePanel column={colorColumn} anchor={colorOf.anchor} returnTo={colorOf.returnTo} onClose={() => setColorOf(null)} useEscape={useEscapeLayer} />
      ) : null}
      {sheet && sheetColumn ? (
        <ColumnPartWindow
          key={`${sheet.part}/${sheet.columnId}`}
          part={sheet.part}
          column={sheetColumn}
          placement={SHEET}
          returnTo={sheet.returnTo}
          onClose={() => setSheet(null)}
          useEscape={useEscapeLayer}
        />
      ) : null}
    </View>
  );
}

/** r13-fk1: the phone's sheet (ColumnPartWindow). */
const SHEET = { kind: 'sheet' } as const;
/** Web marks: the triggers of the sheets, the two sections from 768 px (tests). */
const SHEET_TRIGGER = { sheettrigger: '1' } as const;
const PART_MARK = {
  slots: (Platform.OS === 'web' ? { dataSet: { columnpart: 'slots' } } : {}) as object,
  labels: (Platform.OS === 'web' ? { dataSet: { columnpart: 'labels' } } : {}) as object,
};

const styles = StyleSheet.create({
  // mit Maus: links 5 px + Farbtaste 24 px – das Farbfeld steht wie vorher 10 px vom Rand
  row: { gap: 6, paddingLeft: 5, paddingRight: 10, paddingVertical: 4, borderWidth: 1, borderRadius: RADIUS.control },
  rowStacked: { gap: 0 },
  // am Touch tragen die 44-px-Tasten die Höhe; Farbfeld links und Knöpfe rechts reichen bis an den Rahmen
  rowTouch: { paddingVertical: 0, paddingLeft: 0, paddingRight: 0 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // r14-fm1 (DURCHSICHT §3 Widerspruch 4): the colour key is a button like the others in its row
  squareHit: { alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.control },
  square: { width: SQUARE, height: SQUARE, borderRadius: RADIUS.part },
  name: { flex: 1, minWidth: 0, fontSize: TYPE.body },
  count: { fontSize: TYPE.eyebrow, marginRight: 4 },
  countStacked: { flex: 1, minWidth: 0, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  buttons: { flexDirection: 'row', alignItems: 'center' },
  confirm: { paddingLeft: 8 },
  confirmRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  confirmText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  // the compartments under a row (r12s/p13): an inset block like the confirmation in the data section
  slots: { marginLeft: 8, borderWidth: 1, borderRadius: RADIUS.surface, padding: 10 },
  // r13-fk1 (FK1-E2): compartments and categories side by side, each half the block, a hairline between them
  parts: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  part: { flex: 1, minWidth: 0 },
  partLine: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
});
