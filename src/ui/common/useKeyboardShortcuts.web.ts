// Tastatur im Web (Plan §3.1 Tastatur-Zeile, §6.7 Nr. 4): Strg/Cmd+Z (Shift = Wiederholen), Esc (Abbruch/schließen), Enter
// (Inspector), Leertaste (heben/ablegen im Tastatur-Drag), Pfeile bzw. Strg/Cmd+Shift+Pfeile während des Hebens (Vorschau),
// Strg/Cmd+Shift+Pfeile ohne Heben (direkt verschieben), D (erledigt), K (Aufgabe ↔ Termin, r13-u6), H (Spalte des Elements ausblenden), Entf/Rücktaste (fragen,
// r13-u4/U-E9: dieselbe Rückfrage wie der Mülleimer am Kasterl oder Block, ein zweites Entf bestätigt, danach Toast mit Rückgängig).
// Belegung: keyboardCommand (appStore, in Vitest geprüft); Ziel ist das fokussierte Kasterl (data-itemid), sonst die Auswahl.
// Eingabefelder, contenteditable und fokussierte Steuerelemente (role=button ohne data-itemid, Chips, Segmente) werden
// ignoriert – außer Esc und Undo. Die Tastatur ändert nie die Adresse: Heben wählt nichts aus, Ablegen ist eine Store-Aktion.
//
// Capture-Phase am document: das Kasterl ist ein RN-Web-Pressable (role=button), dessen PressResponder bei Leertaste und
// Enter stopPropagation ruft – in der Bubble-Phase käme beides nie an (weder Heben noch Ablegen noch Inspector). Behandelte
// Kürzel stoppen ihrerseits die Weitergabe, damit der PressResponder keinen Druck beginnt.
// Läuft ein Zeiger-Drag (gehoben bis aufgeräumt), wirkt nur Esc: der Fokus liegt nach dem Maus-Down auf dem gezogenen
// Kasterl, jedes andere Kürzel verschöbe es (seine Karte montierte mitten im Drag neu, der Drag bliebe hängen). Undo/Redo
// während der Lande- oder Rückfeder wird aufgeschoben, nicht verworfen.
//
// Prüfung 11 (Entscheidung D18):
// - Esc schließt nur die oberste Ebene. Menüs und Dialoge melden sich als Esc-Ebene an (useEscapeLayer); EIN Hörer am window
//   (Capture, beim Laden dieses Moduls registriert – also vor jedem Hörer, den eine Komponente später anhängt) ruft nur die
//   oberste Ebene und stoppt das Ereignis ganz (stopImmediatePropagation). Vorher hingen Konto-Menü und Spalten-Modus je
//   eigene Hörer an window, und ein Esc schloss beide (tipp-esc-schliesst-zwei-ebenen). Ohne offene Ebene läuft Esc weiter:
//   an Bearbeitung (Spaltenkopf, Felder), Overlay, Einstellungen und zuletzt an die Auswahl hier unten.
// - Strg/Cmd+Y wiederholt (Windows-Standard), zusätzlich zu Strg/Cmd+Shift+Z.
// - Esc hebt die Auswahl nur in Board und Kalender auf (vorher auch unsichtbar aus Einstellungen oder Pinnwand heraus);
//   auf der Details-Route (Handy) schließt Esc die Route.
// - Die Ansichten bleiben als Reiter montiert (src/app/(tabs)): Kasterl-Suchen im DOM sehen nur die sichtbare Szene.
// - Nach Rückgängig/Wiederholen kehrt der Fokus auf das zuvor fokussierte Kasterl zurück (es montiert oft neu).
// - useMenuKeyboard: Menüs fokussieren beim Öffnen den ersten Eintrag, Pfeile wechseln, beim Schließen kehrt der Fokus
//   zum Auslöser zurück (WAI-ARIA menu).
//
// r13-kd6a: in the calendar Space lifts a focused tray chip to sort it in its column group (trayKeyboard.ts); while it is lifted
// the arrows move it, Space/Enter put it down, Esc and Strg/Cmd+Z cancel, the other calendar and item keys rest.
// Kalender (KAL-07, Route /calendar): ← / → blättern, T = heute, 1 / 3 / 7 = Tag / 3 Tage / Woche (Belegung und Befehlsweg:
// calendarCommands.ts). Enter öffnet die Details, Entf fragt nach dem Löschen (r13-u4) – Ziel ist der fokussierte Block, sonst
// die Auswahl (die Rücktaste nur der fokussierte Block oder die fokussierte Detailkarte), jeweils nur, wenn der Block auf der sichtbaren Seite steht (die Nachbarseiten
// der Spur sind montiert, aber nicht zu sehen: nach → läge der eben angeklickte Block dort); D, H und Strg/Cmd+⇧+Pfeil ebenso.
// Gehaltenes Entf bzw. Enter wirkt nur einmal (auch am Board), gehaltene Pfeile blättern höchstens alle CALENDAR_REPEAT_MS.
// Während eine Zeitbereich-Kante gezogen wird (useGestureKeyLock), wirkt nur Esc: es bricht den Zug ab. Esc und Strg/Cmd+Z/Y
// sonst wie überall. Nie in Eingabefeldern, nie in
// Dialogen oder Menüs, nie auf einem per Tastatur (Tab) fokussierten Steuerelement. Ein Steuerelement, das nur vom Mausklick
// bzw. Tipp den Fokus hat (‹ Heute ›, Ansichts-Schalter), sperrt Blättern und Löschen nicht – sonst ginge → nach einem Klick auf
// „Woche vor“ ins Leere (der Klick fokussiert den Knopf). Die Herkunft des Fokus merkt sich installFocusOriginListener;
// :focus-visible taugt nicht, Chrome setzt es schon beim keydown. Enter gehört weiter jedem fokussierten Steuerelement (RN-Web
// löst damit den Knopf aus).

