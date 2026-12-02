import type { MathNode } from '../math/expressions.js';
import { parseExpression, serialize } from '../math/expressions.js';
import {
  exactIntegerRationalPQ,
  type IntegerPolynomialFraction,
} from '../math/polynomial.js';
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

export interface ContinuityPayload {
  playerId: string;
  cardId: string;
  boardId?: string;
}

const SCALAR_DOMAINS = new Set(['poly', 'rational', 'trig', 'exp', 'log']);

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

function isLiveScalarBoard(board: CommandBoard): boolean {
  return isBoardAlive(board) && SCALAR_DOMAINS.has(board.domain ?? '');
}

function stripParens(node: MathNode): MathNode {
  return node.transform((n: MathNode) =>
    n.type === 'ParenthesisNode'
      ? (n as unknown as { content: MathNode }).content
      : n,
  );
}

function expressionFromPQ(pq: IntegerPolynomialFraction): string | undefined {
  const num = serialize(pq.numerator);
  const den = serialize(pq.denominator);
  if (!num || !den) return undefined;
  try {
    if (den === '1') return serialize(parseExpression(num));
    return serialize(parseExpression(`(${num}) / (${den})`));
  } catch {
    return undefined;
  }
}

function alreadyReducedForm(original: string, reduced: string): boolean {
  try {
    return serialize(stripParens(parseExpression(original)))
      === serialize(stripParens(parseExpression(reduced)));
  } catch {
    return false;
  }
}

/**
 * Seam Lens (fcc-calc-continuity-001): removable-discontinuity repair on one
 * of the caster's live scalar-domain boards. Uses exactIntegerRationalPQ so
 * `(x^2-1)/(x-1)` becomes `x+1`. Already-reduced forms (`x+1`, `x/2`, `1/x`)
 * and non-rational holes (`sin(x)/x`) reject without spend. Not aggressive;
 * never sets isSingular or destroys the board.
 */
export class ContinuityCommand extends GameCommand<ContinuityPayload> {
  execute({ playerId, cardId, boardId }: ContinuityPayload): CommandResult {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('continuity only in play');

    const player = getPlayer(state, playerId);
    if (!player) return failure('player not found');

    const card = requiredCard(player, cardId);
    if (isFailure(card)) return card;
    if (card.cardType !== 'continuity') return failure('continuity card required');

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

    if (!isLiveScalarBoard(board)) {
      return failure('continuity needs a live scalar board');
    }

    if (!board.expression.trim()) {
      return failure('board expression is empty');
    }

    let pq: IntegerPolynomialFraction | null;
    try {
      pq = exactIntegerRationalPQ(parseExpression(board.expression));
    } catch (error) {
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_error');
      return success({
        fizzled: true,
        reason: error instanceof Error ? error.message : 'continuity rewrite failed',
      });
    }

    if (!pq) {
      return failure('no removable discontinuity');
    }

    const rewritten = expressionFromPQ(pq);
    if (!rewritten) {
      moveCardToGraveyard(player, cardId);
      emitFizzle('engine_error');
      return success({ fizzled: true, reason: 'continuity result unreadable' });
    }

    if (alreadyReducedForm(board.expression, rewritten)) {
      return failure('no removable discontinuity');
    }

    board.expression = rewritten;

    moveCardToGraveyard(player, cardId);
    this.context()?.emitGameEvent?.('play_card', playerId, {
      cardId,
      cardName: cardDisplayName(cardId, card),
      boardId: board.boardId,
    });
    return success({ boardId: board.boardId });
  }
}
