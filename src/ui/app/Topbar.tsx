// Kopfzeile (r13-gk3; Robin N187 „Also die Menüleiste oben ist Katastrophe … Dieses ganze Design ist hässlich“, „Und auch dieser
// Übergang nach unten, weg mit dem“, „Macht da einfach ein Standard-Einstellungsmenü, das sich pro Seite einfach ändert, ganz
// rechts“, „Dass es etwas präsenter ist … vielleicht zentriert“, „wie das dann vielleicht aussieht, wenn ich eine Seitenleiste im
// Wochenboard offen habe“; N197 K1; docs/runde13/n187/SPEZ.md §2): a calm app bar on `bar` with one hairline – on the left the
// brand, in the middle the views on their track (ViewTabs, the most present element; six since r14-ph), on the right only „Fertig“ while the
// columns edit mode runs, Rückgängig, Wiederholen, the menu „Ansicht“ of the page (a bare symbol button), light/dark (mouse) and
// the account. Nothing reaches below the hairline and nothing takes a page's tone. How much the views say is the stage
// (core/layout/topbarFit): it depends only on the window's width, the pointer and the running mode – never on the view or a side
// panel – so the bar looks the same with every panel open (A5) and renders only when the stage changes (the selector returns a
// number); where the views stand inside a stage is a small slot of its own (NavSlot) that follows the window's width.
// Phone (below 768 px, SPEZ §2.6): the view switcher on the left (ViewTabs.tsx), ↶ (holding it offers Wiederholen), the menu and
// the account on the right, no brand. Touch from 768 px (§2.7): light/dark only in the account menu; below 1024 px ↷ only where
// the stage keeps with it (r14-ru, E29: topbarRedo, touchRedoFrom: today from 1004 px, the same with „Fertig“), else
// holding ↶ offers it – holding ↶ opens the history
// with „Wiederholen“ everywhere, with ↷ beside it too (MENU_HOLD_MS, IconButton).
// r14-ka1 (requirement 7, Attrappe A 844 × 390): lower than 500 px the calendar hands its head to the phone's bar (topbarInline) –
// switcher, KW title, „Heute“, Tag | 3 Tage | Woche and the tools in one row; every other case draws the bar as before.
// Natively the bar stands under the safe area (the route pads insets.top), its sides indent by the side insets; menus are the
// one ContextMenu (a Modal, Android back closes it first). The bar stays role toolbar „Kopfzeile“ and the scene's first toolbar
// (the pinboard's Esc chain, useCanvasDom.web.ts focusTopbar); the web marks `viewswitch` (ViewTabs) and `coleditor` (↶ ↷,
// „Fertig“) stay. The menu button opens the page's menu „Ansicht“ (ViewMenu; every view announces its opener, viewActions); on the
// photos page (r14-ph) it stays in its place, disabled – on the day plan too until r14-tp2 (and again with DAYPLAN_LIVE false).
// r14-kz „Karton“ (E39; Robin N287 „darf es nicht rund sein“, N289 „C“): the views as a hollow with the chosen one as a card
// (ViewTabs.tsx); ↶ ↷, the menu, light/dark and „Fertig“ take the card's radius 2 (RADIUS.part), the account stays a circle.
// Überholt durch N187 (r13-gk3): der Reiter mit den Aktionen der Seite im Ton der Seite (TopbarTab, r13-kz1), das gewählte Feld
// als Reiter in die Seite (SegmentTab), die Ansichts-Spur als Segmented primary, die gemeinsame Stufe aller vier Reiter
// (`chromeStep`, fs6) und „Bearbeiten“ als Knopf links von Rückgängig (V129, R5-E3).

