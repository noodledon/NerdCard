import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../../shared/ErrorCode.js';
import { registerHandlers, type HandlerClient, type HandlerRoom } from '../../rooms/handlers.js';

/**
 * Stryker survivor triage — behavioral guards in rooms/handlers.ts that
 * survived the rooms mutation baseline. The harness mirrors handlers.test.ts
 * but records the send() type so wire-visible frame names are pinned too.
 */

interface SentFrame { type: string; code: ErrorCode; message: string }

function harness() {
  const frames: SentFrame[] = [];
  const errors: Array<{ code: ErrorCode; message: string }> = [];
  const dispatches: Array<{ intent: string; payload: Record<string, unknown> }> = [];
  const handlers = new Map<string, (client: HandlerClient, payload: unknown) => Promise<void>>();
  const p1 = {
    sessionId: 'p1',
    hand: [{ id: 'card-1' }, { id: 'vvc-1' }, { id: 'defense-1' }],
    boards: [{ boardId: 'board-1', isActive: true }],
  };
  const p2 = {
    sessionId: 'p2',
    hand: [{ id: 'card-2' }],
    boards: [{ boardId: 'board-2', isActive: true }],
  };
  const players = new Map([['p1', p1], ['p2', p2]]);
  const room: HandlerRoom = {
    state: {
      phase: 'play',
      currentTurnPlayerId: 'p1',
      pendingTriggerId: 'trigger-1',
      pendingAttackTargetId: 'p1',
      defenseResponseUsed: false,
      players,
    },
    async dispatchIntent(_client, intent, payload) {
      dispatches.push({ intent, payload });
    },
    async requestEndTurn() {
      dispatches.push({ intent: 'end_turn', payload: {} });
    },
  };
  const client: HandlerClient = {
    sessionId: 'p1',
    send(type, payload) {
      frames.push({ type, ...payload });
      errors.push(payload);
    },
  };
  registerHandlers(room, (type, handler) => handlers.set(type, handler));
  return { client, dispatches, errors, frames, handlers, p1, p2, room };
}

async function invoke(
  h: ReturnType<typeof harness>,
  type: string,
  payload: Record<string, unknown>,
  client = h.client,
): Promise<void> {
  const handler = h.handlers.get(type);
  if (!handler) throw new Error(`missing handler: ${type}`);
  await handler(client, payload);
}

describe('parsePayload error surface', () => {
  it('sends an "error" frame, not a renamed message type', async () => {
    const h = harness();
    await invoke(h, 'play_card', { cardId: 4 });
    expect(h.frames[0]?.type).toBe('error');
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
  });

  it('reports every failing field path, joined', async () => {
    const h = harness();
    await invoke(h, 'play_card', { cardId: 4 });
    // Both `type` (missing literal) and `cardId` (wrong type) are reported.
    expect(h.errors[0]?.message).toBe('type; cardId');
  });

  it('falls back to a generic message when the issue has no path', async () => {
    const h = harness();
    // A bare string fails the object check at the root — empty issue path.
    await invoke(h, 'play_card', 'not-an-object' as unknown as Record<string, unknown>);
    expect(h.errors[0]?.message).toBe('invalid payload');
  });

  it('joins nested issue paths with dots', async () => {
    const h = harness();
    await invoke(h, 'play_card', {
      type: 'play_card', cardId: 'card-1', target: { kind: 'bogus-kind' },
    });
    // The enum failure nests under target.kind → 'target.kind', not 'targetkind'.
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.errors[0]?.message).toBe('target.kind');
  });
});

describe('requirePhase / requireTurnOwner returns', () => {
  it('a wrong-phase play_card stops before dispatch', async () => {
    const h = harness();
    h.room.state.phase = 'draw';
    await invoke(h, 'play_card', { type: 'play_card', cardId: 'card-1' });
    expect(h.errors[0]?.code).toBe(ErrorCode.NOT_PHASE_NOT_DRAW);
    expect(h.dispatches).toEqual([]);
  });

  it('a non-owner play_card stops before dispatch', async () => {
    const h = harness();
    h.room.state.currentTurnPlayerId = 'p2';
    await invoke(h, 'play_card', { type: 'play_card', cardId: 'card-1' });
    expect(h.errors[0]?.code).toBe(ErrorCode.NOT_YOUR_TURN);
    expect(h.dispatches).toEqual([]);
  });
});

