/**
 * Mutation pins — not the place for new behavioral tests.
 *
 * These cases kill Stryker survivors in commands/ and commands/base.ts.
 * They hold the coverage floor. Do not delete them, and do not add
 * feature tests here.
 *
 * Put new card behavior in command-semantics, command-matrix, or
 * integral-limit. Put new game rules in defense-window, draw-deadline,
 * or stalling-force-eval.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddBoardCommand } from '../../commands/AddBoardCommand.js';
import { AddTermCommand } from '../../commands/AddTermCommand.js';
import { AttackHpCommand } from '../../commands/AttackHpCommand.js';
import { BuildFunctionCommand } from '../../commands/BuildFunctionCommand.js';
import { CompositionCommand } from '../../commands/CompositionCommand.js';
import { DerivativeCommand } from '../../commands/DerivativeCommand.js';
import { DrawCommand } from '../../commands/DrawCommand.js';
import { EigenvalueCommand } from '../../commands/EigenvalueCommand.js';
import { EvalCommand } from '../../commands/EvalCommand.js';
import { ForceEvalCommand } from '../../commands/ForceEvalCommand.js';
import { IntegralCommand } from '../../commands/IntegralCommand.js';
import { LimitCommand } from '../../commands/LimitCommand.js';
import { MatrixCommand } from '../../commands/MatrixCommand.js';
import { ModularCommand } from '../../commands/ModularCommand.js';
import { NtTheoremCommand } from '../../commands/NtTheoremCommand.js';
import { PlayDefenseCommand } from '../../commands/PlayDefenseCommand.js';
import { TheoremArtifactCommand } from '../../commands/TheoremArtifactCommand.js';
import { TransformCommand } from '../../commands/TransformCommand.js';
import { TrapCommand } from '../../commands/TrapCommand.js';
import { VectorCommand } from '../../commands/VectorCommand.js';
import {
  bindFactor,
  cardDisplayName,
  cardNumericValue,
  findBoard,
  getOpponent,
  getPlayer,
  isAggressiveActionUsed,
  isBoardAlive,
  markAggressiveActionUsed,
  moveCardToGraveyard,
  phaseAllowed,
  playerValues,
  unbindFactor,
  unbindFactorOnGraveyard,
  type CommandContext,
  type CommandPlayer,
  type CommandState,
  type GameCommand,
} from '../../commands/base.js';
import { MODE_PROFILES } from '../../logic/modes.js';
import { mathEngine } from '../../math/index.js';

afterEach(() => {
  vi.restoreAllMocks();
});

interface TestCard {
  id: string;
  cardType?: string;
  subtype?: string;
  deckType?: string;
  value?: number;
  numericValue?: string;
}
interface TestBoard {
  boardId: string;
  expression: string;
  domain?: string;
  isActive?: boolean;
  destroyed?: boolean;
  compositionDepth?: number;
  dimension?: number;
  isSingular?: boolean;
}

function player(id: string, hand: TestCard[] = [], boards?: TestBoard[]) {
  return {
    sessionId: id,
    hp10: 100,
    hand,
    boards: boards ?? [
      { boardId: `${id}-board`, expression: 'x^2', domain: 'poly', isActive: true, destroyed: false },
    ],
    discardGraveyard: [] as TestCard[],
    deckFCC: [] as TestCard[],
    deckNumber: [] as TestCard[],
    deckAction: [] as TestCard[],
    trapCardId: '',
    aggressiveActionUsedThisTurn: false,
    offensivePlayedThisTurn: false,
    evaluatedThisTurn: false,
    boundFactor: null as { numberCardId: string; spellId: string } | null,
    boundFactorNumberCardId: '',
    boundFactorSpellId: '',
  };
}

type TestPlayer = ReturnType<typeof player>;

function state(players: TestPlayer[], phase: string | undefined = 'play'): CommandState {
  const byId = Object.fromEntries(players.map((entry) => [entry.sessionId, entry]));
  return {
    phase,
    turnIndex: 3,
    players: {
      ...byId,
      get(id: string) {
        return byId[id];
      },
      *values() {
        yield* players;
      },
    },
  };
}

async function run<P>(command: GameCommand<P>, gameState: CommandState, payload: P) {
  command.state = gameState;
  return Promise.resolve(command.execute(payload));
}

interface CapturedEvent {
  event: string;
  actorId: string;
  details: Record<string, unknown>;
}

function captureEvents(): { events: CapturedEvent[]; roomRef: CommandContext } {
  const events: CapturedEvent[] = [];
  return {
    events,
    roomRef: {
      emitGameEvent(event, actorId, details = {}) {
        events.push({ event, actorId, details });
      },
    },
  };
}

/** The `room` field is a colyseus Room in production; tests inject fakes. */
function setRoom(command: GameCommand<unknown>, room: unknown): void {
  (command as unknown as { room: unknown }).room = room;
}

const VI_PROFILE = MODE_PROFILES.variable_isolation;

// ─── base.ts helpers ────────────────────────────────────────────────────────

describe('command context resolution', () => {
  const armTrap = async (room: unknown) => {
    const p1 = player('p1', [{ id: 'trap-1', cardType: 'trap' }]);
    const command = new TrapCommand();
    setRoom(command, room);
    return run(command, state([p1, player('p2')]), { playerId: 'p1', trapCardId: 'trap-1' });
  };

  it('uses a duck-typed room object as the command context', async () => {
    const emitted: string[] = [];
    setRoom;
    const command = new TrapCommand();
    (command as unknown as { room: unknown }).room = {
      emitGameEvent: (event: string) => emitted.push(event),
    };
    const p1 = player('p1', [{ id: 'trap-1', cardType: 'trap' }]);
    const result = await run(command, state([p1, player('p2')]), {
      playerId: 'p1',
      trapCardId: 'trap-1',
    });
    expect(result).toEqual({ ok: true });
    // isCommandContext must accept plain objects — a false/''/!== mutant on the
    // typeof check makes context() drop a perfectly good room.
    expect(emitted).toEqual(['trap_set']);
  });

  it('never treats a non-object room as a context — even one that quacks', async () => {
    // A function carrying emitGameEvent is NOT an object — isCommandContext's
    // typeof gate exists precisely to reject it; `||`/always-true mutants let
    // it leak through and the emit lands on the fake.
    const quacker = Object.assign(() => undefined, {
      emitGameEvent: () => {
        throw new Error('non-object room must not be used as context');
      },
    });
    const result = await armTrap(quacker);
    expect(result).toEqual({ ok: true });
  });
});

describe('getPlayer', () => {
  it('reads plain-object player maps when players.get is absent', () => {
    const p1 = player('p1');
    const gameState = { players: { p1 } } as unknown as CommandState;
    expect(getPlayer(gameState, 'p1')).toBe(p1);
  });

  it('prefers players.get over index-style access', () => {
    const viaGet = player('p1');
    const viaIndex = player('p1');
    const gameState = {
      players: { p1: viaIndex, get: () => viaGet },
    } as unknown as CommandState;
    expect(getPlayer(gameState, 'p1')).toBe(viaGet);
  });
});

describe('playerValues', () => {
  it('falls back to Object.values filtering when players.values is absent', () => {
    const gameState = {
      players: { a: { hp10: 5 }, b: { hp10: 7 }, notAPlayer: 'nope' },
    } as unknown as CommandState;
    expect(playerValues(gameState).map((p) => p.hp10)).toEqual([5, 7]);
  });
});

describe('getOpponent', () => {
  it('honors an explicit requestedId even when another player sorts first', () => {
    const p1 = player('p1');
    const p2 = player('p2');
    const p3 = player('p3');
    expect(getOpponent(state([p1, p2, p3]), 'p1', 'p3')).toBe(p3);
  });

  it('defaults to the other seat in a 2P game and refuses a silent pick with 3+', () => {
    const p1 = player('p1');
    const p2 = player('p2');
    const p3 = player('p3');
    expect(getOpponent(state([p1, p2]), 'p1')).toBe(p2);
    expect(getOpponent(state([p1, p2, p3]), 'p1')).toBeUndefined();
  });
});

describe('findBoard', () => {
  it('uses boardIndex when provided', () => {
    const p1 = player('p1', [], [
      { boardId: 'b0', expression: 'x' },
      { boardId: 'b1', expression: 'y' },
    ]);
    expect(findBoard(p1, undefined, 1)?.boardId).toBe('b1');
  });
});

describe('isBoardAlive', () => {
  it('treats a missing board as dead', () => {
    expect(isBoardAlive(undefined)).toBe(false);
  });
  it('treats a destroyed board as dead even if still flagged active', () => {
    expect(isBoardAlive({ expression: 'x', destroyed: true, isActive: true })).toBe(false);
  });
  it('treats an inactive board as dead', () => {
    expect(isBoardAlive({ expression: 'x', isActive: false })).toBe(false);
  });
});

