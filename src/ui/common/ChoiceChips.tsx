// The choice of one thing as chips (r14-kg1, Auftrag runde14-1.1-marke-2 Paket KG1, ME13 form E; Robin N319 „einfach ein Plus als
// immer letztes Symbol, das dann eins hinzufügt“, N314 „nicht zu viel höher … flexibel ist von der Breite“): at most two rows, the
// rest under „n weitere ˅“ (its list shows exactly that rest), „Ohne“ and the chosen one always in sight – the rule is
// core/layout/choiceRows (shownChoices, tiedCount). With `add` the last chip is always „+“; where it no longer fits into a row it takes
// the chip before it along, so it never stands alone. A press on „+“ opens the field of a new name: over „+“ to the row's end where
// at least CHOICE_FIELD_MIN px are left there (nothing moves), else in a row of its own under the chips, while one writes (chips and
// „+“ stay). The field never lies over a chip – it starts at „+“, the last one. Its place: web from the DOM before the paint,
// natively from onLayout of „+“ and its piece. While it is open „+“ is out of the tab order (web). One build for the categories and
// for compartments too many for a switch (ANFORDERUNGEN 20).
// Taken from the mock-up branch varianten/n314 (218fa17a, ChoiceChips.tsx), its reckoning moved to the core.

import { Plus } from 'lucide-react-native';
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, StyleSheet, View } from 'react-native';

