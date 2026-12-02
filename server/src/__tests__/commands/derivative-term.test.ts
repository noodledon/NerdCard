import { describe, expect, it } from 'vitest';
import { mathjsEngine } from '../../math/mathjs-engine.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import type { FunctionBoardSchema, PlayerSchema } from '../../state/schema.js';

const DERIVATIVE_ID = 'fcc-calc-derivative-001';

function gameInPlay(): NerdiClashGame {
  const game = new NerdiClashGame();
  game.addPlayer('p1', 'Player One');
  game.addPlayer('p2', 'Player Two');
  game.state.phase = Phase.play;
  game.phaseController.fsm.state.phase = Phase.play;
  game.state.currentTurnPlayerId = 'p1';
  return game;
}

function firstBoard(game: NerdiClashGame, playerId: string): FunctionBoardSchema {
  const board = game.getPlayer(playerId)?.boards[0];
  if (!board) throw new Error(`missing board for ${playerId}`);
  return board;
}

function requirePlayer(game: NerdiClashGame, playerId: string): PlayerSchema {
  const player = game.getPlayer(playerId);
  if (!player) throw new Error(`missing player ${playerId}`);
  return player;
}

function handIdsOf(game: NerdiClashGame, playerId: string): string[] {
  return [...requirePlayer(game, playerId).hand]
    .map((card) => card?.id)
    .filter((id): id is string => Boolean(id));
}

function playDerivative(
  game: NerdiClashGame,
  extra: Record<string, unknown> = {},
) {
  const board = firstBoard(game, 'p1');
  return Promise.resolve(game.dispatchIntent('p1', 'play_card', {
    cardId: DERIVATIVE_ID,
    target: { kind: 'self_board', id: board.boardId },
    ...extra,
  }));
}

describe('DerivativeCommand term targeting (§7.1)', () => {
  it('still differentiates the whole function when no term is specified', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 + 3*x + 1';
    giveCard(game, 'p1', DERIVATIVE_ID);

    const result = await playDerivative(game);
    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, '2*x + 3')).toBe(true);
    expect(handIdsOf(game, 'p1')).not.toContain(DERIVATIVE_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(1);
  });

  it('differentiates one term of a sum and leaves siblings in place', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 + 3*x + 1';
    giveCard(game, 'p1', DERIVATIVE_ID);

    const result = await playDerivative(game, { termIndex: 0 });
    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, '2*x + 3*x + 1')).toBe(true);
    expect(handIdsOf(game, 'p1')).not.toContain(DERIVATIVE_ID);
  });

  it('differentiates one term of a difference and leaves siblings in place', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 - 3*x - 1';
    giveCard(game, 'p1', DERIVATIVE_ID);

    const result = await playDerivative(game, { termIndex: 1 });
    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, 'x^2 - 3 - 1')).toBe(true);
    expect(handIdsOf(game, 'p1')).not.toContain(DERIVATIVE_ID);
  });

  it('rejects an out-of-range term selector without spending the FCC or an action', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 + 3*x + 1';
    giveCard(game, 'p1', DERIVATIVE_ID);

    const result = await playDerivative(game, { termIndex: 9 });
    expect(result).toEqual({ ok: false, reason: 'invalid term selector' });
    expect(board.expression).toBe('x^2 + 3*x + 1');
    expect(handIdsOf(game, 'p1')).toContain(DERIVATIVE_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('rejects a non-integer term selector without spending', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 + 3*x + 1';
    giveCard(game, 'p1', DERIVATIVE_ID);

    const result = await playDerivative(game, { termIndex: 1.5 });
    expect(result).toEqual({ ok: false, reason: 'invalid term selector' });
    expect(board.expression).toBe('x^2 + 3*x + 1');
    expect(handIdsOf(game, 'p1')).toContain(DERIVATIVE_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('matches the whole-function result when a one-term expression is targeted as term 0', async () => {
    const gameWhole = gameInPlay();
    const wholeBoard = firstBoard(gameWhole, 'p1');
    wholeBoard.expression = 'x^2';
    giveCard(gameWhole, 'p1', DERIVATIVE_ID);

    const gameTerm = gameInPlay();
    const termBoard = firstBoard(gameTerm, 'p1');
    termBoard.expression = 'x^2';
    giveCard(gameTerm, 'p1', DERIVATIVE_ID);

    const whole = await playDerivative(gameWhole);
    const term = await playDerivative(gameTerm, { termIndex: 0 });
    expect(whole).toEqual({ ok: true });
    expect(term).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(wholeBoard.expression, termBoard.expression)).toBe(true);
    expect(mathjsEngine.symbolicEqual(termBoard.expression, '2*x')).toBe(true);
  });

  it('treats unary minus of a sum as one term, matching whole-function at term 0', async () => {
    const gameWhole = gameInPlay();
    const wholeBoard = firstBoard(gameWhole, 'p1');
    wholeBoard.expression = '-(x + y)';
    giveCard(gameWhole, 'p1', DERIVATIVE_ID);

    const gameTerm = gameInPlay();
    const termBoard = firstBoard(gameTerm, 'p1');
    termBoard.expression = '-(x + y)';
    giveCard(gameTerm, 'p1', DERIVATIVE_ID);

    const whole = await playDerivative(gameWhole);
    const term = await playDerivative(gameTerm, { termIndex: 0 });
    expect(whole).toEqual({ ok: true });
    expect(term).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(wholeBoard.expression, termBoard.expression)).toBe(true);
  });
});
