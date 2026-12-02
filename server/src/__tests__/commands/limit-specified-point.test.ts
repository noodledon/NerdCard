import { afterEach, describe, expect, it, vi } from 'vitest';
import { mathEngine } from '../../math/index.js';
import { mathjsEngine } from '../../math/mathjs-engine.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import type { FunctionBoardSchema, PlayerSchema } from '../../state/schema.js';

const LIMIT_ID = 'fcc-calc-limit-001';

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

function playLimit(
  game: NerdiClashGame,
  extra: Record<string, unknown> = {},
) {
  const board = firstBoard(game, 'p1');
  return Promise.resolve(game.dispatchIntent('p1', 'play_card', {
    cardId: LIMIT_ID,
    target: { kind: 'self_board', id: board.boardId },
    approach: 0,
    ...extra,
  }));
}

describe('LimitCommand specified approach (§7.1)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('still evaluates at the specified point 0', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 + 3*x';
    giveCard(game, 'p1', LIMIT_ID);

    const result = await playLimit(game, { approach: 0 });
    expect(result).toEqual({ ok: true });
    expect(board.expression).toBe('0');
    expect(handIdsOf(game, 'p1')).not.toContain(LIMIT_ID);
  });

  it('uses a number card as the point and leaves that card in hand', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 + 3*x';
    giveCard(game, 'p1', LIMIT_ID);
    giveCard(game, 'p1', 'num-prime-2');

    const result = await playLimit(game, {
      approach: undefined,
      approachCardId: 'num-prime-2',
    });
    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, '10')).toBe(true);
    const handIds = handIdsOf(game, 'p1');
    expect(handIds).toContain('num-prime-2');
    expect(handIds).not.toContain(LIMIT_ID);
  });

  it('uses a π number/anchor card as the point and leaves that card in hand', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', LIMIT_ID);
    giveCard(game, 'p1', 'vvc-2');
    const spy = vi.spyOn(mathEngine, 'limit');

    const result = await playLimit(game, {
      approach: undefined,
      approachCardId: 'vvc-2',
    });
    expect(result).toEqual({ ok: true });
    expect(spy).toHaveBeenCalledWith('x^2', 'x', 'pi');
    expect(board.expression).not.toBe('x^2');
    expect(handIdsOf(game, 'p1')).toContain('vvc-2');
    expect(handIdsOf(game, 'p1')).not.toContain(LIMIT_ID);
  });

  it('rejects a missing approach point without spending the FCC', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 + 3*x';
    giveCard(game, 'p1', LIMIT_ID);

    const result = await playLimit(game, { approach: undefined });
    expect(result).toEqual({ ok: false, reason: 'approach point required' });
    expect(board.expression).toBe('x^2 + 3*x');
    expect(handIdsOf(game, 'p1')).toContain(LIMIT_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('destroys the board on an undefined/infinite limit and wipes via the existing win path', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', LIMIT_ID);
    vi.spyOn(mathEngine, 'limit').mockReturnValue({
      ok: true,
      supported: true,
      value: 'oo',
    });

    const result = await playLimit(game);
    expect(result).toMatchObject({ ok: true, boardDestroyed: true });
    expect(board.isActive).toBe(false);
    expect(handIdsOf(game, 'p1')).not.toContain(LIMIT_ID);
    expect(game.state.winner).toBe('p2');
    expect(game.state.winReason).toBe('singular_board');
    expect(game.state.phase).toBe(Phase.gameOver);
  });
});
