import { parseExpression, serialize, type MathNode } from '../math/expressions.js';
import { mathEngine } from '../math/index.js';
import {
  cardDisplayName,
  failure,
  findBoard,
  getOpponent,
  getPlayer,
  isAggressiveActionUsed,
  isBoardAlive,
  isFailure,
  markAggressiveActionUsed,
  moveCardToGraveyard,
  phaseAllowed,
  requiredCard,
  success,
  type CommandResult,
  GameCommand,
} from './base.js';

export interface NtTheoremPayload {
  playerId: string;
  cardId: string;
  targetPlayerId?: string;
  targetBoardId?: string;
  /** Catalog `effectParams.theorem` — joined at the router (CardSchema drops it). */
  theorem: string;
}

/**
 * The modulus each catalog theorem reduces by. The catalog names the theorem
 * (`effectParams.theorem`) but carries no modulus — the modulus (and Euler's
 * totient) are pinned v1 semantics, not tunable catalog parameters.
 */
const THEOREM_MODULUS: Record<string, number> = {
  fermat_little: 7,
  euler: 10,
};

/** φ(n) for Euler-style theorems. Fermat Echo does not use totient. */
const THEOREM_TOTIENT: Record<string, number> = {
  euler: 4, // φ(10), pinned with n = 10
};

/** Numeric literal a ConstantNode encodes; folds unaryMinus(ConstantNode). */
function constantValue(node: MathNode): number | undefined {
  if (node.type === 'ConstantNode') {
    const value = (node as unknown as { value?: unknown }).value;
    return typeof value === 'number' ? value : undefined;
  }
  if (node.type === 'OperatorNode') {
    const op = node as unknown as { fn?: string; args?: MathNode[] };
    if (op.fn === 'unaryMinus' && op.args?.length === 1) {
      const inner = constantValue(op.args[0]!);
      return inner === undefined ? undefined : -inner;
    }
  }
  return undefined;
}

function gcdAbs(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x;
}

function reducedExponent(k: number, totient: number): number {
  return ((k % totient) + totient) % totient;
}

function isPowerOperator(node: MathNode): boolean {
  if (node.type !== 'OperatorNode') return false;
  const op = node as unknown as { op?: string; fn?: string };
  return op.op === '^' || op.op === '**' || op.fn === 'pow';
}

/**
 * Euler Echo: rewrite constant integer powers a^k → a^(k mod φ(n)) when
 * gcd(|a|, n) = 1. Non-coprime bases and non-constant operands are left
 * untouched. Does not evaluate the board.
 */
function applyEulerTheorem(root: MathNode, modulus: number, totient: number): MathNode {
  return root.transform((node) => {
    if (!isPowerOperator(node)) return node;
    const args = (node as unknown as { args?: MathNode[] }).args;
    if (!args || args.length !== 2) return node;
    const base = constantValue(args[0]!);
    const exponent = constantValue(args[1]!);
    if (base === undefined || exponent === undefined) return node;
    if (!Number.isSafeInteger(base) || !Number.isSafeInteger(exponent)) return node;
    if (gcdAbs(base, modulus) !== 1) return node;
    const k = reducedExponent(exponent, totient);
    const baseSrc = base < 0 ? `(${base})` : String(base);
    return parseExpression(`${baseSrc} ^ ${k}`);
  });
}

/**
 * Fermat Echo (fcc-nt-theorem-001): rewrites an opponent board's expression,
 * reducing every numeric constant modulo the theorem's prime (e.g.
 * 'x^2 + 8*x + 7' → 'x ^ 2 + 1 * x + 0' for fermat_little mod 7).
 * Euler Echo (fcc-nt-theorem-euler-001): reduces coprime constant powers
 * a^k → a^(k mod φ(n)) for pinned n = 10, φ(10) = 4.
 * Aggressive — counts against the one-aggressive-action-per-turn rule.
 */
export class NtTheoremCommand extends GameCommand<NtTheoremPayload> {
  execute(payload: NtTheoremPayload): CommandResult {
    const state = this.gameState();
    if (!phaseAllowed(state, ['play'])) return failure('nt theorem only in play');
    const player = getPlayer(state, payload.playerId);
    if (!player) return failure('player not found');
    if (isAggressiveActionUsed(player)) {
      return failure('aggressive action already used this turn');
    }
    const card = requiredCard(player, payload.cardId);
    if (isFailure(card)) return card;
    if (card.cardType !== 'ntTheorem') return failure('nt theorem card required');

    const modulus = THEOREM_MODULUS[payload.theorem];
    if (modulus === undefined) return failure(`unknown theorem ${payload.theorem}`);
    const totient = THEOREM_TOTIENT[payload.theorem];

    const target = getOpponent(state, payload.playerId, payload.targetPlayerId);
    if (!target) return failure('target player not found');
    const targetBoard = findBoard(target, payload.targetBoardId);
    if (!targetBoard || !isBoardAlive(targetBoard)) {
      moveCardToGraveyard(player, payload.cardId);
      this.context()?.emitGameEvent?.('fizzle', payload.playerId, {
        source: 'play_card',
        cardId: payload.cardId,
        cardName: cardDisplayName(payload.cardId, card),
        targetId: payload.targetBoardId,
        reason: 'target_gone',
      });
      return success({ fizzled: true, boardDestroyed: false });
    }

    try {
      const tree = parseExpression(targetBoard.expression);
      let reduced: MathNode;
      if (payload.theorem === 'euler') {
        if (totient === undefined || totient <= 0) {
          return failure('nt theorem transform failed');
        }
        reduced = applyEulerTheorem(tree, modulus, totient);
      } else {
        reduced = tree.transform((node) => {
          const value = constantValue(node);
          return value === undefined
            ? node
            : parseExpression(String(mathEngine.mod(value, modulus)));
        });
      }
      targetBoard.expression = serialize(reduced);
    } catch (error) {
      return failure(error instanceof Error ? error.message : 'nt theorem transform failed');
    }

    markAggressiveActionUsed(player);
    moveCardToGraveyard(player, payload.cardId);
    this.context()?.emitGameEvent?.('play_card', payload.playerId, {
      cardId: payload.cardId,
      cardName: cardDisplayName(payload.cardId, card),
      targetBoardId: payload.targetBoardId,
      theorem: payload.theorem,
      modulus,
    });
    return success({ targetBoardId: targetBoard.boardId });
  }
}
