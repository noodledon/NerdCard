import type { MathNode } from 'mathjs';

/**
 * T8 (contract) — Expression counters.
 *
 * Small pure helpers that the T9 complexity walker (and T8's validators) depend
 * on. Kept as the SINGLE SOURCE OF TRUTH for variable/term collection so the
 * walker never recomputes them.
 *
 * Pure: no Colyseus imports, no IO. Operates on math.js `MathNode` only.
 */

/**
 * Math.js SymbolNode names that are built-in constants, NOT gameplay variables.
 * These must never be counted as distinct variables in the complexity walker.
 */
export const CONSTANT_SYMBOLS = new Set<string>([
  'pi',
  'e',
  'phi',
  'gamma',
  'tau',
  'i',
  'INF',
  'NaN',
  'true',
  'false',
]);

function symbolName(node: MathNode): string | undefined {
  return (node as unknown as { name?: string }).name;
}

function opOf(node: MathNode): string | undefined {
  return (node as unknown as { op?: string }).op;
}

/** Same peel as domain validators: `(x + y)` is an addition, not one atom. */
function unwrapParens(node: MathNode): MathNode {
  return node.type === 'ParenthesisNode'
    ? unwrapParens((node as unknown as { content: MathNode }).content)
    : node;
}

/**
 * Collect the distinct variable symbol names referenced by a parsed expression.
 *
 * A symbol counts as a variable iff:
 *  - it is NOT a built-in constant (see {@link CONSTANT_SYMBOLS}), and
 *  - it is NOT a function-name reference — the SymbolNode at path `"fn"` inside a
 *    FunctionNode (e.g. the `f` in `f(x)` or the `sin` in `sin(x)`).
 *
 * The math.js `traverse` visitor reports the function-name SymbolNode of every
 * FunctionNode at path `"fn"` (verified for both top-level and nested calls such
 * as `g(f(x))`), so a simple `path !== 'fn'` filter excludes them correctly.
 */
export function listVariables(node: MathNode): string[] {
  const vars = new Set<string>();
  node.traverse((child, path) => {
    if (child.type === 'SymbolNode' && path !== 'fn') {
      const name = symbolName(child);
      if (name && !CONSTANT_SYMBOLS.has(name)) {
        vars.add(name);
      }
    }
  });
  return [...vars];
}

/** Number of distinct variable symbols in the expression. */
export function countDistinctVariables(node: MathNode): number {
  return listVariables(node).length;
}

function fnOf(node: MathNode): string | undefined {
  const fn = (node as unknown as { fn?: unknown }).fn;
  return typeof fn === 'string' ? fn : undefined;
}

/**
 * Top-level addition / binary subtraction (not unaryMinus).
 * Official complexity §8.2 counts each additional term beyond the first, and
 * subtracted addends are still terms: `x^2 - 3*x - 1` has three of them.
 */
function isTermChain(node: MathNode): boolean {
  if (node.type !== 'OperatorNode') return false;
  const op = opOf(node);
  if (op === '+') return true;
  // Binary subtraction is a term chain; unaryMinus is not (do not peel `-(x+y)`).
  if (op === '-') return fnOf(node) !== 'unaryMinus';
  return false;
}

/**
 * Count the top-level addition and binary-subtraction operands of an expression.
 *
 * Walks the top-level chain of `OperatorNode` with `op === '+'` or binary
 * `op === '-'` and counts the leaf operands (each sub-expression that is not
 * itself a `+`/`-` chain counts as one term). Parentheses are unwrapped at
 * every step so `(x + y)`, `(x - y)`, and `sin(x) + (cos(x) + tan(x))` match
 * the domain validators' `unwrapParens` walk. Unary minus is not a splitter:
 * `-(x + y)` stays one term. If the unwrapped root is not a top-level
 * addition/subtraction chain, the expression is a single term → returns 1.
 *
 * Examples:
 *   "x"                 -> 1
 *   "x^2 + 3*x"         -> 2
 *   "x^2 - 3*x - 1"     -> 3
 *   "x*y + z + 1"       -> 3
 *   "(x^2 + 3*x + 1)"   -> 3
 *   "(x^2 - 3*x - 1)"   -> 3
 *   "-(x + y)"          -> 1   (unaryMinus of a sum, not a term chain)
 *   "sin(x)"            -> 1   (root is a FunctionNode, not '+'/'-')
 *   "[[1,2],[3,4]]"     -> 1   (root is an ArrayNode, not '+'/'-')
 */
export type SignedTerm = {
  sign: '+' | '-';
  node: MathNode;
};

/**
 * Top-level terms in `countTerms` order, with the sign that attaches each
 * one in a sum/difference. `a - (b + c)` is `+a, -b, -c`; `-(x + y)` stays
 * one term because unaryMinus is not a splitter.
 */
export function listSignedTerms(node: MathNode): SignedTerm[] {
  const terms: SignedTerm[] = [];
  const collect = (n: MathNode, sign: '+' | '-'): void => {
    const u = unwrapParens(n);
    if (isTermChain(u)) {
      const op = opOf(u);
      const args = (u as unknown as { args: MathNode[] }).args;
      if (op === '+') {
        for (const arg of args) collect(arg, sign);
        return;
      }
      collect(args[0], sign);
      const flipped: '+' | '-' = sign === '+' ? '-' : '+';
      for (let i = 1; i < args.length; i += 1) collect(args[i], flipped);
      return;
    }
    terms.push({ sign, node: u });
  };
  collect(node, '+');
  return terms;
}

export function countTerms(node: MathNode): number {
  return listSignedTerms(node).length;
}
