/**
 * Polynomial algebra — shared helpers used by domain validation
 * (`validation.ts`) and the mathjs engine's polynomial fast-path
 * (`mathjs-engine.ts` integrate/limit).
 *
 * Pure math util: imports only from `mathjs` and `./expressions`.
 */

import * as math from 'mathjs';
import type { MathNode } from './expressions.js';

// ─── Shared node predicates (used by validation.ts) ──────────────────────────

/** Extract a numeric constant value from a ConstantNode (handles unary minus/parens). */
export function constValue(node: MathNode): number | null {
  if (node.type === 'ParenthesisNode') {
    return constValue((node as unknown as { content: MathNode }).content);
  }
  if (node.type === 'ConstantNode') {
    const raw = (node as unknown as { value: unknown }).value;
    if (typeof raw === 'number') return raw;
    const asNum = Number(String(raw));
    return Number.isNaN(asNum) ? null : asNum;
  }
  if (node.type === 'OperatorNode') {
    const op = (node as unknown as { op: string }).op;
    const args = (node as unknown as { args: MathNode[] }).args;
    if (op === 'unaryMinus' || (op === '-' && args.length === 1)) {
      const inner = constValue(args[0]!);
      return inner === null ? null : -inner;
    }
    if (op === 'unaryPlus' || (op === '+' && args.length === 1)) {
      return constValue(args[0]!);
    }
  }
  return null;
}

/** Polynomial degree of `node` in variable `v` (symbolic walk). */
export function degreeOf(node: MathNode, v: string): number {
  if (node.type === 'SymbolNode') {
    return (node as unknown as { name: string }).name === v ? 1 : 0;
  }
  if (node.type === 'ConstantNode') return 0;
  if (node.type === 'ParenthesisNode') {
    return degreeOf((node as unknown as { content: MathNode }).content, v);
  }
  if (node.type === 'OperatorNode') {
    const op = (node as unknown as { op: string }).op;
    const args = (node as unknown as { args: MathNode[] }).args;
    if (op === '+' || op === '-') return Math.max(...args.map((a) => degreeOf(a, v)));
    // Sign does not change degree. math.rationalize leaves unaryMinus on
    // high-degree terms (`(-x^6)/(y+1)`, unaryMinus(x^6)); treating those
    // as degree 0 accepted illegal openings.
    if (op === 'unaryMinus' || op === 'unaryPlus') {
      const inner = args[0];
      return inner === undefined ? 0 : degreeOf(inner, v);
    }
    if (op === '*') return args.reduce((s, a) => s + degreeOf(a, v), 0);
    if (op === '^') {
      const baseDeg = degreeOf(args[0], v);
      if (baseDeg === 0) return 0; // variable not in base → degree 0
      const exp = constValue(args[1]);
      return exp === null ? baseDeg : baseDeg * exp;
    }
    return 0;
  }
  return 0; // functions, etc. → not polynomial in v
}

const TRANSCENDENTAL_FUNCS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'asin', 'acos', 'atan',
  'sinh', 'cosh', 'exp', 'log', 'log2', 'log10', 'ln', 'sqrt', 'abs',
]);

/** True if the tree contains a transcendental function or a reserved constant. */
export function hasTranscendentalOrConstant(node: MathNode): boolean {
  let bad = false;
  node.traverse((n: MathNode) => {
    if (bad) return;
    if (n.type === 'FunctionNode') {
      const fn = String((n as unknown as { fn: unknown }).fn);
      if (TRANSCENDENTAL_FUNCS.has(fn)) bad = true;
    }
    if (n.type === 'SymbolNode') {
      const name = (n as unknown as { name: string }).name;
      if (['pi', 'e', 'phi', 'i', 'INF', 'NaN'].includes(name)) bad = true;
    }
  });
  return bad;
}

// ─── Polynomial structure ─────────────────────────────────────────────────────

/** True if `node` references variable `v` anywhere in the tree. */
export function referencesVar(node: MathNode, v: string): boolean {
  let found = false;
  node.traverse((n: MathNode) => {
    if (!found && n.type === 'SymbolNode' && (n as unknown as { name: string }).name === v) {
      found = true;
    }
  });
  return found;
}

function isPolyNode(node: MathNode, v: string): boolean {
  if (node.type === 'ConstantNode' || node.type === 'SymbolNode') return true;
  if (node.type === 'ParenthesisNode') {
    return isPolyNode((node as unknown as { content: MathNode }).content, v);
  }
  if (node.type !== 'OperatorNode') return false; // FunctionNode, ArrayNode, etc.
  const op = (node as unknown as { op: string }).op;
  const args = (node as unknown as { args: MathNode[] }).args;
  switch (op) {
    case '+':
    case '-':
    case 'unaryMinus':
    case 'unaryPlus':
    case '*':
      return args.every((a) => isPolyNode(a, v));
    case '/':
      // denominator must be polynomial and free of `v` (a symbolic constant)
      return isPolyNode(args[0], v) && isPolyNode(args[1], v) && !referencesVar(args[1], v);
    case '^': {
      const exp = constValue(args[1]);
      return exp !== null && Number.isInteger(exp) && exp >= 0 && isPolyNode(args[0], v);
    }
    default:
      return false;
  }
}

