// Käufe (Plan §8.5, Konzept §17) — im Prototyp nur das Interface. Später RevenueCat (`react-native-purchases`, Dev-Build;
// Expo Go nur Preview-Mode) bzw. Web Billing/Paddle (Entscheidung offen, Plan §14). Der Prototyp liefert immer Pro:
// keine Sperre aktiv, die Grenzen in limits.ts sind nur vorbereitet.

import type { Millis } from '@/core/domain/types';

import type { Tier } from './limits';

export type ProductId = 'pro_monthly' | 'pro_yearly' | 'pro_lifetime';

export interface Offering {
  id: ProductId;
  title: string;
  /** Preisvorschlag in Cent (Konzept §17); im Store gilt der dort gepflegte Preis. */
  priceCents: number;
  currency: 'EUR';
  period: 'month' | 'year' | 'lifetime';
  trialDays?: number;
}

export const OFFERINGS: readonly Offering[] = [
  { id: 'pro_monthly', title: 'Pro monatlich', priceCents: 99, currency: 'EUR', period: 'month' },
  { id: 'pro_yearly', title: 'Pro jährlich', priceCents: 499, currency: 'EUR', period: 'year', trialDays: 7 },
  { id: 'pro_lifetime', title: 'Pro Lifetime', priceCents: 999, currency: 'EUR', period: 'lifetime' },
];

export interface Entitlement {
  tier: Tier;
  /** prototype = feste Freischaltung im Prototyp; store = App Store/Play; license = signierter Lizenzschlüssel (Web/Desktop). */
  source: 'prototype' | 'store' | 'license';
  /** Ende eines Abos (ms); fehlt bei Lifetime und im Prototyp. */
  expiresAt?: Millis;
}

export interface PurchasesPort {
  entitlement(): Promise<Entitlement>;
  offerings(): Promise<readonly Offering[]>;
  /** Kaufen; liefert die neue Berechtigung oder wirft (abgebrochen, nicht verfügbar). */
  purchase(id: ProductId): Promise<Entitlement>;
  /** Käufe wiederherstellen (Gerätewechsel). */
  restore(): Promise<Entitlement>;
}

/** Prototyp-Standard: Pro — nichts wird gekappt. */
export const PROTOTYPE_TIER: Tier = 'pro';

export const PURCHASES_UNAVAILABLE_MESSAGE = 'Käufe folgen im Dev-Build (RevenueCat, Plan §8.5) — im Prototyp ist alles freigeschaltet.';

const prototypeEntitlement: Entitlement = { tier: PROTOTYPE_TIER, source: 'prototype' };

export const purchases: PurchasesPort = {
  entitlement: async () => prototypeEntitlement,
  offerings: async () => OFFERINGS,
  purchase: async () => {
    throw new Error(PURCHASES_UNAVAILABLE_MESSAGE);
  },
  restore: async () => prototypeEntitlement,
};