import { router, usePathname } from 'expo-router';
import { type RefObject, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import { isEvent } from '@/core/domain/itemKind';
import { isStageSource, STAGE_KEY_ONLY_TOAST, stageControl } from '@/core/domain/stages';
import type { Id } from '@/core/domain/types';
import { ViewActiveContext } from '@/ui/app/viewScene';
import { VIEW_PATH, viewOfPath } from '@/ui/app/views';
import { acceptStepKey, calendarCommandMode, calendarKeyboardCommand, emitCalendarCommand } from '@/ui/calendar/calendarCommands';
import { openCalendarDetails, openRoutineCard, useRoutineCard } from '@/ui/calendar/detailCardState';
import { askRoutineDelete, openRoutineDetails, toggleRoutineDay } from '@/ui/calendar/routineDayActions';
import { type RoutineDayItem, routineDayOf } from '@/ui/calendar/routineDays';
import { cancelTrayChip, dropTrayChip, liftTrayChip, moveTrayChip, trayKeyboardLifted } from '@/ui/calendar/trayKeyboard';
import { isDragActive, isDragBusy, PHASE_PRESSING, useDragShared } from '@/ui/drag/DragContext';
import { type AppState, keyboardCommand, useAppStore } from '@/ui/state/appStore';
import { chosenSpotKind, createAtSpot, emitCreateCommand, spotKey, typedCharacter, type TypedKeyLike } from '@/ui/state/createCommand';
import { duplicateWithEdit } from '@/ui/state/itemCommands';
import { askItemDeleteByKey, useHandlesOnly, useItemDeleteAsk, useTitleEdit } from '@/ui/state/itemUi';
import { escapeBoardSelection, useBoardSelection } from '@/ui/state/boardSelection';
import { weekLocked } from '@/ui/state/recurrenceSlice';
import { openFoldOf } from '@/ui/state/stageView';

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/**
 * r13-g27 (G27-E1): a trigger that opens on typing (`data-typeopens`, the date field's) keeps ↓ and every typed character – N, T,
 * the digits and the arrows of the board and the calendar do not act while it has the focus, even from a click.
 */
function typesIntoTrigger(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function' || !el.closest('[data-typeopens]')) return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  return e.key === 'ArrowDown' || (e.key.length === 1 && e.key !== ' ');
}

// ── Esc-Ebenen (D18) ──

interface EscapeLayer {
  id: number;
  onEscape: () => void;
  /** A passive layer (r13-u2: the calendar's detail card) blocks no item or calendar key and leaves a field its Esc. */
  passive: boolean;
  /** The layer of a chosen place (r14-gl9: the board's chosen area) – it holds the keys, but a typed character creates there. */
  place: boolean;
}

interface EscapeState {
  layers: EscapeLayer[];
  nextId: number;
  installed: boolean;
}

/** Ein Stapel je Seite, auch über Fast Refresh hinweg (der Hörer bleibt der zuerst registrierte). */
function escapeState(): EscapeState {
  const g = globalThis as unknown as { __appEscapeLayers?: EscapeState };
  if (!g.__appEscapeLayers) g.__appEscapeLayers = { layers: [], nextId: 1, installed: false };
  return g.__appEscapeLayers;
}

function installEscapeListener(): void {
  const state = escapeState();
  if (state.installed || typeof window === 'undefined') return;
  state.installed = true;
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const top = state.layers[state.layers.length - 1];
      if (!top) return;
      // a field under a passive layer (the title edited in a calendar block below the card) keeps its own Esc
      if (top.passive && isEditable(e.target)) return;
      // ein Feld unter der Ebene (Titel bearbeiten) behält sein Esc nur, wenn keine Ebene darüber liegt – Menüs und Dialoge
      // nehmen beim Öffnen den Fokus, ein Feld in ihnen gibt es nicht
      e.preventDefault();
      e.stopImmediatePropagation();
      top.onEscape();
    },
    true,
  );
}

// ── Typed keys held for a title field (r14-gl9, GL9 requirement 1; GL2 requirement 5 „Erste Tasten“ uses it, no second one) ──
// A title edit begins – a new item (a character typed at a chosen place, a button, N) or a press on an item that opens its title –
// but its field takes the focus only once it has rendered. Every character typed meanwhile is held here instead of reaching a
// shortcut (before: „Zahnarzt“ at the calendar's ring gave „arzt“ – „h“ hid a column, „n“ created all-day), and goes into the
// field when it has the focus, after the field marked its fresh title: it replaces the mark as typing there would. Rücktaste takes
// the last held one back; Enter is held and given to the field after the characters (it ends the title there). Esc and every
// Strg/Cmd/Alt combination let the held keys go and act as always; the arrows, Tab and the other named keys pass on untouched.
// No field within TYPED_KEYS_MS: the held keys go (the edit did not open where one could type).

/** How long held keys wait for a title field's focus. */
const TYPED_KEYS_MS = 1500;
const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS']);

interface TypedKeysState {
  armed: boolean;
  text: string;
  enter: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
  installed: boolean;
}

function typedKeysState(): TypedKeysState {
  const g = globalThis as unknown as { __appTypedKeys?: TypedKeysState };
  if (!g.__appTypedKeys) g.__appTypedKeys = { armed: false, text: '', enter: false, timer: undefined, installed: false };
  return g.__appTypedKeys;
}

/** The key as createCommand's rules read it (AltGr – „@“, „€“ – sets Strg and Alt on Windows and still types). */
function typedKeyOf(e: KeyboardEvent): TypedKeyLike {
  return { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey, isComposing: e.isComposing, altGraph: e.getModifierState?.('AltGraph') ?? false };
}

function releaseTypedKeys(): void {
  const st = typedKeysState();
  if (st.timer !== undefined) clearTimeout(st.timer);
  st.armed = false;
  st.text = '';
  st.enter = false;
  st.timer = undefined;
}

