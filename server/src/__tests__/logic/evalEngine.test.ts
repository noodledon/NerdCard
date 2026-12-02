import { describe, expect, it } from 'vitest';
import { evaluate, forceEval } from '../../logic/evalEngine.js';
import type { ForceEvalBoard } from '../../logic/evalEngine.js';

describe('evaluation engine', () => {
  it('substitutes one VVC value into every variable and computes scaled HP', () => {
    expect(evaluate({ expression: 'x^2 + y' }, 0, 2)).toEqual({
      value: 6,
      complexity: 3,
      hpGain10: 10,
      undefined: false,
    });
  });

  it('reports non-finite evaluations as undefined', () => {
    const result = evaluate({ expression: '1 / 0' }, 0, 2);
    expect(result.undefined).toBe(true);
    expect(result.hpGain10).toBe(0);
  });

  it('requires strict domination beyond epsilon', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 60, boards: [{}] };
    const b = { id: 'B', hp10: 300, lastForceValue: 30, boards: [{}] };
    const result = forceEval({ players: [a, b] }, { nominatorId: 'A' });
    expect(result.winner).toBeUndefined();
    expect(result.nominatorBoardDestroyed).toBe(true);
    // §8.4: first half (50) even among all (25/25); nobody beat A so A keeps
    // the remaining 50. A=75, B=325.
    expect(a.hp10).toBe(75);
    expect(b.hp10).toBe(325);
    expect(result.redistributions).toEqual([{ from: 'A', to: 'B', hp10Transferred: 25 }]);
  });

  it('splits the first half among all and the rest among those who beat the initiator', () => {
    const a = { id: 'A', hp10: 101, lastForceValue: 60, boards: [{}] };
    const b = { id: 'B', hp10: 200, lastForceValue: 80, boards: [{}] };
    const result = forceEval({ players: [a, b] }, { nominatorId: 'A' });
    expect(result.winner).toBeUndefined();
    expect(result.nominatorBoardDestroyed).toBe(true);
    // first half 50 → 25/25; remaining 51 to B (the only beater). A=25, B=276.
    expect(a.hp10).toBe(25);
    expect(b.hp10).toBe(276);
    expect(result.redistributions).toEqual([{ from: 'A', to: 'B', hp10Transferred: 76 }]);
  });

  it('pins the domination threshold at strictly more than 2x', () => {
    // Mutation-testing gap (wave-21): every prior pair was far past or far
    // short of 2x, so 3x/1.5x mutants survived. Band cases pin the constant:
    // 70 > 2*30 dominates; 65 > 2*33=66 does not; 66 vs 33 is a tie → no.
    const win = forceEval(
      { players: [
        { id: 'A', hp10: 100, lastForceValue: 70, boards: [{}] },
        { id: 'B', hp10: 100, lastForceValue: 30, boards: [{}] },
      ] },
      { nominatorId: 'A' },
    );
    expect(win.winner).toBe('A');

    const lose = forceEval(
      { players: [
        { id: 'A', hp10: 100, lastForceValue: 65, boards: [{}] },
        { id: 'B', hp10: 100, lastForceValue: 33, boards: [{}] },
      ] },
      { nominatorId: 'A' },
    );
    expect(lose.winner).toBeUndefined();
    expect(lose.nominatorBoardDestroyed).toBe(true);

    const tie = forceEval(
      { players: [
        { id: 'A', hp10: 100, lastForceValue: 66, boards: [{}] },
        { id: 'B', hp10: 100, lastForceValue: 33, boards: [{}] },
      ] },
      { nominatorId: 'A' },
    );
    expect(tie.winner).toBeUndefined();
  });

  it('declares the dominator the winner without transferring HP', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 100, boards: [{}] };
    const b = { id: 'B', hp10: 305, lastForceValue: 30, boards: [{}] };
    const result = forceEval({ players: [a, b] }, { nominatorId: 'A' });
    expect(result.winner).toBe('A');
    // Domination wins outright — no HP moves and no board is destroyed.
    expect(result.redistributions).toEqual([]);
    expect(result.nominatorBoardDestroyed).toBe(false);
    expect(a.hp10).toBe(100);
    expect(b.hp10).toBe(305);
  });
});

