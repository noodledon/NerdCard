// Types for the pure logic helpers that are still in use (limits.ts).
// This module MUST NOT import from @colyseus/schema or colyseus.js.
// Expression fields are plain strings only (never math.Node).

import type { BaseDomain, DeckType, CardType } from '../shared/types.js';

export type { BaseDomain, DeckType, CardType } from '../shared/types.js';

export interface CardData {
  id: string;
  deckType: DeckType;
  cardType: string;
  domain: BaseDomain;
  numericValue?: string;
  expressionPayload?: string;
  usableOncePerConstruction?: boolean;
  isFlipped?: boolean;
}

export interface FunctionBoardLogic {
  boardId: string;
  ownerSessionId: string;
  expression: string;
  domain: BaseDomain;
  compositionDepth: number;
  dimension: number;
  isSingular: boolean;
  isActive: boolean;
}

export interface PlayerLogic {
  sessionId: string;
  displayName: string;
  hp10: number;
  isConnected: boolean;
  hand: CardData[];
  boards: FunctionBoardLogic[];
  variableUsagesLeft: number;
  baseFunctionUnlocked: boolean;
  hasUsedVariableThisConstruction: boolean;
  handCount: number;
  boardCount: number;
}
