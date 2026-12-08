// The writing field of a Markdown document (r13-u1 requirement 5): the ONE building block the editor writes in – in the details,
// in „Editor & Dateien“ and in a pinboard note written in place – so U14 (styled writing: CodeMirror 6 on the web, a styled
// TextInput natively) replaces it at this one place. It holds everything that belongs to the input itself: the toolbar (iOS:
// above the keyboard), the field and its height, the keys of the field (Strg/Cmd+B/I/K/1/2/3, lists on Enter, Tab), HTML pasted
// as Markdown, images pasted, dropped or picked, the browser's own text undo (every edit of the core goes in as one native edit),
// the caret after an edit. The document around it – loading, saving, reading, one writer – stays with DocumentEditor.
//
// Web: the textarea does not grow with its content by itself – a hidden mirror text of the same width and font measures along
// (RN-Web's onContentSizeChange reports scrollHeight, which never shrinks below the field).
// Blur (U-E1 „Wegklicken = speichern und lesen“): the field says where the focus went – to its own toolbar ('own': writing goes on),
// out of the window ('window': the place stays for the return) or anywhere else ('away').
// r13-u14 (U-E16, Robin N069 „Gestaltet, Zeichen leise“): the field writes styled – on the web CodeMirror 6
// (CodeMirrorField.web.tsx), natively the same TextInput with styled Text pieces instead of `value` (StyledMarkdownText.tsx, up to
// NATIVE_STYLED_MAX characters, above it the plain field). The way back to the textarea on the web: styledField.web.ts.
// r13-g10 (G10-E2): `frame="card"` – the details write in the read card's frame (the toolbar appears above it while writing).
// r13-g16 (G16-E1, E6): Tab nests list items (markdownEdit.ts); by touch the toolbar has „Einrücken“ and „Ausrücken“.

import { Bold, CheckSquare, Code, Heading, ImagePlus, List, ListIndentDecrease, ListIndentIncrease, Table } from 'lucide-react-native';
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { InputAccessoryView, type LayoutChangeEvent, Platform, StyleSheet, View } from 'react-native';

import { utf8Size } from '@/core/domain/markdownBlocks';
import { cycleHeading, editorKeyCommand, indentLines, listEnterFromChange, type TextState } from '@/core/domain/markdownEdit';
import { balancedRowWidth } from '@/core/layout/toolbarRows';
import { useRenderProbe } from '@/dev/renderProbe';
import { PlainText, Text, type TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Field } from '@/ui/common/Field';
import { controlSize, isTouchPointer } from '@/ui/common/IconButton';
import { useTouchTarget } from '@/ui/state/density';
import { addImages, dataImagesToMedia } from '@/ui/state/mediaActions';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { CodeMirrorField, type CodeMirrorFieldHandle } from './CodeMirrorField';
import { markdownLook, READ_CARD_FRAME } from './markdownLook';
import type { ReaderSize } from './MarkdownReader';
import { styledFieldOn } from './styledField';
import { StyledMarkdownText } from './StyledMarkdownText';
import { applyTextEdit, selectInField, useImageInput, usePasteAsMarkdown } from './textEdit';

/** Placeholder of the empty field – the skeleton shows the same text. */
export const FIELD_PLACEHOLDER = 'Markdown schreiben oder einfügen …';

/** What a toolbar button does: a snippet at the selection, or an edit of the core on the text and its selection. */
type ToolAction = { insert: string } | { edit: (state: TextState) => TextState };

interface Tool {
  key: string;
  a11y: string;
  action: ToolAction;
  Icon: typeof Bold;
  /** Web tooltip (mouse). */
  title?: string;
  /** r13-g16 (G16-E6): only by touch – with mouse and keyboard Tab and Umschalt+Tab do it. */
  touch?: true;
  /** R13-G16-B2: neighbouring tools of the same group are drawn as one unit that never wraps apart („Einrücken“/„Ausrücken“). */
  group?: string;
}

