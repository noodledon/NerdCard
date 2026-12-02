import { afterEach, describe, expect, it, vi } from 'vitest';
import { TransformCommand } from '../../commands/TransformCommand.js';
import { isMatrixExpression, isVectorExpression } from '../../math/linalg.js';
import { leftMultiply2D, productToCanonicalExpression } from '../../math/transform-ops.js';
import * as transformOps from '../../math/transform-ops.js';
import { mathEngine } from '../../math/index.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import {
  FunctionBoardSchema,
  type PlayerSchema,
} from '../../state/schema.js';
import type { CommandResult, CommandState } from '../../commands/base.js';

const LUP_ID = 'fcc-la-transform-001';
const ROT_ID = 'fcc-la-transform-rot-001';
const REF_ID = 'fcc-la-transform-ref-001';
const PROJ_ID = 'fcc-la-transform-proj-001';
const SCALE_ID = 'fcc-la-transform-scale-001';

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

function asVector(board: FunctionBoardSchema, expression: string, dimension = 2): FunctionBoardSchema {
  board.domain = 'vector';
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

function playTransform(
  game: NerdiClashGame,
  cardId: string,
  kind: 'self_board' | 'opp_board',
  boardId: string,
  sessionId = 'p1',
): Promise<CommandResult> {
  giveCard(game, sessionId, cardId);
  return dispatch(game, sessionId, 'play_card', {
    cardId,
    target: { kind, id: boardId },
  });
}

describe('Transform Lens lup (existing)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rewrites an own matrix to U and spends', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([2,1],[4,3])');
    const result = await playTransform(game, LUP_ID, 'self_board', matrix.boardId);
    expect(result.ok).toBe(true);
    expect(matrix.expression).toBe('matrix([4,3],[0,-0.5])');
    expect(matrix.isActive).toBe(true);
    expect(graveyardIds(game, 'p1')).toContain(LUP_ID);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
  });

  it('fizzles and spends on a non-matrix board', async () => {
    const game = gameInPlay();
    const scalar = firstBoard(game, 'p1');
    scalar.expression = 'x^2';
    const result = await playTransform(game, LUP_ID, 'self_board', scalar.boardId);
    expect(result).toMatchObject({ ok: true, fizzled: true });
    expect(scalar.expression).toBe('x^2');
    expect(graveyardIds(game, 'p1')).toContain(LUP_ID);
  });

  it('fizzles and spends on a dead matrix', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([2,0],[0,2])');
    addBoard(game, 'p1', 'x', 'poly', 0);
    matrix.isActive = false;
    const dead = await playTransform(game, LUP_ID, 'self_board', matrix.boardId);
    expect(dead).toMatchObject({ ok: true, fizzled: true });
    expect(graveyardIds(game, 'p1')).toContain(LUP_ID);
  });

  it('fizzles and spends on a 1-D vector', async () => {
    const game = gameInPlay();
    const vector = asVector(firstBoard(game, 'p1'), '[1, 0]');
    const vec = await playTransform(game, LUP_ID, 'self_board', vector.boardId);
    expect(vec).toMatchObject({ ok: true, fizzled: true });
    expect(vector.expression).toBe('[1, 0]');
  });

  it('rejects an engine throw without spend (lup path)', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    giveCard(game, 'p1', LUP_ID);
    vi.spyOn(mathEngine, 'lup').mockImplementation(() => {
      throw new Error('cas down');
    });
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: LUP_ID,
      target: { kind: 'self_board', id: matrix.boardId },
    });
    expect(result).toEqual({ ok: false, reason: 'cas down' });
    expect(handIds(game, 'p1')).toContain(LUP_ID);
    expect(matrix.expression).toBe('matrix([1,0],[0,1])');
  });
});

