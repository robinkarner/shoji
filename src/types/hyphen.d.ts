// Types of the library `hyphen` 1.14.1 (r13-si1; ISC, https://github.com/ytiurin/hyphen) – the package ships none. Only what the app
// uses: the hyphenator factory (hyphen.js) and the German patterns (de-1996, from tex-hyphen, MIT).

declare module 'hyphen' {
  export interface HyphenatorOptions {
    async?: boolean;
    exceptions?: string[];
    html?: boolean;
    hyphenChar?: string;
    minWordLength?: number;
  }
  /** The patterns of one language as the package stores them (levels, trie, exceptions). */
  export type HyphenPatterns = readonly unknown[];
  function createHyphenator(patterns: HyphenPatterns, options?: HyphenatorOptions): (text: string) => string;
  export default createHyphenator;
}

declare module 'hyphen/patterns/de-1996' {
  import type { HyphenPatterns } from 'hyphen';

  const patterns: HyphenPatterns;
  export default patterns;
}
