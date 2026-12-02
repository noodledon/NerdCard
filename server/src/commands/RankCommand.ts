import {
  isMatrixExpression,
  isVectorExpression,
  matrixRowCount,
  vectorItemCount,
} from '../math/linalg.js';
import { parseExpression } from '../math/expressions.js';
import { mathEngine } from '../math/index.js';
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

export interface RankPayload {
  playerId: string;
  cardId: string;
  targetPlayerId?: string;
  targetBoardId?: string;
}

const STUB_PATTERN = /Not implemented in v1/;

/**
 * House n for nullity: the board's schema `dimension` immediately before
 * the write (stored length / row count). If that marker is missing or not a
 * positive integer, fall back to vector length or matrix row count from the
 * expression. Nullity = max(n − rank, 0). Column count is not used.
 */
export function ambientDimension(board: CommandBoard): number {
  if (typeof board.dimension === 'number' && Number.isInteger(board.dimension) && board.dimension > 0) {
    return board.dimension;
  }
  if (isVectorExpression(board.expression)) {
    try {
      return vectorItemCount(parseExpression(board.expression)) ?? 0;
    } catch {
      return 0;
    }
  }
  return matrixRowCount(board.expression) ?? 0;
}

function playerIdOf(player: CommandPlayer): string | undefined {
  return player.sessionId ?? player.id;
}

function resolveTarget(
  state: CommandState,
  payload: RankPayload,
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

function isLiveVectorOrMatrix(board: CommandBoard): boolean {
  const domain = board.domain;
  if (domain === 'vector') return isVectorExpression(board.expression);
  if (domain === 'matrix') return isMatrixExpression(board.expression);
  return false;
}

/** Rank input: matrices as-is; vectors wrapped as a 1-row `matrix([...])`. */
function rankSource(board: CommandBoard): string | undefined {
  if (board.domain === 'matrix' && isMatrixExpression(board.expression)) {
    return board.expression;
  }
  if (board.domain === 'vector' && isVectorExpression(board.expression)) {
    return `matrix(${board.expression.trim()})`;
  }
  return undefined;
}

function parseRank(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isInteger(parsed) && parsed >= 0) return parsed;
  }
  return undefined;
}

/**
 * Board-safe matrix expression from an rref engine value. Mathjs already
 * emits `matrix([...],[...])`. SymPy `/rref` emits a JSON blob
 * `{rref: "Matrix([[1, 2], [0, 0]])", pivot_columns: [...]}` — convert
 * that via the existing Fraction parser rather than storing JSON on the
 * board. Anything that isn't a matrix literal is left unused (no rewrite).
 */
export function rrefValueToMatrixExpression(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const trimmed = value.trim();
  if (isMatrixExpression(trimmed)) return trimmed;
  let candidate = trimmed;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && 'rref' in parsed) {
      const raw = (parsed as { rref: unknown }).rref;
      if (typeof raw !== 'string') return undefined;
      const wrapped = /^Matrix\(([\s\S]*)\)$/.exec(raw.trim());
      candidate = (wrapped ? wrapped[1] : raw).trim();
    }
  } catch {
    return undefined;
  }
  if (!isMatrixExpression(candidate)) return undefined;
  const rows = parseMatrixToFractions(candidate);
  return rows ? matrixFractionsToString(rows) : candidate;
}

/**
 * Nullity Lance (fcc-la-rank-001): writes the mathematical rank of a live
 * vector or matrix board onto schema.dimension. Own target is not
 * aggressive; opponent target is. Missing/dead boards fizzle-and-spend;
 * a live non-LA board rejects without spend. Rank-0 does not destroy the
 * board — existing §9.4 dim0 adjudication ends the match.
 */
export class RankCommand extends GameCommand<RankPayload> {
  async execute(payload: RankPayload): Promise<CommandResult> {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('rank only in play');
    const player = getPlayer(state, payload.playerId);
    if (!player) return failure('player not found');
    const card = requiredCard(player, payload.cardId);
    if (isFailure(card)) return card;
    if (card.cardType !== 'rank') return failure('rank card required');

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

    if (!isLiveVectorOrMatrix(targetBoard)) {
      return failure('vector or matrix board required');
    }

    const source = rankSource(targetBoard);
    if (!source) return failure('vector or matrix board required');

    let engineResult;
    try {
      engineResult = await Promise.resolve(mathEngine.rank(source));
    } catch (error) {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('engine_error');
      return success({ fizzled: true, reason: error instanceof Error ? error.message : 'rank failed' });
    }

    if (!engineResult.ok || !engineResult.supported) {
      if (engineResult.reason && STUB_PATTERN.test(engineResult.reason)) {
        return failure(engineResult.reason);
      }
      return failure(engineResult.reason ?? 'rank unsupported');
    }

    const rank = parseRank(engineResult.value);
    if (rank === undefined) {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('engine_error');
      return success({ fizzled: true, reason: 'rank result unreadable' });
    }

    const n = ambientDimension(targetBoard);
    const nullity = Math.max(n - rank, 0);

    if (targetBoard.domain === 'matrix' && isMatrixExpression(targetBoard.expression)) {
      try {
        const rrefResult = await Promise.resolve(mathEngine.rref(targetBoard.expression));
        const rewritten = rrefResult.ok && rrefResult.supported
          ? rrefValueToMatrixExpression(rrefResult.value)
          : undefined;
        if (rewritten) targetBoard.expression = rewritten;
      } catch {
        // Rank already landed; a messy rref is not worth fizzling the play.
      }
    }

    targetBoard.dimension = rank;
    if (opponentTarget) markAggressiveActionUsed(player);
    moveCardToGraveyard(player, payload.cardId);
    this.context()?.emitGameEvent?.('play_card', payload.playerId, {
      cardId: payload.cardId,
      cardName: cardDisplayName(payload.cardId, card),
      targetPlayerId: payload.targetPlayerId,
      targetBoardId: payload.targetBoardId ?? targetBoard.boardId,
      rank,
      nullity,
    });
    return success({
      rank,
      nullity,
      dimension: rank,
      targetBoardId: targetBoard.boardId,
    });
  }
}