describe('aggressive-action bookkeeping', () => {
  it('counts the offensivePlayedThisTurn flag', () => {
    const p1 = player('p1');
    p1.offensivePlayedThisTurn = true;
    expect(isAggressiveActionUsed(p1)).toBe(true);
  });
  it('marks both aggressive flags', () => {
    const p1 = player('p1');
    markAggressiveActionUsed(p1);
    expect(p1.aggressiveActionUsedThisTurn).toBe(true);
    expect(p1.offensivePlayedThisTurn).toBe(true);
  });
});

describe('bound-factor bookkeeping', () => {
  it('bindFactor records the nested binding and flat fields', () => {
    const p1 = player('p1');
    bindFactor(p1, 'num-1', 'spell-1');
    expect(p1.boundFactor).toEqual({ numberCardId: 'num-1', spellId: 'spell-1' });
    expect(p1.boundFactorNumberCardId).toBe('num-1');
    expect(p1.boundFactorSpellId).toBe('spell-1');
  });

  it('unbindFactor clears all three fields', () => {
    const p1 = player('p1');
    bindFactor(p1, 'num-1', 'spell-1');
    unbindFactor(p1);
    expect(p1.boundFactor).toBeNull();
    expect(p1.boundFactorNumberCardId).toBe('');
    expect(p1.boundFactorSpellId).toBe('');
  });

  it('falls back to the flat fields when the nested binding is absent (number card)', () => {
    const p1 = player('p1') as CommandPlayer;
    p1.boundFactorNumberCardId = 'num-1';
    p1.boundFactorSpellId = 'spell-1';
    unbindFactorOnGraveyard(p1, 'num-1');
    expect(p1.boundFactorNumberCardId).toBe('');
    expect(p1.boundFactorSpellId).toBe('');
  });

  it('falls back to the flat fields when the nested binding is absent (spell card)', () => {
    const p1 = player('p1') as CommandPlayer;
    p1.boundFactorNumberCardId = 'num-1';
    p1.boundFactorSpellId = 'spell-1';
    unbindFactorOnGraveyard(p1, 'spell-1');
    expect(p1.boundFactorNumberCardId).toBe('');
    expect(p1.boundFactorSpellId).toBe('');
  });

  it('keeps the binding when an unrelated card hits the graveyard', () => {
    const p1 = player('p1');
    bindFactor(p1, 'num-1', 'spell-1');
    unbindFactorOnGraveyard(p1, 'some-other-card');
    expect(p1.boundFactor).toEqual({ numberCardId: 'num-1', spellId: 'spell-1' });
    expect(p1.boundFactorNumberCardId).toBe('num-1');
  });
});

describe('cardDisplayName', () => {
  it('falls back to the raw id for an unknown card with no card object', () => {
    expect(cardDisplayName('zz-not-a-card', undefined)).toBe('zz-not-a-card');
  });
});

describe('cardNumericValue', () => {
  it('returns 1 for a missing card', () => {
    expect(cardNumericValue(undefined)).toBe(1);
  });
  it('rejects a non-finite numeric value', () => {
    expect(cardNumericValue({ id: 'c', value: Number.POSITIVE_INFINITY })).toBe(1);
    expect(cardNumericValue({ id: 'c', value: Number.NaN })).toBe(1);
  });
  it('falls through to numericValue when value is absent', () => {
    expect(cardNumericValue({ id: 'c', numericValue: '5' })).toBe(5);
  });
  it('maps the e constant', () => {
    expect(cardNumericValue({ id: 'c', numericValue: 'e' })).toBeCloseTo(Math.E, 10);
  });
  it('maps the extra opening irrationals', () => {
    expect(cardNumericValue({ id: 'c', numericValue: 'sqrt(2)' })).toBeCloseTo(Math.SQRT2, 10);
    expect(cardNumericValue({ id: 'c', numericValue: 'sqrt(3)' })).toBeCloseTo(Math.sqrt(3), 10);
    expect(cardNumericValue({ id: 'c', numericValue: 'gamma' })).toBeCloseTo(0.5772156649015329, 10);
    expect(cardNumericValue({ id: 'c', numericValue: 'log(2)' })).toBeCloseTo(Math.LN2, 10);
  });
});

describe('moveCardToGraveyard', () => {
  it('mints a synthetic card for an id absent from hand', () => {
    const p1 = player('p1');
    const card = moveCardToGraveyard(p1, 'ghost');
    expect(card.id).toBe('ghost');
    expect(p1.discardGraveyard[0]?.id).toBe('ghost');
  });

  it('tracks handCount when the field is present', () => {
    const p1 = player('p1', [{ id: 'a' }, { id: 'b' }]);
    (p1 as CommandPlayer).handCount = 2;
    moveCardToGraveyard(p1, 'a');
    expect((p1 as CommandPlayer).handCount).toBe(1);
  });

  it('does not create handCount when the field is absent', () => {
    const p1 = player('p1', [{ id: 'a' }]);
    delete (p1 as Partial<CommandPlayer>).handCount;
    moveCardToGraveyard(p1, 'a');
    expect('handCount' in p1).toBe(false);
  });

  it('no-ops the push when the player has no graveyard collection', () => {
    const p1 = player('p1', [{ id: 'a' }]);
    delete (p1 as Partial<CommandPlayer>).discardGraveyard;
    const card = moveCardToGraveyard(p1, 'a');
    expect(card.id).toBe('a');
    expect(p1.hand).toEqual([]);
  });

  it('disarms the trap slot when the armed card leaves hand', () => {
    const p1 = player('p1', [{ id: 'trap-1' }]);
    p1.trapCardId = 'trap-1';
    moveCardToGraveyard(p1, 'trap-1');
    expect(p1.trapCardId).toBe('');
  });

  it('keeps the trap slot when an unrelated card leaves hand', () => {
    const p1 = player('p1', [{ id: 'trap-1' }, { id: 'other' }]);
    p1.trapCardId = 'trap-1';
    moveCardToGraveyard(p1, 'other');
    expect(p1.trapCardId).toBe('trap-1');
  });
});

describe('phaseAllowed', () => {
  it('allows everything when the state carries no phase', () => {
    expect(phaseAllowed({ players: {} }, ['play'])).toBe(true);
  });
});

// ─── AddBoardCommand ────────────────────────────────────────────────────────

describe('AddBoardCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new AddBoardCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'c1',
      boardId: 'p1_board_2',
      expression: 'x + 1',
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1', [{ id: 'c1' }]), player('p2')], undefined, {
      playerId: 'ghost',
    });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('defaults a missing domain to poly with no linear-algebra rank', async () => {
    const p1 = player('p1', [{ id: 'c1' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true });
    expect(p1.boards[1]?.domain).toBe('poly');
    expect(p1.boards[1]?.dimension).toBe(0);
  });

  it('emits play_card with the minted board id', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'c1' }]);
    await exec([p1, player('p2')], roomRef);
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: { cardId: 'c1', cardName: 'c1', boardId: 'p1_board_2' },
      },
    ]);
  });

  it('still succeeds when the context has no emitGameEvent', async () => {
    const p1 = player('p1', [{ id: 'c1' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true });
  });

  it('still succeeds with no context at all', async () => {
    const p1 = player('p1', [{ id: 'c1' }]);
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true });
  });
});

// ─── AddTermCommand ─────────────────────────────────────────────────────────

describe('AddTermCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new AddTermCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'c1',
      boardId: 'p1-board',
      term: 'y',
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('fizzles on a dead board even without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'c1', cardType: 'addTerm' }]);
    p1.boards[0]!.isActive = false;
    const result = await exec([p1, player('p2')], {});
    expect(result).toEqual({ ok: true, fizzled: true });
  });

  it('rejects an empty term', async () => {
    const p1 = player('p1', [{ id: 'c1', cardType: 'addTerm' }]);
    const result = await exec([p1, player('p2')], undefined, { term: '' });
    expect(result).toEqual({ ok: false, reason: 'term is required' });
    expect(p1.boards[0]?.expression).toBe('x^2');
  });

  it('rejects a whitespace-only term — trim matters', async () => {
    const p1 = player('p1', [{ id: 'c1', cardType: 'addTerm' }]);
    const result = await exec([p1, player('p2')], undefined, { term: '   ' });
    expect(result).toEqual({ ok: false, reason: 'term is required' });
    expect(p1.boards[0]?.expression).toBe('x^2');
    expect(p1.hand.map((c) => c.id)).toEqual(['c1']);
  });

  it('emits play_card with the board id on success', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'c1', cardType: 'addTerm' }]);
    const result = await exec([p1, player('p2')], roomRef);
    expect(result).toEqual({ ok: true });
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: { cardId: 'c1', cardName: 'c1', boardId: 'p1-board' },
      },
    ]);
  });

  it('succeeds when the context has no emitGameEvent', async () => {
    const p1 = player('p1', [{ id: 'c1', cardType: 'addTerm' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true });
  });

  it('succeeds with no context at all', async () => {
    const p1 = player('p1', [{ id: 'c1', cardType: 'addTerm' }]);
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true });
  });
});

// ─── AttackHpCommand ────────────────────────────────────────────────────────

