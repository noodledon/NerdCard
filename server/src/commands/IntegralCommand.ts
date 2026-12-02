import { listVariables } from '../math/counters.js';
import { parseExpression } from '../math/expressions.js';
import { mathEngine } from '../math/index.js';
import {
  cardDisplayName,
  failure,
  findBoard,
  getPlayer,
  isBoardAlive,
  isFailure,
  moveCardToGraveyard,
  phaseAllowed,
  requiredCard,
  success,
  type CommandResult,
  GameCommand,
} from './base.js';

export interface IntegralPayload {
  playerId: string;
  cardId: string;
  boardId?: string;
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

/** Applies the catalog's integral FCC to one of the player's active boards. */
export class IntegralCommand extends GameCommand<IntegralPayload> {
  async execute({ playerId, cardId, boardId, variable }: IntegralPayload): Promise<CommandResult> {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('integral only in play');

    const player = getPlayer(state, playerId);
    if (!player) return failure('player not found');

    const card = requiredCard(player, cardId);
    if (isFailure(card)) return card;
    if (card.cardType !== 'integral') return failure('integral card required');

    // Every fizzle emits with a normalized snake_case reason — the card is
    // spent, so a silent fizzle leaves the client watching it vanish.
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

    const namedVariable = readIntegralVariable(variable);
    if (namedVariable === 'invalid') return failure('invalid variable');

    let selectedVariable = namedVariable;
    if (!selectedVariable) {
      try {
        selectedVariable = listVariables(parseExpression(board.expression))[0] || 'x';
      } catch {
        // A board expression math.js can't parse must fizzle like an engine
        // failure — an unguarded throw escapes the command and rejects the
        // serialized intent lane with no error surfaced to the client.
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

    const resultString = typeof engineResult.value === 'string'
      ? sympyToMathjs(engineResult.value)
      : String(engineResult.value);
    if (UNEVALUATED_INTEGRAL.test(resultString)) {
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_unsupported');
      return success({ fizzled: true });
    }
    board.expression = resultString;
    moveCardToGraveyard(player, cardId);
    this.context()?.emitGameEvent?.('play_card', playerId, {
      cardId,
      cardName: cardDisplayName(cardId, card),
      boardId: board.boardId,
      variable: selectedVariable,
    });
    return success();
  }
}

/** Omitted/blank is first-symbol. Non-identifiers never spend. */
function readIntegralVariable(value: string | undefined): string | undefined | 'invalid' {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) return 'invalid';
  return trimmed;
}
