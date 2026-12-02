import { describe, it, expect } from 'vitest';
import * as math from 'mathjs';
import {
  parseExpression,
  serialize,
  roundtrip,
  MathValidationError,
} from '../../math/expressions.js';
import {
  countTerms,
  countDistinctVariables,
  listVariables,
} from '../../math/counters.js';
import { shapeForDomain } from '../../math/linalg.js';
import {
  validateRational,
  validatePolynomial,
  validateTrig,
  validateExpLog,
  validateMatrix,
  validateByDomain,
} from '../../math/validation.js';

// ─── parseExpression ─────────────────────────────────────────────────────────

describe('parseExpression', () => {
  it('parses a valid expression', () => {
    const node = parseExpression('x^2 + 3*x');
    expect(node.type).toBe('OperatorNode');
  });

  it('throws MathValidationError on empty input', () => {
    expect(() => parseExpression('')).toThrow(MathValidationError);
  });

  it('throws MathValidationError on whitespace-only input', () => {
    expect(() => parseExpression('   ')).toThrow(MathValidationError);
  });

  it('throws MathValidationError on malformed syntax', () => {
    expect(() => parseExpression('x^')).toThrow(MathValidationError);
  });
});

// ─── serialize / roundtrip (capability matrix) ───────────────────────────────

describe('round-trip capability matrix (5/5)', () => {
  const samples = [
    '2*x^4 - 3*x^2 + 5', // polynomial
    'sin(x) + cos(x) + tan(x)', // trig
    '2^x + log10(x) + ln(x^2)', // exp/log
    'sin(x^2)', // composition (pre-substituted)
    '[[1,2],[3,4]]', // matrix
  ];

  for (const s of samples) {
    it(`round-trips: ${s}`, () => {
      const rt = roundtrip(s);
      expect(rt.equal).toBe(true);
      // canonical serialization is stable: re-serializing again matches
      expect(serialize(rt.reparsed)).toBe(rt.serialized);
    });
  }

  it('serialize uses a stable implicit-show / parenthesis-keep config', () => {
    // 2*x (not 2 x) and preserved parens
    expect(serialize(parseExpression('2*x^4 - 3*x^2 + 5'))).toBe(
      '2 * x ^ 4 - 3 * x ^ 2 + 5',
    );
  });
});

// ─── counters matrix ─────────────────────────────────────────────────────────

describe('counters', () => {
  it('countTerms counts top-level addition operands', () => {
    expect(countTerms(parseExpression('x^2 + 3*x + 1'))).toBe(3);
  });

  it('countTerms counts top-level binary subtraction operands', () => {
    expect(countTerms(parseExpression('x^2 - 3*x - 1'))).toBe(3);
    expect(countTerms(parseExpression('x - y - z'))).toBe(3);
    expect(countTerms(parseExpression('(x - y)'))).toBe(2);
  });

  it('countTerms unwraps parentheses before counting addition operands', () => {
    expect(countTerms(parseExpression('(x^2 + 3*x + 1)'))).toBe(3);
    expect(countTerms(parseExpression('((x + y) + z)'))).toBe(3);
    expect(countTerms(parseExpression('sin(x) + (cos(x) + tan(x))'))).toBe(3);
    expect(countTerms(parseExpression('(sin(x) + cos(y))'))).toBe(2);
  });

  it('countTerms unwraps parentheses before counting binary subtraction operands', () => {
    expect(countTerms(parseExpression('(x^2 - 3*x - 1)'))).toBe(3);
  });

  it('countTerms does not split unaryMinus of a sum', () => {
    expect(countTerms(parseExpression('-(x + y)'))).toBe(1);
  });

  it('countTerms returns 1 for a single (non-addition) term', () => {
    expect(countTerms(parseExpression('x^2'))).toBe(1);
    expect(countTerms(parseExpression('x^2 * 3'))).toBe(1);
    expect(countTerms(parseExpression('(x^2)'))).toBe(1);
  });

  it('countDistinctVariables excludes math.js constants', () => {
    expect(countDistinctVariables(parseExpression('x*y + z'))).toBe(3);
    // 3 + 2i → 2*i, "i" is the imaginary unit, NOT a variable
    expect(countDistinctVariables(parseExpression('3 + 2i'))).toBe(0);
  });

  it('listVariables returns all variable symbols (order-insensitive)', () => {
    const vars = listVariables(parseExpression('a*x + b*y'));
    expect([...vars].sort()).toEqual(['a', 'b', 'x', 'y']);
  });

  it('does not count pi/e/i as variables', () => {
    expect(countDistinctVariables(parseExpression('pi * x + e'))).toBe(1);
  });
});

