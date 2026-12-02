import type { z } from 'zod';
import {
  BuildFunctionSchema,
  DrawCardsSchema,
  EndTurnSchema,
  EvalFunctionSchema,
  ForceEvalSchema,
  LeaveRoomSchema,
  PlayCardSchema,
  PlayDefenseSchema,
  SetTrapSchema,
} from '../shared/messages.js';
import { ErrorCode } from '../shared/ErrorCode.js';

/**
 * Colyseus :2567 message shell. Dev/parity transport, not the product —
 * do not add lobby, rematch, or stats here.
 *
 * The only check in this file is Zod. Phase, turn, card, target, and the
 * exact-2 draw rule live in NerdiClashGame.dispatchIntent, which the JSON
 * bridge calls directly. A second preflight here is how the two transports
 * drift.
 */

export interface HandlerClient {
  sessionId: string;
  send(type: 'error', payload: { code: ErrorCode; message: string }): void;
  leave?(code?: number): void;
}

export interface HandlerRoom {
  dispatchIntent(client: HandlerClient, intent: string, payload: Record<string, unknown>): Promise<void>;
  requestEndTurn(client: HandlerClient): Promise<void>;
}

type PayloadSchema = z.ZodType<Record<string, unknown>>;

function sendError(client: HandlerClient, code: ErrorCode, message: string): void {
  client.send('error', { code, message });
}

function parsePayload(
  client: HandlerClient,
  schema: PayloadSchema,
  raw: unknown,
): Record<string, unknown> | undefined {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const path = result.error.issues.map((issue) => issue.path.join('.')).join('; ');
  sendError(client, ErrorCode.INVALID_PAYLOAD, path || 'invalid payload');
  return undefined;
}

export function registerHandlers(
  room: HandlerRoom,
  onMessage: (type: string, handler: (client: HandlerClient, payload: unknown) => Promise<void>) => void,
): void {
  const forward = (intent: string, schema: PayloadSchema): void => {
    onMessage(intent, async (client, raw) => {
      const payload = parsePayload(client, schema, raw);
      if (!payload) return;
      await room.dispatchIntent(client, intent, payload);
    });
  };

  forward('build_function', BuildFunctionSchema);
  forward('play_card', PlayCardSchema);
  forward('draw_cards', DrawCardsSchema);
  forward('set_trap', SetTrapSchema);
  forward('play_defense', PlayDefenseSchema);
  forward('eval_function', EvalFunctionSchema);
  forward('force_eval', ForceEvalSchema);

  onMessage('end_turn', async (client, raw) => {
    const payload = parsePayload(client, EndTurnSchema, raw);
    if (!payload) return;
    // Defender-pass vs turn-owner is requestEndTurn's decision, not this file's.
    await room.requestEndTurn(client);
  });

  onMessage('leave_room', async (client, raw) => {
    const payload = parsePayload(client, LeaveRoomSchema, raw);
    if (!payload) return;
    client.leave?.();
  });
}
