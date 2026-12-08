// The field „Abstufung“ of a category (r13-g20, Auftrag runde13-los-m Paket G20 requirements 2 and 3, G20-E1 and G20-E3; Robin
// N096 V413 „Regler Stufe 1–10 (Empfehlung)“, N091 V399 „im nachhinein änderbar pro etikette“): opened by the tone button of a
// category's row in the categories' editor (LabelEditor, one field at a time with the symbols), under the row: on top a preview in
// the full width – a card of this column titled „Beispiel“ with the category's symbol and name and the circle, in the tone of the
// shade (SampleCard: the board's tone) – below it the slider (ShadeSlider).
// The preview follows at once (the shade a drag shows, a click, a key); stored is the shade at the release of a drag (one drag = one
// undo entry) and the one of each click, tap or key, through the store's updateLabel(id, { shade }) (r13-g19: toast „Kategorie
// „Prüfung“: Stufe 7“, the later categories' defaults written along). Until the store has it, the chosen shade stays shown
// (`pending`), so nothing flickers back. A drag renders this field once per new shade under the pointer, the board not at all.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import type { CategoryColorKey, Label } from '@/core/domain/types';
import { useRenderProbe } from '@/dev/renderProbe';
import { SampleCard } from '@/ui/common/LabelSamples';
import { ShadeSlider } from '@/ui/common/ShadeSlider';
import { useAppStore } from '@/ui/state/appStore';
import { useDensity } from '@/ui/state/density';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

export interface ShadeFieldProps {
  label: Label;
  /** The shade the category shows now (stored or its default: labelShades). */
  shade: number;
  /** The shades of the column's other categories (dots under the slider). */
  peers: readonly number[];
  colorKey: CategoryColorKey;
  theme: Theme;
  touch: boolean;
}

export function ShadeField({ label, shade, peers, colorKey, theme, touch }: ShadeFieldProps) {
  useRenderProbe('ShadeField');
  const density = useDensity();
  // the shade a running drag shows, and the one chosen until the store has it
  const [drag, setDrag] = useState<number | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const shown = drag ?? pending ?? shade;
  const band = useRef<View>(null);
  // web: the field takes the focus where it opens (as the symbols do) – the arrows work at once, and the browser brings it into view
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    (band.current as unknown as HTMLElement | null)?.focus?.();
  }, []);
  // stable for the slider's gesture (built with it; a new one in the middle of a drag would end the drag)
  const id = label.id;
  const choose = useCallback(
    (next: number) => {
      setDrag(null);
      setPending(next);
      void useAppStore
        .getState()
        .updateLabel(id, { shade: next })
        .finally(() => setPending((p) => (p === next ? null : p)));
    },
    [id],
  );
  return (
    <View
      role="group"
      aria-label={`Abstufung von „${label.name}“`}
      {...(Platform.OS === 'web' ? { dataSet: { shadefield: label.id } } : null)}
      style={[styles.field, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}
    >
      <SampleCard colorKey={colorKey} shade={shown} label={{ name: label.name, icon: label.icon }} note={`Stufe ${shown}`} theme={theme} density={density} webData={{ shadepreview: String(shown) }} />
      <ShadeSlider
        ref={band}
        value={shown}
        peers={peers}
        colorKey={colorKey}
        theme={theme}
        name={label.name}
        touch={touch}
        onPreview={setDrag}
        onChange={choose}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 10, padding: 8, borderWidth: 1, borderRadius: RADIUS.surface },
});
