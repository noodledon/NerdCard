/**
 * Official match opening (rulebook §3.1–3.3).
 *
 * Data, not a second rules engine: the 30-card catalog remains the draw
 * piles; this module deals the allocated opening resources and picks the
 * starting board domain. Mode profiles overlay the counts.
 *
 * Deviations from a line-by-line reading of docs/NerdiCard.txt — each is a
 * playable fix, not a stub:
 *
 * - Base domain is one of rational / trig / exp. Polynomial is a subset of
 *   rational (degree ≤5 on numerator and denominator, §5.2); starting every
 *   seat as `poly` made trig/exp boards unreachable until Add Board.
 *   Vector/matrix stay Add Board spaces (§7.3).
 * - Variable cards are labeled x1..x10 and budget 10 distinct symbols per
 *   construction, released on eval. Live expressions still use free symbols
 *   (x, y, …): forcing x1..x10 would break isolation, composition, and the
 *   construction sheet for no algebraic gain.
 * - The seven irrationals include √2, √3, γ, log 2, which the frozen catalog
 *   does not print; they are opening number cards, not extra draw-pile cards.
 * - Anchors stay in the number draw pile. Pre-dealing all five (including 10
 *   and −1) made Showdown domination a free opening kit and stuffed the hand
 *   with catalog cards that are not the §3.1 starter five.
 * - Starter five are unique FCC + Action cards (defense is an Action subtype).
 *   Number cards are a separate allocated set, reusable as factors.
 */

import type { Card } from '../shared/types.js';
import type { BaseDomain } from '../shared/types.js';
import {
  addToHand,
  catalogCardToSchema,
  CardSchema,
  FunctionBoardSchema,
  shuffleArraySchema,
  type PlayerSchema,
} from '../state/schema.js';
import { defaultDimensionForDomain } from './boards.js';

function shuffleList<T>(items: T[], rng: () => number): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const current = items[i];
    const swap = items[j];
    if (current === undefined || swap === undefined) continue;
    items[i] = swap;
    items[j] = current;
  }
}

export const SETUP_BASE_DOMAINS: readonly BaseDomain[] = ['rational', 'trig', 'exp'];

export const SETUP_VARIABLE_LABELS: readonly string[] = [
  'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8', 'x9', 'x10',
];

export const SETUP_STARTER_COUNT = 5;

/** Catalog ids allocated as the reusable opening number set (primes + printed irrationals). */
export const SETUP_CATALOG_NUMBER_IDS: readonly string[] = [
  'num-prime-2',
  'num-prime-3',
  'num-prime-5',
  'num-irrational-pi',
  'num-irrational-e',
  'num-irrational-phi',
];

/** Rulebook seven distinguished irrationals minus the three already in the catalog. */
export const SETUP_EXTRA_NUMBERS: readonly Card[] = [
  {
    id: 'num-irrational-sqrt2',
    name: '√2',
    type: 'number',
    deck: 'number',
    subtype: 'Irrational',
    rarity: 'epic',
    effectType: 'eval',
    effectParams: { value: 'sqrt(2)', symbolic: true },
    targetRules: { scope: 'self', requires: [] },
  },
  {
    id: 'num-irrational-sqrt3',
    name: '√3',
    type: 'number',
    deck: 'number',
    subtype: 'Irrational',
    rarity: 'epic',
    effectType: 'eval',
    effectParams: { value: 'sqrt(3)', symbolic: true },
    targetRules: { scope: 'self', requires: [] },
  },
  {
    id: 'num-irrational-gamma',
    name: 'γ',
    type: 'number',
    deck: 'number',
    subtype: 'Irrational',
    rarity: 'epic',
    effectType: 'eval',
    effectParams: { value: 'gamma', symbolic: true },
    targetRules: { scope: 'self', requires: [] },
  },
  {
    id: 'num-irrational-log2',
    name: 'log 2',
    type: 'number',
    deck: 'number',
    subtype: 'Irrational',
    rarity: 'epic',
    effectType: 'eval',
    effectParams: { value: 'log(2)', symbolic: true },
    targetRules: { scope: 'self', requires: [] },
  },
];

const EXTRA_NUMBER_NAMES = new Map(SETUP_EXTRA_NUMBERS.map((card) => [card.id, card.name]));

export function openingCardName(cardId: string): string | undefined {
  return EXTRA_NUMBER_NAMES.get(cardId);
}

export function pickOpeningDomain(
  rng: () => number,
  domains: readonly BaseDomain[] = SETUP_BASE_DOMAINS,
): BaseDomain {
  const pool = domains.length > 0 ? domains : SETUP_BASE_DOMAINS;
  const index = Math.floor(rng() * pool.length);
  return pool[Math.min(Math.max(index, 0), pool.length - 1)] ?? pool[0]!;
}

export function makeVariableCard(label: string): CardSchema {
  const card = new CardSchema();
  card.id = `var-${label}`;
  card.deckType = 'fcc';
  card.cardType = 'variable';
  card.subtype = 'Variable';
  card.expressionPayload = label;
  card.usableOncePerConstruction = true;
  card.isFlipped = false;
  return card;
}

