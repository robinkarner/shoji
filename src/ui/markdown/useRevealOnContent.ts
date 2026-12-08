// Native side of the read card's reveal (r12fs/fs9, V292b; web variant useRevealOnContent.web.ts): the native reader lays out in
// its first commit, the card is never hidden – nothing to observe.

import type { RefObject } from 'react';

export function useRevealOnContent(_ref: RefObject<unknown>, _hidden: boolean, _reveal: () => void): void {}
