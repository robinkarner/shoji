// The one simple question before a deletion (r12fs/fs8 Anf. 1, W11, G7): „„X“ löschen?“, a second line that says what stays and
// where, „Abbrechen“ (left, the first focus – the safe choice) and the danger button with its verb (right). An alertdialog over a
// scrim: Esc (the topmost layer, D18) and a tap beside close it as „Abbrechen“; under the button that asked, right-aligned (above
// it where there is no room below), else in the middle of the window; width min(320, window − 16), buttons 32 px (44 to hit at
// touch, Chip D7), only theme tokens. Used by the details' bin (ItemDialogs), the document's deletion rule (DocumentDialogs), a
// time range with items (ItemDialogs) and a pinboard (CanvasTabActions). Questions inside an open window stay rows of that window
// (QuestionRow); the column's „wohin?“ has its own dialog (ColumnRemoveDialog).
// A view switch closes it (W10: it registers as a transient layer while open), and it never shows over a hidden scene: rendered
// inside one (the pinboard's tab actions) it stands only while that scene is the visible one.
// r13-u4 (U-E9): a list of choice rows between the text and the buttons (a radio group; Los W „Nur dieser Tag · Ab hier beenden ·
// Ganze Routine“, U12 several items) – without rows it looks as before. `keyConfirms`: a second Entf (or Rücktaste) confirms, a
// held key acts once (core/layout/titlePress confirmKeyAction).