const TOOLBAR: readonly Tool[] = [
  { key: 'bold', a11y: 'Fett einfügen', action: { insert: '**fett**' }, Icon: Bold },
  // U-E2: the current line becomes a heading (text → H1 → H2 → H3 → text), no new line „## Überschrift“ any more
  { key: 'heading', a11y: 'Überschrift: Zeile als H1, H2, H3 oder Text (Strg+1/2/3)', action: { edit: cycleHeading }, Icon: Heading, title: 'Überschrift (Strg+1/2/3)' },
  { key: 'list', a11y: 'Liste einfügen', action: { insert: '\n- Punkt' }, Icon: List, title: 'Liste (Tab rückt ein, Umschalt+Tab rückt aus)' },
  { key: 'task', a11y: 'Checkbox einfügen', action: { insert: '\n- [ ] Aufgabe' }, Icon: CheckSquare },
  // r13-g16 (G16-E6; Robin N098 V420): by touch there is no Tab – the item one level deeper or up; outside a list nothing happens
  { key: 'indent', a11y: 'Einrücken', action: { edit: (s) => indentLines(s, false) ?? s }, Icon: ListIndentIncrease, touch: true, group: 'indent' },
  { key: 'outdent', a11y: 'Ausrücken', action: { edit: (s) => indentLines(s, true) ?? s }, Icon: ListIndentDecrease, touch: true, group: 'indent' },
  { key: 'table', a11y: 'Tabelle einfügen', action: { insert: '\n| A | B |\n| --- | --- |\n| 1 | 2 |\n' }, Icon: Table },
  { key: 'code', a11y: 'Code einfügen', action: { insert: '\n```\ncode\n```\n' }, Icon: Code },
];

/** The toolbar's buttons for the pointer: by touch with „Einrücken“ and „Ausrücken“ (G16-E6). */
const toolsFor = (touch: boolean): readonly Tool[] => (touch ? TOOLBAR : TOOLBAR.filter((t) => !t.touch));

/** The tools in their units (R13-G16-B2): neighbours of one group together, every other tool alone. */
function unitsOf(tools: readonly Tool[]): readonly (readonly Tool[])[] {
  const units: Tool[][] = [];
  for (const t of tools) {
    const last = units[units.length - 1];
    if (t.group !== undefined && last !== undefined && last[0].group === t.group) last.push(t);
    else units.push([t]);
  }
  return units;
}

const ACCESSORY_ID = 'app-markdown-toolbar';
/** Gap between the toolbar's chips (both ways). */
const TOOLBAR_GAP = 4;
const USE_ACCESSORY = Platform.OS === 'ios' && !!InputAccessoryView;
/** Web: field height over the mirror text (natively the multi-line field grows by itself). */
const MIRROR_HEIGHT = Platform.OS === 'web';
/** Border of the field (Field: borderWidth 1) – the mirror measures only padding and text. */
const FIELD_BORDER = 1;
/** Zero-width space (U+200B) at the mirror text: keeps the line after a closing line break open (the textarea shows the caret line there). */
const CARET_LINE = String.fromCharCode(0x200b);
/** Web: the line „Bild wird eingefügt …“ (R13-S6-B2) for the tests. */
const BUSY_MARK = (Platform.OS === 'web' ? { dataSet: { imagebusy: '' } } : {}) as object;
/** Web: `data-markdownfield` on the field's box (tests; the blur looks for its own toolbar in it). */
const FIELD_MARK = (Platform.OS === 'web' ? { dataSet: { markdownfield: '' } } : {}) as object;
/**
 * r13-u14: natively the styled pieces are rebuilt on every change (not yet measured on a device): styled up to this many
 * characters, above it the plain field (the size of the order's fallback).
 */
export const NATIVE_STYLED_MAX = 30_000;

/**
 * r13-u14: keys editorKeyCommand may take (Strg/Cmd+E/1/2/3/B/I/K, Enter, Tab) – only for them the styled web field hands out
 * its text (a 200-kB document is not copied per keystroke).
 */
function mayBeEditorKey(e: KeyboardEvent): boolean {
  if (e.altKey || e.isComposing) return false;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (e.ctrlKey || e.metaKey) return key === 'e' || (!e.shiftKey && ['1', '2', '3', 'b', 'i', 'k'].includes(key));
  return key === 'Enter' || key === 'Tab';
}

