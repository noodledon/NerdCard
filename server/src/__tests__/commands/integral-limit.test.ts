import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCardById } from '../../data/load-catalog.js';
import { mathEngine } from '../../math/index.js';
import { mathjsEngine } from '../../math/mathjs-engine.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import { catalogCardToSchema, type FunctionBoardSchema, type PlayerSchema } from '../../state/schema.js';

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

describe.skipIf(process.env.USE_SYMPY === 'true')(
  'IntegralCommand and LimitCommand (default mathjs engine)',
  () => {
  it('integral transforms a polynomial board and graveyards the card', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 + 3*x';
    giveCard(game, 'p1', 'fcc-calc-integral-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'none' },
    }));

    expect(result).toEqual({ ok: true });
    expect(
      mathjsEngine.symbolicEqual(board.expression, 'x^3/3 + 3*x^2/2'),
    ).toBe(true);
    const handIds = [...p1.hand].map((c) => c?.id);
    expect(handIds).not.toContain('fcc-calc-integral-001');
  });

  it('still integrates the first variable when variable is omitted', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    const board = firstBoard(game, 'p1');
    board.expression = 'x*y + y^2';
    giveCard(game, 'p1', 'fcc-calc-integral-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'self_board', id: board.boardId },
    }));

    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, 'y*x^2/2 + y^2*x')).toBe(true);
    expect([...p1.hand].map((c) => c?.id)).not.toContain('fcc-calc-integral-001');
  });

  it('integrates the named variable and leaves the other as a coefficient', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    const board = firstBoard(game, 'p1');
    board.expression = 'x*y + y^2';
    giveCard(game, 'p1', 'fcc-calc-integral-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'self_board', id: board.boardId },
      variable: 'y',
    }));

    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, 'x*y^2/2 + y^3/3')).toBe(true);
    expect([...p1.hand].map((c) => c?.id)).not.toContain('fcc-calc-integral-001');
  });

  it('rejects a non-identifier variable without spend or write', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    const board = firstBoard(game, 'p1');
    board.expression = 'x*y + y^2';
    giveCard(game, 'p1', 'fcc-calc-integral-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'self_board', id: board.boardId },
      variable: 'Stryker was here!',
    }));

    expect(result).toEqual({ ok: false, reason: 'invalid variable' });
    expect(board.expression).toBe('x*y + y^2');
    expect([...p1.hand].map((c) => c?.id)).toContain('fcc-calc-integral-001');
    expect(p1.actionsUsedThisTurn).toBe(0);
  });

  it('an empty-string variable omits the pick and uses the first symbol', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x*y + y^2';
    giveCard(game, 'p1', 'fcc-calc-integral-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'self_board', id: board.boardId },
      variable: '',
    }));

    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, 'y*x^2/2 + y^2*x')).toBe(true);
  });

  it('limit substitutes on a polynomial board and graveyards the card', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 + 3*x';
    giveCard(game, 'p1', 'fcc-calc-limit-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-limit-001',
      target: { kind: 'none' },
      approach: 0,
    }));

    expect(result).toEqual({ ok: true });
    expect(board.expression).toBe('0');
    const handIds = [...p1.hand].map((c) => c?.id);
    expect(handIds).not.toContain('fcc-calc-limit-001');
  });

  it('integral does not rewrite a non-elementary exp(-x^2) board', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    const board = firstBoard(game, 'p1');
    board.expression = 'exp(-x^2)';
    giveCard(game, 'p1', 'fcc-calc-integral-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'none' },
    }));

    expect(result.ok).toBe(false);
    expect(board.expression).toBe('exp(-x^2)');
    const handIds = [...p1.hand].map((c) => c?.id);
    expect(handIds).toContain('fcc-calc-integral-001');
  });

  it('integral returns ok:false on the stub for a non-polynomial board', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    firstBoard(game, 'p1').expression = 'sin(x)';
    giveCard(game, 'p1', 'fcc-calc-integral-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'none' },
    }));

    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/Not implemented in v1/);
    const handIds = [...p1.hand].map((c) => c?.id);
    expect(handIds).toContain('fcc-calc-integral-001');
  });

  it('limit returns ok:false on the stub for a non-polynomial board', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    firstBoard(game, 'p1').expression = 'sin(x)';
    giveCard(game, 'p1', 'fcc-calc-limit-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-limit-001',
      target: { kind: 'none' },
      approach: 0,
    }));

    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/Not implemented in v1/);
    const handIds = [...p1.hand].map((c) => c?.id);
    expect(handIds).toContain('fcc-calc-limit-001');
  });

  it('integral fizzles (ok:true, fizzled:true) when board is dead', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    firstBoard(game, 'p1').isActive = false;
    giveCard(game, 'p1', 'fcc-calc-integral-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'none' },
    }));

    expect(result.ok).toBe(true);
    expect(result.fizzled).toBe(true);
  });

  it('limit fizzles (ok:true, fizzled:true) when board is dead', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    firstBoard(game, 'p1').isActive = false;
    giveCard(game, 'p1', 'fcc-calc-limit-001');

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-limit-001',
      target: { kind: 'none' },
      approach: 0,
    }));

    expect(result.ok).toBe(true);
    expect(result.fizzled).toBe(true);
  });
  },
);

