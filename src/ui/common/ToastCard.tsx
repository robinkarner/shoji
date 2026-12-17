// The undo toast as drawn (Plan §7.2; until R13-U11-B2 inside Toast.tsx): the inverse card with its text, the optional action and
// „Rückgängig“ (D7: each the toast's full height, at least 44 × 44 px), placed `bottom` px above the screen's foot. Without the
// router, so the board's window can draw it (tests/components/BoardNative.test.tsx renders the board without one, see toastInset).
// R13-U11-B2: a window (RN Modal – on the web a portal above the app root, natively a window of its own) lies over the root's
// toast, and its scrim took the click on „Rückgängig“. A window whose actions toast with „Rückgängig“ draws the toast itself while it
// is open (WindowToast, the Modal's last child above its scrim); the root's host (Toast.tsx) draws nothing meanwhile – one toast,
// one alert – and keeps its timer.
// r14-wn3 (Paket WN3 requirement 2, LW-1): without a toast the card shows the store's standing hint („Neue Version da · Jetzt
// laden“) – any toast goes first and the hint is back when it goes; its action ends it, and a close button (×, 44 × 44, „Hinweis
// schließen“) after the action closes it for this tab.

import { X } from 'lucide-react-native';
import { useLayoutEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { holdToastInWindow } from './toastInset';

import { HINT_CLOSE } from '@/core/domain/delivery';
import { toastClearOf } from '@/core/layout/toastClear';
import { Text } from '@/ui/common/AppText';
import { type Toast, useAppStore } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

/** Ohne FAB: Abstand über der Safe-Area. */
export const TOAST_DEFAULT_BOTTOM = 24;
const HOST_PADDING = 16;

/**
 * Web: Haken `data-toast="inverse"` für den Fokusring auf der inversen Fläche (_layout.tsx färbt ihn in toastAction – accent
 * lag auf toastBg unter 3:1). Nicht über role="alert": die Seed-Rückfrage in StoreBoot ist auch ein alert, aber auf surface.
 */
const INVERSE_HOOK = (Platform.OS === 'web' ? { dataSet: { toast: 'inverse' } } : {}) as object;

/**
 * The current toast, `bottom` px above the screen's foot (safe area included by the caller); nothing without a toast. GP3: a toast
 * with `clearOf` (the card a grip just resized) keeps clear of it (core/layout/toastClear) – measured once (invisible for that one
 * layout), then beside the card at its height, else above or below it.
 */
export function ToastCard({ bottom }: { bottom: number }) {
  const current = useAppStore((s) => s.toast);
  const standing = useAppStore((s) => s.standingHint);
  const dismiss = useAppStore((s) => s.dismissToast);
  const endStanding = useAppStore((s) => s.endStandingHint);
  const undo = useAppStore((s) => s.undo);
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const [measured, setMeasured] = useState<{ seq: number; width: number; height: number } | null>(null);
  // r14-wn3 (LW-1): without a toast the standing hint („Neue Version da · Jetzt laden“) stands here, with a button that closes it
  const hint = current ? null : (standing ?? null);
  const toast: Toast | undefined = current ?? (hint ? { seq: hint.seq, text: hint.text, canUndo: false, action: hint.action } : undefined);
  if (!toast) return null;
  const maxWidth = Math.min(520, width - 2 * HOST_PADDING);
  const clear = toast.clearOf;
  const size = clear && measured?.seq === toast.seq ? measured : null;
  const spot = clear && size ? toastClearOf(clear, { width, height }, { width: size.width, height: size.height, bottom }) : null;
  const place = spot ? (spot.left !== undefined ? { bottom: spot.bottom, alignItems: 'flex-start' as const, paddingLeft: spot.left, paddingRight: 0 } : { bottom: spot.bottom, paddingHorizontal: HOST_PADDING }) : { bottom, paddingHorizontal: HOST_PADDING };
  const seq = toast.seq;
  return (
    <View style={[styles.host, place, clear && !size && styles.unmeasured]}>
      <View
        {...INVERSE_HOOK}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        onLayout={
          clear
            ? (e) => {
                const l = e.nativeEvent.layout;
                if (l.width > 0) setMeasured((m) => (m?.seq === seq && m.width === l.width && m.height === l.height ? m : { seq, width: l.width, height: l.height }));
              }
            : undefined
        }
        style={[styles.toast, (toast.canUndo || !!toast.action) && styles.toastWithAction, { maxWidth, backgroundColor: theme.c.toastBg, boxShadow: theme.c.shadow2 }]}
      >
        <Text style={[styles.text, { fontFamily: FONT.ui, color: theme.c.toastInk }]}>{toast.text}</Text>
        {toast.action ? (
          <Pressable
            onPress={() => {
              const run = toast.action?.run;
              if (hint) endStanding(false);
              else dismiss();
              run?.();
            }}
            accessibilityRole="button"
            accessibilityLabel={toast.action.label}
            style={({ pressed }) => [styles.action, (toast.canUndo || !!hint) && styles.actionInner, pressed && styles.actionPressed]}
          >
            <Text style={[styles.actionLabel, { fontFamily: FONT.uiSemibold, color: theme.c.toastAction }]}>{toast.action.label}</Text>
          </Pressable>
        ) : null}
        {hint ? (
          <Pressable onPress={() => endStanding(true)} accessibilityRole="button" accessibilityLabel={HINT_CLOSE} style={({ pressed }) => [styles.action, styles.close, pressed && styles.actionPressed]}>
            <X size={18} color={theme.c.toastInk} />
          </Pressable>
        ) : null}
        {toast.canUndo ? (
          <Pressable
            onPress={() => {
              dismiss();
              void undo();
            }}
            accessibilityRole="button"
            accessibilityLabel="Rückgängig"
            style={({ pressed }) => [styles.action, !!toast.action && styles.actionAfter, pressed && styles.actionPressed]}
          >
            <Text style={[styles.actionLabel, { fontFamily: FONT.uiSemibold, color: theme.c.toastAction }]}>Rückgängig</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The toast inside an open window (R13-U11-B2; ColumnSlotsDialog: compartments and labels): above its scrim – „Rückgängig“ takes
 * the click, the window stays open. The window covers the screen (no FAB in sight): the plain distance above the safe area – or
 * `above` px above the window's foot (the sheet „Verschieben nach“ keeps it off its own rectangle, R14-MW-G3).
 */
export function WindowToast({ above }: { above?: number } = {}) {
  const insets = useSafeAreaInsets();
  useLayoutEffect(() => holdToastInWindow(), []);
  return <ToastCard bottom={above ?? TOAST_DEFAULT_BOTTOM + insets.bottom} />;
}

/** The toast's widest box in a window `windowWidth` wide (ToastCard: at most 520, 16 px from each side) and its least height. */
export function toastBox(windowWidth: number): { width: number; height: number } {
  return { width: Math.min(520, windowWidth - 2 * HOST_PADDING), height: TOUCH_TARGET_MIN };
}

const styles = StyleSheet.create({
  // Leerraum neben dem Toast lässt Berührungen durch (pointerEvents als Stil, die Prop ist in RN veraltet)
  host: { position: 'absolute', left: 0, right: 0, alignItems: 'center', pointerEvents: 'box-none' },
  // GP3: a toast that keeps clear of a card is measured first – invisible and untouchable for that one layout
  unmeasured: { opacity: 0, pointerEvents: 'none' },
  // Höhe mindestens 44 px: eine Zeile Text (20) + 2 × 12; die Aktion streckt sich über die ganze Höhe
  toast: { flexDirection: 'row', alignItems: 'stretch', paddingLeft: 16, paddingRight: 16, minHeight: TOUCH_TARGET_MIN, borderRadius: RADIUS.surface },
  // mit Aktion: rechts kein eigener Rand – die Aktion bringt ihren Innenabstand mit und reicht bis an die Kante
  toastWithAction: { paddingRight: 0 },
  text: { fontSize: TYPE.body, lineHeight: LINE.body, flexShrink: 1, alignSelf: 'center', paddingVertical: 12 },
  action: { justifyContent: 'center', alignItems: 'center', minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN, paddingHorizontal: 16, borderTopRightRadius: RADIUS.surface, borderBottomRightRadius: RADIUS.surface },
  // the first of two actions: it does not reach the toast's edge, and the two share their inner spacing (8 + 8 between the labels)
  actionInner: { paddingRight: 8, borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  actionAfter: { paddingLeft: 8 },
  // the close button of a standing hint (r14-wn3): a square of the toast's full height at its right edge, the cross centred
  close: { width: TOUCH_TARGET_MIN, paddingHorizontal: 0 },
  actionPressed: { opacity: 0.6 },
  actionLabel: { fontSize: TYPE.body, lineHeight: LINE.body, letterSpacing: 0.2 },
});
