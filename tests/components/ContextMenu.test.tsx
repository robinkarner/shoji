// ContextMenu (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 6): the one menu hull – rows with symbol, label, hint, danger and
// rules, a title, dimmed rows without action, placement at the pointer or under a button, a submenu beside its row; a press
// closes the menu first and then acts. The keyboard and Esc are web only (useKeyboardShortcuts.web.ts, Playwright menu specs).

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { render, screen, userEvent } from '@testing-library/react-native';
import { Check, Trash2 } from 'lucide-react-native';
import { Dimensions, type StyleProp, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { MENU_ROW } from '@/ui/theme/tokens';
import { CONTEXT_MENU_WIDTH, ContextMenu, type ContextMenuEntry, contextMenuHeight, ContextMenuTitle, MENU_GROUP_HEAD_H, menuGroupHead, SUBMENU_WIDTH } from '@/ui/common/ContextMenu';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));

const onDone = jest.fn();
const onDelete = jest.fn();
const onClose = jest.fn();
const onMove = jest.fn();

const ENTRIES: ContextMenuEntry[] = [
  { Icon: Check, label: 'Erledigt', hint: 'D', onPress: onDone },
  { Icon: Check, label: 'Konto und Sync', hint: 'bald' },
  {
    Icon: Check,
    label: 'Verschieben nach …',
    ruleBefore: true,
    submenu: [
      { Icon: Check, label: 'Nächste Woche', onPress: onMove },
      { Icon: Check, label: 'Übernächste Woche', onPress: onMove },
    ],
  },
  { Icon: Trash2, label: 'Löschen', hint: 'Entf', danger: true, ruleBefore: true, onPress: onDelete },
];

function menuStyle(name: string): ViewStyle {
  // a menu hidden behind a submenu in its place (P18-B4) counts too
  const menu = screen.getAllByLabelText(name, { includeHiddenElements: true }).find((e) => e.props.accessibilityRole === 'menu');
  if (!menu) throw new Error(`no menu named ${name}`);
  return StyleSheet.flatten(menu.props.style as StyleProp<ViewStyle>);
}

