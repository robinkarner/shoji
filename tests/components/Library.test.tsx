// r12c/p16a (Auftrag runde12-los-c, Paket 16a Anf. 2 und 6): the library row and the empty states of „Editor & Dateien“ –
// the row shows title, preview or the excerpt around a hit, the relative time, up to two task chips („+ n“) and the colour cap of
// a note; a press opens in reading, a second press within the double-tap time in writing; the library explains itself when it is
// empty or a filter shows nothing; the editor without a document says what to do.

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { DocumentMeta } from '@/core/domain/types';
import { DocumentPane } from '@/ui/library/DocumentPane';
import { Library } from '@/ui/library/Library';
import { LibraryRow, type LibraryRowProps, rowHeight } from '@/ui/library/LibraryRow';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { useLibraryUi } from '@/ui/state/libraryUi';

import { makeTheme } from './helpers';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
// the library's actions navigate (the route doc/[id], goToItem); the component tests never do
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/dateien',
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native-enriched-markdown', () => {
  throw new Error('no native Markdown renderer in Jest');
});

const theme = makeTheme('lite');
const meta = (over: Partial<DocumentMeta> = {}): DocumentMeta => ({
  id: 'doc-1',
  title: 'Packliste Wandern',
  ownTitle: 'Packliste Wandern',
  kind: 'document',
  createdAt: 0,
  updatedAt: 0,
  size: 120,
  preview: 'Regenjacke Erste Hilfe',
  ...over,
});

async function row(over: Partial<LibraryRowProps> = {}) {
  const onOpen = jest.fn();
  const onMenu = jest.fn();
  const props: LibraryRowProps = { meta: meta(), theme, selected: false, when: 'vor 2 h', tasks: [], cards: 0, preview: 'Regenjacke Erste Hilfe', touch: false, onOpen, onMenu, ...over };
  await render(<LibraryRow {...props} />);
  return { onOpen, onMenu };
}

