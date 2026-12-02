import { parseExpression } from '../math/expressions.js';
import { collectGameplaySymbols, validateByDomain, validateFreeSymbols } from '../math/validation.js';
import type { BaseDomain } from '../shared/types.js';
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

export interface AddTermPayload { playerId: string; cardId: string; boardId?: string; term: string; }

export class AddTermCommand extends GameCommand<AddTermPayload> {
  execute({ playerId, cardId, boardId, term }: AddTermPayload): CommandResult {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('add term only in play');
    const player = getPlayer(state, playerId);
    if (!player) return failure('player not found');
    const card = requiredCard(player, cardId);
    if (isFailure(card)) return card;
    const board = findBoard(player, boardId);
    if (!board || !isBoardAlive(board)) {
      moveCardToGraveyard(player, cardId);
      // The card is spent on a dead/missing board — emit so the client can
      // narrate the fizzle instead of watching the card silently vanish.
      this.context()?.emitGameEvent?.('fizzle', playerId, {
        source: 'play_card',
        cardId,
        cardName: cardDisplayName(cardId, card),
        targetId: boardId,
        reason: 'target_gone',
      });
      return success({ fizzled: true });
    }
    if (!term.trim()) return failure('term is required');
    // §6.1 / §5.1–5.2: the resulting expression must still obey the board
    // domain (degree ≤5, coefficients in −5..5, trig/exp term caps, …).
    // Reject before mutating so a failed Term Surge is retryable.
    // A wiped board (empty expression after eval) has no sum to wrap —
    // the term becomes the new expression, still domain-checked.
    const combined = board.expression.trim()
      ? `(${board.expression}) + (${term})`
      : term;
    try {
      const node = parseExpression(combined);
      const extraAllowed = new Set<string>();
      if (board.expression.trim()) {
        for (const name of collectGameplaySymbols(parseExpression(board.expression))) {
          extraAllowed.add(name);
        }
      }
      const symbols = validateFreeSymbols(node, extraAllowed);
      if (!symbols.ok) return failure(symbols.reason ?? 'unofficial variable');
      const validation = validateByDomain(board.domain as BaseDomain, node);
      if (!validation.ok) return failure(validation.reason ?? 'invalid expression');
    } catch (error) {
      return failure(error instanceof Error ? error.message : 'invalid expression');
    }
    board.expression = combined;
    moveCardToGraveyard(player, cardId);
    this.context()?.emitGameEvent?.('play_card', playerId, {
      cardId,
      cardName: cardDisplayName(cardId, card),
      boardId: board.boardId,
    });
    return success();
  }
}
