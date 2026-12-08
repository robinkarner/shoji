// The duration in the details as a choice (r14-dz, Auftrag runde14-1.0.2-teil-d Paket DZ, E45; Robin N283 „C, aber etwas noch
// krasser verbessert“): „45 min ˅“ in the row „Dauer“ – one menu of one level (E23) with today's durations („Ohne Dauer“ without a
// clock time, 15 min to 2 h, an own duration as the chosen row) and „Eigene …“, which turns the choice into its field (mono, the
// same width and height; Enter or leaving it takes the entry, Esc goes back to the choice). Each choice one undo entry
// (itemCommands setItemDuration), the title edit of the item ends with it, a duration past 23:59 is shown but takes no press (Plan
// §5.2), a wrong entry is named under the row and never bent. The card's „Dauer › Eigene …“ (useDurationFieldRequest) opens the
// field with the focus once the details stand. The sheet „Verschieben nach“ keeps the chips (DurationChips.tsx).
// Web: the choice carries `data-durationpick="<item>"`, the field `data-durationfield="<item>"`.

import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { DURATION_CHOICES, durationAmount, durationFits, durationOf, durationProblem, durationSpoken, parseDuration } from '@/core/domain/duration';
import type { Id, Item } from '@/core/domain/types';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text, type TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { ChipField } from '@/ui/common/ChipField';
import { ContextMenu, type ContextMenuItem } from '@/ui/common/ContextMenu';
import { setItemDuration } from '@/ui/state/itemCommands';
import { useDurationFieldRequest, useTitleEdit } from '@/ui/state/itemUi';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { detailsRowHeight } from './detailsRow';

/**
 * The choice's width: the longest amount („10 h 30“, seven characters of the mono font, advance 0.6 em) whole beside ▾ – the
 * padding (2 × 10), the gap (6), ▾ (12) and the frame (2), on the 4-px grid; it never changes with the value.
 */
export const DURATION_SELECT_W = Math.ceil((Math.ceil(7 * 0.6 * TYPE.chip) + 2 * 10 + 6 + 12 + 2) / 4) * 4;
/** The menu: as wide as its longest row („Ohne Dauer“ with its check) needs, narrower than the item menu. */
const MENU_W = 208;

function choose(id: Id, minutes: number | undefined): void {
  void setItemDuration(id, minutes);
  // the details' title edit of this item is over with a change there (as every chip of the details, Inspector `patch`)
  useTitleEdit.getState().clearFresh(id);
}

