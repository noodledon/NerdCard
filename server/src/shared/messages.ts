import { z } from 'zod';
import { type TargetRules } from './types.js';

export type TargetKind = TargetRules['scope'];

export const BuildFunctionSchema = z.object({
  type: z.literal('build_function'),
  boardId: z.string().min(1).max(100),
  expression: z.string().min(1).max(500),
  // variableIds/numberCardIds were removed in wave-9 T5: the variable-card
  // construction economy was never built, so the fields were dead weight.
  // Zod strips unknown keys, so a legacy client still sending them parses fine.
});

export const PlayCardSchema = z.object({
  type: z.literal('play_card'),
  cardId: z.string(),
  target: z
    .object({
      kind: z.enum(['self', 'opp', 'self_board', 'opp_board', 'none']),
      id: z.string().optional(),
    })
    .default({ kind: 'none' }),
  // Singular bound factor (schema.boundFactor) — only [0] is ever read, so
  // cap the array rather than silently drop extras.
  numberFactorCardIds: z.array(z.string()).max(1).optional(),
  // Optional symbol: composition substitutes it in the outer board; Anti-Flux,
  // Bounded Flux, Limit Break, and Differentiation use it as the variable of
  // the calculus op. Empty/omitted → server fallback (first distinct symbol).
  // secondaryBoardId is composition (and linear-system b) only.
  variable: z.string().optional(),
  secondaryBoardId: z.string().optional(),
  // Add Board: the space to grant (vector, matrix, trig, ...). Optional —
  // the server auto-picks an unused legal domain when omitted.
  domain: z.string().min(1).max(32).optional(),
  // Add Term: the summand to append. Optional — the server falls back to
  // the card's catalog costExpression (`x`) when omitted or blank.
  term: z.string().max(500).optional(),
  // Differentiation (§7.1): optional 0-based top-level term. Omitted keeps
  // today's whole-function derivative. `term` is already Add Term's summand.
  termIndex: z.number().int().optional(),
  // Bounded Flux: two distinct number cards still in hand. They are never
  // spent — the command re-validates presence, deck, and value.
  lowerCardId: z.string().optional(),
  upperCardId: z.string().optional(),
  // Limit Break (§7.1): the specified approach point. `0` is first-class and
  // needs no card (the number deck has none). A number/anchor in hand may be
  // named via approachCardId instead; that card is never spent.
  approach: z.union([z.number().finite(), z.string().min(1).max(64)]).optional(),
  approachCardId: z.string().min(1).optional(),
});

export const DrawCardsDeckChoiceSchema = z.object({
  deck: z.enum(['fcc', 'number', 'action']),
  count: z.number().int().min(1).max(2),
});

export const DrawCardsSchema = z.object({
  type: z.literal('draw_cards'),
  deckChoices: z.array(DrawCardsDeckChoiceSchema).min(1).max(2),
});

export const SetTrapSchema = z.object({
  type: z.literal('set_trap'),
  cardId: z.string(),
  // Optional: the server derives trap behavior from the card's catalog entry
  // (effectParams.trigger), so a client-supplied value is never authoritative.
  trigger: z.enum(['on_attack', 'on_eval', 'on_force_eval']).optional(),
});

export const PlayDefenseSchema = z.object({
  type: z.literal('play_defense'),
  cardId: z.string(),
  targetTriggerId: z.string(),
});

export const EvalFunctionSchema = z.object({
  type: z.literal('eval_function'),
  boardId: z.string(),
  variableValueCardId: z.string(),
});

export const ForceEvalSchema = z.object({
  type: z.literal('force_eval'),
  variableValueCardId: z.string(),
});

export const EndTurnSchema = z.object({
  type: z.literal('end_turn'),
});

export const LeaveRoomSchema = z.object({
  type: z.literal('leave_room'),
});

// Room-lifecycle intent handled at the transport layer (JSON bridge), not by
// NerdiClashGame.dispatchIntent — a finished game resets only when both
// seated players vote for it.
export const RematchSchema = z.object({
  type: z.literal('rematch'),
});

// Lobby-level directory pull, answered by the JSON bridge before the join
// gate — any connected socket may ask, seated or not.
export const ListRoomsSchema = z.object({
  type: z.literal('list_rooms'),
});

/**
 * Stable per-install identity — carried on `join_room` and `get_stats`,
 * both handled at the transport layer (they never enter the ClientMessage
 * union). Godot persists one in user://identity.cfg on first launch and
 * sends it on every join so match stats key on it instead of the mutable,
 * unauthenticated displayName. Loose on purpose: any non-empty ≤64-char
 * string qualifies — the server treats it as an opaque stats key, never a
 * credential (seat ownership still requires the reconnectToken).
 */
export const IdentitySchema = z.string().min(1).max(64);

export const ClientMessage = z.discriminatedUnion('type', [
  BuildFunctionSchema,
  PlayCardSchema,
  DrawCardsSchema,
  SetTrapSchema,
  PlayDefenseSchema,
  EvalFunctionSchema,
  ForceEvalSchema,
  EndTurnSchema,
  LeaveRoomSchema,
  RematchSchema,
  ListRoomsSchema,
]);

export type ClientMessage = z.infer<typeof ClientMessage>;

// Server→client frames are emitted as literals on both transports — the
// dedicated `game_over` frame's winReason enum lives in NerdiClashGame's
// event details; no outbound Zod schemas are maintained here (wave-21
// audit: the ServerMessage cluster was zero-referenced and is removed).
export function parseClientMessage(
  raw: unknown,
): { ok: true; message: ClientMessage } | { ok: false; error: z.ZodError } {
  const result = ClientMessage.safeParse(raw);
  if (result.success) {
    return { ok: true, message: result.data };
  }
  return { ok: false, error: result.error };
}
