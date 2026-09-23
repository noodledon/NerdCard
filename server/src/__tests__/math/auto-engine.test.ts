import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autoEngine, __resetSympyBreaker } from '../../math/auto-engine.js';

/**
 * Wave-20 — 'auto' engine: SymPy-preferred with math.js fallback.
 *
 * fetch is stubbed to script the service: connection-refused simulates a
 * dead service, ok:false bodies simulate a live-but-stumped service, and
 * ok:true bodies simulate real answers. The 30s circuit-breaker is
 * observable through fetch call counts.
 */

const fetchMock = () => vi.mocked(fetch);

function sympyBody(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}
const sympyOk = (value: string) => ({ ok: true, supported: true, value, operation: 'integrate' });
const sympyNo = (reason: string) => ({ ok: false, supported: false, reason, operation: 'integrate' });

beforeEach(() => {
  __resetSympyBreaker();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('autoEngine — SymPy-preferred fallback (wave-20)', () => {
  it('returns the SymPy answer when the service responds ok', async () => {
    vi.stubGlobal('fetch', vi.fn(() => sympyBody(sympyOk('x**3/3'))));
    const result = await autoEngine.integrate('x^2', 'x');
    expect(result).toEqual({ ok: true, supported: true, value: 'x**3/3' });
    expect(fetchMock()).toHaveBeenCalledTimes(1);
  });

  it('falls back to mathjs when the service is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('ECONNREFUSED'))));
    const result = await autoEngine.integrate('x^2', 'x');
    // mathjs polynomial fast-path — real answer, not a stub.
    expect(result.ok).toBe(true);
    expect(result.supported).toBe(true);
    expect(String(result.value)).toContain('x ^ 3');
  });

  it('trips the circuit-breaker on transport failure — next call skips fetch', async () => {
    const mock = vi.fn(() => Promise.reject(new Error('ECONNREFUSED')));
    vi.stubGlobal('fetch', mock);
    await autoEngine.integrate('x^2', 'x');
    expect(mock).toHaveBeenCalledTimes(1);
    // Breaker is closed for 30s — this call is pure mathjs, no fetch at all.
    const second = await autoEngine.limit('x^2', 'x', 0);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(second.supported).toBe(true); // mathjs substitution fast-path
  });

  it('does NOT trip the breaker on a genuine unsupported answer', async () => {
    const mock = vi.fn(() => sympyBody(sympyNo('no antiderivative found')));
    vi.stubGlobal('fetch', mock);
    const first = await autoEngine.integrate('sin(x)/x', 'x');
    // mathjs also stubs non-polynomial integrate — SymPy's reason wins.
    expect(first.ok).toBe(false);
    expect(first.reason).toBe('no antiderivative found');
    await autoEngine.limit('x^2', 'x', 0);
    expect(mock).toHaveBeenCalledTimes(2); // still calling — service is alive
  });

  it('prefers mathjs when SymPy says unsupported but mathjs has a fast-path', async () => {
    vi.stubGlobal('fetch', vi.fn(() => sympyBody(sympyNo('unsupported form'))));
    const result = await autoEngine.integrate('x^2', 'x');
    expect(result.ok).toBe(true);
    expect(String(result.value)).toContain('x ^ 3');
  });

  it('keeps SymPy answers for rref/rank and falls back there too', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('ECONNREFUSED'))));
    const rref = await autoEngine.rref('[[1,2],[3,4]]');
    expect(rref.supported).toBe(true); // exact Fraction mathjs rref
    const rank = await autoEngine.rank('[[1,2],[3,4]]');
    expect(rank).toEqual({ ok: true, supported: true, value: '2' });
  });
});

describe('config sympyMode derivation (wave-20)', () => {
  it('maps unset/true/false/auto onto off/required/auto', async () => {
    for (const [env, want] of [
      [undefined, 'auto'],
      ['true', 'required'],
      ['required', 'required'],
      ['false', 'off'],
      ['off', 'off'],
      ['auto', 'auto'],
    ] as const) {
      vi.resetModules();
      if (env === undefined) vi.stubEnv('USE_SYMPY', '');
      else vi.stubEnv('USE_SYMPY', env);
      if (env === undefined) delete process.env.USE_SYMPY;
      const { sympyMode } = await import('../../config.js');
      expect(sympyMode).toBe(want);
      vi.unstubAllEnvs();
    }
  });
});