describe('§7.3 named linear transforms', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const kinds: Array<{ id: string; name: string; matrix: string; vector: string }> = [
    { id: ROT_ID, name: 'rotation', matrix: 'matrix([0,-1],[1,0])', vector: '[0, 1]' },
    { id: REF_ID, name: 'reflection', matrix: 'matrix([1,0],[0,-1])', vector: '[1, 0]' },
    { id: PROJ_ID, name: 'projection', matrix: 'matrix([1,0],[0,0])', vector: '[1, 0]' },
    { id: SCALE_ID, name: 'scaling', matrix: 'matrix([2,0],[0,2])', vector: '[2, 0]' },
  ];

  for (const kind of kinds) {
    it(`${kind.name} left-multiplies a 2-D identity matrix`, async () => {
      const game = gameInPlay();
      const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
      const result = await playTransform(game, kind.id, 'self_board', matrix.boardId);
      expect(result.ok).toBe(true);
      expect(matrix.expression).toBe(kind.matrix);
      expect(isMatrixExpression(matrix.expression)).toBe(true);
      expect(graveyardIds(game, 'p1')).toContain(kind.id);
      expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
      expect(matrix.expression).not.toMatch(/\{|Matrix\(/);
    });

    it(`${kind.name} left-multiplies a 2-D vector`, async () => {
      const game = gameInPlay();
      const vector = asVector(firstBoard(game, 'p1'), '[1, 0]');
      vector.domain = 'vector';
      const result = await playTransform(game, kind.id, 'self_board', vector.boardId);
      expect(result.ok).toBe(true);
      expect(vector.expression).toBe(kind.vector);
      expect(isVectorExpression(vector.expression)).toBe(true);
      expect(graveyardIds(game, 'p1')).toContain(kind.id);
    });
  }

  it('rejects 3-D, scalar, and poly targets without spend', async () => {
    const game = gameInPlay();
    const cube = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0,0],[0,1,0],[0,0,1])', 3);
    const three = await playTransform(game, ROT_ID, 'self_board', cube.boardId);
    expect(three).toEqual({ ok: false, reason: 'transform needs a 2-D matrix or vector' });
    expect(handIds(game, 'p1')).toContain(ROT_ID);
    expect(cube.expression).toBe('matrix([1,0,0],[0,1,0],[0,0,1])');
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);

    const scalar = firstBoard(game, 'p1');
    scalar.domain = 'poly';
    scalar.expression = 'x^2';
    scalar.dimension = 0;
    const poly = await playTransform(game, REF_ID, 'self_board', scalar.boardId);
    expect(poly).toEqual({ ok: false, reason: 'transform needs a 2-D matrix or vector' });
    expect(handIds(game, 'p1')).toContain(REF_ID);

    const vec3 = addBoard(game, 'p1', '[1, 0, 0]', 'vector', 3);
    const tall = await playTransform(game, SCALE_ID, 'self_board', vec3.boardId);
    expect(tall).toEqual({ ok: false, reason: 'transform needs a 2-D matrix or vector' });
    expect(handIds(game, 'p1')).toContain(SCALE_ID);
  });

  it('rejects opponent targeting without spend', async () => {
    const game = gameInPlay();
    const opp = asMatrix(firstBoard(game, 'p2'), 'matrix([1,0],[0,1])');
    const result = await playTransform(game, ROT_ID, 'opp_board', opp.boardId);
    expect(result).toEqual({ ok: false, reason: 'own board required' });
    expect(handIds(game, 'p1')).toContain(ROT_ID);
    expect(opp.expression).toBe('matrix([1,0],[0,1])');
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('fizzles and spends on a missing or dead own board', async () => {
    const game = gameInPlay();
    giveCard(game, 'p1', ROT_ID);
    const missing = await dispatch(game, 'p1', 'play_card', {
      cardId: ROT_ID,
      target: { kind: 'self_board', id: 'no-such-board' },
    });
    expect(missing).toMatchObject({ ok: true, fizzled: true });
    expect(graveyardIds(game, 'p1')).toContain(ROT_ID);

    const dead = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    dead.isActive = false;
    giveCard(game, 'p1', PROJ_ID);
    const fizzled = await dispatch(game, 'p1', 'play_card', {
      cardId: PROJ_ID,
      target: { kind: 'self_board', id: dead.boardId },
    });
    expect(fizzled).toMatchObject({ ok: true, fizzled: true });
    expect(dead.expression).toBe('matrix([1,0],[0,1])');
    expect(graveyardIds(game, 'p1')).toContain(PROJ_ID);
  });

  it('projection of identity rewrites without setting isSingular or ending the match', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    const result = await playTransform(game, PROJ_ID, 'self_board', matrix.boardId);
    expect(result.ok).toBe(true);
    expect(matrix.expression).toBe('matrix([1,0],[0,0])');
    expect(matrix.isActive).toBe(true);
    expect(matrix.isSingular).toBe(false);
    expect(game.state.winner).toBe('');
    expect(game.state.phase).toBe(Phase.play);
  });

  it('rotating or scaling an already-singular own matrix does not set isSingular or end the match', async () => {
    const cases: Array<{ id: string; from: string; to: string }> = [
      { id: ROT_ID, from: 'matrix([1,0],[0,0])', to: 'matrix([0,0],[1,0])' },
      { id: SCALE_ID, from: 'matrix([1,0],[0,0])', to: 'matrix([2,0],[0,0])' },
    ];
    for (const kind of cases) {
      const game = gameInPlay();
      const matrix = asMatrix(firstBoard(game, 'p1'), kind.from);
      matrix.isSingular = false;
      const result = await playTransform(game, kind.id, 'self_board', matrix.boardId);
      expect(result.ok).toBe(true);
      expect(matrix.expression).toBe(kind.to);
      expect(matrix.isActive).toBe(true);
      expect(matrix.isSingular).toBe(false);
      expect(game.state.winner).toBe('');
      expect(game.state.phase).toBe(Phase.play);
    }
  });

  it('rejects a stub or unsupported product without spend', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    giveCard(game, 'p1', ROT_ID);
    vi.spyOn(transformOps, 'leftMultiply2D').mockReturnValue({
      kind: 'stub',
      reason: 'Not implemented in v1 — transform stub',
    });

    const stub = await dispatch(game, 'p1', 'play_card', {
      cardId: ROT_ID,
      target: { kind: 'self_board', id: matrix.boardId },
    });
    expect(stub.ok).toBe(false);
    expect(stub.reason).toMatch(/Not implemented in v1/);
    expect(handIds(game, 'p1')).toContain(ROT_ID);
    expect(matrix.expression).toBe('matrix([1,0],[0,1])');
  });

  it('fizzles and spends when the product engine throws', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    giveCard(game, 'p1', ROT_ID);
    vi.spyOn(transformOps, 'leftMultiply2D').mockReturnValue({
      kind: 'throw',
      error: new Error('cas down'),
    });

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: ROT_ID,
      target: { kind: 'self_board', id: matrix.boardId },
    });
    expect(result).toMatchObject({ ok: true, fizzled: true, reason: 'cas down' });
    expect(graveyardIds(game, 'p1')).toContain(ROT_ID);
    expect(matrix.expression).toBe('matrix([1,0],[0,1])');
  });

  it('fizzles and spends on an unreadable product', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    giveCard(game, 'p1', ROT_ID);
    vi.spyOn(transformOps, 'leftMultiply2D').mockReturnValue({
      kind: 'value',
      value: '{"product":"not-a-matrix"}',
    });

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: ROT_ID,
      target: { kind: 'self_board', id: matrix.boardId },
    });
    expect(result).toMatchObject({ ok: true, fizzled: true, reason: 'transform result unreadable' });
    expect(graveyardIds(game, 'p1')).toContain(ROT_ID);
    expect(matrix.expression).toBe('matrix([1,0],[0,1])');
  });

  it('writes a normalized matrix when the product is SymPy-shaped JSON', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    giveCard(game, 'p1', ROT_ID);
    vi.spyOn(transformOps, 'leftMultiply2D').mockReturnValue({
      kind: 'value',
      value: '{"product":"Matrix([[0, -1], [1, 0]])"}',
    });

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: ROT_ID,
      target: { kind: 'self_board', id: matrix.boardId },
    });
    expect(result.ok).toBe(true);
    expect(matrix.expression).toBe('matrix([0,-1],[1,0])');
    expect(matrix.expression).not.toContain('{');
    expect(isMatrixExpression(matrix.expression)).toBe(true);
  });

  it('normalizes a SymPy-shaped product instead of storing raw JSON', () => {
    expect(productToCanonicalExpression(
      '{"product":"Matrix([[0, -1], [1, 0]])"}',
    )).toBe('matrix([0,-1],[1,0])');
    expect(productToCanonicalExpression('Matrix([[1], [0]])')).toBe('[1, 0]');
    expect(productToCanonicalExpression('matrix([1,0],[0,1])')).toBe('matrix([1,0],[0,1])');
    expect(productToCanonicalExpression('not-a-matrix')).toBeUndefined();
    expect(productToCanonicalExpression('{"product":"Matrix([[1, 0], [0, 1]])"}')).not.toMatch(/\{|"product"/);
  });

  it('leftMultiply2D fail-closes on a dimension mismatch', () => {
    expect(leftMultiply2D('matrix([1,0],[0,1])', 'matrix([1,0,0],[0,1,0],[0,0,1])')).toEqual({
      kind: 'mismatch',
    });
  });

  it('rejects a missing player and a wrong card type without spend', async () => {
    const command = new TransformCommand();
    const p1 = {
      sessionId: 'p1',
      hp10: 0,
      hand: [{ id: ROT_ID, cardType: 'eigenvalue' }],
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

    expect(command.execute({ playerId: 'ghost', cardId: ROT_ID, kind: 'rotation' })).toEqual({
      ok: false,
      reason: 'player not found',
    });
    expect(command.execute({ playerId: 'p1', cardId: ROT_ID, boardId: 'p1-board', kind: 'rotation' })).toEqual({
      ok: false,
      reason: 'transform card required',
    });
    expect(p1.hand.map((card) => card.id)).toEqual([ROT_ID]);
  });
});