describe('IntegralCommand leftover Integral(...) guard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not write a leftover Integral(...) onto the board', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    const board = firstBoard(game, 'p1');
    board.expression = 'exp(-x^2)';
    giveCard(game, 'p1', 'fcc-calc-integral-001');
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: true,
      supported: true,
      value: 'Integral(exp(-x**2), x)',
    });

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'none' },
    }));

    expect(result).toMatchObject({ ok: true, fizzled: true });
    expect(board.expression).toBe('exp(-x^2)');
    const handIds = [...p1.hand].map((c) => c?.id);
    expect(handIds).not.toContain('fcc-calc-integral-001');
  });

  it('still writes a closed-form polynomial antiderivative', async () => {
    const game = gameInPlay();
    const p1 = game.getPlayer('p1');
    if (!p1) throw new Error('player missing');
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', 'fcc-calc-integral-001');
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: true,
      supported: true,
      value: 'x**3/3',
    });

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'none' },
    }));

    expect(result).toEqual({ ok: true });
    expect(board.expression).toBe('x^3/3');
    const handIds = [...p1.hand].map((c) => c?.id);
    expect(handIds).not.toContain('fcc-calc-integral-001');
  });

  it('does not treat Integral inside an unrelated identifier as unevaluated', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', 'fcc-calc-integral-001');
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: true,
      supported: true,
      value: 'IntegralSine(x)',
    });

    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'none' },
    }));

    expect(result).toEqual({ ok: true });
    expect(board.expression).toBe('IntegralSine(x)');
  });
});

const DEFINITE_ID = 'fcc-calc-definite-001';

function requirePlayer(game: NerdiClashGame, playerId: string): PlayerSchema {
  const player = game.getPlayer(playerId);
  if (!player) throw new Error(`missing player ${playerId}`);
  return player;
}

function handIdsOf(game: NerdiClashGame, playerId: string): string[] {
  return [...requirePlayer(game, playerId).hand].map((card) => card?.id).filter((id): id is string => Boolean(id));
}

function playDefinite(
  game: NerdiClashGame,
  extra: Record<string, unknown> = {},
) {
  const board = firstBoard(game, 'p1');
  return Promise.resolve(game.dispatchIntent('p1', 'play_card', {
    cardId: DEFINITE_ID,
    target: { kind: 'self_board', id: board.boardId },
    lowerCardId: 'num-prime-2',
    upperCardId: 'num-prime-3',
    ...extra,
  }));
}

