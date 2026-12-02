import {
  is2DMatrixExpression,
  is2DVectorExpression,
  isMatrixExpression,
  isVectorExpression,
} from '../math/linalg.js';
import { mathEngine } from '../math/index.js';
import type { EngineResult } from '../math/engine.js';
import {
  leftMultiply2D,
  productToCanonicalExpression,
  type ProductOutcome,
} from '../math/transform-ops.js';
import {
  cardDisplayName,
  failure,
  findBoard,
  getPlayer,
  isBoardAlive,
  isFailure,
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

export type TransformKind = 'lup' | 'rotation' | 'reflection' | 'projection' | 'scaling';

export interface TransformPayload {
  playerId: string;
  cardId: string;
  boardId?: string;
  /** Catalog `effectParams.kind` — joined at the router. */
  kind: string;
}

const NAMED_KINDS = new Set<TransformKind>(['rotation', 'reflection', 'projection', 'scaling']);
const STUB_PATTERN = /Not implemented in v1/;
const SINGULAR_EPS = 1e-9;

/** Fixed 2×2 operators from the house reading of rulebook §7.3. */
export const TRANSFORM_OPERATORS: Record<Exclude<TransformKind, 'lup'>, string> = {
  rotation: 'matrix([0,-1],[1,0])',
  reflection: 'matrix([1,0],[0,-1])',
  projection: 'matrix([1,0],[0,0])',
  scaling: 'matrix([2,0],[0,2])',
};

function playerIdOf(player: CommandPlayer): string | undefined {
  return player.sessionId ?? player.id;
}

function resolveOwnedBoard(
  state: CommandState,
  boardId: string | undefined,
): { player?: CommandPlayer; board?: CommandBoard } {
  if (!boardId) return {};
  for (const player of playerValues(state)) {
    const board = findBoard(player, boardId);
    if (board) return { player, board };
  }
  return {};
}

function isLive2DMatrixOrVector(board: CommandBoard): boolean {
  if (!isBoardAlive(board)) return false;
  if (board.domain === 'matrix' && isMatrixExpression(board.expression) && is2DMatrixExpression(board.expression)) {
    return true;
  }
  if (board.domain === 'vector' && isVectorExpression(board.expression) && is2DVectorExpression(board.expression)) {
    return true;
  }
  return false;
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

function classifyEngineResult(raw: EngineResult): ProductOutcome {
  if (!raw.ok || !raw.supported) {
    const reason = raw.reason ?? 'transform unsupported';
    if (STUB_PATTERN.test(reason)) return { kind: 'stub', reason };
    return { kind: 'unsupported', reason };
  }
  return { kind: 'value', value: raw.value };
}

function markSingularIfNeeded(board: CommandBoard, expression: string): void {
  if (!isMatrixExpression(expression)) return;
  try {
    board.isSingular = Math.abs(mathEngine.det(expression)) < SINGULAR_EPS;
  } catch {
    board.isSingular = false;
  }
}

/**
 * Transform Lens (fcc-la-transform-001): rewrites one of the caster's matrix
 * boards to a decomposition factor. `kind: 'lup'` sets the expression to U.
 * Self-modifying — not aggressive. Fizzles on dead or non-matrix boards.
 *
 * Rotation / Reflection / Projection / Scale Lens: left-multiply a caster-owned
 * live 2-D matrix or vector by a fixed 2×2 operator. Own target is not
 * aggressive. Projection may legally leave a singular matrix for §9.4.
 */
export class TransformCommand extends GameCommand<TransformPayload> {
  execute({ playerId, cardId, boardId, kind }: TransformPayload): CommandResult {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('transform only in play');

    const player = getPlayer(state, playerId);
    if (!player) return failure('player not found');

    const card = requiredCard(player, cardId);
    if (isFailure(card)) return card;
    if (card.cardType !== 'transform') return failure('transform card required');

    if (kind !== 'lup' && !NAMED_KINDS.has(kind as TransformKind)) {
      return failure(`unsupported transform ${kind}`);
    }

    if (kind === 'lup') {
      const board = findBoard(player, boardId);
      if (!board || !isBoardAlive(board) || !isMatrixExpression(board.expression)) {
        moveCardToGraveyard(player, cardId);
        this.context()?.emitGameEvent?.('fizzle', playerId, {
          source: 'play_card',
          cardId,
          cardName: cardDisplayName(cardId, card),
          targetId: boardId,
          reason: 'not_matrix',
        });
        return success({ fizzled: true });
      }

      try {
        board.expression = mathEngine.lup(board.expression).U;
      } catch (error) {
        return failure(error instanceof Error ? error.message : 'transform failed');
      }

      moveCardToGraveyard(player, cardId);
      this.context()?.emitGameEvent?.('play_card', playerId, {
        cardId,
        cardName: cardDisplayName(cardId, card),
        boardId: board.boardId,
      });
      return success({ boardId: board.boardId });
    }

    const resolved = resolveOwnedBoard(state, boardId);
    if (resolved.player && playerIdOf(resolved.player) !== playerId) {
      return failure('own board required');
    }

    const emitFizzle = (reason: string): void => {
      this.context()?.emitGameEvent?.('fizzle', playerId, {
        source: 'play_card',
        cardId,
        cardName: cardDisplayName(cardId, card),
        targetId: boardId,
        reason,
      });
    };

    const board = resolved.board;
    if (!board || !isBoardAlive(board)) {
      moveCardToGraveyard(player, cardId);
      emitFizzle('target_gone');
      return success({ fizzled: true });
    }

    if (!isLive2DMatrixOrVector(board)) {
      return failure('transform needs a 2-D matrix or vector');
    }

    const operator = TRANSFORM_OPERATORS[kind as Exclude<TransformKind, 'lup'>];
    let outcome: ProductOutcome;
    try {
      const raw: unknown = leftMultiply2D(operator, board.expression);
      outcome = isEngineResult(raw) ? classifyEngineResult(raw) : raw as ProductOutcome;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (STUB_PATTERN.test(message)) return failure(message);
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_error');
      return success({
        fizzled: true,
        reason: error instanceof Error ? error.message : 'transform failed',
      });
    }

    if (outcome.kind === 'stub' || outcome.kind === 'unsupported') {
      return failure(outcome.reason);
    }
    if (outcome.kind === 'mismatch') {
      return failure('transform needs a 2-D matrix or vector');
    }
    if (outcome.kind === 'throw') {
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_error');
      return success({
        fizzled: true,
        reason: outcome.error instanceof Error ? outcome.error.message : 'transform failed',
      });
    }

    const rewritten = productToCanonicalExpression(outcome.value);
    if (
      !rewritten
      || (isMatrixExpression(board.expression) && !isMatrixExpression(rewritten))
      || (isVectorExpression(board.expression) && !isVectorExpression(rewritten))
    ) {
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_error');
      return success({ fizzled: true, reason: 'transform result unreadable' });
    }

    board.expression = rewritten;
    if (isMatrixExpression(rewritten)) {
      markSingularIfNeeded(board, rewritten);
    }

    moveCardToGraveyard(player, cardId);
    this.context()?.emitGameEvent?.('play_card', playerId, {
      cardId,
      cardName: cardDisplayName(cardId, card),
      boardId: board.boardId,
    });
    return success({ boardId: board.boardId });
  }
}
