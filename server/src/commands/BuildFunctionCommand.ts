import { parseExpression } from '../math/expressions.js';
import { listVariables } from '../math/counters.js';
import { shapeForDomain } from '../math/linalg.js';
import { validateByDomain } from '../math/validation.js';
import type { MathNode } from '../math/expressions.js';
import { DEFAULT_MODE, MODE_PROFILES } from '../logic/modes.js';
import { consumeVariableBudget } from '../logic/setup.js';
import type { BaseDomain } from '../shared/types.js';
import {
  failure, findBoard, getPlayer, isBoardAlive, phaseAllowed, success, type CommandResult, GameCommand,
} from './base.js';

export interface BuildFunctionCommandPayload {
  playerId: string;
  boardId: string;
  expression: string;
}

export class BuildFunctionCommand extends GameCommand<BuildFunctionCommandPayload> {
  execute(payload: BuildFunctionCommandPayload): CommandResult {
    const state = this.gameState();
    if (!phaseAllowed(state, ['construction', 'play'])) {
      return failure('build_function only in construction or play phase');
    }
    const player = getPlayer(state, payload.playerId);
    if (!player) return failure('player not found');
    const board = findBoard(player, payload.boardId);
    if (!board) return failure('board not found');
    const profile = this.context()?.profile ?? MODE_PROFILES[DEFAULT_MODE];
    const alive = isBoardAlive(board);
    // OQ-7 (Variable Isolation): boardWipe is off there, so a destroyed board
    // may be rebuilt — resurrection is the only re-entry once every board is
    // dead. The live-expression gate below is bypassed for a resurrection:
    // the board is being re-entered, not edited. v1 keeps destroyed = dead.
    const resurrecting = !alive && profile.rebuildDestroyedBoards;
    if (!alive && !resurrecting) return failure('board is destroyed');
    // In play this command is the post-eval rebuild path only: a wiped board
    // (expression === '') may be rewritten — a live expression may NOT.
    // Modifying a standing function is what the FCC/effect cards are for.
    if (state.phase === 'play' && !resurrecting && board.expression !== '') {
      return failure('board already has a live expression');
    }
    const domain = board.domain as BaseDomain;
    let validation: ReturnType<typeof validateByDomain>;
    let node: MathNode;
    try {
      node = parseExpression(payload.expression);
      validation = validateByDomain(domain, node);
    } catch (error) {
      return failure(error instanceof Error ? error.message : 'invalid expression');
    }
    if (!validation.ok) return failure(validation.reason ?? 'invalid expression');
    // OQ-6 (Variable Isolation): building ≤1 distinct variable is a self-own —
    // the board starts already reduced into the isolation net. The gate covers
    // construction and post-wipe rebuilds alike; 0 disables it (v1/CC).
    const symbols = listVariables(node);
    if (profile.constructionMinVars > 0) {
      if (symbols.length < profile.constructionMinVars) {
        return failure(`build_function requires at least ${profile.constructionMinVars} distinct variables in this mode`);
      }
    }
    // Construction spends the budget after the FSM gate (write-free here).
    if (state.phase === 'play') {
      const budget = consumeVariableBudget(player, symbols);
      if (!budget.ok) return failure(budget.reason);
    }
    if (state.phase === 'construction') {
      // Write-free during construction: NerdiClashGame's post-dispatch path
      // owns the expression write once the FSM submission gate accepts, so a
      // rejected build_function leaves zero mutation behind.
      return success();
    }
    if (resurrecting) {
      board.isActive = true;
      board.isSingular = false;
      board.destroyed = false;
    }
    // A vector or matrix board opened by Add Board starts at a placeholder
    // rank. The expression the player actually builds is the rank (and, for
    // a numeric matrix, the singularity flag the win engine reads).
    const shape = shapeForDomain(domain, node);
    if (shape.dimension !== undefined) board.dimension = shape.dimension;
    if (shape.isSingular !== undefined) board.isSingular = shape.isSingular;
    board.expression = payload.expression;
    this.context()?.emitGameEvent?.('build_function', payload.playerId, { boardId: payload.boardId });
    return success();
  }
}
