import { isMatrixExpression } from '../math/linalg.js';
import { mathEngine } from '../math/index.js';
import type { EngineResult } from '../math/engine.js';
import { matrixFractionsToString, parseMatrixToFractions } from '../math/rref.js';
import {
  cardDisplayName,
  failure,
  findBoard,
  getPlayer,
  isAggressiveActionUsed,
  isBoardAlive,
  isFailure,
  markAggressiveActionUsed,
  moveCardToGraveyard,
  phaseAllowed,
  playerValues,
  requiredCard,
  success,
  type CommandBoard,
  type CommandPlayer,
  type CommandResult,
  type CommandState,
  GameCommand,
} from './base.js';

export interface InversePayload {
  playerId: string;
  cardId: string;
  targetPlayerId?: string;
  targetBoardId?: string;
}

const SINGULAR_EPS = 1e-9;
const STUB_PATTERN = /Not implemented in v1/;
const NO_INVERSE_PATTERN =
  /determinant is zero|singular|not invertible|no inverse|inverse does not exist|must be square|not square/i;

function playerIdOf(player: CommandPlayer): string | undefined {
  return player.sessionId ?? player.id;
}

function resolveTarget(
  state: CommandState,
  payload: InversePayload,
): { player?: CommandPlayer; board?: CommandBoard; missingPlayer: boolean } {
  if (payload.targetPlayerId) {
    const player = getPlayer(state, payload.targetPlayerId);
    if (!player) return { missingPlayer: true };
    return { player, board: findBoard(player, payload.targetBoardId), missingPlayer: false };
  }
  if (payload.targetBoardId) {
    for (const player of playerValues(state)) {
      const board = findBoard(player, payload.targetBoardId);
      if (board) return { player, board, missingPlayer: false };
    }
  }
  return { missingPlayer: false };
}

function isLiveMatrix(board: CommandBoard): boolean {
  return board.domain === 'matrix' && isMatrixExpression(board.expression);
}

function isEngineResult(value: unknown): value is EngineResult {
  return Boolean(
    value
    && typeof value === 'object'
    && 'ok' in value
    && typeof (value as EngineResult).ok === 'boolean'
    && 'supported' in value
    && typeof (value as EngineResult).supported === 'boolean',
  );
}

function isSingularMatrix(expression: string): boolean {
  try {
    return Math.abs(mathEngine.det(expression)) < SINGULAR_EPS;
  } catch {
    return false;
  }
}

function matrixCandidateFromUnknown(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'inverse' in value && typeof (value as { inverse: unknown }).inverse === 'string') {
    return (value as { inverse: string }).inverse;
  }
  if (value && typeof value === 'object' && 'inv' in value && typeof (value as { inv: unknown }).inv === 'string') {
    return (value as { inv: string }).inv;
  }
  if (value && typeof value === 'object' && 'value' in value && typeof (value as { value: unknown }).value === 'string') {
    return (value as { value: string }).value;
  }
  if (value && typeof value === 'object' && 'matrix' in value && typeof (value as { matrix: unknown }).matrix === 'string') {
    return (value as { matrix: string }).matrix;
  }
  return undefined;
}

function canonicalizeMatrixLiteral(candidate: string): string | undefined {
  if (!isMatrixExpression(candidate)) return undefined;
  const rows = parseMatrixToFractions(candidate);
  return rows ? matrixFractionsToString(rows) : candidate;
}

/**
 * Board-safe matrix expression from an inverse engine value. Mathjs already
 * emits `matrix([...],[...])`. SymPy-shaped payloads may be a JSON blob
 * `{inverse: "Matrix([[1, 0], [0, 1]])"}` or a bare `Matrix([[...]])` —
 * convert via the existing Fraction parser rather than storing JSON on the
 * board.
 */
export function invValueToMatrixExpression(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') {
    const trimmed = value.trim();
    if (isMatrixExpression(trimmed)) return trimmed;
    const wrapped = /^Matrix\(([\s\S]*)\)$/.exec(trimmed);
    if (wrapped) {
      const inner = wrapped[1].trim();
      const canonical = canonicalizeMatrixLiteral(inner);
      if (canonical) return canonical;
    }
    try {
      return invValueToMatrixExpression(JSON.parse(trimmed) as unknown);
    } catch {
      return undefined;
    }
  }
  const extracted = matrixCandidateFromUnknown(value);
  if (extracted === undefined) return undefined;
  if (extracted === value) return undefined;
  return invValueToMatrixExpression(extracted);
}

