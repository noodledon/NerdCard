import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../../shared/ErrorCode.js';
import { registerHandlers, type HandlerClient, type HandlerRoom } from '../../rooms/handlers.js';

/**
 * Mutation pins — not the place for new behavioral tests.
 *
 * Phase 6 deleted the Colyseus preflight (requirePhase / requireTurnOwner /
 * requireCard / requireTarget / drawChoiceTotal). What remains is the Zod
 * boundary and the "always forward" rule. A mutant that rejects a
 * schema-valid frame before dispatchIntent is a second authority again.
 *
 * Put new game rules in defense-window, draw-deadline, stalling-force-eval,
 * or command-semantics. Put new handler behavior in handlers.test.ts.
 */

interface SentFrame { type: string; code: ErrorCode; message: string }

function harness() {
  const frames: SentFrame[] = [];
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
    send(type, payload) {
      frames.push({ type, ...payload });
      errors.push(payload);
    },
  };
  registerHandlers(room, (type, handler) => handlers.set(type, handler));
  return { client, dispatches, errors, frames, handlers };
}

async function invoke(
  h: ReturnType<typeof harness>,
  type: string,
  payload: unknown,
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
    expect(h.dispatches).toEqual([]);
  });

  it('reports every failing field path, joined', async () => {
    const h = harness();
    await invoke(h, 'play_card', { cardId: 4 });
    expect(h.errors[0]?.message).toBe('type; cardId');
  });

  it('falls back to a generic message when the issue has no path', async () => {
    const h = harness();
    await invoke(h, 'play_card', 'not-an-object');
    expect(h.errors[0]?.message).toBe('invalid payload');
  });

  it('joins nested issue paths with dots', async () => {
    const h = harness();
    await invoke(h, 'play_card', {
      type: 'play_card', cardId: 'card-1', target: { kind: 'bogus-kind' },
    });
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(h.errors[0]?.message).toBe('target.kind');
  });
});

describe('no second authority', () => {
  it('forwards play_card, a short draw, and an unknown defense trigger', async () => {
    const h = harness();
    await invoke(h, 'play_card', { type: 'play_card', cardId: 'missing' });
    await invoke(h, 'draw_cards', { type: 'draw_cards', deckChoices: [{ deck: 'fcc', count: 1 }] });
    await invoke(h, 'play_defense', {
      type: 'play_defense', cardId: 'nope', targetTriggerId: 'unknown-trigger',
    });
    await invoke(h, 'end_turn', { type: 'end_turn' });
    expect(h.errors).toEqual([]);
    expect(h.dispatches.map((row) => row.intent)).toEqual([
      'play_card', 'draw_cards', 'play_defense', 'end_turn',
    ]);
  });

  it('does not leave on an invalid leave_room payload', async () => {
    const h = harness();
    let left = false;
    const client: HandlerClient = {
      sessionId: 'p1',
      send(type, payload) {
        h.frames.push({ type, ...payload });
        h.errors.push(payload);
      },
      leave() { left = true; },
    };
    await invoke(h, 'leave_room', { type: 'nope' }, client);
    expect(left).toBe(false);
    expect(h.errors[0]?.code).toBe(ErrorCode.INVALID_PAYLOAD);
  });
});
