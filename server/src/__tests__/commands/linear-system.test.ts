import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LinearSystemCommand,
  solveValueToVectorExpression,
} from '../../commands/LinearSystemCommand.js';
import { isMatrixExpression, isVectorExpression } from '../../math/linalg.js';
import { mathEngine } from '../../math/index.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import {
  FunctionBoardSchema,
  type PlayerSchema,
} from '../../state/schema.js';
import type { CommandResult, CommandState } from '../../commands/base.js';

const CARD_ID = 'fcc-la-system-001';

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

function playSystem(
  game: NerdiClashGame,
  kind: 'self_board' | 'opp_board',
  boardId: string,
  sessionId = 'p1',
  extra: Record<string, unknown> = {},
): Promise<CommandResult> {
  giveCard(game, sessionId, CARD_ID);
  return dispatch(game, sessionId, 'play_card', {
    cardId: CARD_ID,
    target: { kind, id: boardId },
    ...extra,
  });
}

describe("Cramer's Lance (linearSystem)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rewrites an own matching vector, leaves the matrix, and is not aggressive', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    const vector = addBoard(game, 'p1', '[3, 4]', 'vector', 2);

    const result = await playSystem(game, 'self_board', matrix.boardId);
    expect(result).toMatchObject({ ok: true, solved: true });
    expect(matrix.expression).toBe('matrix([1,0],[0,1])');
    expect(isMatrixExpression(matrix.expression)).toBe(true);
    expect(vector.expression).toBe('[3, 4]');
    expect(isVectorExpression(vector.expression)).toBe(true);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(handIds(game, 'p1')).not.toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(1);
    expect(requirePlayer(game, 'p1').hp10).toBe(0);
  });

  it('rewrites an opponent vector, subtracts 10*n hp10, and is aggressive without ending the match', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p2'), 'matrix([2,0],[0,4])');
    const vector = addBoard(game, 'p2', '[1, 1]', 'vector', 2);
    requirePlayer(game, 'p2').hp10 = 100;

    const result = await playSystem(game, 'opp_board', matrix.boardId);
    expect(result).toMatchObject({ ok: true, solved: true });
    expect(matrix.expression).toBe('matrix([2,0],[0,4])');
    expect(isVectorExpression(vector.expression)).toBe(true);
    expect(vector.expression).toBe('[1/2, 1/4]');
    expect(vector.expression).not.toMatch(/Matrix\(|\{/);
    expect(requirePlayer(game, 'p2').hp10).toBe(80);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(true);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(game.state.winner).toBe('');
  });

  it('rejects when there is no compatible live vector', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    addBoard(game, 'p1', '[1, 2, 3]', 'vector', 3);

    const result = await playSystem(game, 'self_board', matrix.boardId);
    expect(result).toEqual({ ok: false, reason: 'system needs a matching vector board' });
    expect(matrix.expression).toBe('matrix([1,0],[0,1])');
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('rejects live scalar, poly, and vector-as-target boards without spend', async () => {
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

    const vector = asVector(firstBoard(game, 'p1'), '[1, 0]');
    const vectorPlay = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: vector.boardId },
    });
    expect(vectorPlay).toEqual({ ok: false, reason: 'matrix board required' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('fizzles and spends on a missing or dead matrix board', async () => {
    const game = gameInPlay();
    const target = asMatrix(firstBoard(game, 'p2'), 'matrix([1,0],[0,1])');
    addBoard(game, 'p2', '[1, 0]', 'vector', 2);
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

  it('rejects a singular system without spend, destroy, or HP change', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p2'), 'matrix([1,2],[2,4])');
    const vector = addBoard(game, 'p2', '[1, 2]', 'vector', 2);
    requirePlayer(game, 'p2').hp10 = 100;

    const result = await playSystem(game, 'opp_board', matrix.boardId);
    expect(result).toEqual({ ok: false, reason: 'no unique solution' });
    expect(matrix.isActive).toBe(true);
    expect(matrix.isSingular).toBe(false);
    expect(matrix.expression).toBe('matrix([1,2],[2,4])');
    expect(vector.expression).toBe('[1, 2]');
    expect(requirePlayer(game, 'p2').hp10).toBe(100);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
  });

  it('rejects a stub or unsupported solve without spend or HP change', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p2'), 'matrix([1,0],[0,1])');
    const vector = addBoard(game, 'p2', '[1, 0]', 'vector', 2);
    requirePlayer(game, 'p2').hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'lusolve').mockImplementation(() => {
      throw new Error('Not implemented in v1 — linear system stub');
    });

    const stub = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: matrix.boardId },
    });
    expect(stub.ok).toBe(false);
    expect(stub.reason).toMatch(/Not implemented in v1/);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(vector.expression).toBe('[1, 0]');
    expect(requirePlayer(game, 'p2').hp10).toBe(100);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);

    vi.mocked(mathEngine.lusolve).mockReturnValue({
      ok: false,
      supported: false,
      reason: 'lusolve expects a square numeric matrix',
    } as never);

    const unsupported = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: matrix.boardId },
    });
    expect(unsupported.ok).toBe(false);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(requirePlayer(game, 'p2').hp10).toBe(100);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('fizzles and spends when the solve engine throws', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p2'), 'matrix([1,0],[0,1])');
    const vector = addBoard(game, 'p2', '[1, 0]', 'vector', 2);
    requirePlayer(game, 'p2').hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'lusolve').mockImplementation(() => {
      throw new Error('cas down');
    });

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: matrix.boardId },
    });
    expect(result).toMatchObject({ ok: true, fizzled: true, reason: 'cas down' });
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(vector.expression).toBe('[1, 0]');
    expect(requirePlayer(game, 'p2').hp10).toBe(100);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(1);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
  });

  it('clamps opponent hp10 at the existing floor of 0', async () => {
    const game = gameInPlay();
    asMatrix(firstBoard(game, 'p2'), 'matrix([1,0],[0,1])');
    addBoard(game, 'p2', '[1, 0]', 'vector', 2);
    requirePlayer(game, 'p2').hp10 = 5;

    const result = await playSystem(game, 'opp_board', firstBoard(game, 'p2').boardId);
    expect(result.ok).toBe(true);
    expect(requirePlayer(game, 'p2').hp10).toBe(0);
  });

  it('rejects a second aggressive opponent solve but still allows an own solve', async () => {
    const game = gameInPlay();
    const ownMatrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    addBoard(game, 'p1', '[1, 0]', 'vector', 2);
    const oppMatrix = asMatrix(firstBoard(game, 'p2'), 'matrix([2,0],[0,3])');
    addBoard(game, 'p2', '[1, 1]', 'vector', 2);
    giveCard(game, 'p1', 'act-offensive-001');
    giveCard(game, 'p1', CARD_ID);

    const attack = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    });
    expect(attack.ok).toBe(true);

    const blocked = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: oppMatrix.boardId },
    });
    expect(blocked).toEqual({ ok: false, reason: 'aggressive action already used this turn' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);

    const ownPlay = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: ownMatrix.boardId },
    });
    expect(ownPlay.ok).toBe(true);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
  });

  it('normalizes a SymPy-shaped solve payload instead of storing raw JSON', () => {
    expect(solveValueToVectorExpression(
      '{"solution":"Matrix([[1], [-1/2]])" }',
    )).toBe('[1, -1/2]');
    expect(solveValueToVectorExpression('Matrix([[1], [-1/2]])')).toBe('[1, -1/2]');
    expect(solveValueToVectorExpression('matrix([1],[-1/2])')).toBe('[1, -1/2]');
    expect(solveValueToVectorExpression('[1, -1/2]')).toBe('[1, -1/2]');
    expect(solveValueToVectorExpression('not-a-vector')).toBeUndefined();
    expect(solveValueToVectorExpression('{"solution":"Matrix([[1], [-1/2]])" }')).not.toMatch(/\{|"solution"/);
  });

  it('writes a normalized vector when the engine returns a SymPy-shaped payload', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([2,0],[0,4])');
    const vector = addBoard(game, 'p1', '[1, 1]', 'vector', 2);
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'lusolve').mockReturnValue('{"solution":"Matrix([[1/2], [1/4]])" }');

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'self_board', id: matrix.boardId },
    });
    expect(result.ok).toBe(true);
    expect(vector.expression).toBe('[1/2, 1/4]');
    expect(vector.expression).not.toContain('{');
    expect(matrix.expression).toBe('matrix([2,0],[0,4])');
  });

  it('fizzles when a chosen vector disappears mid-resolve', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p2'), 'matrix([1,0],[0,1])');
    const vector = addBoard(game, 'p2', '[1, 0]', 'vector', 2);
    requirePlayer(game, 'p2').hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'lusolve').mockImplementation(() => {
      vector.isActive = false;
      return 'matrix([1],[0])';
    });

    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: matrix.boardId },
    });
    expect(result).toMatchObject({ ok: true, fizzled: true });
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(requirePlayer(game, 'p2').hp10).toBe(100);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(false);
  });

  it('honors secondaryBoardId when it names a live matching vector', async () => {
    const game = gameInPlay();
    const matrix = asMatrix(firstBoard(game, 'p1'), 'matrix([1,0],[0,1])');
    const first = addBoard(game, 'p1', '[9, 9]', 'vector', 2);
    const second = addBoard(game, 'p1', '[1, 2]', 'vector', 2);

    const result = await playSystem(game, 'self_board', matrix.boardId, 'p1', {
      secondaryBoardId: second.boardId,
    });
    expect(result.ok).toBe(true);
    expect(first.expression).toBe('[9, 9]');
    expect(second.expression).toBe('[1, 2]');
  });

  it('rejects a missing player and a wrong card type without spend', async () => {
    const command = new LinearSystemCommand();
    const p1 = {
      sessionId: 'p1',
      hp10: 0,
      hand: [{ id: CARD_ID, cardType: 'inverse' }],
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
      reason: 'linear system card required',
    });
    p1.hand[0]!.cardType = 'linearSystem';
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