export function DurationSelect({ item, theme, touch, active }: { item: Item; theme: Theme; touch: boolean; active: boolean }) {
  const timed = !!(item.start && item.end);
  const faceH = detailsRowHeight(touch);
  const current = durationOf(item);
  const [typing, setTyping] = useState<{ itemId: Id; text: string } | null>(null);
  const [error, setError] = useState<{ itemId: Id; message: string } | null>(null);
  const [menuAt, setMenuAt] = useState<{ itemId: Id; rect: AnchorRect; el: HTMLElement | null } | null>(null);
  const chipRef = useRef<View>(null);
  const fieldRef = useRef<TextInput | null>(null);
  /** „Eigene …“ was chosen: the menu gives the focus to the field, not back to the choice. */
  const toField = useRef(false);
  /** Esc left the field: the focus goes back to the choice once it stands again. */
  const backToChoice = useRef(false);
  const isTyping = typing?.itemId === item.id;
  const menuOpen = menuAt?.itemId === item.id;
  const message = error?.itemId === item.id ? error.message : '';

  // the card's „Dauer › Eigene …“: once the details stand, the field opens with the focus – once
  const asked = useDurationFieldRequest((s) => s.itemId === item.id) && active;
  useEffect(() => {
    if (!asked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a request opens the field once
    setTyping({ itemId: item.id, text: '' });
  }, [asked, item.id]);
  useEffect(() => {
    if (!isTyping) {
      if (!backToChoice.current) return;
      backToChoice.current = false;
      const raf = requestAnimationFrame(() => (chipRef.current as unknown as { focus?: () => void } | null)?.focus?.());
      return () => cancelAnimationFrame(raf);
    }
    const raf = requestAnimationFrame(() => {
      fieldRef.current?.focus();
      toField.current = false;
      useDurationFieldRequest.getState().clear(item.id);
    });
    return () => cancelAnimationFrame(raf);
  }, [isTyping, item.id]);

  const commit = () => {
    const text = isTyping ? typing.text : '';
    setTyping(null);
    if (!text.trim()) return;
    const r = parseDuration(text);
    if ('error' in r) return setError({ itemId: item.id, message: r.error });
    const minutes = 'minutes' in r ? r.minutes : undefined;
    const problem = minutes !== undefined ? durationProblem(item, minutes) : undefined;
    if (problem) return setError({ itemId: item.id, message: problem });
    setError(null);
    choose(item.id, minutes);
  };
  const pick = (minutes: number | undefined) => {
    setError(null);
    if (minutes !== current) choose(item.id, minutes);
  };

  const own = current !== undefined && !DURATION_CHOICES.includes(current) ? current : undefined;
  const rows: ContextMenuItem[] = menuOpen
    ? [
        ...(timed ? [] : [{ key: 'none', label: 'Ohne Dauer', checked: current === undefined, onPress: () => pick(undefined) }]),
        ...DURATION_CHOICES.map((m) => {
          const fits = durationFits(item, m);
          // Keine stille Kappung (Plan §5.2): a duration past 23:59 shows, but takes no press
          return { key: String(m), label: durationAmount(m), checked: current === m, accessibilityLabel: fits ? durationSpoken(m) : `${durationSpoken(m)} – nicht möglich, endet nach 23:59`, onPress: fits ? () => pick(m) : undefined };
        }),
        // an own duration (no choice of the list) stands as the chosen row
        ...(own !== undefined ? [{ key: 'own-now', label: durationAmount(own), checked: true, accessibilityLabel: durationSpoken(own), onPress: () => pick(own) }] : []),
        {
          key: 'own',
          label: 'Eigene …',
          ruleBefore: true,
          onPress: () => {
            toField.current = true;
            setError(null);
            setTyping({ itemId: item.id, text: '' });
          },
        },
      ]
    : [];

  // Nachbesserung (R14-DZ-G7): without a duration the choice says „ohne“ quietly (ink2) – a lone „–“ read as an empty placeholder
  const value = current === undefined ? 'ohne' : durationAmount(current);
  const spoken = current === undefined ? 'ohne' : durationSpoken(current);
  return (
    <View style={styles.wrap}>
      {isTyping ? (
        <ChipField
          ref={fieldRef}
          theme={theme}
          mono
          center
          width={DURATION_SELECT_W}
          height={faceH}
          value={typing.text}
          onChangeText={(v) => setTyping({ itemId: item.id, text: v })}
          onBlur={commit}
          onSubmitEditing={commit}
          onCancel={() => {
            backToChoice.current = true;
            setTyping(null);
          }}
          placeholder="eigene"
          accessibilityLabel="Dauer eigene"
          {...(Platform.OS === 'web' ? { dataSet: { durationfield: item.id } } : null)}
        />
      ) : (
        <View style={{ width: DURATION_SELECT_W }}>
          <Chip
            ref={chipRef}
            theme={theme}
            label={value}
            mono={current !== undefined}
            muted={current === undefined}
            spread
            chevron
            fieldEdge
            height={faceH}
            popup={{ open: menuOpen }}
            accessibilityLabel={`Dauer, ${spoken}`}
            webData={{ durationpick: item.id }}
            onPress={() => anchorOf(chipRef.current, (rect, el) => setMenuAt({ itemId: item.id, rect, el }))}
          />
        </View>
      )}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={[styles.note, { color: theme.c.bad, fontFamily: FONT.ui }]}>
          {message}
        </Text>
      ) : null}
      {menuOpen ? (
        <ContextMenu
          open
          // Nachbesserung (R14-DZ-G5): the list at the choice's left edge, not over the names left of it
          anchor={{ button: menuAt.rect, align: 'start' }}
          onClose={() => setMenuAt(null)}
          label="Dauer"
          entries={rows}
          width={MENU_W}
          checkColumn
          returnTo={{ current: menuAt.el }}
          skipReturn={() => toField.current}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'flex-start', gap: 6 },
  note: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