/**
 * True if `node` is a polynomial in `v`: built only from constants, symbols
 * (other symbols act as coefficients), `+`/`-`/`*`, division by `v`-free
 * subexpressions, and `^` with non-negative integer exponents. Reserved
 * constants (`pi`, `e`, …) and all function applications disqualify it.
 */
export function isPolynomialIn(node: MathNode, v: string): boolean {
  if (hasTranscendentalOrConstant(node)) return false;
  return isPolyNode(node, v);
}

// ─── Expansion to signed terms ────────────────────────────────────────────────

/** One expanded additive term: a product of numerator factors over denominator factors. */
type PolyTerm = { num: MathNode[]; den: MathNode[] };

const MAX_EXPANDED_TERMS = 4096;
const MAX_POWER_EXPONENT = 64;

function negateTerms(terms: PolyTerm[]): PolyTerm[] {
  return terms.map((t) => ({ num: [new math.ConstantNode(-1), ...t.num], den: t.den }));
}

function multiplyTermLists(a: PolyTerm[], b: PolyTerm[]): PolyTerm[] | null {
  if (a.length * b.length > MAX_EXPANDED_TERMS) return null;
  const out: PolyTerm[] = [];
  for (const ta of a) {
    for (const tb of b) {
      out.push({ num: [...ta.num, ...tb.num], den: [...ta.den, ...tb.den] });
    }
  }
  return out;
}

function powTermLists(base: PolyTerm[], exp: number): PolyTerm[] | null {
  let acc: PolyTerm[] = [{ num: [], den: [] }];
  for (let i = 0; i < exp; i++) {
    const next = multiplyTermLists(acc, base);
    if (!next) return null;
    acc = next;
  }
  return acc;
}

/**
 * Expand `node` into a list of signed product terms (distributes `*` over
 * `+`/`-` and `^` over its base). Returns null when the shape is not
 * expandable within bounds — callers treat that as "not handled here".
 */
function expandTerms(node: MathNode, v: string): PolyTerm[] | null {
  if (node.type === 'ConstantNode' || node.type === 'SymbolNode') {
    return [{ num: [node], den: [] }];
  }
  if (node.type === 'ParenthesisNode') {
    return expandTerms((node as unknown as { content: MathNode }).content, v);
  }
  if (node.type !== 'OperatorNode') return null;
  const op = (node as unknown as { op: string }).op;
  const args = (node as unknown as { args: MathNode[] }).args;

  if (op === '+' || (op === 'unaryPlus' && args.length === 1)) {
    const out: PolyTerm[] = [];
    for (const a of args) {
      const t = expandTerms(a, v);
      if (!t || out.length + t.length > MAX_EXPANDED_TERMS) return null;
      out.push(...t);
    }
    return out;
  }
  if (op === '-' || op === 'unaryMinus') {
    if (args.length === 1) {
      const t = expandTerms(args[0], v);
      return t ? negateTerms(t) : null;
    }
    const left = expandTerms(args[0], v);
    const right = expandTerms(args[1], v);
    if (!left || !right || left.length + right.length > MAX_EXPANDED_TERMS) return null;
    return [...left, ...negateTerms(right)];
  }
  if (op === '*') {
    let acc: PolyTerm[] = [{ num: [], den: [] }];
    for (const a of args) {
      const t = expandTerms(a, v);
      if (!t) return null;
      const next = multiplyTermLists(acc, t);
      if (!next) return null;
      acc = next;
    }
    return acc;
  }
  if (op === '/') {
    const numTerms = expandTerms(args[0], v);
    if (!numTerms) return null;
    // args[1] is v-free (checked by isPolynomialIn) — keep it as one divisor.
    return numTerms.map((t) => ({ num: t.num, den: [...t.den, args[1]] }));
  }
  if (op === '^') {
    const exp = constValue(args[1]);
    if (exp === null || !Number.isInteger(exp) || exp < 0 || exp > MAX_POWER_EXPONENT) return null;
    const base = expandTerms(args[0], v);
    if (!base) return null;
    return powTermLists(base, exp);
  }
  return null;
}

// ─── Combined monomial coefficients (rulebook §5.1 / §5.2) ───────────────────

export type RationalCoeff = { n: number; d: number };

function gcdInt(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b !== 0) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a === 0 ? 1 : a;
}

function ratFromInts(n: number, d: number): RationalCoeff | null {
  if (d === 0 || !Number.isInteger(n) || !Number.isInteger(d)) return null;
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) return null;
  const g = gcdInt(n, d);
  n /= g;
  d /= g;
  if (d < 0) {
    n = -n;
    d = -d;
  }
  return { n, d };
}

function mulRat(a: RationalCoeff, b: RationalCoeff): RationalCoeff | null {
  if (
    !Number.isSafeInteger(a.n * b.n)
    || !Number.isSafeInteger(a.d * b.d)
  ) {
    return null;
  }
  return ratFromInts(a.n * b.n, a.d * b.d);
}

