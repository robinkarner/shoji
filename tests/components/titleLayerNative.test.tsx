// r14-kt (Auftrag runde14-1.1-marke-1, Paket KT, Anf. 1, 2, 4; „Nativ zuerst“, jest-expo renders as iOS): natively the title as its
// element draws it lies over its unchanged field – the field's value never holds a soft hyphen or a break mark, the first input shows
// the normal field, a tap on the drawn text puts the caret at the drawn character. And the text shell: break marks in what a Text of
// one string draws, on Android also after a dash (NATIV-4), never in a field's pieces or a text that can be copied.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform, StyleSheet, unstable_TextAncestorContext as TextAncestor } from 'react-native';

import { BREAK_MARK, SOFT_HYPHEN } from '@/core/layout/hyphenation';
import type { Item } from '@/core/domain/types';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { InlineTitle, type TitleZoneTarget } from '@/ui/board/InlineTitle';
import * as shell from '@/ui/common/AppText';
import { blockTitleLines, shownText, shownTitle, titleLinesFor, uiTextLines } from '@/ui/common/measureText';
import { useTitleEdit } from '@/ui/state/itemUi';
import { resetTitleSessionForTests, useTitleSession as useTitleDraft } from '@/ui/state/titleSession';

import { makeItem, makeTheme } from './helpers';

jest.mock('@/ui/state/appStore', () => {
  const state = { items: {} as Record<string, unknown>, applyAction: jest.fn(async () => true) };
  return { useAppStore: { getState: () => state }, __state: state };
});
jest.mock('@/ui/app/viewScene', () => ({ ViewKeyContext: jest.requireActual<typeof import('react')>('react').createContext(null) }));

const store = (jest.requireMock('@/ui/state/appStore') as { __state: { items: Record<string, Item>; applyAction: jest.Mock } }).__state;
const theme = makeTheme('lite');
const LABEL = 'Titel bearbeiten';
const TITLE = 'Nachmittagsschicht vorbereiten';
const HIDDEN = new RegExp(`[${SOFT_HYPHEN}${BREAK_MARK}]`);
const WIDTH = 90;

type Host = { type: unknown; props: Record<string, unknown> };
/** The host Texts drawing exactly `text`. */
function textsOf(container: unknown, text: string): Host[] {
  return (container as { queryAll(p: (i: Host) => boolean): Host[] }).queryAll((i) => i.type === 'Text' && i.props.children === text);
}

const zone: TitleZoneTarget = { shared: { value: null } as unknown as TitleZoneTarget['shared'], native: () => ({ left: 11, top: 6, width: WIDTH }), touch: true };

async function openField(title: string, shown: string, onContentLines?: (t: string, n: number) => boolean) {
  const item = makeItem({ id: `it-layer-${title}`, title });
  store.items[item.id] = item;
  useTitleEdit.getState().start(item.id);
  const r = await render(
    <ViewKeyContext.Provider value="board">
      <InlineTitle item={item} theme={theme} lineHeight={18} onDone={() => undefined} zone={zone} shown={shown} lines={3} onContentLines={onContentLines} />
    </ViewKeyContext.Provider>,
  );
  const input = () => screen.getByLabelText(LABEL);
  await fireEvent(input(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: WIDTH, height: 54 } } });
  return { item, input, container: r.container };
}

beforeEach(() => {
  jest.useFakeTimers();
  useTitleEdit.getState().stop();
  resetTitleSessionForTests();
});
afterEach(() => {
  jest.useRealTimers();
  Platform.OS = 'ios';
});