/** Puts `text` where the field's caret or mark stands, as typing would (the field's input event tells React). */
function insertTyped(el: HTMLElement, text: string): void {
  if (text === '' || document.execCommand?.('insertText', false, text)) return;
  if (!(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)) return;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, el.value.slice(0, start) + text + el.value.slice(end));
  el.setSelectionRange(start + text.length, start + text.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** The field `el` has the focus: the held characters go in, then the held Enter. */
function flushTypedKeys(el: HTMLElement): void {
  const st = typedKeysState();
  if (!st.armed) return;
  const { text, enter } = st;
  releaseTypedKeys();
  if (!el.isConnected || document.activeElement !== el) return;
  insertTyped(el, text);
  if (enter) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
}

/**
 * Holds the keys typed from now until a title field has the focus (`first`: a character already typed – the one that created at a
 * chosen place). A field with the focus already takes `first` at once. Holding again while held extends the wait and keeps what
 * is held.
 */
export function holdTypedKeys(first = ''): void {
  if (typeof document === 'undefined') return;
  installTypedKeysListener();
  const active = document.activeElement as HTMLElement | null;
  if (isEditable(active) && active) {
    insertTyped(active, first);
    return;
  }
  const st = typedKeysState();
  if (!st.armed) {
    st.armed = true;
    st.text = '';
    st.enter = false;
  }
  st.text += first;
  if (st.timer !== undefined) clearTimeout(st.timer);
  st.timer = setTimeout(releaseTypedKeys, TYPED_KEYS_MS);
}

function installTypedKeysListener(): void {
  const st = typedKeysState();
  if (st.installed || typeof window === 'undefined') return;
  st.installed = true;
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (!st.armed || st.enter || !e.isTrusted) return;
      // the field has the focus already (its focus came between two keys): what is held goes in first, this key after it
      if (isEditable(e.target)) {
        flushTypedKeys(e.target as HTMLElement);
        return;
      }
      if (MODIFIER_KEYS.has(e.key)) return;
      const typed = typedKeyOf(e);
      if (typedCharacter(typed)) st.text += e.key;
      else if (e.key === 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) {
        releaseTypedKeys();
        return;
      } else if (e.key === 'Backspace') st.text = [...st.text].slice(0, -1).join('');
      else if (e.key === 'Enter' && !e.shiftKey) st.enter = !e.repeat;
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  // after the focus: the field marks its fresh title in the same effect that focuses it (InlineTitle) or in its focus handler
  // (TitleField) – the held keys replace that mark
  window.addEventListener(
    'focusin',
    (e: FocusEvent) => {
      if (!st.armed || !isEditable(e.target)) return;
      const el = e.target as HTMLElement;
      queueMicrotask(() => flushTypedKeys(el));
    },
    true,
  );
  // a title edit begins while no field has the focus (a new item, a press on an item that opens its title): its first keys wait
  // for its field; an edit that ends before its field came lets them go
  useTitleEdit.subscribe((s, prev) => {
    const begun = (s.editingId !== undefined && s.editingId !== prev.editingId) || (s.panelId !== undefined && s.panelId !== prev.panelId);
    if (begun && !isEditable(document.activeElement)) holdTypedKeys();
    else if (st.armed && s.editingId === undefined && s.panelId === undefined && (prev.editingId !== undefined || prev.panelId !== undefined)) releaseTypedKeys();
  });
}

// Beim Laden registrieren: vor jedem window-Hörer, den eine Komponente später anhängt (Spaltenkopf, Einstellungen, Popover).
// Die Fokus-Herkunft (Kalender, KAL-07) zuerst: sie muss auch das Esc sehen, das der Esc-Hörer danach ganz stoppt. r14-gl9: the
// typed keys before Esc – an Esc while keys are held lets them go before a layer takes it.
installFocusOriginListener();
installTypedKeysListener();
installEscapeListener();

/** Number of open Esc layers that hold the keys (read by the listener below); passive layers do not count. */
function escapeLayerDepth(): number {
  return escapeState().layers.filter((l) => !l.passive).length;
}

/** The same without the layer of a chosen place: a menu, dialog or question lies over it (r14-gl9). */
function escapeDepthAbovePlace(): number {
  return escapeState().layers.filter((l) => !l.passive && !l.place).length;
}

/**
 * r13-u2 (R13-U2-B1): a menu, dialog or question lies open (an Esc layer that holds the keys) – a press or a scroll then belongs to
 * it, the calendar's detail card below stays open.
 */
export function blockingLayerOpen(): boolean {
  return escapeLayerDepth() > 0;
}

/** Options of an Esc layer. */
export interface EscapeLayerOptions {
  /**
   * r13-u2: the layer only shows the selection (the calendar's detail card) – Esc closes it, but the item keys (D, Entf, N,
   * Strg/Cmd+D) and the calendar's keys (← → T 1 3 7) keep working, and a field below it keeps its Esc.
   */
  passive?: boolean;
  /**
   * r14-gl9: the layer of a chosen place (the board's chosen area) – it holds the keys like any layer, but a character typed while
   * no other layer lies over it creates at the place (spotKey in createCommand.ts).
   */
  place?: boolean;
}

/**
 * Solange `active`, liegt diese Ebene oben auf dem Esc-Stapel; Esc ruft nur `onEscape` der obersten Ebene. Für Menüs,
 * Dialoge und Popover. `onEscape` darf sich zwischen den Renders ändern.
 * r14-gl5 Sammelrunde (PW-14): only in the view shown – every view stays mounted, and a layer of a hidden one (the pinboard's
 * „Verbinden mit …“, the calendar's open tray) took the Esc of the view in front; it stands again when its view comes back.
 */
export function useEscapeLayer(active: boolean, onEscape: () => void, opts: EscapeLayerOptions = {}): void {
  const latest = useRef(onEscape);
  const passive = !!opts.passive;
  const place = !!opts.place;
  const shown = useContext(ViewActiveContext);
  const on = active && shown;
  useLayoutEffect(() => {
    latest.current = onEscape;
  });
  // Layout-Effekt: die Ebene steht, bevor die nächste Taste ankommt (Menü öffnen und sofort Esc)
  useLayoutEffect(() => {
    if (!on) return;
    const state = escapeState();
    const layer: EscapeLayer = { id: state.nextId++, onEscape: () => latest.current(), passive, place };
    state.layers.push(layer);
    return () => {
      const i = state.layers.indexOf(layer);
      if (i >= 0) state.layers.splice(i, 1);
    };
  }, [on, passive, place]);
}

// ── Gesten außerhalb des DragContext (Zeitbereich-Kante) ──

interface GestureLockState {
  count: number;
}

/** Zahl der laufenden Gesten mit Tastensperre, ein Stand je Seite (wie der Esc-Stapel). */
function gestureLockState(): GestureLockState {
  const g = globalThis as unknown as { __appGestureKeyLock?: GestureLockState };
  if (!g.__appGestureKeyLock) g.__appGestureKeyLock = { count: 0 };
  return g.__appGestureKeyLock;
}

/** Läuft eine Geste mit Tastensperre (useGestureKeyLock)? Dann wirkt nur Esc. */
function gestureKeyLocked(): boolean {
  return gestureLockState().count > 0;
}

/**
 * Solange `active`, läuft eine Geste, die der DragContext nicht kennt (Kante eines Zeitbereichs ziehen): Esc bricht sie ab
 * (oberste Esc-Ebene, `onCancel`), alle anderen Kürzel ruhen und werden verschluckt – wie bei einem Kasterl-Drag (isDragBusy).
 * Sonst blätterten ← / → den Kalender unter der festgehaltenen Linie, und Esc höbe die Auswahl auf, statt abzubrechen.
 */
export function useGestureKeyLock(active: boolean, onCancel: () => void): void {
  useEscapeLayer(active, onCancel);
  useLayoutEffect(() => {
    if (!active) return;
    const state = gestureLockState();
    state.count += 1;
    return () => {
      state.count = Math.max(0, state.count - 1);
    };
  }, [active]);
}

// ── Menü-Tastatur (WAI-ARIA menu) ──

function menuItems(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]')].filter((el) => el.getAttribute('aria-disabled') !== 'true');
}

function asElement(node: unknown): HTMLElement | null {
  return node && typeof (node as HTMLElement).querySelectorAll === 'function' ? (node as HTMLElement) : null;
}

/**
 * Menü per Tastatur: beim Öffnen Fokus auf den ersten Eintrag, ↑/↓ (mit Umlauf), Pos1/Ende wechseln; beim Schließen kehrt der
 * Fokus zum Auslöser zurück (`returnTo`, sonst das vorher fokussierte Element) – außer das Menü hat selbst woanders hin
 * navigiert (dann liegt der Fokus nicht mehr im Menü bzw. auf body einer anderen Seite; `skipReturn` liefert true).
 */
export function useMenuKeyboard(open: boolean, menuRef: RefObject<unknown>, opts: { returnTo?: RefObject<unknown>; skipReturn?: () => boolean; focusFirst?: boolean } = {}): void {
  const optsRef = useRef(opts);
  useLayoutEffect(() => {
    optsRef.current = opts;
  });
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const before = document.activeElement as HTMLElement | null;
    // Herkunft beim Öffnen (Klick oder Enter) – die Rückgabe erbt sie, nicht die Tasten im Menü
    const openedBy = focusOrigin().lastInput;
    // nach dem Zeichnen des Modals: RN-Webs Modal hängt seinen Inhalt erst im Commit ein. r14-mt (E26): a menu a finger's hold
    // opened keeps no focus – RN-Web's modal puts it on its first focusable node (a row, or the rows' scroll area of a cut menu), and
    // Chrome rings a script's focus when no click came before (a hold is none): noise without keys; ↓ and ↑ still begin at the
    // first or last row
    // (the modal pulls the focus back in whenever something outside takes it – the calendar after its landing – so every focus
    // that reaches the menu before a key is let go again)
    const quiet = optsRef.current.focusFirst === false;
    let keyed = false;
    let raf2 = 0;
    const unfocus = () => {
      const menu = asElement(menuRef.current);
      const active = document.activeElement as HTMLElement | null;
      if (!keyed && menu && active && menu.contains(active)) active.blur();
    };
    const raf = requestAnimationFrame(() => {
      const menu = asElement(menuRef.current);
      if (!menu) return;
      if (!quiet) {
        menuItems(menu)[0]?.focus();
        return;
      }
      unfocus();
    });
    const onFocusIn = () => {
      cancelAnimationFrame(raf2);
      raf2 = requestAnimationFrame(unfocus);
    };
    if (quiet) document.addEventListener('focusin', onFocusIn, true);
    const onKey = (e: KeyboardEvent) => {
      keyed = true;
      const menu = asElement(menuRef.current);
      if (!menu) return;
      // the focus is in another open menu (a submenu, ContextMenu): its own keyboard moves there
      const focusedMenu = (document.activeElement as HTMLElement | null)?.closest?.('[role="menu"]');
      if (focusedMenu && focusedMenu !== menu) return;
      const items = menuItems(menu);
      if (!items.length) return;
      const i = items.indexOf(document.activeElement as HTMLElement);
      let next = -1;
      if (e.key === 'ArrowDown') next = i < 0 ? 0 : (i + 1) % items.length;
      else if (e.key === 'ArrowUp') next = i < 0 ? items.length - 1 : (i - 1 + items.length) % items.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      if (next < 0) return;
      e.preventDefault();
      e.stopPropagation();
      items[next].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(raf2);
      document.removeEventListener('focusin', onFocusIn, true);
      window.removeEventListener('keydown', onKey, true);
      if (optsRef.current.skipReturn?.()) return;
      let target = asElement(optsRef.current.returnTo?.current) ?? before;
      // an item's node remounted while the menu was open (the calendar rebuilds the block whose title field the right click hit,
      // P10-B11): back to the element of that item that stands now
      if (target && !target.isConnected && target.dataset?.itemid) target = visibleItemElement(target.dataset.itemid);
      // erst nach dem Abbau des Menüs (der Fokus im entfernten Modal fiele sonst auf body)
      requestAnimationFrame(() => {
        if (target && target.isConnected && (document.activeElement === document.body || document.activeElement === null)) returnFocus(target, openedBy);
      });
    };
  }, [open, menuRef]);
}

