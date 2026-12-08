// The floating „+“ with its column choice (Plan §6.3, R11 D13 „FAB-Menü“): until r13-u0 part of the phone board, since then shared
// with the touch board (r13-u0, Robin N065 „iphone wird irgendwie unten ein fixer + element … wie bei tasks google app recht unten
// viereck +“; U-E5 (1) – at the iPad and the iPhone in landscape the board's fields rest invisible, this is the one visible way to
// create). One look on both: a rounded square (RADIUS.fab) in `accentFill` bottom right, the choice as chips above it on a scrim. The
// host decides what a press does (phone: the shown week; board: the chosen card's cell, else the current week); this component
// owns whether the choice is open, draws the buttons and the choice, closes it on Esc, Android's back and a tap on the scrim, and
// keeps the toast above the open choice (handy-11). Closing when the page goes out of view is the host's (phone: the route's focus;
// board: its scene) through the handle – no router here, so the board stays renderable without one (tests/components/BoardNative).
// r13-g12 (Robin V410 „Zwei Knöpfe“, G12-E1 to E6): a pair – the „+“ (56 px, a task) and left of it, centred, 12 px apart, a
// smaller „Termin“ (44 px, surface with a hairline and shadow2, CalendarPlus in accentInk). A press on either creates its kind as
// the „+“ did (the host's answer), or opens the choice for that kind: its heading names the kind, the pressed button becomes the
// X, the other fades out. The open state lives here, not in the host: a press that only opens the choice renders this component,
// never the board or the phone's page (G12 Abnahmen, render probe). Both buttons, the pair and the choice carry `data-createfab`
// (keepOpen KEEP_OPEN: a press creates beside the chosen card and the open details stay); the pair is one view, so a shift
// of the whole pair (G5-E5, the details overlay on the right) moves both buttons together. r13-g5: the pair and its choice stand
// beside an open overlay on the right (useSideCoverRight) – shifted left by its width, gliding with it. r14-gf13: natively too one
// tap is enough – no scrim lies over the view any more, the pair and its choice carry keepOpen's native mark (KEEP_OPEN_TOUCH) in
// place of `data-createfab`, so the press creates and the details follow the new item, as in the web.
// r14-al1 (E48; Robin N214-12 „ergibt logisch schon mal keinen Sinn, wieso ein Icon ein Plus ist und das andere ein Kalender Plus“,
// N214 „Ich würde auf jeden Fall das Plus unten in irgendeiner Form lassen … Es ist auf jeden Fall hässlich“, N215-8): with `sheet`
// (the touch board and the phone) ONE „+“ in the bauart of the pair's „+“, exactly at its place (fabCorner, GF7); a press opens the
// sheet „Neu“ (NewSheet: the columns as chips, „Aufgabe“ and „Termin“). r14-al2 (E51): the calendar takes the one „+“ as well
// (CalendarCreateFab). Nachbesserung r14-al2 (R14-AL2-B4): no host drew the pair any more – it is gone with its choice (its
// buttons, the X, the heading „… – in welche Spalte?“); `sheet` is required. The web mark of the „+“'s view stays `pair` (the specs
// of its place and glide read it). Überholt: the pair „+“ and „Termin“ (r13-g12, V410) and its column choice.