// ─── validation matrix (valid paths) ─────────────────────────────────────────

describe('validation — valid inputs accepted', () => {
  it('polynomial x^5 + x (deg 5) accepted', () => {
    expect(validatePolynomial(parseExpression('x^5 + x'), { maxDegree: 5 }).ok).toBe(true);
  });

  it('polynomial allows multiple variables (doc example: x^2 + y)', () => {
    expect(validatePolynomial(parseExpression('x^2 + y'), { maxDegree: 5 }).ok).toBe(true);
  });

  it('trig sin(x) accepted; unofficial symbols are not legal trig terms', () => {
    expect(validateTrig(parseExpression('sin(x)'), { maxTerms: 6 }).ok).toBe(true);
    const nakedT = validateTrig(parseExpression('t'), { maxTerms: 6 });
    expect(nakedT.ok).toBe(false);
    expect(nakedT.reason).toMatch(/unofficial variable t/);
    expect(validateByDomain('trig', parseExpression('t')).ok).toBe(false);
    expect(validateByDomain('trig', parseExpression('sin(x)')).ok).toBe(true);
    const sinT = validateTrig(parseExpression('sin(t)'), { maxTerms: 6 });
    expect(sinT.ok).toBe(false);
    expect(sinT.reason).toMatch(/unofficial variable t/);
    const plusT = validateTrig(parseExpression('sin(x)+t'), { maxTerms: 6 });
    expect(plusT.ok).toBe(false);
    expect(plusT.reason).toMatch(/unofficial variable t/);
    expect(validateByDomain('trig', parseExpression('sin(t)')).ok).toBe(false);
    expect(validateTrig(parseExpression('sin(pi)'), { maxTerms: 6 }).ok).toBe(true);
    expect(validateTrig(parseExpression('sin(x)+e'), { maxTerms: 6 }).ok).toBe(true);
  });

  it('trig sin+cos+tan plus three official algebraic addends (6 terms) accepted', () => {
    expect(
      validateTrig(parseExpression('sin(x)+cos(x)+tan(x)+x+y+x1'), { maxTerms: 6 }).ok,
    ).toBe(true);
  });

  it('counts a product of six trig factors as the six-term cap, not one term', () => {
    expect(
      validateTrig(
        parseExpression('sin(x)*cos(x)*tan(x)*sin(y)*cos(y)*tan(y)'),
        { maxTerms: 6 },
      ).ok,
    ).toBe(true);
    const over = validateTrig(
      parseExpression('sin(x)*cos(x)*tan(x)*sin(y)*cos(y)*tan(y)*sin(z)'),
      { maxTerms: 6 },
    );
    expect(over.ok).toBe(false);
    expect(over.reason).toMatch(/too many terms: 7 > 6/);
  });

  it('does not treat an algebraic factor as an extra trig term', () => {
    expect(validateTrig(parseExpression('2*sin(x)'), { maxTerms: 6 }).ok).toBe(true);
    expect(validateTrig(parseExpression('x*y*x1*x2*x3*x4*x5'), { maxTerms: 6 }).ok).toBe(true);
    expect(
      validateTrig(parseExpression('2*sin(x)*cos(x)*tan(x)*sin(y)*cos(y)*tan(y)'), { maxTerms: 6 }).ok,
    ).toBe(true);
    expect(
      validateTrig(
        parseExpression('2*sin(x)*cos(x)*tan(x)*sin(y)*cos(y)*tan(y)*sin(z)'),
        { maxTerms: 6 },
      ).ok,
    ).toBe(false);
  });

  it('counts mixed sums and products of trig functions toward the cap', () => {
    expect(
      validateTrig(
        parseExpression('sin(x)*cos(x)+tan(x)+sin(y)+cos(y)+tan(y)'),
        { maxTerms: 6 },
      ).ok,
    ).toBe(true);
    expect(
      validateTrig(
        parseExpression('(sin(x)+cos(x))*(tan(x)+sin(y))*(cos(y)+tan(y)+sin(z))'),
        { maxTerms: 6 },
      ).ok,
    ).toBe(false);
  });

  it('does not let / or ^ hide extra trig functions past the six-term cap', () => {
    expect(validateTrig(parseExpression('sin(x)/cos(x)'), { maxTerms: 6 }).ok).toBe(true);
    expect(validateTrig(parseExpression('sin(x)^2'), { maxTerms: 6 }).ok).toBe(true);
    expect(
      validateTrig(
        parseExpression('sin(x)*cos(x)*tan(x)*sin(y)*cos(y)*tan(y)/2'),
        { maxTerms: 6 },
      ).ok,
    ).toBe(true);
    expect(
      validateTrig(
        parseExpression('(sin(x)*cos(x)*tan(x)*sin(y)*cos(y)*tan(y))^2'),
        { maxTerms: 6 },
      ).ok,
    ).toBe(true);
    const mixedDiv = validateTrig(
      parseExpression('sin(x)*cos(x)*tan(x)*sin(y)*cos(y)*tan(y)/sin(z)'),
      { maxTerms: 6 },
    );
    expect(mixedDiv.ok).toBe(false);
    expect(mixedDiv.reason).toMatch(/too many terms: 7 > 6/);
    const divChain = validateTrig(
      parseExpression('sin(x)/cos(x)/tan(x)/sin(y)/cos(y)/tan(y)/sin(z)'),
      { maxTerms: 6 },
    );
    expect(divChain.ok).toBe(false);
    expect(divChain.reason).toMatch(/too many terms: 7 > 6/);
    const powered = validateTrig(
      parseExpression('(sin(x)*cos(x)*tan(x)*sin(y)*cos(y)*tan(y)*sin(z))^2'),
      { maxTerms: 6 },
    );
    expect(powered.ok).toBe(false);
    expect(powered.reason).toMatch(/too many terms: 7 > 6/);
  });

  it('counts binary minus and unary minus without inflating algebraic factors', () => {
    expect(
      validateTrig(
        parseExpression('sin(x)-cos(x)-tan(x)-sin(y)-cos(y)-tan(y)'),
        { maxTerms: 6 },
      ).ok,
    ).toBe(true);
    expect(
      validateTrig(
        parseExpression('sin(x)-cos(x)-tan(x)-sin(y)-cos(y)-tan(y)-sin(z)'),
        { maxTerms: 6 },
      ).ok,
    ).toBe(false);
    expect(
      validateTrig(parseExpression('-sin(x)*cos(x)*tan(x)*sin(y)*cos(y)*tan(y)'), { maxTerms: 6 }).ok,
    ).toBe(true);
    expect(
      validateTrig(parseExpression('(-(sin(x)))'), { maxTerms: 6 }).ok,
    ).toBe(true);
  });

  it('exp/log expression accepted', () => {
    expect(validateExpLog(parseExpression('2^x + log10(x) + ln(x^2)'), { maxTerms: 10 }).ok).toBe(
      true,
    );
  });

  it('counts a product of ten exp/log factors as the ten-term cap, not one term', () => {
    const tenLogs =
      'ln(x)*ln(y)*ln(z)*ln(a)*ln(b)*ln(c)*ln(d)*ln(f)*ln(g)*ln(h)';
    expect(validateExpLog(parseExpression(tenLogs), { maxTerms: 10 }).ok).toBe(true);
    const over = validateExpLog(parseExpression(`${tenLogs}*ln(w)`), { maxTerms: 10 });
    expect(over.ok).toBe(false);
    expect(over.reason).toMatch(/too many terms: 11 > 10/);
  });

  it('does not treat an algebraic factor as an extra exp/log term', () => {
    expect(validateExpLog(parseExpression('2*ln(x)'), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression('a*b*c*d*e*f*g*h*i*j*k'), { maxTerms: 10 }).ok).toBe(
      true,
    );
    const tenExp = '2^x * 2^y * 2^z * 2^a * 2^b * 2^c * 2^d * 2^f * 2^g * 2^h';
    expect(validateExpLog(parseExpression(tenExp), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression(`3 * ${tenExp}`), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression(`${tenExp} * 2^w`), { maxTerms: 10 }).ok).toBe(false);
    expect(validateExpLog(parseExpression('x^2 * x^3 * x^4'), { maxTerms: 10 }).ok).toBe(true);
  });

  it('counts mixed sums and products of exp/log terms toward the cap', () => {
    expect(
      validateExpLog(
        parseExpression('ln(x)*ln(y)+ln(z)+ln(a)+ln(b)+ln(c)+ln(d)+ln(f)+ln(g)+ln(h)'),
        { maxTerms: 10 },
      ).ok,
    ).toBe(true);
    expect(
      validateExpLog(
        parseExpression('(ln(x)+ln(y))*(ln(z)+ln(a))*(ln(b)+ln(c))*(ln(d)+ln(f)+ln(g)+ln(h)+ln(w))'),
        { maxTerms: 10 },
      ).ok,
    ).toBe(false);
  });

  it('does not let / or ^ hide extra exp/log terms past the ten-term cap', () => {
    expect(validateExpLog(parseExpression('ln(x)/ln(y)'), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression('2^x / 10^y'), { maxTerms: 10 }).ok).toBe(true);
    const tenLogs =
      'ln(x)*ln(y)*ln(z)*ln(a)*ln(b)*ln(c)*ln(d)*ln(f)*ln(g)*ln(h)';
    expect(validateExpLog(parseExpression(`${tenLogs}/2`), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression(`(${tenLogs})^2`), { maxTerms: 10 }).ok).toBe(true);
    const mixedDiv = validateExpLog(parseExpression(`${tenLogs}/ln(w)`), { maxTerms: 10 });
    expect(mixedDiv.ok).toBe(false);
    expect(mixedDiv.reason).toMatch(/too many terms: 11 > 10/);
    const divChain = validateExpLog(
      parseExpression('ln(x)/ln(y)/ln(z)/ln(a)/ln(b)/ln(c)/ln(d)/ln(f)/ln(g)/ln(h)/ln(w)'),
      { maxTerms: 10 },
    );
    expect(divChain.ok).toBe(false);
    expect(divChain.reason).toMatch(/too many terms: 11 > 10/);
    const powered = validateExpLog(parseExpression(`(${tenLogs}*ln(w))^2`), { maxTerms: 10 });
    expect(powered.ok).toBe(false);
    expect(powered.reason).toMatch(/too many terms: 11 > 10/);
  });

  it('counts a logarithm raised to a power as two terms, not an exponential power', () => {
    expect(validateExpLog(parseExpression('ln(x)^2'), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression('(ln(x))^2'), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression('log10(x)^3'), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression('exp(x)^2'), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression('ln(x^2)'), { maxTerms: 10 }).ok).toBe(true);
    // Five (log^power) factors = 10 terms; a sixth is 12.
    const fivePow = 'ln(x)^2 * ln(y)^2 * ln(z)^2 * ln(a)^2 * ln(b)^2';
    expect(validateExpLog(parseExpression(fivePow), { maxTerms: 10 }).ok).toBe(true);
    const overPow = validateExpLog(parseExpression(`${fivePow} * ln(c)^2`), { maxTerms: 10 });
    expect(overPow.ok).toBe(false);
    expect(overPow.reason).toMatch(/too many terms: 12 > 10/);
  });

  it('counts nested exp/log FunctionNodes instead of treating the outer call as one term', () => {
    expect(validateExpLog(parseExpression('ln(ln(x))'), { maxTerms: 10 }).ok).toBe(true);
    const nested = 'ln(ln(ln(ln(ln(ln(ln(ln(ln(ln(ln(x)))))))))))';
    const r = validateExpLog(parseExpression(nested), { maxTerms: 10 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/too many terms: 11 > 10/);
  });

  it('counts binary minus and unary minus without inflating algebraic factors', () => {
    const tenDiff =
      'ln(x)-ln(y)-ln(z)-ln(a)-ln(b)-ln(c)-ln(d)-ln(f)-ln(g)-ln(h)';
    expect(validateExpLog(parseExpression(tenDiff), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression(`${tenDiff}-ln(w)`), { maxTerms: 10 }).ok).toBe(false);
    expect(
      validateExpLog(parseExpression('-ln(x)*ln(y)*ln(z)*ln(a)*ln(b)*ln(c)*ln(d)*ln(f)*ln(g)*ln(h)'), {
        maxTerms: 10,
      }).ok,
    ).toBe(true);
    expect(validateExpLog(parseExpression('(-(ln(x)))'), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression('e^x'), { maxTerms: 10 }).ok).toBe(true);
    expect(validateExpLog(parseExpression('(e)^(x)'), { maxTerms: 10 }).ok).toBe(true);
  });

  it('rational expression accepted', () => {
    expect(validateRational(parseExpression('x^2 + 1')).ok).toBe(true);
    expect(validateByDomain('rational', parseExpression('(x^2 + 1) / (x - 1)')).ok).toBe(true);
    expect(validateByDomain('rational', parseExpression('x^5 + y')).ok).toBe(true);
    expect(validateByDomain('rational', parseExpression('(x^5 + 1) / (y^5 + 1)')).ok).toBe(true);
  });

  it('matrix rectangular accepted', () => {
    expect(validateMatrix(parseExpression('[[1,2],[3,4]]')).ok).toBe(true);
  });

  it('accepts the matrix() form Matrix Weave writes', () => {
    expect(validateMatrix(parseExpression('matrix([1,0],[0,1])')).ok).toBe(true);
    expect(validateByDomain('matrix', parseExpression('matrix([1,0],[0,1])')).ok).toBe(true);
  });

  it('accepts a flat vector and rejects it as a matrix', () => {
    expect(validateByDomain('vector', parseExpression('[x, y]')).ok).toBe(true);
    expect(validateByDomain('vector', parseExpression('x + y')).ok).toBe(false);
    expect(validateMatrix(parseExpression('[x, y]')).ok).toBe(false);
  });

  it('validateByDomain dispatches correctly', () => {
    expect(validateByDomain('poly', parseExpression('x^3')).ok).toBe(true);
    expect(validateByDomain('trig', parseExpression('sin(x)')).ok).toBe(true);
    expect(validateByDomain('exp', parseExpression('exp(x)')).ok).toBe(true);
    expect(validateByDomain('log', parseExpression('ln(x)')).ok).toBe(true);
  });
});

// ─── validation matrix (INVALID inputs rejected with reason) ──────────────────

describe('validation — invalid inputs rejected', () => {
  it('rejects degree-6 polynomial', () => {
    const r = validatePolynomial(parseExpression('x^6 - 1'), { maxDegree: 5 });
    expect(r.ok).toBe(false);
    expect(typeof r.reason).toBe('string');
    expect(r.reason!.length).toBeGreaterThan(0);
  });

  it('rejects nested trig composition sin(cos(x))', () => {
    const r = validateTrig(parseExpression('sin(cos(x))'), { maxTerms: 6 });
    expect(r.ok).toBe(false);
    expect(typeof r.reason).toBe('string');
  });

  it('rejects bad-base log log_3(x)', () => {
    const r = validateExpLog(parseExpression('log_3(x)'), { maxTerms: 10 });
    expect(r.ok).toBe(false);
    expect(typeof r.reason).toBe('string');
  });

  it('rejects ragged matrix', () => {
    const r = validateMatrix(parseExpression('[[1,2],[3]]'));
    expect(r.ok).toBe(false);
    expect(typeof r.reason).toBe('string');
    expect(validateMatrix(parseExpression('matrix([1,2],[3])')).ok).toBe(false);
  });

  it('rejects polynomial with transcendental coefficient', () => {
    const r = validatePolynomial(parseExpression('sin(x) + 1'), { maxDegree: 5 });
    expect(r.ok).toBe(false);
  });

  it('rejects polynomial with degree >5 in any variable', () => {
    const r = validatePolynomial(parseExpression('x^6 + y'), { maxDegree: 5 });
    expect(r.ok).toBe(false);
    expect(typeof r.reason).toBe('string');
  });

  it('rejects nested power e^(x^x)', () => {
    const r = validateExpLog(parseExpression('e^(x^x)'), { maxTerms: 10 });
    expect(r.ok).toBe(false);
  });

  it('rejects a rational whose numerator exceeds degree 5', () => {
    const r = validateByDomain('rational', parseExpression('x^6 + y'));
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/numerator/);
    expect(r.reason).toMatch(/degree 6 exceeds max 5/);
  });

  it('rejects a rational whose denominator exceeds degree 5', () => {
    const r = validateByDomain('rational', parseExpression('(x + y) / (x^6 + 1)'));
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/denominator/);
    expect(r.reason).toMatch(/degree 6 exceeds max 5/);
  });

  it('judges unsimplified rationals after cancelling (x^6 / x is degree 5)', () => {
    expect(validateByDomain('rational', parseExpression('x^6 / x')).ok).toBe(true);
    expect(validateByDomain('rational', parseExpression('x^7 / x')).ok).toBe(false);
  });

  it.each(['-(x^6)/(y+1)', 'x^6 / -1', '-(x^6 + y)'])(
    'rejects unary-minus degree-6 rational %s',
    (expr) => {
      const rational = validateByDomain('rational', parseExpression(expr));
      expect(rational.ok).toBe(false);
      expect(rational.reason).toMatch(/degree 6 exceeds max 5/);
    },
  );

  it('rejects unary-minus degree-6 on a poly board too', () => {
    expect(validatePolynomial(parseExpression('-(x^6 + y)'), { maxDegree: 5 }).ok).toBe(false);
  });

  it('accepts a signed degree-5 rational and polynomial', () => {
    expect(validateByDomain('rational', parseExpression('-(x^5)/(y+1)')).ok).toBe(true);
    expect(validatePolynomial(parseExpression('-(x^5 + y)'), { maxDegree: 5 }).ok).toBe(true);
  });

  it('accepts polynomial coefficients at the ±5 bound', () => {
    expect(validatePolynomial(parseExpression('5*x^2 - 5*y + 4'), { maxDegree: 5 }).ok).toBe(true);
    expect(validatePolynomial(parseExpression('-5*x'), { maxDegree: 5 }).ok).toBe(true);
    expect(validatePolynomial(parseExpression('(x + 2)^2'), { maxDegree: 5 }).ok).toBe(true);
  });

  it('rejects a coefficient outside −5..5', () => {
    const r = validatePolynomial(parseExpression('6*x + y'), { maxDegree: 5 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/coefficient 6 is outside/);
  });

  it('rejects like terms that combine past ±5', () => {
    const r = validatePolynomial(parseExpression('x + x + x + x + x + x'), { maxDegree: 5 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/coefficient 6 is outside/);
  });

  it('rejects expanded binomial coefficients past ±5', () => {
    const r = validatePolynomial(parseExpression('(x + 3)^2'), { maxDegree: 5 });
    expect(r.ok).toBe(false);
    // x^2 + 6x + 9 — whichever monomial is visited first.
    expect(r.reason).toMatch(/coefficient (6|9) is outside/);
  });

  it('rejects a non-integer polynomial coefficient', () => {
    const r = validatePolynomial(parseExpression('x / 2'), { maxDegree: 5 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/must be integers/);
  });

  it('rejects a rational written on a polynomial board', () => {
    const r = validatePolynomial(parseExpression('1/(x-1)'), { maxDegree: 5 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/could not expand polynomial coefficients/);
  });

  it('rejects the zero polynomial', () => {
    const r = validatePolynomial(parseExpression('0'), { maxDegree: 5 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/zero polynomial/);
  });

  it('rejects a rational whose numerator coefficient is out of range', () => {
    const r = validateByDomain('rational', parseExpression('(6*x + 1) / (y + 1)'));
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/numerator/);
    expect(r.reason).toMatch(/coefficient 6 is outside/);
  });

  it('rejects a rational whose denominator coefficient is out of range', () => {
    const r = validateByDomain('rational', parseExpression('(x + 1) / (6 * y + 1)'));
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/denominator/);
    expect(r.reason).toMatch(/coefficient 6 is outside/);
  });

  it('accepts a rational whose denominator coefficients stay in range', () => {
    expect(validateByDomain('rational', parseExpression('(x + 1) / (2 * y + 1)')).ok).toBe(true);
  });

  it('accepts integer P/Q with a constant denominator (not a JS float)', () => {
    expect(validateByDomain('rational', parseExpression('x / 2')).ok).toBe(true);
    expect(validateByDomain('rational', parseExpression('(x + 1) / 2')).ok).toBe(true);
    expect(validateByDomain('rational', parseExpression('x / 3')).ok).toBe(true);
    expect(validateRational(parseExpression('x / 2')).ok).toBe(true);
  });

  it('still rejects x/2 on a polynomial board', () => {
    const r = validateByDomain('poly', parseExpression('x / 2'));
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/must be integers/);
  });

  it('rejects a binary-float coefficient written on a rational board', () => {
    expect(validateByDomain('rational', parseExpression('0.5 * x')).ok).toBe(false);
  });

  it('rejects an unexpandable polynomial coefficient tree', () => {
    const r = validatePolynomial(parseExpression('(p+q+r+s+t+u)^5'), { maxDegree: 5 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/could not expand polynomial coefficients/);
  });
});

describe('shapeForDomain', () => {
  it('ignores scalar domains and nested vectors', () => {
    expect(shapeForDomain('poly', parseExpression('x + y'))).toEqual({});
    expect(shapeForDomain('vector', parseExpression('[[1, 0], [0, 1]]'))).toEqual({});
  });

  it('does not call a ragged numeric matrix singular', () => {
    expect(shapeForDomain('matrix', parseExpression('[[1, 2], [3]]'))).toEqual({
      dimension: 2,
      isSingular: false,
    });
  });
});