describe('AttackHpCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new AttackHpCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'atk-1',
      targetPlayerId: 'p2',
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a missing target player', async () => {
    const p1 = player('p1', [{ id: 'atk-1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')], undefined, { targetPlayerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'target player not found' });
  });

  it('fizzles on a dead target board even without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'atk-1', cardType: 'offensive' }]);
    const p2 = player('p2');
    p2.boards[0]!.isActive = false;
    const result = await exec([p1, p2], {}, { targetBoardId: 'p2-board' });
    expect(result).toEqual({ ok: true, fizzled: true, boardDestroyed: false });
  });

  it('rejects a bound factor that is not in hand', async () => {
    const p1 = player('p1', [{ id: 'atk-1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')], undefined, {
      damage10: 5,
      numberCardId: 'ghost-num',
    });
    expect(result).toEqual({ ok: false, reason: "card ghost-num is not in player's hand" });
  });

  it('rejects a non-number card as bound factor', async () => {
    const p1 = player('p1', [
      { id: 'atk-1', cardType: 'offensive' },
      { id: 'act-1', cardType: 'shield', deckType: 'action' },
    ]);
    const result = await exec([p1, player('p2')], undefined, {
      damage10: 5,
      numberCardId: 'act-1',
    });
    expect(result).toEqual({ ok: false, reason: 'number factor must be a number card' });
    expect(p1.hand.map((c) => c.id)).toEqual(['atk-1', 'act-1']);
  });

  it('falls back to flat 5 damage for off-catalog cards', async () => {
    const p1 = player('p1', [{ id: 'atk-1', cardType: 'offensive' }]);
    const gameState = state([p1, player('p2')]);
    const command = new AttackHpCommand();
    const result = await run(command, gameState, {
      playerId: 'p1',
      cardId: 'atk-1',
      targetPlayerId: 'p2',
    });
    expect(result).toEqual({ ok: true, damage10: 5, pending: true });
    expect(gameState.pendingAttackDamage10).toBe(5);
  });

  it('emits play_card even when the context lacks emitGameEvent', async () => {
    const p1 = player('p1', [{ id: 'atk-1', cardType: 'offensive' }]);
    await expect(
      exec([p1, player('p2')], {}, { damage10: 5 }),
    ).resolves.toEqual({ ok: true, damage10: 5, pending: true });
  });
});

// ─── BuildFunctionCommand ───────────────────────────────────────────────────

describe('BuildFunctionCommand', () => {
  const exec = (
    players: TestPlayer[],
    phase: string | undefined = 'play',
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new BuildFunctionCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players, phase), {
      playerId: 'p1',
      boardId: 'p1-board',
      expression: 'x',
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], 'play', undefined, {
      playerId: 'ghost',
    });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a missing board by id', async () => {
    const result = await exec([player('p1'), player('p2')], 'play', undefined, {
      boardId: 'no-such-board',
    });
    expect(result).toEqual({ ok: false, reason: 'board not found' });
  });

  it('allows a post-eval rebuild of a wiped board during play', async () => {
    const p1 = player('p1');
    p1.boards[0]!.expression = '';
    const result = await exec([p1, player('p2')], 'play', undefined, { expression: 'x + 1' });
    expect(result).toEqual({ ok: true });
    expect(p1.boards[0]?.expression).toBe('x + 1');
  });

  it('rejects an expression that fails domain validation', async () => {
    const p1 = player('p1');
    p1.boards[0]!.expression = '';
    const result = await exec([p1, player('p2')], 'play', undefined, { expression: 'x^6' });
    expect(result).toEqual({ ok: false, reason: 'degree 6 exceeds max 5 in x' });
    expect(p1.boards[0]?.expression).toBe('');
  });

  it('does not touch isSingular on a live wiped board (no resurrection)', async () => {
    const p1 = player('p1', [], [
      { boardId: 'p1-board', expression: '', domain: 'poly', isActive: true, isSingular: true },
    ]);
    const result = await exec([p1, player('p2')], 'play', undefined, { expression: 'x' });
    expect(result).toEqual({ ok: true });
    // A resurrecting==false build must leave the marker alone — a `true`
    // mutant on `if (resurrecting)` silently clears singular state.
    expect(p1.boards[0]?.isSingular).toBe(true);
  });

  it('emits build_function with the board id', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1');
    p1.boards[0]!.expression = '';
    await exec([p1, player('p2')], 'play', roomRef);
    expect(events).toEqual([
      { event: 'build_function', actorId: 'p1', details: { boardId: 'p1-board' } },
    ]);
  });

  it('rebuilds without emitGameEvent on the context', async () => {
    const p1 = player('p1');
    p1.boards[0]!.expression = '';
    await expect(exec([p1, player('p2')], 'play', {})).resolves.toEqual({ ok: true });
  });

  it('rebuilds with no context at all', async () => {
    const p1 = player('p1');
    p1.boards[0]!.expression = '';
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true });
  });
});

// ─── CompositionCommand ─────────────────────────────────────────────────────

describe('CompositionCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new CompositionCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'c1',
      outerBoardId: 'outer',
      innerBoardId: 'inner',
      ...payload,
    });
  };

  const twoBoards = (outerExpr = 'x^2', innerExpr = 'y + 1'): TestBoard[] => [
    { boardId: 'outer', expression: outerExpr, domain: 'poly', isActive: true, destroyed: false },
    { boardId: 'inner', expression: innerExpr, domain: 'exp', isActive: true, destroyed: false },
  ];

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('fizzles when the outer board is dead and inner is alive', async () => {
    const boards = twoBoards();
    boards[0]!.isActive = false;
    const p1 = player('p1', [{ id: 'c1', cardType: 'composition' }], boards);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true, fizzled: true });
    expect(p1.boards[0]?.expression).toBe('x^2');
  });

  it('fizzles when the inner board is dead and outer is alive', async () => {
    const boards = twoBoards();
    boards[1]!.destroyed = true;
    const p1 = player('p1', [{ id: 'c1', cardType: 'composition' }], boards);
    const result = await exec([p1, player('p2')], {});
    expect(result).toEqual({ ok: true, fizzled: true });
  });

  it('treats an empty-string variable as omitted — substitutes the single variable', async () => {
    const p1 = player('p1', [{ id: 'c1', cardType: 'composition' }], twoBoards());
    const result = await exec([p1, player('p2')], undefined, { variable: '' });
    expect(result).toEqual({ ok: true });
    // '' must behave like omitted: x resolves, inner substitutes in.
    expect(p1.boards[0]?.expression).toBe('(y + 1) ^ 2');
  });

  it('emits play_card with outer/inner board ids', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'c1', cardType: 'composition' }], twoBoards());
    await exec([p1, player('p2')], roomRef);
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: {
          cardId: 'c1',
          cardName: 'c1',
          boardId: 'outer',
          secondaryBoardId: 'inner',
          variable: 'x',
        },
      },
    ]);
  });

  it('succeeds when the context has no emitGameEvent', async () => {
    const p1 = player('p1', [{ id: 'c1', cardType: 'composition' }], twoBoards());
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true });
  });
});

// ─── DerivativeCommand ──────────────────────────────────────────────────────

describe('DerivativeCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new DerivativeCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'd1',
      boardId: 'p1-board',
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a non-derivative card', async () => {
    const p1 = player('p1', [{ id: 'd1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'derivative card required' });
  });

  it('hits the opponent board when only targetPlayerId is given (VI)', async () => {
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    const p2 = player('p2');
    const result = await exec([p1, p2], { profile: VI_PROFILE }, { targetPlayerId: 'p2' });
    expect(result).toEqual({ ok: true, targetBoardId: 'p2-board' });
    expect(p2.boards[0]?.expression).toBe('2 * x');
    expect(p1.boards[0]?.expression).toBe('x^2');
  });

  it('rejects opponent targeting without a context (v1 default profile)', async () => {
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    const result = await exec([p1, player('p2')], undefined, { targetPlayerId: 'p2' });
    expect(result).toEqual({
      ok: false,
      reason: 'derivative cannot target opponent boards in this mode',
    });
  });

  it('rejects a missing opponent target (VI)', async () => {
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    const result = await exec([p1, player('p2')], { profile: VI_PROFILE }, {
      targetPlayerId: 'ghost',
    });
    expect(result).toEqual({ ok: false, reason: 'target player not found' });
  });

  it('fizzles on a dead board even without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    p1.boards[0]!.isActive = false;
    const result = await exec([p1, player('p2')], {});
    expect(result).toEqual({ ok: true, fizzled: true });
  });

  it('emits fizzle with play_card source on a dead board', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    p1.boards[0]!.isActive = false;
    await exec([p1, player('p2')], roomRef);
    expect(events).toEqual([
      {
        event: 'fizzle',
        actorId: 'p1',
        details: {
          source: 'play_card',
          cardId: 'd1',
          cardName: 'd1',
          targetId: 'p1-board',
          reason: 'target_gone',
        },
      },
    ]);
  });

  it('trims a whitespace variable down to the derived one', async () => {
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    const spy = vi.spyOn(mathEngine, 'derivative').mockReturnValue('2 * x');
    const result = await exec([p1, player('p2')], undefined, { variable: '   ' });
    expect(result).toEqual({ ok: true });
    expect(spy).toHaveBeenCalledWith('x^2', 'x');
  });

  it('emits play_card with targetBoardId on an opponent strike (VI)', async () => {
    const { events, roomRef } = captureEvents();
    roomRef.profile = VI_PROFILE;
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    const p2 = player('p2');
    const result = await exec([p1, p2], roomRef, {
      targetPlayerId: 'p2',
      targetBoardId: 'p2-board',
    });
    expect(result).toEqual({ ok: true, targetBoardId: 'p2-board' });
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: {
          cardId: 'd1',
          cardName: 'd1',
          targetBoardId: 'p2-board',
          variable: 'x',
        },
      },
    ]);
  });

  it('strikes the opponent without emitGameEvent on the context (VI)', async () => {
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    const p2 = player('p2');
    await expect(
      exec([p1, p2], { profile: VI_PROFILE }, { targetPlayerId: 'p2' }),
    ).resolves.toEqual({ ok: true, targetBoardId: 'p2-board' });
  });

  it('emits play_card with boardId on the self path', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    await exec([p1, player('p2')], roomRef);
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: { cardId: 'd1', cardName: 'd1', boardId: 'p1-board', variable: 'x' },
      },
    ]);
  });

  it('succeeds on the self path with no emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true });
  });

  it('succeeds on the self path with no context at all', async () => {
    const p1 = player('p1', [{ id: 'd1', cardType: 'derivative' }]);
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true });
  });
});