/** Strg/Cmd+Y ohne Shift/Alt: Wiederholen wie unter Windows üblich (Office, Browser, Notion). */
function isRedoY(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'y';
}

/** Fokussiertes Steuerelement: RN-Web feuert es selbst per Leertaste/Enter — die Kürzel dürfen nicht dazwischenfunken. */
function isFocusedControl(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return false;
  if (el.dataset?.itemid) return false; // per Tab fokussiertes Kasterl: Kürzel gelten weiter
  return el.getAttribute('role') === 'button' || el.tabIndex >= 0;
}

/** Id des per Tab oder Klick fokussierten Kasterls. */
function focusedItemId(): Id | undefined {
  return (document.activeElement as HTMLElement | null)?.dataset?.itemid || undefined;
}

/** Ziel der Kürzel: fokussiertes Kasterl, sonst das ausgewählte Element. */
function targetItemId(s: AppState): Id | undefined {
  const id = focusedItemId() ?? s.selectedItemId;
  return id && s.items[id] ? id : undefined;
}

// ── Kalender (KAL-07) ──

/** Nachbarseite der Kalender-Spur: montiert, aber nicht zu sehen (Calendar.tsx, data-calpage="near"). */
function inNearCalendarPage(el: Element): boolean {
  return !!el.closest('[data-calpage="near"]');
}

/** Die Id, wenn ihr Block bzw. Ablage-Chip in der sichtbaren Kalenderseite steht – sonst undefined. */
function shownCalendarItem(s: AppState, id: Id | undefined): Id | undefined {
  if (!id || !s.items[id]) return undefined;
  const sel = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
  for (const el of document.querySelectorAll(`[data-itemid="${sel}"]`)) if (!inHiddenScene(el) && !inNearCalendarPage(el)) return id;
  return undefined;
}

/** Ziel von Enter und Entf im Kalender: fokussierter Block, sonst die Auswahl – je nur, wenn er zu sehen ist. */
function calendarTargetItemId(s: AppState): Id | undefined {
  return shownCalendarItem(s, focusedItemId()) ?? shownCalendarItem(s, s.selectedItemId);
}

/** The item of the calendar's detail card that holds the focus (r13-u2; its mark carries the item's id), else undefined. */
function focusedDetailCardItem(): Id | undefined {
  const card = (document.activeElement as HTMLElement | null)?.closest?.('[data-detailcard]');
  return card?.getAttribute('data-detailcard') || undefined;
}

