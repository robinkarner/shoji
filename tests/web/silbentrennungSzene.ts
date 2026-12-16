// The scene of the hyphenation checks (r13-si1; spec silbentrennung.spec.ts and the before/after probe of the proof): 200 board
// titles without an overlong word (words of at most eight letters – they fit every title width from 390 to 1440 px), 50 calendar
// titles with long German words and sentences (V347), and the measurements the spec and the probe read in the page. Plain
// TypeScript without imports: the probe in the workshop loads this file directly with Node.

/** The week of the scene (the fixtures pin the clock to Fri 2026-10-09, KW 41). */
export const SCENE_WEEK = '2026-W41';
export const SCENE_MONDAY = '2026-10-05';
export const SCENE_NOW = new Date('2026-10-09T10:00:00+02:00').getTime();

const SHORT = ['Termin', 'Arzt', 'Einkauf', 'Projekt', 'Laufen', 'Lesen', 'Freunde', 'Kino', 'Sport', 'Training', 'Bericht', 'Planung', 'Garten', 'Wohnung', 'Steuer', 'Brief', 'Anruf', 'Kuchen', 'Konzert', 'Ausflug', 'Wandern', 'Zahnarzt', 'Rechnung', 'Paket', 'abholen', 'Schule', 'Eltern', 'Urlaub', 'buchen', 'packen', 'putzen', 'kochen', 'Treffen', 'Montag', 'Notizen', 'Vortrag', 'Probe', 'Musik', 'Gitarre', 'Fahrrad', 'mit', 'und', 'bei', 'für', 'am', 'zum', 'der', 'die', 'das', 'neu'];

/** A small deterministic generator (the same 200 titles in every run). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** 200 titles of 1 to 12 words of at most eight letters: no word is wider than a card's title line. */
export const BOARD_TITLES: readonly string[] = (() => {
  const rnd = lcg(4113);
  return Array.from({ length: 200 }, () => {
    const n = 1 + Math.floor(rnd() * 12);
    return Array.from({ length: n }, () => SHORT[Math.floor(rnd() * SHORT.length)]).join(' ');
  });
})();

const LONG = ['Nachmittagsschicht', 'Datenanalyse', 'Hautcheck', 'Augenarzt', 'Blutabnahme', 'Nachbereitung', 'Vorbereitung', 'Steuererklärung', 'Elternsprechtag', 'Hausverwaltung', 'Geburtstagsfeier', 'Wochenendeinkauf', 'Abendessen', 'Zahnarzttermin', 'Bewerbungsgespräch'];

/** 50 calendar titles: long words alone and in sentences (V347: one or two sentences must show as far as the block allows). */
export const CALENDAR_TITLES: readonly string[] = (() => {
  const rnd = lcg(347);
  return Array.from({ length: 50 }, (_, i) => {
    const long = LONG[i % LONG.length];
    if (i % 5 === 0) return long;
    if (i % 5 === 1) return `${long} vorbereiten`;
    const n = 2 + Math.floor(rnd() * 8);
    const words = Array.from({ length: n }, () => SHORT[Math.floor(rnd() * SHORT.length)]);
    words.splice(Math.floor(rnd() * n), 0, long);
    return words.join(' ');
  });
})();

/** The board's items: the 200 titles in the scene's week, spread over the columns. */
export function boardItems(columnIds: readonly string[]): object[] {
  return BOARD_TITLES.map((title, i) => ({ id: `si-b${i}`, title, columnId: columnIds[i % columnIds.length], week: SCENE_WEEK, sortKey: `a${i.toString(36).padStart(3, '0')}`, createdAt: SCENE_NOW, updatedAt: SCENE_NOW }));
}