import { Moon, Redo2, SlidersHorizontal, Sun, Undo2 } from 'lucide-react-native';
import { type ReactNode, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Dimensions, Platform, Pressable, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DAYPLAN_LIVE } from '@/core/dayplan/stage';
import { PHOTOS_NAME } from '@/core/domain/viewNames';
import { BREAKPOINT_DESKTOP } from '@/core/layout/breakpoints';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import {
  ACCOUNT_SIZE,
  BAR_INNER_H,
  BAR_PAD,
  BAR_PAD_PHONE,
  BRAND_MARK_W,
  BRAND_TEXT_W,
  DONE_CHIP,
  DONE_TEXT,
  NAV_TRACK_PAD,
  navPlacement,
  PHONE_SWITCHER_GAP,
  TAB_H,
  TOPBAR_STAGES,
  topbarRedo,
  topbarStage,
  type TopbarStage,
  topbarTools,
} from '@/core/layout/topbarFit';
import { VIEW_MENU_LABEL } from '@/core/layout/viewMenu';
import { useRenderProbe } from '@/dev/renderProbe';
import { AccountMenu } from '@/ui/app/AccountMenu';
import { Brand } from '@/ui/app/Brand';
import { useTopbarInline } from '@/ui/app/topbarInline';
import { EDIT_MODE_ACTION, useRegisteredViewActions, VIEW_MENU_ACTION, type ViewAction } from '@/ui/app/viewActions';
import { VIEW_LABEL, type ViewKey } from '@/ui/app/views';
import { switchView, ViewKeyContext } from '@/ui/app/viewScene';
import { ViewSwitcher, ViewTabs } from '@/ui/app/ViewTabs';
import { Text } from '@/ui/common/AppText';
import { ContextMenu } from '@/ui/common/ContextMenu';
import { IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { type HistoryTop, useAppStore } from '@/ui/state/appStore';
import { FONT, RADIUS } from '@/ui/theme/tokens';
import { useRequestedThemeName, useTheme, type Theme } from '@/ui/theme/useTheme';

export interface TopbarProps {
  title?: string;
  compact?: boolean;
}

/** Web: the undo buttons and „Fertig“ belong to the columns edit mode – a click on them does not end it (r12s/p12). */
const COLEDITOR_DATA = { coleditor: '1' };
/** Web: the button of the menu „Ansicht“ and its dot (tests). */
const VIEWMENU_DATA = { viewmenu: '1' };
const MENUDOT_DATA = (Platform.OS === 'web' ? { dataSet: { menudot: '1' } } : {}) as object;
/** Width of the redo menu (one row naming the action). */
const REDO_MENU_W = 288;
/** Disabled buttons of the bar (SPEZ §2.2 „Gesperrt“: ↷ without history, the menu on the day plan and the photos page). */
const DISABLED_OPACITY = 0.38;
/**
 * The menu „Ansicht“ on a page that comes later (SPEZ §3.1; r14-ph: the photos page too, its name from the one constant). r14-tp2
 * (TP-E11, requirement 5): only „Fotos“ – the day plan has its menu; its entry comes back only with the page of 1.0 (DAYPLAN_LIVE false).
 */
const PLACEHOLDER_MENU_TIP: Partial<Record<ViewKey, string>> = {
  photos: `Für „${PHOTOS_NAME}“ gibt es noch keine Einstellungen`,
};
/** The page of 1.0's tooltip (DAYPLAN_LIVE false, asked at render time like every reader of the constant). */
const DAYPLAN_LATER_TIP = 'Für den Tagesplan gibt es noch keine Einstellungen';

/** The tooltip of the disabled menu button on a page without a menu. */
function placeholderMenuTip(view: ViewKey): string | undefined {
  return view === 'dayplan' && !DAYPLAN_LIVE ? DAYPLAN_LATER_TIP : PLACEHOLDER_MENU_TIP[view];
}
/** The menu button's tooltip. */
const VIEW_MENU_TIP = 'Ansicht anpassen';
/** The menu's dot: 6 px with a 2-px ring in the bar's tone, 7 px (touch 10) from the button's top and right edge. */
const DOT = 6;
const DOT_RING = 2;

/** Name and tooltip of Rückgängig/Wiederholen: what the entry did and in which view (C-E2); nothing to do: the bare word. */
export function historyName(verb: 'Rückgängig' | 'Wiederholen', top: HistoryTop | undefined): string {
  return top ? `${verb}: ${top.label} (${VIEW_LABEL[top.view]})` : verb;
}

/** Window rectangle of a button (web: the DOM box; native: measureInWindow). */
function measureButton(node: View | null, done: (rect: AnchorRect) => void): void {
  if (!node) return;
  if (Platform.OS === 'web') {
    const r = (node as unknown as HTMLElement).getBoundingClientRect?.();
    if (r) done({ x: r.left, y: r.top, width: r.width, height: r.height });
    return;
  }
  node.measureInWindow((x, y, width, height) => done({ x, y, width, height }));
}

function subscribeWindow(onChange: () => void): () => void {
  const sub = Dimensions.addEventListener('change', onChange);
  return () => sub.remove();
}

/** A value derived from the window's width; the component renders only when the value changes (a number, a flag, a name). */
function useWindowValue<T extends string | number | boolean>(select: (windowWidth: number) => T): T {
  return useSyncExternalStore(subscribeWindow, () => select(Dimensions.get('window').width));
}

/**
 * The bar's stage (SPEZ §2.4) with the hysteresis: the stage shown so far and the width it was last reckoned for go back in as
 * `prev` and `prevWidth` (a jump takes the fresh stage, R13-GK3-B3; in the mode „Fertig“ the stage holds while it fits, B2). The
 * selector returns a number – a resize within the stage renders nothing.
 */
function useTopbarStage(touch: boolean, done: boolean, insetsX: number): TopbarStage {
  const prev = useRef<{ stage: TopbarStage; width: number; done: boolean } | undefined>(undefined);
  const stage = useWindowValue((w) => {
    const width = w - insetsX;
    const s = topbarStage({ width, touch, done, prev: prev.current?.stage, prevWidth: prev.current?.width, prevDone: prev.current?.done });
    // the last width the selector saw (a pure read would be nicer; React may call the selector more than once – the value is the same)
    if (prev.current && prev.current.stage === s) prev.current.width = width;
    return s;
  });
  useLayoutEffect(() => {
    prev.current = { stage, width: Dimensions.get('window').width - insetsX, done };
  }, [stage, insetsX, done]);
  return stage;
}

/**
 * r14-ru (E29): ↷ in the bar – at the touch below 1024 px only where the stage shown keeps with it (topbarRedo), with its
 * hysteresis like the stage's: the flag shown so far and the width it was last reckoned for go back in as `prev` and `prevWidth`.
 * The selector returns a flag – a resize that keeps it renders nothing.
 */
function useTopbarRedo(touch: boolean, phone: boolean, done: boolean, insetsX: number, stage: TopbarStage): boolean {
  const prev = useRef<{ redo: boolean; width: number } | undefined>(undefined);
  const redo = useWindowValue((w) => {
    const width = w - insetsX;
    const r = topbarRedo({ width, touch, phone, done, stage, prev: prev.current?.redo, prevWidth: prev.current?.width });
    // the last width the selector saw (as useTopbarStage)
    if (prev.current && prev.current.redo === r) prev.current.width = width;
    return r;
  });
  useLayoutEffect(() => {
    prev.current = { redo, width: Dimensions.get('window').width - insetsX };
  }, [redo, insetsX]);
  return redo;
}

/** A mode with „Fertig“ in the bar runs: the board's columns edit mode (SPEZ §3.3; „Mehrere auswählen“ ends in its own bar). */
const isDoneMode = (a: ViewAction) => a.key === EDIT_MODE_ACTION && a.kind === 'mode' && !!a.active;

export function Topbar({ title, compact }: TopbarProps) {
  useRenderProbe('Topbar');
  const theme = useTheme();
  const requestedTheme = useRequestedThemeName();
  const insets = useSafeAreaInsets();
  const sceneView = useContext(ViewKeyContext);
  const view: ViewKey = sceneView ?? 'board';
  const phone = !!compact;
  const touch = isTouchPointer();
  // einzelne Felder statt des ganzen settings-Objekts: ein Theme-Wechsel rendert die Kopfzeile nicht synchron mit (D3)
  const updateSettings = useAppStore((s) => s.updateSettings);
  const registered = useRegisteredViewActions(view);
  const doneAction = registered.find(isDoneMode);
  // the page's menu „Ansicht“ (every view but the photos page announces its opener; the day plan since r14-tp2)
  const menuAction = registered.find((a) => a.key === VIEW_MENU_ACTION);
  const done = !!doneAction;
  const insetsX = insets.left + insets.right;
  const stage = useTopbarStage(touch, done, insetsX);
  // ↷ as a button: mouse always, touch from 1024 px (R5-E7) and below where the stage keeps with it (r14-ru, E29)
  const redo = useTopbarRedo(touch, phone, done, insetsX, stage);
  // r14-ka2 (requirement 2): a view's lead left of the switcher (the calendar's tray handle; it gives way itself, phoneLeadFits).
  // r14-ze (ME19): the switcher always shows the full name – „Markdown“ fits down to 320 px (the gap to the tools shrinks to 6).
  const lead = useTopbarInline((s) => (phone ? s.leads[view] : undefined));
  // the width only decides ↷, which `redo` already holds (the stages reckon with their own tools)
  const tools = topbarTools(touch, phone, BREAKPOINT_DESKTOP - 1, done, redo);
  const look = TOPBAR_STAGES[stage];

  // Hell/Dunkel: ein Knopf, der zur jeweils anderen Darstellung wechselt („Wie das Gerät“ bleibt in Konto-Menü und Einstellungen wählbar); er zeigt die Wahl
  // sofort, die Farben der App ziehen im Hintergrund nach (ThemeProvider, D3)
  const dark = requestedTheme === 'deep';
  const toggleTheme = () => void updateSettings({ theme: dark ? 'lite' : 'deep' });

  // switching views: every view keeps its state (r12fs/fs5, viewScene.ts switchView)
  const go = useCallback(
    (v: ViewKey) => {
      if (v !== view) switchView(v);
    },
    [view],
  );
  const tabs = useMemo(() => <ViewTabs theme={theme} stage={stage} view={view} touch={touch} onChange={go} />, [theme, stage, view, touch, go]);
  const barH = (touch && !phone ? BAR_INNER_H.touch : BAR_INNER_H.mouse) + 1;
  const pad = phone ? BAR_PAD_PHONE : BAR_PAD;
  // r14-ka1 (requirement 7): the calendar's head in the phone's row across – only on the phone, only where the view hands one
  const inline = useTopbarInline((s) => (phone ? s.parts[view] : undefined));

  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel="Kopfzeile"
      style={[styles.bar, { height: barH, backgroundColor: theme.c.bar, borderBottomColor: theme.c.border, paddingLeft: pad + insets.left, paddingRight: pad + insets.right }]}
    >
      {phone ? (
        <>
          {/* r14-ka2 (requirement 2, Attrappe A 390 × 844): the calendar's tray handle stands first, left of the switcher.
              Nachbesserung (R14-KA2-G3): handle and switcher are one group from the left – the switcher 12 px after the handle's
              face in every width (before, the bar's space-between put it in the middle of the free room) */}
          {lead ? (
            <View style={styles.leadGroup}>
              <View style={[styles.lead, { paddingRight: lead.gap }]}>{lead.node}</View>
              <ViewSwitcher theme={theme} view={view} onChange={go} />
            </View>
          ) : (
            <ViewSwitcher theme={theme} view={view} onChange={go} />
          )}
          {/* r14-ka1 (requirement 7): a view's own part in the phone's one row across (the calendar's head, topbarInline) */}
          {inline ? <View style={styles.inline}>{inline}</View> : null}
        </>
      ) : (
        <View style={{ width: look.brand === 'full' ? BRAND_TEXT_W : BRAND_MARK_W }}>
          <Brand theme={theme} showText={look.brand === 'full'} title={title} />
        </View>
      )}
      {phone ? null : (
        <NavSlot stage={stage} touch={touch} view={view} done={done} redo={tools.redo} insetLeft={insets.left} insetsX={insetsX}>
          {tabs}
        </NavSlot>
      )}
      <View style={styles.tools}>
        {doneAction && !phone ? <DoneChip action={doneAction} theme={theme} touch={touch} style={{ marginRight: DONE_CHIP.before }} /> : null}
        <HistoryButtons theme={theme} btn={tools.btn} phone={phone} redo={tools.redo} redoGap={tools.gap.redo} view={view} />
        {doneAction && phone ? (
          <DoneChip action={doneAction} theme={theme} touch style={{ marginLeft: tools.gap.menu }} />
        ) : (
          <MenuButton theme={theme} btn={tools.btn} phone={phone} view={view} action={menuAction} style={{ marginLeft: tools.gap.menu }} />
        )}
        {tools.theme ? (
          <View style={{ marginLeft: tools.gap.theme }}>
            {/* G3: a bare symbol names itself in a web tooltip */}
            <IconButton onPress={toggleTheme} label={dark ? 'Helle Darstellung' : 'Dunkle Darstellung'} title={dark ? 'Helle Darstellung' : 'Dunkle Darstellung'} rest="ink2" theme={theme} size={tools.btn} radius={RADIUS.part}>
              {(c) => (dark ? <Sun size={18} color={c} strokeWidth={2} /> : <Moon size={18} color={c} strokeWidth={2} />)}
            </IconButton>
          </View>
        ) : null}
        {/* the account: its 32-px circle in the field of a button (36 / 44) */}
        <View style={[styles.account, { marginLeft: tools.gap.account, width: tools.btn, height: tools.btn }]}>
          <AccountMenu theme={theme} size={ACCOUNT_SIZE} />
        </View>
      </View>
    </View>
  );
}