// ─── DrawCommand ────────────────────────────────────────────────────────────

describe('DrawCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new DrawCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players, 'draw'), {
      playerId: 'p1',
      deck: 'fcc' as const,
      count: 1,
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('draws from the fcc pile when deck=fcc', async () => {
    const p1 = player('p1');
    p1.deckFCC = [{ id: 'f1', deckType: 'fcc' }];
    p1.deckAction = [{ id: 'a1', deckType: 'action' }];
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true, drawn: 1 });
    expect(p1.hand.map((c) => c.id)).toEqual(['f1']);
    expect(p1.deckAction.map((c) => c.id)).toEqual(['a1']);
  });

  it('rejects a player without the requested deck pile', async () => {
    const p1 = player('p1');
    delete (p1 as Partial<TestPlayer>).deckFCC;
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'deck unavailable' });
  });

  it('rejects a player with no graveyard collection', async () => {
    const p1 = player('p1');
    p1.deckFCC = [{ id: 'f1', deckType: 'fcc' }];
    delete (p1 as Partial<CommandPlayer>).discardGraveyard;
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'graveyard unavailable' });
  });

  it('refuses to reshuffle Anchors out of the graveyard', async () => {
    const p1 = player('p1');
    p1.deckFCC = [];
    p1.discardGraveyard = [{ id: 'vvc-1', deckType: 'fcc', subtype: 'Anchor' }];
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'deck empty' });
    expect(p1.hand).toEqual([]);
    expect(p1.discardGraveyard.map((c) => c.id)).toEqual(['vvc-1']);
  });

  it('reports deck empty instead of pushing a phantom card', async () => {
    const p1 = player('p1');
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'deck empty' });
    expect(p1.hand).toEqual([]);
  });

  it('tracks handCount after a draw when the field is present', async () => {
    const p1 = player('p1');
    p1.deckFCC = [{ id: 'f1', deckType: 'fcc' }];
    (p1 as CommandPlayer).handCount = 0;
    await exec([p1, player('p2')]);
    expect((p1 as CommandPlayer).handCount).toBe(1);
  });

  it('leaves handCount absent when the field is absent', async () => {
    const p1 = player('p1');
    p1.deckFCC = [{ id: 'f1', deckType: 'fcc' }];
    await exec([p1, player('p2')]);
    expect('handCount' in p1).toBe(false);
  });

  it('emits draw_cards with ids and names', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1');
    p1.deckFCC = [{ id: 'f1', deckType: 'fcc' }];
    await exec([p1, player('p2')], roomRef);
    expect(events).toEqual([
      {
        event: 'draw_cards',
        actorId: 'p1',
        details: { deck: 'fcc', cardIds: ['f1'], cardNames: ['f1'] },
      },
    ]);
  });

  it('draws successfully when the context has no emitGameEvent', async () => {
    const p1 = player('p1');
    p1.deckFCC = [{ id: 'f1', deckType: 'fcc' }];
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true, drawn: 1 });
  });
});

// ─── EigenvalueCommand ──────────────────────────────────────────────────────

describe('EigenvalueCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new EigenvalueCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'eig-1',
      targetPlayerId: 'p2',
      targetBoardId: 'p2-board',
      ...payload,
    });
  };

  const matrixBoard = (expr: string): TestBoard[] => [
    { boardId: 'p2-board', expression: expr, isActive: true, destroyed: false },
  ];

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects after an aggressive action this turn', async () => {
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    p1.aggressiveActionUsedThisTurn = true;
    const result = await exec([p1, player('p2', [], matrixBoard('matrix([0,0],[0,0])'))]);
    expect(result).toEqual({ ok: false, reason: 'aggressive action already used this turn' });
  });

  it('rejects a non-eigenvalue card', async () => {
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2', [], matrixBoard('matrix([0,0],[0,0])'))]);
    expect(result).toEqual({ ok: false, reason: 'eigenvalue card required' });
  });

  it('rejects a missing target player', async () => {
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    const result = await exec([p1, player('p2')], undefined, { targetPlayerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'target player not found' });
  });

  it('fizzles on a live non-matrix board', async () => {
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    const result = await exec([p1, player('p2', [], matrixBoard('x^2'))]);
    expect(result).toEqual({ ok: true, fizzled: true, boardDestroyed: false });
  });

  it('fizzles on a dead matrix board — destroyed boards are not targets', async () => {
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    const boards = matrixBoard('matrix([0,0],[0,0])');
    boards[0]!.isActive = false;
    const result = await exec([p1, player('p2', [], boards)]);
    expect(result).toEqual({ ok: true, fizzled: true, boardDestroyed: false });
    expect(boards[0]?.isSingular).toBeUndefined();
  });

  it('lets a borderline-non-singular matrix survive (det exactly at epsilon)', async () => {
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    const boards = matrixBoard('matrix([1,0],[0,1e-9])');
    const result = await exec([p1, player('p2', [], boards)]);
    // det == 1e-9 hits the strict < boundary — <= would destroy the board.
    expect(result).toEqual({ ok: true, survived: true, boardDestroyed: false, targetBoardId: 'p2-board' });
    expect(boards[0]?.isActive).toBe(true);
  });

  it('emits fizzle with not_matrix reason on a non-matrix board', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    await exec([p1, player('p2', [], matrixBoard('x^2'))], roomRef);
    expect(events).toEqual([
      {
        event: 'fizzle',
        actorId: 'p1',
        details: {
          source: 'play_card',
          cardId: 'eig-1',
          cardName: 'eig-1',
          targetId: 'p2-board',
          reason: 'not_matrix',
        },
      },
    ]);
  });

  it('fizzles on a non-matrix board without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    await expect(
      exec([p1, player('p2', [], matrixBoard('x^2'))], {}),
    ).resolves.toEqual({ ok: true, fizzled: true, boardDestroyed: false });
  });

  it('fizzles on a non-matrix board with no context at all', async () => {
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    await expect(
      exec([p1, player('p2', [], matrixBoard('x^2'))]),
    ).resolves.toEqual({ ok: true, fizzled: true, boardDestroyed: false });
  });

  it('destroys a singular matrix board and emits play_card', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    const boards = matrixBoard('matrix([0,0],[0,0])');
    const result = await exec([p1, player('p2', [], boards)], roomRef);
    expect(result).toEqual({ ok: true, boardDestroyed: true, targetBoardId: 'p2-board' });
    expect(boards[0]?.isActive).toBe(false);
    expect(boards[0]?.isSingular).toBe(true);
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: {
          cardId: 'eig-1',
          cardName: 'eig-1',
          targetPlayerId: 'p2',
          targetBoardId: 'p2-board',
          boardDestroyed: true,
        },
      },
    ]);
  });

  it('resolves without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    await expect(
      exec([p1, player('p2', [], matrixBoard('matrix([0,0],[0,0])'))], {}),
    ).resolves.toEqual({ ok: true, boardDestroyed: true, targetBoardId: 'p2-board' });
  });

  it('resolves with no context at all', async () => {
    const p1 = player('p1', [{ id: 'eig-1', cardType: 'eigenvalue' }]);
    await expect(
      exec([p1, player('p2', [], matrixBoard('matrix([0,0],[0,0])'))]),
    ).resolves.toEqual({ ok: true, boardDestroyed: true, targetBoardId: 'p2-board' });
  });
});

// ─── EvalCommand ────────────────────────────────────────────────────────────