function addRat(a: RationalCoeff, b: RationalCoeff): RationalCoeff | null {
  if (
    !Number.isSafeInteger(a.n * b.d)
    || !Number.isSafeInteger(b.n * a.d)
    || !Number.isSafeInteger(a.d * b.d)
  ) {
    return null;
  }
  return ratFromInts(a.n * b.d + b.n * a.d, a.d * b.d);
}

function factorIsNumeric(node: MathNode): boolean {
  return constValue(node) !== null;
}

function monomialKey(term: PolyTerm): string | null {
  const powers = new Map<string, number>();
  for (const f of term.num) {
    if (factorIsNumeric(f)) continue;
    if (f.type !== 'SymbolNode') return null;
    const name = (f as unknown as { name: string }).name;
    powers.set(name, (powers.get(name) ?? 0) + 1);
  }
  for (const d of term.den) {
    // A symbolic denominator is not an integer-coefficient polynomial term.
    if (!factorIsNumeric(d)) return null;
  }
  return [...powers.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([v, p]) => `${v}^${p}`)
    .join('*');
}

function termNumericCoeff(term: PolyTerm): RationalCoeff | null {
  let acc: RationalCoeff = { n: 1, d: 1 };
  for (const f of term.num) {
    const c = constValue(f);
    if (c === null) continue;
    const asRat = ratFromInts(c, 1);
    if (!asRat) return null;
    const next = mulRat(acc, asRat);
    if (!next) return null;
    acc = next;
  }
  for (const d of term.den) {
    const c = constValue(d);
    if (c === null) continue;
    const asRat = ratFromInts(c, 1);
    if (!asRat) return null;
    const next = mulRat(acc, { n: asRat.d, d: asRat.n });
    if (!next) return null;
    acc = next;
  }
  return acc;
}

/**
 * Expand `node` and sum numeric coefficients of like monomials (exact
 * rationals). Returns null when the tree is not a polynomial we can expand
 * within bounds — callers treat that as a domain reject.
 */
export function combinedMonomialCoefficients(
  node: MathNode,
): Map<string, RationalCoeff> | null {
  const terms = expandTerms(node, '_');
  if (!terms) return null;
  const sums = new Map<string, RationalCoeff>();
  for (const term of terms) {
    const key = monomialKey(term);
    const coeff = termNumericCoeff(term);
    if (key === null || coeff === null) return null;
    const prev = sums.get(key) ?? { n: 0, d: 1 };
    const next = addRat(prev, coeff);
    if (!next) return null;
    sums.set(key, next);
  }
  return sums;
}

// ─── Exact integer P/Q (rulebook §5.2 scoring form) ──────────────────────────

export type IntegerPolynomialFraction = { numerator: MathNode; denominator: MathNode };

function oneNode(): MathNode {
  return new math.ConstantNode(1);
}

function zeroNode(): MathNode {
  return new math.ConstantNode(0);
}

function unwrapParens(node: MathNode): MathNode {
  let current = node;
  while (current.type === 'ParenthesisNode') {
    current = (current as unknown as { content: MathNode }).content;
  }
  return current;
}

function mulPolyNodes(a: MathNode, b: MathNode): MathNode {
  const av = constValue(a);
  const bv = constValue(b);
  if (av === 1) return b;
  if (bv === 1) return a;
  if (av === 0 || bv === 0) return zeroNode();
  if (
    av !== null
    && bv !== null
    && Number.isInteger(av)
    && Number.isInteger(bv)
    && Number.isSafeInteger(av * bv)
  ) {
    return new math.ConstantNode(av * bv);
  }
  return new math.OperatorNode('*', 'multiply', [a, b]);
}

function addPolyNodes(a: MathNode, b: MathNode): MathNode {
  const av = constValue(a);
  const bv = constValue(b);
  if (av === 0) return b;
  if (bv === 0) return a;
  if (
    av !== null
    && bv !== null
    && Number.isInteger(av)
    && Number.isInteger(bv)
    && Number.isSafeInteger(av + bv)
  ) {
    return new math.ConstantNode(av + bv);
  }
  return new math.OperatorNode('+', 'add', [a, b]);
}

function negPolyNode(node: MathNode): MathNode {
  const v = constValue(node);
  if (v !== null && Number.isInteger(v) && Number.isSafeInteger(-v)) {
    return new math.ConstantNode(-v);
  }
  return new math.OperatorNode('-', 'unaryMinus', [node]);
}

function powPolyNode(base: MathNode, exp: number): MathNode {
  if (exp === 0) return oneNode();
  if (exp === 1) return base;
  const bv = constValue(base);
  if (bv !== null && Number.isInteger(bv)) {
    const raised = bv ** exp;
    if (Number.isSafeInteger(raised) && Number.isInteger(raised)) {
      return new math.ConstantNode(raised);
    }
  }
  return new math.OperatorNode('^', 'pow', [base, new math.ConstantNode(exp)]);
}

type ExactFrac = { num: MathNode; den: MathNode };

function isOne(node: MathNode): boolean {
  return constValue(node) === 1;
}

