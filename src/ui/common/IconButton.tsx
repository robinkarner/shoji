// Icon-Knopf (Plan §7.1 Zustandsleiter): 40 × 40, corner RADIUS.control (4; r14-fm1, N309 – überholt: Radius 8); Icon muted → ink bei Hover; deaktiviert 45 %.
// Hover-Fläche: chromeHover auf Kopfzeilen, controlHover auf Flächen (wie Chip/Segmented); gedrückt controlPressed.
// Aktiv (Modus-Schalter) wie Segmented quiet: Fläche surface + border + shadow1 – kein Akzent.
// Touch-Ziel (Entscheidung D7, Plan §7.2): am Touch ist die Taste selbst mindestens 44 × 44 px; die sichtbare Fläche behält
// `size` und sitzt mittig darin. hitSlop ersetzt das nicht: react-native-web 0.21 wertet es an Pressable nicht aus, und mit
// der Maus wirkt es nirgends. Mit feinem Zeiger (Maus, Trackpad) bleibt die Taste so groß wie ihre Fläche.
// Runde 11 (KAL-08): `ref` reicht die Taste nach außen (Menü unter dem Knopf aufklappen, Fokus zurückgeben); `popup` kennzeichnet
// einen Menü-Auslöser für Bedienhilfen (aria-haspopup="menu", aria-expanded).
// r12fs/fs6 (G3): in bars the symbol rests in ink2, never muted (`rest`), the topbar tab hovers in tabHover (`surface` 'tab'),
// and a bare symbol carries a web tooltip (`title`); disabled stays 45 % of the resting color.

import type { ReactNode, Ref } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { MENU_HOLD_MS } from '@/core/physics/springs';
import { useWebTitleRef } from '@/ui/common/webTitle';
import { hasFinePointer, TOUCH_TARGET_MIN } from '@/ui/state/density';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export const ICON_BUTTON_SIZE = 40;
/**
 * The button's corner by default: a control's (r14-fm1, N309, ME11; was 8). In the topbar and in a field (a button at most 4 px
 * from the field's edge) the caller passes RADIUS.part.
 */
const ICON_BUTTON_RADIUS = RADIUS.control;

/** Touch-Bedienung: nativ immer, im Web ohne feinen Zeiger (Erkennung in density.ts). */
export function isTouchPointer(): boolean {
  return Platform.OS !== 'web' || !hasFinePointer();
}

/**
 * Kantenlänge der Taste zu einer gewünschten Größe: am Touch mindestens 44 px (D7), mit Maus unverändert.
 * Für Layouts, die die Breite ihrer Knöpfe vorab rechnen (Kopfzeile, Ablage): dieselbe Zahl, die IconButton und Chip nehmen.
 */
export function controlSize(size: number, touch: boolean = isTouchPointer()): number {
  return touch ? Math.max(size, TOUCH_TARGET_MIN) : size;
}

