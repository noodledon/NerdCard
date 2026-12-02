import { listVariables } from '../math/counters.js';
import { parseExpression, serialize, substituteVariable } from '../math/expressions.js';
import { mathEngine } from '../math/index.js';
import {
  cardDisplayName,
  catalogParams,
  failure,
  findBoard,
  findCard,
  getPlayer,
  isBoardAlive,
  isFailure,
  moveCardToGraveyard,
  phaseAllowed,
  requiredCard,
  success,
  type CommandCard,
  type CommandResult,
  GameCommand,
} from './base.js';

export interface DefiniteIntegralPayload {
  playerId: string;
  cardId: string;
  boardId?: string;
  lowerCardId?: string;
  upperCardId?: string;
  variable?: string;
}

const STUB_PATTERN = /Not implemented in v1/;
const UNEVALUATED_INTEGRAL = /\bIntegral\s*\(/;

/** Convert a SymPy result string to a math.js-compatible board expression. */
function sympyToMathjs(expr: string): string {
  return expr
    .replace(/\*\*/g, '^')
    .replace(/\boo\b/g, 'Infinity')
    .replace(/\bzoo\b/g, 'Infinity')
    .replace(/\binf\b/g, 'Infinity');
}

/**
 * House reading of §7.1: bounds are number-deck cards with a usable
 * effectParams.value (catalog primes 2/3/5, irrationals like pi/e, or any
 * other number-deck card carrying the same payload). The token is kept
 * symbolic so F(π) stays π, not a float.
 */
export function boundToken(card: CommandCard | undefined): string | undefined {
  if (!card) return undefined;
  const fromCatalog = catalogParams(card)?.value;
  if (typeof fromCatalog === 'number' && Number.isFinite(fromCatalog)) return String(fromCatalog);
  if (typeof fromCatalog === 'string' && fromCatalog.trim() !== '') return fromCatalog.trim();
  if (typeof card.value === 'number' && Number.isFinite(card.value)) return String(card.value);
  if (typeof card.numericValue === 'string' && card.numericValue.trim() !== '') {
    return card.numericValue.trim();
  }
  const effectValue = card.effectParams?.value;
  if (typeof effectValue === 'number' && Number.isFinite(effectValue)) return String(effectValue);
  if (typeof effectValue === 'string' && effectValue.trim() !== '') return effectValue.trim();
  return undefined;
}

export function isNumberBoundCard(card: CommandCard | undefined): boolean {
  if (!card) return false;
  const deck = card.deckType;
  if (deck !== 'number') return false;
  return boundToken(card) !== undefined;
}

function isUndefinedOrInfiniteExpr(expr: string): boolean {
  const rewritten = sympyToMathjs(expr);
  if (/\bInfinity\b|\bNaN\b/.test(rewritten)) return true;
  let node;
  try {
    node = parseExpression(rewritten);
  } catch {
    return true;
  }
  if (listVariables(node).length > 0) return false;
  try {
    const value = mathEngine.evaluate(rewritten, {});
    if (typeof value === 'number') return !Number.isFinite(value);
    return /\bInfinity\b|\bNaN\b/.test(mathEngine.toString(value));
  } catch {
    return true;
  }
}

/**
 * Bounded Flux (fcc-calc-definite-001): definite integral of the player's
 * own live board. Bounds come from two distinct number cards still in hand
 * and are never consumed. Recursive integration stays legal — this only
 * writes F(b)−F(a) in the selected variable.
 */
export class DefiniteIntegralCommand extends GameCommand<DefiniteIntegralPayload> {
  async execute({
    playerId,
    cardId,
    boardId,
    lowerCardId,
    upperCardId,
    variable,
  }: DefiniteIntegralPayload): Promise<CommandResult> {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('definite integral only in play');

    const player = getPlayer(state, playerId);
    if (!player) return failure('player not found');

    const card = requiredCard(player, cardId);
    if (isFailure(card)) return card;
    if (card.cardType !== 'definiteIntegral') return failure('definite integral card required');

    if (!lowerCardId || !upperCardId) {
      return failure('lower and upper bound cards required');
    }
    if (lowerCardId === upperCardId) {
      return failure('bound cards must be distinct');
    }

    const lowerCard = findCard(player, lowerCardId);
    if (!lowerCard) return failure(`card ${lowerCardId} is not in player's hand`);
    const upperCard = findCard(player, upperCardId);
    if (!upperCard) return failure(`card ${upperCardId} is not in player's hand`);
    if (!isNumberBoundCard(lowerCard) || !isNumberBoundCard(upperCard)) {
      return failure('bound must be a number card');
    }
    const lowerToken = boundToken(lowerCard);
    const upperToken = boundToken(upperCard);
    if (!lowerToken || !upperToken) return failure('bound must be a number card');

    const emitFizzle = (reason: string): void => {
      this.context()?.emitGameEvent?.('fizzle', playerId, {
        source: 'play_card',
        cardId,
        cardName: cardDisplayName(cardId, card),
        targetId: boardId,
        reason,
      });
    };

    const board = findBoard(player, boardId);
    if (!board || !isBoardAlive(board)) {
      moveCardToGraveyard(player, cardId);
      emitFizzle('target_gone');
      return success({ fizzled: true });
    }

    if (!board.expression.trim()) {
      return failure('board expression is empty');
    }

    let selectedVariable = variable?.trim();
    if (!selectedVariable) {
      try {
        selectedVariable = listVariables(parseExpression(board.expression))[0] || 'x';
      } catch {
        moveCardToGraveyard(player, cardId);
        emitFizzle('unparseable_expression');
        return success({ fizzled: true, reason: 'unparseable board expression' });
      }
    }

    let engineResult;
    try {
      engineResult = await Promise.resolve(mathEngine.integrate(board.expression, selectedVariable));
    } catch (error) {
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_error');
      return success({ fizzled: true, reason: error instanceof Error ? error.message : 'integrate failed' });
    }

    if (!engineResult.ok || !engineResult.supported) {
      if (engineResult.reason && STUB_PATTERN.test(engineResult.reason)) {
        return failure(engineResult.reason);
      }
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_unsupported');
      return success({ fizzled: true });
    }

    const antiderivative = typeof engineResult.value === 'string'
      ? sympyToMathjs(engineResult.value)
      : String(engineResult.value);
    if (UNEVALUATED_INTEGRAL.test(antiderivative)) {
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_unsupported');
      return success({ fizzled: true });
    }

    let resultString: string;
    try {
      const F = parseExpression(antiderivative);
      const atUpper = substituteVariable(F, selectedVariable, parseExpression(upperToken));
      const atLower = substituteVariable(F, selectedVariable, parseExpression(lowerToken));
      resultString = mathEngine.simplify(`(${serialize(atUpper)}) - (${serialize(atLower)})`);
    } catch (error) {
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_error');
      return success({ fizzled: true, reason: error instanceof Error ? error.message : 'definite evaluate failed' });
    }

    if (isUndefinedOrInfiniteExpr(resultString)) {
      board.isActive = false;
      board.destroyed = true;
      moveCardToGraveyard(player, cardId);
      this.context()?.emitGameEvent?.('play_card', playerId, {
        cardId,
        cardName: cardDisplayName(cardId, card),
        boardId: board.boardId,
        variable: selectedVariable,
        lowerCardId,
        upperCardId,
        boardDestroyed: true,
      });
      return success({ boardDestroyed: true });
    }

    board.expression = resultString;
    moveCardToGraveyard(player, cardId);
    this.context()?.emitGameEvent?.('play_card', playerId, {
      cardId,
      cardName: cardDisplayName(cardId, card),
      boardId: board.boardId,
      variable: selectedVariable,
      lowerCardId,
      upperCardId,
    });
    return success();
  }
}
