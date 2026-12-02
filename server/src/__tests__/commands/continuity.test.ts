import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContinuityCommand } from '../../commands/ContinuityCommand.js';
import * as polynomial from '../../math/polynomial.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import { pinMainBoards } from '../helpers/pin-opening.js';
import {
  FunctionBoardSchema,
  type PlayerSchema,
} from '../../state/schema.js';
import type { CommandResult, CommandState } from '../../commands/base.js';

const CARD_ID = 'fcc-calc-continuity-001';

function gameInPlay(): NerdiClashGame {
  const game = new NerdiClashGame();
  game.addPlayer('p1', 'Player One');
  game.addPlayer('p2', 'Player Two');
  game.state.phase = Phase.play;
  game.phaseController.fsm.state.phase = Phase.play;
  game.state.currentTurnPlayerId = 'p1';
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

function addBoard(
  game: NerdiClashGame,
  sessionId: string,
  expression: string,
  domain: string,
  dimension = 0,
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

function asScalar(
  board: FunctionBoardSchema,
  expression: string,
  domain: 'poly' | 'rational' | 'trig' | 'exp' | 'log' = 'rational',
): FunctionBoardSchema {
  board.domain = domain;
  board.expression = expression;
  board.dimension = 0;
  board.isActive = true;
  board.isSingular = false;
  return board;
}

function asMatrix(board: FunctionBoardSchema, expression: string): FunctionBoardSchema {
  board.domain = 'matrix';
  board.expression = expression;
  board.dimension = 2;
  board.isActive = true;
  return board;
}

function asVector(board: FunctionBoardSchema, expression: string): FunctionBoardSchema {
  board.domain = 'vector';
  board.expression = expression;
  board.dimension = 2;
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

function playContinuity(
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

describe('Seam Lens (continuity)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('repairs (x^2-1)/(x-1) to x+1 on a rational board and spends', async () => {
    const game = gameInPlay();
    pinMainBoards(game, 'rational');
    const board = asScalar(firstBoard(game, 'p1'), '(x^2 - 1) / (x - 1)', 'rational');
    const result = await playContinuity(game, 'self_board', board.boardId);
    expect(result.ok).toBe(true);
    expect(board.expression).toBe('x + 1');
    expect(board.isActive).toBe(true);
    expect(board.isSingular).toBe(false);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(handIds(game, 'p1')).not.toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
  });

  it('rejects already-reduced x+1 without spend', async () => {
    const game = gameInPlay();
    const board = asScalar(firstBoard(game, 'p1'), 'x+1', 'rational');
    const result = await playContinuity(game, 'self_board', board.boardId);
    expect(result).toEqual({ ok: false, reason: 'no removable discontinuity' });
    expect(board.expression).toBe('x+1');
    expect(board.isActive).toBe(true);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(graveyardIds(game, 'p1')).not.toContain(CARD_ID);
  });

  it('rejects 1/x without spend and keeps the board active', async () => {
    const game = gameInPlay();
    const board = asScalar(firstBoard(game, 'p1'), '1/x', 'rational');
    const result = await playContinuity(game, 'self_board', board.boardId);
    expect(result).toEqual({ ok: false, reason: 'no removable discontinuity' });
    expect(board.expression).toBe('1/x');
    expect(board.isActive).toBe(true);
    expect(board.isSingular).toBe(false);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
  });

  it('rejects opponent, vector, and matrix targets without spend', async () => {
    const game = gameInPlay();
    const opp = asScalar(firstBoard(game, 'p2'), '(x^2 - 1) / (x - 1)', 'rational');
    const oppPlay = await playContinuity(game, 'opp_board', opp.boardId);
    expect(oppPlay).toEqual({ ok: false, reason: 'own board required' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(opp.expression).toBe('(x^2 - 1) / (x - 1)');
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);

    const vector = asVector(firstBoard(game, 'p1'), '[1, 0]');
    const vecPlay = await playContinuity(game, 'self_board', vector.boardId);
    expect(vecPlay).toEqual({ ok: false, reason: 'continuity needs a live scalar board' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(vector.expression).toBe('[1, 0]');

    const matrix = asMatrix(addBoard(game, 'p1', 'matrix([1,0],[0,1])', 'matrix', 2), 'matrix([1,0],[0,1])');
    const matPlay = await playContinuity(game, 'self_board', matrix.boardId);
    expect(matPlay).toEqual({ ok: false, reason: 'continuity needs a live scalar board' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(matrix.expression).toBe('matrix([1,0],[0,1])');
  });

  it('fizzles and spends on a missing or dead own board', async () => {
    const game = gameInPlay();
    giveCard(game, 'p1', CARD_ID);
    const missing = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: 'no-such-board' },
    });
    expect(missing).toMatchObject({ ok: true, fizzled: true });
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);

    const dead = asScalar(firstBoard(game, 'p1'), '(x^2 - 1) / (x - 1)', 'rational');
    dead.isActive = false;
    addBoard(game, 'p1', 'x', 'rational');
    giveCard(game, 'p1', CARD_ID);
    const fizzled = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: dead.boardId },
    });
    expect(fizzled).toMatchObject({ ok: true, fizzled: true });
    expect(dead.expression).toBe('(x^2 - 1) / (x - 1)');
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
  });

  it('rejects a trig hole like sin(x)/x without spend', async () => {
    const game = gameInPlay();
    const board = asScalar(firstBoard(game, 'p1'), 'sin(x) / x', 'trig');
    const result = await playContinuity(game, 'self_board', board.boardId);
    expect(result).toEqual({ ok: false, reason: 'no removable discontinuity' });
    expect(board.expression).toBe('sin(x) / x');
    expect(board.isActive).toBe(true);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
  });

  it('repairs a rational polynomial ratio even on a trig board', async () => {
    const game = gameInPlay();
    const board = asScalar(firstBoard(game, 'p1'), '(x^2 - 1) / (x - 1)', 'trig');
    const result = await playContinuity(game, 'self_board', board.boardId);
    expect(result.ok).toBe(true);
    expect(board.expression).toBe('x + 1');
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
  });

  it('rejects an empty board expression without spend', async () => {
    const game = gameInPlay();
    const board = asScalar(firstBoard(game, 'p1'), '   ', 'rational');
    const result = await playContinuity(game, 'self_board', board.boardId);
    expect(result).toEqual({ ok: false, reason: 'board expression is empty' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
  });

  it('fizzles and spends when the reduced rewrite is unreadable', async () => {
    const game = gameInPlay();
    const board = asScalar(firstBoard(game, 'p1'), '(x^2 - 1) / (x - 1)', 'rational');
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(polynomial, 'exactIntegerRationalPQ').mockReturnValue({
      numerator: { toString: () => '' },
      denominator: { toString: () => '' },
    } as never);
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: board.boardId },
    });
    expect(result).toMatchObject({ ok: true, fizzled: true, reason: 'continuity result unreadable' });
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(board.expression).toBe('(x^2 - 1) / (x - 1)');
  });

  it('fizzles and spends when exactIntegerRationalPQ throws', async () => {
    const game = gameInPlay();
    const board = asScalar(firstBoard(game, 'p1'), '(x^2 - 1) / (x - 1)', 'rational');
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(polynomial, 'exactIntegerRationalPQ').mockImplementation(() => {
      throw new Error('cas down');
    });
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: board.boardId },
    });
    expect(result).toMatchObject({ ok: true, fizzled: true, reason: 'cas down' });
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(board.expression).toBe('(x^2 - 1) / (x - 1)');
    expect(board.isActive).toBe(true);
  });

  it('rejects a missing player and a wrong card type without spend', async () => {
    const command = new ContinuityCommand();
    const p1 = {
      sessionId: 'p1',
      hp10: 0,
      hand: [{ id: CARD_ID, cardType: 'limit' }],
      boards: [{ boardId: 'p1-board', expression: 'x+1', domain: 'rational', isActive: true }],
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

    expect(command.execute({ playerId: 'ghost', cardId: CARD_ID })).toEqual({
      ok: false,
      reason: 'player not found',
    });
    expect(command.execute({ playerId: 'p1', cardId: CARD_ID, boardId: 'p1-board' })).toEqual({
      ok: false,
      reason: 'continuity card required',
    });
    expect(p1.hand.map((card) => card.id)).toEqual([CARD_ID]);
  });
});
