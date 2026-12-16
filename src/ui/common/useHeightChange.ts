// Native variant of useHeightChange.web.ts (r13-u10, R13-U10-B1): nothing to observe – a view's onLayout reports every change of
// its size there, the caller passes the same `onHeight` to it.

import type { RefObject } from 'react';

export function useHeightChange(_ref: RefObject<unknown>, _onHeight: ((height: number) => void) | undefined): void {}
