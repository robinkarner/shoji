// Search field of the library (r12c/p16a requirement 2): keeps its text itself – a keystroke renders only this field; the list
// gets the query 150 ms after the last one (SEARCH_DEBOUNCE_MS, libraryUi.setQuery), emptying goes at once. Focusing it starts
// building the plain-text index (in portions after the first frame, 15b), so the first search finds the content too. Keys: Esc
// empties the field (empty: leaves it), ↑/↓ move the selection in the list, Enter opens the selected document in writing.

import { Search, X } from 'lucide-react-native';
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { SEARCH_DEBOUNCE_MS } from '@/core/domain/documentSearch';
import { useRenderProbe } from '@/dev/renderProbe';
import type { TextInput } from '@/ui/common/AppText';
import { Field } from '@/ui/common/Field';
import { controlSize, isTouchPointer } from '@/ui/common/IconButton';
import { useAppStore } from '@/ui/state/appStore';
import { useLibraryUi } from '@/ui/state/libraryUi';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

export interface LibrarySearchProps {
  theme: Theme;
  /** ↑ (-1) / ↓ (+1) in the field: the selection moves in the list. */
  onStep: (dir: -1 | 1) => void;
  /** Enter in the field: the selected (or first) document opens in writing. */
  onEnter: () => void;
}

/** Memoized: the list's renders (a save, the debounced query) do not reach the field – it renders for its own keys only. */
export const LibrarySearch = memo(function LibrarySearch({ theme, onStep, onEnter }: LibrarySearchProps) {
  useRenderProbe('LibrarySearch');
  const [text, setText] = useState(() => useLibraryUi.getState().query);
  const inputRef = useRef<TextInput>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusToken = useLibraryUi((s) => s.searchFocus);
  const clearToken = useLibraryUi((s) => s.searchClear);
  const touch = isTouchPointer();

  const commit = (value: string, now: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (now) useLibraryUi.getState().setQuery(value.trim());
    else timer.current = setTimeout(() => useLibraryUi.getState().setQuery(value.trim()), SEARCH_DEBOUNCE_MS);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  // F / Strg+F: into the field, its text selected
  useEffect(() => {
    if (!focusToken) return;
    const field = inputRef.current as unknown as { focus(): void; select?: () => void } | null;
    field?.focus();
    field?.select?.();
  }, [focusToken]);
  // Esc outside the field (libraryUi.clearSearch): the field follows
  useEffect(() => {
    if (!clearToken) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setText('');
  }, [clearToken]);

  const onChange = (value: string) => {
    setText(value);
    commit(value, value.trim() === '');
  };
  const clear = () => {
    setText('');
    commit('', true);
  };
  const onKey = (e: { nativeEvent: { key: string }; preventDefault?: () => void }) => {
    const key = e.nativeEvent.key;
    if (key === 'Escape') {
      e.preventDefault?.();
      if (text) clear();
      else inputRef.current?.blur();
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      e.preventDefault?.();
      // the list follows the query typed so far at once (no waiting for the debounce before choosing)
      commit(text, true);
      onStep(key === 'ArrowDown' ? 1 : -1);
    } else if (key === 'Enter') {
      e.preventDefault?.();
      commit(text, true);
      onEnter();
    }
  };
  const clearSize = controlSize(28, touch);
  return (
    <View style={styles.wrap} accessibilityRole="search">
      <View style={styles.icon}>
        <Search size={15} color={theme.c.muted} />
      </View>
      <Field
        ref={inputRef}
        theme={theme}
        value={text}
        onChangeText={onChange}
        onKeyPress={onKey}
        onFocus={() => void useAppStore.getState().loadDocTextIndex()}
        placeholder="Suchen (Titel und Inhalt)"
        accessibilityLabel="Dokumente durchsuchen"
        autoCorrect={false}
        autoCapitalize="none"
        style={styles.field}
      />
      {text ? (
        <Pressable onPress={clear} accessibilityRole="button" accessibilityLabel="Suche leeren" style={({ pressed }) => [styles.clear, { width: clearSize, height: clearSize, backgroundColor: pressed ? theme.c.hover2 : 'transparent' }]}>
          <X size={14} color={theme.c.ink2} />
        </Pressable>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { position: 'relative', justifyContent: 'center' },
  icon: { position: 'absolute', left: 11, zIndex: 1, pointerEvents: 'none' },
  field: { paddingLeft: 32, paddingRight: 36 },
  // a button in a field, 4 px from its edge: an inner part
  clear: { position: 'absolute', right: 4, alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.part },
});
