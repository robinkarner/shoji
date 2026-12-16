// Recovery key of a workspace (r13-s1 requirement 7): 20 random bytes (160 bit) as Crockford base32 in groups of four, plus
// one check group (the first 20 bits of SHA-256 over the bytes). The input is tolerant – upper or lower case, spaces and
// hyphens anywhere, O for 0, I and L for 1 – and recognises a typo before anything is decrypted (a wrong symbol passes the
// check with probability 2^-20). Pure and deterministic; the random bytes come from the caller.

import { sha256Bytes } from './sha256';

export const RECOVERY_BYTES = 20;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const DATA_SYMBOLS = (RECOVERY_BYTES * 8) / 5; // 32
const CHECK_SYMBOLS = 4;
const GROUP = 4;
/** Length without separators: 32 data symbols + 4 check symbols. */
export const RECOVERY_SYMBOLS = DATA_SYMBOLS + CHECK_SYMBOLS;

const ALIASES: Record<string, string> = { O: '0', I: '1', L: '1' };

/** Bits → symbols, 5 bits each (most significant first); `bits` must be a multiple of 5. */
function toSymbols(bytes: Uint8Array, bits: number): string {
  let out = '';
  for (let at = 0; at < bits; at += 5) {
    let v = 0;
    for (let b = at; b < at + 5; b++) v = (v << 1) | ((bytes[b >> 3] >> (7 - (b & 7))) & 1);
    out += ALPHABET[v];
  }
  return out;
}

function checkSymbols(bytes: Uint8Array): string {
  return toSymbols(sha256Bytes(bytes), CHECK_SYMBOLS * 5);
}

/** 20 bytes → „XXXX-XXXX-…-CCCC“ (nine groups of four, the last one is the check group). */
export function formatRecoveryKey(bytes: Uint8Array): string {
  if (bytes.length !== RECOVERY_BYTES) throw new Error('Wiederherstellungsschlüssel braucht 20 Byte');
  const symbols = toSymbols(bytes, RECOVERY_BYTES * 8) + checkSymbols(bytes);
  const groups: string[] = [];
  for (let i = 0; i < symbols.length; i += GROUP) groups.push(symbols.slice(i, i + GROUP));
  return groups.join('-');
}

export type RecoveryKeyParse =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; code: 'empty' | 'length' | 'symbol' | 'typo'; message: string };

/** Tolerant input → the 20 bytes, or why not (German message for the field). */
export function parseRecoveryKey(input: string): RecoveryKeyParse {
  let symbols = '';
  for (const raw of input.toUpperCase()) {
    if (raw === '-' || /\s/.test(raw)) continue;
    const ch = ALIASES[raw] ?? raw;
    if (!ALPHABET.includes(ch)) return { ok: false, code: 'symbol', message: `„${raw}“ kommt in einem Wiederherstellungsschlüssel nicht vor.` };
    symbols += ch;
  }
  if (!symbols) return { ok: false, code: 'empty', message: 'Bitte den Wiederherstellungsschlüssel eingeben.' };
  if (symbols.length !== RECOVERY_SYMBOLS) {
    return { ok: false, code: 'length', message: `Der Schlüssel hat ${RECOVERY_SYMBOLS} Zeichen ohne Bindestriche – eingegeben sind ${symbols.length}.` };
  }
  const bytes = new Uint8Array(RECOVERY_BYTES);
  for (let i = 0; i < DATA_SYMBOLS; i++) {
    const v = ALPHABET.indexOf(symbols[i]);
    for (let k = 0; k < 5; k++) {
      const bit = i * 5 + k;
      if ((v >> (4 - k)) & 1) bytes[bit >> 3] |= 1 << (7 - (bit & 7));
    }
  }
  if (checkSymbols(bytes) !== symbols.slice(DATA_SYMBOLS)) {
    return { ok: false, code: 'typo', message: 'Tippfehler: Die letzte Gruppe passt nicht zum Rest. Bitte Zeichen für Zeichen vergleichen.' };
  }
  return { ok: true, bytes };
}
