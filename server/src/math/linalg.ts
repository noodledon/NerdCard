import * as math from 'mathjs';
import type { MathNode } from 'mathjs';
import { parseExpression } from './expressions.js';

/**
 * Linear-algebra expression predicates — T-wave-8 LA cards.
 *
 * Board expressions stay strings on the wire/schema; LA boards carry one of
 * two canonical matrix forms:
 *   - `matrix([1,0],[0,1])` — what mathjsEngine emits (see matrixToString)
 *     and what the Matrix Weave catalog card stores as effectParams.expr
 *   - `[[1,0],[0,1]]` — a nested mathjs array literal
 * A flat `[1, 0]` vector literal is NOT a matrix for these purposes.
 *
 * Pure: no Colyseus imports. mathjs AST inspection only.
 */

function arrayItems(node: MathNode): MathNode[] | undefined {
  if (node.type !== 'ArrayNode') return undefined;
  return (node as unknown as { items?: MathNode[] }).items;
}

/** Row nodes of a matrix-structured AST, or undefined for scalars/vectors. */
export function matrixRowNodes(node: MathNode): MathNode[] | undefined {
  if (node.type === 'FunctionNode') {
    const fn = (node as unknown as { fn?: { name?: string } }).fn;
    if (fn?.name !== 'matrix') return undefined;
    const args = (node as unknown as { args?: MathNode[] }).args ?? [];
    return args.length > 0 && args.every((arg) => arg.type === 'ArrayNode') ? args : undefined;
  }
  const items = arrayItems(node);
  if (items && items.length > 0 && items.every((item) => item.type === 'ArrayNode')) {
    return items;
  }
  return undefined;
}

/** True when the expression parses to a 2-D matrix literal or `matrix(...)` call. */
export function isMatrixExpression(expression: string): boolean {
  try {
    return matrixRowNodes(parseExpression(expression)) !== undefined;
  } catch {
    return false;
  }
}

/** True when the expression parses to a flat vector literal such as `[1, 0]`. */
export function isVectorExpression(expression: string): boolean {
  try {
    return vectorItemCount(parseExpression(expression)) !== undefined;
  } catch {
    return false;
  }
}

/**
 * Row count of a matrix expression — the board `dimension` marker for LA
 * boards (rank for the non-singular catalog matrices). Undefined when the
 * expression isn't a matrix.
 */
export function matrixRowCount(expression: string): number | undefined {
  try {
    const rows = matrixRowNodes(parseExpression(expression));
    return rows ? rows.length : undefined;
  } catch {
    return undefined;
  }
}

/** Column count of a rectangular matrix expression, or undefined. */
export function matrixColumnCount(expression: string): number | undefined {
  try {
    const rows = matrixRowNodes(parseExpression(expression));
    if (!rows || rows.length === 0) return undefined;
    const widths = rows.map((row) => arrayItems(row)?.length);
    if (widths.some((width) => width === undefined || width === 0)) return undefined;
    const cols = widths[0];
    if (cols === undefined || widths.some((width) => width !== cols)) return undefined;
    return cols;
  } catch {
    return undefined;
  }
}

/** Square 2×2 matrix literal — the domain of the §7.3 named transforms. */
export function is2DMatrixExpression(expression: string): boolean {
  return matrixRowCount(expression) === 2 && matrixColumnCount(expression) === 2;
}

/** Flat 2-vector literal such as `[1, 0]`. */
export function is2DVectorExpression(expression: string): boolean {
  try {
    return vectorItemCount(parseExpression(expression)) === 2;
  } catch {
    return false;
  }
}

/** Length of a flat vector literal, or undefined when the node is not one. */
export function vectorItemCount(node: MathNode): number | undefined {
  const items = arrayItems(node);
  if (!items || items.length === 0) return undefined;
  if (items.some((item) => item.type === 'ArrayNode')) return undefined;
  return items.length;
}

function constantEntry(node: MathNode): number | undefined {
  if (node.type !== 'ConstantNode') return undefined;
  const value = (node as unknown as { value?: unknown }).value;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Numeric grid of a matrix literal, or undefined when any entry is not a
 * finite constant (a symbolic matrix is not scored as singular here).
 */
function numericMatrix(node: MathNode): number[][] | undefined {
  const rows = matrixRowNodes(node);
  if (!rows || rows.length === 0) return undefined;
  const grid: number[][] = [];
  for (const row of rows) {
    const items = arrayItems(row);
    if (!items || items.length === 0) return undefined;
    const numbers: number[] = [];
    for (const item of items) {
      const value = constantEntry(item);
      if (value === undefined) return undefined;
      numbers.push(value);
    }
    grid.push(numbers);
  }
  return grid;
}

/**
 * Square numeric matrices with det ≈ 0 are singular. Non-square numeric
 * matrices are not flagged (same contract as MatrixCommand). Symbolic
 * entries return undefined — the caller leaves the board unmarked.
 */
export function constantMatrixSingular(node: MathNode): boolean | undefined {
  const grid = numericMatrix(node);
  if (!grid) return undefined;
  const cols = grid[0]?.length ?? 0;
  if (cols === 0) return undefined;
  if (grid.some((row) => row.length !== cols)) return undefined;
  if (grid.length !== cols) return false;
  try {
    const raw = math.det(grid as never);
    const value = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(value)) return undefined;
    return Math.abs(value) < 1e-9;
  } catch {
    return undefined;
  }
}

/**
 * Rank and singularity implied by a just-built expression. Scalar domains
 * return nothing — their dimension stays 0, which the win engine treats as
 * "not a vector space" (only vector/matrix domain + dimension 0 is dim0).
 */
export function shapeForDomain(
  domain: string,
  node: MathNode,
): { dimension?: number; isSingular?: boolean } {
  if (domain === 'vector') {
    const count = vectorItemCount(node);
    return count !== undefined ? { dimension: count } : {};
  }
  if (domain === 'matrix') {
    const rows = matrixRowNodes(node);
    return {
      ...(rows && rows.length > 0 ? { dimension: rows.length } : {}),
      isSingular: constantMatrixSingular(node) === true,
    };
  }
  return {};
}
