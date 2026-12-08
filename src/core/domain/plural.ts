// Counted German nouns for UI texts (Aufräumen, Robin N048, CODE-15): settings and sync used the same helper twice.

/** `n` with the singular for exactly 1, otherwise the plural: plural(1, 'Element', 'Elemente') → „1 Element“. */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
