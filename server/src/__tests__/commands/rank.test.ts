import { afterEach, describe, expect, it, vi } from 'vitest';
import { RankCommand, rrefValueToMatrixExpression } from '../../commands/RankCommand.js';
import { mathEngine } from '../../math/index.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import {
  FunctionBoardSchema,
  type PlayerSchema,
} from '../../state/schema.js';
import type { CommandResult, CommandState } from '../../commands/base.js';

const CARD_ID = 'fcc-la-rank-001';

function gameInPlay(): NerdiClashGame {
  const game = new NerdiClashGame();
  game.addPlayer('p1', 'Player One');
  game.addPlayer('p2', 'Player Two');
  game.state.phase = Phase.play;
  game.phaseController.fsm.state.phase = Phase.play;
  game.state.currentTurnPlayerId = 'p1';
  return game;
}

async function gameInPlayReal(): Promise<NerdiClashGame> {
  const game = new NerdiClashGame();
  game.addPlayer('p1', 'Player One');
  game.addPlayer('p2', 'Player Two');
  game.startGame();
  await dispatch(game, 'p1', 'build_function', { boardId: boardIdFor(game, 'p1'), expression: 'x^2' });
  await dispatch(game, 'p2', 'build_function', { boardId: boardIdFor(game, 'p2'), expression: 'x^3 + x' });
  await dispatch(game, 'p1', 'draw_cards', { deckChoices: [{ deck: 'fcc', count: 2 }] });
  if (game.state.phase !== Phase.play) throw new Error(`expected play phase, got ${game.state.phase}`);
  return game;
}

function requirePlayer(game: NerdiClashGame, sessionId: string): PlayerSchema {
  const player = game.getPlayer(sessionId);
  if (!player) throw new Error(`missing player ${sessionId}`);
  return player;
}

function firstBoard(game: NerdiClashGame, sessionId: string) {
  const board = requirePlayer(game, sessionId).boards[0];
  if (!board) throw new Error(`missing board for ${sessionId}`);
  return board;
}

function boardIdFor(game: NerdiClashGame, sessionId: string): string {
  return firstBoard(game, sessionId).boardId;
}

function addBoard(
  game: NerdiClashGame,
  sessionId: string,
  expression: string,
  domain: 'vector' | 'matrix' | 'poly',
  dimension: number,
): FunctionBoardSchema {
  const player = requirePlayer(game, sessionId);
  const board = new FunctionBoardSchema();
  board.boardId = `${sessionId}_board_${player.boards.length + 1}`;
  board.ownerSessionId = sessionId;
  board.expression = expression;
  board.domain = domain;
  board.dimension = dimension;
  board.isActive = true;
  player.boards.push(board);
  player.boardCount = player.boards.length;
  return board;
}

function asLa(
  board: FunctionBoardSchema,
  domain: 'vector' | 'matrix',
  expression: string,
  dimension: number,
): FunctionBoardSchema {
  board.domain = domain;
  board.expression = expression;
  board.dimension = dimension;
  board.isActive = true;
  return board;
}

function handIds(game: NerdiClashGame, sessionId: string): string[] {
  return [...requirePlayer(game, sessionId).hand]
    .filter((card): card is NonNullable<typeof card> => card !== undefined)
    .map((card) => card.id);
}

function graveyardIds(game: NerdiClashGame, sessionId: string): string[] {
  return [...requirePlayer(game, sessionId).discardGraveyard]
    .filter((card): card is NonNullable<typeof card> => card !== undefined)
    .map((card) => card.id);
}

function dispatch(
  game: NerdiClashGame,
  sessionId: string,
  intent: string,
  payload: Record<string, unknown>,
): Promise<CommandResult> {
  return Promise.resolve(game.dispatchIntent(sessionId, intent, payload));
}

function playRank(
  game: NerdiClashGame,
  kind: 'self_board' | 'opp_board',
  boardId: string,
  sessionId = 'p1',
): Promise<CommandResult> {
  giveCard(game, sessionId, CARD_ID);
  return dispatch(game, sessionId, 'play_card', {
    cardId: CARD_ID,
    target: { kind, id: boardId },
  });
}

