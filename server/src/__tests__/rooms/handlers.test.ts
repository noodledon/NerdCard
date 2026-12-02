import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../../shared/ErrorCode.js';
import { registerHandlers, type HandlerClient, type HandlerRoom } from '../../rooms/handlers.js';

/**
 * Colyseus shell only. A schema-valid frame is forwarded even when the
 * mock room looks like the wrong phase, the wrong seat, or a bad target.
 * Those rejections belong to NerdiClashGame.dispatchIntent.
 */

function harness() {
  const errors: Array<{ code: ErrorCode; message: string }> = [];
  const dispatches: Array<{ intent: string; payload: Record<string, unknown> }> = [];
  const handlers = new Map<string, (client: HandlerClient, payload: unknown) => Promise<void>>();
  const room: HandlerRoom = {
    async dispatchIntent(_client, intent, payload) {
      dispatches.push({ intent, payload });
    },
    async requestEndTurn() {
      dispatches.push({ intent: 'end_turn', payload: {} });
    },
  };
  const client: HandlerClient = {
    sessionId: 'p1',
    send(_type, payload) {
      errors.push(payload);
    },
  };
  registerHandlers(room, (type, handler) => handlers.set(type, handler));
  return { client, dispatches, errors, handlers, room };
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

describe('room message handlers', () => {
  it('registers all nine canonical messages', () => {
    expect([...harness().handlers.keys()]).toEqual([
      'build_function', 'play_card', 'draw_cards', 'set_trap', 'play_defense',
      'eval_function', 'force_eval', 'end_turn', 'leave_room',
    ]);
  });

  it('rejects invalid payloads before dispatch', async () => {
    const h = harness();
    await invoke(h, 'play_card', { cardId: 4 });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.dispatches).toEqual([]);
  });

  it('forwards a schema-valid play_card without consulting phase or seat', async () => {
    const h = harness();
    await invoke(h, 'play_card', { type: 'play_card', cardId: 'not-in-hand' });
    expect(h.errors).toEqual([]);
    expect(h.dispatches).toEqual([{
      intent: 'play_card',
      payload: { type: 'play_card', cardId: 'not-in-hand', target: { kind: 'none' } },
    }]);
  });

  it('forwards a draw whose choices do not total two — the game enforces exact-2', async () => {
    const h = harness();
    await invoke(h, 'draw_cards', {
      type: 'draw_cards', deckChoices: [{ deck: 'fcc', count: 1 }],
    });
    expect(h.errors).toEqual([]);
    expect(h.dispatches).toHaveLength(1);
    expect(h.dispatches[0]?.intent).toBe('draw_cards');
  });

  it('forwards a target the handler cannot see — the game resolves it', async () => {
    const h = harness();
    await invoke(h, 'play_card', {
      type: 'play_card',
      cardId: 'card-1',
      target: { kind: 'opp_board', id: 'destroyed-board' },
    });
    expect(h.errors).toEqual([]);
    expect(h.dispatches[0]?.payload.target).toEqual({ kind: 'opp_board', id: 'destroyed-board' });
  });

  it('strips legacy construction fields and forwards either seat', async () => {
    const h = harness();
    const p2: HandlerClient = {
      sessionId: 'p2',
      send(_type, payload) { h.errors.push(payload); },
    };
    await invoke(h, 'build_function', {
      type: 'build_function', boardId: 'board-2', expression: 'x^2', variableIds: [], numberCardIds: [],
    }, p2);
    expect(h.errors).toEqual([]);
    expect(h.dispatches).toEqual([{
      intent: 'build_function',
      payload: { type: 'build_function', boardId: 'board-2', expression: 'x^2' },
    }]);
  });

  it('forwards every canonical gameplay intent after Zod, including defense and end_turn', async () => {
    const h = harness();
    await invoke(h, 'build_function', { type: 'build_function', boardId: 'board-1', expression: 'x^2' });
    await invoke(h, 'play_card', { type: 'play_card', cardId: 'card-1', target: { kind: 'none' } });
    await invoke(h, 'draw_cards', {
      type: 'draw_cards', deckChoices: [{ deck: 'fcc', count: 1 }, { deck: 'action', count: 1 }],
    });
    await invoke(h, 'set_trap', { type: 'set_trap', cardId: 'card-1', trigger: 'on_attack' });
    await invoke(h, 'eval_function', {
      type: 'eval_function', boardId: 'board-1', variableValueCardId: 'vvc-1',
    });
    await invoke(h, 'force_eval', { type: 'force_eval', variableValueCardId: 'vvc-1' });
    await invoke(h, 'end_turn', { type: 'end_turn' });
    await invoke(h, 'play_defense', {
      type: 'play_defense', cardId: 'defense-1', targetTriggerId: 'unknown-trigger',
    });

    expect(h.errors).toEqual([]);
    expect(h.dispatches.map(({ intent }) => intent)).toEqual([
      'build_function', 'play_card', 'draw_cards', 'set_trap', 'eval_function',
      'force_eval', 'end_turn', 'play_defense',
    ]);
  });

  it('calls leave only after a valid leave_room payload', async () => {
    const h = harness();
    let left = false;
    const client: HandlerClient = {
      sessionId: 'p1',
      send(_type, payload) { h.errors.push(payload); },
      leave() { left = true; },
    };
    await invoke(h, 'leave_room', { type: 'nope' }, client);
    expect(left).toBe(false);
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);

    await invoke(h, 'leave_room', { type: 'leave_room' }, client);
    expect(left).toBe(true);
    expect(h.dispatches).toEqual([]);
  });
});