describe('natively: the drawn title over its unchanged field', () => {
  it('runs as iOS', () => expect(Platform.OS).toBe('ios'));

  it('the field holds the plain title, the layer draws the element’s; the first character shows the normal field', async () => {
    const shown = shownTitle(TITLE, WIDTH);
    expect(shown).toContain(SOFT_HYPHEN);
    const { item, input, container } = await openField(TITLE, shown);
    expect(input().props.value).toBe(TITLE);
    expect(input().props.value).not.toMatch(HIDDEN);
    expect(textsOf(container, shown)).toHaveLength(1);
    expect(StyleSheet.flatten(input().props.style).color).toBe('transparent');
    expect(input().props.caretHidden).toBe(true);
    expect(useTitleDraft.getState().id).toBeUndefined();

    await fireEvent.changeText(input(), `${TITLE}!`);
    expect(input().props.value).toBe(`${TITLE}!`);
    expect(textsOf(container, shown)).toHaveLength(0);
    expect(StyleSheet.flatten(input().props.style).color).toBe(theme.c.ink);
    expect(input().props.caretHidden).toBeUndefined();
    // the board counts the card as its field wraps it from here on
    expect(useTitleDraft.getState()).toMatchObject({ id: item.id, text: `${TITLE}!` });
    // back to the same text: the normal field stays
    await fireEvent.changeText(input(), TITLE);
    expect(textsOf(container, shown)).toHaveLength(0);
  });

  it('the unseen field reports no lines (its wrap is not the drawn one), the normal one does', async () => {
    const reported: number[] = [];
    const { input } = await openField(TITLE, shownTitle(TITLE, WIDTH), (_t, n) => {
      reported.push(n);
      return false;
    });
    await fireEvent(input(), 'contentSizeChange', { nativeEvent: { contentSize: { width: WIDTH, height: 72 } } });
    expect(reported).toEqual([]);
    await fireEvent.changeText(input(), `${TITLE}!`);
    await fireEvent(input(), 'contentSizeChange', { nativeEvent: { contentSize: { width: WIDTH, height: 72 } } });
    expect(reported).toEqual([4]);
  });

  it('a tap on a drawn character sets the caret there, also in the hyphenated word and after the system set its own', async () => {
    const shown = shownTitle(TITLE, WIDTH);
    const { item, input, container } = await openField(TITLE, shown);
    const drawn = textsOf(container, shown)[0] as unknown as Parameters<typeof fireEvent>[0];
    await fireEvent(drawn, 'textLayout', {
      nativeEvent: {
        lines: [
          { text: `Nach${SOFT_HYPHEN}mit${SOFT_HYPHEN}`, x: 0, y: 0, width: 64, height: 18 },
          { text: `tags${SOFT_HYPHEN}schicht `, x: 0, y: 18, width: 84, height: 18 },
          { text: 'vorbereiten', x: 0, y: 36, width: 82, height: 18 },
        ],
      },
    });
    // the second line begins with „t“ (character 7); its third character is „g“ (9)
    for (const [x, y, at] of [[1, 27, 7], [83, 45, TITLE.length], [1, 45, 19], [83, 27, 18]] as const) {
      await fireEvent(input(), 'touchStart', { nativeEvent: { pageX: x, pageY: y, locationX: x, locationY: y } });
      await fireEvent(input(), 'touchEnd', { nativeEvent: { pageX: x, pageY: y, locationX: x, locationY: y } });
      expect(input().props.selection).toEqual({ start: at, end: at });
      // the system's own tap comes after it, by its lines: the drawn place is set again
      await fireEvent(input(), 'selectionChange', { nativeEvent: { selection: { start: 3, end: 3 } } });
      expect(input().props.selection).toEqual({ start: at, end: at });
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
    }
    expect(useTitleEdit.getState().writingId).toBe(item.id);
    expect(textsOf(container, shown)).toHaveLength(1);
    // the system marks text (its handles stand at the field's lines): the normal field
    await fireEvent(input(), 'selectionChange', { nativeEvent: { selection: { start: 0, end: 18 } } });
    expect(textsOf(container, shown)).toHaveLength(0);
    expect(useTitleDraft.getState()).toMatchObject({ id: item.id, text: TITLE });
  });

  it('a title the element draws as it is has no layer', async () => {
    const { input, container } = await openField('Zahnarzt', 'Zahnarzt');
    expect(input().props.caretHidden).toBeUndefined();
    // only the hidden text that reports the field's lines (r14-tz)
    expect(textsOf(container, 'Zahnarzt')).toHaveLength(1);
  });

  // R14-KT-B3 (2): what is drawn over the field breaks after „-“ and „/“, the field itself does not (Android) – the hidden text that
  // reports the normal field's lines holds its text without break marks
  it('the hidden text that reports the normal field’s lines is the field’s text', async () => {
    Platform.OS = 'android' as typeof Platform.OS;
    const title = 'App-Konzept Haus/Garten';
    const { input, container } = await openField(title, title);
    // unchanged: the drawn title, with its break marks
    expect(textsOf(container, `App-${BREAK_MARK}Konzept Haus/${BREAK_MARK}Garten`)).toHaveLength(1);
    expect(textsOf(container, title)).toHaveLength(0);
    await fireEvent.changeText(input(), `${title}!`);
    expect(textsOf(container, `${title}!`)).toHaveLength(1);
    expect(textsOf(container, `App-${BREAK_MARK}Konzept Haus/${BREAK_MARK}Garten!`)).toHaveLength(0);
  });
});

