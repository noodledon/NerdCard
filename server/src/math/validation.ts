/**
 * Domain Validation — T8 (part 3 of 3)
 *
 * Predicates that decide whether a parsed expression is legal for a given
 * BaseDomain. Each returns `{ ok, reason? }`.
 *
 * Pure math util: imports only from `./expressions`, `./linalg`,
 * `./polynomial`, and `shared/types`. NO Colyseus, NO IO.
 */

import type { MathNode } from './expressions.js';
import { matrixRowNodes } from './linalg.js';
import {
  combinedMonomialCoefficients,
  degreeOf,
  exactIntegerRationalPQ,
  hasTranscendentalOrConstant,
} from './polynomial.js';
import type { BaseDomain } from '../shared/types.js';

export interface ValidationResult {
  ok: boolean;
  reason?: string;
}

const OK: ValidationResult = { ok: true };

/** Same constant exemptions {@link validatePolynomial} already skips as free vars. */
const POLY_CONSTANT_SYMBOLS = new Set(['pi', 'e', 'phi', 'i', 'INF', 'NaN']);

/**
 * Official free variables: historic poly `x`/`y` plus setup labels x1–x10
 * (rulebook §3.1). `t` is not official.
 */
const OFFICIAL_FREE_VARIABLES = new Set([
  'x', 'y',
  'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8', 'x9', 'x10',
]);

function symbolName(node: MathNode): string | undefined {
  return (node as unknown as { name?: string }).name;
}

/** Non-constant SymbolNodes, skipping FunctionNode `fn` names (`sin` in `sin(x)`). */
export function collectGameplaySymbols(node: MathNode): Set<string> {
  const vars = new Set<string>();
  node.traverse((n: MathNode, path: string) => {
    if (n.type !== 'SymbolNode' || path === 'fn') return;
    const name = symbolName(n);
    if (name && !POLY_CONSTANT_SYMBOLS.has(name)) vars.add(name);
  });
  return vars;
}

/**
 * Reject a free symbol that is not official and not already present on the
 * target (legacy boards may keep using `t`).
 */
export function validateFreeSymbols(
  node: MathNode,
  extraAllowed: ReadonlySet<string> = new Set(),
): ValidationResult {
  for (const name of collectGameplaySymbols(node)) {
    if (!OFFICIAL_FREE_VARIABLES.has(name) && !extraAllowed.has(name)) {
      return { ok: false, reason: `unofficial variable ${name}` };
    }
  }
  return OK;
}

// ─── Rational ────────────────────────────────────────────────────────────────

/** Rulebook §5.2: numerator and denominator are each degree ≤5. */
export const RATIONAL_MAX_DEGREE = 5;

/** Rulebook §5.1 / §5.2: polynomial term constants are integers in −5..5, excluding 0. */
export const POLY_COEFF_ABS_MAX = 5;

/**
 * Accept a rational expression P/Q. Each of P and Q must be a polynomial of
 * degree at most {@link RATIONAL_MAX_DEGREE} (rulebook §5.2). Scoring form is
 * an exact integer-coefficient ratio: `x/2` is P=x, Q=2 (legal here, illegal
 * on a poly board). `math.rationalize` is not used — it turns legal P/Q into
 * binary floats (`x/3` → `0.333…*x`) which the old decimal gate then rejected.
 * Shared monomial/content/polynomial-GCD cancellation still applies
 * (`x^6 / x` → `x^5`, `(x^2-1)/(x-1)` → `x+1`).
 */