/** The field's height grown with its text, at most `max` (r13-u3: then it scrolls inside). */
const grown = (height: number, max: number | undefined) => (max === undefined ? height : Math.min(height, max));

/** Natively a blur while the image picker is open belongs to the picker (the field gets the focus back with the image). */
const PICKER_HOLD_MS = 120_000;

/** Where the focus went when the field lost it. */
export type FieldBlur = 'own' | 'window' | 'away';

/**
 * The width the toolbar's rows take at `width` (R13-S6-B1: chips that do not fit one row share the rows evenly; R13-G16-B2: a
 * pair counts as one unit of two chips).
 */
function toolbarMax(width: number, images: boolean, face: number, touch: boolean): number | undefined {
  const spans = [...unitsOf(toolsFor(touch)).map((u) => u.length), ...(images ? [1] : [])];
  return USE_ACCESSORY ? undefined : balancedRowWidth(width, spans, face, TOOLBAR_GAP);
}

/**
 * Skeleton of the field before the document is shown: quiet squares where the toolbar chips will stand and a box with the field's
 * border, padding, font metrics and minimum height (plain views – mounting the real controls in the selection commit cost ≈ 15 ms
 * per click, P08-B11). r13-g1 `bare` (a text written in its pinboard card, whose card is the field): only the field's place, as
 * high as the field will be – no toolbar row or frame that would make the card higher or lower for the frames until the text is
 * there.
 */
export function MarkdownFieldSkeleton({ theme, minHeight, images, width, mark, bare = false }: { theme: Theme; minHeight: number; images: boolean; width: number; mark?: object; bare?: boolean }) {
  const target = useTouchTarget();
  const face = target.minSize;
  const touch = isTouchPointer();
  const row = controlSize(face, touch);
  if (bare) return <View style={{ minHeight }} {...mark} />;
  return (
    <View style={styles.wrap} {...mark}>
      {/* minHeight and the balanced width: a toolbar that wraps (nine chips by touch in a 320-px panel: 4 + 5) wraps here the same way */}
      <View style={[styles.toolbar, { minHeight: row, maxWidth: toolbarMax(width, images, face, touch) }]}>
        {[...unitsOf(toolsFor(touch)).map((u) => u.map((t) => t.key)), ...(images ? [['image']] : [])].map((keys) => {
          const ghost = (key: string) => <View key={key} style={[styles.ghostChip, { width: face, height: face, borderColor: theme.c.controlBorder, backgroundColor: theme.c.controlBg }]} />;
          return keys.length === 1 ? (
            ghost(keys[0])
          ) : (
            <View key={keys[0]} style={[styles.unit, styles.ghostUnit]}>
              {keys.map(ghost)}
            </View>
          );
        })}
      </View>
      <View style={[styles.ghostField, { minHeight, borderColor: theme.c.controlEdge, backgroundColor: theme.c.surface }]}>
        <Text style={{ fontFamily: FONT.ui, fontSize: TYPE.input, lineHeight: LINE.input, color: theme.c.muted }}>{FIELD_PLACEHOLDER}</Text>
      </View>
    </View>
  );
}

export interface MarkdownFieldHandle {
  /** Focus with the caret (or a selection) at [start, end] – default the end of the text; `keepScroll`: the page stays (web). */
  focusAt(start?: number, end?: number, keepScroll?: boolean): void;
  /** Where the next insert goes while the field has no focus (after switching into writing); null: none known (the end). */
  setSelection(sel: { start: number; end: number } | null): void;
  /** The last reported selection; null before any. */
  selection(): { start: number; end: number } | null;
  /**
   * r13-u14: the centre of the drawn line at `offset`, from the field's top (px) – the styled web field knows it; undefined where
   * only a share of the height is known (the textarea, natively); null while the styled field has not drawn that line yet.
   */
  lineY?(offset: number): number | null | undefined;
  /** r13-u3: a toolbar button by its key (the keys of MarkdownToolChips) – for a toolbar the host draws elsewhere (`toolbar="none"`). */
  runTool?(key: string): void;
  /** r13-u3: the field has the focus (again – a commit that moved it in the page gives it back). */
  hasFocus?(): boolean;
}