describe('requireCard / requireBoard', () => {
  it('rejects a card the client does not hold', async () => {
    const h = harness();
    await invoke(h, 'play_card', { type: 'play_card', cardId: 'not-held' });
    expect(h.errors[0]?.code).toBe(ErrorCode.CARD_NOT_IN_HAND);
    expect(h.errors[0]?.message).toBe('not-held');
    expect(h.dispatches).toEqual([]);
  });

  it('accepts a held card', async () => {
    const h = harness();
    await invoke(h, 'play_card', {
      type: 'play_card', cardId: 'card-1', target: { kind: 'none' },
    });
    expect(h.errors).toEqual([]);
    expect(h.dispatches).toHaveLength(1);
  });

  it('rejects a client with no player row instead of throwing', async () => {
    const h = harness();
    const ghost: HandlerClient = {
      sessionId: 'ghost',
      send(type, payload) {
        h.frames.push({ type, ...payload });
        h.errors.push(payload);
      },
    };
    h.room.state.currentTurnPlayerId = 'ghost'; // past the owner gate → card check
    await invoke(h, 'play_card', { type: 'play_card', cardId: 'card-1' }, ghost);
    expect(h.errors[0]?.code).toBe(ErrorCode.CARD_NOT_IN_HAND);
    expect(h.dispatches).toEqual([]);
  });

  it('rejects a board the client does not own', async () => {
    const h = harness();
    await invoke(h, 'eval_function', {
      type: 'eval_function', boardId: 'not-mine', variableValueCardId: 'vvc-1',
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_TARGET);
  });

  it('rejects a board that is present but inactive', async () => {
    const h = harness();
    h.p1.boards[0] = { boardId: 'board-1', isActive: false };
    await invoke(h, 'eval_function', {
      type: 'eval_function', boardId: 'board-1', variableValueCardId: 'vvc-1',
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_TARGET);
    expect(h.dispatches).toEqual([]);
  });

  it('rejects a board check for a client with no player row', async () => {
    const h = harness();
    const ghost: HandlerClient = {
      sessionId: 'ghost',
      send(type, payload) {
        h.frames.push({ type, ...payload });
        h.errors.push(payload);
      },
    };
    h.room.state.currentTurnPlayerId = 'ghost';
    await invoke(h, 'eval_function', {
      type: 'eval_function', boardId: 'board-1', variableValueCardId: 'vvc-1',
    }, ghost);
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_TARGET);
    expect(h.dispatches).toEqual([]);
  });

  it('finds a matching board among several (any live hit suffices)', async () => {
    const h = harness();
    h.p1.boards.push({ boardId: 'board-1b', isActive: true });
    await invoke(h, 'eval_function', {
      type: 'eval_function', boardId: 'board-1b', variableValueCardId: 'vvc-1',
    });
    expect(h.errors).toEqual([]);
    expect(h.dispatches).toHaveLength(1);
  });
});

describe('requireTarget', () => {
  it.each([
    { kind: 'none' },
    { kind: 'self' },
    { kind: 'self', id: 'p1' },
    { kind: 'opp', id: 'p2' },
    { kind: 'self_board', id: 'board-1' },
    { kind: 'opp_board', id: 'board-2' },
  ])('accepts a well-formed %j target and dispatches', async (target) => {
    const h = harness();
    await invoke(h, 'play_card', { type: 'play_card', cardId: 'card-1', target });
    expect(h.errors).toEqual([]);
    expect(h.dispatches).toHaveLength(1);
    expect(h.dispatches[0]?.payload.target).toEqual(target);
  });

  it.each([
    { target: { kind: 'none', id: 'p1' }, label: 'none with an id' },
    { target: { kind: 'self', id: 'p2' }, label: 'self naming the opponent' },
    { target: { kind: 'opp', id: 'p1' }, label: 'opp naming self' },
    { target: { kind: 'opp', id: 'ghost' }, label: 'opp naming nobody' },
    { target: { kind: 'self_board', id: 'board-2' }, label: 'self_board naming the opponent board' },
    { target: { kind: 'opp_board', id: 'board-1' }, label: 'opp_board naming the own board' },
    { target: { kind: 'opp_board', id: 'ghost-board' }, label: 'opp_board naming nothing' },
  ])('rejects an incoherent target: %s', async ({ target }) => {
    const h = harness();
    await invoke(h, 'play_card', { type: 'play_card', cardId: 'card-1', target });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_TARGET);
    expect(h.dispatches).toEqual([]);
  });

  it('names the failing target id in the error message', async () => {
    const h = harness();
    await invoke(h, 'play_card', {
      type: 'play_card', cardId: 'card-1', target: { kind: 'opp_board', id: 'ghost-board' },
    });
    expect(h.errors[0]?.message).toBe('ghost-board');
  });

  it('rejects an opp_board when the only opponent board is dead', async () => {
    const h = harness();
    h.p2.boards[0] = { boardId: 'board-2', isActive: false };
    await invoke(h, 'play_card', {
      type: 'play_card', cardId: 'card-1', target: { kind: 'opp_board', id: 'board-2' },
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_TARGET);
  });
});

describe('draw_cards handler', () => {
  it('dispatches a legal draw totaling two', async () => {
    const h = harness();
    h.room.state.phase = 'draw';
    await invoke(h, 'draw_cards', {
      type: 'draw_cards', deckChoices: [{ deck: 'fcc', count: 2 }],
    });
    expect(h.errors).toEqual([]);
    expect(h.dispatches).toHaveLength(1);
  });

  it('rejects a draw whose choices do not total two', async () => {
    const h = harness();
    h.room.state.phase = 'draw';
    await invoke(h, 'draw_cards', {
      type: 'draw_cards', deckChoices: [{ deck: 'fcc', count: 1 }],
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.dispatches).toEqual([]);
  });
});

describe('set_trap / play_defense card checks', () => {
  it('rejects set_trap with a card the client does not hold', async () => {
    const h = harness();
    await invoke(h, 'set_trap', { type: 'set_trap', cardId: 'not-held' });
    expect(h.errors[0]?.code).toBe(ErrorCode.CARD_NOT_IN_HAND);
    expect(h.dispatches).toEqual([]);
  });

  it('rejects force_eval with a card the client does not hold', async () => {
    const h = harness();
    await invoke(h, 'force_eval', { type: 'force_eval', variableValueCardId: 'not-held' });
    expect(h.errors[0]?.code).toBe(ErrorCode.CARD_NOT_IN_HAND);
    expect(h.dispatches).toEqual([]);
  });

  it('rejects play_defense with a card the client does not hold', async () => {
    const h = harness();
    h.room.state.phase = 'defense';
    await invoke(h, 'play_defense', {
      type: 'play_defense', cardId: 'not-held', targetTriggerId: 'trigger-1',
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.CARD_NOT_IN_HAND);
    expect(h.dispatches).toEqual([]);
  });

  it('rejects play_defense from the non-defender seat', async () => {
    const h = harness();
    h.room.state.phase = 'defense';
    h.room.state.pendingAttackTargetId = 'p2';
    await invoke(h, 'play_defense', {
      type: 'play_defense', cardId: 'defense-1', targetTriggerId: 'trigger-1',
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.NOT_YOUR_TURN);
    expect(h.dispatches).toEqual([]);
  });

  it('rejects play_defense against an unknown trigger', async () => {
    const h = harness();
    h.room.state.phase = 'defense';
    await invoke(h, 'play_defense', {
      type: 'play_defense', cardId: 'defense-1', targetTriggerId: 'other',
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_TARGET);
    expect(h.dispatches).toEqual([]);
  });
});

describe('play_defense guards', () => {
  it('rejects a second defense response once one was used', async () => {
    const h = harness();
    h.room.state.phase = 'defense';
    h.room.state.defenseResponseUsed = true;
    await invoke(h, 'play_defense', {
      type: 'play_defense', cardId: 'defense-1', targetTriggerId: 'trigger-1',
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.TOO_MANY_ACTIONS);
    expect(h.dispatches).toEqual([]);
  });

  it('rejects play_defense outside the defense phase', async () => {
    const h = harness();
    await invoke(h, 'play_defense', {
      type: 'play_defense', cardId: 'defense-1', targetTriggerId: 'trigger-1',
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.NOT_PHASE_NOT_DRAW);
  });

  it('an invalid play_defense payload stops at the boundary', async () => {
    const h = harness();
    h.room.state.phase = 'defense';
    await invoke(h, 'play_defense', { cardId: 7 });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.dispatches).toEqual([]);
  });
});

describe('per-intent validation order', () => {
  it('build_function in play still requires the turn owner', async () => {
    const h = harness();
    h.room.state.currentTurnPlayerId = 'p2';
    await invoke(h, 'build_function', {
      type: 'build_function', boardId: 'board-1', expression: 'x^2',
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.NOT_YOUR_TURN);
    expect(h.dispatches).toEqual([]);
  });

  it('build_function in construction still requires an owned board', async () => {
    const h = harness();
    h.room.state.phase = 'construction';
    await invoke(h, 'build_function', {
      type: 'build_function', boardId: 'not-mine', expression: 'x^2',
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_TARGET);
    expect(h.dispatches).toEqual([]);
  });

  it('an invalid build_function payload stops before board checks', async () => {
    const h = harness();
    h.room.state.phase = 'construction';
    await invoke(h, 'build_function', { expression: 'x^2' });
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.dispatches).toEqual([]);
  });

  it('an invalid draw_cards payload stops before the total check', async () => {
    const h = harness();
    h.room.state.phase = 'draw';
    await invoke(h, 'draw_cards', { deckChoices: 'nope' });
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.dispatches).toEqual([]);
  });

  it('an invalid set_trap payload stops before card checks', async () => {
    const h = harness();
    await invoke(h, 'set_trap', { cardId: 9 });
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.dispatches).toEqual([]);
  });

  it('an invalid eval_function payload stops before board checks', async () => {
    const h = harness();
    await invoke(h, 'eval_function', { boardId: 1 });
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.dispatches).toEqual([]);
  });

  it('an invalid force_eval payload stops before card checks', async () => {
    const h = harness();
    await invoke(h, 'force_eval', { variableValueCardId: 5 });
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.dispatches).toEqual([]);
  });

  it('eval_function emits exactly one error for a bad board (no card check after)', async () => {
    const h = harness();
    await invoke(h, 'eval_function', {
      type: 'eval_function', boardId: 'not-mine', variableValueCardId: 'not-held',
    });
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_TARGET);
  });

  it('a held force_eval card dispatches', async () => {
    const h = harness();
    await invoke(h, 'force_eval', { type: 'force_eval', variableValueCardId: 'vvc-1' });
    expect(h.errors).toEqual([]);
    expect(h.dispatches).toHaveLength(1);
  });
});

describe('end_turn defender-pass exception', () => {
  it('lets the pending defender end a live defense window', async () => {
    const h = harness();
    h.room.state.phase = 'defense';
    h.room.state.pendingAttackTargetId = 'p1'; // p1 IS the defender
    await invoke(h, 'end_turn', { type: 'end_turn' });
    expect(h.errors).toEqual([]);
    expect(h.dispatches).toEqual([{ intent: 'end_turn', payload: {} }]);
  });

  it('does not let a non-defender end the defense window', async () => {
    const h = harness();
    h.room.state.phase = 'defense';
    h.room.state.pendingAttackTargetId = 'p2';
    await invoke(h, 'end_turn', { type: 'end_turn' });
    expect(h.errors[0]?.code).toBe(ErrorCode.NOT_PHASE_NOT_DRAW);
    expect(h.dispatches).toEqual([]);
  });

  it('an invalid end_turn payload stops before the phase check', async () => {
    const h = harness();
    await invoke(h, 'end_turn', { type: 'nope' });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.dispatches).toEqual([]);
  });

  it('a non-owner end_turn in play is rejected, not dispatched', async () => {
    const h = harness();
    h.room.state.currentTurnPlayerId = 'p2';
    await invoke(h, 'end_turn', { type: 'end_turn' });
    expect(h.errors[0]?.code).toBe(ErrorCode.NOT_YOUR_TURN);
    expect(h.dispatches).toEqual([]);
  });

  it('end_turn in the draw phase is rejected, not dispatched', async () => {
    const h = harness();
    h.room.state.phase = 'draw';
    await invoke(h, 'end_turn', { type: 'end_turn' });
    expect(h.errors[0]?.code).toBe(ErrorCode.NOT_PHASE_NOT_DRAW);
    expect(h.dispatches).toEqual([]);
  });
});

describe('leave_room', () => {
  it('calls client.leave on a valid payload', async () => {
    const h = harness();
    let left = false;
    const client: HandlerClient = {
      sessionId: 'p1',
      send() { /* noop */ },
      leave() { left = true; },
    };
    await invoke(h, 'leave_room', { type: 'leave_room' }, client);
    expect(left).toBe(true);
  });

  it('does not leave on an invalid payload', async () => {
    const h = harness();
    let left = false;
    const client: HandlerClient = {
      sessionId: 'p1',
      send() { /* noop */ },
      leave() { left = true; },
    };
    await invoke(h, 'leave_room', { type: 'nope' }, client);
    expect(left).toBe(false);
  });
});