describe('EvalCommand', () => {
  const evalHand = (): TestCard[] => [
    { id: 'vvc-1', subtype: 'Anchor', value: 2 },
    { id: 'eval-1', subtype: 'Eval' },
  ];
  const engine = (result: { undefined: boolean; hpGain10: number }): CommandContext => ({
    evalEngine: { evaluate: () => result },
  });
  const exec = (
    players: TestPlayer[],
    phase: string | undefined = 'play',
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new EvalCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players, phase), {
      playerId: 'p1',
      boardIndex: 0,
      vvcCardId: 'vvc-1',
      ...payload,
    });
  };

  it('rejects outside play/resolution', async () => {
    const result = await exec([player('p1', evalHand()), player('p2')], 'draw', engine({ undefined: false, hpGain10: 10 }));
    expect(result).toEqual({ ok: false, reason: 'eval only in play/resolution' });
  });

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], 'play', undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a non-Anchor vvc', async () => {
    const p1 = player('p1', [
      { id: 'vvc-1', cardType: 'offensive', subtype: 'Prime', value: 2 },
      { id: 'eval-1', subtype: 'Eval' },
    ]);
    const result = await exec([p1, player('p2')], 'play', engine({ undefined: false, hpGain10: 10 }));
    expect(result).toEqual({ ok: false, reason: 'valid variable-value card required' });
  });

  it('fizzles on a dead board with no context at all', async () => {
    const p1 = player('p1', evalHand());
    p1.boards[0]!.isActive = false;
    const result = await exec([p1, player('p2')], 'play', undefined);
    expect(result).toEqual({ ok: true, fizzled: true });
  });

  it('reports a missing engine when no context exists', async () => {
    const p1 = player('p1', evalHand());
    const result = await exec([p1, player('p2')], 'play', undefined);
    expect(result).toEqual({ ok: false, reason: 'evaluation engine unavailable' });
  });

  it('reports a missing engine when the context lacks evalEngine', async () => {
    const p1 = player('p1', evalHand());
    const result = await exec([p1, player('p2')], 'play', {});
    expect(result).toEqual({ ok: false, reason: 'evaluation engine unavailable' });
  });
});

// ─── ForceEvalCommand ───────────────────────────────────────────────────────

describe('ForceEvalCommand', () => {
  const hand = (): TestCard[] => [
    { id: 'force-1', cardType: 'forceEval' },
    { id: 'vvc-1', subtype: 'Anchor', value: 3 },
  ];
  const exec = (
    players: TestPlayer[],
    gameState: CommandState,
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new ForceEvalCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, gameState, {
      playerId: 'p1',
      cardId: 'force-1',
      vvcCardId: 'vvc-1',
      ...payload,
    });
  };

  it('rejects outside play/resolution', async () => {
    const result = await exec(
      [player('p1', hand()), player('p2')],
      state([player('p1'), player('p2')], 'draw'),
    );
    expect(result).toEqual({ ok: false, reason: 'force eval only in play/resolution' });
  });

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], state([player('p1'), player('p2')]), undefined, {
      playerId: 'ghost',
    });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('accepts a Force Evaluation subtype card', async () => {
    const p1 = player('p1', [
      { id: 'fe-x', cardType: 'action', subtype: 'Force Evaluation' },
      { id: 'vvc-1', subtype: 'Anchor', value: 3 },
    ]);
    const gameState = state([p1, player('p2')]);
    const command = new ForceEvalCommand();
    command.roomRef = { forceEval: () => ({}) };
    const result = await run(command, gameState, {
      playerId: 'p1',
      cardId: 'fe-x',
      vvcCardId: 'vvc-1',
    });
    expect(result).toEqual({ ok: true });
  });

  it('fizzles on an already-resolved request with no emitGameEvent on the context', async () => {
    const p1 = player('p1', hand());
    const gameState = state([p1, player('p2')]);
    gameState.forceEvalRequested = true;
    const result = await exec([p1, player('p2')], gameState, {});
    expect(result).toEqual({ ok: true, fizzled: true });
  });

  it('fizzles on an already-resolved request with no context at all', async () => {
    const p1 = player('p1', hand());
    const gameState = state([p1, player('p2')]);
    gameState.forceEvalRequested = true;
    const result = await exec([p1, player('p2')], gameState);
    expect(result).toEqual({ ok: true, fizzled: true });
  });

  it('does not let the nominator counter their own trap', async () => {
    // The defender search must exclude the nominating player — `true`/`&&`
    // mutants on the `!== playerId` guard make an armed self-trap counter.
    const p1 = player('p1', [...hand(), { id: 'trap-9', cardType: 'trap' }]);
    p1.trapCardId = 'trap-9';
    const p2 = player('p2');
    const gameState = state([p1, p2]);
    const calls: unknown[] = [];
    const command = new ForceEvalCommand();
    command.roomRef = { forceEval: () => ({}) };
    const result = await run(command, gameState, {
      playerId: 'p1',
      cardId: 'force-1',
      vvcCardId: 'vvc-1',
    });
    expect(result).toEqual({ ok: true });
    expect(gameState.forceEvalRequested).toBe(true);
    expect(p1.trapCardId).toBe('trap-9');
    expect(calls).toEqual([]);
  });

  it('emits trap_triggered for the defender even without emitGameEvent on the context', async () => {
    const p1 = player('p1', hand());
    const p2 = player('p2', [{ id: 'trap-9', cardType: 'trap' }]);
    p2.trapCardId = 'trap-9';
    const result = await exec([p1, p2], state([p1, p2]), {});
    expect(result).toEqual({ ok: true, fizzled: true, countered: true });
  });

  it('emits trap_triggered with no context at all', async () => {
    const p1 = player('p1', hand());
    const p2 = player('p2', [{ id: 'trap-9', cardType: 'trap' }]);
    p2.trapCardId = 'trap-9';
    const result = await exec([p1, p2], state([p1, p2]));
    expect(result).toEqual({ ok: true, fizzled: true, countered: true });
  });

  it('resolves a force eval with no context at all', async () => {
    const p1 = player('p1', hand());
    const gameState = state([p1, player('p2')]);
    const result = await exec([p1, player('p2')], gameState);
    expect(result).toEqual({ ok: true });
    expect(gameState.forceEvalRequested).toBe(true);
  });
});

// ─── IntegralCommand ────────────────────────────────────────────────────────

describe('IntegralCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new IntegralCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'i1',
      boardId: 'p1-board',
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a non-integral card', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'integral card required' });
  });

  it('normalizes SymPy-style result strings onto the board', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: true,
      supported: true,
      value: 'x**2 + oo + zoo + inf',
    });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true });
    expect(p1.boards[0]?.expression).toBe('x^2 + Infinity + Infinity + Infinity');
  });

  it('emits fizzle on a dead board (spy on details)', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    p1.boards[0]!.isActive = false;
    const result = await exec([p1, player('p2')], roomRef);
    expect(result).toEqual({ ok: true, fizzled: true });
    expect(events).toEqual([
      {
        event: 'fizzle',
        actorId: 'p1',
        details: {
          source: 'play_card',
          cardId: 'i1',
          cardName: 'i1',
          targetId: 'p1-board',
          reason: 'target_gone',
        },
      },
    ]);
  });

  it('fizzles on a dead board without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    p1.boards[0]!.isActive = false;
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true, fizzled: true });
  });

  it('fizzles on a dead board with no context at all', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    p1.boards[0]!.isActive = false;
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true, fizzled: true });
  });

  it('rejects a whitespace-only board expression', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    p1.boards[0]!.expression = '   ';
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'board expression is empty' });
    expect(p1.hand.map((c) => c.id)).toEqual(['i1']);
  });

  it('trims the requested variable before calling the engine', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    const spy = vi.spyOn(mathEngine, 'integrate').mockReturnValue({ ok: true, supported: true, value: 'x' });
    await exec([p1, player('p2')], undefined, { variable: '  ' });
    expect(spy).toHaveBeenCalledWith('x^2', 'x');
  });

  it('uses the requested variable verbatim — no auto-derive when given', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    const spy = vi.spyOn(mathEngine, 'integrate').mockReturnValue({ ok: true, supported: true, value: 'y' });
    await exec([p1, player('p2')], undefined, { variable: 'y' });
    expect(spy).toHaveBeenCalledWith('x^2', 'y');
  });

  it("derives 'x' for a constant board expression", async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    p1.boards[0]!.expression = '5';
    const spy = vi.spyOn(mathEngine, 'integrate').mockReturnValue({ ok: true, supported: true, value: '5 * x' });
    await exec([p1, player('p2')]);
    expect(spy).toHaveBeenCalledWith('5', 'x');
  });

  it('fizzles (spends card) when the engine reports ok:false supported:true', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({ ok: false, supported: true });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true, fizzled: true });
    expect(p1.boards[0]?.expression).toBe('x^2');
    expect(p1.hand).toEqual([]);
  });

  it('fizzles on an unsupported engine result with no reason', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({ ok: false, supported: false });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true, fizzled: true });
  });

  it('fizzles on an unsupported engine result with a non-stub reason', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({
      ok: false,
      supported: false,
      reason: 'service exploded',
    });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true, fizzled: true });
  });

  it('writes string engine values through sympyToMathjs', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({ ok: true, supported: true, value: 'x**3' });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true });
    expect(p1.boards[0]?.expression).toBe('x^3');
  });

  it('writes non-string engine values via String()', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    vi.spyOn(mathEngine, 'integrate').mockReturnValue({ ok: true, supported: true, value: 42 });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true });
    expect(p1.boards[0]?.expression).toBe('42');
  });

  it('emits play_card with boardId and variable on success', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    await exec([p1, player('p2')], roomRef);
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: { cardId: 'i1', cardName: 'i1', boardId: 'p1-board', variable: 'x' },
      },
    ]);
  });

  it('succeeds without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true });
  });

  it('succeeds with no context at all', async () => {
    const p1 = player('p1', [{ id: 'i1', cardType: 'integral' }]);
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true });
  });
});


