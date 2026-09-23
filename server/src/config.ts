/**
 * SymPy service mode — wave-20 makes 'auto' the default so a running
 * service is preferred without becoming a hard dependency:
 * - 'required' (USE_SYMPY=true): strict hybrid — every integrate/limit/
 *   rref/rank call goes to the service, failures surface as errors. Used by
 *   dev:sympy / test-with-sympy.sh where silent fallback would mask a dead
 *   service.
 * - 'off' (USE_SYMPY=false): pure math.js.
 * - 'auto' (unset/anything else): resilient hybrid — SymPy per call, math.js
 *   fallback on failure, 30s circuit-breaker on transport errors so a dead
 *   service doesn't stall every play (math/auto-engine.ts).
 */
export type SympyMode = 'off' | 'auto' | 'required';
const rawSympyMode = (process.env.USE_SYMPY ?? 'auto').toLowerCase();
export const sympyMode: SympyMode =
  rawSympyMode === 'true' || rawSympyMode === 'required'
    ? 'required'
    : rawSympyMode === 'false' || rawSympyMode === 'off'
      ? 'off'
      : 'auto';
export const sympyUrl: string = process.env.SYMPY_URL ?? 'http://localhost:2569';

const envBridgePort = Number.parseInt(process.env.BRIDGE_PORT ?? '', 10);
export const bridgePort: number = Number.isNaN(envBridgePort) ? 2568 : envBridgePort;
