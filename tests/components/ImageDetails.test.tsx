// The image details' frame (r13-s6 requirement 4; Nachbesserung r14-sz, R14-SZ-G4; G4 „kein Rahmen im Rahmen“): the frame holds
// the picture – at most 420 px high and then as wide as the picture, at the content's left edge. Before, it took the panel's whole
// width: at the pinboard's most (720–800 px) a picture capped in height stood with about 105 px of empty frame on either side.

import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import type { Asset } from '@/core/domain/types';
import { ImageDetails } from '@/ui/canvas/ImageDetails';
import { useAppStore } from '@/ui/state/appStore';

jest.mock('@/ui/markdown/useAssetMarkdown', () => ({
  ...jest.requireActual<object>('../../src/ui/markdown/useAssetMarkdown.ts'),
  // no bytes in the test: the frame shows its placeholder, its measures come from the asset
  useAssetUrl: () => undefined,
}));

function asset(width: number, height: number): Asset {
  return { id: 'a1', kind: 'image', mime: 'image/png', bytes: 40_000, width, height, origin: { source: 'paste' }, alt: 'Skizze', createdAt: 0, updatedAt: 0 } as Asset;
}

type Inst = { type: unknown; props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
const styleOf = (i: Inst) => StyleSheet.flatten(i.props.style as ViewStyle) as ViewStyle | undefined;

/** The frame: the one view that keeps the picture's proportions. */
function frameStyle(): ViewStyle {
  const root = (screen as unknown as { container: Inst }).container;
  const frames = root.queryAll((i) => typeof i.type === 'string' && styleOf(i)?.aspectRatio !== undefined);
  expect(frames.length).toBeGreaterThan(0);
  return styleOf(frames[0]) ?? {};
}

describe('ImageDetails: the frame holds the picture (R14-SZ-G4)', () => {
  it('512 × 384: at most 420 high, so at most 560 wide, at the left edge – no empty frame beside a picture capped in height', async () => {
    useAppStore.setState({ assets: new Map([['a1', asset(512, 384)]]) });
    await render(<ImageDetails assetId="a1" />);
    const f = frameStyle();
    expect(f.aspectRatio).toBeCloseTo(512 / 384, 5);
    expect(f.maxHeight).toBe(420);
    expect(f.maxWidth).toBeCloseTo(560, 5);
    expect(f.alignSelf).toBe('flex-start');
    expect(f.width).toBe('100%');
  });

  // r14-bf (P17): the panel's head is the details' – height, line, places; Sammelrunde 1.1-M (R14-BF-N2): the description shows
  // once, in its field – no bold title repeating it in the body
  it('in the side panel: a head of 48 px with its line and the word „Bild“, „Kartenmenü“ and „Schließen“ in it, the description once', async () => {
    useAppStore.setState({ assets: new Map([['a1', asset(512, 384)]]) });
    await render(<ImageDetails assetId="a1" onMenu={() => undefined} onClose={() => undefined} />);
    const word = screen.getByText('BILD');
    const head = word.parent!;
    expect(StyleSheet.flatten(head.props.style as ViewStyle)).toMatchObject({ height: 48, borderBottomWidth: 1, paddingLeft: 16, gap: 2 });
    const inHead = (label: string) => {
      let up = screen.getByLabelText(label).parent;
      while (up && up !== head) up = up.parent;
      return up === head;
    };
    expect(inHead('Kartenmenü')).toBe(true);
    expect(inHead('Schließen')).toBe(true);
    // the text stands once: as the field's value, never again as a title
    expect(screen.queryByText('Skizze')).toBeNull();
    expect(screen.getByLabelText('Beschreibung des Bildes').props.value).toBe('Skizze');
  });

  it('a long description stands once in the side panel (R14-BF-N2) – the field keeps it editable', async () => {
    const long = 'Skizze vom Fotobuch: aufgeschlagene Seiten mit Fotos vom See, vom Strand und vom Hafen';
    useAppStore.setState({ assets: new Map([['a1', { ...asset(512, 384), alt: long }]]) });
    await render(<ImageDetails assetId="a1" onMenu={() => undefined} onClose={() => undefined} />);
    expect(screen.queryAllByText(long)).toHaveLength(0);
    const field = screen.getByLabelText('Beschreibung des Bildes');
    expect(field.props.value).toBe(long);
    expect(field.props.editable).not.toBe(false);
  });

  it('on the image’s page (no „Schließen“ of its own): no second head, no title, no menu – the route’s head has both', async () => {
    useAppStore.setState({ assets: new Map([['a1', asset(512, 384)]]) });
    await render(<ImageDetails assetId="a1" />);
    expect(screen.queryByText('BILD')).toBeNull();
    expect(screen.queryByText('Skizze')).toBeNull();
    expect(screen.queryByLabelText('Kartenmenü')).toBeNull();
    expect(screen.queryByLabelText('Schließen')).toBeNull();
  });

  it('a wide picture (2:1) keeps the panel width up to 840 px – unchanged in every stage of the panel', async () => {
    useAppStore.setState({ assets: new Map([['a1', asset(2048, 1024)]]) });
    await render(<ImageDetails assetId="a1" />);
    expect(frameStyle().maxWidth).toBeCloseTo(840, 5);
  });
});