export function makeExtraNumberCard(spec: Card): CardSchema {
  return catalogCardToSchema(spec);
}

export interface DealOpeningInput {
  player: PlayerSchema;
  catalog: readonly Card[];
  rng: () => number;
  starterCount?: number;
  baseDomains?: readonly BaseDomain[];
}

/**
 * Seed decks, opening hand, variable/number allocations, and the main board.
 * Mutates `player` in place. Catalog copies go to draw piles except:
 *  - allocated number cards (hand, reusable)
 *  - five unique FCC/Action starters (hand)
 * Anchors remain in the number draw pile.
 */
export function dealOpening({
  player,
  catalog,
  rng,
  starterCount = SETUP_STARTER_COUNT,
  baseDomains = SETUP_BASE_DOMAINS,
}: DealOpeningInput): void {
  const allocatedNumberIds = new Set<string>(SETUP_CATALOG_NUMBER_IDS);

  for (const card of catalog) {
    const schema = catalogCardToSchema(card);
    if (allocatedNumberIds.has(card.id)) {
      addToHand(player, schema);
      continue;
    }
    if (card.deck === 'fcc') player.deckFCC.push(schema);
    else if (card.deck === 'number') player.deckNumber.push(schema);
    else if (card.deck === 'action') player.deckAction.push(schema);
  }

  for (const extra of SETUP_EXTRA_NUMBERS) {
    addToHand(player, makeExtraNumberCard(extra));
  }

  const starterPool: CardSchema[] = [];
  const takenFcc = [...player.deckFCC].filter((card): card is CardSchema => card !== undefined);
  const takenAction = [...player.deckAction].filter((card): card is CardSchema => card !== undefined);
  player.deckFCC.splice(0, player.deckFCC.length);
  player.deckAction.splice(0, player.deckAction.length);
  starterPool.push(...takenFcc, ...takenAction);
  shuffleList(starterPool, rng);
  const take = Math.min(starterCount, starterPool.length);
  for (let i = 0; i < take; i += 1) {
    const card = starterPool.pop();
    if (card) addToHand(player, card);
  }
  for (const leftover of starterPool) {
    if (leftover.deckType === 'fcc') player.deckFCC.push(leftover);
    else player.deckAction.push(leftover);
  }

  shuffleArraySchema(player.deckFCC, rng);
  shuffleArraySchema(player.deckNumber, rng);
  shuffleArraySchema(player.deckAction, rng);

  for (const label of SETUP_VARIABLE_LABELS) {
    player.variableCards.push(makeVariableCard(label));
  }
  player.variableUsagesLeft = SETUP_VARIABLE_LABELS.length;
  player.baseFunctionUnlocked = true;
  player.hasUsedVariableThisConstruction = false;

  const domain = pickOpeningDomain(rng, baseDomains);
  const board = new FunctionBoardSchema();
  board.boardId = `${player.sessionId}_board_1`;
  board.ownerSessionId = player.sessionId;
  board.expression = '';
  board.domain = domain;
  board.dimension = defaultDimensionForDomain(domain);
  board.isActive = true;
  player.boards.push(board);
  player.boardCount = player.boards.length;
}

export interface VariableBudgetPlayer {
  variableCards?: {
    length: number;
    [index: number]: { isFlipped?: boolean; expressionPayload?: string } | undefined;
  };
  variableUsagesLeft?: number;
  hasUsedVariableThisConstruction?: boolean;
}

/** Spend one unused variable card per distinct symbol. No-op without a pool. */
export function consumeVariableBudget(
  player: VariableBudgetPlayer,
  distinctSymbols: readonly string[],
): { ok: true } | { ok: false; reason: string } {
  const cards = player.variableCards;
  if (!cards || cards.length === 0) return { ok: true };
  const unusedIdx = (): number[] => {
    const found: number[] = [];
    for (let i = 0; i < cards.length; i += 1) {
      if (cards[i] && cards[i]!.isFlipped !== true) found.push(i);
    }
    return found;
  };
  if (distinctSymbols.length > unusedIdx().length) {
    return { ok: false, reason: 'not enough unused variable cards for this construction' };
  }
  for (const symbol of distinctSymbols) {
    const unused = unusedIdx();
    let index: number | undefined = unused.find((i) => cards[i]?.expressionPayload === symbol);
    if (index === undefined) index = unused[0];
    if (index === undefined) {
      return { ok: false, reason: 'not enough unused variable cards for this construction' };
    }
    const card = cards[index];
    if (card) card.isFlipped = true;
  }
  player.variableUsagesLeft = unusedIdx().length;
  player.hasUsedVariableThisConstruction = distinctSymbols.length > 0;
  return { ok: true };
}

export function releaseVariableBudget(player: VariableBudgetPlayer): void {
  const cards = player.variableCards;
  if (!cards) return;
  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i];
    if (card) card.isFlipped = false;
  }
  player.variableUsagesLeft = cards.length;
  player.hasUsedVariableThisConstruction = false;
}
