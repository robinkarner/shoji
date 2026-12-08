// The tray's week (r13-gk5, Auftrag runde13-release-1.0 Paket GK5 Anf. 5; URTEIL-N195 K6; Robin's Konzept „ein Wochen-Schalter
// (Default = angezeigte Woche, umschaltbar auf Vorwoche/Folgewoche, um Liegengebliebenes zu holen)“): at rest nothing – no second
// week control beside the calendar's („Diese Woche“ next to „Aktuelle KW“ meant two things). „⋯“ at the right end of the tray's
// head (28 px, 44 at the touch) opens the one menu hull „ABLAGE ZEIGT“ with three choices (menuitemradio): Vorwoche, Gezeigte
// Woche, Folgewoche – each with its KW and the count of its open items, read when the menu opens. Their names „Ablage:
// Vorwoche“, „Ablage: gezeigte Woche“, „Ablage: Folgewoche“ (the two old ones stay, R7-E6 f). While the tray shows another week, a
// chip „Vorwoche · KW 45 ✕“ stands in the tray's head; ✕ (the chip) and paging the calendar bring the shown week back.
// Überholt durch N195: die Pfeile ‹ KW 46 › der Ablage („Ablage: Vorwoche“/„Ablage: Folgewoche“ als Knöpfe) und der Hinweis
// „· Vorwoche“ hinter der Zahl.

import { Ellipsis, X } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { CALENDAR_HEAD } from '@/core/layout/calendarHead';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text } from '@/ui/common/AppText';
import { ContextMenu, type ContextMenuEntry, type ContextMenuItem } from '@/ui/common/ContextMenu';
import { isTouchPointer } from '@/ui/common/IconButton';
import { ToolButton } from '@/ui/common/ToolButton';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** The tray's week relative to the shown one. */
export type TrayOffset = -1 | 0 | 1;

/** The words of the three weeks (R7-E6 f: „Gezeigte Woche“, never „Diese Woche“ – „Aktuelle KW“ is today's). */
export const TRAY_WEEK_WORD: Readonly<Record<TrayOffset, string>> = { [-1]: 'Vorwoche', 0: 'Gezeigte Woche', 1: 'Folgewoche' };
/** Their accessible names (the two old ones stay: specs and assistive technology). */
export const TRAY_WEEK_NAME: Readonly<Record<TrayOffset, string>> = { [-1]: 'Ablage: Vorwoche', 0: 'Ablage: gezeigte Woche', 1: 'Ablage: Folgewoche' };
/** The menu's name and its head. */
export const TRAY_WEEK_MENU = 'Ablage zeigt';

/**
 * R13-GK5-G4 (SPEZ-N195 §7.4, `a-1440-dunkel-wochenwahl.png`): the rows in columns – the word with its KW, the open count right
 * aligned, the check in a column of its own (empty where not chosen), no symbol. 232 = the 248-px bar less 8 on each side: right
 * aligned under „⋯“ the menu stays inside the bar (280 reached 40 px over its edge). The rows need 227: frame 2 × 7, padding 2 × 10,
 * „Gezeigte Woche“ semibold 13 (104), 8, „KW 46“ mono 12 (36), 10, two digits (15), 6, the check (15).
 */
const MENU_W = 232;
const HEAD_H = 30;
const OFFSETS: readonly TrayOffset[] = [-1, 0, 1];

export interface TrayWeekMenuProps {
  theme: Theme;
  touch: boolean;
  offset: TrayOffset;
  /** „KW 45“ of the shown week moved by `offset`. */
  kwOf: (offset: TrayOffset) => string;
  /** The open items of that week (read when the menu opens, never per render). */
  countOf: (offset: TrayOffset) => number;
  onChoose: (offset: TrayOffset) => void;
}

/**
 * r14-ka2 Nachbesserung (R14-KA2-B4, G5; Attrappe A `kalender-A-Z1ablage-844x390`): the rows of „ABLAGE ZEIGT“ for another menu –
 * the drawer of the phone across (lower than 500 px) has no room for „⋯“ beside its filter symbol, its filter's menu carries them
 * under their own head after a rule. Built only while that menu is open (the counts are read then).
 */
export function trayWeekEntries(theme: Theme, offset: TrayOffset, kwOf: (o: TrayOffset) => string, countOf: (o: TrayOffset) => number, onChoose: (o: TrayOffset) => void): ContextMenuEntry[] {
  const head: ContextMenuEntry = {
    key: 'week-head',
    ruleBefore: true,
    height: HEAD_H,
    block: (
      <View style={styles.head}>
        <Text numberOfLines={1} style={[styles.headText, { fontFamily: FONT.uiSemibold, color: theme.c.muted }]}>
          {TRAY_WEEK_MENU.toUpperCase()}
        </Text>
      </View>
    ),
  };
  return [
    head,
    ...OFFSETS.map<ContextMenuItem>((o) => ({
      key: `week${o}`,
      label: TRAY_WEEK_WORD[o],
      note: kwOf(o),
      hint: String(countOf(o)),
      accessibilityLabel: TRAY_WEEK_NAME[o],
      checked: o === offset,
      strong: o === offset,
      onPress: () => onChoose(o),
    })),
  ];
}

