// The views in the topbar (six since r14-ph, ME20: „Fotos“ at the end; r13-gk3; N187
// N197
// SPEZ N187 §2.2, §2.3, §2.6, NOTIZ N197 §4 K1).
// ViewTabs: the group of tabs on its track (3 px inside; its look since r14-kz below). A tab at rest has no surface; every label
// reserves its semibold width, so choosing moves nothing. The week board looks and behaves like the other tabs (N208
// überholt: its symbol in accent in every state, N197 H1, GK3 Anf. 9). Which tabs say
// their name follows the stage (core/layout/topbarFit); a bare symbol names itself in a web tooltip. Web: role tablist/tab with
// aria-selected (natively accessibilityRole „tab“ with `selected`) and the mark `data-viewswitch` – a press on it is no „tap
// beside“ (InspectorOverlay, ColumnHeader).
// ViewSwitcher: the phone's view choice (SPEZ §2.6) – symbol of the view, its full name (Inter 600 17/22; r14-ze: no short name
// any more, überholt R5-E5 „Editor“), ▾; a tap
// opens the views as a menu 248 wide, 6 px under the bar, left-aligned; the chosen row semibold with a check (N208: the week
// board's like the others). Two taps change the view; the bar at the bottom follows in 1.1. Its menu has the corners of every
// menu (r14-fm2, ME12: surface 6, rows 2; not the 4 of E64 a).
// r14-kz „Karton“ (E39; N287, N289
// Art-Direktion Richtung C): the track is a
// hollow let into the bar (`viewWell`, radius 4, a 1-px shadow inside at the top), the chosen view lies on it as a card
// (`viewCard`, radius 2, `viewCardShadow`) – material instead of colour, no accent. Names and symbols in `ink` in every state
// (before: ink2 at rest), the chosen name semibold 600, the others 500; symbols stroke 2. Hover `viewHover`, pressed
// `viewPressed` (radius 2). Every measure stays (TAB_H, TAB_GAP, NAV_TRACK_PAD, the reserved name widths): topbarFit's eight
// stages are unchanged. The phone's switcher lies as a card on the bar, its symbol and the chosen row's in `ink` (E39: the chosen
// symbol without accent; a picture with accent is in the evidence for V1013). Überholt durch N289 (r14-kz): the chosen
// tab in `accentSoft` with a 1-px `accentLine` and its symbol in accent, the track in `surface` with radius 11, tabs radius 8.
// r14-gl3 (G-E17; N377, mock-up of the branch varianten/n373-menue): the view choice's own corners – the hollow 8
// (`RADIUS.view`), a tab with its hover and press face and the phone's switcher 6 (`RADIUS.viewFace`); the topbar's buttons right
// take the tab's 6 too (Topbar.tsx). Überholt: hollow 4 (`control`), tabs and switcher 2 (`part`). Every other switch keeps 4 and 2;
// this file takes only the two view roles (tests/unit/radien.test.ts).
// r14-gl3 (G-E17 „Namen“, N377; N365): in stage 8 (topbarFit) the tabs draw no symbol – padding 10, the name, nothing else; the
// iPad upright (820, 834) shows all six names so. Every other stage keeps the symbols; a bare tab always has its symbol.

import { ChevronDown } from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import type { AnchorRect } from '@/core/layout/menuPlacement';
import { BAR_HAIRLINE, BAR_INNER_H, NAV_TRACK_PAD, PHONE_SWITCHER, TAB_GAP, TAB_H, TAB_ICON, TAB_METRICS, tabLabelWidth, tabShowsName, type TabSize, TOPBAR_STAGES, type TopbarStage } from '@/core/layout/topbarFit';
import { VIEW_ICONS } from '@/ui/app/ViewIcons';
import { type ViewKey, VIEWS } from '@/ui/app/views';
import { Text } from '@/ui/common/AppText';
import { ContextMenu, type ContextMenuEntry } from '@/ui/common/ContextMenu';
import { setWebTitle } from '@/ui/common/webTitle';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/**
 * The mark of the view choice (r12fs/fs5, W8): presses on it are no „tap beside“ (InspectorOverlay, ColumnHeader). Natively its
 * counterpart KEEP_OPEN_TOUCH (R14-GF13-B1: the topbar closes the open details there too, the view switch keeps them).
 */