export interface IconButtonProps {
  onPress: () => void;
  label: string;
  theme: Theme;
  disabled?: boolean;
  /** Hover-Fläche: 'chrome' auf Kopfzeilen (surface2), 'surface' auf Flächen/Papier, 'tab' im Kopfzeilen-Reiter (tabHover). */
  surface?: 'chrome' | 'surface' | 'tab';
  /** Color of the symbol at rest: muted (default) or ink2 (bars, G3). */
  rest?: 'muted' | 'ink2';
  /** Web tooltip (G3: every bare symbol names itself). */
  title?: string;
  /** Sichtbare Fläche in px; die Taste ist am Touch mindestens 44 px groß (controlSize). */
  size?: number;
  active?: boolean;
  /** Die Taste selbst (Lage messen, Fokus zurückgeben). */
  ref?: Ref<View>;
  /** Die Taste öffnet ein Menü; `open` = es ist gerade offen (aria-expanded). */
  popup?: { open: boolean };
  /** Web: data attributes on the button (r12s/p12: `coleditor` – the undo buttons belong to the columns edit mode). */
  webData?: Record<string, string>;
  /** Holding the button (r12c/p15a: the compact undo button offers „Wiederholen“); a press then is no tap. */
  onLongPress?: () => void;
  /**
   * r13-gk3 (SPEZ N187 §2.2): the pressed face (controlPressed, symbol ink) while the button's menu is open – the topbar's menu
   * „Ansicht“; `active` would draw the raised face of a mode instead.
   */
  held?: boolean;
  /** Opacity while disabled: 0.45 by default; the topbar's buttons 0.38 (SPEZ N187 §2.2 „Gesperrt“). */
  disabledOpacity?: number;
  /**
   * Corner radius of the button and its face (default RADIUS.control, 4). r14-kz (E39, Robin N287 „darf es nicht rund sein“): the
   * topbar's buttons take RADIUS.part (2), the card of its view choice – the keyboard's ring follows it (radius + 2, square-ish).
   */
  radius?: number;
  /**
   * R14-KO-G2: the keyboard's ring on the visible face, not on the 44-px target of the touch (web `data-focusinside` and
   * `data-focusface`, src/app/_layout.tsx) – around a small sign the target's ring lay on the text beside it.
   */
  ringOnFace?: boolean;
  children: (color: string) => ReactNode;
}

const FOCUS_FACE = (Platform.OS === 'web' ? { dataSet: { focusface: 'out' } } : {}) as object;

/** Web: Menü-Auslöser für Bedienhilfen (RN kennt aria-haspopup nicht als Prop; RN-Web reicht es durch). */
const HAS_POPUP_MENU = (Platform.OS === 'web' ? { 'aria-haspopup': 'menu' } : {}) as object;

export function IconButton({ onPress, label, theme, disabled, surface = 'chrome', size = ICON_BUTTON_SIZE, active, ref, popup, webData, onLongPress, rest = 'muted', title, held, disabledOpacity = 0.45, radius = ICON_BUTTON_RADIUS, ringOnFace, children }: IconButtonProps) {
  const hit = controlSize(size);
  const hostRef = useWebTitleRef(ref, title);
  const hover = surface === 'chrome' ? theme.c.chromeHover : surface === 'tab' ? theme.c.tabHover : theme.c.controlHover;
  return (
    <Pressable
      ref={hostRef}
      onPress={onPress}
      onLongPress={onLongPress}
      // r14-gf17 (GF17 requirement 8): a hold opens a menu (the undo button's history) after the one time
      delayLongPress={MENU_HOLD_MS}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, selected: !!active }}
      // aria-expanded als Prop: RN-Web 0.21 übersetzt accessibilityState nicht (nur disabled), nativ gilt beides
      aria-expanded={popup ? popup.open : undefined}
      {...(popup ? HAS_POPUP_MENU : null)}
      {...((webData || ringOnFace) && Platform.OS === 'web' ? { dataSet: ringOnFace ? { ...webData, focusinside: '1' } : webData } : null)}
      style={[styles.hit, { width: hit, height: hit, borderRadius: radius, opacity: disabled ? disabledOpacity : 1 }]}
    >
      {({ hovered, pressed }: HoverState) => (
        <View
          {...(ringOnFace ? FOCUS_FACE : null)}
          style={[
            styles.face,
            { width: size, height: size, borderRadius: radius },
            active
              ? { backgroundColor: theme.c.surface, borderColor: theme.c.border, borderWidth: 1, boxShadow: theme.c.shadow1 }
              : { backgroundColor: pressed || held ? theme.c.controlPressed : hovered ? hover : 'transparent' },
          ]}
        >
          {children(hovered || active || held ? theme.c.ink : rest === 'ink2' ? theme.c.ink2 : theme.c.muted)}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hit: { alignItems: 'center', justifyContent: 'center' },
  face: { alignItems: 'center', justifyContent: 'center' },
});