/** „⋯“ and its menu „ABLAGE ZEIGT“; the menu's state is its own (opening renders neither the calendar nor the tray). */
export function TrayWeekMenu({ theme, touch, offset, kwOf, countOf, onChoose }: TrayWeekMenuProps) {
  const ref = useRef<View | null>(null);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const entries: ContextMenuItem[] = anchor
    ? OFFSETS.map((o) => ({
        key: String(o),
        label: TRAY_WEEK_WORD[o],
        note: kwOf(o),
        hint: String(countOf(o)),
        accessibilityLabel: TRAY_WEEK_NAME[o],
        checked: o === offset,
        strong: o === offset,
        onPress: () => onChoose(o),
      }))
    : [];
  return (
    <>
      <ToolButton
        ref={ref}
        theme={theme}
        // r14-sl1 (G1 „eine Höhe je Rang“): as high as „Ablage einklappen“ and the stage switch beside it in the tray's head (34 with
        // the mouse; before 28 – a row of three buttons in two heights)
        height={touch ? TOUCH_TARGET_MIN : CALENDAR_HEAD.controlH}
        icon={(c) => <Ellipsis size={16} color={c} strokeWidth={2} />}
        accessibilityLabel={`Woche der Ablage: ${TRAY_WEEK_WORD[offset]}`}
        title="Woche der Ablage wählen"
        popup={{ open: anchor !== null }}
        onPress={(node) => anchorOf(node, (rect) => setAnchor(rect))}
      />
      <ContextMenu
        open={anchor !== null}
        anchor={anchor ? { button: anchor, gap: 4 } : undefined}
        onClose={close}
        label={TRAY_WEEK_MENU}
        title={
          <View style={styles.head}>
            <Text numberOfLines={1} style={[styles.headText, { fontFamily: FONT.uiSemibold, color: theme.c.muted }]}>
              {TRAY_WEEK_MENU.toUpperCase()}
            </Text>
          </View>
        }
        titleHeight={HEAD_H}
        width={MENU_W}
        checkColumn
        entries={entries}
        returnTo={ref}
      />
    </>
  );
}

export interface TrayWeekChipProps {
  theme: Theme;
  offset: Exclude<TrayOffset, 0>;
  /** „KW 45“ */
  kw: string;
  /** R13-GK5-G5: the phone's band (below 768) – only „KW 45 ✕“, so „Ablage · 4 offen“ beside it stands whole. */
  compact?: boolean;
  /** Back to the shown week. */
  onReset: () => void;
}

/**
 * While the tray shows another week: „Vorwoche · KW 45 ✕“ in the chosen recipe (accentSoft, 1 px accentLine inside, the word ink
 * 600, the number in mono; SPEZ-N195 §7.4) – 28 px high, a 44-px target at the touch; a press brings the shown week back. On the
 * phone (`compact`) the word goes, the number stays (its name keeps the word).
 */
export function TrayWeekChip({ theme, offset, kw, compact, onReset }: TrayWeekChipProps) {
  const word = TRAY_WEEK_WORD[offset];
  const touch = isTouchPointer();
  return (
    <Pressable
      onPress={onReset}
      accessibilityRole="button"
      accessibilityLabel={`${word} · ${kw} – zurück zur gezeigten Woche`}
      style={[styles.chipHit, touch && styles.chipHitTouch]}
    >
      {({ hovered, pressed }: PressableStateCallbackType & { hovered?: boolean }) => (
        <View style={[styles.chip, { backgroundColor: theme.c.accentSoft, borderColor: theme.c.accentLine, opacity: pressed ? 0.8 : 1 }]}>
          <Text numberOfLines={1} style={[styles.chipText, { fontFamily: compact ? FONT.mono : FONT.uiSemibold, color: theme.c.ink }]}>
            {compact ? kw : word}
            {compact ? null : <Text style={{ fontFamily: FONT.mono, color: theme.c.ink2 }}>{` · ${kw}`}</Text>}
          </Text>
          <X size={14} color={hovered ? theme.c.ink : theme.c.ink2} strokeWidth={2.2} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { height: HEAD_H, justifyContent: 'center', paddingHorizontal: 12 },
  headText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, letterSpacing: 1.1 },
  chipHit: { flexShrink: 0, justifyContent: 'center' },
  chipHitTouch: { minHeight: TOUCH_TARGET_MIN },
  chip: { height: 28, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10, paddingRight: 8, borderRadius: RADIUS.control, borderWidth: 1 },
  chipText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