interface NavSlotProps {
  stage: TopbarStage;
  touch: boolean;
  view: ViewKey;
  done: boolean;
  /** ↷ stands in the bar (r14-ru): the last stage reckons its place with the tools. */
  redo: boolean;
  insetLeft: number;
  insetsX: number;
  children: ReactNode;
}

/**
 * Where the views stand (SPEZ §2.4, A4): centred on a whole pixel or 24 px after the brand (navPlacement; the stage with only the
 * chosen name stands centred for the view shown). The one part of the bar that follows the window's width pixel by pixel; the tabs inside are one element of
 * the bar's (memoized), so a resize renders only this slot.
 */
function NavSlot({ stage, touch, view, done, redo, insetLeft, insetsX, children }: NavSlotProps) {
  const { width } = useWindowDimensions();
  const place = navPlacement(stage, width - insetsX, touch, view, done, redo);
  const inner = BAR_INNER_H[touch ? 'touch' : 'mouse'];
  const trackH = TAB_H[touch ? 'touch' : 'mouse'] + 2 * NAV_TRACK_PAD;
  return <View style={[styles.nav, { left: insetLeft + place.left, top: (inner - trackH) / 2 }]}>{children}</View>;
}

/**
 * „Fertig“ while the columns edit mode runs (SPEZ §2.2, §3.3, R5-E3): a running mode's chip – accentSoft with a 1-px accentLine
 * inside, „Fertig“ ink 600 – 12 px before ↶ (phone: in the menu's place). Esc or „Fertig“ ends the mode.
 * r14-kz (E39): radius 2 like the view choice's card (before 8, the chosen tabs' recipe until N289).
 * Nachbesserung r14-ph (R14-PH-B2): the word alone, padding 10 | 10 (before a check in accent, 84 px wide) – at 1440 px the six
 * views keep their stage and pixels when the mode begins (R13-GK3-B2).
 */