const VIEW_SWITCH_MARK = (Platform.OS === 'web' ? { dataSet: { viewswitch: '1' } } : KEEP_OPEN_TOUCH) as object;

/** Width of the phone's menu of views (SPEZ §2.6). */
const SWITCHER_MENU_W = 248;
/** The menu stands this far under the bar. */
const SWITCHER_MENU_GAP = 6;

export interface ViewTabsProps {
  theme: Theme;
  stage: TopbarStage;
  view: ViewKey;
  touch: boolean;
  onChange: (view: ViewKey) => void;
}

/** The views as tabs on their track (wide bar). */
export function ViewTabs({ theme, stage, view, touch, onChange }: ViewTabsProps) {
  const look = TOPBAR_STAGES[stage];
  return (
    <View
      {...VIEW_SWITCH_MARK}
      accessibilityRole="tablist"
      accessibilityLabel="Ansichten"
      style={[styles.track, { backgroundColor: theme.c.viewWell, boxShadow: theme.c.viewWellShadow, padding: NAV_TRACK_PAD, gap: TAB_GAP }]}
    >
      {VIEWS.map((v) => (
        <ViewTab key={v.key} theme={theme} viewKey={v.key} label={v.label} chosen={v.key === view} named={tabShowsName(look, v.key, view)} icon={look.icons} size={look.size} touch={touch} onChange={onChange} />
      ))}
    </View>
  );
}

interface ViewTabProps {
  theme: Theme;
  viewKey: ViewKey;
  label: string;
  chosen: boolean;
  named: boolean;
  /** The tab draws its symbol (the stage's `icons`; r14-gl3: stage 8 says the names alone). A bare tab always has it. */
  icon: boolean;
  size: TabSize;
  touch: boolean;
  onChange: (view: ViewKey) => void;
}

