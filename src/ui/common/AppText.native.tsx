// Text shell, native (r14-rb1, E6; Überläufe Fund 10, way a): every Text, TextInput and animated Text of src/ui and src/app comes
// from here, never straight from react-native (eslint.config.js). Natively each one carries maxFontSizeMultiplier =
// MAX_FONT_SCALE (1.2): iOS Dynamic Type and Android's font scale enlarge the app's text up to that factor and no further, since
// every height and width of the app is reckoned from TYPE and LINE for the normal size. Full support of large text comes later
// (EINTEILUNG (D)). The prop comes last, so no caller can lift the cap. The web variant (AppText.web.tsx) leaves the prop out –
// it is React Native only.
// The wrappers render the same host component and pass `ref` on (React 19: a prop of a function component); TextInput.State
// stays reachable through the component.
// r14-kt (KE11, NATIV-4): a Text of one string gets break marks in what it draws – after „/“ before a letter, on Android also after
// a dash inside a word: Android's line breaker leaves every dash and soft hyphen to its automatic hyphenation, which React Native
// switches off, and broke a word that did not fit between any two letters instead („App-Konze / pt“). Where a text holds soft
// hyphens (core/layout/hyphenation, only in what is drawn) that hyphenation is on there. A screen reader hears the plain string.
// Never in a Text inside a Text or a TextInput (a styled field's pieces ARE its value), nor in one whose text can be copied.

import { type ComponentProps, type ReactNode, type Ref, use } from 'react';
import { Platform, Text as RNText, TextInput as RNTextInput, unstable_TextAncestorContext as TextAncestorContext } from 'react-native';
import Animated from 'react-native-reanimated';

import { markDashes, markSlashes, SOFT_HYPHEN, stripSoftHyphens } from '@/core/layout/hyphenation';
import { MAX_FONT_SCALE } from '@/ui/theme/tokens';

type TextProps = ComponentProps<typeof RNText> & { ref?: Ref<RNText> };

/** What a Text of one string draws and says natively; nothing for a text that stays as it came. */
function drawnProps(children: ReactNode, props: TextProps): Partial<TextProps> | null {
  if (typeof children !== 'string' || props.numberOfLines === 1 || props.selectable) return null;
  const android = Platform.OS === 'android';
  const drawn = android ? markDashes(children) : markSlashes(children);
  const soft = android && children.includes(SOFT_HYPHEN);
  if (drawn === children && !soft) return null;
  const named = props.accessibilityLabel !== undefined || props['aria-label'] !== undefined;
  return {
    children: drawn,
    ...(soft ? { android_hyphenationFrequency: 'normal' as const } : null),
    ...(named ? null : { accessibilityLabel: stripSoftHyphens(children) }),
  };
}

function PlainCappedText({ ref, ...props }: TextProps) {
  return <RNText ref={ref} {...props} maxFontSizeMultiplier={MAX_FONT_SCALE} />;
}

function CappedText({ ref, ...props }: TextProps) {
  const inText = use(TextAncestorContext);
  return <RNText ref={ref} {...props} {...(inText ? null : drawnProps(props.children, props))} maxFontSizeMultiplier={MAX_FONT_SCALE} />;
}

function CappedTextInput({ ref, ...props }: ComponentProps<typeof RNTextInput> & { ref?: Ref<RNTextInput> }) {
  return <RNTextInput ref={ref} {...props} maxFontSizeMultiplier={MAX_FONT_SCALE} />;
}
// the focus helpers callers reach through the component (cardTap, ColumnPartWindow)
CappedTextInput.State = RNTextInput.State;

function CappedAnimatedText({ ref, ...props }: ComponentProps<typeof Animated.Text> & { ref?: Ref<RNText> }) {
  return <Animated.Text ref={ref} {...props} maxFontSizeMultiplier={MAX_FONT_SCALE} />;
}

// Typed as React Native's components: callers are checked against the base AppText.tsx (the web variant), whose Text and
// TextInput are also the instance types (useRef<TextInput>); SameSurface there holds both variants to one surface.
/** React Native's Text with the cap of the system's text size and the break points of its text. */
export const Text = CappedText as unknown as typeof RNText;
/** React Native's Text with the cap alone: its string is drawn as it is (the pieces of a styled field, a mirror of a field). */
export const PlainText = PlainCappedText as unknown as typeof RNText;
/** React Native's TextInput with the cap of the system's text size. */
export const TextInput = CappedTextInput as unknown as typeof RNTextInput;
/** Reanimated's Animated.Text with the cap of the system's text size. */
export const AnimatedText = CappedAnimatedText as unknown as typeof Animated.Text;
