import type { CommandIntent } from '../commands/CommandDispatcher.js';
import type { CommandResult } from '../commands/base.js';
import { catalogEffectParams } from '../data/load-catalog.js';
import {
  ADD_BOARD_DOMAIN_PREFERENCE,
  parseGrantDomains,
  pickAddBoardDomain,
} from '../logic/boards.js';
import type { ModeProfile } from '../logic/modes.js';
import type { GameRoomState } from '../state/schema.js';

/** play_card cardTypes that toCommandIntent already routes to a command. */
const ROUTED_PLAY_CARD_TYPES = new Set([
  'addTerm', 'derivative', 'offensive', 'martialTheorem', 'trap',
  'artifactTheorem', 'forceEval', 'addBoard', 'composition', 'integral', 'definiteIntegral', 'limit',
  'continuity',
  'integrable',
  'modular', 'ntTheorem', 'vector', 'matrix', 'transform', 'eigenvalue', 'inverse', 'rank', 'linearSystem',
]);

/**
 * Clearer failure reason when play_card references a card with no routed
 * command. Every unrouted catalog card is a non-playable resource, not an
 * unimplemented one — each gets a reason that says how it IS used.
 * 'card effect not implemented in v1' is deliberately gone (unreachable).
 */
export function unroutedPlayCardReason(
  state: GameRoomState,
  sessionId: string,
  payload: Record<string, unknown>,
): string | undefined {
  const cardId = typeof payload.cardId === 'string' ? payload.cardId : undefined;
  const player = cardId ? state.players.get(sessionId) : undefined;
  const card = player ? [...player.hand].find((candidate) => candidate?.id === cardId) : undefined;
  if (!card || ROUTED_PLAY_CARD_TYPES.has(card.cardType)) return undefined;
  if (card.cardType === 'prime' || card.subtype === 'Irrational') {
    return 'number cards only take effect as bound factors — attach via numberFactorCardIds on an offensive play';
  }
  if (card.cardType === 'eval') {
    if (card.subtype === 'Anchor') {
      return 'Anchors are spent by the eval_function/force_eval intent, not played';
    }
    return 'the Evaluate card is spent automatically by the eval_function intent';
  }
  if (card.cardType === 'shield') {
    return 'shield cards are reactive — use play_defense during the defense phase';
  }
  return `card type '${card.cardType}' is a resource — it is never played directly`;
}

/** Differentiation §7.1 — optional 0-based term from the play_card payload. */
function derivativeTermIndex(payload: Record<string, unknown>): { termIndex?: unknown } {
  if (!Object.prototype.hasOwnProperty.call(payload, 'termIndex')) return {};
  return { termIndex: payload.termIndex };
}

/** Limit Break §7.1 — specified approach point from the play_card payload. */
function limitApproachFields(payload: Record<string, unknown>): {
  approach?: number | string;
  approachCardId?: string;
} {
  const approachCardId = typeof payload.approachCardId === 'string' && payload.approachCardId !== ''
    ? payload.approachCardId
    : undefined;
  let approach: number | string | undefined;
  if (typeof payload.approach === 'number' && Number.isFinite(payload.approach)) {
    approach = payload.approach;
  } else if (typeof payload.approach === 'string' && payload.approach.trim() !== '') {
    approach = payload.approach.trim();
  }
  return { approach, approachCardId };
}

/** Owner of a boardId across all players, or undefined when no board matches. */
export function boardOwnerId(state: GameRoomState, boardId: string): string | undefined {
  for (const [id, candidate] of state.players.entries()) {
    if ([...candidate.boards].some((board) => board?.boardId === boardId)) return id;
  }
  return undefined;
}

/**
 * Route a wire intent to a command. Returns a CommandResult instead of a
 * CommandIntent when the route itself rejects (e.g. a self-targeting
 * play_card); undefined means the intent has no route at all.
 */