import { CHOICE_FIELD_MAX, CHOICE_GAP, choiceChipWidth, choiceFieldSpot, type FieldSpot, moreChipWidth, moreChoicesText, shownChoices, shownTied } from '@/core/layout/choiceRows';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { anchorOf } from '@/ui/board/popupFocus';
import { Chip } from '@/ui/common/Chip';
import { ContextMenu, type ContextMenuItem } from '@/ui/common/ContextMenu';
import { controlSize, isTouchPointer } from '@/ui/common/IconButton';
import { useRowWidth } from '@/ui/common/useRowWidth';
import { TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** The list of „n weitere“, px (as the menus of the details' choices). */
const MENU_W = 264;

export interface Choice {
  key: string;
  label: string;
  active: boolean;
  disabled?: boolean;
  /** The sign before the label and its width. */
  sign?: ReactNode;
  signSize?: number;
  onPress: () => void;
}

export interface ChoiceAdd {
  /** The button's name („Neue Kategorie“, at 12 with the reason). */
  name: string;
  open: boolean;
  disabled: boolean;
  start: () => void;
  /** The field, `width` px wide. */
  field: (width: number) => ReactNode;
}

export interface ChoiceChipsProps {
  theme: Theme;
  /** What is chosen („Kategorie“, „Fach“, „Stufe“): before every chip's own name. */
  name: string;
  /** The plural after „n weitere“ for assistive technology („Kategorien“). */
  plural: string;
  choices: Choice[];
  /** The rows of „n weitere“, one per choice (the hidden ones are shown). */
  menu: ContextMenuItem[];
  /** The chips' visible height. */
  height: number;
  /** The row's width until it is measured (the first frame, natively too). */
  room?: number;
  /** The chips name themselves as a group (where no form row does). */
  group?: boolean;
  add?: ChoiceAdd;
  /** „+“ itself (the focus goes back to it). */
  addRef?: RefObject<View | null>;
}

const isWeb = Platform.OS === 'web';

export function ChoiceChips({ theme, name, plural, choices, menu, height, room, group, add, addRef }: ChoiceChipsProps) {
  const touch = isTouchPointer();
  const hostRef = useRef<View>(null);
  const measured = useRowWidth(hostRef, true, room);
  const moreRef = useRef<View>(null);
  const plusRef = useRef<View>(null);
  const [at, setAt] = useState<{ rect: AnchorRect; el: HTMLElement | null } | null>(null);
  // the place of the field: undefined until it is read (the field waits), null = a row of its own
  const [spot, setSpot] = useState<FieldSpot | null | undefined>(undefined);
  // natively: where „+“ stands in the host (its piece's place plus its own inside the piece)
  const pieceAt = useRef({ x: 0, y: 0 });
  const plusAt = useRef({ x: 0, y: 0 });
  const target = controlSize(height, touch);
  // at the touch „+“ is a square in a target of 44: the target reaches into the gap, the square keeps the chips' distance
  const reach = Math.min(CHOICE_GAP, (target - height) / 2);
  const least = touch ? target : 0;
  const widths = choices.map((c) => choiceChipWidth(c.label, TYPE.chip, c.sign ? (c.signSize ?? 0) : 0, least));
  const input = { widths, current: choices.findIndex((c) => c.active), add: add ? height : 0, room: measured.width, more: (n: number) => moreChipWidth(n, TYPE.chip, least) };
  const shown = shownChoices(input);
  const rest = choices.length - shown.length;
  const pieces = shownTied(input, shown);
  const open = !!add?.open;

  // the field's place, read as it opens (web: before the paint, from the DOM; natively from the last onLayout of „+“)
  useLayoutEffect(() => {
    if (!open) return;
    const forget = () => setSpot(undefined);
    const width = measured.width;
    if (!isWeb) {
      setSpot(choiceFieldSpot(pieceAt.current.x + plusAt.current.x + reach, pieceAt.current.y + plusAt.current.y, width));
      return forget;
    }
    const host = hostRef.current as unknown as HTMLElement | null;
    const plus = plusRef.current as unknown as HTMLElement | null;
    if (!host?.getBoundingClientRect || !plus?.getBoundingClientRect) return;
    const h = host.getBoundingClientRect();
    const p = plus.getBoundingClientRect();
    setSpot(choiceFieldSpot(p.left - h.left + reach, p.top - h.top, h.width));
    return forget;
    // read once per opening; the row's width only where it changes while one writes (a new window size)
  }, [open, reach, measured.width]);

  // web: while the field is open „+“ is out of the tab order (it lies under the field or beside its row), and a press on it keeps the
  // field's focus until the press closes it (no blur that would commit first)
  useEffect(() => {
    if (!isWeb || !open) return;
    const plus = addRef?.current as unknown as HTMLElement | null;
    if (!plus?.setAttribute) return;
    const keep = (e: Event) => e.preventDefault();
    plus.setAttribute('tabindex', '-1');
    plus.addEventListener('mousedown', keep);
    return () => {
      plus.setAttribute('tabindex', '0');
      plus.removeEventListener('mousedown', keep);
    };
  }, [open, addRef]);

  // web: after a choice in „n weitere“ the focus stays on „n weitere“, also where it was built anew (a hidden one was chosen)
  const refocusMore = useRef(0);
  useEffect(() => {
    if (!isWeb || refocusMore.current === 0) return;
    const el = moreRef.current as unknown as HTMLElement | null;
    const active = document.activeElement;
    if (active && active !== document.body) {
      if (active === el) refocusMore.current -= 1;
      else if (!(hostRef.current as unknown as HTMLElement | null)?.contains?.(active)) refocusMore.current = 0;
      return;
    }
    if (el?.isConnected) {
      el.focus();
      refocusMore.current -= 1;
    }
  });

  const chips = shown.map((i) => {
    const c = choices[i];
    return (
      <Chip
        key={c.key}
        label={c.label}
        theme={theme}
        height={height}
        active={c.active}
        disabled={c.disabled}
        accessibilityLabel={`${name}: ${c.label}`}
        glyph={c.sign ? () => c.sign : undefined}
        glyphSize={c.signSize}
        onPress={c.onPress}
      />
    );
  });
  if (rest > 0)
    chips.push(
      <Chip
        key="more"
        ref={moreRef}
        label={moreChoicesText(rest)}
        theme={theme}
        height={height}
        chevron
        popup={{ open: !!at }}
        accessibilityLabel={`${moreChoicesText(rest)} ${plural} zeigen`}
        webData={CHOICE_MORE_MARK}
        onPress={() => anchorOf(moreRef.current, (rect, el) => setAt({ rect, el }))}
      />,
    );
  const last = pieces > 0 ? chips.splice(-pieces) : null;
  const hidden = new Set(choices.map((c) => c.key));
  for (const i of shown) hidden.delete(choices[i].key);
  const fieldOver = open && !!spot;
  const plus = add ? (
    <View
      ref={plusRef}
      onLayout={isWeb ? undefined : (e: LayoutChangeEvent) => (plusAt.current = { x: e.nativeEvent.layout.x, y: e.nativeEvent.layout.y })}
      style={[{ marginHorizontal: -reach }, fieldOver && styles.away]}
      {...(fieldOver ? HIDDEN : null)}
    >
      <Chip
        ref={addRef}
        theme={theme}
        height={height}
        title={add.name}
        accessibilityLabel={add.name}
        glyph={(color) => <Plus size={16} color={color} strokeWidth={2} />}
        disabled={add.disabled}
        webData={ADD_MARK}
        onPress={add.start}
      />
    </View>
  ) : null;
  const notePiece = (e: LayoutChangeEvent) => (pieceAt.current = { x: e.nativeEvent.layout.x, y: e.nativeEvent.layout.y });
  return (
    <View
      ref={hostRef}
      onLayout={measured.onLayout}
      style={[styles.wrap, { rowGap: touch ? 0 : CHOICE_GAP }]}
      {...(group && isWeb ? { role: 'group', 'aria-label': name } : null)}
      {...(group && !isWeb ? { accessibilityLabel: name } : null)}
    >
      {chips}
      {last ? (
        <View style={styles.pair} onLayout={isWeb ? undefined : notePiece}>
          {last}
          {plus}
        </View>
      ) : (
        <View style={styles.pair} onLayout={isWeb ? undefined : notePiece}>
          {plus}
        </View>
      )}
      {add && open && spot ? (
        // Sammelrunde 1.1-M (R14-KG1-G1): the spot is the top of „+“'s 44-px target at the touch, and the field (ChipField) is a
        // 44-px target with its 32-px face in the middle too – so it stands at the spot itself, its face on the chips' line (before,
        // a second half of the difference set it 6 px lower than „Ohne“)
        <View {...FIELD_MARK} style={[styles.field, { left: spot.left, top: spot.top }]}>
          {add.field(spot.width)}
        </View>
      ) : null}
      {add && open && spot === null ? (
        <View {...FIELD_ROW_MARK} style={[styles.fieldRow, touch && styles.fieldRowTouch]}>
          {add.field(Math.min(measured.width, CHOICE_FIELD_MAX))}
        </View>
      ) : null}
      {at ? (
        <ContextMenu
          open
          anchor={{ button: at.rect, align: 'start' }}
          onClose={() => setAt(null)}
          label={`Weitere ${plural}`}
          entries={menu
            .filter((m) => hidden.has(m.key ?? ''))
            .map((m) => ({
              ...m,
              onPress: m.onPress
                ? () => {
                    refocusMore.current = 2;
                    m.onPress?.();
                  }
                : undefined,
            }))}
          width={MENU_W}
          returnTo={moreRef}
        />
      ) : null}
    </View>
  );
}

/** Web: the marks for the tests and the pictures („+“, „n weitere“, the field beside „+“ or in its own row). */
const ADD_MARK = { labeladd: '1' } as const;
const CHOICE_MORE_MARK = { choicemore: '1' } as const;
const FIELD_MARK = (isWeb ? { dataSet: { choicefield: 'beside' } } : { testID: 'choice-field-beside' }) as object;
const FIELD_ROW_MARK = (isWeb ? { dataSet: { choicefield: 'row' } } : { testID: 'choice-field-row' }) as object;
const HIDDEN = (isWeb ? { 'aria-hidden': true } : { importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true }) as object;

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', columnGap: CHOICE_GAP, maxWidth: '100%' },
  pair: { flexDirection: 'row', columnGap: CHOICE_GAP, flexShrink: 0 },
  // a row of its own: the wrap's row gap (6) above it with a mouse – 38 px in all
  fieldRow: { width: '100%', flexDirection: 'row' },
  // at the touch the rows' faces stand 12 apart (their 44-px targets touch): the field's face of 32 in its own 44-px row
  fieldRowTouch: { minHeight: 44, alignItems: 'center' },
  away: { opacity: 0, pointerEvents: 'none' },
  field: { position: 'absolute', zIndex: 2 },
});
