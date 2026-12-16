// The styled writing field on the web (r13-u14 requirement 1; U-E16, N069): CodeMirror 6 in
// the place of the textarea. The text is the document's Markdown exactly as typed – nothing hidden, nothing converted, what is
// saved is byte for byte what the field holds. Line breaks are `\n` as in the textarea: a pasted `\r\n` (the Windows clipboard)
// becomes `\n` as the textarea's value does, and as the app keeps every document (normalizeImported in markdownImport.ts) – so
// string offsets and editor positions are the same. How it looks comes from the rules in src/core/domain/markdownStyle.ts,
// asked only for the lines on screen (a 200-kB document styles a few dozen lines per keystroke), in the look of markdownLook.ts.
// CodeMirror keeps its own undo history: Strg/Cmd+Z in the field, and the browser's own undo (Bearbeiten → Rückgängig, the
// context menu: `beforeinput` historyUndo) runs the same history; an edit of the toolbar or a key goes in as one step.
// Language: the reader's parser wrapped as a CodeMirror language – parsed incrementally, the rest of a large text in the
// background (no long task). Caret and selection stay the browser's (IME, dictation, spell check like the textarea).
// Like the textarea it replaced (r13-u14 building-in): a text the host sets (a document loaded, a foreign version adopted, a
// draft discarded) starts a new undo history – Strg+Z never brings back a text that was not typed here (R13-U14-B2); a change
// over `maxBytes` is refused before it lands (the textarea's controlled value restores itself; here the change never happens);
// the handle is an EditableField (HTML pasted as Markdown, images – textEdit.web.ts – listen before CodeMirror's own handlers);
// the content element answers scripts like a textarea (value, selectionStart/End, setSelectionRange: the specs and the
// measuring tools read the field the same way). Marks and inline code sit in the line box of the body text (line-height 1):
// a line keeps its height when it becomes a heading or gets a mark while typing (R13-U14-B1).

import { historyKeymap, insertNewline, redo, standardKeymap } from '@codemirror/commands';
import { defineLanguageFacet, Language, syntaxTree } from '@codemirror/language';
import { Compartment, EditorState, Prec, type Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, keymap, placeholder, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';

import type { TextState } from '@/core/domain/markdownEdit';
import { type LineStyle, markdownStyleParser, markdownStyles, type SpanStyle } from '@/core/domain/markdownStyle';
import { useRenderProbe } from '@/dev/renderProbe';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import type { CodeMirrorFieldHandle, CodeMirrorFieldProps } from './codeMirrorFieldTypes';
import { clampTo, FROM_HOST, historyIn, hostText, oneEdit, sizeLimit } from './codeMirrorText';
import { LIST_LEVEL_WIDTH, type MarkdownLook, READ_CARD_FRAME, SPACE_EM, type TextLook } from './markdownLook';

export type { CodeMirrorFieldHandle, CodeMirrorFieldProps } from './codeMirrorFieldTypes';

/** The app's Markdown as a CodeMirror language (the same parser as the native pieces). */
const MARKDOWN = new Language(defineLanguageFacet(), markdownStyleParser, [], 'markdown');

const LINE_STYLES: readonly LineStyle[] = ['h1', 'h2', 'h3', 'quote', 'code', 'table'];
const SPAN_STYLES: readonly Exclude<SpanStyle, 'indent'>[] = ['mark', 'strong', 'em', 'strike', 'code', 'link', 'done'];
const LINE_DECO = Object.fromEntries(LINE_STYLES.map((s) => [s, Decoration.line({ class: `cm-md-l-${s}` })])) as Record<LineStyle, Decoration>;
const SPAN_DECO = Object.fromEntries(SPAN_STYLES.map((s) => [s, Decoration.mark({ class: `cm-md-${s}` })])) as Record<Exclude<SpanStyle, 'indent'>, Decoration>;

/**
 * r13-g16 (G16-E5): a sub-item's indentation – `--md-ind` is its level per space; the theme turns it into the letter spacing
 * that draws the spaces as wide as the reader indents the level (LIST_LEVEL_WIDTH). One decoration per level and length.
 */
const INDENT_DECO = new Map<string, Decoration>();
function indentDeco(level: number, chars: number): Decoration {
  const key = `${level}/${chars}`;
  let deco = INDENT_DECO.get(key);
  if (!deco) {
    deco = Decoration.mark({ class: 'cm-md-indent', attributes: { style: `--md-ind: ${level / chars}` } });
    INDENT_DECO.set(key, deco);
  }
  return deco;
}

/** Width of a space in px in `fontFamily` at `fontSize` (a canvas measures it; without one SPACE_EM of the size). */
function spaceWidth(fontFamily: string, fontSize: number): number {
  const ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext?.('2d');
  if (!ctx) return SPACE_EM * fontSize;
  ctx.font = `${fontSize}px ${fontFamily}`;
  const w = ctx.measureText(' ').width;
  return w > 0 ? w : SPACE_EM * fontSize;
}

/** Line height of the quieter, smaller pieces: inside the body's line box, never taller than it (R13-U14-B1). */
const INLINE_LINE = '1';


/** Decorations of the lines on screen: line styles per line, stretches as marks. */
function styleDecorations(view: EditorView): DecorationSet {
  const tree = syntaxTree(view.state);
  const doc = view.state.doc;
  const ranges: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    const styles = markdownStyles(tree, (a, b) => doc.sliceString(a, b), from, to);
    for (const l of styles.lines) {
      const first = Math.max(l.from, from);
      const last = Math.min(Math.max(l.from, l.to - 1), to);
      for (let pos = doc.lineAt(first).from; pos <= last; ) {
        const line = doc.lineAt(pos);
        ranges.push(LINE_DECO[l.style].range(line.from));
        pos = line.to + 1;
      }
    }
    for (const s of styles.spans) ranges.push((s.style === 'indent' ? indentDeco(s.level ?? 1, s.to - s.from) : SPAN_DECO[s.style]).range(s.from, s.to));
  }
  return Decoration.set(ranges, true);
}

const stylePlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    tree: unknown;
    constructor(view: EditorView) {
      this.tree = syntaxTree(view.state);
      this.decorations = styleDecorations(view);
    }
    update(u: ViewUpdate) {
      // the tree grows in the background after a large paste: restyled once it reaches the lines on screen
      const tree = syntaxTree(u.state);
      if (!u.docChanged && !u.viewportChanged && tree === this.tree) return;
      this.tree = tree;
      this.decorations = styleDecorations(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

const px = (n: number) => `${n}px`;

/** A look as CSS properties. */
function css(l: TextLook): Record<string, string> {
  const out: Record<string, string> = {};
  if (l.fontFamily) out.fontFamily = l.fontFamily;
  if (l.fontSize) out.fontSize = px(l.fontSize);
  if (l.lineHeight) out.lineHeight = px(l.lineHeight);
  if (l.color) out.color = l.color;
  if (l.fontWeight) out.fontWeight = l.fontWeight;
  if (l.fontStyle) out.fontStyle = l.fontStyle;
  if (l.textDecorationLine) out.textDecoration = l.textDecorationLine;
  if (l.backgroundColor) out.backgroundColor = l.backgroundColor;
  return out;
}

/**
 * The field's look as CodeMirror theme: the frame of `Field` (border, focus ring, padding), the text of markdownLook. With
 * `maxHeight` (r13-u3) the editor grows up to it and its scroller scrolls inside (CodeMirror's documented way: a height limit on
 * the editor, `overflow: auto` on `.cm-scroller`). r13-g10 `card` (G10-E2): the read card's frame instead – its hairline border,
 * radius and padding (READ_CARD_FRAME), the border `accent` with the focus ring while writing: the text stands where it was read.
 */
/** The class on the editor while its text scrolls inside it with more below (R14-GL6-G3: the fade over its last line). */
const MORE_BELOW = 'cm-more-below';
/** The fade's height there, of a line: the lower part of the last line shown (R14-GL6-G6: never the only line whole). */
const MORE_BELOW_FADE = 0.6;

/**
 * R14-GL6-G3: a bare field with a max height (the text written in a pinboard card of a fixed height) is a wanted scroll area –
 * `data-scrollarea` on its scroller (the design guard), its bar hidden by the theme – and says whether more text lies below.
 */
function markInnerScroll(view: EditorView, inner: boolean): void {
  const s = view.scrollDOM;
  if (inner) s.setAttribute('data-scrollarea', '1');
  else s.removeAttribute('data-scrollarea');
  view.dom.classList.toggle(MORE_BELOW, inner && s.scrollHeight - s.scrollTop - s.clientHeight > 1);
}

function lookTheme(theme: Theme, look: MarkdownLook, minHeight: number, maxHeight: number | undefined, bare: boolean, card: boolean) {
  const c = theme.c;
  // r13-u3 `bare`: the text where the card's reader stood – no border, ground, padding or ring (the card is the field)
  // r13-g1 (G1-E4, N098 V422): the text cursor over all of the field – its lines, empty lines and the free space below the
  // last one – whatever its host shows around it (a pinboard card written in shows the hand, which CSS would hand down to it)
  const frame: Record<string, string> = bare
    ? { color: look.base.color, backgroundColor: 'transparent', boxSizing: 'border-box', minHeight: px(minHeight), cursor: 'text' }
    : { color: look.base.color, backgroundColor: c.surface, border: `1px solid ${card ? c.border : c.controlEdge}`, borderRadius: px(RADIUS.control), boxSizing: 'border-box', minHeight: px(minHeight), cursor: 'text' };
  if (maxHeight !== undefined) frame.maxHeight = px(Math.max(minHeight, maxHeight));
  const inset = bare ? 0 : card ? READ_CARD_FRAME.inset : 12;
  const pad = bare ? 0 : card ? READ_CARD_FRAME.pad : 10;
  // r14-gl6 Nachbesserung (R14-GL6-G3): the text written in a pinboard card of a fixed height scrolls inside it without a bar of
  // its own (Windows drew its 15-px bar beside the text); where more text lies below, its last line fades as in the reader
  const inner = bare && maxHeight !== undefined;
  const fade = px(Math.round(look.base.lineHeight * MORE_BELOW_FADE));
  // a mask reads only the alpha: the ink token is opaque
  const mask = `linear-gradient(to bottom, ${c.ink} calc(100% - ${fade}), transparent)`;
  const rules: Record<string, Record<string, string>> = {
    '&': frame,
    '&.cm-focused': bare ? { outline: 'none' } : { outline: 'none', borderColor: c.accent, boxShadow: `0 0 0 3px ${c.accentSoft}` },
    '.cm-scroller': { ...css(look.base), flexGrow: '1', ...(maxHeight !== undefined ? { overflow: 'auto', overscrollBehavior: 'contain' } : {}), ...(inner ? { scrollbarWidth: 'none' } : {}) },
    ...(inner
      ? {
          [`&.${MORE_BELOW} .cm-scroller`]: { maskImage: mask, WebkitMaskImage: mask },
        }
      : {}),
    '.cm-content': { padding: `${pad}px 0`, minHeight: px(Math.max(0, minHeight - (bare ? 0 : 2))), boxSizing: 'border-box', caretColor: c.accent },
    '.cm-line': { padding: `0 ${inset}px` },
    '.cm-placeholder': { color: c.muted },
  };
  for (const s of LINE_STYLES) rules[`.cm-md-l-${s}`] = css(look.lines[s]);
  // the quote's bar where the other lines' text starts, its text a gap further in
  rules['.cm-md-l-quote'] = { ...rules['.cm-md-l-quote'], borderLeft: `${px(look.quoteBar.width)} solid ${look.quoteBar.color}`, marginLeft: px(inset), paddingLeft: px(look.quoteBar.gap) };
  for (const s of SPAN_STYLES) if (s !== 'mark') rules[`.cm-md-${s}`] = css(look.spans[s]);
  rules['.cm-md-code'] = { ...rules['.cm-md-code'], borderRadius: px(look.codeRadius), lineHeight: INLINE_LINE };
  // a mark is quiet and one step smaller than the text of its line; what lies inside a mark is a mark too
  rules['.cm-md-mark, .cm-md-mark *'] = { ...css(look.mark), fontSize: px(look.markSize([])), lineHeight: INLINE_LINE };
  rules['.cm-md-l-h1 .cm-md-mark, .cm-md-l-h1 .cm-md-mark *'] = { fontSize: px(look.markSize(['h1'])) };
  rules['.cm-md-l-h2 .cm-md-mark, .cm-md-l-h2 .cm-md-mark *'] = { fontSize: px(look.markSize(['h2'])) };
  // r13-g16 (G16-E5): a sub-item's spaces as wide as the reader indents its level – the letter spacing indentSpacing computes,
  // from the level per space the decoration carries and the measured space of the body face (the line height stays)
  const space = spaceWidth(look.base.fontFamily, look.base.fontSize);
  rules['.cm-md-indent'] = { letterSpacing: `max(0px, calc(var(--md-ind) * ${px(LIST_LEVEL_WIDTH)} - ${px(space)}))` };
  return EditorView.theme(rules, { dark: theme.name === 'deep' });
}

export const CodeMirrorField = forwardRef<CodeMirrorFieldHandle, CodeMirrorFieldProps>(function CodeMirrorField(props, ref) {
  useRenderProbe('CodeMirrorField');
  const { value, theme, look, minHeight, maxHeight, bare = false, card = false, onLayout } = props;
  const hostRef = useRef<View>(null);
  const viewRef = useRef<EditorView | null>(null);
  /** The text last reported to the host or taken from it. */
  const known = useRef(value);
  const latest = useRef(props);
  /** Esc gives up the focus: that blur belongs to ending the writing, not to the caller (as Field does). */
  const escaping = useRef(false);
  const themeSlot = useRef(new Compartment());
  /** The undo history: a text set by the host starts a new one (R13-U14-B2). */
  const historySlot = useRef(new Compartment());

  useLayoutEffect(() => {
    latest.current = props;
  });

  useLayoutEffect(() => {
    const parent = hostRef.current as unknown as HTMLElement | null;
    if (!parent || typeof parent.appendChild !== 'function') return;
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: value,
        extensions: [
          MARKDOWN,
          stylePlugin,
          historyIn(historySlot.current),
          // over the host's size limit: the change is refused before it lands (the selection maps back), the host says so
          sizeLimit(
            () => latest.current.maxBytes,
            () => latest.current.onTooLarge?.(),
          ),
          EditorView.lineWrapping,
          placeholder(latest.current.placeholder),
          // the textarea's writing aids stay (spell check, autocorrect and capitals like RN-Web's TextInput defaults)
          EditorView.contentAttributes.of({ 'aria-label': latest.current.accessibilityLabel, spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences' }),
          // the app's keys first (lists on Enter, Strg/Cmd+B/I/K/1/2/3/E), then Esc, then CodeMirror's undo and standard keys
          Prec.high(EditorView.domEventHandlers({ keydown: (e) => latest.current.onKeyDown?.(e) ?? false })),
          keymap.of([
            {
              key: 'Escape',
              run: (v) => {
                escaping.current = true;
                latest.current.onEscape();
                v.contentDOM.blur();
                return true;
              },
            },
            // a plain line break like the textarea (no indentation copied)
            { key: 'Enter', run: insertNewline },
            // redo also with Strg+Umschalt+Z as in the textarea (CodeMirror binds it on macOS and Linux only; Windows took it as undo)
            { key: 'Mod-Shift-z', run: redo, preventDefault: true },
            ...historyKeymap,
            ...standardKeymap,
          ]),
          EditorView.domEventHandlers({
            focus: () => {
              escaping.current = false;
              latest.current.onFocus();
              return false;
            },
            blur: (e) => {
              if (escaping.current) {
                escaping.current = false;
                return false;
              }
              latest.current.onBlur(e);
              return false;
            },
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.annotation(FROM_HOST))) {
              const text = u.state.sliceDoc();
              known.current = text;
              latest.current.onChangeText(text);
            }
            if (u.docChanged || u.selectionSet) {
              const main = u.state.selection.main;
              latest.current.onSelectionChange?.({ start: main.from, end: main.to });
            }
            if (u.geometryChanged) latest.current.onGeometry?.();
            if (u.geometryChanged || u.docChanged || u.viewportChanged) markInnerScroll(u.view, (latest.current.bare ?? false) && latest.current.maxHeight !== undefined);
          }),
          themeSlot.current.of(lookTheme(latest.current.theme, latest.current.look, latest.current.minHeight, latest.current.maxHeight, latest.current.bare ?? false, latest.current.card ?? false)),
        ],
      }),
    });
    viewRef.current = view;
    // R14-GL6-G3: the fade over the last line follows the scrolling inside (a class, no render)
    const onScroll = () => markInnerScroll(view, (latest.current.bare ?? false) && latest.current.maxHeight !== undefined);
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true });
    // the content element answers scripts like the textarea it replaced (specs, measuring tools); the field itself never reads it.
    // r13-u3: its selection can be set like a textarea's too – React restores the focused element's selection that way when a
    // commit moved it in the page (a pinboard card dragged while written in comes to the front: its node moves, the focus is
    // lost and given back); without a setter that threw and the field stayed without focus
    const at = (v: number) => clampTo(view.state.doc.length, v);
    Object.defineProperties(view.contentDOM, {
      value: { configurable: true, get: () => view.state.sliceDoc() },
      selectionStart: {
        configurable: true,
        get: () => view.state.selection.main.from,
        set: (v: number) => view.dispatch({ selection: { anchor: at(v), head: Math.max(at(v), view.state.selection.main.to) } }),
      },
      selectionEnd: {
        configurable: true,
        get: () => view.state.selection.main.to,
        set: (v: number) => view.dispatch({ selection: { anchor: Math.min(view.state.selection.main.from, at(v)), head: at(v) } }),
      },
      setSelectionRange: {
        configurable: true,
        value: (a: number, b: number) => {
          const length = view.state.doc.length;
          view.dispatch({ selection: { anchor: clampTo(length, a), head: clampTo(length, b) } });
        },
      },
    });
    return () => {
      view.scrollDOM.removeEventListener('scroll', onScroll);
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one editor per mount; its text follows `value` below
  }, []);

  // the host's text (a document loaded, a foreign version adopted, a draft discarded): into the editor as the smallest
  // replacement, not as typing – and, as a value set on the textarea does, with a new undo history (R13-U14-B2)
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view || value === known.current) return;
    known.current = value;
    const specs = hostText(view.state, value, historySlot.current);
    if (specs) for (const spec of specs) view.dispatch(spec);
  }, [value]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: themeSlot.current.reconfigure(lookTheme(theme, look, minHeight, maxHeight, bare, card)) });
    markInnerScroll(view, bare && maxHeight !== undefined);
  }, [theme, look, minHeight, maxHeight, bare, card]);

  /** `next` as one edit (one step of the undo of its own, R13-U14-B6); the field reports the new text like typing. */
  const apply = (next: TextState) => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch(oneEdit(view.state, next));
    // a toolbar button took the focus: it comes back with the edit (the textarea path focuses first)
    if (!view.hasFocus) view.focus();
  };

  useImperativeHandle(
    ref,
    () => ({
      get value() {
        return viewRef.current?.state.sliceDoc() ?? known.current;
      },
      get selectionStart() {
        return viewRef.current?.state.selection.main.from ?? 0;
      },
      get selectionEnd() {
        return viewRef.current?.state.selection.main.to ?? 0;
      },
      get isConnected() {
        return !!viewRef.current?.dom.isConnected;
      },
      focus() {
        viewRef.current?.focus();
      },
      listen(type, fn) {
        const host = hostRef.current as unknown as HTMLElement | null;
        if (!host?.addEventListener) return () => {};
        // capturing on the host: before CodeMirror's own handlers on its content (a handled event is skipped there)
        host.addEventListener(type, fn as EventListener, true);
        return () => host.removeEventListener(type, fn as EventListener, true);
      },
      edit(next) {
        apply(next);
        return true;
      },
      focusAt(start, end) {
        const view = viewRef.current;
        if (!view) return;
        const length = view.state.doc.length;
        // the page stays as the textarea's focus left it: the host keeps the place (U1 anchor) – „Schreiben“ puts the caret at
        // the end of a long text without jumping there
        view.dispatch({ selection: { anchor: clampTo(length, start), head: clampTo(length, end) } });
        view.focus();
      },
      state(): TextState {
        const view = viewRef.current;
        if (!view) return { text: known.current, start: known.current.length, end: known.current.length };
        const main = view.state.selection.main;
        return { text: view.state.sliceDoc(), start: main.from, end: main.to };
      },
      apply,
      hasFocus: () => !!viewRef.current?.hasFocus,
      lineY(offset) {
        const view = viewRef.current;
        const host = hostRef.current as unknown as HTMLElement | null;
        if (!view || !host?.getBoundingClientRect) return undefined;
        const pos = clampTo(view.state.doc.length, offset);
        // drawn: its rectangle; else not known yet (R13-U1-B2: the height map's estimate is far off for wrapped lines not measured
        // yet – the host waits for CodeMirror's measuring, onGeometry)
        const at = view.coordsAtPos(pos);
        return at ? (at.top + at.bottom) / 2 - host.getBoundingClientRect().top : null;
      },
    }),
    // one handle per mount: it reads the editor through its refs
    [],
  );

  return <View ref={hostRef} style={{ alignSelf: 'stretch' }} onLayout={onLayout as ((e: LayoutChangeEvent) => void) | undefined} {...HOST_MARK} />;
});

/** `data-markdowninput="styled"` on the host (tests, measurement). */
const HOST_MARK = { dataSet: { markdowninput: 'styled' } } as object;