/** The block of `id` on the visible calendar page (not the near pages, not the detail card's own marks). */
function shownCalendarBlock(id: Id): HTMLElement | null {
  const sel = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-itemid="${sel}"]`)) if (!inHiddenScene(el) && !inNearCalendarPage(el) && !el.closest('[data-detailcard]')) return el;
  return null;
}

/**
 * r13-w5 (W5 requirement 5): the routine day the calendar's keys act on – the focused one (its block or its card), else (`withCard`)
 * the one whose card is open; only while its block stands on the visible page. A routine day is no stored item: the item paths
 * never see it.
 */
function calendarRoutineDay(s: AppState, withCard: boolean): RoutineDayItem | undefined {
  const id = focusedItemId() ?? focusedDetailCardItem() ?? (withCard ? useRoutineCard.getState().id : undefined);
  if (!id || s.items[id]) return undefined;
  const day = routineDayOf(s, id);
  return day && shownCalendarBlock(id) ? day : undefined;
}

// Herkunft des Fokus: :focus-visible taugt dafür nicht – Chrome schaltet es schon beim keydown um, bevor ein Hörer das
// Ereignis sieht (gemessen: nach einem Mausklick auf „Woche vor“ false, im Capture-Hörer der Pfeiltaste schon true). Deshalb
// merkt sich ein Hörer die letzte Eingabeart (Zeiger oder Taste); ein Fokuswechsel direkt nach einem Zeiger-Druck gilt als
// „nur angeklickt“. Gibt ein Menü oder Dialog den Fokus an seinen Auslöser zurück (returnFocus), erbt die Rückgabe die Herkunft
// vom Öffnen – Tasten im Menü und das schließende Esc zählen nicht.

interface FocusOrigin {
  /** Letzte Eingabe vor dem jüngsten Fokuswechsel. */
  lastInput: 'pointer' | 'key' | undefined;
  /** Element, das seinen Fokus von einem Zeiger-Druck hat (null: per Tastatur oder Skript ohne vorigen Klick). */
  pointerFocused: EventTarget | null;
  installed: boolean;
  /** A pointer press or a key (not a lone modifier) has come since the page loaded (userHasActed). */
  acted: boolean;
  /** A key (not a lone modifier) has come since the page loaded – a keyboard is there (keyboardSeen). */
  keyed: boolean;
  /** The last input was Tab or an arrow key: what takes the focus now was reached by the keyboard (the stronger ring, R14-MA1-G2). */
  moved?: boolean;
}

/** Ein Stand je Seite, auch über Fast Refresh hinweg (wie der Esc-Stapel). */
function focusOrigin(): FocusOrigin {
  const g = globalThis as unknown as { __appFocusOrigin?: FocusOrigin };
  if (!g.__appFocusOrigin) g.__appFocusOrigin = { lastInput: undefined, pointerFocused: null, installed: false, acted: false, keyed: false };
  return g.__appFocusOrigin;
}

function installFocusOriginListener(): void {
  const state = focusOrigin();
  if (state.installed || typeof window === 'undefined') return;
  state.installed = true;
  const pointer = () => {
    state.lastInput = 'pointer';
    state.acted = true;
    state.moved = false;
  };
  // Capture am window: vor jedem PressResponder (der mitten im Druck fokussiert) und auch bei gestopptem Ereignis
  window.addEventListener('pointerdown', pointer, { capture: true, passive: true });
  window.addEventListener('mousedown', pointer, { capture: true, passive: true });
  window.addEventListener('touchstart', pointer, { capture: true, passive: true });
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      // Reine Umschalttasten wechseln den Fokus nie. Esc auch nicht: Esc bewegt den Fokus nie selbst, nur das Skript der Ebene,
      // die es schließt – ein mit der Maus geöffnetes Menü gibt ihn dann als „angeklickt“ an den Auslöser zurück (sonst gälte
      // der Avatar als per Tastatur fokussiert und ← / → / Entf ruhten, bis woanders geklickt wird). Wer im Menü Pfeile oder
      // Tab benutzt hat, steht schon auf „Taste“.
      if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Meta') {
        state.acted = true;
        state.keyed = true;
        state.moved = e.key === 'Tab' || e.key.startsWith('Arrow');
      }
      if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Meta' && e.key !== 'Escape') state.lastInput = 'key';
    },
    true,
  );
  window.addEventListener(
    'focusin',
    (e: FocusEvent) => {
      state.pointerFocused = state.lastInput === 'pointer' ? e.target : null;
      // Sammelrunde Los 1.0.2-D (R14-MA1-G2): a chosen element's ring is stronger only where Tab or an arrow brought the focus to it
      // – Enter or Esc in its title hands the focus back and the ring stays as it was (src/app/_layout.tsx)
      if (e.target instanceof HTMLElement && e.target.dataset.itemid !== undefined) e.target.toggleAttribute('data-keyfocus', state.moved === true);
    },
    true,
  );
}

/** Letzte Eingabeart (Zeiger oder Taste) – eine Ebene merkt sie sich beim Öffnen für die spätere Fokus-Rückgabe. */
export function currentInputOrigin(): 'pointer' | 'key' | undefined {
  return focusOrigin().lastInput;
}

/**
 * The user has pressed a pointer or a key since the page loaded (Sammel-Nachbesserung Los B, P07N-B4): from then on a new board
 * layout comes from something the user did – it glides even before the first scroll; before it only loading and measuring
 * change the layout, and those stand at once (the board's start phase).
 */
export function userHasActed(): boolean {
  return focusOrigin().acted;
}

/**
 * A key has been pressed since the page loaded (r13-g10, R13-K5-D10): at a touch screen without a fine pointer the keyboard
 * shortcuts are offered only once a keyboard has shown itself (an iPad with its keyboard; a phone without one never).
 */
export function keyboardSeen(): boolean {
  installFocusOriginListener();
  return focusOrigin().keyed;
}

/**
 * Fokus an den Auslöser zurückgeben – mit der Herkunft, mit der die Ebene geöffnet wurde (Prüfung 11c): mit der Maus geöffnet
 * gilt der Auslöser danach als „angeklickt“, auch wenn im Menü oder Dialog Tasten gedrückt wurden (dort ruhen die
 * Kalender-Tasten ohnehin); per Tastatur geöffnet gehören die Pfeile danach dem Auslöser.
 */
export function returnFocus(target: HTMLElement, openedBy: 'pointer' | 'key' | undefined): void {
  if (openedBy) focusOrigin().lastInput = openedBy;
  target.focus();
}

/** Steuerelement, das seinen Fokus per Tastatur (Tab) bekam; ein nur angeklicktes zählt nicht (Kopfkommentar). */
function isKeyboardFocusedControl(): boolean {
  if (!isFocusedControl()) return false;
  return document.activeElement !== focusOrigin().pointerFocused;
}

/** Ein Menü, Dialog oder Popover liegt darüber (Esc-Ebene offen oder der Fokus steckt darin): Kalender-Tasten ruhen. */
function layerAbove(): boolean {
  if (escapeLayerDepth() > 0) return true;
  return focusInLayer();
}

/** The focus lies in a menu, dialog or popover. */
function focusInLayer(): boolean {
  const el = document.activeElement as HTMLElement | null;
  // the calendar's detail card (r13-u2) is no layer above: it shows the selection the keys act on
  return !!el?.closest?.('[role="dialog"]:not([data-detailcard]), [aria-modal="true"], [role="alertdialog"], [role="menu"], [role="listbox"]');
}

/** r14-gl9: a menu, dialog or popover lies over a chosen place (its own layer – the board's chosen area – does not count). */
function layerAbovePlace(): boolean {
  return escapeDepthAbovePlace() > 0 || focusInLayer();
}

/**
 * Open the item's details (Enter in the calendar): select it with the address (the details route on the phone) and lift „nur
 * Griffe“ (touch, first tap on a time block) – otherwise the panel would stay closed.
 */
function openDetails(s: AppState, id: Id): void {
  useHandlesOnly.getState().set(undefined);
  s.selectSynced(id);
}

/**
 * Nach einem Schritt das Kasterl wieder fokussieren: beim Wochenwechsel montiert es in einer anderen Zeile neu und verlöre
 * sonst den Fokus(ring); der Fokus scrollt die Zeile zugleich in den sichtbaren Bereich.
 */
function refocus(id: Id): void {
  refocusOr(id, undefined);
}

/**
 * Liegt das Element in einer verborgenen Reiter-Szene (src/app/(tabs)/_layout.tsx: data-tabscene="hidden")? Board und
 * Kalender bleiben beide montiert und tragen dieselben data-itemid – Suchen gelten nur der sichtbaren Szene.
 */
export function inHiddenScene(el: Element): boolean {
  return !!el.closest('[data-tabscene="hidden"]');
}

/** Kasterl bzw. Block eines Elements in der sichtbaren Ansicht (auch für Fokus-Rückgabe in Inspector, Titel, Spalten). */
export function visibleItemElement(id: Id): HTMLElement | null {
  const sel = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-itemid="${sel}"]`)) if (!inHiddenScene(el)) return el;
  return null;
}

function itemElement(id: Id): HTMLElement | null {
  return visibleItemElement(id);
}

/**
 * Nächstes Kasterl in Dokumentreihenfolge (sonst das vorige) als Fokus-Ersatz, falls das Ziel gleich verschwindet.
 * `otherColumn`: nur eines aus einer anderen Spalte (beim Ausblenden verschwindet die ganze Spalte).
 */
function neighbourItemId(id: Id, otherColumn = false): Id | undefined {
  const all = [...document.querySelectorAll<HTMLElement>('[data-itemid]')].filter((el) => !inHiddenScene(el) && !inNearCalendarPage(el));
  const i = all.findIndex((el) => el.dataset.itemid === id);
  if (i < 0) return undefined;
  const column = otherColumn ? useAppStore.getState().items[id]?.columnId : undefined;
  const usable = (el: HTMLElement) => {
    const other = el.dataset.itemid;
    if (!other || other === id) return false;
    return !column || useAppStore.getState().items[other]?.columnId !== column;
  };
  return (all.slice(i + 1).find(usable) ?? all.slice(0, i).reverse().find(usable))?.dataset.itemid;
}

/**
 * Before an item goes by its details' bin (r12fs/fs8 Anf. 2, after the question): remember its neighbour in the visible view, as
 * Entf does; the returned function, called once the deletion ran, puts the focus on the neighbour's card or block. Nothing when
 * the item has no card in the visible view (the pinboard, a route over a board that shows another week).
 */
export function focusNeighbourAfterDelete(id: Id): () => void {
  const fallback = neighbourItemId(id);
  return () => {
    if (fallback) refocusOr(fallback, undefined);
  };
}

/** Wie refocus, aber mit Ersatz, wenn das Kasterl nach dem Schritt nicht mehr montiert ist. */
function refocusOr(id: Id, fallback: Id | undefined): void {
  requestAnimationFrame(() => {
    const el = itemElement(id) ?? (fallback ? itemElement(fallback) : null);
    if (el && document.activeElement !== el) el.focus();
  });
}

