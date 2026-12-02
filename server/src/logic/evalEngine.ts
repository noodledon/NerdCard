import { computeEligibleComplexity } from '../math/complexity.js';
import { listVariables } from '../math/counters.js';
import { parseExpression } from '../math/expressions.js';

export const DOMINATE_EPSILON = 1e-9;

export interface EvalInput {
  expression: string;
}

export interface EvalResult {
  value: number;
  complexity: number;
  hpGain10: number;
  undefined: boolean;
  reason?: string;
}

export interface ForceEvalBoard {
  destroyed?: boolean;
  isActive?: boolean;
}

export interface ForceEvalPlayer {
  id: string;
  hp10: number;
  lastForceValue: number;
  boards?: ForceEvalBoard[];
}

export interface ForceEvalState {
  players: Iterable<ForceEvalPlayer>;
  consecutive_no_eval_turns?: number;
  global_no_eval_turns?: number;
}

export interface ForceEvalOptions {
  nominatorId: string;
}

export interface ForceEvalResult {
  winner?: string;
  draw?: boolean;
  nominatorBoardDestroyed: boolean;
  redistributions: Array<{ from: string; to: string; hp10Transferred: number }>;
}

/**
 * A Variable Value Card supplies one value for every distinct variable in the
 * expression. For example, VVC=2 evaluates x^2 + y using { x: 2, y: 2 }.
 */
export function evaluate(
  player: EvalInput,
  _boardIndex: number,
  vvcValue: number,
): EvalResult {
  try {
    const node = parseExpression(player.expression);
    const scope: Record<string, number> = {};
    for (const variable of listVariables(node)) scope[variable] = vvcValue;

    const evaluated = node.compile().evaluate(scope);
    if (typeof evaluated !== 'number' || !Number.isFinite(evaluated)) {
      return {
        value: Number.NaN,
        complexity: 0,
        hpGain10: 0,
        undefined: true,
        reason: 'evaluation is not a finite real number',
      };
    }

    const complexity = computeEligibleComplexity(node);
    return {
      value: evaluated,
      complexity,
      hpGain10: Math.floor((evaluated * complexity) / 10) * 10,
      undefined: false,
    };
  } catch (error) {
    return {
      value: Number.NaN,
      complexity: 0,
      hpGain10: 0,
      undefined: true,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Split `amount` as evenly as possible across `ids`, giving leftover units to
 * the earliest ids so the distribution is deterministic and lossless.
 */
export function splitEvenly(amount: number, ids: readonly string[]): Record<string, number> {
  const shares: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  if (ids.length === 0 || amount <= 0) return shares;
  const base = Math.floor(amount / ids.length);
  let remainder = amount - base * ids.length;
  for (const id of ids) {
    shares[id] = base + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder -= 1;
  }
  return shares;
}

/**
 * Resolve a force evaluation for any number of players (rulebook §8.4).
 * Domination: initiator value strictly greater than twice every other player
 * wins immediately, with no HP movement and no board destroyed.
 * Otherwise the initiator's function is destroyed and their HP is split:
 * half even among all players, the remaining half among those whose values
 * exceed the initiator's. If nobody beat them, that remaining half stays
 * with the initiator — the rulebook names no sink, and vanishing HP on a
 * failed-but-leading showdown is a worse game than the text requires.
 */
export function forceEval(
  state: ForceEvalState,
  { nominatorId }: ForceEvalOptions,
): ForceEvalResult {
  const players = [...state.players];
  const nominator = players.find((player) => player.id === nominatorId);
  if (!nominator) {
    return { nominatorBoardDestroyed: false, redistributions: [] };
  }

  const opponents = players.filter((player) => player.id !== nominatorId);
  const dominates = opponents.length > 0 && opponents.every(
    (opponent) => nominator.lastForceValue > 2 * opponent.lastForceValue + DOMINATE_EPSILON,
  );

  if (dominates) {
    // Domination ends the game outright — no HP changes hands and no boards
    // are destroyed.
    state.consecutive_no_eval_turns = 0;
    return { winner: nominator.id, nominatorBoardDestroyed: false, redistributions: [] };
  }

  const mainBoard = nominator.boards?.[0];
  if (mainBoard) {
    mainBoard.destroyed = true;
    mainBoard.isActive = false;
  }

  const total = Math.max(0, nominator.hp10);
  const firstHalf = Math.floor(total / 2);
  const secondHalf = total - firstHalf;
  nominator.hp10 = 0;

  const firstShares = splitEvenly(firstHalf, players.map((player) => player.id));
  const beaters = opponents.filter(
    (opponent) => opponent.lastForceValue > nominator.lastForceValue,
  );
  const secondShares = beaters.length > 0
    ? splitEvenly(secondHalf, beaters.map((player) => player.id))
    : { [nominator.id]: secondHalf };

  const redistributions: ForceEvalResult['redistributions'] = [];
  for (const player of players) {
    const gain = (firstShares[player.id] ?? 0) + (secondShares[player.id] ?? 0);
    player.hp10 += gain;
    if (player.id !== nominator.id && gain > 0) {
      redistributions.push({
        from: nominator.id,
        to: player.id,
        hp10Transferred: gain,
      });
    }
  }

  state.consecutive_no_eval_turns = 0;
  return { nominatorBoardDestroyed: true, redistributions };
}