export function toCommandIntent(
  state: GameRoomState,
  profile: ModeProfile,
  playerId: string,
  intent: string,
  payload: Record<string, unknown>,
): CommandIntent | CommandResult | undefined {
  switch (intent) {
    case 'build_function':
      return { intent: 'build-function', payload: { playerId, boardId: String(payload.boardId), expression: String(payload.expression) } };
    case 'set_trap':
      return { intent: 'trap', payload: { playerId, trapCardId: String(payload.cardId) } };
    case 'play_defense':
      return { intent: 'play-defense', payload: { playerId, cardId: String(payload.cardId), targetTriggerId: String(payload.targetTriggerId) } };
    case 'eval_function': {
      const player = state.players.get(playerId);
      const boardId = String(payload.boardId);
      const boardIndex = player ? [...player.boards].findIndex((board) => board?.boardId === boardId) : -1;
      return boardIndex >= 0 ? { intent: 'eval', payload: { playerId, boardIndex, vvcCardId: String(payload.variableValueCardId) } } : undefined;
    }
    case 'force_eval': {
      const player = state.players.get(playerId);
      const forceCard = player ? [...player.hand].find((card) => card?.cardType === 'forceEval' || card?.subtype === 'Force Evaluation') : undefined;
      if (!forceCard) return undefined;
      // vvcCardId is consumed by ForceEvalCommand; built via a named const so
      // the extra field survives structural typing whether or not the payload
      // interface declares it yet.
      const forcePayload = { playerId, cardId: forceCard.id, vvcCardId: String(payload.variableValueCardId ?? '') };
      return { intent: 'force-eval', payload: forcePayload };
    }
    case 'play_card': {
      // The JSON bridge receives untrusted JSON directly. Keep this guard even
      // though the bridge validates with Zod so no future transport can crash
      // the authoritative game loop by omitting target.
      if (typeof payload.target !== 'object' || payload.target === null || Array.isArray(payload.target)) {
        return undefined;
      }
      const target = payload.target as { kind?: unknown; id?: unknown };
      if (typeof target.kind !== 'string') return undefined;

      const cardId = typeof payload.cardId === 'string' ? payload.cardId : undefined;
      if (!cardId) return undefined;
      const player = state.players.get(playerId);
      if (!player) return undefined;
      const card = [...player.hand].find((candidate) => candidate?.id === cardId);
      // A card the player does not hold is a CARD_NOT_IN_HAND rejection,
      // not a routing miss. Handlers do not check the hand first.
      if (!card) return { ok: false, reason: `card ${cardId} is not in player's hand` };

      const targetId = typeof target.id === 'string' ? target.id : undefined;
      // 'opp' must name an opponent and 'opp_board' a board an opponent owns —
      // naming yourself or your own board is self-targeting spelled differently.
      if (target.kind === 'opp' && targetId === playerId) {
        return { ok: false, reason: 'cannot target self' };
      }
      if (target.kind === 'opp_board' && targetId && boardOwnerId(state, targetId) === playerId) {
        return { ok: false, reason: 'cannot target self' };
      }
      const rawNumberFactors = payload.numberFactorCardIds;
      const numberCardId = Array.isArray(rawNumberFactors) && typeof rawNumberFactors[0] === 'string'
        ? rawNumberFactors[0]
        : undefined;
      const boardId = target.kind === 'self_board' ? targetId : undefined;
      const attackPayload = {
        playerId,
        cardId,
        targetPlayerId: target.kind === 'opp' ? targetId : undefined,
        targetBoardId: target.kind === 'opp_board' ? targetId : undefined,
        numberCardId,
      };

      switch (card.cardType) {
        case 'addTerm': {
          // Catalog costExpression is the default term (`x`). A play_card
          // `term` pick lets the card add a chosen summand (§6.1 example:
          // x^2 → x^2 + 2*x) while the command still re-validates domain.
          const chosen = typeof payload.term === 'string' ? payload.term.trim() : '';
          return {
            intent: 'add-term',
            payload: { playerId, cardId, boardId, term: chosen || card.expressionPayload || 'x' },
          };
        }
        case 'derivative': {
          // §10.2: forward the attacker's `variable` pick — the wire field
          // existed but was never routed, so v1 always took the first var.
          const variable = typeof payload.variable === 'string' && payload.variable !== ''
            ? payload.variable
            : undefined;
          const termFields = derivativeTermIndex(payload);
          // Doc §3.2 mode overlay: opp_board scope only where the profile
          // grants it — target resolution mirrors ntTheorem/eigenvalue.
          if (target.kind === 'opp_board' && profile.offensiveTargeting.derivative === 'opp_board') {
            return {
              intent: 'derivative',
              payload: {
                playerId,
                cardId,
                targetPlayerId: attackPayload.targetPlayerId,
                targetBoardId: attackPayload.targetBoardId,
                variable,
                ...termFields,
              },
            };
          }
          return { intent: 'derivative', payload: { playerId, cardId, boardId, variable, ...termFields } };
        }
        case 'offensive':
          return { intent: 'attack-hp', payload: attackPayload };
        case 'martialTheorem':
          // Damage comes from the catalog join inside AttackHpCommand
          // (effectParams.damage ×10) — no hardcode here.
          return { intent: 'theorem-martial', payload: attackPayload };
        case 'trap':
          return { intent: 'trap', payload: { playerId, trapCardId: cardId } };
        case 'artifactTheorem':
          return { intent: 'theorem-artifact', payload: { playerId, cardId } };
        case 'forceEval':
          // play_card carries no VVC — the dedicated force_eval intent does.
          // Empty vvcCardId fails in ForceEvalCommand with the proper reason.
          return { intent: 'force-eval', payload: { playerId, cardId, vvcCardId: '' } };
        case 'addBoard': {
          const requested = typeof payload.domain === 'string' && payload.domain !== ''
            ? payload.domain
            : undefined;
          const existing = [...player.boards]
            .filter((board): board is NonNullable<typeof board> => board !== undefined)
            .map((board) => board.domain);
          const picked = pickAddBoardDomain(
            existing,
            requested,
            parseGrantDomains(catalogEffectParams(cardId)) ?? ADD_BOARD_DOMAIN_PREFERENCE,
          );
          if (!picked.ok) return picked;
          const nextBoardId = `${playerId}_board_${player.boards.length + 1}`;
          return {
            intent: 'add-board',
            payload: {
              playerId,
              cardId,
              boardId: nextBoardId,
              expression: '',
              domain: picked.domain,
            },
          };
        }
        case 'composition': {
          const outerBoardId = boardId ?? [...player.boards][0]?.boardId;
          // The client may name the inner board via secondaryBoardId; the
          // documented v1 fallback auto-picks the first board that isn't the
          // outer. `variable` rides through to CompositionCommand, which
          // defaults it to the outer board's sole distinct variable.
          const secondaryBoardId = typeof payload.secondaryBoardId === 'string' && payload.secondaryBoardId !== ''
            ? payload.secondaryBoardId
            : undefined;
          const innerBoardId = secondaryBoardId
            ?? [...player.boards].find((board) => board?.boardId !== outerBoardId)?.boardId;
          if (!outerBoardId || !innerBoardId) return undefined;
          const variable = typeof payload.variable === 'string' && payload.variable !== ''
            ? payload.variable
            : undefined;
          return { intent: 'composition', payload: { playerId, cardId, outerBoardId, innerBoardId, variable } };
        }
        case 'integral': {
          // §7.1 recursive integration wrt one or several variables — same
          // optional `variable` pick as Bounded Flux / Limit Break. Omitted
          // keeps the command's first-symbol fallback.
          const variable = typeof payload.variable === 'string' && payload.variable !== ''
            ? payload.variable
            : undefined;
          return { intent: 'integral', payload: { playerId, cardId, boardId, variable } };
        }
        case 'definiteIntegral': {
          const variable = typeof payload.variable === 'string' && payload.variable !== ''
            ? payload.variable
            : undefined;
          return {
            intent: 'definite-integral',
            payload: {
              playerId,
              cardId,
              boardId,
              lowerCardId: typeof payload.lowerCardId === 'string' ? payload.lowerCardId : undefined,
              upperCardId: typeof payload.upperCardId === 'string' ? payload.upperCardId : undefined,
              variable,
            },
          };
        }
        case 'integrable': {
          const ownerId = target.kind === 'opp_board' && targetId
            ? boardOwnerId(state, targetId)
            : attackPayload.targetPlayerId;
          return {
            intent: 'integrable',
            payload: {
              playerId,
              cardId,
              targetPlayerId: ownerId && ownerId !== playerId ? ownerId : attackPayload.targetPlayerId,
              targetBoardId: attackPayload.targetBoardId,
            },
          };
        }
        case 'limit': {
          const variable = typeof payload.variable === 'string' && payload.variable !== ''
            ? payload.variable
            : undefined;
          const approachFields = limitApproachFields(payload);
          if (target.kind === 'opp_board' && profile.offensiveTargeting.limit === 'opp_board') {
            return {
              intent: 'limit',
              payload: {
                playerId,
                cardId,
                targetPlayerId: attackPayload.targetPlayerId,
                targetBoardId: attackPayload.targetBoardId,
                variable,
                ...approachFields,
              },
            };
          }
          return { intent: 'limit', payload: { playerId, cardId, boardId, variable, ...approachFields } };
        }
        case 'continuity': {
          const namedBoardId = target.kind === 'self_board' || target.kind === 'opp_board'
            ? targetId
            : boardId;
          return {
            intent: 'continuity',
            payload: { playerId, cardId, boardId: namedBoardId },
          };
        }
        case 'modular': {
          const modulus = catalogEffectParams(cardId)?.modulus;
          if (typeof modulus !== 'number' || !Number.isInteger(modulus) || modulus <= 0) {
            return { ok: false, reason: 'modular modulus unavailable' };
          }
          return { intent: 'modular', payload: { playerId, cardId, boardId, modulus } };
        }
        case 'ntTheorem': {
          const theorem = catalogEffectParams(cardId)?.theorem;
          if (typeof theorem !== 'string' || theorem === '') {
            return { ok: false, reason: 'nt theorem unavailable' };
          }
          return {
            intent: 'nt-theorem',
            payload: {
              playerId,
              cardId,
              targetPlayerId: attackPayload.targetPlayerId,
              targetBoardId: attackPayload.targetBoardId,
              theorem,
            },
          };
        }
        case 'vector': {
          const params = catalogEffectParams(cardId);
          const values = params?.values;
          const dim = params?.dim;
          if (
            !Array.isArray(values) || values.length === 0
            || !values.every((value) => typeof value === 'number' && Number.isFinite(value))
            || typeof dim !== 'number' || !Number.isInteger(dim) || dim <= 0
          ) {
            return { ok: false, reason: 'vector params unavailable' };
          }
          return {
            intent: 'vector',
            payload: {
              playerId,
              cardId,
              boardId: `${playerId}_board_${player.boards.length + 1}`,
              expression: `[${values.join(', ')}]`,
              dimension: dim,
            },
          };
        }
        case 'matrix': {
          const expression = catalogEffectParams(cardId)?.expr;
          if (typeof expression !== 'string' || expression === '') {
            return { ok: false, reason: 'matrix expression unavailable' };
          }
          return {
            intent: 'matrix',
            payload: {
              playerId,
              cardId,
              boardId: `${playerId}_board_${player.boards.length + 1}`,
              expression,
            },
          };
        }
        case 'transform': {
          const kind = catalogEffectParams(cardId)?.kind;
          if (typeof kind !== 'string' || kind === '') {
            return { ok: false, reason: 'transform kind unavailable' };
          }
          // lup keeps the historical self_board-only boardId. Named §7.3
          // kinds also receive opp_board ids so TransformCommand can reject
          // opponent targeting without spend.
          const namedBoardId = target.kind === 'self_board' || target.kind === 'opp_board'
            ? targetId
            : boardId;
          return {
            intent: 'transform',
            payload: { playerId, cardId, boardId: kind === 'lup' ? boardId : namedBoardId, kind },
          };
        }
        case 'eigenvalue':
          return {
            intent: 'eigenvalue',
            payload: {
              playerId,
              cardId,
              targetPlayerId: attackPayload.targetPlayerId,
              targetBoardId: attackPayload.targetBoardId,
            },
          };
        case 'inverse': {
          const ownerId = target.kind === 'self_board'
            ? playerId
            : target.kind === 'opp_board' && targetId
              ? boardOwnerId(state, targetId)
              : attackPayload.targetPlayerId;
          return {
            intent: 'inverse',
            payload: {
              playerId,
              cardId,
              targetPlayerId: ownerId,
              targetBoardId: targetId,
            },
          };
        }
        case 'rank': {
          const ownerId = target.kind === 'self_board'
            ? playerId
            : target.kind === 'opp_board' && targetId
              ? boardOwnerId(state, targetId)
              : attackPayload.targetPlayerId;
          return {
            intent: 'rank',
            payload: {
              playerId,
              cardId,
              targetPlayerId: ownerId,
              targetBoardId: targetId,
            },
          };
        }
        case 'linearSystem': {
          const ownerId = target.kind === 'self_board'
            ? playerId
            : target.kind === 'opp_board' && targetId
              ? boardOwnerId(state, targetId)
              : attackPayload.targetPlayerId;
          const secondaryBoardId = typeof payload.secondaryBoardId === 'string' && payload.secondaryBoardId !== ''
            ? payload.secondaryBoardId
            : undefined;
          return {
            intent: 'linear-system',
            payload: {
              playerId,
              cardId,
              targetPlayerId: ownerId,
              targetBoardId: targetId,
              secondaryBoardId,
            },
          };
        }
        default:
          return undefined;
      }
    }
    default:
      return undefined;
  }
}