/**
 * The toolbar's chips (the field's own toolbar and one a host draws elsewhere, r13-u3): `onTool` gets the button's key. By touch
 * (`touch`, default the pointer now) with „Einrücken“ and „Ausrücken“ after „Checkbox“ (r13-g16, G16-E6), the two as one group
 * that never wraps apart (R13-G16-B2).
 */
export function MarkdownToolChips({ theme, onTool, touch = isTouchPointer() }: { theme: Theme; onTool: (key: string) => void; touch?: boolean }) {
  const chip = (t: Tool) => <Chip key={t.key} theme={theme} icon={<t.Icon size={16} color={theme.c.ink2} />} accessibilityLabel={t.a11y} title={t.title} onPress={() => onTool(t.key)} />;
  return (
    <>
      {unitsOf(toolsFor(touch)).map((unit) =>
        unit.length === 1 ? (
          chip(unit[0])
        ) : (
          <View key={unit[0].key} style={styles.unit}>
            {unit.map(chip)}
          </View>
        ),
      )}
    </>
  );
}

export interface MarkdownFieldProps {
  value: string;
  /** A change typed, pasted or made by the toolbar or a key; the host refuses one by keeping `value` (the field shows it again). */
  onChangeText: (value: string) => void;
  minHeight: number;
  /** r13-u3: the field grows with its text up to this height, then scrolls inside (a document written in its pinboard card). */
  maxHeight?: number;
  /** The editor's width: the toolbar's rows are balanced at it. */
  width: number;
  /** Images in the text: the chip, pasting and dropping (r13-s6). */
  images: boolean;
  /** Strg/Cmd+E in the field (Lesen | Schreiben). */
  onModeKey: () => void;
  onFocus: () => void;
  onBlur: (to: FieldBlur) => void;
  /** Esc: the host saves and ends the writing (C-E14 (c)) – never discards. */
  onEscape: () => void;
  /** Layout of the field itself (the host keeps the place when switching). */
  onLayout?: (e: LayoutChangeEvent) => void;
  /** r13-u14: the reader step whose face and sizes the styled field takes (default the panel). */
  reader?: ReaderSize;
  /**
   * The reader's face (R13-U14-B5: a pinboard note reads and writes in the UI face, documents in serif). r13-ms1: the field writes
   * in the face its text reads in – a change of face between reading and writing moved every word (r13-g10: x ± 1 px).
   */
  family?: 'serif' | 'ui';
  /**
   * r13-u3 (a text written in its pinboard card): the field without a frame of its own – no border, ground, padding or focus ring –
   * its text where the card's reader stood (the card is the field; its ring shows the choice).
   */
  bare?: boolean;
  /** r13-u3: 'none' – the host draws the toolbar elsewhere (MarkdownToolChips, the handle's runTool); default the field's own. */
  toolbar?: 'inline' | 'none';
  /**
   * r13-g10 (G10-E2): 'card' – the read card's frame (hairline border, card radius, READ_CARD_FRAME padding; while writing the
   * border `accent`): the details write in the frame they read in, the text in the same place. Default the field's own frame.
   */
  frame?: 'field' | 'card';
  /** r13-u14: the styled web field measured its lines anew (the host keeps a remembered place, lineY). */
  onGeometry?: () => void;
  /**
   * r13-u14: the host's size limit in UTF-8 bytes – the styled field refuses a change over it before it lands and calls
   * `onTooLarge` (the textarea and the plain native field get the change and the host keeps its `value`).
   */
  maxBytes?: number;
  onTooLarge?: () => void;
}

const asElement = (node: unknown): HTMLElement | null => (node && typeof (node as HTMLElement).contains === 'function' ? (node as HTMLElement) : null);

