// Konto oben rechts (Design-Runde 7): runder Avatar mit Initiale – das übliche Muster für „dein Konto und Einstellungen“.
// Das Menü klappt rechtsbündig darunter auf: Profil-Kopf, Einstellungen, Tastenkürzel, Daten sichern, Darstellung
// (Wie das Gerät | Hell | Dunkel; r14-fs: the words of core/domain/themeChoice, as symbols with the word as title and
// „Darstellung: …“ for screen readers), Konto und Sync (angekündigt) und die Version. Benutzerverwaltung kommt später – bis
// dahin ist das Profil lokal und trägt nur den Vornamen.
// Prüfung 11: Tastatur wie ein Menü (Fokus auf dem ersten Eintrag, Pfeile, Esc als oberste Ebene, Fokus zurück zum Avatar –
// auch nach dem Tastenkürzel-Dialog); der Scrim schließt erst 300 ms nach dem Öffnen (Doppeltipp, Geisterklick); am Touch sind
// Avatar und Einträge ≥ 44 px (D7), mit Maus bleibt alles kompakt.
// Prüfung 11c: nach den Tastenkürzeln (Esc, „Schließen“, Klick daneben) kehrt der Fokus erst mit dem Abbau des Dialogs
// (Modal onDismiss, Ende der Ausblende) zum Avatar zurück – vorher landete er auf body.
// r12c/p15a (Anf. 6): drawn through the one menu hull (ContextMenu, look „account“) – profile, theme switch and footer are blocks.
// r13-s2 (requirement 6): the state of the sync is visible everywhere – a small cloud at the avatar (its symbol and colour per
// state: aktuell, gleicht ab, offline, Aktion nötig; none while nothing is connected, SyncBadge) and the entry „Sync & Geräte“
// with the state as hint, which opens the page (it took the place of „Konto und Sync – bald“). The cloud is part of the avatar's
// button, not a button of its own: a second 44 px target beside the avatar would change the widths of the topbar (topbarFit,
// fs6) on every device; the avatar's name tells the state to a screen reader.
// r13-k4 (requirements 1 and 2): the foot shows version, build number, state and date above the sync part, and a tap copies
// the version line (VersionFooter); the web asks for /stand.json at the first opening (useVersionLine).

import { router } from 'expo-router';
import { Download, Keyboard, Monitor, Moon, Settings as SettingsIcon, Sun } from 'lucide-react-native';
import { type ComponentType, useCallback, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, useWindowDimensions, View } from 'react-native';

import { errorMessage } from '@/core/domain/errors';
import { THEME_CHOICES, THEME_WORDS, type ThemeChoice } from '@/core/domain/themeChoice';
import { syncFooterText } from '@/core/domain/versionLine';
import { DEMO_PROFILE_NAME } from '@/core/exchange/demoData';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { demoSource } from '@/platform/demo';
import { ShortcutsDialog } from '@/ui/app/ShortcutsDialog';
import { exportNote, saveExportJson } from '@/ui/app/StoreBoot';
import { Text } from '@/ui/common/AppText';
import { ContextMenu } from '@/ui/common/ContextMenu';
import { controlSize, isTouchPointer } from '@/ui/common/IconButton';
import { Segmented } from '@/ui/common/Segmented';
import { currentInputOrigin, keyboardSeen, returnFocus } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';
import { useSyncStore } from '@/ui/state/syncStore';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { INDICATOR_ICON, SyncBadge, useSyncIndicator, useSyncLabel } from './SyncBadge';
import { useVersionLine } from './useVersionLine';
import { VersionFooter, versionFooterHeight } from './VersionFooter';

type HoverState = PressableStateCallbackType & { hovered?: boolean; focused?: boolean };
type IconComponent = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/** Lokales Profil: vorerst nur der Vorname für Avatar und Menü – Konto, Anmeldung und Sync kommen später. */
export const LOCAL_PROFILE = { firstName: 'Robin' } as const;

/**
 * The first name avatar and menu show: in the demo version (its marker, read once at start like demoLoad) the invented person's
 * (R13-AD1-B5: never the local profile's name in advertising pictures), else the local profile's.
 */
export function profileFirstName(): string {
  return demoSource.marker() ? DEMO_PROFILE_NAME : LOCAL_PROFILE.firstName;
}

const MENU_W = 288;
/** The menu stands this far below the avatar. */
const MENU_GAP_BELOW = 8;
/** Height of the profile head for the placement (8 + 40 + 10); the foot's: versionFooterHeight. */
const PROFILE_H = 58;

const THEME_ICONS: Record<ThemeChoice, IconComponent> = { auto: Monitor, lite: Sun, deep: Moon };