function DoneChip({ action, theme, touch, style }: { action: ViewAction; theme: Theme; touch: boolean; style?: ViewStyle }) {
  return (
    <Pressable
      onPress={() => action.onPress(null)}
      accessibilityRole="button"
      accessibilityLabel={DONE_TEXT}
      {...(action.webData && Platform.OS === 'web' ? { dataSet: action.webData } : null)}
      style={({ pressed }) => [
        styles.done,
        {
          height: TAB_H[touch ? 'touch' : 'mouse'],
          paddingLeft: DONE_CHIP.padLeft - 1,
          paddingRight: DONE_CHIP.padRight - 1,
          backgroundColor: pressed ? theme.c.controlPressed : theme.c.accentSoft,
          borderColor: theme.c.accentLine,
        },
        style,
      ]}
    >
      <Text style={{ fontFamily: FONT.uiSemibold, fontSize: DONE_CHIP.font, lineHeight: DONE_CHIP.line, color: theme.c.ink }}>{DONE_TEXT}</Text>
    </Pressable>
  );
}

interface MenuButtonProps {
  theme: Theme;
  btn: number;
  phone: boolean;
  view: ViewKey;
  action: ViewAction | undefined;
  style?: ViewStyle;
}

/**
 * The menu „Ansicht“ of the page (SPEZ §3.1, R5-E3): a bare symbol button (`SlidersHorizontal`), always on the same pixel – no
 * surface, no frame, no divider, no text at rest; its pressed face while the menu is open; a dot while something is hidden; on a page
 * without a menu (the photos page) disabled (0.38) so nothing moves. It opens the view's own menu (the view's `viewMenu` action).
 */
