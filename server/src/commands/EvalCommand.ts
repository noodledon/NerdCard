import {
  cardDisplayName, cardNumericValue, failure, findCard, findCardBySubtype,
  findBoard, getPlayer, isBoardAlive, moveCardToGraveyard, phaseAllowed,
  success, type CommandResult, GameCommand,
} from './base.js';
import { releaseVariableBudget } from '../logic/setup.js';

export interface EvalPayload { playerId: string; boardIndex: number; vvcCardId: string; }

export class EvalCommand extends GameCommand<EvalPayload> {
  execute({ playerId, boardIndex, vvcCardId }: EvalPayload): CommandResult {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play', 'resolution'])) return failure('eval only in play/resolution');
    const player = getPlayer(state, playerId);
    if (!player) return failure('player not found');
    const vvc = findCard(player, vvcCardId);
    if (!vvc) return failure(`card ${vvcCardId} is not in player's hand`);
    // Catalog VVCs (server/src/data/card-catalog.json, ids vvc-1..vvc-5) carry
    // subtype "Anchor" — this previously compared against the non-existent
    // string 'variable-value', making eval_function unreachable. See report.md.
    if (vvc.subtype !== 'Anchor') return failure('valid variable-value card required');
    const evalCard = findCardBySubtype(player, 'Eval');
    if (!evalCard) return failure('requires an Evaluate card');
    const board = findBoard(player, undefined, boardIndex);
    if (!board || !isBoardAlive(board)) {
      // Fizzle still spends the cards — documented v1 (gameplay-flow.md):
      // a card that targets a destroyed board goes to the graveyard.
      moveCardToGraveyard(player, vvcCardId);
      moveCardToGraveyard(player, evalCard.id);
      this.context()?.emitGameEvent?.('fizzle', playerId, {
        source: 'eval_function',
        vvcCardId,
        cardName: cardDisplayName(vvcCardId, vvc),
        reason: 'target_gone',
      });
      return success({ fizzled: true });
    }
    const engine = this.context()?.evalEngine;
    if (!engine) return failure('evaluation engine unavailable');
    const result = engine.evaluate({ expression: board.expression }, boardIndex, cardNumericValue(vvc));
    if (result.undefined) {
      board.destroyed = true;
      board.isActive = false;
      // The eval resolved (it destroyed the board) — it still counts as this
      // turn's evaluation for stalling purposes, same as a clean eval.
      player.evaluatedThisTurn = true;
      moveCardToGraveyard(player, vvcCardId);
      moveCardToGraveyard(player, evalCard.id);
      releaseVariableBudget(player);
      this.context()?.emitGameEvent?.('eval_function', playerId, {
        boardIndex,
        vvcCardId,
        cardName: cardDisplayName(vvcCardId, vvc),
        boardDestroyed: true,
      });
      return success({ boardDestroyed: true });
    }
    // Floor at 0 — a negative evaluation must not drive HP below zero.
    player.hp10 = Math.max(0, player.hp10 + Math.floor(result.hpGain10));
    if (result.hpGain10 > 0) player.everGainedHP = true;
    player.evaluatedThisTurn = true;
    moveCardToGraveyard(player, vvcCardId);
    moveCardToGraveyard(player, evalCard.id);
    releaseVariableBudget(player);
    board.expression = '';
    this.context()?.emitGameEvent?.('eval_function', playerId, {
      boardIndex,
      vvcCardId,
      cardName: cardDisplayName(vvcCardId, vvc),
      hpGain10: result.hpGain10,
    });
    return success({ hpGain10: result.hpGain10 });
  }
}
