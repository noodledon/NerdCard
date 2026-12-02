import { parseExpression, serialize, type MathNode } from '../math/expressions.js';
import {
  isMatrixExpression,
  isVectorExpression,
  matrixRowCount,
  vectorItemCount,
} from '../math/linalg.js';
import { mathEngine } from '../math/index.js';
import type { EngineResult } from '../math/engine.js';
import { parseMatrixToFractions, rankFractions } from '../math/rref.js';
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

export interface LinearSystemPayload {
  playerId: string;
  cardId: string;
  targetPlayerId?: string;
  targetBoardId?: string;
  secondaryBoardId?: string;
}

const STUB_PATTERN = /Not implemented in v1/;
const NO_UNIQUE_PATTERN =
  /singular|not invertible|no unique|underdetermined|inconsistent|must be square|not square|dimension mismatch|size mismatch|cannot solve/i;

function playerIdOf(player: CommandPlayer): string | undefined {
  return player.sessionId ?? player.id;
}

function resolveTarget(
  state: CommandState,
  payload: LinearSystemPayload,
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

function vectorLength(expression: string): number | undefined {
  try {
    return vectorItemCount(parseExpression(expression));
  } catch {
    return undefined;
  }
}

function isLiveMatchingVector(board: CommandBoard, rowCount: number): boolean {
  if (!isBoardAlive(board) || board.domain !== 'vector') return false;
  if (!isVectorExpression(board.expression)) return false;
  return vectorLength(board.expression) === rowCount;
}

function firstMatchingVector(owner: CommandPlayer, rowCount: number): CommandBoard | undefined {
  for (const board of owner.boards) {
    if (isLiveMatchingVector(board, rowCount)) return board;
  }
  return undefined;
}

function pickVectorBoard(
  owner: CommandPlayer,
  rowCount: number,
  secondaryBoardId?: string,
): CommandBoard | undefined {
  if (secondaryBoardId) {
    const named = findBoard(owner, secondaryBoardId);
    if (named && isLiveMatchingVector(named, rowCount)) return named;
  }
  return firstMatchingVector(owner, rowCount);
}

function arrayItems(node: MathNode): MathNode[] | undefined {
  if (node.type !== 'ArrayNode') return undefined;
  return (node as unknown as { items?: MathNode[] }).items;
}

/** Column `matrix([a],[b])` form for `mathEngine.lusolve`. */
export function vectorExpressionToColumnMatrix(expression: string): string | undefined {
  try {
    const items = arrayItems(parseExpression(expression));
    if (!items || items.length === 0) return undefined;
    if (items.some((item) => item.type === 'ArrayNode')) return undefined;
    const cells = items.map((item) => serialize(item).replace(/\s+/g, ''));
    return `matrix(${cells.map((cell) => `[${cell}]`).join(',')})`;
  } catch {
    return undefined;
  }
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

function solutionCandidateFromUnknown(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ['solution', 'lusolve', 'x', 'vector', 'value']) {
    const candidate = record[key];
    if (typeof candidate === 'string') return candidate;
  }
  return undefined;
}

function fractionsToVectorLiteral(rows: import('mathjs').Fraction[][]): string | undefined {
  if (rows.length === 0) return undefined;
  if (rows.length === 1 && (rows[0]?.length ?? 0) > 1) {
    return `[${rows[0]!.map((cell) => cell.toFraction()).join(', ')}]`;
  }
  if (rows.some((row) => row.length !== 1)) return undefined;
  return `[${rows.map((row) => row[0]!.toFraction()).join(', ')}]`;
}

/**
 * Board-safe vector expression from a linear-solve engine value. Mathjs
 * lusolve emits a column `matrix([...],[...])`. SymPy-shaped payloads may be
 * JSON `{solution: "Matrix([[1], [-1/2]])"}` or a bare `Matrix([[...]])` —
 * convert via the existing Fraction parser rather than storing JSON on the
 * board.
 */
export function solveValueToVectorExpression(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') {
    const trimmed = value.trim();
    if (isVectorExpression(trimmed)) return trimmed;
    const wrapped = /^Matrix\(([\s\S]*)\)$/.exec(trimmed);
    const candidate = wrapped ? wrapped[1].trim() : trimmed;
    if (isMatrixExpression(candidate) || isMatrixExpression(trimmed)) {
      const rows = parseMatrixToFractions(isMatrixExpression(candidate) ? candidate : trimmed);
      if (rows) {
        const vector = fractionsToVectorLiteral(rows);
        if (vector) return vector;
      }
    }
    try {
      return solveValueToVectorExpression(JSON.parse(trimmed) as unknown);
    } catch {
      return undefined;
    }
  }
  const extracted = solutionCandidateFromUnknown(value);
  if (extracted === undefined || extracted === value) return undefined;
  return solveValueToVectorExpression(extracted);
}

function hasUniqueSquareSolution(expression: string): boolean | undefined {
  const rows = parseMatrixToFractions(expression);
  if (!rows) return undefined;
  const n = rows.length;
  const cols = rows[0]?.length ?? 0;
  if (n === 0 || n !== cols) return false;
  return rankFractions(rows) === n;
}