export const MarkdownField = forwardRef<MarkdownFieldHandle, MarkdownFieldProps>(function MarkdownField({ value, onChangeText, minHeight, maxHeight, width, images, onModeKey, onFocus, onBlur, onEscape, onLayout, reader = 'panel', family = 'serif', bare = false, toolbar: toolbarAt = 'inline', frame = 'field', maxBytes, onTooLarge, onGeometry }, ref) {
  useRenderProbe('MarkdownField');
  const theme = useTheme();
  const inputRef = useRef<TextInput>(null);
  const boxRef = useRef<View>(null);
  const selection = useRef<{ start: number; end: number } | null>(null);
  /** The toolbar button `key` of the latest render (the handle's runTool, r13-u3). */
  const toolByKey = useRef<(key: string) => void>(() => undefined);
  /** Selection to set once the field shows a text set through React (an edit the browser refused as native edit). */
  const caretAfter = useRef<TextState | null>(null);
  /** Until then a blur belongs to the image picker (natively). */
  const pickerUntil = useRef(0);
  const [scrollContent, setScrollContent] = useState(0);
  const [mirrorContent, setMirrorContent] = useState(0);
  const lastMirror = useRef(0);
  const [imagesBusy, setImagesBusy] = useState(0);
  const chipFace = useTouchTarget().minSize;
  const touch = isTouchPointer();
  const barMax = toolbarMax(width, images, chipFace, touch);
  // r13-u14: styled writing (styledField.ts: on; the web keeps a way back to the textarea) – web CodeMirror 6, natively Text pieces
  const [styled] = useState(styledFieldOn);
  const styledWeb = styled && Platform.OS === 'web';
  const styledNative = styled && Platform.OS !== 'web' && value.length <= NATIVE_STYLED_MAX;
  const cmRef = useRef<CodeMirrorFieldHandle>(null);
  const look = useMemo(() => markdownLook(theme, reader, family), [theme, reader, family]);
  /**
   * Natively styled, a refused change (over `maxBytes`) stays in the native field – its Text pieces did not change, so nothing
   * tells it: the field is mounted anew with the host's text and gets the focus and caret back.
   */
  const [nativeMount, setNativeMount] = useState(0);
  /** The ref the writing comfort (HTML pasted, images) works on: the styled field's handle or the textarea. */
  const editRef = styledWeb ? cmRef : inputRef;
  const card = frame === 'card' && !bare;

  useImperativeHandle(
    ref,
    () => ({
      focusAt(start, end, keepScroll) {
        const a = Math.max(0, Math.min(value.length, start ?? value.length));
        const b = Math.max(a, Math.min(value.length, end ?? a));
        if (cmRef.current) {
          selection.current = { start: a, end: b };
          cmRef.current.focusAt(a, b, keepScroll);
          return;
        }
        const field = inputRef.current;
        if (!field) return;
        const node = asElement(field) as (HTMLElement & { focus(o?: FocusOptions): void }) | null;
        if (Platform.OS === 'web' && node && keepScroll) node.focus({ preventScroll: true });
        else field.focus();
        selection.current = { start: a, end: b };
        selectInField(field, a, b);
      },
      setSelection(sel) {
        selection.current = sel;
      },
      selection: () => selection.current,
      lineY: (offset) => cmRef.current?.lineY(offset),
      runTool: (key) => toolByKey.current(key),
      hasFocus: () => (cmRef.current ? cmRef.current.hasFocus() : !!inputRef.current?.isFocused()),
    }),
    [value],
  );

  // a text set through React (an edit the browser refused natively): its selection once the field shows it
  useLayoutEffect(() => {
    const want = caretAfter.current;
    if (!want || want.text !== value) return;
    caretAfter.current = null;
    selectInField(inputRef.current, want.start, want.end);
  }, [value]);

  // a refused change natively styled: the field again with the caret where it was
  useLayoutEffect(() => {
    if (nativeMount === 0) return;
    const sel = selection.current;
    inputRef.current?.focus();
    if (sel) selectInField(inputRef.current, sel.start, sel.end);
  }, [nativeMount]);

  const change = (next: string) => {
    if (styledNative && maxBytes !== undefined && utf8Size(next) > maxBytes) {
      onTooLarge?.();
      setNativeMount((n) => n + 1);
      return;
    }
    // native: a line break typed in a list line continues or ends the list (web: the Enter key, onFieldKey)
    if (Platform.OS !== 'web' && selection.current && selection.current.start === selection.current.end) {
      const list = listEnterFromChange(value, selection.current.start, next);
      if (list) {
        caretAfter.current = list;
        selection.current = { start: list.start, end: list.end };
        next = list.text;
      }
    }
    onChangeText(next);
  };

  /** Applies an edit of the core: on the web as one native edit (the field reports it), else through the text state. */
  const applyEdit = (next: TextState) => {
    if (cmRef.current) {
      cmRef.current.apply(next);
      return;
    }
    if (applyTextEdit(inputRef.current, next)) return;
    caretAfter.current = next;
    selection.current = { start: next.start, end: next.end };
    onChangeText(next.text);
  };

  // HTML from the clipboard as Markdown (web)
  usePasteAsMarkdown(editRef, true, applyEdit);
  // r13-s6: images – pasted, dropped on the field (web) or picked; made into media, their links go in at the selection. While
  // they are made smaller a quiet line says so (R13-S6-B2); a pasted text with `data:` images gets the app's links (R13-S6-B4)
  const pickImages = useImageInput(
    editRef,
    images,
    {
      add: (inputs, source) => addImages(inputs, source),
      convertText: async (pasted) => (await dataImagesToMedia(pasted, 'paste')).markdown,
      onBusy: setImagesBusy,
      // the hook keeps the handlers of the latest render: `value` is the text now
      current: () => ({ text: value, start: selection.current?.start ?? value.length, end: selection.current?.end ?? value.length }),
    },
    applyEdit,
  );

  /** Keys in the field (web; p16a requirement 4b, U-E2): bold, italic, link, headings, lists, indentation, Lesen | Schreiben. */
  const onFieldKey = (e: unknown) => {
    if (Platform.OS !== 'web') return;
    const ev = e as { nativeEvent: KeyboardEvent; target: HTMLTextAreaElement; preventDefault(): void };
    const field = ev.target;
    if (!field || typeof field.selectionStart !== 'number') return;
    const cmd = editorKeyCommand(ev.nativeEvent, { text: field.value, start: field.selectionStart, end: field.selectionEnd });
    if (!cmd) return;
    ev.preventDefault();
    if (cmd.kind === 'mode') {
      onModeKey();
      return;
    }
    if (cmd.next.text === field.value) {
      field.setSelectionRange(cmd.next.start, cmd.next.end);
      return;
    }
    applyEdit(cmd.next);
  };

  /** The current text and selection (the field's own on the web, else the last reported one; without one the end). */
  const current = (): TextState => {
    // the styled field: its text, the selection it last reported (or the one the host set while it had no focus)
    if (cmRef.current) {
      const { text } = cmRef.current.state();
      const sel = selection.current ?? { start: text.length, end: text.length };
      return { text, start: Math.max(0, Math.min(text.length, sel.start)), end: Math.max(0, Math.min(text.length, sel.end)) };
    }
    const field = Platform.OS === 'web' ? (inputRef.current as unknown as HTMLTextAreaElement | null) : null;
    if (field && typeof field.selectionStart === 'number') return { text: field.value, start: field.selectionStart, end: field.selectionEnd };
    const sel = selection.current ?? { start: value.length, end: value.length };
    return { text: value, start: Math.max(0, Math.min(value.length, sel.start)), end: Math.max(0, Math.min(value.length, sel.end)) };
  };

  /**
   * A toolbar button: a snippet at the selection (replacing it) or an edit of the core – the field takes the focus back first, so
   * on the web the edit goes in as one native edit (the browser's text undo keeps it).
   */
  const runTool = (action: ToolAction) => {
    const now = current();
    inputRef.current?.focus();
    if ('edit' in action) {
      const next = action.edit(now);
      // r13-g16: an edit that changes nothing (Einrücken outside a list, on a list's first item) keeps the field and its caret
      if (next.text === now.text) {
        if (cmRef.current) cmRef.current.focusAt(next.start, next.end, true);
        else selectInField(inputRef.current, next.start, next.end);
        return;
      }
      applyEdit(next);
      return;
    }
    const start = Math.min(now.start, now.end);
    const end = Math.max(now.start, now.end);
    const before = now.text.slice(0, start);
    const pad = before.length > 0 && !before.endsWith('\n') && !action.insert.startsWith('\n') ? ' ' : '';
    const caret = start + pad.length + action.insert.length;
    applyEdit({ text: before + pad + action.insert + now.text.slice(end), start: caret, end: caret });
  };
  const runToolKey = (key: string) => {
    const tool = TOOLBAR.find((t) => t.key === key);
    if (tool) runTool(tool.action);
  };
  useLayoutEffect(() => {
    toolByKey.current = runToolKey;
  });

  /** r13-u14: the same keys in the styled web field (before its own keys); true: taken. */
  const onStyledKey = (e: KeyboardEvent): boolean => {
    const cm = cmRef.current;
    if (!cm || !mayBeEditorKey(e)) return false;
    const now = current();
    const cmd = editorKeyCommand(e, now);
    if (!cmd) return false;
    e.preventDefault();
    if (cmd.kind === 'mode') onModeKey();
    else if (cmd.next.text === now.text) cm.focusAt(cmd.next.start, cmd.next.end, true);
    else cm.apply(cmd.next);
    return true;
  };

  const onPickImages = () => {
    pickerUntil.current = Date.now() + PICKER_HOLD_MS;
    pickImages();
  };

  const blurTarget = (e: unknown): FieldBlur => {
    if (Platform.OS !== 'web') return Date.now() < pickerUntil.current ? 'own' : 'away';
    const to = (e as { relatedTarget?: unknown } | undefined)?.relatedTarget;
    const box = asElement(boxRef.current);
    if (to && box && box.contains(to as Node)) return 'own';
    if (typeof document !== 'undefined' && !document.hasFocus()) return 'window';
    return 'away';
  };

  const onMirrorLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h < lastMirror.current) setScrollContent(0);
    lastMirror.current = h;
    setMirrorContent(h);
  };

  const toolbar = (
    <View style={[styles.toolbar, { maxWidth: barMax }, USE_ACCESSORY && { backgroundColor: theme.c.surface2, padding: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.c.border }]}>
      <MarkdownToolChips theme={theme} onTool={runToolKey} touch={touch} />
      {images ? <Chip theme={theme} icon={<ImagePlus size={16} color={theme.c.ink2} />} accessibilityLabel="Bild einfügen" onPress={onPickImages} /> : null}
    </View>
  );
  // r13-u3: a host that draws the toolbar elsewhere (the pinboard card: above it) – natively on iOS it stays above the keyboard
  const ownToolbar = toolbarAt === 'inline' || USE_ACCESSORY;

  return (
    <View ref={boxRef} style={bare ? styles.wrapBare : styles.wrap} {...FIELD_MARK}>
      {!ownToolbar ? null : USE_ACCESSORY ? <InputAccessoryView nativeID={ACCESSORY_ID}>{toolbar}</InputAccessoryView> : toolbar}
      {/* R13-S6-B2: while pictures are made smaller (up to a second for a large photo) a quiet line under the toolbar says so */}
      {imagesBusy > 0 ? (
        <Text style={[styles.busyText, { color: theme.c.muted, fontFamily: FONT.ui }]} accessibilityLiveRegion="polite" {...BUSY_MARK}>
          {imagesBusy === 1 ? 'Bild wird eingefügt …' : `${imagesBusy} Bilder werden eingefügt …`}
        </Text>
      ) : null}
      {MIRROR_HEIGHT && !styledWeb ? (
        // r14-kt: PlainText – it wraps as the textarea does (no break after „/“), its zero-width space stays a character
        <PlainText onLayout={onMirrorLayout} style={[styles.mirror, card && styles.mirrorCard, { fontFamily: FONT.ui }, MIRROR_HIDDEN]}>
          {value + CARET_LINE}
        </PlainText>
      ) : null}
      {styledWeb ? (
        <CodeMirrorField
          ref={cmRef}
          value={value}
          onChangeText={onChangeText}
          onSelectionChange={(sel) => {
            selection.current = sel;
          }}
          theme={theme}
          look={look}
          minHeight={minHeight}
          maxHeight={maxHeight}
          bare={bare}
          card={card}
          placeholder={FIELD_PLACEHOLDER}
          accessibilityLabel="Dokument"
          onFocus={() => {
            pickerUntil.current = 0;
            onFocus();
          }}
          onBlur={(e) => onBlur(blurTarget(e))}
          onEscape={onEscape}
          onKeyDown={onStyledKey}
          onLayout={onLayout}
          maxBytes={maxBytes}
          onTooLarge={onTooLarge}
          onGeometry={onGeometry}
        />
      ) : (
        <Field
          ref={inputRef}
          key={nativeMount}
          theme={theme}
          multiline
          // r13-g1: a bare field has no border – adding one would grow it by 2 px with every content size it reports (a textarea's
          // scrollHeight is never below its own height: a field filling its card grew until React stopped it)
          minHeight={grown(Math.max(minHeight, Math.ceil(Math.max(scrollContent, mirrorContent)) + (bare ? 0 : 2 * FIELD_BORDER)), maxHeight)}
          style={[maxHeight !== undefined ? { maxHeight } : null, bare ? styles.fieldBare : card ? styles.fieldCard : null]}
          // r13-u14: natively styled, the text is the field's Text pieces instead of `value` (joined they are the text)
          value={styledNative ? undefined : value}
          onChangeText={change}
          onLayout={onLayout}
          onContentSizeChange={MIRROR_HEIGHT ? (e) => setScrollContent(e.nativeEvent.contentSize.height) : undefined}
          onSelectionChange={(e) => {
            selection.current = e.nativeEvent.selection;
          }}
          onFocus={() => {
            pickerUntil.current = 0;
            onFocus();
          }}
          onKeyPress={onFieldKey}
          onBlur={(e) => onBlur(blurTarget(e))}
          inputAccessoryViewID={USE_ACCESSORY ? ACCESSORY_ID : undefined}
          // Esc saves and ends the writing (C-E14 (c), D18): never discards a long document
          onCancel={onEscape}
          placeholder={FIELD_PLACEHOLDER}
          accessibilityLabel="Dokument"
        >
          {styledNative ? <StyledMarkdownText text={value} look={look} /> : null}
        </Field>
      )}
    </View>
  );
});

