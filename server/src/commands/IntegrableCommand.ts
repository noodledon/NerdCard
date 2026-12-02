import { listVariables } from '../math/counters.js';
import { parseExpression } from '../math/expressions.js';
import { mathEngine } from '../math/index.js';
import {
  cardDisplayName,
  failure,
  findBoard,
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
  type CommandResult,
  GameCommand,
} from './base.js';

export interface IntegrablePayload {
  playerId: string;
  cardId: string;
  targetPlayerId?: string;
  targetBoardId?: string;
}

/**
 * House numbers that make official rulebook §7.1 playable. The text is
 * "once every three rounds" and an unspecified HP penalty on a failed
 * challenge (the function *was* integrable).
 */
export const INTEGRABLE_CHALLENGE_COOLDOWN_TURNS = 3;
export const INTEGRABLE_CHALLENGE_FAIL_PENALTY_HP10 = 50;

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
 * Integrable? (fcc-calc-integrable-001): challenge an opponent's live
 * function board. Uses the same mathEngine.integrate path as Anti-Flux.
 * Integrable → challenger pays HP, board unchanged. Not integrable →
 * destroy the board. A v1 CAS stub rejects without spending the card.
 * Aggressive — §4.2 one offensive action per turn, same lockout as Eigen Lance.
 */
export class IntegrableCommand extends GameCommand<IntegrablePayload> {
  async execute(payload: IntegrablePayload): Promise<CommandResult> {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('integrable only in play');

    const player = getPlayer(state, payload.playerId);
    if (!player) return failure('player not found');
    if (isAggressiveActionUsed(player)) {
      return failure('aggressive action already used this turn');
    }

    const card = requiredCard(player, payload.cardId);
    if (isFailure(card)) return card;
    if (card.cardType !== 'integrable') return failure('integrable card required');

    const last = player.lastIntegrableChallengeTurn ?? -1;
    const turn = state.turnIndex ?? 0;
    if (last >= 0 && turn < last + INTEGRABLE_CHALLENGE_COOLDOWN_TURNS) {
      return failure(
        `integrable challenge cooldown until turn ${last + INTEGRABLE_CHALLENGE_COOLDOWN_TURNS}`,
      );
    }

    const emitFizzle = (reason: string): void => {
      this.context()?.emitGameEvent?.('fizzle', payload.playerId, {
        source: 'play_card',
        cardId: payload.cardId,
        cardName: cardDisplayName(payload.cardId, card),
        targetId: payload.targetBoardId,
        reason,
      });
    };

    const target = getOpponent(state, payload.playerId, payload.targetPlayerId);
    if (!target) return failure('target player not found');
    const targetBoard = findBoard(target, payload.targetBoardId);
    if (!targetBoard || !isBoardAlive(targetBoard)) {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('target_gone');
      return success({ fizzled: true, boardDestroyed: false });
    }

    if (!targetBoard.expression.trim()) {
      return failure('board expression is empty');
    }

    let selectedVariable: string;
    try {
      selectedVariable = listVariables(parseExpression(targetBoard.expression))[0] || 'x';
    } catch {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('unparseable_expression');
      return success({ fizzled: true, reason: 'unparseable board expression' });
    }

    let engineResult;
    try {
      engineResult = await Promise.resolve(
        mathEngine.integrate(targetBoard.expression, selectedVariable),
      );
    } catch (error) {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('engine_error');
      return success({
        fizzled: true,
        reason: error instanceof Error ? error.message : 'integrate failed',
      });
    }

    if (engineResult.ok && engineResult.supported) {
      const resultString = typeof engineResult.value === 'string'
        ? sympyToMathjs(engineResult.value)
        : String(engineResult.value);
      if (UNEVALUATED_INTEGRAL.test(resultString)) {
        engineResult = { ok: false, supported: false, reason: 'unevaluated integral' };
      }
    }

    if (!engineResult.ok || !engineResult.supported) {
      if (engineResult.reason && STUB_PATTERN.test(engineResult.reason)) {
        return failure(engineResult.reason);
      }
      targetBoard.isActive = false;
      player.lastIntegrableChallengeTurn = turn;
      markAggressiveActionUsed(player);
      moveCardToGraveyard(player, payload.cardId);
      this.context()?.emitGameEvent?.('play_card', payload.playerId, {
        cardId: payload.cardId,
        cardName: cardDisplayName(payload.cardId, card),
        targetPlayerId: payload.targetPlayerId,
        targetBoardId: payload.targetBoardId,
        boardDestroyed: true,
        challengeSucceeded: true,
      });
      return success({
        boardDestroyed: true,
        challengeSucceeded: true,
        targetBoardId: targetBoard.boardId,
      });
    }

    player.hp10 = Math.max(0, player.hp10 - INTEGRABLE_CHALLENGE_FAIL_PENALTY_HP10);
    player.lastIntegrableChallengeTurn = turn;
    markAggressiveActionUsed(player);
    moveCardToGraveyard(player, payload.cardId);
    this.context()?.emitGameEvent?.('play_card', payload.playerId, {
      cardId: payload.cardId,
      cardName: cardDisplayName(payload.cardId, card),
      targetPlayerId: payload.targetPlayerId,
      targetBoardId: payload.targetBoardId,
      boardDestroyed: false,
      challengeSucceeded: false,
      penaltyHp10: INTEGRABLE_CHALLENGE_FAIL_PENALTY_HP10,
    });
    return success({
      challengeSucceeded: false,
      boardDestroyed: false,
      penaltyHp10: INTEGRABLE_CHALLENGE_FAIL_PENALTY_HP10,
      targetBoardId: targetBoard.boardId,
    });
  }
}