describe('natively: the same wrap measured and drawn', () => {
  it('breaks after a dash and after „/“ before a letter are counted', () => {
    expect(blockTitleLines('App-Konzept', 70)).toBe(2);
    expect(titleLinesFor('Interessen/Projekte', 100)).toBe(2);
    expect(titleLinesFor('24/7', 100)).toBe(1);
    expect(uiTextLines('Haushalt/Garten', 70, 13)).toBe(2);
  });
  it('a wide word is judged by its own width: it gets its soft hyphens (the mean width judged it as fitting)', () => {
    // 16 characters, 139 px wide; 16 × 0.52 em × 14 px = 116 px
    expect(shownTitle('Wohnungsmeldungen', 135)).toContain(SOFT_HYPHEN);
  });
  // R14-KT-B2: natively no drawn title lies over the fields of the details and the pinboard – their titles stay as the field wraps them
  it('an address breaks after its dots in a card; in the details and on the pinboard it stays as its field has it', () => {
    const address = 'www.beispielverwaltung.example';
    expect(shownText(address, 120, 'card')).toContain(BREAK_MARK);
    expect(shownText(address, 120, 'details')).toBe(address);
    expect(shownText(address, 120, 'pinboard')).toBe(address);
  });
});

describe('the text shell natively', () => {
  const { Text, PlainText } = shell;
  it('a Text of one string breaks after „/“; a screen reader hears the string', async () => {
    const { container } = await render(<Text>Interessen/Projekte</Text>);
    const [text] = textsOf(container, `Interessen/${BREAK_MARK}Projekte`);
    expect(text.props.accessibilityLabel).toBe('Interessen/Projekte');
  });
  it('not in one line, in a text that can be copied, in a Text inside a Text, in a field’s pieces or a PlainText', async () => {
    const { container } = await render(
      <>
        <Text numberOfLines={1}>A/B eins</Text>
        <Text selectable>A/B zwei</Text>
        {/* what React Native's own Text and TextInput say to the Texts inside them (the preset's stand-ins do not) */}
        <TextAncestor value={true}>
          <Text>A/B vier</Text>
        </TextAncestor>
        <PlainText>A/B fünf</PlainText>
      </>,
    );
    for (const word of ['eins', 'zwei', 'vier', 'fünf']) expect(textsOf(container, `A/B ${word}`)).toHaveLength(1);
  });
  it('Android: also after a dash, and its hyphenation is on where the text holds soft hyphens; iOS leaves the dash to the system', async () => {
    const ios = await render(<Text>App-Konzept</Text>);
    expect(textsOf(ios.container, 'App-Konzept')).toHaveLength(1);
    Platform.OS = 'android' as typeof Platform.OS;
    const android = await render(
      <>
        <Text>App-Konzept</Text>
        <Text>{`Nach${SOFT_HYPHEN}mittag`}</Text>
      </>,
    );
    const [dash] = textsOf(android.container, `App-${BREAK_MARK}Konzept`);
    expect(dash.props.accessibilityLabel).toBe('App-Konzept');
    const [soft] = textsOf(android.container, `Nach${SOFT_HYPHEN}mittag`);
    expect(soft.props).toMatchObject({ android_hyphenationFrequency: 'normal', accessibilityLabel: 'Nachmittag' });
  });
});