function MenuButton({ theme, btn, phone, view, action, style }: MenuButtonProps) {
  const ref = useRef<View>(null);
  const dotted = !!action?.dot;
  const tip = (!action ? placeholderMenuTip(view) : undefined) ?? (dotted ? action?.accessibilityLabel : VIEW_MENU_TIP);
  const dotAt = (btn === TAB_H.touch ? 10 : 7) - DOT_RING;
  return (
    <View style={[styles.menuSlot, style]}>
      <IconButton
        ref={ref}
        onPress={() => action?.onPress(ref.current)}
        label={action?.accessibilityLabel ?? VIEW_MENU_LABEL}
        title={tip}
        rest="ink2"
        theme={theme}
        size={btn}
        radius={RADIUS.part}
        disabled={!action}
        disabledOpacity={DISABLED_OPACITY}
        held={!!action?.active}
        popup={{ open: !!action?.active }}
        webData={VIEWMENU_DATA}
      >
        {(c) => <SlidersHorizontal size={phone ? 20 : 18} color={c} strokeWidth={2} />}
      </IconButton>
      {dotted ? <View {...MENUDOT_DATA} style={[styles.dot, { top: dotAt, right: dotAt, backgroundColor: theme.c.accent, borderColor: theme.c.bar }]} /> : null}
    </View>
  );
}