describe('Nullity Lance (rank)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes mathematical rank onto a full-rank matrix and spends the card without ending the match', async () => {
    const game = gameInPlay();
    const target = asLa(firstBoard(game, 'p2'), 'matrix', 'matrix([1,0],[0,1])', 2);

    const result = await playRank(game, 'opp_board', target.boardId);
    expect(result).toMatchObject({ ok: true, rank: 2, nullity: 0, dimension: 2 });
    expect(target.dimension).toBe(2);
    expect(target.isActive).toBe(true);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(handIds(game, 'p1')).not.toContain(CARD_ID);
    expect(game.state.winner).toBe('');
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(1);
  });

  it('writes rank 1 onto a nonzero vector; n − rank is the stored length minus rank', async () => {
    const game = gameInPlay();
    const target = asLa(firstBoard(game, 'p1'), 'vector', '[1, 0]', 2);

    const result = await playRank(game, 'self_board', target.boardId);
    expect(result).toMatchObject({ ok: true, rank: 1, nullity: 1, dimension: 1 });
    expect(target.dimension).toBe(1);
    expect(target.expression).toBe('[1, 0]');
    expect(game.state.winner).toBe('');
  });

  it('normalizes a SymPy rref JSON blob to a mathjs matrix literal', () => {
    expect(rrefValueToMatrixExpression(
      '{"rref":"Matrix([[1, 2], [0, 0]])","pivot_columns":[0]}',
    )).toBe('matrix([1,2],[0,0])');
    expect(rrefValueToMatrixExpression('matrix([1,2],[0,0])')).toBe('matrix([1,2],[0,0])');
    expect(rrefValueToMatrixExpression('not-a-matrix')).toBeUndefined();
  });

  it('rewrites a matrix board to RREF and records rank 1 / nullity 1', async () => {
    const game = gameInPlay();
    const target = asLa(firstBoard(game, 'p2'), 'matrix', 'matrix([1,2],[2,4])', 2);

    const result = await playRank(game, 'opp_board', target.boardId);
    expect(result).toMatchObject({ ok: true, rank: 1, nullity: 1 });
    expect(target.dimension).toBe(1);
    expect(target.expression).toBe('matrix([1,2],[0,0])');
    expect(game.state.winner).toBe('');
  });

  it('collapses a zero vector to dimension 0 and ends the match via §9.4', async () => {
    const game = await gameInPlayReal();
    const target = asLa(firstBoard(game, 'p2'), 'vector', '[0, 0]', 2);

    const result = await playRank(game, 'opp_board', target.boardId);
    expect(result).toMatchObject({ ok: true, rank: 0, nullity: 2, dimension: 0 });
    expect(target.dimension).toBe(0);
    expect(target.domain).toBe('vector');
    expect(target.isActive).toBe(true);
    expect(game.state.winner).toBe('p1');
    expect(game.state.winReason).toBe('singular_board');
    expect(game.state.phase).toBe(Phase.gameOver);
  });

  it('collapses an all-zero matrix to dimension 0 and can end the match', async () => {
    const game = await gameInPlayReal();
    const target = asLa(firstBoard(game, 'p2'), 'matrix', 'matrix([0,0],[0,0])', 2);

    const result = await playRank(game, 'opp_board', target.boardId);
    expect(result).toMatchObject({ ok: true, rank: 0, nullity: 2 });
    expect(target.dimension).toBe(0);
    expect(game.state.winner).toBe('p1');
    expect(game.state.winReason).toBe('singular_board');
  });

  it('does not kill a seat when the written rank is non-zero, even with other boards', async () => {
    const game = gameInPlay();
    const vector = asLa(firstBoard(game, 'p2'), 'vector', '[1, 0]', 2);
    addBoard(game, 'p2', 'x^2', 'poly', 0);

    const result = await playRank(game, 'opp_board', vector.boardId);
    expect(result).toMatchObject({ ok: true, rank: 1, dimension: 1 });
    expect(game.state.winner).toBe('');
  });

  it('still lets §9.4 dim0 eliminate beside a live scalar (PR #12, no extra special-case)', async () => {
    const game = await gameInPlayReal();
    const zero = asLa(firstBoard(game, 'p2'), 'vector', '[0, 0]', 2);
    addBoard(game, 'p2', 'x', 'poly', 0);

    const result = await playRank(game, 'opp_board', zero.boardId);
    expect(result).toMatchObject({ ok: true, rank: 0, dimension: 0 });
    expect(zero.dimension).toBe(0);
    expect(game.state.winner).toBe('p1');
    expect(game.state.winReason).toBe('singular_board');
  });

  it('rejects a scalar board without spending or treating dimension 0 as dim0', async () => {
    const game = gameInPlay();
    const scalar = firstBoard(game, 'p2');
    scalar.domain = 'poly';
    scalar.expression = 'x^2';
    scalar.dimension = 0;
    giveCard(game, 'p1', CARD_ID);

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: scalar.boardId },
    });
    expect(result).toEqual({ ok: false, reason: 'vector or matrix board required' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(graveyardIds(game, 'p1')).not.toContain(CARD_ID);
    expect(scalar.dimension).toBe(0);
    expect(scalar.domain).toBe('poly');
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
    expect(game.state.winner).toBe('');
  });

  it('rejects a live poly board on the caster without spend', async () => {
    const game = gameInPlay();
    giveCard(game, 'p1', CARD_ID);
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: boardIdFor(game, 'p1') },
    });
    expect(result).toEqual({ ok: false, reason: 'vector or matrix board required' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
  });

  it('fizzles and spends on a missing or dead board', async () => {
    const game = gameInPlay();
    const target = asLa(firstBoard(game, 'p2'), 'matrix', 'matrix([1,0],[0,1])', 2);
    giveCard(game, 'p1', CARD_ID);

    const missing = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: 'no-such-board' },
    });
    expect(missing).toMatchObject({ ok: true, fizzled: true });
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);

    giveCard(game, 'p1', CARD_ID);
    target.isActive = false;
    const dead = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(dead).toMatchObject({ ok: true, fizzled: true });
    expect(target.dimension).toBe(2);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(2);
  });

  it('rejects a stub/unsupported rank without spend', async () => {
    const game = gameInPlay();
    const target = asLa(firstBoard(game, 'p2'), 'matrix', 'matrix([1,0],[0,1])', 2);
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'rank').mockResolvedValue({
      ok: false,
      supported: false,
      reason: 'Not implemented in v1 — rank stub',
    });

    const stub = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(stub.ok).toBe(false);
    expect(stub.reason).toMatch(/Not implemented in v1/);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(target.dimension).toBe(2);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);

    vi.mocked(mathEngine.rank).mockResolvedValue({
      ok: false,
      supported: false,
      reason: 'rank expects a non-empty numeric 2-D matrix literal',
    });
    const unsupported = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(unsupported).toEqual({
      ok: false,
      reason: 'rank expects a non-empty numeric 2-D matrix literal',
    });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
  });

  it('fizzles and spends when the rank engine throws', async () => {
    const game = gameInPlay();
    const target = asLa(firstBoard(game, 'p2'), 'matrix', 'matrix([1,0],[0,1])', 2);
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'rank').mockImplementation(() => {
      throw new Error('cas down');
    });

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(result).toMatchObject({ ok: true, fizzled: true, reason: 'cas down' });
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(target.dimension).toBe(2);
  });

  it('marks an opponent resolve aggressive and leaves an own-board resolve free for Eigen Lance', async () => {
    const game = gameInPlay();
    const own = asLa(firstBoard(game, 'p1'), 'vector', '[1, 0]', 2);
    const opp = asLa(firstBoard(game, 'p2'), 'matrix', 'matrix([2,0],[0,3])', 2);

    const selfPlay = await playRank(game, 'self_board', own.boardId);
    expect(selfPlay.ok).toBe(true);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);

    giveCard(game, 'p1', 'fcc-la-eigenvalue-001');
    const eigen = await dispatch(game, 'p1', 'play_card', {
      cardId: 'fcc-la-eigenvalue-001',
      target: { kind: 'opp_board', id: opp.boardId },
    });
    expect(eigen.ok).toBe(true);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(true);
  });

  it('rejects a second aggressive opponent rank without spend', async () => {
    const game = gameInPlay();
    const target = asLa(firstBoard(game, 'p2'), 'matrix', 'matrix([1,0],[0,1])', 2);
    giveCard(game, 'p1', 'act-offensive-001');
    giveCard(game, 'p1', CARD_ID);

    const attack = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    });
    expect(attack.ok).toBe(true);

    const blocked = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(blocked).toEqual({ ok: false, reason: 'aggressive action already used this turn' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(target.dimension).toBe(2);
  });

  it('fizzles when rank returns an unreadable value and keeps going if rref throws', async () => {
    const game = gameInPlay();
    const target = asLa(firstBoard(game, 'p2'), 'matrix', 'matrix([1,0],[0,1])', 2);
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'rank').mockResolvedValue({ ok: true, supported: true, value: 'not-a-rank' });

    const unreadable = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(unreadable).toMatchObject({ ok: true, fizzled: true, reason: 'rank result unreadable' });
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(target.dimension).toBe(2);

    giveCard(game, 'p1', CARD_ID);
    vi.mocked(mathEngine.rank).mockResolvedValue({ ok: true, supported: true, value: 2 });
    vi.spyOn(mathEngine, 'rref').mockImplementation(() => {
      throw new Error('rref down');
    });
    const survived = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(survived).toMatchObject({ ok: true, rank: 2, dimension: 2 });
    expect(target.dimension).toBe(2);
    expect(target.expression).toBe('matrix([1,0],[0,1])');
  });

  it('rejects a missing player and a wrong card type without spend', async () => {
    const command = new RankCommand();
    const p1 = {
      sessionId: 'p1',
      hp10: 0,
      hand: [{ id: CARD_ID, cardType: 'eigenvalue' }],
      boards: [{ boardId: 'p1-board', expression: '[1, 0]', domain: 'vector', dimension: 2, isActive: true }],
      discardGraveyard: [] as Array<{ id: string }>,
    };
    const state = {
      phase: 'play',
      players: {
        p1,
        get(id: string) { return id === 'p1' ? p1 : undefined; },
        *values() { yield p1; },
      },
    } as unknown as CommandState;
    command.state = state;

    expect(await command.execute({ playerId: 'ghost', cardId: CARD_ID })).toEqual({
      ok: false,
      reason: 'player not found',
    });
    expect(await command.execute({ playerId: 'p1', cardId: CARD_ID, targetPlayerId: 'p1', targetBoardId: 'p1-board' })).toEqual({
      ok: false,
      reason: 'rank card required',
    });
    p1.hand[0]!.cardType = 'rank';
    expect(await command.execute({
      playerId: 'p1',
      cardId: CARD_ID,
      targetPlayerId: 'ghost',
      targetBoardId: 'p1-board',
    })).toEqual({
      ok: false,
      reason: 'target player not found',
    });
    expect(p1.hand.map((card) => card.id)).toEqual([CARD_ID]);
  });
});
