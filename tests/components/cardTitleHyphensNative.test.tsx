// r14-na (Auftrag runde14-1.0.2-teil-a, Paket NA Anf. 1; R14-L1; „Nativ zuerst“): the native measurement (src/ui/common/
// measureText.ts, jest-expo renders as iOS) sets soft hyphens in a card's title below 60 px too – the title wraps whole, so without
// them a word in a narrow card (a compartment's frame or a project's stage on the iPad across: 50 px) broke between two letters;
// the calendar's texts, which cut („…“), keep the 60-px floor (SI-E4, R13-U2-B4). The patterns load natively on the first need.

import { describe, expect, it } from '@jest/globals';
import { Platform } from 'react-native';

import { hyphenFloor, MIN_TEXT_WIDTH, SOFT_HYPHEN } from '@/core/layout/hyphenation';
import { shownText, shownTitle } from '@/ui/common/measureText';

const TITLE = 'Steuererklärung vorbereiten';
const plain = (s: string) => s.split(SOFT_HYPHEN).join('');

describe('R14-L1 natively: card titles hyphenate at every width, the calendar keeps its floor', () => {
  it('runs as the iOS app (the native measureText, not measureText.web)', () => {
    expect(Platform.OS).toBe('ios');
  });

  it('a card title of 50 px (a stage on the iPad across) gets soft hyphens, the text stays the title', () => {
    const shown = shownTitle(TITLE, 50);
    expect(shown).toContain(SOFT_HYPHEN);
    expect(plain(shown)).toBe(TITLE);
    expect(shown.startsWith(`Steu${SOFT_HYPHEN}er`)).toBe(true);
  });

  it('a calendar text of 50 px (a narrow block: whole words, else „…“) gets none', () => {
    expect(shownText(TITLE, 50, 'chip')).toBe(TITLE);
    expect(shownText(TITLE, 50, 'chipBold')).toBe(TITLE);
  });

  it('the floors: a card wraps (0), the calendar cuts (60 px)', () => {
    expect(hyphenFloor('wraps')).toBe(0);
    expect(hyphenFloor('cuts')).toBe(MIN_TEXT_WIDTH);
    // from 60 px both hyphenate a word that does not fit its line alone, as before r14-na
    expect(shownText(TITLE, 60, 'chip')).toContain(SOFT_HYPHEN);
    expect(shownTitle(TITLE, 60)).toContain(SOFT_HYPHEN);
  });
});
