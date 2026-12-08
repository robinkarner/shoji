// r14-rb1 (Auftrag runde14-1.0.2-teil-a Paket RB1, E6; Überläufe Fund 10, way a): the text shell src/ui/common/AppText.
// Natively (this preset runs as iOS and picks AppText.native.tsx) Text, TextInput and the animated Text carry maxFontSizeMultiplier
// MAX_FONT_SCALE – also against a caller that names another – and pass the ref on to React Native's component; TextInput.State
// stays reachable. The web variant (AppText.web.tsx, required by its path) hands out React Native's and Reanimated's components
// themselves, so the prop is missing there (requirement 5 (c)). Every view natively: nativeViews.test.tsx (uncappedTexts).

import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { createRef } from 'react';
import { Platform, Text as RNText, TextInput as RNTextInput } from 'react-native';
import Animated from 'react-native-reanimated';

import { BREAK_MARK } from '@/core/layout/hyphenation';
import * as shell from '@/ui/common/AppText';
import * as web from '@/ui/common/AppText.web';
import { MAX_FONT_SCALE } from '@/ui/theme/tokens';

type Host = { type: unknown; props: Record<string, unknown> };

/** The host Text and TextInput elements of what is rendered. */
function hosts(container: unknown): Host[] {
  return (container as { queryAll(p: (i: Host) => boolean): Host[] }).queryAll((i) => i.type === 'Text' || i.type === 'TextInput');
}

describe('text shell, native (iOS)', () => {
  it('runs as iOS', () => {
    expect(Platform.OS).toBe('ios');
    expect(MAX_FONT_SCALE).toBe(1.2);
  });

  it('Text, TextInput and AnimatedText carry the cap, even where the caller names another', async () => {
    const { Text, TextInput, AnimatedText } = shell;
    const { container } = await render(
      <>
        <Text>
          Titel <Text maxFontSizeMultiplier={3}>innen</Text>
        </Text>
        <TextInput value="Feld" maxFontSizeMultiplier={0} />
        <AnimatedText>bewegt</AnimatedText>
      </>,
    );
    const found = hosts(container);
    expect(found.map((h) => h.type)).toEqual(['Text', 'Text', 'TextInput', 'Text']);
    expect(found.map((h) => h.props.maxFontSizeMultiplier)).toEqual([MAX_FONT_SCALE, MAX_FONT_SCALE, MAX_FONT_SCALE, MAX_FONT_SCALE]);
  });

  it('passes the ref on to React Native’s component and keeps TextInput.State', async () => {
    const { Text, TextInput } = shell;
    const text = createRef<RNText>();
    const input = createRef<RNTextInput>();
    await render(
      <>
        <Text ref={text}>Titel</Text>
        <TextInput ref={input} value="Feld" />
      </>,
    );
    expect(text.current).not.toBeNull();
    expect(typeof input.current?.focus).toBe('function');
    expect(TextInput.State).toBe(RNTextInput.State);
    expect(typeof TextInput.State.currentlyFocusedInput).toBe('function');
  });
});

describe('text shell, web variant', () => {
  // r14-kt (KE11; L-78): Text passes everything on to React Native's, but draws a <wbr> after „/“ before a letter and at a break mark
  it('draws a <wbr> at the break points of its strings, everything else as it came', async () => {
    const { container } = await render(
      <>
        <web.Text>Interessen/Projekte</web.Text>
        <web.Text>{`www.${BREAK_MARK}beispiel.de`}</web.Text>
        <web.Text>
          {'Haus/Garten'} <web.Text>innen</web.Text> {'1/2'}
        </web.Text>
        <web.Text numberOfLines={1}>eine/Zeile</web.Text>
        <web.Text numberOfLines={1}>
          Spalte <web.Text>innen/Zeile</web.Text>
        </web.Text>
        <web.PlainText>wie/Feld</web.PlainText>
      </>,
    );
    const wbrs = (container as unknown as { queryAll(p: (i: Host) => boolean): Host[] }).queryAll((i) => i.type === 'wbr');
    expect(wbrs).toHaveLength(3);
    const drawn = hosts(container).map((h) => h.props.children);
    expect(drawn).toContain('eine/Zeile');
    expect(drawn).toContain('innen/Zeile');
    expect(drawn).toContain('wie/Feld');
    // the strings on the page, put together: no break mark
    expect(screen.getByText('Interessen/Projekte')).toBeTruthy();
    expect(screen.getByText('www.beispiel.de')).toBeTruthy();
  });

  it('hands out the plain components otherwise: the prop is missing', async () => {
    expect(web.PlainText).toBe(RNText);
    expect(web.TextInput).toBe(RNTextInput);
    expect(web.AnimatedText).toBe(Animated.Text);
    const { container } = await render(
      <>
        <web.Text>Titel</web.Text>
        <web.TextInput value="Feld" />
        <web.AnimatedText>bewegt</web.AnimatedText>
      </>,
    );
    const found = hosts(container);
    expect(found).toHaveLength(3);
    for (const h of found) expect('maxFontSizeMultiplier' in h.props).toBe(false);
  });
});