function mulFracs(a: ExactFrac, b: ExactFrac): ExactFrac {
  return { num: mulPolyNodes(a.num, b.num), den: mulPolyNodes(a.den, b.den) };
}

function addFracs(a: ExactFrac, b: ExactFrac): ExactFrac {
  if (isOne(a.den) && isOne(b.den)) {
    return { num: addPolyNodes(a.num, b.num), den: oneNode() };
  }
  return {
    num: addPolyNodes(mulPolyNodes(a.num, b.den), mulPolyNodes(b.num, a.den)),
    den: mulPolyNodes(a.den, b.den),
  };
}

function asExactFrac(node: MathNode): ExactFrac | null {
  const inner = unwrapParens(node);
  if (inner.type === 'ConstantNode') {
    const v = constValue(inner);
    if (v === null || !Number.isInteger(v) || !Number.isSafeInteger(v)) return null;
    return { num: inner, den: oneNode() };
  }
  if (inner.type === 'SymbolNode') {
    return { num: inner, den: oneNode() };
  }
  if (inner.type !== 'OperatorNode') return null;
  const op = (inner as unknown as { op: string }).op;
  const args = (inner as unknown as { args: MathNode[] }).args;
  if (args.length === 0) return null;

  if (op === 'unaryPlus') return asExactFrac(args[0]!);
  if (op === 'unaryMinus') {
    const t = asExactFrac(args[0]!);
    return t ? { num: negPolyNode(t.num), den: t.den } : null;
  }
  if (op === '+') {
    let acc = asExactFrac(args[0]!);
    if (!acc) return null;
    for (let i = 1; i < args.length; i++) {
      const next = asExactFrac(args[i]!);
      if (!next) return null;
      acc = addFracs(acc, next);
    }
    return acc;
  }
  if (op === '-') {
    if (args.length === 1) {
      const t = asExactFrac(args[0]!);
      return t ? { num: negPolyNode(t.num), den: t.den } : null;
    }
    const left = asExactFrac(args[0]!);
    const right = asExactFrac(args[1]!);
    if (!left || !right) return null;
    return addFracs(left, { num: negPolyNode(right.num), den: right.den });
  }
  if (op === '*') {
    let acc: ExactFrac = { num: oneNode(), den: oneNode() };
    for (const a of args) {
      const next = asExactFrac(a);
      if (!next) return null;
      acc = mulFracs(acc, next);
    }
    return acc;
  }
  if (op === '/') {
    if (args.length !== 2) return null;
    const left = asExactFrac(args[0]!);
    const right = asExactFrac(args[1]!);
    if (!left || !right) return null;
    return mulFracs(left, { num: right.den, den: right.num });
  }
  if (op === '^') {
    if (args.length !== 2) return null;
    const exp = constValue(args[1]!);
    if (exp === null || !Number.isInteger(exp) || !Number.isSafeInteger(exp)) return null;
    const base = asExactFrac(args[0]!);
    if (!base) return null;
    if (exp >= 0) {
      return { num: powPolyNode(base.num, exp), den: powPolyNode(base.den, exp) };
    }
    const k = -exp;
    return { num: powPolyNode(base.den, k), den: powPolyNode(base.num, k) };
  }
  return null;
}

function parseMonomialKey(key: string): Map<string, number> {
  const powers = new Map<string, number>();
  if (!key) return powers;
  for (const part of key.split('*')) {
    const cut = part.lastIndexOf('^');
    if (cut <= 0) continue;
    powers.set(part.slice(0, cut), Number(part.slice(cut + 1)));
  }
  return powers;
}

function formatMonomialKey(powers: Map<string, number>): string {
  return [...powers.entries()]
    .filter(([, p]) => p > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([v, p]) => `${v}^${p}`)
    .join('*');
}

function nonzeroCoeffs(coeffs: Map<string, RationalCoeff>): Array<[string, RationalCoeff]> {
  return [...coeffs.entries()].filter(([, c]) => c.n !== 0);
}

function monomialContent(coeffs: Map<string, RationalCoeff>): Map<string, number> {
  let content: Map<string, number> | null = null;
  for (const [key, c] of nonzeroCoeffs(coeffs)) {
    const powers = parseMonomialKey(key);
    if (content === null) {
      content = powers;
      continue;
    }
    for (const [v, p] of [...content.entries()]) {
      const q = powers.get(v) ?? 0;
      if (q < p) {
        if (q <= 0) content.delete(v);
        else content.set(v, q);
      }
    }
  }
  return content ?? new Map();
}

function gcdMonomialMaps(a: Map<string, number>, b: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [v, p] of a) {
    const q = b.get(v) ?? 0;
    const m = Math.min(p, q);
    if (m > 0) out.set(v, m);
  }
  return out;
}

function divideCoeffsByMonomial(
  coeffs: Map<string, RationalCoeff>,
  mono: Map<string, number>,
): Map<string, RationalCoeff> {
  const out = new Map<string, RationalCoeff>();
  for (const [key, c] of coeffs) {
    if (c.n === 0) continue;
    const powers = parseMonomialKey(key);
    for (const [v, p] of mono) {
      powers.set(v, (powers.get(v) ?? 0) - p);
    }
    out.set(formatMonomialKey(powers), c);
  }
  return out;
}

