import { listVariables } from '../math/counters.js';
import { parseExpression } from '../math/expressions.js';
import { mathEngine } from '../math/index.js';
import { DEFAULT_MODE, MODE_PROFILES } from '../logic/modes.js';
import {
  cardDisplayName,
  failure,
  findBoard,
  findCard,
  getOpponent,
  getPlayer,
  isAggressiveActionUsed,
  isBoardAlive,
  isFailure,
  markAggressiveActionUsed,
  moveCardToGraveyard,
  phaseAllowed,
  requiredCard,
  success,
  type CommandPlayer,
  type CommandResult,
  GameCommand,
} from './base.js';
import { boundToken, isNumberBoundCard } from './DefiniteIntegralCommand.js';

export interface LimitPayload {
  playerId: string;
  cardId: string;
  boardId?: string;
  /**
   * Variable Isolation overlay (doc §3.2): when the mode profile grants
   * `opp_board` scope the router resolves the target like ntTheorem — the
   * strike substitutes the chosen variable to its approach point, stripping
   * it (and any term containing it) from the opponent's board. Aggressive.
   */
  targetPlayerId?: string;
  targetBoardId?: string;
  variable?: string;
  /**
   * Official §7.1 specified approach point. Finite number or a named
   * constant the engine already accepts (`pi`). `0` is first-class and does
   * not require a card. A number/anchor still in hand may be named via
   * `approachCardId` instead; that card is never spent.
   */
  approach?: number | string;
  approachCardId?: string;
}

const STUB_PATTERN = /Not implemented in v1/;

/** Convert a SymPy result string to a math.js-compatible board expression. */
function sympyToMathjs(expr: string): string {
  return expr
    .replace(/\*\*/g, '^')
    .replace(/\boo\b/g, 'Infinity')
    .replace(/\bzoo\b/g, 'Infinity')
    .replace(/\binf\b/g, 'Infinity');
}

function isSpecifiedApproach(payload: LimitPayload): boolean {
  if (typeof payload.approachCardId === 'string' && payload.approachCardId.trim() !== '') {
    return true;
  }
  if (typeof payload.approach === 'number' && Number.isFinite(payload.approach)) {
    return true;
  }
  return typeof payload.approach === 'string' && payload.approach.trim() !== '';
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

/** Applies the catalog's limit FCC to one of the player's active boards. */
export class LimitCommand extends GameCommand<LimitPayload> {
  async execute({
    playerId,
    cardId,
    boardId,
    targetPlayerId,
    targetBoardId,
    variable,
    approach,
    approachCardId,
  }: LimitPayload): Promise<CommandResult> {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('limit only in play');

    const player = getPlayer(state, playerId);
    if (!player) return failure('player not found');

    const card = requiredCard(player, cardId);
    if (isFailure(card)) return card;
    if (card.cardType !== 'limit') return failure('limit card required');

    if (!isSpecifiedApproach({ playerId, cardId, approach, approachCardId })) {
      return failure('approach point required');
    }

    let point: number | string;
    const namedCardId = approachCardId?.trim();
    if (namedCardId) {
      if (namedCardId === cardId) return failure('approach must be a number card');
      const pointCard = findCard(player, namedCardId);
      if (!pointCard) return failure(`card ${namedCardId} is not in player's hand`);
      if (!isNumberBoundCard(pointCard) && pointCard.subtype !== 'Anchor') {
        return failure('approach must be a number card');
      }
      const token = boundToken(pointCard);
      if (!token) return failure('approach must be a number card');
      point = token;
    } else if (typeof approach === 'number') {
      point = approach;
    } else {
      point = String(approach).trim();
    }

    const targetsOpponent = targetPlayerId !== undefined || targetBoardId !== undefined;
    let boardOwner: CommandPlayer = player;
    if (targetsOpponent) {
      const profile = this.context()?.profile ?? MODE_PROFILES[DEFAULT_MODE];
      if (profile.offensiveTargeting.limit !== 'opp_board') {
        return failure('limit cannot target opponent boards in this mode');
      }
      if (isAggressiveActionUsed(player)) {
        return failure('aggressive action already used this turn');
      }
      const target = getOpponent(state, playerId, targetPlayerId);
      if (!target) return failure('target player not found');
      boardOwner = target;
    }

    const board = findBoard(boardOwner, targetsOpponent ? targetBoardId : boardId);
    const fizzleTargetId = targetsOpponent ? targetBoardId : boardId;
    const emitFizzle = (reason: string): void => {
      this.context()?.emitGameEvent?.('fizzle', playerId, {
        source: 'play_card',
        cardId,
        cardName: cardDisplayName(cardId, card),
        targetId: fizzleTargetId,
        reason,
      });
    };
    if (!board || !isBoardAlive(board)) {
      moveCardToGraveyard(player, cardId);
      // The card is spent either way — the self-board path fizzled silently
      // before wave-17 (the card vanished with no client-facing trace).
      emitFizzle('target_gone');
      return success({ fizzled: true });
    }

    if (!board.expression.trim()) {
      // A live but expressionless board has nothing to take a limit of — on
      // the opponent path the strike whiffs like any other dead target.
      if (targetsOpponent) {
        moveCardToGraveyard(player, cardId);
        emitFizzle('empty_expression');
        return success({ fizzled: true, reason: 'target expression empty' });
      }
      return failure('board expression is empty');
    }

    let selectedVariable = variable?.trim();
    if (!selectedVariable) {
      try {
        selectedVariable = listVariables(parseExpression(board.expression))[0] || 'x';
      } catch {
        // Same unguarded-parse hole as IntegralCommand — fizzle, don't throw
        // through the serialized intent lane.
        moveCardToGraveyard(player, cardId);
        emitFizzle('unparseable_expression');
        return success({ fizzled: true, reason: 'unparseable board expression' });
      }
    }
    let engineResult;
    try {
      engineResult = await Promise.resolve(
        mathEngine.limit(board.expression, selectedVariable, point),
      );
    } catch (error) {
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_error');
      return success({ fizzled: true, reason: error instanceof Error ? error.message : 'limit failed' });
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

    const playDetails = targetsOpponent
      ? { cardId, cardName: cardDisplayName(cardId, card), targetBoardId, variable: selectedVariable, approach: point }
      : { cardId, cardName: cardDisplayName(cardId, card), boardId: board.boardId, variable: selectedVariable, approach: point };

    if (isUndefinedOrInfiniteExpr(resultString)) {
      board.isActive = false;
      board.destroyed = true;
      if (targetsOpponent) markAggressiveActionUsed(player);
      this.context()?.emitGameEvent?.('play_card', playerId, {
        ...playDetails,
        boardDestroyed: true,
      });
      moveCardToGraveyard(player, cardId);
      return success(
        targetsOpponent
          ? { boardDestroyed: true, targetBoardId: board.boardId }
          : { boardDestroyed: true },
      );
    }

    board.expression = resultString;
    if (targetsOpponent) {
      markAggressiveActionUsed(player);
    }
    this.context()?.emitGameEvent?.('play_card', playerId, playDetails);
    moveCardToGraveyard(player, cardId);
    return success(targetsOpponent ? { targetBoardId: board.boardId } : {});
  }
}
