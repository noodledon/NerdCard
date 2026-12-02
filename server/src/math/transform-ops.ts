import * as math from 'mathjs';
import {
  is2DMatrixExpression,
  is2DVectorExpression,
  isMatrixExpression,
  isVectorExpression,
} from './linalg.js';
import { matrixFractionsToString, parseMatrixToFractions } from './rref.js';

const STUB_PATTERN = /Not implemented in v1/;

export type ProductOutcome =
  | { kind: 'value'; value: unknown }
  | { kind: 'stub'; reason: string }
  | { kind: 'unsupported'; reason: string }
  | { kind: 'mismatch' }
  | { kind: 'throw'; error: unknown };

function parseVectorToFractions(expression: string): math.Fraction[] | null {
  let value: unknown;
  try {
    value = math.evaluate(expression.trim());
  } catch {
    return null;
  }
  const arr = (math.isMatrix(value) ? (value as math.Matrix).toArray() : value) as unknown;
  if (!Array.isArray(arr) || arr.length === 0) return null;
  if (arr.some((cell) => Array.isArray(cell))) return null;
  const out: math.Fraction[] = [];
  for (const cell of arr) {
    const n = typeof cell === 'number' ? cell : Number(cell);
    if (!Number.isFinite(n)) return null;
    out.push(math.fraction(n));
  }
  return out;
}

function multiplyMatrices(left: math.Fraction[][], right: math.Fraction[][]): math.Fraction[][] {
  const rows = left.length;
  const inner = right.length;
  const cols = right[0]?.length ?? 0;
  if (rows === 0 || inner === 0 || cols === 0) {
    throw new Error('dimension mismatch');
  }
  if (left.some((row) => row.length !== inner) || right.some((row) => row.length !== cols)) {
    throw new Error('dimension mismatch');
  }
  const product: math.Fraction[][] = [];
  for (let i = 0; i < rows; i++) {
    const row: math.Fraction[] = [];
    for (let j = 0; j < cols; j++) {
      let acc = math.fraction(0);
      for (let k = 0; k < inner; k++) {
        acc = math.add(acc, math.multiply(left[i]![k]!, right[k]![j]!)) as math.Fraction;
      }
      row.push(acc);
    }
    product.push(row);
  }
  return product;
}

function multiplyMatrixVector(left: math.Fraction[][], vector: math.Fraction[]): math.Fraction[] {
  const cols = left[0]?.length ?? 0;
  if (cols !== vector.length) throw new Error('dimension mismatch');
  return left.map((row) => {
    let acc = math.fraction(0);
    for (let k = 0; k < cols; k++) {
      acc = math.add(acc, math.multiply(row[k]!, vector[k]!)) as math.Fraction;
    }
    return acc;
  });
}

function fractionsToVectorLiteral(cells: math.Fraction[]): string {
  return `[${cells.map((cell) => cell.toFraction()).join(', ')}]`;
}

function productCandidateFromUnknown(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ['product', 'value', 'matrix', 'vector', 'result']) {
    const candidate = record[key];
    if (typeof candidate === 'string') return candidate;
  }
  return undefined;
}

/**
 * Board-safe matrix or vector from a multiply result. Fraction helpers emit
 * `matrix(...)` / `[...]`. SymPy-shaped payloads may be JSON
 * `{product: "Matrix([[...]])"}` or a bare `Matrix([[...]])`.
 */
export function productToCanonicalExpression(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') {
    const trimmed = value.trim();
    if (isMatrixExpression(trimmed) || isVectorExpression(trimmed)) return trimmed;
    const wrapped = /^Matrix\(([\s\S]*)\)$/.exec(trimmed);
    const inner = wrapped ? wrapped[1].trim() : trimmed;
    const matrixSource = isMatrixExpression(inner) ? inner : inner;
    const asMatrix = inner.startsWith('[[') || isMatrixExpression(inner)
      ? parseMatrixToFractions(matrixSource)
      : null;
    if (asMatrix) {
      if (asMatrix.length > 0 && asMatrix.every((row) => row.length === 1)) {
        return fractionsToVectorLiteral(asMatrix.map((row) => row[0]!));
      }
      return matrixFractionsToString(asMatrix);
    }
    if (isVectorExpression(inner)) return inner;
    try {
      return productToCanonicalExpression(JSON.parse(trimmed) as unknown);
    } catch {
      return undefined;
    }
  }
  const extracted = productCandidateFromUnknown(value);
  if (extracted === undefined || extracted === value) return undefined;
  return productToCanonicalExpression(extracted);
}

/**
 * Left-multiply a live 2-D matrix/vector by a fixed 2×2 operator.
 * Fail closed on dimension mismatch.
 */
export function leftMultiply2D(operator: string, target: string): ProductOutcome {
  const T = parseMatrixToFractions(operator);
  if (!T || T.length !== 2 || T[0]?.length !== 2) {
    return { kind: 'unsupported', reason: 'transform operator unavailable' };
  }
  try {
    if (is2DMatrixExpression(target)) {
      const A = parseMatrixToFractions(target);
      if (!A) return { kind: 'throw', error: new Error('unreadable matrix') };
      if (A.length !== 2 || A[0]?.length !== 2 || A[0].length !== T[0].length) {
        return { kind: 'mismatch' };
      }
      return { kind: 'value', value: matrixFractionsToString(multiplyMatrices(T, A)) };
    }
    if (is2DVectorExpression(target)) {
      const v = parseVectorToFractions(target);
      if (!v) return { kind: 'throw', error: new Error('unreadable vector') };
      if (v.length !== 2) return { kind: 'mismatch' };
      return { kind: 'value', value: fractionsToVectorLiteral(multiplyMatrixVector(T, v)) };
    }
    return { kind: 'mismatch' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (STUB_PATTERN.test(message)) return { kind: 'stub', reason: message };
    if (/dimension mismatch/i.test(message)) return { kind: 'mismatch' };
    return { kind: 'throw', error };
  }
}