interface HistoryButtonsProps {
  theme: Theme;
  btn: number;
  phone: boolean;
  /** ↷ as a button (mouse; touch from 1024 px); else holding ↶ offers it. */
  redo: boolean;
  redoGap: number;
  view: ViewKey;
}

/**
 * Rückgängig and Wiederholen in every view (C-E2): one stack for all views; an entry of another view switches there first (store).
 * Their names and tooltips say what and where. Without ↷ (phone, touch below 1024 px where the stage has no room for it) a tap on ↶
 * undoes (with nothing to undo it offers Wiederholen). Holding ↶ (MENU_HOLD_MS) opens the small menu „Wiederholen: …“ – r14-ru (E29
 * „Halten auf ↶ öffnet überall den Verlauf“): with ↷ beside it too, with the mouse and at the touch. Beside ↷, ↶ stays dimmed and
 * disabled with nothing to undo (as before; R14-RU-B4): the hold does nothing then, ↷ beside it redoes.
 */
function HistoryButtons({ theme, btn, phone, redo: redoButton, redoGap, view }: HistoryButtonsProps) {
  const canUndo = useAppStore((s) => s.canUndo);
  const canRedo = useAppStore((s) => s.canRedo);
  // strings: a new stack entry with the same text renders nothing
  const undoName = useAppStore((s) => historyName('Rückgängig', s.undoTop));
  const redoName = useAppStore((s) => historyName('Wiederholen', s.redoTop));
  const redoLabel = useAppStore((s) => (s.redoTop ? `Wiederholen: ${s.redoTop.label}${s.redoTop.view !== view ? ` (${VIEW_LABEL[s.redoTop.view]})` : ''}` : 'Nichts zu wiederholen'));
  const undoRef = useRef<View>(null);
  const [redoMenu, setRedoMenu] = useState<AnchorRect | null>(null);
  const openRedoMenu = useCallback(() => measureButton(undoRef.current, setRedoMenu), []);
  const closeRedoMenu = useCallback(() => setRedoMenu(null), []);
  const undo = () => void useAppStore.getState().undo();
  const redo = () => void useAppStore.getState().redo();
  const icon = phone ? 20 : 18;
  // the history under ↶ (holding it): one row naming what Wiederholen would redo
  const historyMenu = (
    <ContextMenu
      open={redoMenu !== null}
      anchor={redoMenu ? { button: redoMenu } : undefined}
      onClose={closeRedoMenu}
      label="Verlauf"
      width={REDO_MENU_W}
      returnTo={undoRef}
      entries={[{ key: 'redo', Icon: Redo2, label: redoLabel, accessibilityLabel: canRedo ? redoName : redoLabel, onPress: canRedo ? redo : undefined }]}
    />
  );

  if (!redoButton) {
    return (
      <>
        <IconButton
          ref={undoRef}
          onPress={canUndo ? undo : openRedoMenu}
          onLongPress={openRedoMenu}
          label={undoName}
          title={undoName}
          rest="ink2"
          theme={theme}
          size={btn}
          radius={RADIUS.part}
          disabled={!canUndo && !canRedo}
          disabledOpacity={DISABLED_OPACITY}
          webData={COLEDITOR_DATA}
        >
          {(c) => <Undo2 size={icon} color={c} strokeWidth={2} />}
        </IconButton>
        {historyMenu}
      </>
    );
  }
  // part of the columns edit mode too (r12s/p12): undoing a removed or moved column does not end the mode; the tooltip names the key
  return (
    <>
      <IconButton ref={undoRef} onPress={undo} onLongPress={openRedoMenu} label={undoName} title={`${undoName} · Strg+Z`} rest="ink2" theme={theme} size={btn} radius={RADIUS.part} disabled={!canUndo} disabledOpacity={DISABLED_OPACITY} webData={COLEDITOR_DATA}>
        {(c) => <Undo2 size={icon} color={c} strokeWidth={2} />}
      </IconButton>
      <View style={{ marginLeft: redoGap }}>
        <IconButton onPress={redo} label={redoName} title={`${redoName} · Strg+Y`} rest="ink2" theme={theme} size={btn} radius={RADIUS.part} disabled={!canRedo} disabledOpacity={DISABLED_OPACITY} webData={COLEDITOR_DATA}>
          {(c) => <Redo2 size={icon} color={c} strokeWidth={2} />}
        </IconButton>
      </View>
      {historyMenu}
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1 },
  nav: { position: 'absolute' },
  tools: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
  // r14-ka1: a view's part between switcher and tools (PHONE_SWITCHER_GAP on either side), it takes the free room
  inline: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', marginHorizontal: PHONE_SWITCHER_GAP },
  // r14-ka2: a view's lead before the switcher – its own face and the gap after it (R14-KA2-G3: never under the switcher)
  lead: { flexShrink: 0, flexDirection: 'row', alignItems: 'center' },
  // the lead and the switcher from the left; the group gives way like the switcher alone (its name ends in „…“ last)
  leadGroup: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0 },
  account: { alignItems: 'center', justifyContent: 'center' },
  // r14-kz (E39): „Fertig“ is no rounder than the view choice's card
  done: { flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.part, borderWidth: 1 },
  menuSlot: { position: 'relative' },
  dot: { position: 'absolute', width: DOT + 2 * DOT_RING, height: DOT + 2 * DOT_RING, borderRadius: (DOT + 2 * DOT_RING) / 2, borderWidth: DOT_RING, pointerEvents: 'none' },
});
