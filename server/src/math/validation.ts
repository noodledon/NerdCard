/**
 * Domain Validation — T8 (part 3 of 3)
 *
 * Predicates that decide whether a parsed expression is legal for a given
 * BaseDomain. Each returns `{ ok, reason? }`.
 *
 * Pure math util: imports only from `mathjs`, `./expressions`, `./counters`,
 * and `shared/types`. NO Colyseus, NO IO.
 */

import * as math from 'mathjs';
import { serialize, type MathNode } from './expressions.js';
import { matrixRowNodes } from './linalg.js';
import { combinedMonomialCoefficients, degreeOf, hasTranscendentalOrConstant } from './polynomial.js';
import type { BaseDomain } from '../shared/types.js';

export interface ValidationResult {
  ok: boolean;
  reason?: string;
}

const OK: ValidationResult = { ok: true };

// ─── Rational ────────────────────────────────────────────────────────────────

/** Rulebook §5.2: numerator and denominator are each degree ≤5. */
export const RATIONAL_MAX_DEGREE = 5;

/** Rulebook §5.1 / §5.2: polynomial term constants are integers in −5..5, excluding 0. */
export const POLY_COEFF_ABS_MAX = 5;

/**
 * Accept a rational expression P/Q. Each of P and Q must be a polynomial of
 * degree at most {@link RATIONAL_MAX_DEGREE} (rulebook §5.2). Rejects
 * radicals (`sqrt`) and float coefficients. Uses math.rationalize so an
 * unsimplified `x^6 / x` is judged as the equivalent `x^5`.
 */
export function validateRational(node: MathNode): ValidationResult {
  let rationalized: MathNode;
  try {
    rationalized = math_rationalize(node);
  } catch (err) {
    return { ok: false, reason: `not a rational expression: ${String(err)}` };
  }
  const serialized = serialize(rationalized);
  if (/sqrt/.test(serialized)) {
    return { ok: false, reason: 'radicals not allowed in rational domain' };
  }
  if (/\d+\.\d+/.test(serialized)) {
    return { ok: false, reason: 'float coefficients not allowed in rational domain' };
  }
  const { numerator, denominator } = splitRationalFraction(rationalized);
  const numCheck = validatePolynomial(numerator, { maxDegree: RATIONAL_MAX_DEGREE });
  if (!numCheck.ok) {
    return { ok: false, reason: `numerator: ${numCheck.reason}` };
  }
  const denCheck = validatePolynomial(denominator, { maxDegree: RATIONAL_MAX_DEGREE });
  if (!denCheck.ok) {
    return { ok: false, reason: `denominator: ${denCheck.reason}` };
  }
  return OK;
}

function unwrapParens(node: MathNode): MathNode {
  let current = node;
  while (current.type === 'ParenthesisNode') {
    current = (current as unknown as { content: MathNode }).content;
  }
  return current;
}

/** Top-level P/Q after rationalize; a polynomial is P/1. */
function splitRationalFraction(node: MathNode): { numerator: MathNode; denominator: MathNode } {
  const inner = unwrapParens(node);
  if (inner.type === 'OperatorNode' && (inner as unknown as { op: string }).op === '/') {
    const args = (inner as unknown as { args: MathNode[] }).args;
    return {
      numerator: unwrapParens(args[0]!),
      denominator: unwrapParens(args[1]!),
    };
  }
  return { numerator: inner, denominator: new math.ConstantNode(1) };
}

function math_rationalize(node: MathNode): MathNode {
  return math.rationalize(node as never) as unknown as MathNode;
}

// ─── Polynomial ──────────────────────────────────────────────────────────────

