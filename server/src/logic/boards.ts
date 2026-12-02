// Board-domain helpers for Add Board and Composition (rulebook §5.3 / §7.3).
//
// ZERO imports from @colyseus/schema. Domains are data: the catalog lists
// which spaces an Add Board card may grant, and composition only checks that
// the two boards have different base domains.

import { BaseDomain } from '../shared/types.js';

/** Default starting scalar domain (seeded main board). */
export const DEFAULT_SCALAR_DOMAIN: BaseDomain = 'poly';

/**
 * Preference when an Add Board card does not name a domain: linear-algebra
 * spaces first (rulebook §7.3), then unused scalar domains.
 */
export const ADD_BOARD_DOMAIN_PREFERENCE: readonly BaseDomain[] = [
  'vector',
  'matrix',
  'trig',
  'exp',
  'log',
  'rational',
  'poly',
];

export function isBoardDomain(domain: string): domain is BaseDomain {
  return (BaseDomain as readonly string[]).includes(domain);
}

export function normalizeBoardDomain(domain: string | undefined): string {
  return domain === undefined || domain === '' ? DEFAULT_SCALAR_DOMAIN : domain;
}

export function defaultDimensionForDomain(domain: string): number {
  const normalized = normalizeBoardDomain(domain);
  return normalized === 'vector' || normalized === 'matrix' ? 2 : 0;
}

export type PickAddBoardDomainResult =
  | { ok: true; domain: BaseDomain }
  | { ok: false; reason: string };

/**
 * Resolve the domain for a newly granted board.
 * An explicit request must be in `allowed`; otherwise pick the first allowed
 * domain the player does not already have, falling back to the first allowed.
 */
export function pickAddBoardDomain(
  existingDomains: readonly string[],
  requested?: string,
  allowed: readonly string[] = ADD_BOARD_DOMAIN_PREFERENCE,
): PickAddBoardDomainResult {
  const legal = allowed.filter(isBoardDomain);
  const pool = legal.length > 0 ? legal : [...ADD_BOARD_DOMAIN_PREFERENCE];
  if (requested !== undefined && requested !== '') {
    if (!isBoardDomain(requested) || !pool.includes(requested)) {
      return { ok: false, reason: `unsupported board domain: ${requested}` };
    }
    return { ok: true, domain: requested };
  }
  const have = new Set(existingDomains.map((domain) => normalizeBoardDomain(domain)));
  const picked = pool.find((domain) => !have.has(domain)) ?? pool[0];
  return { ok: true, domain: picked };
}

/** Read catalog effectParams.grantDomains when present and well-formed. */
export function parseGrantDomains(
  effectParams: Record<string, unknown> | undefined,
): readonly string[] | undefined {
  const raw = effectParams?.grantDomains;
  if (!Array.isArray(raw)) return undefined;
  const domains = raw.filter((entry): entry is string => typeof entry === 'string' && entry !== '');
  return domains.length > 0 ? domains : undefined;
}