function integerContent(coeffs: Map<string, RationalCoeff>): number {
  let g = 0;
  for (const [, c] of nonzeroCoeffs(coeffs)) {
    g = gcdInt(g, c.n);
  }
  return g === 0 ? 1 : g;
}

function divideCoeffMapByInt(
  coeffs: Map<string, RationalCoeff>,
  g: number,
): Map<string, RationalCoeff> {
  const out = new Map<string, RationalCoeff>();
  for (const [key, c] of coeffs) {
    out.set(key, { n: c.n / g, d: c.d });
  }
  return out;
}

function nodeFromIntegerCoeffs(coeffs: Map<string, RationalCoeff>): MathNode | null {
  const terms: MathNode[] = [];
  for (const [key, c] of nonzeroCoeffs(coeffs)) {
    if (c.d !== 1 || !Number.isInteger(c.n)) return null;
    let term: MathNode | null = null;
    if (key) {
      for (const [v, p] of parseMonomialKey(key)) {
        if (!Number.isInteger(p) || p <= 0) return null;
        const factor = powPolyNode(new math.SymbolNode(v), p);
        term = term === null ? factor : mulPolyNodes(term, factor);
      }
    }
    if (term === null) {
      terms.push(new math.ConstantNode(c.n));
      continue;
    }
    if (c.n === 1) terms.push(term);
    else if (c.n === -1) terms.push(negPolyNode(term));
    else terms.push(mulPolyNodes(new math.ConstantNode(c.n), term));
  }
  if (terms.length === 0) return zeroNode();
  return terms.reduce((acc, t) => addPolyNodes(acc, t));
}

/** Integer-coefficient polynomial: monomial key → Z coefficient. */
type ZPoly = Map<string, number>;

const MAX_ZPOLY_TERMS = MAX_EXPANDED_TERMS;
const MAX_PREM_STEPS = 32;

function zIsZero(p: ZPoly): boolean {
  for (const n of p.values()) {
    if (n !== 0) return false;
  }
  return true;
}

function zClone(p: ZPoly): ZPoly {
  const out: ZPoly = new Map();
  for (const [k, n] of p) {
    if (n !== 0) out.set(k, n);
  }
  return out;
}

function zConst(n: number): ZPoly {
  if (n === 0) return new Map();
  return new Map([['', n]]);
}

function zAddCoeff(out: ZPoly, key: string, n: number): boolean {
  if (n === 0) return true;
  const next = (out.get(key) ?? 0) + n;
  if (!Number.isSafeInteger(next)) return false;
  if (next === 0) out.delete(key);
  else out.set(key, next);
  return out.size <= MAX_ZPOLY_TERMS;
}

function zAdd(a: ZPoly, b: ZPoly): ZPoly | null {
  const out = zClone(a);
  for (const [k, n] of b) {
    if (!zAddCoeff(out, k, n)) return null;
  }
  return out;
}

function zNeg(p: ZPoly): ZPoly | null {
  const out: ZPoly = new Map();
  for (const [k, n] of p) {
    if (n === 0) continue;
    if (!Number.isSafeInteger(-n)) return null;
    out.set(k, -n);
  }
  return out;
}

function zSub(a: ZPoly, b: ZPoly): ZPoly | null {
  const nb = zNeg(b);
  if (!nb) return null;
  return zAdd(a, nb);
}

function zMul(a: ZPoly, b: ZPoly): ZPoly | null {
  const out: ZPoly = new Map();
  for (const [ka, na] of a) {
    if (na === 0) continue;
    const pa = parseMonomialKey(ka);
    for (const [kb, nb] of b) {
      if (nb === 0) continue;
      const prod = na * nb;
      if (!Number.isSafeInteger(prod)) return null;
      const powers = new Map(pa);
      for (const [v, e] of parseMonomialKey(kb)) {
        powers.set(v, (powers.get(v) ?? 0) + e);
      }
      if (!zAddCoeff(out, formatMonomialKey(powers), prod)) return null;
    }
  }
  return out;
}

function zVars(p: ZPoly): Set<string> {
  const names = new Set<string>();
  for (const [k, n] of p) {
    if (n === 0) continue;
    for (const v of parseMonomialKey(k).keys()) names.add(v);
  }
  return names;
}

function zDeg(p: ZPoly, v: string): number {
  if (zIsZero(p)) return -1;
  let d = 0;
  for (const [k, n] of p) {
    if (n === 0) continue;
    d = Math.max(d, parseMonomialKey(k).get(v) ?? 0);
  }
  return d;
}

function zMulByPow(p: ZPoly, v: string, exp: number): ZPoly {
  if (exp === 0) return zClone(p);
  const out: ZPoly = new Map();
  for (const [k, n] of p) {
    if (n === 0) continue;
    const powers = parseMonomialKey(k);
    powers.set(v, (powers.get(v) ?? 0) + exp);
    out.set(formatMonomialKey(powers), n);
  }
  return out;
}