import { useEffect, useId, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { placeMenuAtAnchor, placeMenuAtElement, placeMenuAtPoint } from '@/core/layout/menuPlacement';
import { confirmKeyAction } from '@/core/layout/titlePress';
import { registerTransientLayer } from '@/ui/app/transientLayers';
import { useViewSceneActive } from '@/ui/app/viewScene';
import { usePopupFocus } from '@/ui/board/popupFocus';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import type { MenuAnchor } from '@/ui/common/ContextMenu';
import { controlSize } from '@/ui/common/IconButton';
import { ALL_ORIENTATIONS } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { useScrimGuard } from '@/ui/common/scrimGuard';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

/** Widest the question gets (narrower windows: the window less 8 px on each side). */
export const CONFIRM_WIDTH = 320;
/** Visible height of its two buttons (at touch they are 44 px to hit, Chip). */
const BUTTON_H = 32;
/** First estimate of its height for the placement (padding 14, title, line, buttons); the measured one replaces it. */
const HEIGHT_ESTIMATE = 128;
/** Web: the element that takes the focus when the question opens. */
const INITIAL = (Platform.OS === 'web' ? { dataSet: { initial: '1' } } : {}) as object;
/** A choice row: the visible height with a mouse (at touch at least 44, controlSize); the radio's circle. */
const CHOICE_H = 32;
const RADIO = 16;

/** One choice of the question (U-E9: for routines and several items): what it is called and, optionally, a quiet second line. */
export interface ConfirmChoice {
  key: string;
  label: string;
  hint?: string;
}

export interface ConfirmDialogProps {
  open: boolean;
  /** „„X“ löschen?“ (two lines at most). */
  title: string;
  /** What stays and where, or that the step can be undone. */
  text: string;
  /** The danger button's verb („Löschen“). */
  confirmLabel: string;
  /** `choice`: the key of the chosen row (only with `choices`). */
  onConfirm: (choice?: string) => void;
  /** „Abbrechen“, Esc, a tap beside it, a view switch. */
  onCancel: () => void;
  /** The button that asked (right-aligned below it) or a window point; none = in the middle. */
  anchor?: MenuAnchor;
  /** Web: the element the focus goes back to when the question closes without the deletion. */
  returnTo?: HTMLElement | null;
  /** Web marks on the dialog (tests). */
  webData?: Record<string, string>;
  /** Choice rows (a radio group, the first chosen unless `initialChoice`); none = the plain question. */
  choices?: readonly ConfirmChoice[];
  initialChoice?: string;
  /** Web: a second Entf or Rücktaste confirms (the question Entf asked, U-E9). */
  keyConfirms?: boolean;
  /** r13-w3: the confirm button of a question that deletes nothing („Übernehmen“ of a routine's change) in the accent, not as danger. */
  confirmTone?: 'danger' | 'accent';
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const sceneActive = useViewSceneActive();
  const shown = props.open && sceneActive;
  // register while shown: a switch of the view closes the question like every menu (enterView)
  const cancel = useRef(props.onCancel);
  useEffect(() => {
    cancel.current = props.onCancel;
  });
  useEffect(() => (shown ? registerTransientLayer(() => cancel.current()) : undefined), [shown]);
  if (!shown) return null;
  return <ConfirmPanel {...props} />;
}

function ConfirmPanel({ title, text, confirmLabel, onConfirm, onCancel, anchor, returnTo, webData, choices, initialChoice, keyConfirms, confirmTone = 'danger' }: ConfirmDialogProps) {
  const theme = useTheme();
  const [choice, setChoice] = useState(() => initialChoice ?? choices?.[0]?.key);
  const confirm = () => onConfirm(choices && choices.length > 0 ? choice : undefined);
  const confirmRef = useRef(confirm);
  useEffect(() => {
    confirmRef.current = confirm;
  });
  // web: the second Entf confirms (U-E9); the keydown that asked never reaches here (this listener comes with a later commit), a
  // held key's repeats are swallowed – it acts once
  useEffect(() => {
    if (!keyConfirms || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const act = confirmKeyAction(e);
      if (act === 'none') return;
      e.preventDefault();
      e.stopPropagation();
      if (act === 'confirm') confirmRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [keyConfirms]);
  const { width: vw, height: vh } = useWindowDimensions();
  const panelRef = useRef<View>(null);
  const ids = useId().replace(/[^\w-]/g, '');
  const titleId = `confirm-title-${ids}`;
  const textId = `confirm-text-${ids}`;
  // its height: estimated for the first frame, then the measured one (a second line of title or text moves it once, at the opening)
  const [height, setHeight] = useState(HEIGHT_ESTIMATE);
  useEscapeLayer(true, onCancel);
  usePopupFocus(true, panelRef, { initial: '[data-initial="1"] [role="button"]', returnTo: returnTo ?? null });
  const closeFromScrim = useScrimGuard(true, onCancel);
  const width = Math.min(CONFIRM_WIDTH, vw - 16);
  const size = { width, height };
  const screen = { width: vw, height: vh };
  // r14-mf: a question from a menu at an element (the pinboard card's „⋯“, E24) stands beside the element as the menu did
  const { left, top } = anchor
    ? 'point' in anchor
      ? placeMenuAtPoint(anchor.point, size, screen)
      : 'element' in anchor
        ? placeMenuAtElement(anchor.element, size, screen, anchor.gap, undefined, anchor.room)
        : placeMenuAtAnchor(anchor.button, size, screen, anchor.gap)
    : { left: (vw - width) / 2, top: Math.max(24, (vh - height) / 3) };
  const web = Platform.OS === 'web' ? ({ 'aria-describedby': textId, ...(webData ? { dataSet: webData } : {}) } as object) : {};
  return (
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={Platform.OS === 'web' ? undefined : onCancel}>
      <Scrim onPress={closeFromScrim} label="Rückfrage schließen" />
      <View
        ref={panelRef}
        role="alertdialog"
        aria-modal
        aria-labelledby={titleId}
        // natively the name of the panel (VoiceOver/TalkBack read the title first); in the web aria-labelledby names it
        accessibilityLabel={title}
        {...web}
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          if (h > 0 && h !== height) setHeight(h);
        }}
        style={[styles.panel, { left, top, width, backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]}
      >
        <Text nativeID={titleId} numberOfLines={2} style={[styles.title, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
          {title}
        </Text>
        <Text nativeID={textId} style={[styles.text, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
          {text}
        </Text>
        {choices && choices.length > 0 ? <ChoiceRows choices={choices} chosen={choice} onChoose={setChoice} label={title} /> : null}
        <View style={styles.buttons}>
          <View {...INITIAL}>
            <Chip label="Abbrechen" theme={theme} height={BUTTON_H} onPress={onCancel} />
          </View>
          {confirmTone === 'danger' ? <Chip label={confirmLabel} theme={theme} tone="danger" height={BUTTON_H} onPress={confirm} /> : <Chip label={confirmLabel} theme={theme} filled height={BUTTON_H} onPress={confirm} />}
        </View>
      </View>
    </Modal>
  );
}

/** The choice rows: a radio group named by the question; a row is a radio with its circle, label and quiet second line. */
function ChoiceRows({ choices, chosen, onChoose, label }: { choices: readonly ConfirmChoice[]; chosen: string | undefined; onChoose: (key: string) => void; label: string }) {
  const theme = useTheme();
  const minHeight = controlSize(CHOICE_H);
  const groupRef = useRef<View>(null);
  // web (r13-w3): the arrow keys move the choice and the focus inside the group, as in a radio group (WAI-ARIA APG)
  const choose = useRef(onChoose);
  useEffect(() => {
    choose.current = onChoose;
  });
  useEffect(() => {
    const el = groupRef.current as unknown as HTMLElement | null;
    if (Platform.OS !== 'web' || !el?.addEventListener) return;
    const onKey = (e: KeyboardEvent) => {
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      const radios = Array.from(el.querySelectorAll<HTMLElement>('[role="radio"]'));
      const at = radios.indexOf(document.activeElement as HTMLElement);
      const next = radios[(Math.max(0, at) + step + radios.length) % radios.length];
      if (!next) return;
      e.preventDefault();
      next.focus();
      const key = next.dataset.choice;
      if (key) choose.current(key);
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, []);
  return (
    <View ref={groupRef} role="radiogroup" aria-label={label} style={styles.choices}>
      {choices.map((c) => {
        const on = c.key === chosen;
        return (
          <Pressable
            key={c.key}
            role="radio"
            aria-checked={on}
            accessibilityState={{ checked: on }}
            accessibilityLabel={c.hint ? `${c.label}, ${c.hint}` : c.label}
            onPress={() => onChoose(c.key)}
            style={(state) => [
              styles.choice,
              { minHeight, borderRadius: RADIUS.part, backgroundColor: on ? theme.c.accentSoft : (state as { hovered?: boolean }).hovered ? theme.c.controlHover : 'transparent' },
            ]}
            {...(Platform.OS === 'web' ? { dataSet: { choice: c.key } } : null)}
          >
            <View style={[styles.radio, { borderColor: on ? theme.c.accent : theme.c.borderStrong }]}>{on ? <View style={[styles.radioDot, { backgroundColor: theme.c.accent }]} /> : null}</View>
            <View style={styles.choiceText}>
              <Text style={[styles.choiceLabel, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{c.label}</Text>
              {c.hint ? <Text style={[styles.text, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{c.hint}</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', padding: 14, gap: 10, borderWidth: 1, borderRadius: RADIUS.surface },
  choices: { gap: 2, marginHorizontal: -6 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6, paddingVertical: 4 },
  radio: { width: RADIO, height: RADIO, borderRadius: RADIO / 2, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: RADIO / 2, height: RADIO / 2, borderRadius: RADIO / 4 },
  choiceText: { flex: 1, minWidth: 0 },
  choiceLabel: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  title: { fontSize: TYPE.control, lineHeight: LINE.control },
  text: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