describe('DefiniteIntegralCommand (Bounded Flux, §7.1)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes F(b)-F(a) for a polynomial, spends the FCC, and leaves both number cards in hand', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', DEFINITE_ID);

    const result = await playDefinite(game);
    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, '19/3')).toBe(true);
    const handIds = handIdsOf(game, 'p1');
    expect(handIds).toContain('num-prime-2');
    expect(handIds).toContain('num-prime-3');
    expect(handIds).not.toContain(DEFINITE_ID);
    expect([...p1.discardGraveyard].map((card) => card?.id)).toContain(DEFINITE_ID);
  });

  it('accepts a symbolic bound (pi) and leaves that number card in hand', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', DEFINITE_ID);

    const result = await playDefinite(game, {
      lowerCardId: 'num-prime-2',
      upperCardId: 'num-irrational-pi',
    });
    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, 'pi^3/3 - 8/3')).toBe(true);
    expect(handIdsOf(game, 'p1')).toContain('num-irrational-pi');
    expect(handIdsOf(game, 'p1')).toContain('num-prime-2');
    expect(handIdsOf(game, 'p1')).not.toContain(DEFINITE_ID);
  });

  it('keeps leftover variables when integrating only one variable of a multivariable board', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2 + y';
    giveCard(game, 'p1', DEFINITE_ID);

    const result = await playDefinite(game);
    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, '19/3 + y')).toBe(true);
  });

  it('allows two distinct cards with the same value, including a zero-width integral', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', DEFINITE_ID);
    giveCard(game, 'p1', 'vvc-1');

    const result = await playDefinite(game, {
      lowerCardId: 'num-prime-2',
      upperCardId: 'vvc-1',
    });
    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, '0')).toBe(true);
    expect(handIdsOf(game, 'p1')).toContain('num-prime-2');
    expect(handIdsOf(game, 'p1')).toContain('vvc-1');
  });

  it('rejects a missing bound without spend or write', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', DEFINITE_ID);

    const result = await playDefinite(game, { lowerCardId: undefined });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/bound/);
    expect(board.expression).toBe('x^2');
    expect(handIdsOf(game, 'p1')).toContain(DEFINITE_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('rejects the same card id twice without spend or write', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', DEFINITE_ID);

    const result = await playDefinite(game, {
      lowerCardId: 'num-prime-2',
      upperCardId: 'num-prime-2',
    });
    expect(result).toEqual({ ok: false, reason: 'bound cards must be distinct' });
    expect(board.expression).toBe('x^2');
    expect(handIdsOf(game, 'p1')).toContain(DEFINITE_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('rejects a non-number bound without spend or write', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', DEFINITE_ID);
    giveCard(game, 'p1', 'fcc-add-term-001');

    const result = await playDefinite(game, {
      lowerCardId: 'fcc-add-term-001',
      upperCardId: 'num-prime-3',
    });
    expect(result).toEqual({ ok: false, reason: 'bound must be a number card' });
    expect(board.expression).toBe('x^2');
    expect(handIdsOf(game, 'p1')).toContain(DEFINITE_ID);
    expect(handIdsOf(game, 'p1')).toContain('fcc-add-term-001');
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('does not write a leftover Integral(...) onto the board', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'exp(-x^2)';
    giveCard(game, 'p1', DEFINITE_ID);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: true,
      supported: true,
      value: 'Integral(exp(-x**2), x)',
    });

    const result = await playDefinite(game);
    expect(result).toMatchObject({ ok: true, fizzled: true });
    expect(board.expression).toBe('exp(-x^2)');
    expect(handIdsOf(game, 'p1')).not.toContain(DEFINITE_ID);
    expect(handIdsOf(game, 'p1')).toContain('num-prime-2');
    expect(handIdsOf(game, 'p1')).toContain('num-prime-3');
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(1);
  });

  it('still writes F(b)-F(a) for a mocked closed-form antiderivative', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', DEFINITE_ID);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: true,
      supported: true,
      value: 'x**3/3',
    });

    const result = await playDefinite(game);
    expect(result).toEqual({ ok: true });
    expect(mathjsEngine.symbolicEqual(board.expression, '19/3')).toBe(true);
    expect(handIdsOf(game, 'p1')).not.toContain(DEFINITE_ID);
  });

  it('returns ok:false on the v1 stub without spending the FCC or the bound cards', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const board = firstBoard(game, 'p1');
    board.expression = 'sin(x)';
    giveCard(game, 'p1', DEFINITE_ID);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: false,
      supported: false,
      reason: 'Not implemented in v1 — math.js polynomial fast-path only',
    });

    const result = await playDefinite(game);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/Not implemented in v1/);
    expect(board.expression).toBe('sin(x)');
    expect(handIdsOf(game, 'p1')).toContain(DEFINITE_ID);
    expect(handIdsOf(game, 'p1')).toContain('num-prime-2');
    expect(handIdsOf(game, 'p1')).toContain('num-prime-3');
    expect(p1.actionsUsedThisTurn).toBe(0);
  });

  it('rejects an empty board expression without spend', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = '   ';
    giveCard(game, 'p1', DEFINITE_ID);

    const result = await playDefinite(game);
    expect(result).toEqual({ ok: false, reason: 'board expression is empty' });
    expect(handIdsOf(game, 'p1')).toContain(DEFINITE_ID);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(0);
  });

  it('fizzles and spends the FCC on a dead board while leaving number cards in hand', async () => {
    const game = gameInPlay();
    firstBoard(game, 'p1').isActive = false;
    giveCard(game, 'p1', DEFINITE_ID);

    const result = await playDefinite(game);
    expect(result.ok).toBe(true);
    expect(result.fizzled).toBe(true);
    expect(handIdsOf(game, 'p1')).not.toContain(DEFINITE_ID);
    expect(handIdsOf(game, 'p1')).toContain('num-prime-2');
    expect(handIdsOf(game, 'p1')).toContain('num-prime-3');
  });

  it('fizzles and spends the FCC when integrate throws', async () => {
    const game = gameInPlay();
    firstBoard(game, 'p1').expression = 'x^2';
    giveCard(game, 'p1', DEFINITE_ID);
    vi.spyOn(mathEngine, 'integrate').mockImplementation(() => {
      throw new Error('integrate exploded');
    });

    const result = await playDefinite(game);
    expect(result).toMatchObject({ ok: true, fizzled: true, reason: 'integrate exploded' });
    expect(handIdsOf(game, 'p1')).not.toContain(DEFINITE_ID);
    expect(handIdsOf(game, 'p1')).toContain('num-prime-2');
  });

  it('fizzles and spends the FCC when the named own board is missing', async () => {
    const game = gameInPlay();
    giveCard(game, 'p1', DEFINITE_ID);
    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: DEFINITE_ID,
      target: { kind: 'self_board', id: 'no-such-board' },
      lowerCardId: 'num-prime-2',
      upperCardId: 'num-prime-3',
    }));
    expect(result).toMatchObject({ ok: true, fizzled: true });
    expect(handIdsOf(game, 'p1')).not.toContain(DEFINITE_ID);
    expect(handIdsOf(game, 'p1')).toContain('num-prime-2');
  });

  it('destroys the board on an undefined/infinite definite value and wipes via the existing win path', async () => {
    const game = gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = 'x^2';
    giveCard(game, 'p1', DEFINITE_ID);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: true,
      supported: true,
      value: '1/(x-2)',
    });

    const result = await playDefinite(game);
    expect(result).toMatchObject({ ok: true, boardDestroyed: true });
    expect(board.isActive).toBe(false);
    expect(handIdsOf(game, 'p1')).not.toContain(DEFINITE_ID);
    expect(handIdsOf(game, 'p1')).toContain('num-prime-2');
    expect(game.state.winner).toBe('p2');
    expect(game.state.winReason).toBe('singular_board');
    expect(game.state.phase).toBe(Phase.gameOver);
  });

  it('does not mark aggressive, so Eigen Lance / Attack HP still resolve later in the same turn', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    firstBoard(game, 'p1').expression = 'x^2';
    const target = firstBoard(game, 'p2');
    target.expression = 'matrix([2,0],[0,3])';
    target.domain = 'matrix';
    target.dimension = 2;
    giveCard(game, 'p1', DEFINITE_ID);
    giveCard(game, 'p1', 'act-offensive-001');
    giveCard(game, 'p1', 'fcc-la-eigenvalue-001');

    const definite = await playDefinite(game);
    expect(definite).toEqual({ ok: true });
    expect(p1.aggressiveActionUsedThisTurn).toBe(false);
    expect(p1.actionsUsedThisTurn).toBe(1);

    const eigen = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-la-eigenvalue-001',
      target: { kind: 'opp_board', id: target.boardId },
    }));
    expect(eigen.ok).toBe(true);
    expect(p1.aggressiveActionUsedThisTurn).toBe(true);

    const other = gameInPlay();
    const otherP1 = requirePlayer(other, 'p1');
    firstBoard(other, 'p1').expression = 'x^2';
    giveCard(other, 'p1', DEFINITE_ID);
    giveCard(other, 'p1', 'act-offensive-001');
    const definiteAgain = await playDefinite(other);
    expect(definiteAgain).toEqual({ ok: true });
    expect(otherP1.aggressiveActionUsedThisTurn).toBe(false);
    const attack = await Promise.resolve(other.dispatchIntent('p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    }));
    expect(attack.ok).toBe(true);
    expect(attack).not.toMatchObject({ reason: 'aggressive action already used this turn' });
  });
});