type InvertOutcome =
  | { kind: 'value'; value: unknown }
  | { kind: 'stub'; reason: string }
  | { kind: 'unsupported'; reason: string }
  | { kind: 'no_inverse'; reason: string }
  | { kind: 'throw'; error: unknown };

async function invertExpression(expression: string): Promise<InvertOutcome> {
  let raw: unknown;
  try {
    raw = await Promise.resolve(mathEngine.inv(expression));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (STUB_PATTERN.test(message)) return { kind: 'stub', reason: message };
    if (NO_INVERSE_PATTERN.test(message)) return { kind: 'no_inverse', reason: message };
    return { kind: 'throw', error };
  }

  if (isEngineResult(raw)) {
    if (!raw.ok || !raw.supported) {
      const reason = raw.reason ?? 'inverse unsupported';
      if (NO_INVERSE_PATTERN.test(reason)) return { kind: 'no_inverse', reason };
      if (STUB_PATTERN.test(reason)) return { kind: 'stub', reason };
      return { kind: 'unsupported', reason };
    }
    return { kind: 'value', value: raw.value };
  }
  return { kind: 'value', value: raw };
}

/**
 * Inverse Lance (fcc-la-inverse-001): rewrites a live matrix board to its
 * inverse (own or opponent). A non-invertible opponent matrix is destroyed
 * the same way Eigen Lance kills a singular board; a non-invertible own
 * matrix rejects without spend. Opponent resolve is aggressive; own is not.
 */
export class InverseCommand extends GameCommand<InversePayload> {
  async execute(payload: InversePayload): Promise<CommandResult> {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('inverse only in play');
    const player = getPlayer(state, payload.playerId);
    if (!player) return failure('player not found');
    const card = requiredCard(player, payload.cardId);
    if (isFailure(card)) return card;
    if (card.cardType !== 'inverse') return failure('inverse card required');

    const resolved = resolveTarget(state, payload);
    if (resolved.missingPlayer) return failure('target player not found');

    const targetPlayer = resolved.player;
    const targetBoard = resolved.board;
    const opponentTarget = Boolean(
      targetPlayer && playerIdOf(targetPlayer) !== payload.playerId,
    );
    if (opponentTarget && isAggressiveActionUsed(player)) {
      return failure('aggressive action already used this turn');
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

    if (!targetBoard || !isBoardAlive(targetBoard)) {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('target_gone');
      return success({ fizzled: true });
    }

    if (!isLiveMatrix(targetBoard)) {
      return failure('matrix board required');
    }

    const spendAndMark = (destroyed: boolean): void => {
      if (opponentTarget) markAggressiveActionUsed(player);
      moveCardToGraveyard(player, payload.cardId);
      this.context()?.emitGameEvent?.('play_card', payload.playerId, {
        cardId: payload.cardId,
        cardName: cardDisplayName(payload.cardId, card),
        targetPlayerId: payload.targetPlayerId,
        targetBoardId: payload.targetBoardId ?? targetBoard.boardId,
        boardDestroyed: destroyed,
      });
    };

    const destroySingularOpponent = (): CommandResult => {
      targetBoard.isActive = false;
      targetBoard.isSingular = true;
      spendAndMark(true);
      return success({ boardDestroyed: true, targetBoardId: targetBoard.boardId });
    };

    const rejectOwnSingular = (): CommandResult => failure('matrix is not invertible');

    if (isSingularMatrix(targetBoard.expression)) {
      return opponentTarget ? destroySingularOpponent() : rejectOwnSingular();
    }

    const outcome = await invertExpression(targetBoard.expression);
    if (outcome.kind === 'stub' || outcome.kind === 'unsupported') {
      return failure(outcome.reason);
    }
    if (outcome.kind === 'no_inverse') {
      return opponentTarget ? destroySingularOpponent() : rejectOwnSingular();
    }
    if (outcome.kind === 'throw') {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('engine_error');
      return success({
        fizzled: true,
        reason: outcome.error instanceof Error ? outcome.error.message : 'inverse failed',
      });
    }

    const rewritten = invValueToMatrixExpression(outcome.value);
    if (!rewritten) {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('engine_error');
      return success({ fizzled: true, reason: 'inverse result unreadable' });
    }

    targetBoard.expression = rewritten;
    spendAndMark(false);
    return success({
      inverted: true,
      boardDestroyed: false,
      targetBoardId: targetBoard.boardId,
    });
  }
}
