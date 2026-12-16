// Natively the styled writing field (r13-u14 requirement 1; U-E16) is the multi-line TextInput with styled Text children instead
// of `value` – no new native module, so it runs in Expo Go and in today's IPA. The children are the pieces of the rules
// (markdownSegments in src/core/domain/markdownStyle.ts), joined exactly the text: the field reports what was typed, nothing is
// converted. Each piece's style comes from markdownLook.ts (cached per look and combination).

import { useMemo } from 'react';
import { type TextStyle } from 'react-native';

import { markdownSegments, type StyledSegment } from '@/core/domain/markdownStyle';
// r14-kt: the pieces ARE the field's value – never a break mark in them
import { PlainText as Text } from '@/ui/common/AppText';

import { type MarkdownLook, segmentLook } from './markdownLook';

const CACHE = new WeakMap<MarkdownLook, Map<string, TextStyle>>();

/** The style of a piece, made once per look and combination of styles. */
function pieceStyle(look: MarkdownLook, piece: StyledSegment): TextStyle {
  let cache = CACHE.get(look);
  if (!cache) {
    cache = new Map();
    CACHE.set(look, cache);
  }
  // r13-g16: an indentation piece's width depends on its level and its length
  const chars = piece.to - piece.from;
  const key = `${piece.line.join(',')}|${piece.spans.join(',')}${piece.indent ? `|${piece.indent}/${chars}` : ''}`;
  let style = cache.get(key);
  if (!style) {
    style = segmentLook(look, piece, chars) as TextStyle;
    cache.set(key, style);
  }
  return style;
}

export function StyledMarkdownText({ text, look }: { text: string; look: MarkdownLook }) {
  const pieces = useMemo(() => markdownSegments(text), [text]);
  return (
    <>
      {pieces.map((p, i) => (
        <Text key={i} style={pieceStyle(look, p)}>
          {text.slice(p.from, p.to)}
        </Text>
      ))}
    </>
  );
}