import { Plus } from 'lucide-react-native';
import { type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Dimensions, Platform, Pressable, StyleSheet, type View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';

import type { KindChoice } from '@/core/domain/itemKind';
import type { Column, Id, IsoWeek } from '@/core/domain/types';
import { DELETE_ZONE_FADE_MS } from '@/core/layout/cellColumns';
import { FAB_MARGIN, FAB_SIZE, fabBottom, fabCoverShift, fabRight, fabToastInset } from '@/core/layout/fabCorner';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { useRenderProbe } from '@/dev/renderProbe';
import { useChosenArea } from '@/ui/board/addFieldReveal';
import { NewSheet } from '@/ui/common/NewSheet';
import { setToastBottomInset } from '@/ui/common/toastInset';
import { useWebTitleRef } from '@/ui/common/webTitle';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import { useSideBesideRight, useSideCoverRight } from '@/ui/inspector/sideCover';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';
import { WEB_TRANSITION_MS, webTransition } from '@/ui/theme/webTransition';

/**
 * Size of the floating „+“ and its place (r14-gf7, Robin N215-6 „ganz unten in der Ecke“): Material's 16 px from the right edge,
 * and from the bottom edge 16 px or the safe area's edge where that is higher – one rule in core/layout/fabCorner (fabBottom),
 * shared with the delete bar, the multiple choice bar, the toast above the button and the scroll room below the last row.
 * Before r14-gf7: 20 px from the right and 20 px above the safe area.
 */
export { FAB_SIZE };
export const FAB_RIGHT = FAB_MARGIN;
/** The „+“ fades while a card is lifted (r12s/p05) and gives way to a chosen area: the delete zones' short step. */
const FAB_FADE = webTransition('opacity', DELETE_ZONE_FADE_MS);
/**
 * The „+“'s fade and its shift beside the details overlay (r13-g5, G5-E5): the shift glides with the overlay's one duration and
 * curve (the fade keeps its short step) – a style, React renders once per opening and closing, never per frame.
 */
const PAIR_GLIDE: object = (() => {
  const glide = webTransition('opacity, transform');
  return 'transitionProperty' in glide ? { ...glide, transitionDuration: `${DELETE_ZONE_FADE_MS}ms, ${WEB_TRANSITION_MS}ms` } : glide;
})();

/** What the board's create command did (its keys without the „+“): created right there, or would want a column choice. */
export type FabPress = 'done' | 'choose';

/** The host's way in (the key N, a scene going out of view): whether the sheet is open, and open or close it. */
export interface CreateFabHandle {
  choice(): KindChoice | null;
  setChoice(kind: KindChoice | null): void;
}

/** r14-al1 (E48): the host's side of the one „+“ and its sheet „Neu“. */
export interface NewSheetSource {
  /** A press on the „+“: the week the sheet creates in and the column it offers first – undefined when the press only ended something. */
  open(): { week: IsoWeek; columnId: Id | undefined } | undefined;
  /** A button of the sheet: create `kind` in `columnId` of `week`. */
  create(kind: KindChoice, columnId: Id, week: IsoWeek): void;
}

export interface CreateFabProps {
  theme: Theme;
  /** The columns the sheet offers – in board order, the shown ones. */
  columns: readonly Column[];
  /** r14-al1 (E48): the sheet „Neu“ the „+“ opens (the touch board, the phone, the calendar at the touch). */
  sheet: NewSheetSource;
  /** The safe area below (the toast adds it itself). */
  insetBottom: number;
  /** More room below (a scroll bar drawn at the board's foot). */
  extraBottom?: number;
  /**
   * Width of the scroll bar the browser draws at the view's right edge (web with classic bars; 0 natively and with floating bars):
   * the pair keeps Material's margin beside it, and beside an open details overlay, which covers the bar, only the margin
   * (core/layout/fabCorner fabRight, fabCoverShift; Nachbesserung r14-gf7, R14-GF7-G2).
   */
  barRight?: number;
  /** The pair's fade while a card is lifted (an animated style of the host, single SharedValues). */
  fadeStyle: object;
  /**
   * Nachbesserung r14-al1 (R14-AL1-G1; G5, G4): the one „+“ gives way while an area of the board is chosen – the chosen area offers
   * both ways itself, and in the corner the „+“ covered the chosen cell's „Termin“ (a tap there opened the sheet). The touch board.
   */
  yieldToArea?: boolean;
  /** r14-al2 (E51): the one „+“ gives way as for a chosen area – the host's own reason (the calendar's chosen place). */
  giveWay?: boolean;
  /** The handle (key N, closing from outside). */
  ref?: Ref<CreateFabHandle>;
}

/** Web mark of the „+“'s view (KEEP_OPEN, tests; the pair's name kept); natively it keeps the details (keepOpen, r14-gf13). */
const PAIR_MARK: object = Platform.OS === 'web' ? { dataSet: { createfab: 'pair' } } : KEEP_OPEN_TOUCH;

export function CreateFab(props: CreateFabProps) {
  return <OneFab {...props} />;
}

/**
 * The one „+“'s web mark (r14-al1): the slot of the pair's „+“ (`task`) – it is that button at its place (E48 „genau an der Stelle
 * des Haupt-„+““); the specs of its place and glide read it there. `data-createnew` names it as the one „+“ (its press opens the
 * sheet).
 */
const NEW_MARK = Platform.OS === 'web' ? { dataSet: { createfab: 'task', createnew: '1' } } : KEEP_OPEN_TOUCH;

/**
 * r14-al1 (E48): the one „+“ – the pair's „+“ (accent, RADIUS.fab, 56 px) at its place in the corner (fabRight, fabBottom; beside an
 * open overlay on the right shifted as the pair), its press opens the sheet „Neu“ over it (NewSheet). Open state lives here: a press
 * renders only this, never the board or the phone's page.
 */
function OneFab({ theme, columns, sheet, insetBottom, extraBottom = 0, barRight = 0, fadeStyle, yieldToArea = false, giveWay: hostGivesWay = false, ref }: CreateFabProps) {
  useRenderProbe('CreateFab');
  // a store selector: only this button renders when an area is chosen or let go (R14-AL1-G1)
  const areaChosen = useChosenArea((s) => yieldToArea && s.area !== '');
  const giveWay = areaChosen || hostGivesWay;
  // its fade: the web's CSS transition (FAB_FADE), natively the same 160 ms – no pop when a tap chooses an area
  const giveWayFade = useAnimatedStyle(() => {
    const target = giveWay ? 0 : 1;
    return { opacity: Platform.OS === 'web' ? target : withTiming(target, { duration: DELETE_ZONE_FADE_MS }) };
  }, [giveWay]);
  const [open, setOpen] = useState<{ week: IsoWeek; columnId: Id | undefined; anchor: AnchorRect } | null>(null);
  const openRef = useRef(false);
  const buttonRef = useRef<View>(null);
  const cover = useSideCoverRight();
  const right = fabRight(barRight);
  const shift = fabCoverShift(cover, barRight);
  const bottom = fabBottom(insetBottom) + extraBottom;
  const close = useCallback(() => {
    openRef.current = false;
    setOpen(null);
  }, []);
  const show = useCallback(() => {
    const where = sheet.open();
    if (!where) return;
    openRef.current = true;
    const place = (anchor: AnchorRect) => {
      if (openRef.current) setOpen({ ...where, anchor });
    };
    // at once where the corner puts the button in a host that fills the window, then where it was measured
    const win = Dimensions.get('window');
    place({ x: win.width - right - shift - FAB_SIZE, y: win.height - bottom - FAB_SIZE, width: FAB_SIZE, height: FAB_SIZE });
    const el = buttonRef.current as unknown as { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;
    el?.measureInWindow?.((x, y, w, h) => {
      if (w > 0 && h > 0) place({ x, y, width: w, height: h });
    });
  }, [sheet, right, shift, bottom]);
  useImperativeHandle(ref, () => ({ choice: () => (openRef.current ? 'task' : null), setChoice: (k) => (k ? show() : close()) }), [show, close]);
  const toastAbove = fabToastInset(insetBottom, extraBottom);
  const beside = useSideBesideRight();
  const nearMiddle = cover > 0 || beside > 0;
  useEffect(() => {
    if (!nearMiddle) return;
    setToastBottomInset(toastAbove);
    return () => setToastBottomInset(null);
  }, [nearMiddle, toastAbove]);
  // web tooltip with the key N (G11-E4); the same node is the sheet's anchor
  const titleRef = useWebTitleRef<View>(buttonRef, 'Neu (N)');
  return (
    <>
      <Animated.View style={[styles.one, { right, bottom, transform: [{ translateX: -shift }] }, PAIR_GLIDE, fadeStyle]} {...PAIR_MARK}>
        <Animated.View style={[styles.taskSlot, FAB_FADE, giveWay ? styles.passive : styles.shown, giveWayFade]} {...NEW_MARK}>
          <Pressable ref={titleRef} onPress={show} accessibilityRole="button" accessibilityLabel={NEW_SHEET_LABEL} style={[styles.task, { backgroundColor: theme.c.accentFill, boxShadow: theme.c.shadow2 }]}>
            <Plus size={24} color={theme.c.accentContrast} />
          </Pressable>
        </Animated.View>
      </Animated.View>
      {open ? <NewSheet theme={theme} columns={columns} week={open.week} columnId={open.columnId} anchor={open.anchor} onClose={close} onCreate={(kind, columnId) => sheet.create(kind, columnId, open.week)} /> : null}
    </>
  );
}

/** The one „+“'s name (E31 „Neu“): it opens the sheet „Neu“. */
export const NEW_SHEET_LABEL = 'Neu anlegen';

/**
 * Only the button takes a press. Natively 'box-none'; in the web the animated view's style is written inline, where RN-Web has no
 * polyfill for 'box-none' (it becomes invalid CSS) – there the view takes 'none' and the button 'auto' again (pointer-events is
 * inherited, a child may opt in).
 */
const PASS_THROUGH = Platform.OS === 'web' ? 'none' : 'box-none';

const styles = StyleSheet.create({
  // r14-al1: the one „+“ – its right edge in the corner (fabCorner)
  one: { position: 'absolute', width: FAB_SIZE, height: FAB_SIZE, pointerEvents: PASS_THROUGH },
  taskSlot: { width: FAB_SIZE, height: FAB_SIZE },
  shown: { pointerEvents: 'auto' },
  // the one „+“ while an area is chosen (R14-AL1-G1): no press – its fade is an animated style of its own
  passive: { pointerEvents: 'none' },
  // r14-fm1: the big „+“ has the cards' corner (RADIUS.fab 8, was 14; V363)
  task: { width: FAB_SIZE, height: FAB_SIZE, borderRadius: RADIUS.fab, alignItems: 'center', justifyContent: 'center' },
});