function ViewTab({ theme, viewKey, label, chosen, named, icon, size, touch, onChange }: ViewTabProps) {
  const Icon = VIEW_ICONS[viewKey];
  const m = TAB_METRICS[size];
  const h = TAB_H[touch ? 'touch' : 'mouse'];
  // a bare symbol names itself in a web tooltip; the attribute goes again once the name is back (G3)
  const titleRef = useCallback((node: View | null) => setWebTitle(node, named ? undefined : label), [named, label]);
  return (
    <Pressable
      ref={titleRef}
      onPress={() => onChange(viewKey)}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: chosen }}
      // RN-Web 0.21 does not translate accessibilityState: aria-selected as a prop (role tab)
      aria-selected={chosen}
      style={({ hovered, pressed }: HoverState) => [
        styles.tab,
        named ? { paddingHorizontal: m.padX, gap: m.iconGap } : { width: h, justifyContent: 'center' },
        {
          height: h,
          // the chosen tab is the card on the hollow (E39); the others have no face at rest
          backgroundColor: chosen ? theme.c.viewCard : pressed ? theme.c.viewPressed : hovered ? theme.c.viewHover : 'transparent',
          boxShadow: chosen ? theme.c.viewCardShadow : undefined,
        },
      ]}
    >
      {/* symbol and name in ink in every state (N289); the chosen one by its card and weight;
          r14-gl3: without the symbol where the stage says the names alone (never a bare tab without it) */}
      {icon || !named ? <Icon size={TAB_ICON} strokeWidth={2} color={theme.c.ink} /> : null}
      {named ? (
        <Text
          numberOfLines={1}
          // the reserved width is Chrome's measured semibold width rounded up: should a platform set the name a fraction wider,
          // it clips that fraction (glyph side bearing) instead of ending in „…“
          ellipsizeMode="clip"
          style={[styles.label, { width: tabLabelWidth(label, size), fontSize: m.font, lineHeight: m.line, fontFamily: chosen ? FONT.uiSemibold : FONT.uiMedium, color: theme.c.ink }]}
        >
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

export interface ViewSwitcherProps {
  theme: Theme;
  view: ViewKey;
  onChange: (view: ViewKey) => void;
}

/** Window rectangle of a node (web: the DOM box; native: measureInWindow). */
function measureNode(node: View | null, done: (rect: AnchorRect) => void): void {
  if (!node) return;
  if (Platform.OS === 'web') {
    const r = (node as unknown as HTMLElement).getBoundingClientRect?.();
    if (r) done({ x: r.left, y: r.top, width: r.width, height: r.height });
    return;
  }
  node.measureInWindow((x, y, width, height) => done({ x, y, width, height }));
}

/** The phone's view choice: the current view with ▾, a tap opens the list of views. */
export function ViewSwitcher({ theme, view, onChange }: ViewSwitcherProps) {
  const ref = useRef<View>(null);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const open = anchor !== null;
  const show = useCallback(() => measureNode(ref.current, setAnchor), []);
  const close = useCallback(() => setAnchor(null), []);
  const Icon = VIEW_ICONS[view];
  const s = PHONE_SWITCHER;
  const label = VIEWS.find((v) => v.key === view)?.label ?? '';
  const entries = useMemo(
    (): ContextMenuEntry[] =>
      VIEWS.map((v) => ({
        key: v.key,
        Icon: VIEW_ICONS[v.key],
        label: v.label,
        checked: v.key === view,
        strong: v.key === view,
        // r14-kz (E39): the chosen row's symbol in ink (before accent), the others the menu's ink2
        iconColor: v.key === view ? theme.c.ink : undefined,
        // the chosen row closes the menu like the others (never dimmed); choosing the shown view changes nothing
        onPress: () => onChange(v.key),
      })),
    [view, theme, onChange],
  );
  // 6 px under the bar (its hairline), left-aligned with the switcher: the switcher stands centred in the bar's inner height
  const menuTop = anchor ? anchor.y + anchor.height + (BAR_INNER_H.mouse - s.h) / 2 + BAR_HAIRLINE + SWITCHER_MENU_GAP : 0;
  return (
    <>
      <Pressable
        ref={ref}
        onPress={show}
        accessibilityRole="button"
        accessibilityLabel={`Ansicht wechseln: ${label}`}
        aria-expanded={open}
        {...(Platform.OS === 'web' ? { 'aria-haspopup': 'menu' } : null)}
        {...VIEW_SWITCH_MARK}
        // r14-kz (E39): the switcher lies as a card on the bar (the view choice's card). r14-fm2 (ME12, E64 a; Entscheid 5 of
        // r22, R14-KZ-B2): the tabs' recipe – pressed or open it sinks into `viewPressed` without its shadow (deeper than the card
        // in both themes, never lighter), with a mouse on hover `viewHover`. Überholt: pressed and open in controlPressed (in the
        // dark lighter than the card).
        style={({ pressed, hovered }: HoverState) => [
          styles.switcher,
          {
            height: s.h,
            paddingLeft: s.padLeft,
            paddingRight: s.padRight,
            gap: s.gap,
            backgroundColor: pressed || open ? theme.c.viewPressed : hovered ? theme.c.viewHover : theme.c.viewCard,
            boxShadow: pressed || open ? undefined : theme.c.viewCardShadow,
          },
        ]}
      >
        <Icon size={s.icon} strokeWidth={2} color={theme.c.ink} />
        <Text numberOfLines={1} style={[styles.switcherName, { fontSize: TYPE.switcher, lineHeight: LINE.switcher, fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
          {label}
        </Text>
        <ChevronDown size={s.chevron} strokeWidth={2} color={theme.c.ink2} />
      </Pressable>
      <ContextMenu
        open={open}
        anchor={anchor ? { point: { x: anchor.x, y: menuTop } } : undefined}
        onClose={close}
        label="Ansichten"
        look="view"
        width={SWITCHER_MENU_W}
        entries={entries}
        returnTo={ref}
      />
    </>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.view },
  tab: { flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.viewFace },
  label: { textAlign: 'center' },
  switcher: { flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.viewFace, flexShrink: 1 },
  switcherName: { flexShrink: 1 },
});
