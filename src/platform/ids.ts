// IDs über expo-crypto (nativ + Web). Fallback für Umgebungen ohne randomUUID (etwa ein unsicherer Kontext im Web): eine
// gültige UUID v4 aus crypto.getRandomValues (DMG-03, r13-s1 Anforderung 9) – nie aus Math.random.

import * as Crypto from 'expo-crypto';

import { uuidV4FromBytes } from '@/core/domain/uuid';

export function newId(): string {
  try {
    return Crypto.randomUUID();
  } catch {
    return uuidV4FromBytes(Crypto.getRandomValues(new Uint8Array(16)));
  }
}