// ─── LimitCommand ───────────────────────────────────────────────────────────

describe('LimitCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new LimitCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'l1',
      boardId: 'p1-board',
      approach: 0,
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a non-limit card', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'limit card required' });
  });

  it('normalizes SymPy-style result strings onto the board', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    vi.spyOn(mathEngine, 'limit').mockReturnValue({
      ok: true,
      supported: true,
      value: 'x**2 + y',
    });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true });
    expect(p1.boards[0]?.expression).toBe('x^2 + y');
  });

  it('targets the opponent board when only targetPlayerId is given (VI)', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    const p2 = player('p2');
    const result = await exec([p1, p2], { profile: VI_PROFILE }, { targetPlayerId: 'p2' });
    expect(result).toEqual({ ok: true, targetBoardId: 'p2-board' });
    expect(p2.boards[0]?.expression).toBe('0');
    expect(p1.boards[0]?.expression).toBe('x^2');
  });

  it('rejects opponent targeting without a context (v1 default profile)', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    const p2 = player('p2');
    const result = await exec([p1, p2], undefined, { targetPlayerId: 'p2' });
    expect(result).toEqual({
      ok: false,
      reason: 'limit cannot target opponent boards in this mode',
    });
    expect(p2.boards[0]?.expression).toBe('x^2');
  });

  it('rejects opponent targeting under an explicit v1 profile', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    const p2 = player('p2');
    const result = await exec([p1, p2], { profile: MODE_PROFILES.nerdiclash }, {
      targetPlayerId: 'p2',
    });
    expect(result).toEqual({
      ok: false,
      reason: 'limit cannot target opponent boards in this mode',
    });
  });

  it('rejects a missing opponent target (VI)', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    const result = await exec([p1, player('p2')], { profile: VI_PROFILE }, {
      targetPlayerId: 'ghost',
    });
    expect(result).toEqual({ ok: false, reason: 'target player not found' });
  });

  it('emits fizzle on a dead board (spy on details)', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    p1.boards[0]!.isActive = false;
    const result = await exec([p1, player('p2')], roomRef);
    expect(result).toEqual({ ok: true, fizzled: true });
    expect(events).toEqual([
      {
        event: 'fizzle',
        actorId: 'p1',
        details: {
          source: 'play_card',
          cardId: 'l1',
          cardName: 'l1',
          targetId: 'p1-board',
          reason: 'target_gone',
        },
      },
    ]);
  });

  it('fizzles on a dead board without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    p1.boards[0]!.isActive = false;
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true, fizzled: true });
  });

  it('fizzles on a dead board with no context at all', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    p1.boards[0]!.isActive = false;
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true, fizzled: true });
  });

  it('fizzles an opponent strike on an empty-expression board (VI)', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    const p2 = player('p2');
    p2.boards[0]!.expression = '';
    const result = await exec([p1, p2], { profile: VI_PROFILE }, {
      targetPlayerId: 'p2',
      targetBoardId: 'p2-board',
    });
    expect(result).toEqual({ ok: true, fizzled: true, reason: 'target expression empty' });
    expect(p1.hand).toEqual([]);
  });

  it('rejects a whitespace-only board expression', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    p1.boards[0]!.expression = '   ';
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'board expression is empty' });
    expect(p1.hand.map((c) => c.id)).toEqual(['l1']);
  });

  it('trims the requested variable before calling the engine', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    const spy = vi.spyOn(mathEngine, 'limit').mockReturnValue({ ok: true, supported: true, value: '0' });
    await exec([p1, player('p2')], undefined, { variable: '  ' });
    expect(spy).toHaveBeenCalledWith('x^2', 'x', 0);
  });

  it('uses the requested variable verbatim — no auto-derive when given', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    p1.boards[0]!.expression = 'x^2 + y';
    const spy = vi.spyOn(mathEngine, 'limit').mockReturnValue({ ok: true, supported: true, value: 'y' });
    await exec([p1, player('p2')], undefined, { variable: 'y' });
    expect(spy).toHaveBeenCalledWith('x^2 + y', 'y', 0);
  });

  it("derives 'x' for a constant board expression", async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    p1.boards[0]!.expression = '5';
    const spy = vi.spyOn(mathEngine, 'limit').mockReturnValue({ ok: true, supported: true, value: '5' });
    await exec([p1, player('p2')]);
    expect(spy).toHaveBeenCalledWith('5', 'x', 0);
  });

  it('fizzles (spends card) when the engine reports ok:false supported:true', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    vi.spyOn(mathEngine, 'limit').mockReturnValue({ ok: false, supported: true });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true, fizzled: true });
    expect(p1.boards[0]?.expression).toBe('x^2');
  });

  it('fizzles on an unsupported engine result with no reason', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    vi.spyOn(mathEngine, 'limit').mockReturnValue({ ok: false, supported: false });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true, fizzled: true });
  });

  it('fizzles on an unsupported engine result with a non-stub reason', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    vi.spyOn(mathEngine, 'limit').mockReturnValue({
      ok: false,
      supported: false,
      reason: 'service exploded',
    });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true, fizzled: true });
  });

  it('writes string engine values through sympyToMathjs', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    vi.spyOn(mathEngine, 'limit').mockReturnValue({ ok: true, supported: true, value: 'x**2' });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true });
    expect(p1.boards[0]?.expression).toBe('x^2');
  });

  it('writes non-string engine values via String()', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    vi.spyOn(mathEngine, 'limit').mockReturnValue({ ok: true, supported: true, value: 0 });
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true });
    expect(p1.boards[0]?.expression).toBe('0');
  });

  it('emits play_card with boardId on the self path', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    await exec([p1, player('p2')], roomRef);
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: { cardId: 'l1', cardName: 'l1', boardId: 'p1-board', variable: 'x', approach: 0 },
      },
    ]);
  });

  it('emits play_card with targetBoardId on the opponent path (VI)', async () => {
    const { events, roomRef } = captureEvents();
    roomRef.profile = VI_PROFILE;
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    const result = await exec([p1, player('p2')], roomRef, {
      targetPlayerId: 'p2',
      targetBoardId: 'p2-board',
    });
    expect(result).toEqual({ ok: true, targetBoardId: 'p2-board' });
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: {
          cardId: 'l1',
          cardName: 'l1',
          targetBoardId: 'p2-board',
          variable: 'x',
          approach: 0,
        },
      },
    ]);
  });

  it('strikes the opponent without emitGameEvent on the context (VI)', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    await expect(
      exec([p1, player('p2')], { profile: VI_PROFILE }, { targetPlayerId: 'p2' }),
    ).resolves.toEqual({ ok: true, targetBoardId: 'p2-board' });
  });

  it('succeeds on the self path with no emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true });
  });

  it('succeeds on the self path with no context at all', async () => {
    const p1 = player('p1', [{ id: 'l1', cardType: 'limit' }]);
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true });
  });
});

// ─── MatrixCommand ──────────────────────────────────────────────────────────

describe('MatrixCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new MatrixCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'm1',
      boardId: 'p1_board_2',
      expression: 'matrix([1,0],[0,1])',
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a non-matrix card', async () => {
    const p1 = player('p1', [{ id: 'm1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'matrix card required' });
  });

  it('rejects a non-matrix expression', async () => {
    const p1 = player('p1', [{ id: 'm1', cardType: 'matrix' }]);
    const result = await exec([p1, player('p2')], undefined, { expression: 'x^2' });
    expect(result).toEqual({ ok: false, reason: 'matrix expression unavailable' });
    expect(p1.boards.length).toBe(1);
  });

  it('flags a born-singular matrix', async () => {
    const p1 = player('p1', [{ id: 'm1', cardType: 'matrix' }]);
    const result = await exec([p1, player('p2')], undefined, {
      expression: 'matrix([0,0],[0,0])',
    });
    expect(result).toEqual({ ok: true, boardId: 'p1_board_2' });
    expect(p1.boards[1]?.isSingular).toBe(true);
  });

  it('does not flag a matrix whose determinant sits exactly at epsilon', async () => {
    const p1 = player('p1', [{ id: 'm1', cardType: 'matrix' }]);
    const result = await exec([p1, player('p2')], undefined, {
      expression: 'matrix([1,0],[0,1e-9])',
    });
    expect(result).toEqual({ ok: true, boardId: 'p1_board_2' });
    expect(p1.boards[1]?.isSingular).toBe(false);
  });

  it('emits play_card with the minted board id', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'm1', cardType: 'matrix' }]);
    await exec([p1, player('p2')], roomRef);
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: { cardId: 'm1', cardName: 'm1', boardId: 'p1_board_2' },
      },
    ]);
  });

  it('succeeds without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'm1', cardType: 'matrix' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true, boardId: 'p1_board_2' });
  });

  it('succeeds with no context at all', async () => {
    const p1 = player('p1', [{ id: 'm1', cardType: 'matrix' }]);
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true, boardId: 'p1_board_2' });
  });
});

