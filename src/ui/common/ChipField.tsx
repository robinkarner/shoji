// A field in a row of small chips (r14-gf8, Auftrag runde14-1.0.1 Paket GF8 requirement 2; Robin N218-2 „Wieso genau eigene so
// viel größer ist als … 30, 45“): the duration's „eigene“ looks like the chips 15 to 120 beside it – the face of a chip (`height`
// px high, radius RADIUS.control, a 1-px frame in controlBorder on controlBg, the chips' mono 13) – and wraps with them as one more
// chip of the row. At the touch the field is at least 44 px high (D7), its face in the middle, like a chip's button around its
// face; the whole field takes the tap. Focused, the frame turns accent (the chosen chip's edge) with the field's ring on the web.
// Behaviour is Field's: Esc discards the draft and the blur after it saves nothing.
// r14-gf8 Nachbesserung (R14-GF8-G2): the face's height comes from the row (the details' 32 with a mouse, 44 at the touch).

import { forwardRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import type { TextInput } from '@/ui/common/AppText';
import { Field, type FieldProps } from '@/ui/common/Field';
import { controlSize, isTouchPointer } from '@/ui/common/IconButton';
import { RADIUS, TYPE } from '@/ui/theme/tokens';

/** The visible face's height by default: a small chip's (Chip size 's'). */
export const CHIP_FIELD_H = 28;

/** Padding beside the text: a small chip's 8 plus its frame. */
const PAD_X = 9;

export type ChipFieldProps = Omit<FieldProps, 'multiline' | 'minHeight' | 'height'> & {
  /** The visible face's height – the chips' of its row (default CHIP_FIELD_H); the field is at least 44 at the touch. */
  height?: number;
};

export const ChipField = forwardRef<TextInput, ChipFieldProps>(function ChipField({ theme, width, height: faceH = CHIP_FIELD_H, style, onFocus, onBlur, onCancel, ...rest }, ref) {
  const [focused, setFocused] = useState(false);
  const hit = controlSize(faceH, isTouchPointer());
  const ring = Platform.OS === 'web' && focused ? ({ boxShadow: `0 0 0 3px ${theme.c.accentSoft}` } as object) : null;
  return (
    <View style={[styles.wrap, { width, height: hit }]}>
      {/* the chip's face behind the field (the field itself is transparent and takes the whole height) */}
      <View style={[styles.face, { top: (hit - faceH) / 2, height: faceH, backgroundColor: theme.c.controlBg, borderColor: focused ? theme.c.accent : theme.c.controlBorder }, ring]} />
      <Field
        ref={ref}
        theme={theme}
        width={width}
        // the placeholder reads as one of the row's choices („eigene“ in ink2 like a resting label), not as a disabled hint
        placeholderTextColor={theme.c.ink2}
        {...rest}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        // Field forwards no blur after Esc: the face drops its focus here
        onCancel={
          onCancel
            ? () => {
                setFocused(false);
                onCancel();
              }
            : undefined
        }
        style={[styles.field, { height: hit }, NO_RING, style]}
      />
    </View>
  );
});

/** Web: the ring sits on the face, not on the 44-px field. */
const NO_RING = (Platform.OS === 'web' ? { boxShadow: 'none' } : {}) as object;

const styles = StyleSheet.create({
  wrap: { justifyContent: 'center' },
  face: { position: 'absolute', left: 0, right: 0, borderRadius: RADIUS.control, borderWidth: 1, pointerEvents: 'none' },
  // above the drawn face (web: an absolute box paints over a field without a position – in light the white face hid the text)
  field: { borderWidth: 0, backgroundColor: 'transparent', paddingHorizontal: PAD_X, fontSize: TYPE.chip, position: 'relative', zIndex: 1 },
});