describe('LibraryRow', () => {
  it('shows title, preview and time; its name says kind, title and change', async () => {
    await row();
    expect(screen.getByText('Packliste Wandern')).toBeTruthy();
    expect(screen.getByText('Regenjacke Erste Hilfe')).toBeTruthy();
    expect(screen.getByText('vor 2 h')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dokument: Packliste Wandern, geändert vor 2 h' })).toBeTruthy();
  });

  it('up to two task chips, the rest counted; the row is a line higher with chips', async () => {
    await row({ tasks: ['Laufen 5 km', 'Einkauf', 'Arzt'] });
    expect(screen.getByText('Laufen 5 km')).toBeTruthy();
    expect(screen.getByText('Einkauf')).toBeTruthy();
    expect(screen.queryByText('Arzt')).toBeNull();
    expect(screen.getByText('+ 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: /hängt an 3 Aufgaben$/ })).toBeTruthy();
    expect(rowHeight(true, false)).toBeGreaterThan(rowHeight(false, false));
    expect(rowHeight(false, true)).toBeGreaterThanOrEqual(44);
  });

  it('r12c/p17c: on pinboards the title line shows the pinboard symbol with the number of cards; its name says it', async () => {
    await row({ cards: 2 });
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dokument: Packliste Wandern, geändert vor 2 h, liegt auf 2 Pinnwänden' })).toBeTruthy();
  });

  it('r12c/p17c: on no pinboard there is no number', async () => {
    await row({ cards: 0 });
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.getByRole('button', { name: 'Dokument: Packliste Wandern, geändert vor 2 h' })).toBeTruthy();
  });

  it('an excerpt around a content hit takes the place of the preview', async () => {
    await row({ snippet: { before: '… am ', match: 'Freitag', after: ' noch offen …' } });
    expect(screen.queryByText('Regenjacke Erste Hilfe')).toBeNull();
    expect(screen.getByText('Freitag')).toBeTruthy();
  });

  it('a press opens in reading, a second press within the double-tap time in writing', async () => {
    const { onOpen } = await row();
    const target = screen.getByRole('button', { name: /^Dokument: Packliste/ });
    await fireEvent.press(target, { nativeEvent: { timestamp: 1000 } });
    await fireEvent.press(target, { nativeEvent: { timestamp: 1200 } });
    await fireEvent.press(target, { nativeEvent: { timestamp: 3000 } });
    expect(onOpen.mock.calls).toEqual([
      ['doc-1', false],
      ['doc-1', true],
      ['doc-1', false],
    ]);
  });

  it('the open row offers its menu', async () => {
    const { onMenu } = await row({ selected: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Menü: Packliste Wandern' }));
    expect(onMenu).toHaveBeenCalledWith('doc-1', expect.anything());
  });
});

let n = 0;
beforeEach(async () => {
  setRepositoryForTests(createRepository(createDb(`library-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  useLibraryUi.setState({ selectedDocId: undefined, query: '', filter: 'all', intent: undefined });
  await act(async () => {
    await useAppStore.getState().init();
  });
});

describe('empty states', () => {
  it('an empty library explains where documents come from', async () => {
    // init may bring no documents; remove any so the library is empty
    const ids = [...useAppStore.getState().docIndex.keys()];
    await act(async () => {
      for (const id of ids) await useAppStore.getState().deleteDocument(id);
    });
    await render(<Library onOpen={() => {}} onStep={() => {}} />);
    // r14-gf17 (GF17 requirement 6, K15): the import's way is the menu „Ansicht“ at the top right (its button has no text since
    // r13-gk3) – never the overruled „Ansicht ›“ / „Ansicht ▾“
    // R14-GF17-G6: the bar shows the symbol of sliders there, no word – the hint names it
    expect(screen.getByText(/^Noch keine Dokumente\. Lege mit „\+ Neu“ eines an, hol Markdown-Dateien über das Menü „Ansicht“ hinter dem Reglersymbol rechts oben › „Markdown importieren …“ herein/)).toBeTruthy();
  });

  it('a filter without documents says so; the list shows the documents of the filter', async () => {
    // the start brings the seed's documents (some on tasks): a library with this one document only
    useAppStore.setState({ docIndex: new Map(), docLinks: new Map() });
    await act(async () => {
      await useAppStore.getState().createDocument({ kind: 'document', title: 'Nur ein Dokument', markdown: 'Text' });
    });
    await render(<Library onOpen={() => {}} onStep={() => {}} />);
    expect(screen.getByText('Nur ein Dokument')).toBeTruthy();
    await act(async () => {
      useLibraryUi.getState().setFilter('tasks');
    });
    expect(screen.getByText('Kein Dokument hängt an einer Aufgabe.')).toBeTruthy();
    // r14-gf17 (GF17 requirement 6, K15): no notes – the way is „+ Neu“ › „Neue Notiz“ (the button „+ Notiz“ went with r13-gk2)
    await act(async () => {
      useLibraryUi.getState().setFilter('notes');
    });
    expect(screen.getByText('Noch keine Notizen. „+ Neu“ › „Neue Notiz“ legt eine an.')).toBeTruthy();
  });

  it('the first search starts the plain-text index after the render, never inside it; the content hit shows its excerpt', async () => {
    useAppStore.setState({ docIndex: new Map(), docLinks: new Map() });
    await act(async () => {
      await useAppStore.getState().createDocument({ kind: 'document', title: 'Packliste', markdown: '# Packliste\n\n- Regenjacke\n- Stirnlampe' });
    });
    expect(useAppStore.getState().docTextStatus).not.toBe('ready');
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await render(<Library onOpen={() => {}} onStep={() => {}} />);
      await act(async () => {
        useLibraryUi.getState().setQuery('stirnlampe');
      });
      // a store update inside Library's render (the index build setting its status) warned „Cannot update a component …“
      expect(errors.mock.calls.filter((c) => String(c[0]).includes('Cannot update a component'))).toEqual([]);
      expect(await screen.findByText('Stirnlampe')).toBeTruthy();
      expect(screen.getByText(/1 Treffer/)).toBeTruthy();
    } finally {
      errors.mockRestore();
    }
  });

  it('the editor without a document: „Dokument wählen oder anlegen“', async () => {
    await render(<DocumentPane docId={undefined} place="view" />);
    expect(screen.getByText('Dokument wählen oder anlegen')).toBeTruthy();
  });
});