function zCoeffsInVar(p: ZPoly, v: string): Map<number, ZPoly> {
  const out = new Map<number, ZPoly>();
  for (const [k, n] of p) {
    if (n === 0) continue;
    const powers = parseMonomialKey(k);
    const e = powers.get(v) ?? 0;
    powers.delete(v);
    const ck = formatMonomialKey(powers);
    let coeff = out.get(e);
    if (!coeff) {
      coeff = new Map();
      out.set(e, coeff);
    }
    coeff.set(ck, (coeff.get(ck) ?? 0) + n);
  }
  return out;
}

function zLc(p: ZPoly, v: string): ZPoly {
  const d = zDeg(p, v);
  if (d < 0) return new Map();
  return zCoeffsInVar(p, v).get(d) ?? new Map();
}

function zIntContent(p: ZPoly): number {
  let g = 0;
  for (const n of p.values()) {
    if (n === 0) continue;
    g = gcdInt(g, n);
  }
  return g === 0 ? 1 : g;
}

function zDivideInt(p: ZPoly, g: number): ZPoly | null {
  if (g === 1) return zClone(p);
  if (g === 0) return null;
  const out: ZPoly = new Map();
  for (const [k, n] of p) {
    if (n === 0) continue;
    if (n % g !== 0) return null;
    const q = n / g;
    if (!Number.isInteger(q) || !Number.isSafeInteger(q)) return null;
    out.set(k, q);
  }
  return out;
}

function monomialGrlexCmp(a: string, b: string): number {
  const pa = parseMonomialKey(a);
  const pb = parseMonomialKey(b);
  let da = 0;
  let db = 0;
  for (const e of pa.values()) da += e;
  for (const e of pb.values()) db += e;
  if (da !== db) return da - db;
  const names = [...new Set([...pa.keys(), ...pb.keys()])].sort((x, y) => x.localeCompare(y));
  for (const name of names) {
    const ea = pa.get(name) ?? 0;
    const eb = pb.get(name) ?? 0;
    if (ea !== eb) return ea - eb;
  }
  return 0;
}

/** Leading coefficient under grlex (higher total degree, then x ≻ y ≻ …). */
function zLeadingCoeff(p: ZPoly): number {
  let bestKey: string | null = null;
  let bestN = 0;
  for (const [k, n] of p) {
    if (n === 0) continue;
    if (bestKey === null || monomialGrlexCmp(k, bestKey) > 0) {
      bestKey = k;
      bestN = n;
    }
  }
  return bestN;
}

function zNormalizeUnit(p: ZPoly): ZPoly | null {
  if (zIsZero(p)) return new Map();
  const prim = zDivideInt(p, zIntContent(p));
  if (!prim) return null;
  if (zLeadingCoeff(prim) < 0) return zNeg(prim);
  return prim;
}

function pickMainVar(f: ZPoly, g: ZPoly): string | null {
  const vars = new Set([...zVars(f), ...zVars(g)]);
  if (vars.size === 0) return null;
  let best: string | null = null;
  let bestScore = -1;
  for (const v of [...vars].sort((a, b) => a.localeCompare(b))) {
    const score = Math.max(zDeg(f, v), 0) + Math.max(zDeg(g, v), 0);
    if (best === null || score > bestScore) {
      best = v;
      bestScore = score;
    }
  }
  return best;
}

function zPrem(f: ZPoly, g: ZPoly, v: string): ZPoly | null {
  if (zIsZero(g)) return null;
  const dg = zDeg(g, v);
  if (dg < 0) return null;
  let r = zClone(f);
  const lcG = zLc(g, v);
  let steps = 0;
  while (!zIsZero(r) && zDeg(r, v) >= dg) {
    if (++steps > MAX_PREM_STEPS) return null;
    const dr = zDeg(r, v);
    const lcR = zLc(r, v);
    const shifted = zMulByPow(g, v, dr - dg);
    const left = zMul(r, lcG);
    const right = zMul(shifted, lcR);
    if (!left || !right) return null;
    const next = zSub(left, right);
    if (!next) return null;
    r = next;
  }
  return r;
}

function zExactDiv(f: ZPoly, g: ZPoly): ZPoly | null {
  if (zIsZero(g)) return null;
  if (zIsZero(f)) return new Map();
  const gVars = zVars(g);
  if (gVars.size === 0) {
    const c = g.get('') ?? 0;
    if (c === 0) return null;
    if (c === 1) return zClone(f);
    return zDivideInt(f, c);
  }
  const v = pickMainVar(f, g);
  if (v === null) return null;
  if (!gVars.has(v)) {
    let out: ZPoly = new Map();
    for (const [e, coeff] of zCoeffsInVar(f, v)) {
      const qCoeff = zExactDiv(coeff, g);
      if (!qCoeff) return null;
      const next = zAdd(out, zMulByPow(qCoeff, v, e));
      if (!next) return null;
      out = next;
    }
    return out;
  }
  const dg = zDeg(g, v);
  const lcG = zLc(g, v);
  let q: ZPoly = new Map();
  let r = zClone(f);
  let steps = 0;
  while (!zIsZero(r) && zDeg(r, v) >= dg) {
    if (++steps > MAX_PREM_STEPS) return null;
    const dr = zDeg(r, v);
    const t = zExactDiv(zLc(r, v), lcG);
    if (!t) return null;
    const qTerm = zMulByPow(t, v, dr - dg);
    const nextQ = zAdd(q, qTerm);
    if (!nextQ) return null;
    q = nextQ;
    const sub = zMul(qTerm, g);
    if (!sub) return null;
    const nextR = zSub(r, sub);
    if (!nextR) return null;
    r = nextR;
  }
  if (!zIsZero(r)) return null;
  return q;
}