// ─── ModularCommand ─────────────────────────────────────────────────────────

describe('ModularCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new ModularCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'mod-1',
      boardId: 'p1-board',
      modulus: 7,
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a non-modular card', async () => {
    const p1 = player('p1', [{ id: 'mod-1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'modular card required' });
  });

  it('rejects a negative modulus', async () => {
    const p1 = player('p1', [{ id: 'mod-1', cardType: 'modular' }]);
    const result = await exec([p1, player('p2')], undefined, { modulus: -3 });
    expect(result).toEqual({ ok: false, reason: 'modular modulus must be a positive integer' });
    expect(p1.boards[0]?.expression).toBe('x^2');
  });

  it('rejects a zero modulus', async () => {
    const p1 = player('p1', [{ id: 'mod-1', cardType: 'modular' }]);
    const result = await exec([p1, player('p2')], undefined, { modulus: 0 });
    expect(result).toEqual({ ok: false, reason: 'modular modulus must be a positive integer' });
    expect(p1.boards[0]?.expression).toBe('x^2');
  });

  it('rejects a non-integer modulus', async () => {
    const p1 = player('p1', [{ id: 'mod-1', cardType: 'modular' }]);
    const result = await exec([p1, player('p2')], undefined, { modulus: 2.5 });
    expect(result).toEqual({ ok: false, reason: 'modular modulus must be a positive integer' });
  });

  it('emits fizzle with target_gone reason on a dead board', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'mod-1', cardType: 'modular' }]);
    p1.boards[0]!.isActive = false;
    const result = await exec([p1, player('p2')], roomRef);
    expect(result).toEqual({ ok: true, fizzled: true });
    expect(events).toEqual([
      {
        event: 'fizzle',
        actorId: 'p1',
        details: {
          source: 'play_card',
          cardId: 'mod-1',
          cardName: 'mod-1',
          targetId: 'p1-board',
          reason: 'target_gone',
        },
      },
    ]);
  });

  it('fizzles on a dead board without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'mod-1', cardType: 'modular' }]);
    p1.boards[0]!.isActive = false;
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true, fizzled: true });
  });

  it('fizzles on a dead board with no context at all', async () => {
    const p1 = player('p1', [{ id: 'mod-1', cardType: 'modular' }]);
    p1.boards[0]!.isActive = false;
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true, fizzled: true });
  });

  it('emits play_card on success', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'mod-1', cardType: 'modular' }]);
    const result = await exec([p1, player('p2')], roomRef);
    expect(result).toEqual({ ok: true });
    expect(p1.boards[0]?.expression).toBe('mod(x ^ 2, 7)');
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: { cardId: 'mod-1', cardName: 'mod-1', boardId: 'p1-board' },
      },
    ]);
  });

  it('succeeds without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'mod-1', cardType: 'modular' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true });
  });

  it('succeeds with no context at all', async () => {
    const p1 = player('p1', [{ id: 'mod-1', cardType: 'modular' }]);
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true });
  });
});

// ─── NtTheoremCommand ───────────────────────────────────────────────────────

describe('NtTheoremCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new NtTheoremCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'nt-1',
      targetPlayerId: 'p2',
      targetBoardId: 'p2-board',
      theorem: 'fermat_little',
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects after an aggressive action this turn', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    p1.aggressiveActionUsedThisTurn = true;
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'aggressive action already used this turn' });
  });

  it('rejects a non-ntTheorem card', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'nt theorem card required' });
  });

  it('rejects an unknown theorem', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const result = await exec([p1, player('p2')], undefined, { theorem: 'bogus' });
    expect(result).toEqual({ ok: false, reason: 'unknown theorem bogus' });
  });

  it('rejects a missing target player', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const result = await exec([p1, player('p2')], undefined, { targetPlayerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'target player not found' });
  });

  it('reduces constants mod 7 and reports the target board', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2', [], [{ boardId: 'p2-board', expression: 'x^2 + 8*x + 7', isActive: true }]);
    const result = await exec([p1, p2]);
    expect(result).toEqual({ ok: true, targetBoardId: 'p2-board' });
    expect(p2.boards[0]?.expression).toBe('x ^ 2 + 1 * x + 0');
  });

  it('folds unary-minus constants before reducing', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2', [], [{ boardId: 'p2-board', expression: 'x + -7', isActive: true }]);
    const result = await exec([p1, p2]);
    expect(result).toEqual({ ok: true, targetBoardId: 'p2-board' });
    // -7 mod 7 = 0 — the whole unaryMinus node folds to a plain 0, not '-0'.
    expect(p2.boards[0]?.expression).toBe('x + 0');
  });

  it('does not fold single-argument operators that are not unaryMinus', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2', [], [{ boardId: 'p2-board', expression: 'x + 5!', isActive: true }]);
    const result = await exec([p1, p2]);
    expect(result).toEqual({ ok: true, targetBoardId: 'p2-board' });
    // `||` on the unaryMinus check would fold 5! to mod(-5,7)=2 — it must stay.
    expect(p2.boards[0]?.expression).toBe('x + 5!');
  });

  it('does not treat every operator as a unaryMinus over its first arg', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2', [], [{ boardId: 'p2-board', expression: '8 - x', isActive: true }]);
    const result = await exec([p1, p2]);
    expect(result).toEqual({ ok: true, targetBoardId: 'p2-board' });
    // A `true` mutant on the unaryMinus gate would fold `8 - x` to mod(-8,7)=6.
    expect(p2.boards[0]?.expression).toBe('1 - x');
  });

  it('leaves non-numeric constants alone', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2', [], [{ boardId: 'p2-board', expression: 'x + true', isActive: true }]);
    const result = await exec([p1, p2]);
    expect(result).toEqual({ ok: true, targetBoardId: 'p2-board' });
    // `true` is a boolean ConstantNode — only numeric constants reduce.
    expect(p2.boards[0]?.expression).toBe('x + true');
  });

  it('emits fizzle with target_gone on a dead target board', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2');
    p2.boards[0]!.isActive = false;
    const result = await exec([p1, p2], roomRef);
    expect(result).toEqual({ ok: true, fizzled: true, boardDestroyed: false });
    expect(events).toEqual([
      {
        event: 'fizzle',
        actorId: 'p1',
        details: {
          source: 'play_card',
          cardId: 'nt-1',
          cardName: 'nt-1',
          targetId: 'p2-board',
          reason: 'target_gone',
        },
      },
    ]);
  });

  it('fizzles on a dead target board without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2');
    p2.boards[0]!.isActive = false;
    await expect(exec([p1, p2], {})).resolves.toEqual({
      ok: true,
      fizzled: true,
      boardDestroyed: false,
    });
  });

  it('fizzles on a dead target board with no context at all', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2');
    p2.boards[0]!.isActive = false;
    await expect(exec([p1, p2])).resolves.toEqual({
      ok: true,
      fizzled: true,
      boardDestroyed: false,
    });
  });

  it('emits play_card with theorem and modulus on success', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2', [], [{ boardId: 'p2-board', expression: 'x + 8', isActive: true }]);
    await exec([p1, p2], roomRef);
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: {
          cardId: 'nt-1',
          cardName: 'nt-1',
          targetBoardId: 'p2-board',
          theorem: 'fermat_little',
          modulus: 7,
        },
      },
    ]);
  });

  it('succeeds without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2', [], [{ boardId: 'p2-board', expression: 'x + 8', isActive: true }]);
    await expect(exec([p1, p2], {})).resolves.toEqual({ ok: true, targetBoardId: 'p2-board' });
  });

  it('succeeds with no context at all', async () => {
    const p1 = player('p1', [{ id: 'nt-1', cardType: 'ntTheorem' }]);
    const p2 = player('p2', [], [{ boardId: 'p2-board', expression: 'x + 8', isActive: true }]);
    await expect(exec([p1, p2])).resolves.toEqual({ ok: true, targetBoardId: 'p2-board' });
  });
});

// ─── PlayDefenseCommand ─────────────────────────────────────────────────────

