import { mathjsEngine } from './mathjs-engine.js';
import { sympyEngine } from './sympy-engine.js';
import type { EngineResult, MathEngine } from './engine.js';

/**
 * Wave-20 'auto' engine — SymPy-preferred with math.js fallback.
 *
 * Per call: try the SymPy service; on ANY failure fall back to the mathjs
 * implementation (strict capability subset — polynomial fast-paths for
 * integrate/limit, exact Fraction rref/rank). A transport-level failure
 * ('computation error' from sympy-engine's fetch wrapper) trips a 30s
 * circuit-breaker so a dead service stalls one call per window, not every
 * call; the breaker auto-recovers when the service comes back.
 *
 * Genuine {ok:false, supported:false} answers (service responded but can't
 * compute) also fall back — mathjs occasionally covers a polynomial case —
 * and return SymPy's more informative reason when mathjs can't help either.
 */

const DOWN_WINDOW_MS = 30_000;
let sympyDownUntil = 0;

/** Test hook — reset the circuit-breaker between cases. */
export function __resetSympyBreaker(): void {
  sympyDownUntil = 0;
}

async function prefer<T extends unknown[]>(
  label: string,
  sympyCall: (...args: T) => Promise<EngineResult>,
  mathjsCall: (...args: T) => EngineResult,
  ...args: T
): Promise<EngineResult> {
  if (Date.now() < sympyDownUntil) return mathjsCall(...args);
  const remote = await sympyCall(...args);
  if (remote.ok) return remote;
  if (remote.reason === 'computation error') {
    sympyDownUntil = Date.now() + DOWN_WINDOW_MS;
    console.info(`[mathEngine] SymPy unreachable during ${label} — math.js fallback for ${DOWN_WINDOW_MS / 1000}s`);
  }
  const local = mathjsCall(...args);
  return local.supported ? local : remote;
}

export const autoEngine: MathEngine = {
  ...mathjsEngine,

  integrate: (expr: string, variable: string) =>
    prefer('integrate', sympyEngine.integrate, mathjsEngine.integrate, expr, variable),

  limit: (expr: string, variable: string, approach: number | string) =>
    prefer('limit', sympyEngine.limit, mathjsEngine.limit, expr, variable, approach),

  rref: (matrix: string) =>
    prefer('rref', sympyEngine.rref, mathjsEngine.rref, matrix),

  rank: (matrix: string) =>
    prefer('rank', sympyEngine.rank, mathjsEngine.rank, matrix),
};