export function validateRational(node: MathNode): ValidationResult {
  const pq = exactIntegerRationalPQ(node);
  if (!pq) {
    return { ok: false, reason: 'not a rational expression with integer-coefficient P/Q' };
  }
  const numCheck = validatePolynomial(pq.numerator, { maxDegree: RATIONAL_MAX_DEGREE });
  if (!numCheck.ok) {
    return { ok: false, reason: `numerator: ${numCheck.reason}` };
  }
  const denCheck = validatePolynomial(pq.denominator, { maxDegree: RATIONAL_MAX_DEGREE });
  if (!denCheck.ok) {
    return { ok: false, reason: `denominator: ${denCheck.reason}` };
  }
  return OK;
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
      if (!POLY_CONSTANT_SYMBOLS.has(name)) vars.add(name);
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

  // Rulebook §5.2: up to six trigonometric terms combined by addition or
  // multiplication. Counting only top-level `+` (and later only `*`) let
  // `/` and `^` hide extra trig FunctionNodes as a single term.
  const terms = countTrigDomainTerms(node);
  if (terms > opts.maxTerms) {
    return { ok: false, reason: `too many terms: ${terms} > ${opts.maxTerms}` };
  }
  // Official free variables only (x, y, x1–x10, plus constant exemptions).
  // Naked `t` was already rejected after unwrap; compound forms such as
  // `sin(t)` and `sin(x)+t` must fail the same check. Add Term still applies
  // validateFreeSymbols with extraAllowed before this domain validator, so a
  // legacy board that already contains `t` may receive another term in `t`.
  return validateFreeSymbols(node);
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

  // Rulebook §5.2: up to ten combined log and exponential terms via addition,
  // multiplication, or division. Counting only top-level `+` let `*`, `/`, and
  // `^` hide extra exp/log atoms as a single term (the same cap-bypass class
  // as the trig walk before it counted FunctionNodes under those wrappers).
  const terms = countExpLogDomainTerms(node);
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

function unwrapParens(node: MathNode): MathNode {
  return node.type === 'ParenthesisNode'
    ? unwrapParens((node as unknown as { content: MathNode }).content)
    : node;
}

function operatorArgs(node: MathNode): { op: string; args: MathNode[] } | null {
  if (node.type !== 'OperatorNode') return null;
  return {
    op: (node as unknown as { op: string }).op,
    args: (node as unknown as { args: MathNode[] }).args,
  };
}

function isUnaryPlusMinus(op: string, args: MathNode[]): boolean {
  return op === 'unaryMinus' || op === 'unaryPlus' || ((op === '-' || op === '+') && args.length === 1);
}

/** Number of allowed trig FunctionNodes anywhere under `node`. */
function countTrigFunctionNodes(node: MathNode): number {
  let count = 0;
  node.traverse((n: MathNode) => {
    if (n.type === 'FunctionNode') {
      const fn = String((n as unknown as { fn: unknown }).fn);
      if (ALLOWED_TRIG.has(fn)) count += 1;
    }
  });
  return count;
}

/**
 * §5.2 trig term budget. Each sine/cosine/tangent/… application is one term.
 * Sums (`+` / binary `-`) add their operands. Any other operator (`*`, `/`,
 * `^`, …) counts trig FunctionNodes under the node — `2*sin(x)` and `sin(x)^2`
 * are one term, `sin(x)*cos(x)` and `sin(x)/cos(x)` are two. A tree with no
 * trig functions is one algebraic term, matching the old addend walk.
 */
function countTrigDomainTerms(node: MathNode): number {
  const inner = unwrapParens(node);
  const opNode = operatorArgs(inner);
  if (opNode) {
    const { op, args } = opNode;
    if (isUnaryPlusMinus(op, args) && args[0]) {
      return countTrigDomainTerms(args[0]);
    }
    if (op === '+' || op === '-') {
      return args.reduce((s, a) => s + countTrigDomainTerms(a), 0);
    }
    const trig = countTrigFunctionNodes(inner);
    return trig > 0 ? trig : 1;
  }
  return 1;
}

const LOG_FNS = new Set(['log2', 'log10', 'ln', 'log']);

function explogFnName(node: MathNode): string | null {
  if (node.type !== 'FunctionNode') return null;
  return String((node as unknown as { fn: unknown }).fn);
}

/** Bases 2, 10, or e — the exponential forms listed in rulebook §5.2. */
function isAllowedExponentialBase(node: MathNode): boolean {
  const inner = unwrapParens(node);
  if (inner.type === 'ConstantNode') {
    const value = (inner as unknown as { value: unknown }).value;
    return value === 2 || value === 10;
  }
  return inner.type === 'SymbolNode' && (inner as unknown as { name: string }).name === 'e';
}

/**
 * Exp/log atoms anywhere under `node`. Each allowed FunctionNode is one term.
 * `2^x` / `10^x` / `e^x` is one exponential term (the `^`, not algebraic
 * powers like `x^2` or `3^x`). A logarithm as the base of `^` adds the extra
 * term from §5.2 (`ln(x)^2` is two; `exp(x)^2` stays one; `ln(x^2)` stays one
 * because the power is inside the log).
 */
function countExpLogAtoms(node: MathNode): number {
  let count = 0;
  node.traverse((n: MathNode) => {
    const fn = explogFnName(n);
    if (fn && ALLOWED_EXPLOG.has(fn)) count += 1;
    const opNode = operatorArgs(n);
    if (!opNode || opNode.op !== '^' || !opNode.args[0]) return;
    const base = unwrapParens(opNode.args[0]);
    if (isAllowedExponentialBase(base)) count += 1;
    const baseFn = explogFnName(base);
    if (baseFn && LOG_FNS.has(baseFn)) count += 1;
  });
  return count;
}

/**
 * §5.2 exp/log term budget. Sums (`+` / binary `-`) add their operands, so
 * algebraic addends still count. Any other operator (`*`, `/`, `^`, …) counts
 * exp/log atoms under the node — `2*ln(x)` and `2^x` are one term,
 * `ln(x)*ln(y)` and `ln(x)/ln(y)` are two, `ln(x)^2` is two. A tree with no
 * exp/log atoms is one algebraic term, matching the old addend walk.
 */
function countExpLogDomainTerms(node: MathNode): number {
  const inner = unwrapParens(node);
  const opNode = operatorArgs(inner);
  if (opNode) {
    const { op, args } = opNode;
    if (isUnaryPlusMinus(op, args) && args[0]) {
      return countExpLogDomainTerms(args[0]);
    }
    if (op === '+' || op === '-') {
      return args.reduce((s, a) => s + countExpLogDomainTerms(a), 0);
    }
  }
  const atoms = countExpLogAtoms(inner);
  return atoms > 0 ? atoms : 1;
}