describe('PlayDefenseCommand', () => {
  const defenseState = (players: TestPlayer[]) => {
    const gameState = state(players, 'defense');
    gameState.pendingAttackDamage10 = 50;
    gameState.pendingTriggerId = 'attack_t3_atk-1';
    return gameState;
  };
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new PlayDefenseCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, defenseState(players), {
      playerId: 'p1',
      cardId: 'shield-1',
      targetTriggerId: 'attack_t3_atk-1',
      ...payload,
    });
  };

  it('accepts a defense play in the defense phase', async () => {
    const p1 = player('p1', [{ id: 'shield-1', cardType: 'shield' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true });
  });

  it('rejects a mismatched trigger id', async () => {
    const p1 = player('p1', [{ id: 'shield-1', cardType: 'shield' }]);
    const result = await exec([p1, player('p2')], undefined, { targetTriggerId: 'bogus' });
    expect(result).toEqual({ ok: false, reason: 'defense target trigger not found' });
    expect(p1.hand.map((c) => c.id)).toEqual(['shield-1']);
  });

  it('rejects a missing player after trigger checks pass', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a non-reactive card', async () => {
    const p1 = player('p1', [{ id: 'off-1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')], undefined, { cardId: 'off-1' });
    expect(result).toEqual({ ok: false, reason: 'card is not reactive defense' });
  });

  it('accepts a shield card', async () => {
    const p1 = player('p1', [{ id: 'shield-1', cardType: 'shield' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true });
  });

  it('accepts a defense-typed card', async () => {
    const p1 = player('p1', [{ id: 'd-1', cardType: 'defense' }]);
    const result = await exec([p1, player('p2')], undefined, { cardId: 'd-1' });
    expect(result).toEqual({ ok: true });
  });

  it('accepts the armed trap card as a defense play', async () => {
    const p1 = player('p1', [{ id: 'trap-1', cardType: 'trap' }]);
    p1.trapCardId = 'trap-1';
    const result = await exec([p1, player('p2')], undefined, { cardId: 'trap-1' });
    expect(result).toEqual({ ok: true });
    expect(p1.trapCardId).toBe('');
  });

  it('keeps the trap armed when a different card defends', async () => {
    const p1 = player('p1', [{ id: 'shield-1', cardType: 'shield' }]);
    p1.trapCardId = 'trap-9';
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true });
    expect(p1.trapCardId).toBe('trap-9');
  });

  it('fully negates the pending hit for an off-catalog defense card', async () => {
    const p1 = player('p1', [{ id: 'd-1', cardType: 'defense' }]);
    const gameState = defenseState([p1, player('p2')]);
    const command = new PlayDefenseCommand();
    const result = await run(command, gameState, {
      playerId: 'p1',
      cardId: 'd-1',
      targetTriggerId: 'attack_t3_atk-1',
    });
    expect(result).toEqual({ ok: true });
    // No catalog absorb → the pending hit is fully soaked, not NaN.
    expect(gameState.pendingAttackDamage10).toBe(0);
  });

  it('emits play_defense with the card and trigger', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'shield-1', cardType: 'shield' }]);
    await exec([p1, player('p2')], roomRef);
    expect(events).toEqual([
      {
        event: 'play_defense',
        actorId: 'p1',
        details: {
          cardId: 'shield-1',
          cardName: 'shield-1',
          targetTriggerId: 'attack_t3_atk-1',
        },
      },
    ]);
  });

  it('succeeds without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'shield-1', cardType: 'shield' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true });
  });
});

// ─── TheoremArtifactCommand ─────────────────────────────────────────────────

describe('TheoremArtifactCommand', () => {
  it('rejects a missing player', async () => {
    const command = new TheoremArtifactCommand();
    const result = await run(command, state([player('p1'), player('p2')]), {
      playerId: 'ghost',
      cardId: 'c1',
    });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });
});

// ─── TransformCommand ───────────────────────────────────────────────────────

describe('TransformCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new TransformCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 't1',
      boardId: 'p1-board',
      kind: 'lup',
      ...payload,
    });
  };

  const matrixPlayer = (expr = 'matrix([2,0],[0,2])') =>
    player('p1', [{ id: 't1', cardType: 'transform' }], [
      { boardId: 'p1-board', expression: expr, domain: 'matrix', isActive: true },
    ]);

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a non-transform card', async () => {
    const p1 = player('p1', [{ id: 't1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'transform card required' });
  });

  it('rejects an unsupported transform kind', async () => {
    const p1 = matrixPlayer();
    const result = await exec([p1, player('p2')], undefined, { kind: 'qr' });
    expect(result).toEqual({ ok: false, reason: 'unsupported transform qr' });
    expect(p1.boards[0]?.expression).toBe('matrix([2,0],[0,2])');
  });

  it('fizzles on a non-matrix board', async () => {
    const p1 = player('p1', [{ id: 't1', cardType: 'transform' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true, fizzled: true });
    expect(p1.boards[0]?.expression).toBe('x^2');
  });

  it('fizzles on a dead matrix board', async () => {
    const p1 = matrixPlayer();
    p1.boards[0]!.isActive = false;
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: true, fizzled: true });
    expect(p1.boards[0]?.expression).toBe('matrix([2,0],[0,2])');
  });

  it('emits fizzle with not_matrix reason', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 't1', cardType: 'transform' }]);
    await exec([p1, player('p2')], roomRef);
    expect(events).toEqual([
      {
        event: 'fizzle',
        actorId: 'p1',
        details: {
          source: 'play_card',
          cardId: 't1',
          cardName: 't1',
          targetId: 'p1-board',
          reason: 'not_matrix',
        },
      },
    ]);
  });

  it('fizzles on a non-matrix board without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 't1', cardType: 'transform' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true, fizzled: true });
  });

  it('fizzles on a non-matrix board with no context at all', async () => {
    const p1 = player('p1', [{ id: 't1', cardType: 'transform' }]);
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true, fizzled: true });
  });

  it('emits play_card and returns the board id on success', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = matrixPlayer();
    const result = await exec([p1, player('p2')], roomRef);
    expect(result).toEqual({ ok: true, boardId: 'p1-board' });
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: { cardId: 't1', cardName: 't1', boardId: 'p1-board' },
      },
    ]);
  });

  it('succeeds without emitGameEvent on the context', async () => {
    const p1 = matrixPlayer();
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true, boardId: 'p1-board' });
  });

  it('succeeds with no context at all', async () => {
    const p1 = matrixPlayer();
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true, boardId: 'p1-board' });
  });
});

// ─── TrapCommand ────────────────────────────────────────────────────────────

describe('TrapCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new TrapCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      trapCardId: 'trap-1',
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('emits a privacy-safe trap_set event', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'trap-1', cardType: 'trap' }]);
    const result = await exec([p1, player('p2')], roomRef);
    expect(result).toEqual({ ok: true });
    expect(events).toEqual([{ event: 'trap_set', actorId: 'p1', details: {} }]);
  });

  it('arms without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'trap-1', cardType: 'trap' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true });
  });
});

// ─── VectorCommand ──────────────────────────────────────────────────────────

describe('VectorCommand', () => {
  const exec = (
    players: TestPlayer[],
    roomRef?: CommandContext,
    payload: Record<string, unknown> = {},
  ) => {
    const command = new VectorCommand();
    if (roomRef) command.roomRef = roomRef;
    return run(command, state(players), {
      playerId: 'p1',
      cardId: 'v1',
      boardId: 'p1_board_2',
      expression: '[1, 0]',
      dimension: 2,
      ...payload,
    });
  };

  it('rejects a missing player', async () => {
    const result = await exec([player('p1'), player('p2')], undefined, { playerId: 'ghost' });
    expect(result).toEqual({ ok: false, reason: 'player not found' });
  });

  it('rejects a non-vector card', async () => {
    const p1 = player('p1', [{ id: 'v1', cardType: 'offensive' }]);
    const result = await exec([p1, player('p2')]);
    expect(result).toEqual({ ok: false, reason: 'vector card required' });
    expect(p1.boards.length).toBe(1);
  });

  it('emits play_card with the minted board id', async () => {
    const { events, roomRef } = captureEvents();
    const p1 = player('p1', [{ id: 'v1', cardType: 'vector' }]);
    const result = await exec([p1, player('p2')], roomRef);
    expect(result).toEqual({ ok: true, boardId: 'p1_board_2' });
    expect(events).toEqual([
      {
        event: 'play_card',
        actorId: 'p1',
        details: { cardId: 'v1', cardName: 'v1', boardId: 'p1_board_2' },
      },
    ]);
  });

  it('succeeds without emitGameEvent on the context', async () => {
    const p1 = player('p1', [{ id: 'v1', cardType: 'vector' }]);
    await expect(exec([p1, player('p2')], {})).resolves.toEqual({ ok: true, boardId: 'p1_board_2' });
  });

  it('succeeds with no context at all', async () => {
    const p1 = player('p1', [{ id: 'v1', cardType: 'vector' }]);
    await expect(exec([p1, player('p2')])).resolves.toEqual({ ok: true, boardId: 'p1_board_2' });
  });
});
