import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  IntegrableCommand,
  INTEGRABLE_CHALLENGE_COOLDOWN_TURNS,
  INTEGRABLE_CHALLENGE_FAIL_PENALTY_HP10,
} from '../../commands/IntegrableCommand.js';
import type { CommandResult, CommandState } from '../../commands/base.js';
import { Phase } from '../../logic/fsm.js';
import { mathEngine } from '../../math/index.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import { FunctionBoardSchema, type PlayerSchema } from '../../state/schema.js';

const CARD_ID = 'fcc-calc-integrable-001';

function gameInPlay(): NerdiClashGame {
  const game = new NerdiClashGame();
  game.addPlayer('p1', 'Player One');
  game.addPlayer('p2', 'Player Two');
  game.state.phase = Phase.play;
  game.phaseController.fsm.state.phase = Phase.play;
  game.state.currentTurnPlayerId = 'p1';
  game.state.turnIndex = 4;
  return game;
}

function requirePlayer(game: NerdiClashGame, sessionId: string): PlayerSchema {
  const player = game.getPlayer(sessionId);
  if (!player) throw new Error(`missing player ${sessionId}`);
  return player;
}

function firstBoard(game: NerdiClashGame, sessionId: string): FunctionBoardSchema {
  const board = requirePlayer(game, sessionId).boards[0];
  if (!board) throw new Error(`missing board for ${sessionId}`);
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
  payload: Record<string, unknown>,
): Promise<CommandResult> {
  return Promise.resolve(game.dispatchIntent(sessionId, 'play_card', payload));
}

