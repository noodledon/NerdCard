import { afterEach, describe, expect, it, vi } from 'vitest';
import { InverseCommand, invValueToMatrixExpression } from '../../commands/InverseCommand.js';
import { isMatrixExpression } from '../../math/linalg.js';
import { mathEngine } from '../../math/index.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import {
  FunctionBoardSchema,
  type PlayerSchema,
} from '../../state/schema.js';
import type { CommandResult, CommandState } from '../../commands/base.js';

const CARD_ID = 'fcc-la-inverse-001';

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

function asMatrix(board: FunctionBoardSchema, expression: string, dimension = 2): FunctionBoardSchema {
  board.domain = 'matrix';
  board.expression = expression;
  board.dimension = dimension;
  board.isActive = true;
  board.isSingular = false;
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

function playInverse(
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

describe('Inverse Lance (inverse)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('inverts an own identity matrix in place and spends the card', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');

    const result = await playInverse(game, 'self_board', target.boardId);
    expect(result).toMatchObject({ ok: true, inverted: true, boardDestroyed: false });
    expect(target.expression).toBe('matrix([1,0],[0,1])');
    expect(isMatrixExpression(target.expression)).toBe(true);
    expect(target.isActive).toBe(true);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(handIds(game, 'p1')).not.toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(1);
  });

  it('inverts an opponent diagonal matrix to a canonical matrix expression', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p2'), 'matrix([2,0],[0,4])');

    const result = await playInverse(game, 'opp_board', target.boardId);
    expect(result).toMatchObject({ ok: true, inverted: true });
    expect(isMatrixExpression(target.expression)).toBe(true);
    expect(target.expression).toMatch(/^matrix\(/);
    expect(target.expression).not.toMatch(/Matrix\(/);
    expect(Math.abs(mathEngine.det(target.expression) - 0.125)).toBeLessThan(1e-9);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(true);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(game.state.winner).toBe('');
  });

  it('destroys a singular opponent matrix and can end the match via singular_board', async () => {
    const game = await gameInPlayReal();
    const target = asMatrix(firstBoard(game, 'p2'), 'matrix([1,2],[2,4])');

    const result = await playInverse(game, 'opp_board', target.boardId);
    expect(result).toMatchObject({ ok: true, boardDestroyed: true });
    expect(target.isActive).toBe(false);
    expect(target.isSingular).toBe(true);
    expect(target.expression).toBe('matrix([1,2],[2,4])');
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(true);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(game.state.winner).toBe('p1');
    expect(game.state.winReason).toBe('singular_board');
    expect(game.state.phase).toBe(Phase.gameOver);
  });

  it('still ends the match when a singular opponent matrix sits beside a live scalar', async () => {
    const game = await gameInPlayReal();
    const target = asMatrix(firstBoard(game, 'p2'), 'matrix([1,2],[2,4])');
    addBoard(game, 'p2', 'x', 'poly', 0);

    const result = await playInverse(game, 'opp_board', target.boardId);
    expect(result).toMatchObject({ ok: true, boardDestroyed: true });
    expect(target.isSingular).toBe(true);
    expect(game.state.winner).toBe('p1');
    expect(game.state.winReason).toBe('singular_board');
  });

  it('rejects an own singular matrix without spend, action burn, or board change', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p1'), 'matrix([1,2],[2,4])');

    const result = await playInverse(game, 'self_board', target.boardId);
    expect(result).toEqual({ ok: false, reason: 'matrix is not invertible' });
    expect(target.expression).toBe('matrix([1,2],[2,4])');
    expect(target.isActive).toBe(true);
    expect(target.isSingular).toBe(false);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(graveyardIds(game, 'p1')).not.toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
    expect(game.state.winner).toBe('');
  });

  it('rejects live scalar, vector, and poly boards without spend', async () => {
    const game = gameInPlay();
    const scalar = firstBoard(game, 'p2');
    scalar.domain = 'poly';
    scalar.expression = 'x^2';
    giveCard(game, 'p1', CARD_ID);

    const poly = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: scalar.boardId },
    });
    expect(poly).toEqual({ ok: false, reason: 'matrix board required' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);

    const vector = asMatrix(firstBoard(game, 'p1'), '[1, 0]');
    vector.domain = 'vector';
    vector.expression = '[1, 0]';
    const vectorPlay = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: vector.boardId },
    });
    expect(vectorPlay).toEqual({ ok: false, reason: 'matrix board required' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('fizzles and spends on a missing or dead board', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p2'), 'matrix([1,0],[0,1])');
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
    expect(target.expression).toBe('matrix([1,0],[0,1])');
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(2);
  });

  it('destroys an opponent matrix when the engine says there is no inverse', async () => {
    const game = await gameInPlayReal();
    const target = asMatrix(firstBoard(game, 'p2'), 'matrix([2,0],[0,3])');
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'det').mockReturnValue(6);
    vi.spyOn(mathEngine, 'inv').mockImplementation(() => {
      throw new Error('Cannot calculate inverse, determinant is zero');
    });

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(result).toMatchObject({ ok: true, boardDestroyed: true });
    expect(target.isActive).toBe(false);
    expect(target.isSingular).toBe(true);
    expect(game.state.winReason).toBe('singular_board');
  });

  it('rejects an own matrix when the engine says there is no inverse', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p1'), 'matrix([2,0],[0,3])');
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'det').mockReturnValue(6);
    vi.spyOn(mathEngine, 'inv').mockImplementation(() => {
      throw new Error('Cannot calculate inverse, determinant is zero');
    });

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: target.boardId },
    });
    expect(result).toEqual({ ok: false, reason: 'matrix is not invertible' });
    expect(target.isActive).toBe(true);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
  });

  it('accepts an EngineResult inverse payload and writes the normalized matrix', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p1'), 'matrix([2,0],[0,4])');
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'inv').mockReturnValue({
      ok: true,
      supported: true,
      value: 'matrix([1/2,0],[0,1/4])',
    } as never);

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: target.boardId },
    });
    expect(result.ok).toBe(true);
    expect(target.expression).toBe('matrix([1/2,0],[0,1/4])');
  });

  it('rejects a stub or unsupported inverse without spend', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p2'), 'matrix([1,0],[0,1])');
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'inv').mockImplementation(() => {
      throw new Error('Not implemented in v1 — inverse stub');
    });

    const stub = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(stub.ok).toBe(false);
    expect(stub.reason).toMatch(/Not implemented in v1/);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(target.expression).toBe('matrix([1,0],[0,1])');
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);

    vi.mocked(mathEngine.inv).mockReturnValue({
      ok: false,
      supported: false,
      reason: 'inverse expects a non-empty numeric 2-D matrix literal',
    } as never);

    const unsupported = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(unsupported).toEqual({
      ok: false,
      reason: 'inverse expects a non-empty numeric 2-D matrix literal',
    });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('fizzles and spends when the inverse engine throws', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p2'), 'matrix([1,0],[0,1])');
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'inv').mockImplementation(() => {
      throw new Error('cas down');
    });

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(result).toMatchObject({ ok: true, fizzled: true, reason: 'cas down' });
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(target.expression).toBe('matrix([1,0],[0,1])');
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(1);
  });

  it('marks an opponent resolve aggressive and leaves an own-board resolve free', async () => {
    const game = gameInPlay();
    const own = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    const opp = asMatrix(firstBoard(game, 'p2'), 'matrix([2,0],[0,3])');

    const selfPlay = await playInverse(game, 'self_board', own.boardId);
    expect(selfPlay.ok).toBe(true);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);

    const oppPlay = await playInverse(game, 'opp_board', opp.boardId);
    expect(oppPlay.ok).toBe(true);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(true);
  });

  it('rejects a second aggressive opponent inverse without spend, but still allows an own invert', async () => {
    const game = gameInPlay();
    const own = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    const opp = asMatrix(firstBoard(game, 'p2'), 'matrix([2,0],[0,3])');
    giveCard(game, 'p1', 'act-offensive-001');
    giveCard(game, 'p1', CARD_ID);

    const attack = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    });
    expect(attack.ok).toBe(true);

    const blocked = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: opp.boardId },
    });
    expect(blocked).toEqual({ ok: false, reason: 'aggressive action already used this turn' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);

    const ownPlay = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: own.boardId },
    });
    expect(ownPlay.ok).toBe(true);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
  });

  it('normalizes a SymPy-shaped inverse payload instead of storing raw JSON', () => {
    expect(invValueToMatrixExpression(
      '{"inverse":"Matrix([[1, 0], [0, 1]])"}',
    )).toBe('matrix([1,0],[0,1])');
    expect(invValueToMatrixExpression('Matrix([[1/2, 0], [0, 1/4]])')).toBe('matrix([1/2,0],[0,1/4])');
    expect(invValueToMatrixExpression('matrix([1,0],[0,1])')).toBe('matrix([1,0],[0,1])');
    expect(invValueToMatrixExpression('not-a-matrix')).toBeUndefined();
    expect(invValueToMatrixExpression('{"inverse":"Matrix([[1, 0], [0, 1]])"}')).not.toMatch(/\{|"inverse"/);
  });

  it('fizzles when inverse returns an unreadable value', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p2'), 'matrix([1,0],[0,1])');
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'inv').mockReturnValue('{"inverse":"not-a-matrix"}');

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(result).toMatchObject({ ok: true, fizzled: true, reason: 'inverse result unreadable' });
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(target.expression).toBe('matrix([1,0],[0,1])');
  });

  it('writes a normalized matrix when the engine returns a SymPy-shaped payload', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p1'), 'matrix([2,0],[0,4])');
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'inv').mockReturnValue('{"inverse":"Matrix([[1/2, 0], [0, 1/4]])"}');

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: target.boardId },
    });
    expect(result.ok).toBe(true);
    expect(target.expression).toBe('matrix([1/2,0],[0,1/4])');
    expect(target.expression).not.toContain('{');
  });

  it('rejects a missing player and a wrong card type without spend', async () => {
    const command = new InverseCommand();
    const p1 = {
      sessionId: 'p1',
      hp10: 0,
      hand: [{ id: CARD_ID, cardType: 'eigenvalue' }],
      boards: [{ boardId: 'p1-board', expression: 'matrix([1,0],[0,1])', domain: 'matrix', dimension: 2, isActive: true }],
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
      reason: 'inverse card required',
    });
    p1.hand[0]!.cardType = 'inverse';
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
