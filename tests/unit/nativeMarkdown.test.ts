// Weiche für den Markdown-Renderer (Plan §1.3, §6.6): Web immer, iOS/Android nur außerhalb von Expo Go.

import { describe, expect, it } from 'vitest';

import { canUseNativeMarkdown } from '../../src/ui/markdown/nativeMarkdown';

describe('canUseNativeMarkdown', () => {
  it.each([
    ['web', false, true],
    ['web', true, true], // isRunningInExpoGo() ist im Web immer false – auch ein true darf das Web nicht abschalten
    ['ios', false, true],
    ['ios', true, false],
    ['android', false, true],
    ['android', true, false],
  ] as const)('%s, Expo Go %s → %s', (os, inExpoGo, expected) => {
    expect(canUseNativeMarkdown(os, inExpoGo)).toBe(expected);
  });
});