/**
 * Before a keyboard step on a control inside an item (Space or Enter on the card's checkbox, r12s/p04 P04-B4): remember the
 * neighbour as the D key does; the returned function, called after the step, gives the focus back if it fell to the page –
 * with „Erledigte ausblenden“ the card and its checkbox are gone – to the card, or else to the neighbour. A pointer press does
 * nothing here (focus moved by script after a click would arm the card keys on a card nobody chose).
 */
export function keepItemFocus(id: Id): () => void {
  if (currentInputOrigin() !== 'key') return () => {};
  const fallback = neighbourItemId(id);
  return () =>
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      const el = itemElement(id) ?? (fallback ? itemElement(fallback) : null);
      el?.focus();
    });
}

/** Führt `run` aus, sobald kein Zeiger-Drag mehr landet oder zurückfedert; nach `timeoutMs` ohne Ruhe entfällt es. */
function whenDragIdle(phase: SharedValue<number>, run: () => void, timeoutMs = 1500): void {
  const start = performance.now();
  const tick = () => {
    if (!isDragBusy(phase.value)) run();
    else if (performance.now() - start < timeoutMs) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function useKeyboardShortcuts(): void {
  const d = useDragShared();
  // Der Tastatur-Drag gehört zum Board (Route „/“); Kalender, Einstellungen und Inspector-Route heben nichts
  const pathname = usePathname();
  const view = viewOfPath(pathname);
  const onBoard = view === 'board';
  // Löschen per Taste nur dort, wo das Element zu sehen ist (nie aus Einstellungen, Pinnwand oder einem Eingabefeld heraus)
  const onCalendar = view === 'calendar';
  const onTimeView = onBoard || onCalendar;
  // r14-tp2 (Paket TP2 requirement 2): the day plan's details close with Esc like the board's (its other keys come with TP9)
  const ownsDetails = onTimeView || view === 'dayplan';
  // Board verlassen (Kalender, Einstellungen, Inspector-Route): ein laufendes Heben endet mit dem Ursprung
  useEffect(() => {
    const s = useAppStore.getState();
    if (!onBoard && s.keyboardLift) s.cancelKeyboardLift();
  }, [onBoard]);
  // r13-kd6a: leaving the calendar ends a tray chip's lift by the keyboard (back to its place)
  useEffect(() => {
    if (!onCalendar && trayKeyboardLifted()) cancelTrayChip();
  }, [onCalendar]);
  // Details als Vollbild-Route (Handy, Tablet hoch): Esc schließt sie, wenn nichts darüber offen war (Felder, Popover und
  // Menüs behandeln ihr Esc vorher selbst und stoppen es); ebenso das Dokument als Vollbild-Route (r12c/p15b Anf. 5: das erste
  // Esc beendet im Editor das Schreiben, erst das nächste schließt die Route)
  const onItemRoute = pathname.startsWith('/item/') || pathname.startsWith('/doc/') || pathname.startsWith('/image/');
  useEffect(() => {
    // Zeitstempel des letzten Kalender-Schritts per Taste (Takt gehaltener Pfeile, acceptStepKey)
    let lastStepAt: number | undefined;
    const onKey = (e: KeyboardEvent) => {
      if (isEditable(e.target) || typesIntoTrigger(e)) return;
      const s = useAppStore.getState();
      const lift = s.keyboardLift;
      /** Kürzel behandelt: kein Browser-Standard (Scrollen, Klick) und kein Druck im PressResponder des Kasterls. */
      const consume = () => {
        e.preventDefault();
        e.stopPropagation();
      };

      // Kante eines Zeitbereichs wird gezogen (useGestureKeyLock): Esc bricht über ihre Esc-Ebene ab und kommt hier nicht an,
      // jedes andere Kürzel ruht verschluckt – kein Blättern, kein Löschen, kein Rückgängig mitten im Zug (Browser-Tasten wie
      // F5 bleiben frei)
      if (gestureKeyLocked()) {
        if (e.key !== 'Escape' && (calendarKeyboardCommand(e, 'week') || isRedoY(e) || keyboardCommand(e, !!lift))) consume();
        return;
      }

      // r13-kd6a (KD6a requirement 3): a tray chip lifted by the keyboard – like the board's lift: ↑/← and ↓/→ one place in its
      // group, Space or Enter put it down, Esc (its own layer, Calendar TrayKeyEscape) and Strg/Cmd+Z/Y cancel; the calendar's and
      // the item keys rest meanwhile (no paging, no deleting under the lifted chip)
      const trayLifted = onCalendar ? trayKeyboardLifted() : undefined;
      if (trayLifted) {
        const k = isRedoY(e) ? ({ kind: 'redo' } as const) : keyboardCommand(e, true);
        if (k?.kind === 'escape' || k?.kind === 'undo' || k?.kind === 'redo') {
          consume();
          cancelTrayChip();
          return;
        }
        if (k?.kind === 'swallow') {
          consume();
          return;
        }
        if (k?.kind === 'drop') {
          consume();
          dropTrayChip();
          refocus(trayLifted);
          return;
        }
        if (k?.kind === 'liftMove') {
          consume();
          if (k.dir === 'up' || k.dir === 'left') moveTrayChip(-1);
          else if (k.dir === 'down' || k.dir === 'right') moveTrayChip(1);
          return;
        }
        if (calendarKeyboardCommand(e, 'week') || keyboardCommand(e, false)) consume();
        return;
      }

      // r14-gl9 (GL9 requirement 1, GPV2): a chosen place – the calendar's ring, the board's chosen area – takes the keys before the
      // calendar's and the item's: a typed character creates there (the kind of its preselected button, the board a task) and
      // begins the title, capitals, digits and T too; the next ones wait in the typed keys for the field. Enter creates there with
      // the title marked, Space does nothing; Esc, the arrows and the Strg/Cmd/Alt combinations stay commands (spotKey; the table
      // in docs/nachweise/runde14/r14-gl9). Without a place every key is what it was.
      if (onTimeView && !lift) {
        const scope = onCalendar ? 'calendar' : 'board';
        const spot = spotKey(typedKeyOf(e));
        const kind = spot ? chosenSpotKind(scope) : undefined;
        if (spot && kind && !isDragBusy(d.phase.value) && !layerAbovePlace() && !isKeyboardFocusedControl()) {
          consume();
          if (spot === 'swallow' || e.repeat) return;
          // held first: the new field may take the focus while the item is created
          if (spot === 'type') holdTypedKeys(e.key);
          createAtSpot(scope, kind);
          return;
        }
      }

      // Kalender: Blättern, Heute, Ansicht (KAL-07). Die Tasten überschneiden sich nicht mit keyboardCommand (Pfeile ohne
      // Strg/Cmd+Shift, T und Ziffern sind dort frei); ein Tastatur-Heben gibt es hier nicht (es endet beim Verlassen des Boards).
      const calMode = onCalendar && !lift ? calendarCommandMode() : undefined;
      const calCmd = calMode ? calendarKeyboardCommand(e, calMode) : undefined;
      if (calCmd) {
        // mitten im Ziehen blättert nur das Rand-Verweilen: der Pfeil verschiebt nicht die Seite unter dem Geist
        if (isDragBusy(d.phase.value)) {
          consume();
          return;
        }
        if (layerAbove() || isKeyboardFocusedControl()) return;
        // gehaltener Pfeil: höchstens ein Schritt je CALENDAR_REPEAT_MS, die Wiederholungen dazwischen verschluckt
        if (calCmd.kind === 'step' && !acceptStepKey(e.repeat, lastStepAt, e.timeStamp)) {
          consume();
          return;
        }
        if (emitCalendarCommand(calCmd)) {
          consume();
          if (calCmd.kind === 'step') lastStepAt = e.timeStamp;
        }
        return;
      }

      // Strg/Cmd+Y = Wiederholen (Windows-Standard, D18) – neben Strg/Cmd+Shift+Z aus keyboardCommand
      const cmd = isRedoY(e) ? ({ kind: 'redo' } as const) : keyboardCommand(e, !!lift);
      if (!cmd) return;

      // Zeiger-Drag läuft oder federt (Board, Handy, Kalender): nur Esc, alles andere verschlucken (Kopfkommentar).
      // Undo/Redo während der Lande- bzw. Rückfeder geht nicht verloren, sondern läuft nach ihrem Ende – dann ist der
      // Drop geschrieben und das Undo trifft ihn, nicht die Aktion davor. Mitten im Ziehen bleibt es verschluckt.
      if (cmd.kind !== 'escape' && isDragBusy(d.phase.value)) {
        consume();
        if ((cmd.kind === 'undo' || cmd.kind === 'redo') && !isDragActive(d.phase.value)) {
          const kind = cmd.kind;
          whenDragIdle(d.phase, () => {
            const st = useAppStore.getState();
            if (st.keyboardLift) return;
            void (kind === 'redo' ? st.redo() : st.undo());
          });
        }
        return;
      }

      // Undo und Esc wirken auch auf fokussierten Steuerelementen
      if (cmd.kind === 'undo' || cmd.kind === 'redo') {
        e.preventDefault();
        if (lift) {
          s.cancelKeyboardLift(); // erst das Heben beenden, nichts zurücknehmen
          return;
        }
        // Fokus bleibt beim Kasterl: es montiert beim Zurücknehmen oft in einer anderen Zeile neu (sonst Fokus auf body)
        const focused = focusedItemId();
        const done = cmd.kind === 'redo' ? s.redo() : s.undo();
        if (focused) void Promise.resolve(done).then(() => refocusOr(focused, undefined));
        return;
      }
      if (cmd.kind === 'escape') {
        if (lift) {
          e.preventDefault();
          s.cancelKeyboardLift();
          refocus(lift.itemId);
          return;
        }
        // laufender Maus-/Finger-Drag: Abbruch (der aktive Controller räumt im nächsten Frame auf)
        const phase = d.phase.value;
        if (isDragActive(phase)) {
          d.cancelRequested.value = 1;
          e.preventDefault();
          return;
        }
        if (phase === PHASE_PRESSING) d.cancelRequested.value = 1; // gedrückt, noch nicht gehoben: kein Lift mehr
        if (e.defaultPrevented) return; // schon von einer Ebene darüber behandelt
        if (onItemRoute) {
          // Details-Route: wie der Schließen-Knopf (zurück zur Herkunft; ohne Verlauf aufs Board)
          e.preventDefault();
          if (router.canGoBack()) router.back();
          else router.replace(VIEW_PATH.board);
          return;
        }
        // r13-u12 (U12 requirement 5): on the board first the multiple choice goes, then the mode „Auswählen“ ends
        if (onBoard && escapeBoardSelection()) {
          e.preventDefault();
          return;
        }
        // Auswahl nur dort aufheben, wo sie zu sehen ist (Board, Kalender, Tagesplan) – nie unsichtbar aus Einstellungen oder Pinnwand
        if (ownsDetails && s.selectedItemId) {
          s.selectSynced(undefined); // auch der URL-Parameter ?item= wird geleert
          e.preventDefault();
        }
        return;
      }
      // Kalender: Entf fragt nach dem sichtbaren Block (fokussiert, sonst ausgewählt) – auch wenn ein Knopf nur vom Mausklick den
      // Fokus hat (r13-u4, U-E9: dieselbe Rückfrage wie der Mülleimer, am Block; ein zweites Entf bestätigt, danach Toast mit
      // Rückgängig). Die Rücktaste trifft wie am Board nur den fokussierten Block oder die fokussierte Detailkarte: nach einem Klick
      // daneben fragt sie nie nach der bloßen Auswahl (Review Runde 7)
      if (onCalendar && cmd.kind === 'delete') {
        if (layerAbove() || isKeyboardFocusedControl()) return;
        // r13-w5: Entf on a routine day asks its three ways (Rücktaste only on the focused one, like a block)
        const routine = calendarRoutineDay(s, e.key === 'Delete');
        if (routine) {
          consume();
          if (e.repeat) return;
          const block = shownCalendarBlock(routine.id);
          const r = block?.getBoundingClientRect();
          const active = document.activeElement as HTMLElement | null;
          askRoutineDelete(routine.routineDay, { rect: r ? { x: r.left, y: r.top, width: r.width, height: r.height } : undefined, el: active && active !== document.body ? active : block }, true);
          return;
        }
        const id = e.key === 'Delete' ? calendarTargetItemId(s) : (shownCalendarItem(s, focusedItemId()) ?? shownCalendarItem(s, focusedDetailCardItem()));
        if (!id) return;
        consume();
        // gehaltene Taste: sie wirkt einmal (die Rückfrage öffnet beim ersten Druck, die Wiederholungen verschluckt)
        if (e.repeat) return;
        const active = document.activeElement as HTMLElement | null;
        const back = active && active !== document.body && (active.dataset?.itemid === id || active.closest('[data-detailcard]')) ? active : undefined;
        askItemDeleteByKey(id, shownCalendarBlock(id), back);
        return;
      }
      // r13-g10 (R13-G12-B2): N and Umschalt+N also while a button holds the focus only from a click or tap (the pair's button
      // after its press, as the calendar and Entf above) – a letter never collides with the control's own Space/Enter; a control
      // reached by Tab keeps its keys
      const createByPointerFocus = (cmd.kind === 'create' || cmd.kind === 'createEvent') && !isKeyboardFocusedControl();
      if (isFocusedControl() && !createByPointerFocus) return;

      // r13-w5 (W5 requirement 5): D switches a routine day (never a future one), Enter opens its card, I the week's details
      if (onCalendar && (cmd.kind === 'done' || cmd.kind === 'open' || cmd.kind === 'details') && !layerAbove()) {
        const routine = calendarRoutineDay(s, true);
        if (routine) {
          consume();
          if (e.repeat) return;
          if (cmd.kind === 'done') toggleRoutineDay(routine.routineDay);
          else if (cmd.kind === 'open') openRoutineCard(routine.id);
          else openRoutineDetails(routine.routineDay);
          return;
        }
      }

      switch (cmd.kind) {
        case 'swallow':
          consume(); // gehaltene Leertaste/Enter: weder ablegen noch heben noch scrollen
          return;
        case 'drop':
          if (!lift) return;
          consume();
          void s.dropKeyboardLift();
          refocus(lift.itemId);
          return;
        case 'liftMove':
          if (!lift) return;
          consume(); // Pfeile scrollen während des Hebens nie die Seite
          if (s.moveKeyboardLift(cmd.dir)) refocus(lift.itemId);
          return;
        case 'delete': {
          // r13-u12 (U12 requirement 5): on the board with a multiple choice Entf and Rücktaste ask once for all chosen cards
          // („3 Elemente löschen?“ at the focused card, else at the bar); a second Entf confirms
          const chosen = useBoardSelection.getState().chosen;
          if (onBoard && chosen.length > 0 && !layerAbove()) {
            consume();
            if (e.repeat) return;
            const focused = focusedItemId();
            const el = (focused && chosen.includes(focused) ? itemElement(focused) : null) ?? document.querySelector<HTMLElement>('[data-tabscene="active"] [data-selectionaction="delete"]');
            const r = el?.getBoundingClientRect();
            useItemDeleteAsk.getState().open(chosen[chosen.length - 1], r ? { x: r.left, y: r.top, width: r.width, height: r.height } : undefined, el, undefined, { byKey: true, many: chosen });
            return;
          }
          // nur das fokussierte Kasterl, nie die bloße Auswahl: ein Klick ins Leere (Fokus auf body) und Rücktaste fragte
          // sonst nach dem ausgewählten Element – auch wenn es gerade gar nicht zu sehen war. r13-u4 (U-E9): Entf und Rücktaste
          // fragen wie der Mülleimer, am Kasterl; ein zweites Entf bestätigt (Toast „Element gelöscht“ mit Rückgängig, der Fokus
          // geht zum Nachbarn); im offenen Titel entscheidet der Zustand (InlineTitle, core/layout/titlePress)
          const id = focusedItemId();
          if (!onTimeView || !id || !s.items[id]) return;
          consume();
          if (e.repeat) return; // gehaltene Taste: sie wirkt einmal
          const el = itemElement(id);
          askItemDeleteByKey(id, el, el);
          return;
        }
        case 'create':
        case 'createEvent': {
          // N (r12c/p18 Anf. 3b): a new item in the board's or the calendar's own way; the item chosen (focused card, else the selection)
          // says where – nothing in the other views (the library has its own N). r13-g11 (G11-E6): Umschalt+N the same way, as an
          // appointment (the calendar is told the kind and creates as before until its own package)
          if (!onTimeView || layerAbove()) return;
          const anchor = onCalendar ? calendarTargetItemId(s) : targetItemId(s);
          if (emitCreateCommand(onCalendar ? 'calendar' : 'board', anchor, cmd.kind === 'createEvent' ? 'event' : 'task')) consume();
          return;
        }
        case 'open': {
          // calendar: open the details of the visible block (focused, else selected) – also after the first touch tap, which
          // shows only the handles
          if (onCalendar) {
            if (layerAbove()) return;
            const id = calendarTargetItemId(s);
            if (!id) return;
            consume();
            // gehaltenes Enter öffnet nicht erneut (am Handy schöbe jede Wiederholung dieselbe Details-Route nach)
            if (!e.repeat) openDetails(s, id);
            return;
          }
          // Enter auf einem per Tab fokussierten Kasterl wählt es aus (öffnet am Desktop den Inspector)
          const id = focusedItemId();
          if (id && s.items[id]) {
            consume();
            // r13-u12: like a plain click it chooses one again
            if (onBoard) useBoardSelection.getState().clear();
            if (!e.repeat) s.selectSynced(id);
          }
          return;
        }
        case 'details': {
          // I (r13-u2, U-E7): the details panel for the chosen item – in the calendar the visible block (focused, else the one of
          // the detail card), on the board the focused card, else the selection (its panel is open with it anyway)
          if (!onTimeView || layerAbove()) return;
          const id = onCalendar ? calendarTargetItemId(s) : targetItemId(s);
          if (!id) return;
          consume();
          if (onCalendar) openCalendarDetails(id);
          else if (s.selectedItemId !== id) s.selectSynced(id);
          return;
        }
        default:
          break;
      }

      // Kalender: D, H und Strg/Cmd+⇧+Pfeil wie Entf nur auf einen sichtbaren Block – nach → läge der eben angeklickte auf der
      // Nachbarseite (montiert, aber nicht zu sehen); ohne sichtbaren Block bleibt die Taste unbehandelt
      const id = onCalendar ? calendarTargetItemId(s) : targetItemId(s);
      if (!id) return;
      switch (cmd.kind) {
        case 'lift': {
          // r13-kd6a (KD6a requirement 3): in the calendar Space lifts the focused tray chip to sort it in its group (its pack in
          // data-traychip); anything else in the calendar is not lifted by the keyboard
          if (onCalendar) {
            const el = document.activeElement as HTMLElement | null;
            const pack = el?.dataset?.traychip;
            const chipId = el?.dataset?.itemid;
            if (pack && chipId && !layerAbove() && liftTrayChip(chipId, pack)) consume();
            return;
          }
          if (!onBoard) return;
          if (s.liftKeyboard(id)) {
            // R13-U12-B3: a lift by the keyboard lets the multiple choice go like a pull with the mouse – only this card moves
            useBoardSelection.getState().clear();
            consume();
            refocus(id);
          }
          return;
        }
        case 'nudge':
          consume();
          void s.nudgeItem(id, cmd.dir);
          refocus(id); // über die Wochengrenze montiert die Karte in einer anderen Zeile neu (applyToMemory ist synchron)
          return;
        case 'done': {
          consume();
          const fallback = neighbourItemId(id);
          // the same store action as the checkbox and the menu (r12s/p04); on an appointment it only says „Termine werden nicht
          // abgehakt“ (r13-u6); R13-U8-B6: an open task going into the folded „Done“ of a past week opens it first – the card and
          // the focus stay (a routine card with points goes by its points: the selection's subscription in Board opens it then)
          const checking = s.items[id];
          if (checking && checking.doneAt === undefined && !isEvent(checking) && !weekLocked(s, checking)) openFoldOf(s, checking);
          void s.toggleItemDone(id);
          refocusOr(id, fallback); // mit „Erledigte ausblenden“ verschwindet die Karte: Fokus zum Nachbarn
          return;
        }
        case 'advance': {
          // W (r13-u8, U8 requirement 9): one stage on – the same store action as the arrow (one undo entry, toast „Nach „Do““);
          // outside a project column it only says so quietly; a done card or an appointment has no arrow (nothing happens)
          if (!onTimeView) return;
          consume();
          const item = s.items[id];
          if (!item || !isStageSource(s.columns.find((c) => c.id === item.columnId))) {
            s.showToast(STAGE_KEY_ONLY_TOAST);
            return;
          }
          // R13-U8-B6: into the folded „Done“ of a past week – it opens first, the card and the focus stay
          if (stageControl(item, s.columns.find((c) => c.id === item.columnId))?.toDone) openFoldOf(s, item);
          void s.advanceStage(id);
          refocus(id);
          return;
        }
        case 'itemKind':
          // K (r13-u6, U-E10): task ↔ appointment for the chosen item in board and calendar – the same store action as the detail
          // card's button, the menus and the details' switch; one undo entry (to an appointment the check goes with it)
          if (!onTimeView) return;
          consume();
          void s.setItemKind(id);
          refocus(id);
          return;
        case 'weekday':
          // Alt+1…7 sets the weekday, Alt+0 removes it (r12c/p18) – ordinary store action, one undo entry
          if (!onTimeView) return;
          consume();
          void s.moveItem(id, { kind: 'day', weekday: cmd.day === 0 ? null : cmd.day });
          refocus(id);
          return;
        case 'duplicate':
          // Strg/Cmd+D into the same cell, Umschalt+D into the next week (r12c/p18): the copy's title opens marked
          if (!onTimeView) return;
          consume();
          void duplicateWithEdit(id, cmd.where, false);
          return;
        case 'hide': {
          consume();
          const fallback = neighbourItemId(id, true);
          void s.toggleHiddenColumn(s.items[id].columnId); // die letzte sichtbare Spalte sperrt der Store
          refocusOr(id, fallback);
          return;
        }
        default:
          return;
      }
    };
    // Capture-Phase (Kopfkommentar): vor dem PressResponder des fokussierten Kasterls
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [d, onBoard, onCalendar, onTimeView, ownsDetails, onItemRoute]);
}