export function validatePolynomial(
  node: MathNode,
  opts: { maxDegree: number },
): ValidationResult {
  const vars = new Set<string>();
  node.traverse((n: MathNode) => {
    if (n.type === 'SymbolNode') {
      const name = (n as unknown as { name: string }).name;
      if (!['pi', 'e', 'phi', 'i', 'INF', 'NaN'].includes(name)) vars.add(name);
    }
  });
  if (hasTranscendentalOrConstant(node)) {
    return { ok: false, reason: 'polynomial coefficients must be numeric (no transcendental constants/functions)' };
  }
  // Multiple variables are allowed — the complexity scorer requires >=2
  // distinct vars for HP eligibility, and gameplay-flow.md's own example
  // builds `x^2 + y` on a Polynomial board. The degree cap applies per
  // variable (x^5 * y is legal; x^6 is not).
  for (const v of vars) {
    const deg = degreeOf(node, v);
    if (deg > opts.maxDegree) {
      return { ok: false, reason: `degree ${deg} exceeds max ${opts.maxDegree} in ${v}` };
    }
  }
  const coeffCheck = validateIntegerCoefficients(node);
  if (!coeffCheck.ok) return coeffCheck;
  return OK;
}

/**
 * After expanding and combining like terms, every remaining monomial
 * coefficient must be a non-zero integer in ±{@link POLY_COEFF_ABS_MAX}.
 * Combined form is the scoring form: `x+x+x+x+x+x` and `(x+3)^2` are the
 * same HP bomb as writing `6*x` / `9` outright.
 */
function validateIntegerCoefficients(node: MathNode): ValidationResult {
  const coeffs = combinedMonomialCoefficients(node);
  if (!coeffs) {
    return { ok: false, reason: 'could not expand polynomial coefficients' };
  }
  let termCount = 0;
  for (const coeff of coeffs.values()) {
    if (coeff.n === 0) continue;
    termCount += 1;
    if (coeff.d !== 1) {
      return { ok: false, reason: 'polynomial coefficients must be integers' };
    }
    if (Math.abs(coeff.n) > POLY_COEFF_ABS_MAX) {
      return {
        ok: false,
        reason: `coefficient ${coeff.n} is outside −${POLY_COEFF_ABS_MAX}..${POLY_COEFF_ABS_MAX}`,
      };
    }
  }
  if (termCount === 0) {
    return { ok: false, reason: 'zero polynomial is not allowed' };
  }
  return OK;
}

// ─── Trig ────────────────────────────────────────────────────────────────────

const ALLOWED_TRIG = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'asin', 'acos', 'atan',
]);

export function validateTrig(node: MathNode, opts: { maxTerms: number }): ValidationResult {
  let badFn: string | null = null;
  let nested = false;
  node.traverse((n: MathNode) => {
    if (n.type === 'FunctionNode') {
      const fn = String((n as unknown as { fn: unknown }).fn);
      if (!ALLOWED_TRIG.has(fn)) {
        badFn = badFn ?? fn;
      }
      // nested composition: a function whose argument is itself a function
      const args = (n as unknown as { args: MathNode[] }).args;
      for (const arg of args) {
        if (arg.type === 'FunctionNode') nested = true;
      }
    }
  });
  if (badFn) return { ok: false, reason: `disallowed trig function: ${badFn}` };
  if (nested) return { ok: false, reason: 'nested trig composition not allowed (e.g. sin(cos(x)))' };

  const terms = countTopLevelAdd(node);
  if (terms > opts.maxTerms) {
    return { ok: false, reason: `too many terms: ${terms} > ${opts.maxTerms}` };
  }
  return OK;
}

// ─── Exp / Log ───────────────────────────────────────────────────────────────

const ALLOWED_EXPLOG = new Set(['exp', 'log2', 'log10', 'ln', 'log']);