describe('ContextMenu', () => {
  beforeEach(() => {
    onDone.mockClear();
    onDelete.mockClear();
    onClose.mockClear();
    onMove.mockClear();
  });

  // r14-fo (E11, Auftrag runde14-1.0.2-teil-b Paket FO requirement 2 and 7 (c)): the look `view` draws the phone's symbols (18 px) in
  // the phone's operation – also across, 844 × 390 – and 16 px from 768 × 500 on (before: by the width alone)
  it('r14-fo: look `view` – the phone`s 18-px symbols at 844 × 390 and 390 × 844, 16 px at 1180 × 820', async () => {
    const original = Dimensions.get('window');
    const sizeAt = async (width: number, height: number): Promise<number[]> => {
      Dimensions.set({ window: { width, height, scale: 3, fontScale: 1 }, screen: { width, height, scale: 3, fontScale: 1 } });
      await render(<ContextMenu open anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Ansicht" look="view" entries={[{ Icon: Check, label: 'Erledigt', onPress: onDone }]} />);
      // the symbol as react-native-svg draws it: its host view carries the size as width and height
      type Inst = { type: unknown; props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
      const svg = (i: Inst) => typeof i.type === 'string' && /svg/i.test(i.type) && typeof i.props.width === 'number' && i.props.width === i.props.height;
      const sizes = (screen as unknown as { container: Inst }).container.queryAll(svg).map((i) => i.props.width as number);
      await screen.unmount();
      return sizes;
    };
    try {
      expect(await sizeAt(844, 390)).toContain(18);
      expect(await sizeAt(390, 844)).toContain(18);
      expect(await sizeAt(1180, 820)).not.toContain(18);
      expect(await sizeAt(1180, 820)).toContain(16);
    } finally {
      Dimensions.set({ window: original, screen: original });
    }
  });

  // R14-FO-G2 (r14-fo, requirement 5): a bar's menu higher than the iPhone across leaves (844 × 390, safe area 47/47/21) stays under
  // its button, ends 8 px above the home indicator and scrolls its rows; a menu that fits renders as before (no scroll view)
  it('R14-FO-G2: 844 × 390 with its safe area – the bar`s long menu under its button, cut above the home indicator, its rows scroll', async () => {
    const original = Dimensions.get('window');
    const rows: ContextMenuEntry[] = Array.from({ length: 10 }, (_, i) => ({ Icon: Check, label: `Zeile ${i + 1}`, onPress: onDone }));
    const metrics = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 47, bottom: 21 } };
    const button = { x: 740, y: 6, width: 44, height: 44 };
    try {
      Dimensions.set({ window: { width: 844, height: 390, scale: 3, fontScale: 1 }, screen: { width: 844, height: 390, scale: 3, fontScale: 1 } });
      await render(
        <SafeAreaProvider initialMetrics={metrics}>
          <ContextMenu open anchor={{ button, gap: 6, below: true }} onClose={onClose} label="Ansicht" look="view" entries={rows} />
        </SafeAreaProvider>,
      );
      const style = menuStyle('Ansicht');
      expect(style.top).toBe(6 + 44 + 6);
      // r14-kw (R14-MF-B3, L-78; überholt: „ends 8 px above the home indicator“ to the pixel): it ends in the middle of the last row
      // that shows there – 7 of frame, six rows and half of the seventh, 7 of frame. R14-KW-B4, R14-KW-G3 (L-78): 40 to 60 % of the
      // seventh, the most the room allows, and below it only the border (1)
      const seventh = ((style.height as number) - 7 - 1) / MENU_ROW.touch - 6;
      expect(seventh).toBeGreaterThanOrEqual(0.4);
      expect(seventh).toBeLessThanOrEqual(0.6);
      expect((style.top as number) + (style.height as number)).toBeLessThanOrEqual(390 - 21 - 8);
      expect(style.left as number).toBeLessThanOrEqual(844 - 47 - 8 - (style.width as number));
      expect(screen.container.queryAll((i) => i.type === 'RCTScrollView')).toHaveLength(1);
      expect(screen.getByLabelText('Zeile 10')).toBeOnTheScreen();
      await screen.unmount();
      // two rows fit: as before, no height of its own and no scroll view
      await render(
        <SafeAreaProvider initialMetrics={metrics}>
          <ContextMenu open anchor={{ button, gap: 6, below: true }} onClose={onClose} label="Ansicht" look="view" entries={rows.slice(0, 2)} />
        </SafeAreaProvider>,
      );
      expect(menuStyle('Ansicht').height).toBeUndefined();
      expect(screen.container.queryAll((i) => i.type === 'RCTScrollView')).toHaveLength(0);
      await screen.unmount();
    } finally {
      Dimensions.set({ window: original, screen: original });
    }
  });

  it('closed or without an anchor it draws nothing', async () => {
    await render(<ContextMenu open={false} anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Element" entries={ENTRIES} />);
    expect(screen.queryByLabelText('Element')).toBeNull();
    await render(<ContextMenu open anchor={undefined} onClose={onClose} label="Element" entries={ENTRIES} />);
    expect(screen.queryByLabelText('Element')).toBeNull();
  });

  it('draws the rows as menu items with title, hints and the danger row', async () => {
    await render(<ContextMenu open anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Element: Steuer" title={<ContextMenuTitle text="Steuer" />} titleHeight={26} entries={ENTRIES} />);
    expect(screen.getByLabelText('Element: Steuer').props.accessibilityRole).toBe('menu');
    expect(screen.getByText('Steuer')).toBeOnTheScreen();
    expect(screen.getAllByRole('menuitem').map((r) => r.props.accessibilityLabel)).toEqual(['Erledigt', 'Konto und Sync', 'Verschieben nach …', 'Löschen']);
    expect(screen.getByText('Entf')).toBeOnTheScreen();
    // touch (jest = native): rows are 44 px high (D7)
    const row = StyleSheet.flatten(screen.getByRole('menuitem', { name: 'Erledigt' }).props.style as StyleProp<ViewStyle>);
    expect(row.minHeight).toBe(MENU_ROW.touch);
  });

  it('a press closes first and then acts', async () => {
    const order: string[] = [];
    onClose.mockImplementation(() => order.push('close'));
    onDelete.mockImplementation(() => order.push('delete'));
    await render(<ContextMenu open anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Element" entries={ENTRIES} />);
    await userEvent.setup().press(screen.getByRole('menuitem', { name: 'Löschen' }));
    expect(order).toEqual(['close', 'delete']);
  });

  // r13-u13: the view menu's rows are switches – they act and the menu stays open (several columns in one go)
  it('a switch (`toggle`) acts without closing the menu and announces its state as checked', async () => {
    const onToggle = jest.fn();
    const switches: ContextMenuEntry[] = [
      { key: 'done', Icon: Check, label: 'Erledigte anzeigen', hint: '7', checked: true, toggle: true, onPress: onToggle },
      { key: 'col', Icon: Check, label: 'Sport', checked: false, toggle: true, onPress: onToggle },
    ];
    await render(<ContextMenu open anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Ansicht" entries={switches} />);
    const done = screen.getByRole('menuitem', { name: 'Erledigte anzeigen' });
    expect(done.props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('menuitem', { name: 'Sport' }).props.accessibilityState).toMatchObject({ checked: false });
    await userEvent.setup().press(done);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a row without action is dimmed and announced as disabled', async () => {
    await render(<ContextMenu open anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Konto" look="account" entries={ENTRIES} />);
    const row = screen.getByRole('menuitem', { name: 'Konto und Sync' });
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    await userEvent.setup().press(row);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('at the pointer: the menu starts at the point; near the bottom it ends at it', async () => {
    await render(<ContextMenu open anchor={{ point: { x: 40, y: 50 } }} onClose={onClose} label="Element" entries={ENTRIES} />);
    expect(menuStyle('Element')).toMatchObject({ left: 40, top: 50, width: CONTEXT_MENU_WIDTH });
    const h = contextMenuHeight(ENTRIES, MENU_ROW.touch);
    // jest's window is 750 × 1334: a point 100 px above the bottom has no room below
    await render(<ContextMenu open anchor={{ point: { x: 40, y: 1234 } }} onClose={onClose} label="Element" entries={ENTRIES} />);
    expect(menuStyle('Element').top).toBe(1234 - h);
  });

  it('under a button: right-aligned with it, the gap below', async () => {
    await render(<ContextMenu open anchor={{ button: { x: 500, y: 20, width: 40, height: 40 }, gap: 8 }} onClose={onClose} label="Konto" width={288} entries={ENTRIES} />);
    expect(menuStyle('Konto')).toMatchObject({ left: 540 - 288, top: 68, width: 288 });
  });

  it('height: frame, title, rows, blocks and the rules between groups (none before the first)', () => {
    const rows: ContextMenuEntry[] = [{ key: 'head', block: null, height: 58 }, ...ENTRIES];
    expect(contextMenuHeight(rows, 36, 26)).toBe(14 + 26 + 58 + 4 * 36 + 2 * 9);
    expect(contextMenuHeight([{ ...ENTRIES[0], ruleBefore: true }], 36)).toBe(14 + 36);
  });

  // r14-mw (E23, Auftrag runde14-1.0.2-teil-c Paket MW requirement 6; überholt: r12c/p18 „submenus nest“): one level – the rows of a
  // submenu open none (tsc refuses a second level: tests/unit/menuDepth.test.ts)
  it('r14-mw: a submenu`s row acts and closes the whole menu – a submenu is the one level', async () => {
    const onWeek = jest.fn();
    const entries: ContextMenuEntry[] = [
      {
        Icon: Check,
        label: 'Woche',
        submenu: [
          { Icon: Check, label: 'KW 42', hint: '+1', checked: false, onPress: onWeek },
          { Icon: Check, label: 'KW 41', checked: true, onPress: onWeek },
        ],
      },
    ];
    await render(<ContextMenu open anchor={{ point: { x: 40, y: 50 } }} onClose={onClose} label="Element" entries={entries} />);
    const user = userEvent.setup();
    expect(screen.queryByRole('menuitem', { name: 'KW 42' })).toBeNull();
    await user.press(screen.getByRole('menuitem', { name: 'Woche' }));
    expect(onClose).not.toHaveBeenCalled();
    // the submenu's rows carry no › of their own: none of them opens a level
    expect(screen.getByRole('menuitem', { name: 'KW 42' }).props.accessibilityState?.expanded).toBeUndefined();
    await user.press(screen.getByRole('menuitem', { name: 'KW 42' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onWeek).toHaveBeenCalledTimes(1);
  });

  it('r12c/p18: a choice of a group announces whether it is the current one (checked), a plain row says nothing', async () => {
    const entries: ContextMenuEntry[] = [
      { Icon: Check, label: 'Woche', submenu: [{ Icon: Check, label: 'KW 41', checked: true, onPress: onMove }, { Icon: Check, label: 'KW 42', checked: false, onPress: onMove }] },
      { Icon: Check, label: 'Erledigt', onPress: onDone },
    ];
    await render(<ContextMenu open anchor={{ point: { x: 40, y: 50 } }} onClose={onClose} label="Element" entries={entries} />);
    await userEvent.setup().press(screen.getByRole('menuitem', { name: 'Woche' }));
    expect(screen.getByRole('menuitem', { name: 'KW 41' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('menuitem', { name: 'KW 42' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByRole('menuitem', { name: 'Erledigt' }).props.accessibilityState?.checked).toBeUndefined();
  });

  it('r12c/p18: pressing the parent row of an open submenu again keeps one copy of it (no second menu)', async () => {
    const entries: ContextMenuEntry[] = [{ Icon: Check, label: 'Woche', submenu: [{ Icon: Check, label: 'KW 42', onPress: onMove }] }];
    await render(<ContextMenu open anchor={{ point: { x: 40, y: 50 } }} onClose={onClose} label="Element" entries={entries} />);
    const user = userEvent.setup();
    await user.press(screen.getByRole('menuitem', { name: 'Woche' }));
    expect(screen.getByRole('menuitem', { name: 'KW 42' })).toBeOnTheScreen();
    await user.press(screen.getByRole('menuitem', { name: 'Woche' }));
    expect(screen.getAllByRole('menuitem', { name: 'KW 42' })).toHaveLength(1);
  });

  it('P18-B4: without room beside its menu a submenu stands in the menu\'s place, the menu hidden behind it; its first row leads back', async () => {
    const entries: ContextMenuEntry[] = [
      { Icon: Check, label: 'Erledigt', onPress: onDone },
      { Icon: Check, label: 'Woche', submenu: [{ Icon: Check, label: 'KW 42', onPress: onMove }] },
    ];
    // jest's window is 750 px wide: a 288-px menu at x = 231 leaves no room for a 288-px submenu on either side
    await render(<ContextMenu open anchor={{ point: { x: 231, y: 50 } }} onClose={onClose} label="Element" width={288} entries={entries} />);
    const user = userEvent.setup();
    await user.press(screen.getByRole('menuitem', { name: 'Woche' }));
    expect(menuStyle('Woche')).toMatchObject({ left: 231, top: 50, width: SUBMENU_WIDTH });
    expect(menuStyle('Element')).toMatchObject({ opacity: 0, pointerEvents: 'none' });
    // the hidden menu is not reached
    expect(screen.queryByRole('menuitem', { name: 'Erledigt' })).toBeNull();
    await user.press(screen.getByRole('menuitem', { name: 'Zurück aus „Woche“' }));
    expect(screen.queryByRole('menuitem', { name: 'KW 42' })).toBeNull();
    expect(menuStyle('Element').opacity).toBeUndefined();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a row with a submenu opens it beside itself; its row acts and closes the menu', async () => {
    await render(<ContextMenu open anchor={{ point: { x: 40, y: 50 } }} onClose={onClose} label="Element" entries={ENTRIES} />);
    expect(screen.getAllByLabelText('Verschieben nach …').filter((e) => e.props.accessibilityRole === 'menu')).toHaveLength(0);
    const user = userEvent.setup();
    await user.press(screen.getByRole('menuitem', { name: 'Verschieben nach …' }));
    expect(onClose).not.toHaveBeenCalled();
    const sub = menuStyle('Verschieben nach …');
    // right of the menu, overlapping it by 4 px; its first row level with the parent row (title 0, two rows, one rule above)
    expect(sub.left).toBe(40 + CONTEXT_MENU_WIDTH - 4);
    expect(sub.top).toBe(50 + 2 * MENU_ROW.touch + 9);
    await user.press(screen.getByRole('menuitem', { name: 'Nächste Woche' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  // r14-kw (R14-SCHLUSS-P1): in a list of choices every row keeps the check's column – the times end on one line, chosen or not
  it('r14-kw: a submenu of choices keeps the check`s column in every row; a list without choices has none', async () => {
    const ranges: ContextMenuEntry[] = [
      {
        Icon: Check,
        label: 'Zeitbereich',
        submenu: [
          { Icon: Check, label: 'Vormittag', trail: '08:00–12:00', checked: false, onPress: onMove },
          { Icon: Check, label: 'Nachmittag', trail: '13:00–17:00', checked: true, onPress: onMove },
          { Icon: Check, label: 'Keiner', checked: false, ruleBefore: true, onPress: onMove },
        ],
      },
      { Icon: Check, label: 'Dokumente', submenu: [{ Icon: Check, label: 'Neues Dokument', hint: 'D', onPress: onMove }] },
    ];
    await render(<ContextMenu open anchor={{ point: { x: 40, y: 50 } }} onClose={onClose} label="Felder" entries={ranges} />);
    const user = userEvent.setup();
    /** The last child of a row: the check's column (a view 15 wide), else the row's words. */
    const tails = (names: string[]) =>
      names.map((name) => {
        const row = screen.getByRole('menuitem', { name }) as unknown as { children: { props: { style?: unknown } }[] };
        return (StyleSheet.flatten(row.children[row.children.length - 1].props.style as StyleProp<ViewStyle>) ?? {}) as ViewStyle;
      });
    await user.press(screen.getByRole('menuitem', { name: 'Zeitbereich' }));
    expect(tails(['Vormittag', 'Nachmittag', 'Keiner']).map((s) => s.width)).toEqual([15, 15, 15]);
    await user.press(screen.getByRole('menuitem', { name: 'Dokumente' }));
    expect(tails(['Neues Dokument'])[0]).toMatchObject({ flex: 1 });
  });

  it('r14-kw: a menu of its own with times to choose (the stage of the detail card) keeps the column too; one without times has none', async () => {
    const rows = (trail?: string): ContextMenuEntry[] => [
      { Icon: Check, label: 'Ganztägig', checked: true, onPress: onDone },
      { Icon: Check, label: 'Vormittag', ...(trail ? { trail } : null), checked: false, onPress: onDone },
    ];
    const tail = () => {
      const row = screen.getByRole('menuitem', { name: 'Vormittag' }) as unknown as { children: { props: { style?: unknown } }[] };
      return (StyleSheet.flatten(row.children[row.children.length - 1].props.style as StyleProp<ViewStyle>) ?? {}) as ViewStyle;
    };
    await render(<ContextMenu open anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Wann" entries={rows('8–12')} />);
    expect(tail().width).toBe(15);
    await screen.unmount();
    await render(<ContextMenu open anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Wann" entries={rows()} />);
    expect(tail()).toMatchObject({ flex: 1 });
  });

  // r14-mf (E23, Auftrag runde14-1.0.2-teil-c Paket MF requirement 4 (c)): the head of a group in the details' eyebrow – natively a
  // header named after its group, no press target and no menu item (the keys skip it; the web spec checks ↓)
  it('r14-mf: a group head („Element“) – a header with the group`s name, no press target, no menu item; its height counts', async () => {
    const entries: ContextMenuEntry[] = [{ Icon: Check, label: 'Nach vorn', onPress: onMove }, menuGroupHead('element', 'Element'), { Icon: Check, label: 'Erledigt', onPress: onDone }];
    await render(<ContextMenu open anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Karte" entries={entries} />);
    const head = screen.getByRole('header', { name: 'Element' });
    expect(head.props.onPress).toBeUndefined();
    expect(head.props.onClick).toBeUndefined();
    expect(StyleSheet.flatten(head.props.style as StyleProp<ViewStyle>)).toMatchObject({ height: MENU_GROUP_HEAD_H });
    // the eyebrow: capitals of the details' section heads
    expect(screen.getByText('ELEMENT')).toBeOnTheScreen();
    expect(screen.getAllByRole('menuitem').map((r) => r.props.accessibilityLabel)).toEqual(['Nach vorn', 'Erledigt']);
    // frame, two rows, the head and the rule above it
    expect(contextMenuHeight(entries, MENU_ROW.touch)).toBe(14 + 2 * MENU_ROW.touch + MENU_GROUP_HEAD_H + 9);
    await userEvent.setup().press(screen.getByRole('menuitem', { name: 'Erledigt' }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  // r14-mf (E24): a menu at an element (the pinboard card's „⋯“) stands under it, else beside it – never on it
  it('r14-mf: at an element – under it, flush with its right edge; without room under and over it: beside it, centred on it; in its room under the head bar', async () => {
    await render(<ContextMenu open anchor={{ element: { x: 400, y: 100, width: 200, height: 80 } }} onClose={onClose} label="Karte" entries={ENTRIES} />);
    expect(menuStyle('Karte')).toMatchObject({ left: 600 - CONTEXT_MENU_WIDTH, top: 184 });
    await screen.unmount();
    // jest's window is 750 × 1334: an element 1100 px high leaves no room under or over it, its left side has more room; beside
    // it the menu stands centred on it (Nachbesserung, R14-MF-G2: the mock-up)
    await render(<ContextMenu open anchor={{ element: { x: 400, y: 100, width: 200, height: 1100 } }} onClose={onClose} label="Karte" entries={ENTRIES} />);
    expect(menuStyle('Karte')).toMatchObject({ left: 400 - 4 - CONTEXT_MENU_WIDTH, top: 650 - contextMenuHeight(ENTRIES, MENU_ROW.touch) / 2 });
    await screen.unmount();
    // R14-MF-G1: with its room the menu keeps 8 px below the head bar's bottom (here 200) – an element under the bar is not seen
    await render(<ContextMenu open anchor={{ element: { x: 400, y: 100, width: 200, height: 40 }, room: { top: 200, free: 1334 } }} onClose={onClose} label="Karte" entries={ENTRIES} />);
    expect(menuStyle('Karte')).toMatchObject({ left: 600 - CONTEXT_MENU_WIDTH, top: 208 });
  });

  // r14-gf17 (GF17 requirement 1, Überläufe Fund 6 „K…“): a row's name never gives way – its value and its hint do (one line, „…“)
  it('the row’s name keeps its width; the value and the hint give way and end in one line', async () => {
    const entries: ContextMenuEntry[] = [
      { Icon: Check, label: 'Kategorie', value: 'Langfristige Planung mit einem sehr langen Namen 12x', submenu: [{ Icon: Check, label: 'Ohne', onPress: onMove }] },
      { Icon: Check, label: 'Kopie nächste Woche', hint: '⇧D', onPress: onMove },
    ];
    await render(<ContextMenu open anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Element" width={288} entries={entries} />);
    const style = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style as StyleProp<TextStyle>);
    for (const name of ['Kategorie', 'Kopie nächste Woche']) expect(style(name)).toMatchObject({ flexShrink: 0, flexGrow: 1, maxWidth: '100%' });
    expect(style('Langfristige Planung mit einem sehr langen Namen 12x')).toMatchObject({ flexShrink: 1, minWidth: 0 });
    expect(style('⇧D')).toMatchObject({ flexShrink: 1, minWidth: 0 });
    for (const text of ['Langfristige Planung mit einem sehr langen Namen 12x', '⇧D']) expect(screen.getByText(text).props.numberOfLines).toBe(1);
    // the row's and its submenu's name stays the label (the value is no part of it)
    expect(screen.getByRole('menuitem', { name: 'Kategorie' })).toBeOnTheScreen();
  });

  // R14-KR3-B3, G1 (E58): a small value says what the row's missing check cannot – it stands whole, the long name gives way; a row of
  // the same kind without one keeps the name's rule
  it('a small value stands whole, the name gives way to it; without one nothing changes', async () => {
    const entries: ContextMenuEntry[] = [
      { Icon: Check, label: 'Interessen, Projekte und Weiterbildung', value: 'gezeigt', valueSmall: true, checked: false, toggle: true, onPress: onMove },
      { Icon: Check, label: 'Sport', value: undefined, valueSmall: true, checked: true, toggle: true, onPress: onMove },
    ];
    await render(<ContextMenu open anchor={{ point: { x: 10, y: 10 } }} onClose={onClose} label="Ansicht" look="view" width={320} entries={entries} />);
    const style = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style as StyleProp<TextStyle>);
    expect(style('gezeigt')).toMatchObject({ flexShrink: 0 });
    expect(style('Interessen, Projekte und Weiterbildung')).toMatchObject({ flexShrink: 1, minWidth: 0, flexGrow: 1 });
    expect(style('Sport')).toMatchObject({ flexShrink: 0, flexGrow: 1, maxWidth: '100%' });
    for (const text of ['gezeigt', 'Interessen, Projekte und Weiterbildung']) expect(screen.getByText(text).props.numberOfLines).toBe(1);
  });
});