/** The account menu's light/dark segments: symbol, word (the web's title) and „Darstellung: …“ (r14-fs requirement 2). */
export const THEME_OPTIONS = THEME_CHOICES.map((value) => ({ value, label: THEME_WORDS[value].label, accessibilityLabel: THEME_WORDS[value].a11y, Icon: THEME_ICONS[value] }));

export interface AccountMenuProps {
  theme: Theme;
  /** Durchmesser des Avatars (wie die Knöpfe der Leiste); am Touch ist die Taste darum mindestens 44 px groß. */
  size: number;
}

export function AccountMenu({ theme, size }: AccountMenuProps) {
  const { width: windowWidth } = useWindowDimensions();
  const themeSetting = useAppStore((s) => s.settings.theme);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const showToast = useAppStore((s) => s.showToast);
  const exportJson = useAppStore((s) => s.exportJson);
  const anchorRef = useRef<View>(null);
  const avatarRef = useRef<View>(null);
  const [menu, setMenu] = useState<AnchorRect | null>(null);
  const [shortcuts, setShortcuts] = useState(false);
  // Menü führte woanders hin (Einstellungen, Dialog): dann kehrt der Fokus nicht sofort zum Avatar zurück
  const leftVia = useRef<'settings' | 'dialog' | null>(null);
  const syncState = useSyncIndicator();
  const syncLabel = useSyncLabel();
  const syncProvider = useSyncStore((s) => s.target?.providerLabel);
  const SyncIcon = INDICATOR_ICON[syncState];
  const name = profileFirstName();
  const initial = name.slice(0, 1).toUpperCase();
  const menuW = Math.min(MENU_W, windowWidth - 16);
  const touch = isTouchPointer();
  const hit = controlSize(size, touch);
  const themeRowH = touch ? TOUCH_TARGET_MIN + 6 : 46;

  const open = useCallback(() => {
    leftVia.current = null;
    const node = anchorRef.current;
    if (!node) return setMenu({ x: windowWidth - 8, y: 8, width: 0, height: 48 });
    node.measureInWindow((x, y, width, height) => setMenu({ x, y, width, height }));
  }, [windowWidth]);
  const close = useCallback(() => setMenu(null), []);
  const isOpen = menu !== null;
  const versionLine = useVersionLine(isOpen);
  // Esc, scrim (after its arm time) and the menu keys: the hull (ContextMenu, r12c/p15a Anf. 6)

  const openSettings = () => {
    leftVia.current = 'settings';
    close();
    router.push('/settings');
  };
  const openSync = () => {
    leftVia.current = 'settings';
    close();
    router.push('/sync');
  };
  // Herkunft beim Öffnen der Tastenkürzel (Klick oder Enter auf dem Eintrag) – die Fokus-Rückgabe erbt sie (returnFocus)
  const shortcutsOpenedBy = useRef<'pointer' | 'key' | undefined>(undefined);
  const openShortcuts = () => {
    shortcutsOpenedBy.current = currentInputOrigin();
    leftVia.current = 'dialog';
    close();
    setShortcuts(true);
  };
  const closeShortcuts = useCallback(() => setShortcuts(false), []);
  // Fokus zurück zum Auslöser (Avatar), erst wenn der Dialog ganz abgebaut ist: während der Ausblende (fade, 250 ms) hält die
  // Fokus-Falle des RN-Web-Modals ihn fest – ein früheres focus() zog sie zurück auf den Scrim, und mit dessen Abbau fiel der
  // Fokus auf body. Nur, wenn er nicht inzwischen woanders steht (Klick ins Board während der Ausblende).
  const shortcutsDismissed = useCallback(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const avatar = avatarRef.current as unknown as HTMLElement | null;
    const active = document.activeElement;
    if (avatar?.isConnected && (active === null || active === document.body)) returnFocus(avatar, shortcutsOpenedBy.current);
  }, []);
  const doExport = async () => {
    close();
    try {
      showToast(exportNote(await saveExportJson(await exportJson())));
    } catch (e) {
      showToast(`Export fehlgeschlagen: ${errorMessage(e)}`);
    }
  };

  return (
    <>
      <View ref={anchorRef} collapsable={false}>
        <Pressable
          ref={avatarRef}
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={`Konto und Einstellungen (${name})${syncState === 'off' ? '' : ` · Sync: ${syncLabel}`}`}
          // Web: Menü-Knopf für Screenreader (aria-haspopup/expanded an role=button)
          {...(Platform.OS === 'web' ? { 'aria-haspopup': 'menu', 'aria-expanded': isOpen } : {})}
          // Taste am Touch ≥ 44 px (D7), der Kreis behält `size` und sitzt mittig; hitSlop wirkt in RN-Web nicht
          style={[styles.avatarHit, { width: hit, height: hit, margin: -(hit - size) / 2 }]}
        >
          {({ hovered, pressed }: HoverState) => (
            <View
              style={[
                styles.avatar,
                { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.c.accentFill },
                // Ring als Zustand (RUND = Zustand): Hover leise, offen oder gedrückt deutlich
                (isOpen || pressed || hovered) && { boxShadow: `0 0 0 ${isOpen || pressed ? 3 : 2}px ${theme.c.accentLine}` },
              ]}
            >
              <Text style={[styles.avatarText, { fontFamily: FONT.uiSemibold, color: theme.c.accentContrast }]}>{initial}</Text>
              {syncState === 'off' ? null : <SyncBadge theme={theme} state={syncState} />}
            </View>
          )}
        </Pressable>
      </View>

      <ContextMenu
        open={isOpen}
        anchor={menu ? { button: menu, gap: MENU_GAP_BELOW } : undefined}
        onClose={close}
        label="Konto"
        width={menuW}
        look="account"
        stayMounted
        returnTo={avatarRef}
        skipReturn={() => leftVia.current !== null}
        entries={[
          {
            key: 'profile',
            height: PROFILE_H,
            block: (
              <View style={styles.profile}>
                <View style={[styles.avatar, styles.avatarLarge, { backgroundColor: theme.c.accentFill }]}>
                  <Text style={[styles.avatarTextLarge, { fontFamily: FONT.uiSemibold, color: theme.c.accentContrast }]}>{initial}</Text>
                </View>
                <View style={styles.profileText}>
                  <Text numberOfLines={1} style={[styles.profileName, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
                    {name}
                  </Text>
                  <Text numberOfLines={1} style={[styles.profileHint, { fontFamily: FONT.ui, color: theme.c.muted }]}>
                    Lokales Profil
                  </Text>
                </View>
              </View>
            ),
          },
          { Icon: SettingsIcon, label: 'Einstellungen', ruleBefore: true, onPress: openSettings },
          // r13-g10 (R13-K5-D10): only where keys can be pressed – with a mouse, or at a touch screen once a keyboard was used
          ...(!isTouchPointer() || keyboardSeen() ? [{ Icon: Keyboard, label: 'Tastenkürzel', onPress: openShortcuts }] : []),
          { Icon: Download, label: 'Daten sichern', hint: 'JSON', accessibilityLabel: 'Daten sichern – JSON', onPress: () => void doExport() },
          {
            key: 'theme',
            ruleBefore: true,
            height: themeRowH,
            block: (
              <View style={[styles.themeRow, { minHeight: themeRowH }]}>
                <Text style={[styles.itemLabel, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>Darstellung</Text>
                <Segmented
                  theme={theme}
                  variant="primary"
                  iconOnly
                  value={themeSetting}
                  onChange={(t) => void updateSettings({ theme: t })}
                  options={THEME_OPTIONS.map((o) => ({ value: o.value, label: o.label, accessibilityLabel: o.accessibilityLabel, icon: (c: string) => <o.Icon size={15} color={c} strokeWidth={2.2} /> }))}
                />
              </View>
            ),
          },
          {
            key: 'sync',
            Icon: SyncIcon,
            label: 'Sync & Geräte',
            hint: syncLabel,
            accessibilityLabel: `Sync & Geräte – ${syncLabel}`,
            ruleBefore: true,
            onPress: openSync,
          },
          {
            key: 'footer',
            height: versionFooterHeight(touch),
            block: <VersionFooter theme={theme} line={versionLine} syncText={syncFooterText(syncProvider)} touch={touch} />,
          },
        ]}
      />

      <ShortcutsDialog theme={theme} visible={shortcuts} onClose={closeShortcuts} onDismiss={shortcutsDismissed} />
    </>
  );
}

const styles = StyleSheet.create({
  avatarHit: { alignItems: 'center', justifyContent: 'center' },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: TYPE.control, lineHeight: LINE.control },
  avatarLarge: { width: 40, height: 40, borderRadius: 20 },
  avatarTextLarge: { fontSize: TYPE.h3, lineHeight: LINE.h3 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 10 },
  profileText: { flex: 1, minWidth: 0, gap: 1 },
  profileName: { fontSize: TYPE.body, lineHeight: LINE.control },
  profileHint: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  itemLabel: { flex: 1, fontSize: TYPE.control, lineHeight: LINE.control },
  themeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 10, paddingRight: 4 },
});