type SolveOutcome =
  | { kind: 'value'; value: unknown }
  | { kind: 'stub'; reason: string }
  | { kind: 'unsupported'; reason: string }
  | { kind: 'no_unique'; reason: string }
  | { kind: 'throw'; error: unknown };

function classifyFailureReason(reason: string): SolveOutcome {
  if (STUB_PATTERN.test(reason)) return { kind: 'stub', reason };
  if (NO_UNIQUE_PATTERN.test(reason)) return { kind: 'no_unique', reason: 'no unique solution' };
  return { kind: 'unsupported', reason };
}

async function solveSystem(matrixExpr: string, vectorExpr: string): Promise<SolveOutcome> {
  const unique = hasUniqueSquareSolution(matrixExpr);
  if (unique === false) return { kind: 'no_unique', reason: 'no unique solution' };

  const bColumn = vectorExpressionToColumnMatrix(vectorExpr);
  if (!bColumn) return { kind: 'no_unique', reason: 'no unique solution' };

  const aRows = parseMatrixToFractions(matrixExpr);
  const bRows = parseMatrixToFractions(bColumn);
  if (aRows && bRows && aRows.length !== bRows.length) {
    return { kind: 'no_unique', reason: 'no unique solution' };
  }
  if (aRows && bRows && (aRows[0]?.length ?? 0) !== bRows.length) {
    return { kind: 'no_unique', reason: 'no unique solution' };
  }

  const bForEngine = bRows
    ? `matrix(${bRows.map((row) => `[${Number(row[0])}]`).join(',')})`
    : bColumn;

  let raw: unknown;
  try {
    raw = await Promise.resolve(mathEngine.lusolve(matrixExpr, bForEngine));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (STUB_PATTERN.test(message)) return { kind: 'stub', reason: message };
    if (NO_UNIQUE_PATTERN.test(message)) return { kind: 'no_unique', reason: 'no unique solution' };
    return { kind: 'throw', error };
  }

  if (isEngineResult(raw)) {
    if (!raw.ok || !raw.supported) {
      return classifyFailureReason(raw.reason ?? 'linear system unsupported');
    }
    return { kind: 'value', value: raw.value };
  }
  return { kind: 'value', value: raw };
}

/**
 * Cramer's Lance (fcc-la-system-001): solves Ax = b on one owner's live
 * matrix A and a matching live vector b. Unique solutions rewrite the
 * vector board. Opponent unique solves also subtract 10*n hp10 immediately.
 * Singular / non-unique systems reject without spend — Inverse Lance is
 * the singular-attack card.
 */
export class LinearSystemCommand extends GameCommand<LinearSystemPayload> {
  async execute(payload: LinearSystemPayload): Promise<CommandResult> {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('linear system only in play');
    const player = getPlayer(state, payload.playerId);
    if (!player) return failure('player not found');
    const card = requiredCard(player, payload.cardId);
    if (isFailure(card)) return card;
    if (card.cardType !== 'linearSystem') return failure('linear system card required');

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

    const rowCount = matrixRowCount(targetBoard.expression);
    if (rowCount === undefined) {
      return failure('matrix board required');
    }

    const vectorBoard = targetPlayer
      ? pickVectorBoard(targetPlayer, rowCount, payload.secondaryBoardId)
      : undefined;
    if (!vectorBoard) {
      return failure('system needs a matching vector board');
    }

    const spendAndMark = (): void => {
      if (opponentTarget) markAggressiveActionUsed(player);
      moveCardToGraveyard(player, payload.cardId);
      this.context()?.emitGameEvent?.('play_card', payload.playerId, {
        cardId: payload.cardId,
        cardName: cardDisplayName(payload.cardId, card),
        targetPlayerId: payload.targetPlayerId,
        targetBoardId: payload.targetBoardId ?? targetBoard.boardId,
        vectorBoardId: vectorBoard.boardId,
      });
    };

    const outcome = await solveSystem(targetBoard.expression, vectorBoard.expression);
    if (outcome.kind === 'stub' || outcome.kind === 'unsupported') {
      return failure(outcome.reason);
    }
    if (outcome.kind === 'no_unique') {
      return failure('no unique solution');
    }
    if (outcome.kind === 'throw') {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('engine_error');
      return success({
        fizzled: true,
        reason: outcome.error instanceof Error ? outcome.error.message : 'linear system failed',
      });
    }

    if (!isBoardAlive(targetBoard) || !isBoardAlive(vectorBoard)) {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('target_gone');
      return success({ fizzled: true, reason: 'vector board gone' });
    }

    const rewritten = solveValueToVectorExpression(outcome.value);
    if (!rewritten || !isVectorExpression(rewritten)) {
      moveCardToGraveyard(player, payload.cardId);
      emitFizzle('engine_error');
      return success({ fizzled: true, reason: 'solve result unreadable' });
    }

    const n = vectorLength(rewritten) ?? rowCount;
    const matrixExpression = targetBoard.expression;
    vectorBoard.expression = rewritten;
    if (opponentTarget && targetPlayer) {
      targetPlayer.hp10 = Math.max(0, targetPlayer.hp10 - 10 * n);
    }
    spendAndMark();
    return success({
      solved: true,
      targetBoardId: targetBoard.boardId,
      vectorBoardId: vectorBoard.boardId,
      matrixExpression,
    });
  }
}