function zCoeffContent(p: ZPoly, v: string): ZPoly | null {
  const coeffs = [...zCoeffsInVar(p, v).values()].filter((c) => !zIsZero(c));
  if (coeffs.length === 0) return zConst(1);
  let c = coeffs[0]!;
  for (let i = 1; i < coeffs.length; i++) {
    const g = zPolyGcd(c, coeffs[i]!);
    if (!g) return null;
    c = g;
  }
  return c;
}

function zPrimitivePart(p: ZPoly, v: string): ZPoly | null {
  if (zIsZero(p)) return new Map();
  const c = zCoeffContent(p, v);
  if (!c) return null;
  return zExactDiv(p, c);
}

/**
 * GCD in Z[x, y, …] up to sign. Returns null when swell/overflow prevents an
 * exact result — callers then keep the monomial+content form.
 */
function zPolyGcd(f: ZPoly, g: ZPoly): ZPoly | null {
  if (zIsZero(f)) return zNormalizeUnit(g);
  if (zIsZero(g)) return zNormalizeUnit(f);
  const v = pickMainVar(f, g);
  if (v === null) {
    const a = f.get('') ?? 0;
    const b = g.get('') ?? 0;
    return zConst(gcdInt(a, b));
  }
  const cf = zCoeffContent(f, v);
  const cg = zCoeffContent(g, v);
  if (!cf || !cg) return null;
  const cont = zPolyGcd(cf, cg);
  if (!cont) return null;
  const F = zExactDiv(f, cf);
  const G = zExactDiv(g, cg);
  if (!F || !G) return null;
  let A = F;
  let B = G;
  while (!zIsZero(B)) {
    const R = zPrem(A, B, v);
    if (!R) return null;
    const ppR = zPrimitivePart(R, v);
    if (!ppR) return null;
    A = B;
    B = ppR;
  }
  const pp = zNormalizeUnit(A);
  if (!pp) return null;
  const prod = zMul(cont, pp);
  if (!prod) return null;
  return zNormalizeUnit(prod);
}

function coeffMapToZ(coeffs: Map<string, RationalCoeff>): ZPoly | null {
  const out: ZPoly = new Map();
  for (const [k, c] of nonzeroCoeffs(coeffs)) {
    if (c.d !== 1 || !Number.isInteger(c.n) || !Number.isSafeInteger(c.n)) return null;
    out.set(k, c.n);
  }
  return out;
}

function zToCoeffMap(p: ZPoly): Map<string, RationalCoeff> {
  const out = new Map<string, RationalCoeff>();
  for (const [k, n] of p) {
    if (n === 0) continue;
    out.set(k, { n, d: 1 });
  }
  return out;
}

function cancelIntegerContentMaps(
  num: Map<string, RationalCoeff>,
  den: Map<string, RationalCoeff>,
): { num: Map<string, RationalCoeff>; den: Map<string, RationalCoeff> } {
  const g = gcdInt(integerContent(num), integerContent(den));
  if (g === 1) return { num, den };
  return { num: divideCoeffMapByInt(num, g), den: divideCoeffMapByInt(den, g) };
}

function canonicalDenSign(
  num: Map<string, RationalCoeff>,
  den: Map<string, RationalCoeff>,
): { num: Map<string, RationalCoeff>; den: Map<string, RationalCoeff> } {
  const denZ = coeffMapToZ(den);
  if (!denZ || zIsZero(denZ) || zLeadingCoeff(denZ) >= 0) return { num, den };
  const flip = (m: Map<string, RationalCoeff>) => {
    const out = new Map<string, RationalCoeff>();
    for (const [k, c] of m) out.set(k, { n: -c.n, d: c.d });
    return out;
  };
  return { num: flip(num), den: flip(den) };
}

function cancelPolynomialGcd(
  num: Map<string, RationalCoeff>,
  den: Map<string, RationalCoeff>,
): { num: Map<string, RationalCoeff>; den: Map<string, RationalCoeff> } {
  const numZ = coeffMapToZ(num);
  const denZ = coeffMapToZ(den);
  if (!numZ || !denZ || zIsZero(denZ)) return { num, den };
  const g = zPolyGcd(numZ, denZ);
  if (!g || zIsZero(g)) return { num, den };
  const gNorm = zNormalizeUnit(g);
  if (!gNorm) return { num, den };
  const onlyOne = gNorm.size === 1 && (gNorm.get('') ?? 0) === 1;
  if (onlyOne) return { num, den };
  const qn = zExactDiv(numZ, gNorm);
  const qd = zExactDiv(denZ, gNorm);
  if (!qn || !qd || zIsZero(qd)) return { num, den };
  return { num: zToCoeffMap(qn), den: zToCoeffMap(qd) };
}

