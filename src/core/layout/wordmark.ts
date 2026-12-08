// The wordmark „Shoji“ as a drawing (r13-gk3; Robin N193 „wobei der schriftzug von a1 auch was einzigartigeres hat … entscheide
// du“, N199; the leading chose the version d „A1 v2 kräftig“): five paths, stroke 2.5, copied character for character from
// docs/runde13/n191/schriftzug/wortmarke-a1v2-kraeftig.svg. Units = px in the topbar at scale 1: cap height y 0, x-height y 4,
// baseline y 14, descender y 18. The topbar draws it in the box 47 × 22 with the viewBox `0 -4 47 22` (URTEIL-SCHRIFTZUG §6.1):
// as high as the mark, its middle the cap height's middle (y 7), on whole pixels; mark 22 + gap 9 + 47 = 78 = BRAND_TEXT_W.
// Pure data (no colour: the topbar fills it with `ink`). Fallback (Nachtrag GK3, requirement 11): should it look blurrier than the
// menu items beside it at a screen factor of 1 or 1.25, the brand keeps today's text (Brand.tsx, BRAND_WORDMARK).

/** The five paths (S, h, o, j, i). */
export const WORDMARK_PATHS: readonly string[] = [
  'M8.269 1.936C8.032 1.501 7.711 1.122 7.328 0.807C6.516 0.141 5.469 -0.201 4.423 -0.2C3.378 -0.199 2.333 0.143 1.522 0.809C0.689 1.494 0.162 2.481 0.161 3.571C0.161 4.167 0.32 4.748 0.612 5.267C0.994 5.948 1.578 6.493 2.212 6.937C2.757 7.318 3.341 7.625 3.936 7.918C4.609 8.248 5.643 8.688 6.048 9.348C6.197 9.59 6.273 9.866 6.274 10.15C6.275 10.585 6.101 10.984 5.797 11.293C5.399 11.696 4.828 11.9 4.266 11.9C3.705 11.9 3.134 11.696 2.736 11.292C2.559 11.111 2.423 10.898 2.342 10.658L0 11.626C0.257 12.204 0.65 12.705 1.137 13.108C2.01 13.829 3.138 14.2 4.266 14.2C5.394 14.2 6.522 13.831 7.396 13.109C8.286 12.374 8.849 11.317 8.85 10.15C8.851 9.34 8.578 8.567 8.1 7.915C7.344 6.884 6.167 6.224 5.04 5.671C4.563 5.436 4.054 5.207 3.614 4.908C3.312 4.703 2.993 4.427 2.844 4.086C2.774 3.923 2.739 3.747 2.738 3.57C2.737 3.212 2.873 2.884 3.121 2.626C3.456 2.276 3.946 2.1 4.425 2.1C4.904 2.1 5.395 2.275 5.731 2.625C5.856 2.755 5.955 2.905 6.022 3.073Z',
  'M11.5 0H14V4.417A4.75 4.75 0 0 1 21 8.6V14H18.5V8.6A2.25 2.45 0 0 0 14 8.6V14H11.5Z',
  'M23.7 9A5.15 5.15 0 0 1 34 9A5.15 5.15 0 0 1 23.7 9ZM26.275 9A2.575 2.85 0 0 0 31.425 9A2.575 2.85 0 0 0 26.275 9Z',
  'M37 4H39.5V13.75A4.25 4.25 0 0 1 35.25 18H34.65V15.7H35.25A1.75 1.95 0 0 0 37 13.75ZM36.75 1.3A1.5 1.5 0 0 1 39.75 1.3A1.5 1.5 0 0 1 36.75 1.3Z',
  'M43.5 4H46V14H43.5ZM43.25 1.3A1.5 1.5 0 0 1 46.25 1.3A1.5 1.5 0 0 1 43.25 1.3Z',
];

/** The drawn box in the topbar: 47 × 22 (whole pixels), the viewBox moves the cap height 4 px down. */
export const WORDMARK_W = 47;
export const WORDMARK_H = 22;
export const WORDMARK_VIEWBOX = '0 -4 47 22';