export function validateExpLog(node: MathNode, opts: { maxTerms: number }): ValidationResult {
  let badFn: string | null = null;
  let nestedPower = false;
  node.traverse((n: MathNode) => {
    if (n.type === 'FunctionNode') {
      const fn = String((n as unknown as { fn: unknown }).fn);
      if (!ALLOWED_EXPLOG.has(fn)) badFn = badFn ?? fn;
    }
    if (n.type === 'OperatorNode' && (n as unknown as { op: string }).op === '^') {
      const args = (n as unknown as { args: MathNode[] }).args;
      // nested power, e.g. e^(x^x) — the exponent may be wrapped in parens
      const exp = args[1];
      const expInner = exp.type === 'ParenthesisNode'
        ? (exp as unknown as { content: MathNode }).content
        : exp;
      if (expInner?.type === 'OperatorNode' && (expInner as unknown as { op: string }).op === '^') {
        nestedPower = true;
      }
    }
  });
  if (badFn) return { ok: false, reason: `disallowed exp/log function: ${badFn}` };
  if (nestedPower) return { ok: false, reason: 'nested power not allowed (e.g. e^(x^x))' };

  const terms = countTopLevelAddExpLog(node);
  if (terms > opts.maxTerms) {
    return { ok: false, reason: `too many terms: ${terms} > ${opts.maxTerms}` };
  }
  return OK;
}

// ─── Matrix (rectangular check) ───────────────────────────────────────────────

export function validateVector(node: MathNode): ValidationResult {
  if (node.type !== 'ArrayNode') {
    return { ok: false, reason: 'not a vector literal' };
  }
  const items = (node as unknown as { items: MathNode[] }).items;
  if (items.length === 0) return { ok: false, reason: 'empty vector' };
  for (const item of items) {
    if (item.type === 'ArrayNode') {
      return { ok: false, reason: 'nested vector; use a matrix domain' };
    }
  }
  return OK;
}

export function validateMatrix(node: MathNode): ValidationResult {
  // Both forms the LA engine already accepts: `[[1,0],[0,1]]` and
  // `matrix([1,0],[0,1])` (what Matrix Weave writes).
  const rows = matrixRowNodes(node);
  if (!rows) return { ok: false, reason: 'not a matrix literal' };
  if (rows.length === 0) return { ok: false, reason: 'empty matrix' };
  const colCount = (rows[0] as unknown as { items?: unknown[] }).items?.length ?? 0;
  if (colCount === 0) return { ok: false, reason: 'empty matrix' };
  for (const row of rows) {
    const items = (row as unknown as { items?: unknown[] }).items;
    if (!items || items.length !== colCount) {
      return { ok: false, reason: 'ragged matrix (rows have different lengths)' };
    }
  }
  return OK;
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

export function validateByDomain(domain: BaseDomain, node: MathNode): ValidationResult {
  switch (domain) {
    case 'rational':
      return validateRational(node);
    case 'poly':
      return validatePolynomial(node, { maxDegree: 5 });
    case 'trig':
      return validateTrig(node, { maxTerms: 6 });
    case 'exp':
    case 'log':
      return validateExpLog(node, { maxTerms: 10 });
    case 'vector':
      return validateVector(node);
    case 'matrix':
      return validateMatrix(node);
    default:
      return { ok: false, reason: `unknown domain: ${domain}` };
  }
}

// ─── Internal term counters ───────────────────────────────────────────────────

function countTopLevelAdd(node: MathNode): number {
  if (node.type === 'OperatorNode' && (node as unknown as { op: string }).op === '+') {
    return (node as unknown as { args: MathNode[] }).args.reduce(
      (s, a) => s + countTopLevelAdd(a),
      0,
    );
  }
  return 1;
}

/**
 * Exp/log term budget. A power applied to a function (e.g. ln(x)^2) counts as
 * 2 terms, per rulebook.
 */
function countTopLevelAddExpLog(node: MathNode): number {
  if (node.type === 'OperatorNode' && (node as unknown as { op: string }).op === '+') {
    return (node as unknown as { args: MathNode[] }).args.reduce(
      (s, a) => s + countTopLevelAddExpLog(a),
      0,
    );
  }
  if (node.type === 'OperatorNode' && (node as unknown as { op: string }).op === '^') {
    const base = (node as unknown as { args: MathNode[] }).args[0];
    if (base.type === 'FunctionNode') return 2;
  }
  return 1;
}