/** The calendar's items: the 50 titles as one-hour appointments, Monday to Sunday, from 08:00 on (seven or eight a day). */
export function calendarItems(columnIds: readonly string[]): object[] {
  return CALENDAR_TITLES.map((title, i) => {
    const day = i % 7;
    const hour = 8 + Math.floor(i / 7);
    const date = `2026-10-${String(5 + day).padStart(2, '0')}`;
    const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
    return { id: `si-k${i}`, title, columnId: columnIds[i % columnIds.length], week: SCENE_WEEK, date, start: hh(hour), end: hh(hour + 1), sortKey: `a${i.toString(36).padStart(3, '0')}`, createdAt: SCENE_NOW, updatedAt: SCENE_NOW };
  });
}

export interface BoardCardFace {
  /** The title without soft hyphens and its occurrence („Kino Sport#0“): the phone's cards carry no data-itemid. */
  id: string;
  /** The drawn title (soft hyphens as they stand in the DOM). */
  text: string;
  /** The title's height in px (one decimal): its lines × the line height. */
  height: number;
}

/**
 * In the page: each board card's title text and height ([data-cardtitle], the board from 768 px and the phone's page alike) for the
 * titles in `titles` (the calendar's items of the scene stand on the board too and are left out).
 */
export function readBoardCards(titles: readonly string[]): BoardCardFace[] {
  const wanted = new Set(titles);
  const out: BoardCardFace[] = [];
  const count = new Map<string, number>();
  for (const el of document.querySelectorAll('[data-tabscene="active"] [data-cardtitle]')) {
    const text = el.textContent ?? '';
    const plain = text.split('­').join('');
    const r = el.getBoundingClientRect();
    if (!wanted.has(plain) || r.height === 0) continue;
    const n = count.get(plain) ?? 0;
    count.set(plain, n + 1);
    out.push({ id: `${plain}#${n}`, text, height: Math.round(r.height * 10) / 10 });
  }
  return out;
}

export interface BlockFace {
  id: string;
  /** Characters of the title that are visible (not behind a line clamp, an ellipsis or the block's edge). */
  visible: number;
  /** Computed `hyphens` of the title's element and the `lang` it stands in. */
  hyphens: string;
  lang: string;
  /** The title element's line clamp (`numberOfLines`; 0 without one) – DayColumn hyphenates a title of more than one line. */
  clamp: number;
}

/** In the page: the calendar's blocks of the scene – visible title characters, computed hyphens and lang. */
export function readCalendarBlocks(): BlockFace[] {
  const out: BlockFace[] = [];
  const seen = new Set<string>();
  for (const block of document.querySelectorAll('[data-tabscene="active"] [data-calpage="current"] [data-itemid]')) {
    const id = block.getAttribute('data-itemid') ?? '';
    if (!id.startsWith('si-k') || seen.has(id)) continue;
    const br = block.getBoundingClientRect();
    if (br.width === 0) continue;
    seen.add(id);
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let visible = 0;
    let hyphens = '';
    let lang = '';
    let clamp = 0;
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const el = n.parentElement;
      if (!el || /\d{1,2}:\d{2}/.test(n.data)) continue;
      const box = el.getBoundingClientRect();
      const right = Math.min(box.left + el.clientWidth, br.right) + 0.5;
      const bottom = Math.min(box.top + el.clientHeight, br.bottom) + 0.5;
      const cs = getComputedStyle(el);
      if (!hyphens) {
        hyphens = cs.hyphens || (cs as unknown as { webkitHyphens?: string }).webkitHyphens || '';
        lang = (el.closest('[lang]') as HTMLElement | null)?.lang ?? '';
        clamp = Number.parseInt((cs as unknown as { webkitLineClamp?: string }).webkitLineClamp ?? '', 10) || 0;
      }
      for (let i = 0; i < n.data.length; i++) {
        if (/\s|­/.test(n.data[i])) continue;
        const range = document.createRange();
        range.setStart(n, i);
        range.setEnd(n, i + 1);
        // the last rect: after a break at a soft hyphen a character also has one at the end of the line before
        let r: DOMRect | null = null;
        for (const x of Array.from(range.getClientRects())) if (x.height > 0) r = x;
        if (r && r.width > 0 && r.right <= right && r.bottom <= bottom) visible += 1;
      }
    }
    out.push({ id, visible, hyphens, lang, clamp });
  }
  return out;
}