function playAt(game: NerdiClashGame, boardId: string): Promise<CommandResult> {
  return dispatch(game, 'p1', {
    cardId: CARD_ID,
    target: { kind: 'opp_board', id: boardId },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Integrable? (§7.1 calculus challenge)', () => {
  it('rejects a replay until turn T+3 without spending the card or an action', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const target = firstBoard(game, 'p2');
    target.expression = 'x^2';
    p1.hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    giveCard(game, 'p1', CARD_ID);

    const first = await playAt(game, target.boardId);
    expect(first).toMatchObject({ ok: true, challengeSucceeded: false });
    expect(p1.lastIntegrableChallengeTurn).toBe(4);
    expect(p1.actionsUsedThisTurn).toBe(1);
    expect(p1.aggressiveActionUsedThisTurn).toBe(true);
    expect(handIds(game, 'p1').filter((id) => id === CARD_ID)).toHaveLength(1);

    // Same play phase is the §4.2 lockout, not the three-round cadence.
    const sameTurn = await playAt(game, target.boardId);
    expect(sameTurn).toEqual({ ok: false, reason: 'aggressive action already used this turn' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(p1.actionsUsedThisTurn).toBe(1);
    expect(p1.hp10).toBe(100 - INTEGRABLE_CHALLENGE_FAIL_PENALTY_HP10);

    p1.aggressiveActionUsedThisTurn = false;
    p1.offensivePlayedThisTurn = false;
    p1.actionsUsedThisTurn = 0;
    game.state.turnIndex = 4 + INTEGRABLE_CHALLENGE_COOLDOWN_TURNS - 1;
    const stillSoon = await playAt(game, target.boardId);
    expect(stillSoon.ok).toBe(false);
    expect(stillSoon.reason).toMatch(/cooldown until turn 7/);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(p1.actionsUsedThisTurn).toBe(0);

    game.state.turnIndex = 4 + INTEGRABLE_CHALLENGE_COOLDOWN_TURNS;
    const ready = await playAt(game, target.boardId);
    expect(ready).toMatchObject({ ok: true, challengeSucceeded: false });
    expect(handIds(game, 'p1')).not.toContain(CARD_ID);
    expect(p1.actionsUsedThisTurn).toBe(1);
  });

  it('penalizes the challenger on an integrable polynomial and leaves the board', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const target = firstBoard(game, 'p2');
    target.expression = 'x^2 + 3*x';
    p1.hp10 = 100;
    p1.everGainedHP = true;
    giveCard(game, 'p1', 'num-prime-2');
    giveCard(game, 'p1', CARD_ID);

    const result = await playAt(game, target.boardId);

    expect(result).toMatchObject({
      ok: true,
      challengeSucceeded: false,
      boardDestroyed: false,
      penaltyHp10: INTEGRABLE_CHALLENGE_FAIL_PENALTY_HP10,
    });
    expect(p1.hp10).toBe(50);
    expect(target.isActive).toBe(true);
    expect(target.expression).toBe('x^2 + 3*x');
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(handIds(game, 'p1')).toContain('num-prime-2');
    expect(p1.aggressiveActionUsedThisTurn).toBe(true);
    expect(p1.offensivePlayedThisTurn).toBe(true);
    expect(game.state.winner).toBe('');
  });

  it('does not treat a leftover Integral(...) as integrable', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const target = firstBoard(game, 'p2');
    target.expression = 'exp(-x^2)';
    p1.hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: true,
      supported: true,
      value: 'Integral(exp(-x**2), x)',
    });

    const spare = new FunctionBoardSchema();
    spare.boardId = 'p2_board_spare';
    spare.ownerSessionId = 'p2';
    spare.expression = 'x';
    spare.domain = 'poly';
    spare.isActive = true;
    requirePlayer(game, 'p2').boards.push(spare);
    requirePlayer(game, 'p2').boardCount = requirePlayer(game, 'p2').boards.length;

    const result = await playAt(game, target.boardId);
    expect(result).toMatchObject({ ok: true, challengeSucceeded: true, boardDestroyed: true });
    expect(target.isActive).toBe(false);
    expect(target.expression).toBe('exp(-x^2)');
    expect(p1.hp10).toBe(100);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
  });

  it('destroys a non-integrable target board', async () => {
    const game = gameInPlay();
    const target = firstBoard(game, 'p2');
    target.expression = 'exp(exp(x))';
    requirePlayer(game, 'p1').hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: false,
      supported: false,
      reason: 'not integrable',
    });

    // Keep a second live board so this case is "destroy the target", not match end.
    const p2 = requirePlayer(game, 'p2');
    const spare = new FunctionBoardSchema();
    spare.boardId = 'p2_board_spare';
    spare.ownerSessionId = 'p2';
    spare.expression = 'x';
    spare.domain = 'poly';
    spare.isActive = true;
    p2.boards.push(spare);
    p2.boardCount = p2.boards.length;

    const result = await playAt(game, target.boardId);
    expect(result).toMatchObject({ ok: true, challengeSucceeded: true, boardDestroyed: true });
    expect(target.isActive).toBe(false);
    expect(target.expression).toBe('exp(exp(x))');
    expect(spare.isActive).toBe(true);
    expect(requirePlayer(game, 'p1').hp10).toBe(100);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(requirePlayer(game, 'p1').aggressiveActionUsedThisTurn).toBe(true);
    expect(game.state.winner).toBe('');
  });

  it('rejects a v1 stub without spending the card or killing the board', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const target = firstBoard(game, 'p2');
    target.expression = 'sin(x)';
    p1.hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: false,
      supported: false,
      reason: 'Not implemented in v1 — math.js polynomial fast-path only',
    });

    const result = await playAt(game, target.boardId);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/Not implemented in v1/);
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(graveyardIds(game, 'p1')).not.toContain(CARD_ID);
    expect(target.isActive).toBe(true);
    expect(p1.hp10).toBe(100);
    expect(p1.actionsUsedThisTurn).toBe(0);
    expect(p1.lastIntegrableChallengeTurn).toBe(-1);
    expect(p1.aggressiveActionUsedThisTurn).toBe(false);
  });

  it('fizzles on a missing or dead opponent board without destroying anything else', async () => {
    const game = gameInPlay();
    const target = firstBoard(game, 'p2');
    target.expression = 'x^2';
    giveCard(game, 'p1', CARD_ID);

    const missing = await dispatch(game, 'p1', {
      cardId: CARD_ID,
      target: { kind: 'opp_board', id: 'no-such-board' },
    });
    expect(missing).toMatchObject({ ok: true, fizzled: true, boardDestroyed: false });
    expect(target.isActive).toBe(true);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);
    expect(handIds(game, 'p1')).not.toContain(CARD_ID);

    giveCard(game, 'p1', CARD_ID);
    target.isActive = false;
    const dead = await playAt(game, target.boardId);
    expect(dead).toMatchObject({ ok: true, fizzled: true, boardDestroyed: false });
    expect(target.isActive).toBe(false);
    expect(requirePlayer(game, 'p1').hp10).toBe(0);
  });

  it('ends a 2P match when the last live board is destroyed', async () => {
    const game = gameInPlay();
    const target = firstBoard(game, 'p2');
    target.expression = '1/x';
    requirePlayer(game, 'p1').hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: false,
      supported: false,
      reason: 'not integrable',
    });

    const result = await playAt(game, target.boardId);
    expect(result).toMatchObject({ ok: true, boardDestroyed: true });
    expect(target.isActive).toBe(false);
    expect(game.state.winner).toBe('p1');
    expect(game.state.winReason).toBe('singular_board');
    expect(game.state.phase).toBe(Phase.gameOver);
  });

  it('rejects an empty target expression without spending the card', async () => {
    const game = gameInPlay();
    const target = firstBoard(game, 'p2');
    target.expression = '   ';
    giveCard(game, 'p1', CARD_ID);

    const result = await playAt(game, target.boardId);
    expect(result).toEqual({ ok: false, reason: 'board expression is empty' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(target.isActive).toBe(true);
  });

  it('fizzles on an unparseable board and on an integrate throw without a destroy', async () => {
    const game = gameInPlay();
    const target = firstBoard(game, 'p2');
    target.expression = '???';
    giveCard(game, 'p1', CARD_ID);

    const unparseable = await playAt(game, target.boardId);
    expect(unparseable).toMatchObject({ ok: true, fizzled: true });
    expect(target.isActive).toBe(true);
    expect(graveyardIds(game, 'p1')).toContain(CARD_ID);

    giveCard(game, 'p1', CARD_ID);
    target.expression = 'x^2';
    vi.spyOn(mathEngine, 'integrate').mockImplementation(() => {
      throw new Error('cas down');
    });
    const thrown = await playAt(game, target.boardId);
    expect(thrown).toMatchObject({ ok: true, fizzled: true, reason: 'cas down' });
    expect(target.isActive).toBe(true);
    expect(requirePlayer(game, 'p1').hp10).toBe(0);
  });

  it('rejects a missing player, a wrong card type, and a missing opponent', async () => {
    const command = new IntegrableCommand();
    const p1 = {
      sessionId: 'p1',
      hp10: 100,
      lastIntegrableChallengeTurn: -1,
      hand: [{ id: CARD_ID, cardType: 'integral' }],
      boards: [{ boardId: 'p1-board', expression: 'x', isActive: true }],
      discardGraveyard: [] as Array<{ id: string }>,
    };
    const state = {
      phase: 'play',
      turnIndex: 1,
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
    expect(await command.execute({ playerId: 'p1', cardId: CARD_ID })).toEqual({
      ok: false,
      reason: 'integrable card required',
    });

    p1.hand[0]!.cardType = 'integrable';
    expect(await command.execute({ playerId: 'p1', cardId: CARD_ID, targetBoardId: 'x' })).toEqual({
      ok: false,
      reason: 'target player not found',
    });
  });

  it('floors a failed-challenge HP penalty at 0 and applies hp0 when everGainedHP', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const target = firstBoard(game, 'p2');
    target.expression = 'x';
    p1.hp10 = 30;
    p1.everGainedHP = true;
    giveCard(game, 'p1', CARD_ID);

    const result = await playAt(game, target.boardId);
    expect(result).toMatchObject({ ok: true, challengeSucceeded: false });
    expect(p1.hp10).toBe(0);
    expect(target.isActive).toBe(true);
    expect(game.state.winner).toBe('p2');
    expect(game.state.winReason).toBe('hp_zero');
    expect(game.state.phase).toBe(Phase.gameOver);
  });

  it('rejects Integrable? after another aggressive action without spend or cooldown stamp', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const target = firstBoard(game, 'p2');
    target.expression = 'x^2';
    p1.hp10 = 100;
    giveCard(game, 'p1', 'act-offensive-001');
    giveCard(game, 'p1', CARD_ID);

    const attack = await dispatch(game, 'p1', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    });
    expect(attack.ok).toBe(true);
    expect(p1.aggressiveActionUsedThisTurn).toBe(true);

    const blocked = await playAt(game, target.boardId);
    expect(blocked).toEqual({ ok: false, reason: 'aggressive action already used this turn' });
    expect(handIds(game, 'p1')).toContain(CARD_ID);
    expect(p1.hp10).toBe(100);
    expect(target.isActive).toBe(true);
    expect(target.expression).toBe('x^2');
    expect(p1.lastIntegrableChallengeTurn).toBe(-1);
    expect(p1.actionsUsedThisTurn).toBe(1);
  });

  it('a penalty resolve blocks Eigen Lance and Attack HP later in the same turn', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const target = firstBoard(game, 'p2');
    target.expression = 'x^2';
    p1.hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    giveCard(game, 'p1', 'fcc-la-eigenvalue-001');
    giveCard(game, 'p1', 'act-offensive-001');

    const challenge = await playAt(game, target.boardId);
    expect(challenge).toMatchObject({ ok: true, challengeSucceeded: false });
    expect(p1.aggressiveActionUsedThisTurn).toBe(true);
    expect(p1.offensivePlayedThisTurn).toBe(true);

    const eigen = await dispatch(game, 'p1', {
      cardId: 'fcc-la-eigenvalue-001',
      target: { kind: 'opp_board', id: target.boardId },
    });
    expect(eigen).toEqual({ ok: false, reason: 'aggressive action already used this turn' });
    expect(handIds(game, 'p1')).toContain('fcc-la-eigenvalue-001');

    const attack = await dispatch(game, 'p1', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    });
    expect(attack).toEqual({ ok: false, reason: 'aggressive action already used this turn' });
    expect(handIds(game, 'p1')).toContain('act-offensive-001');
  });

  it('a destroy resolve also occupies the aggressive slot', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const target = firstBoard(game, 'p2');
    target.expression = 'exp(exp(x))';
    p1.hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    giveCard(game, 'p1', 'act-offensive-001');
    const spare = new FunctionBoardSchema();
    spare.boardId = 'p2_board_spare';
    spare.ownerSessionId = 'p2';
    spare.expression = 'x';
    spare.domain = 'poly';
    spare.isActive = true;
    requirePlayer(game, 'p2').boards.push(spare);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: false,
      supported: false,
      reason: 'not integrable',
    });

    const challenge = await playAt(game, target.boardId);
    expect(challenge).toMatchObject({ ok: true, boardDestroyed: true });
    expect(p1.aggressiveActionUsedThisTurn).toBe(true);
    expect(p1.offensivePlayedThisTurn).toBe(true);

    const attack = await dispatch(game, 'p1', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    });
    expect(attack).toEqual({ ok: false, reason: 'aggressive action already used this turn' });
  });

  it('leaves the aggressive slot free after a stub reject or a dead-board fizzle', async () => {
    const game = gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const target = firstBoard(game, 'p2');
    target.expression = 'sin(x)';
    p1.hp10 = 100;
    giveCard(game, 'p1', CARD_ID);
    giveCard(game, 'p1', 'act-offensive-001');
    const spare = new FunctionBoardSchema();
    spare.boardId = 'p2_board_spare';
    spare.ownerSessionId = 'p2';
    spare.expression = 'x';
    spare.domain = 'poly';
    spare.isActive = true;
    requirePlayer(game, 'p2').boards.push(spare);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: false,
      supported: false,
      reason: 'Not implemented in v1 — math.js polynomial fast-path only',
    });

    const stub = await playAt(game, target.boardId);
    expect(stub.ok).toBe(false);
    expect(p1.aggressiveActionUsedThisTurn).toBe(false);
    expect(handIds(game, 'p1')).toContain(CARD_ID);

    vi.restoreAllMocks();
    target.isActive = false;
    const fizzle = await playAt(game, target.boardId);
    expect(fizzle).toMatchObject({ ok: true, fizzled: true });
    expect(p1.aggressiveActionUsedThisTurn).toBe(false);

    const attack = await dispatch(game, 'p1', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    });
    expect(attack.ok).toBe(true);
    expect(p1.aggressiveActionUsedThisTurn).toBe(true);
  });
});