// Web only: visibility keeps the mirror out of sight, search and assistive tech, but it still measures
const MIRROR_HIDDEN = { visibility: 'hidden' } as object;

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  // r13-u3: a field without a frame of its own (a text written in its pinboard card) – its toolbar is drawn by the host
  wrapBare: { gap: 0 },
  // r13-g1 (G1-E4): the text cursor over all of the plain field too (its card around it shows the hand)
  fieldBare: { borderWidth: 0, paddingHorizontal: 0, paddingVertical: 0, backgroundColor: 'transparent', ...((Platform.OS === 'web' ? { boxShadow: 'none', cursor: 'text' } : {}) as object) },
  // r13-g10: the read card's radius and padding (the plain field: the textarea, natively the TextInput)
  fieldCard: { borderRadius: RADIUS.control, paddingHorizontal: READ_CARD_FRAME.inset, paddingVertical: READ_CARD_FRAME.pad },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: TOOLBAR_GAP },
  // R13-G16-B2: chips that stay together in a wrapping toolbar (the same gap inside as between the units)
  unit: { flexDirection: 'row', gap: TOOLBAR_GAP },
  busyText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  // the stand-ins until the editor is there look like Chip and Field, or the form twitches when it loads
  ghostChip: { alignSelf: 'center', borderRadius: RADIUS.control, borderWidth: 1 },
  ghostUnit: { alignSelf: 'center' },
  ghostField: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: RADIUS.control, borderWidth: 1 },
  mirror: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingHorizontal: 12 + FIELD_BORDER,
    paddingVertical: 10,
    fontSize: TYPE.input,
    lineHeight: LINE.input,
    pointerEvents: 'none',
  },
  mirrorCard: { paddingHorizontal: READ_CARD_FRAME.inset + FIELD_BORDER, paddingVertical: READ_CARD_FRAME.pad },
});
