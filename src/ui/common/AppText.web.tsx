// Text shell, web (r14-rb1, E6): the plain components of react-native-web and Reanimated – no maxFontSizeMultiplier (a prop of
// React Native only; the web keeps the browser's zoom). The native variant with the cap: AppText.native.tsx; the rule that every
// Text and TextInput comes from here: eslint.config.js.
// r14-kt (KE11): Text draws a <wbr> after each „/“ before a letter and at each break mark (core/layout/hyphenation BREAK_MARK) – the
// browser breaks at neither by itself. A <wbr> is no character: nothing hidden stands on the page, in a copy or before a screen
// reader. Only the strings given as children are read; a text without such a place is drawn as it came. PlainText draws none (a
// text that must wrap as a field does, and the natively styled field's pieces).

import { type ComponentProps, createContext, createElement, Fragment, type ReactNode, type Ref, use } from 'react';
import { Text as RNText } from 'react-native';
import Animated from 'react-native-reanimated';

import { BREAK_MARK, markSlashes } from '@/core/layout/hyphenation';

export { Text as PlainText, TextInput } from 'react-native';

/** A string with a <wbr> at each of its break points; the string itself where it has none. */
function withBreaks(text: string): ReactNode {
  if (!text.includes('/') && !text.includes(BREAK_MARK)) return text;
  const parts = markSlashes(text).split(BREAK_MARK);
  if (parts.length === 1) return text;
  return createElement(Fragment, null, ...parts.flatMap((part, i) => (i === 0 ? [part] : [createElement('wbr'), part])));
}

/** The children as drawn: strings with their break points, everything else as it is. */
function drawnChildren(children: ReactNode): ReactNode {
  if (typeof children === 'string') return withBreaks(children);
  if (!Array.isArray(children) || !children.some((c) => typeof c === 'string' && (c.includes('/') || c.includes(BREAK_MARK)))) return children;
  // the children of one element, in their fixed order (createElement's rest arguments need no keys)
  return createElement(Fragment, null, ...children.map((c) => (typeof c === 'string' ? withBreaks(c) : (c as ReactNode))));
}

/** The Text stands in a text of one line. */
const OneLine = createContext(false);

function BreakingText({ ref, children, ...props }: ComponentProps<typeof RNText> & { ref?: Ref<RNText> }) {
  const inOneLine = use(OneLine);
  // one line never breaks: Chrome breaks at a <wbr> even under white-space nowrap – none there, nor in the Texts inside it
  const oneLine = props.numberOfLines === 1;
  const drawn = oneLine ? (typeof children === 'string' ? children : <OneLine value>{children}</OneLine>) : inOneLine ? children : drawnChildren(children);
  return (
    <RNText ref={ref} {...props}>
      {drawn}
    </RNText>
  );
}

/** react-native-web's Text with the break points after „/“ (the type: its instance, `useRef<Text>`). */
export const Text = BreakingText as unknown as typeof RNText;
// eslint-disable-next-line @typescript-eslint/no-redeclare -- value and type of one name, as React Native's class has both
export type Text = RNText;

/** Reanimated's Animated.Text as it is. */
export const AnimatedText = Animated.Text;