describe('evaluation engine — guard mutants', () => {
  it('marks Infinity evaluations undefined with a finite-number reason', () => {
    const result = evaluate({ expression: '1 / 0' }, 0, 2);
    expect(result.undefined).toBe(true);
    expect(result.reason).toMatch(/finite/);
  });

  it('affects the nominated player, not the first in the list', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 60, boards: [{} as ForceEvalBoard] };
    const b = { id: 'B', hp10: 200, lastForceValue: 60, boards: [{} as ForceEvalBoard] };
    const result = forceEval({ players: [a, b] }, { nominatorId: 'B' });
    expect(result.nominatorBoardDestroyed).toBe(true);
    expect(b.boards![0].destroyed).toBe(true);
    expect(a.boards![0].destroyed).toBeUndefined();
    // B nominated with 200; first half 100 split 50/50, remaining 100 stays
    // with B (A did not exceed). B=150, A would be 150.
    expect(b.hp10).toBe(150);
    expect(a.hp10).toBe(150);
  });

  it('no-ops on an unknown nominator id', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 60, boards: [{} as ForceEvalBoard] };
    const result = forceEval({ players: [a] }, { nominatorId: 'ghost' });
    expect(result).toEqual({ nominatorBoardDestroyed: false, redistributions: [] });
    expect(a.boards![0].destroyed).toBeUndefined();
    expect(a.hp10).toBe(100);
  });

  it('cannot dominate with zero opponents', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 60, boards: [{} as ForceEvalBoard] };
    const result = forceEval({ players: [a] }, { nominatorId: 'A' });
    expect(result.winner).toBeUndefined();
    expect(result.nominatorBoardDestroyed).toBe(true);
  });

  it('marks the nominator board destroyed on the board object itself', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 60, boards: [{} as ForceEvalBoard] };
    const b = { id: 'B', hp10: 300, lastForceValue: 30, boards: [{} as ForceEvalBoard] };
    forceEval({ players: [a, b] }, { nominatorId: 'A' });
    expect(a.boards![0].destroyed).toBe(true);
    expect(a.boards![0].isActive).toBe(false);
  });

  it('completes without throwing when the nominator has no boards', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 60, boards: [] as ForceEvalBoard[] };
    const b = { id: 'B', hp10: 300, lastForceValue: 30, boards: [{} as ForceEvalBoard] };
    const result = forceEval({ players: [a, b] }, { nominatorId: 'A' });
    expect(result.nominatorBoardDestroyed).toBe(true);
    expect(a.hp10).toBe(75);
  });
});

describe('evaluation engine — multiplayer force eval (§8.4)', () => {
  it('splits the first half among three and the rest among both beaters', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 10, boards: [{}] };
    const b = { id: 'B', hp10: 0, lastForceValue: 20, boards: [{}] };
    const c = { id: 'C', hp10: 0, lastForceValue: 30, boards: [{}] };
    const result = forceEval({ players: [a, b, c] }, { nominatorId: 'A' });
    expect(result.winner).toBeUndefined();
    expect(result.nominatorBoardDestroyed).toBe(true);
    // first 50 among A,B,C → 17, 17, 16 (remainder to earliest ids);
    // remaining 50 among B,C → 25 each. A=17, B=42, C=41.
    expect(a.hp10).toBe(17);
    expect(b.hp10).toBe(42);
    expect(c.hp10).toBe(41);
    expect(result.redistributions).toEqual([
      { from: 'A', to: 'B', hp10Transferred: 42 },
      { from: 'A', to: 'C', hp10Transferred: 41 },
    ]);
  });

  it('gives the remaining half only to the player who beat the initiator', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 40, boards: [{}] };
    const b = { id: 'B', hp10: 10, lastForceValue: 50, boards: [{}] };
    const c = { id: 'C', hp10: 10, lastForceValue: 10, boards: [{}] };
    forceEval({ players: [a, b, c] }, { nominatorId: 'A' });
    // first 50 → 17, 17, 16; remaining 50 to B only.
    expect(a.hp10).toBe(17);
    expect(b.hp10).toBe(10 + 17 + 50);
    expect(c.hp10).toBe(10 + 16);
  });

  it('returns the remaining half to the initiator when nobody beats them', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 80, boards: [{}] };
    const b = { id: 'B', hp10: 0, lastForceValue: 50, boards: [{}] };
    const c = { id: 'C', hp10: 0, lastForceValue: 40, boards: [{}] };
    forceEval({ players: [a, b, c] }, { nominatorId: 'A' });
    // first 50 → 17, 17, 16; remaining 50 stays with A. 80 is not > 2×50.
    expect(a.hp10).toBe(67);
    expect(b.hp10).toBe(17);
    expect(c.hp10).toBe(16);
  });
});
