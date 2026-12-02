import { describe, expect, it } from 'vitest';
import { checkWin } from '../../logic/winEngine.js';
import { MODE_PROFILES } from '../../logic/modes.js';

const V1 = MODE_PROFILES.nerdiclash;

describe('win engine', () => {
  it('does not treat starting zero HP as a loss', () => {
    const result = checkWin({
      players: [
        { id: 'A', hp10: 0, everGainedHP: false },
        { id: 'B', hp10: 0, everGainedHP: false },
      ],
    }, V1);
    expect(result.winner).toBeUndefined();
  });

  it('declares an HP loss after a player has gained HP', () => {
    expect(checkWin({
      players: [
        { id: 'A', hp10: 0, everGainedHP: true },
        { id: 'B', hp10: 300, everGainedHP: true },
      ],
    }, V1)).toMatchObject({ winner: 'B', loser: 'A', reason: 'hp0' });
  });

  it('declares isolation only after the timer expires', () => {
    expect(checkWin({
      players: [
        { id: 'A', hp10: 100, mainBoardExpr: 'x' },
        { id: 'B', hp10: 100, mainBoardExpr: 'x+y' },
      ],
      variableIsolationTimers: new Map([['A', 0]]),
    }, V1)).toMatchObject({ winner: 'B', loser: 'A', reason: 'isolation' });
  });

  it.each(['3*x', 'x^2', 'x+1'])(
    'declares isolation for any single-variable form: %s',
    (mainBoardExpr) => {
      expect(checkWin({
        players: [
          { id: 'A', hp10: 100, mainBoardExpr },
          { id: 'B', hp10: 100, mainBoardExpr: 'x+y' },
        ],
        variableIsolationTimers: new Map([['A', 0]]),
      }, V1)).toMatchObject({ winner: 'B', loser: 'A', reason: 'isolation' });
    },
  );

  it('declares isolation for a constant-only main board (W14 §10.3 — the kill shares the countdown\'s ≤1 bound)', () => {
    expect(checkWin({
      players: [
        { id: 'A', hp10: 100, mainBoardExpr: '5' },
        { id: 'B', hp10: 100, mainBoardExpr: 'x+y' },
      ],
      variableIsolationTimers: new Map([['A', 0]]),
    }, V1)).toMatchObject({ winner: 'B', loser: 'A', reason: 'isolation' });
  });

  it.each(['', 'x +', 'x*y'])(
    'does not declare isolation for a non-reduced board: %s',
    (mainBoardExpr) => {
      const result = checkWin({
        players: [
          { id: 'A', hp10: 100, mainBoardExpr },
          { id: 'B', hp10: 100, mainBoardExpr: 'x+y' },
        ],
        variableIsolationTimers: new Map([['A', 0]]),
      }, V1);
      expect(result.winner).toBeUndefined();
    },
  );

  it('does not end the game when a secondary board is destroyed', () => {
    const result = checkWin({
      players: [
        { id: 'A', hp10: 100, boards: [{ isActive: true }, { isSingular: true }] },
        { id: 'B', hp10: 100, boards: [{ isActive: true }] },
      ],
    }, V1);
    expect(result.winner).toBeUndefined();
    expect(result.destroyedPlayerBoards).toEqual(['A']);
  });
});

describe('board wipe', () => {
  it('declares the opponent winner when every board is destroyed (singular reason)', () => {
    const result = checkWin({
      players: [
        { id: 'A', hp10: 100, boards: [{ destroyed: true, isSingular: true }] },
        { id: 'B', hp10: 100, boards: [{ isActive: true }] },
      ],
    }, V1);
    expect(result).toMatchObject({ winner: 'B', loser: 'A', reason: 'singular' });
  });

  it('reports dim0 when no destroyed board is singular', () => {
    const result = checkWin({
      players: [
        { id: 'A', hp10: 100, boards: [{ destroyed: true }] },
        { id: 'B', hp10: 100, boards: [{ isActive: true }] },
      ],
    }, V1);
    expect(result).toMatchObject({ winner: 'B', loser: 'A', reason: 'dim0' });
  });

  it('singular wins even when a destroyed non-singular board shares the wipe', () => {
    // pins `destroyed.some(isSingular)` — `every` would require ALL wiped
    // boards to be singular and mislabel this a dim0.
    const result = checkWin({
      players: [
        { id: 'A', hp10: 100, boards: [{ destroyed: true, isSingular: true }, { destroyed: true }] },
        { id: 'B', hp10: 100, boards: [{ isActive: true }] },
      ],
    }, V1);
    expect(result).toMatchObject({ winner: 'B', reason: 'singular' });
  });

  it('isActive === false counts as destroyed for the wipe check', () => {
    const result = checkWin({
      players: [
        { id: 'A', hp10: 100, boards: [{ isActive: false }] },
        { id: 'B', hp10: 100, boards: [{ isActive: true }] },
      ],
    }, V1);
    expect(result).toMatchObject({ winner: 'B', loser: 'A' });
  });
});

describe('N-player last survivor', () => {
  it('does not award a winner while two of three seats remain', () => {
    const result = checkWin({
      players: [
        { id: 'A', hp10: 0, everGainedHP: true, boards: [{ isActive: true }] },
        { id: 'B', hp10: 100, everGainedHP: true, boards: [{ isActive: true }] },
        { id: 'C', hp10: 80, everGainedHP: true, boards: [{ isActive: true }] },
      ],
    }, V1);
    expect(result.winner).toBeUndefined();
    expect(result.loser).toBeUndefined();
  });

  it('awards the last remaining seat once two of three are out', () => {
    expect(checkWin({
      players: [
        { id: 'A', hp10: 0, everGainedHP: true, boards: [{ isActive: true }] },
        { id: 'B', hp10: 0, everGainedHP: true, boards: [{ isActive: true }] },
        { id: 'C', hp10: 80, everGainedHP: true, boards: [{ isActive: true }] },
      ],
    }, V1)).toMatchObject({ winner: 'C', loser: 'A', reason: 'hp0' });
  });
});
