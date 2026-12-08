// Text shell (r14-rb1, E6): the base without a platform ending, for tsc only – Metro and Jest pick AppText.native.tsx (iOS and
// Android: maxFontSizeMultiplier 1.2) or AppText.web.tsx (without it). It passes the web variant on, so the web never
// gets the prop (CLAUDE.md Technik rule 6; the same direction as DbGate.tsx and DbGate.native.tsx).

import type * as Native from './AppText.native';
import type * as Web from './AppText.web';

export { AnimatedText, PlainText, Text, TextInput } from './AppText.web';

/** tsc checks callers only against this base (CODEKARTE 7.3, L-11): a variant with another surface is a type error here. */
type Holds<T extends true> = T;
export type SameSurface = Holds<[typeof Native, typeof Web] extends [typeof Web, typeof Native] ? true : false>;
