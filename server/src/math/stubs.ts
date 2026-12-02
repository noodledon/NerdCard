import type { EngineResult } from './engine.js';

export const INTEGRATE_STUB: EngineResult = {
  ok: false,
  supported: false,
  reason: 'Not implemented in v1 — math.js polynomial fast-path only; SymPy covers the rest when USE_SYMPY is auto/true',
};

export const LIMIT_STUB: EngineResult = {
  ok: false,
  supported: false,
  reason: 'Not implemented in v1 — math.js polynomial fast-path only; SymPy covers the rest when USE_SYMPY is auto/true',
};
