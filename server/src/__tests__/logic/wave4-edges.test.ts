import { describe, expect, it } from 'vitest';
import { forceEval } from '../../logic/evalEngine.js';

describe('Wave 4 edge cases', () => {
  it('(g) exact double does not dominate', () => {
    const a = { id: 'A', hp10: 100, lastForceValue: 60, boards: [{}] };
    const b = { id: 'B', hp10: 100, lastForceValue: 30, boards: [{}] };
    const result = forceEval({ players: [a, b] }, { nominatorId: 'A' });
    expect(result.winner).toBeUndefined();
    expect(result.nominatorBoardDestroyed).toBe(true);
    expect(a.hp10).toBe(75);
    expect(b.hp10).toBe(125);
    expect(result.redistributions).toEqual([{ from: 'A', to: 'B', hp10Transferred: 25 }]);
  });

  it('(g) a value beyond epsilon dominates', () => {
    const result = forceEval({ players: [
      { id: 'A', hp10: 100, lastForceValue: 60.0001, boards: [{}] },
      { id: 'B', hp10: 100, lastForceValue: 30, boards: [{}] },
    ] }, { nominatorId: 'A' });
    expect(result.winner).toBe('A');
  });
});
