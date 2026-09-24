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
    expect(a.hp10).toBe(50);
    expect(b.hp10).toBe(300);
    expect(result.redistributions).toEqual([]);
  });

  it('redistributes the nominator half to an opponent that beats its value', () => {
    const a = { id: 'A', hp10: 101, lastForceValue: 60, boards: [{}] };
    const b = { id: 'B', hp10: 200, lastForceValue: 80, boards: [{}] };
    const result = forceEval({ players: [a, b] }, { nominatorId: 'A' });
    expect(result.winner).toBeUndefined();
    expect(result.nominatorBoardDestroyed).toBe(true);
    expect(a.hp10).toBe(51);
    expect(b.hp10).toBe(250);
    expect(result.redistributions).toEqual([{ from: 'A', to: 'B', hp10Transferred: 50 }]);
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
    expect(b.hp10).toBe(100);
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
    expect(a.hp10).toBe(50);
  });
});