/**
 * Rewrite `node` as an exact ratio of integer-coefficient polynomials.
 * Cancels a shared monomial factor, integer content, and a polynomial GCD
 * over Z (so `x^6 / x` is `x^5`, `(6*x)/2` is `3*x`, and `(x^2-1)/(x-1)`
 * is `x+1`) without using binary floats. The denominator is left monic or
 * with positive leading coefficient. Returns null when the tree is not a
 * rational expression over Z. If a GCD cannot be computed exactly, the
 * monomial+content form is kept (never a newly-null P/Q).
 */
export function exactIntegerRationalPQ(node: MathNode): IntegerPolynomialFraction | null {
  if (hasTranscendentalOrConstant(node)) return null;
  const frac = asExactFrac(node);
  if (!frac) return null;
  const numZ = combinedMonomialCoefficients(frac.num);
  const denZ = combinedMonomialCoefficients(frac.den);
  if (!numZ || !denZ) return null;
  if (nonzeroCoeffs(denZ).length === 0) return null;

  const sharedMono = gcdMonomialMaps(monomialContent(numZ), monomialContent(denZ));
  const numM = sharedMono.size === 0 ? numZ : divideCoeffsByMonomial(numZ, sharedMono);
  const denM = sharedMono.size === 0 ? denZ : divideCoeffsByMonomial(denZ, sharedMono);
  if (nonzeroCoeffs(denM).length === 0) return null;

  const content = cancelIntegerContentMaps(numM, denM);
  const cancelled = cancelPolynomialGcd(content.num, content.den);
  const again = cancelIntegerContentMaps(cancelled.num, cancelled.den);
  const signed = canonicalDenSign(again.num, again.den);
  if (nonzeroCoeffs(signed.den).length === 0) return null;

  const numerator = nodeFromIntegerCoeffs(signed.num);
  const denominator = nodeFromIntegerCoeffs(signed.den);
  if (!numerator || !denominator) return null;
  return { numerator, denominator };
}

// ─── Antiderivative ───────────────────────────────────────────────────────────

function productNode(factors: MathNode[]): MathNode {
  let acc: MathNode = new math.ConstantNode(1);
  for (const f of factors) {
    acc = new math.OperatorNode('*', 'multiply', [acc, f]);
  }
  return acc;
}

function divideNode(num: MathNode, den: MathNode): MathNode {
  const divisor =
    den.type === 'ConstantNode' || den.type === 'SymbolNode'
      ? den
      : new math.ParenthesisNode(den);
  return new math.OperatorNode('/', 'divide', [num, divisor]);
}

function integrateTerm(term: PolyTerm, v: string): MathNode | null {
  let vDegree = 0;
  const constFactors: MathNode[] = [];
  for (const f of term.num) {
    if (f.type === 'SymbolNode' && (f as unknown as { name: string }).name === v) {
      vDegree += 1;
    } else if (referencesVar(f, v)) {
      return null; // post-expansion a v-factor is always the bare symbol — bail defensively
    } else {
      constFactors.push(f);
    }
  }
  // c·v^k → c·v^(k+1)/(k+1); constants (k=0) → c·v
  const vPow =
    vDegree === 0
      ? new math.SymbolNode(v)
      : new math.OperatorNode('^', 'pow', [
          new math.SymbolNode(v),
          new math.ConstantNode(vDegree + 1),
        ]);
  let result = productNode([...constFactors, vPow]);
  if (vDegree > 0) result = divideNode(result, new math.ConstantNode(vDegree + 1));
  for (const d of term.den) result = divideNode(result, d);
  return result;
}

/**
 * Symbolic antiderivative of a polynomial `node` in `v`. Assumes
 * {@link isPolynomialIn}; returns null only when expansion exceeds bounds.
 * The result is an un-simplified AST — callers serialize/simplify.
 */
export function polynomialAntiderivative(node: MathNode, v: string): MathNode | null {
  const terms = expandTerms(node, v);
  if (!terms) return null;
  let acc: MathNode | null = null;
  for (const t of terms) {
    const integrated = integrateTerm(t, v);
    if (!integrated) return null;
    acc = acc === null
      ? integrated
      : new math.OperatorNode('+', 'add', [acc, integrated]);
  }
  return acc ?? new math.ConstantNode(0);
}

// ─── Substitution (for polynomial limits) ─────────────────────────────────────

/** Replace every `v` SymbolNode with a parenthesized constant `value`. */
export function substituteConstant(node: MathNode, v: string, value: number): MathNode {
  return node.transform((n: MathNode) =>
    n.type === 'SymbolNode' && (n as unknown as { name: string }).name === v
      ? new math.ParenthesisNode(new math.ConstantNode(value))
      : n,
  );
}
