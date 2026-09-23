import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MatchStore, type MatchRecordInput } from '../../persistence/match-store.js';

/**
 * Wave-20 match-store units — in-memory SQLite, no bridge involved. The
 * store is the only persistent layer; every assertion here is about the
 * rows a finished match leaves behind and the aggregates get_stats serves.
 */

let store: MatchStore;

beforeEach(() => {
  store = new MatchStore(':memory:');
});

afterEach(() => {
  store.close();
});

function match(over: Partial<MatchRecordInput> = {}): MatchRecordInput {
  return {
    room: 'nerdiclash',
    mode: 'nerdiclash',
    winReason: 'force_eval_domination',
    turns: 12,
    startedAt: 1000,
    endedAt: 2000,
    players: [
      { sessionId: 'json-1', displayName: 'alice', result: 'win' },
      { sessionId: 'json-2', displayName: 'bob', result: 'loss' },
    ],
    ...over,
  };
}

describe('MatchStore', () => {
  it('records a decided match and aggregates W/L per display name', () => {
    store.recordMatch(match());
    expect(store.statsFor('alice')).toMatchObject({ wins: 1, losses: 0, draws: 0 });
    expect(store.statsFor('bob')).toMatchObject({ wins: 0, losses: 1, draws: 0 });
  });

  it('records a stalled/abandoned match as a draw for both players', () => {
    store.recordMatch(match({
      winReason: 'stalled',
      players: [
        { sessionId: 'json-1', displayName: 'alice', result: 'draw' },
        { sessionId: 'json-2', displayName: 'bob', result: 'draw' },
      ],
    }));
    expect(store.statsFor('alice').draws).toBe(1);
    expect(store.statsFor('bob').draws).toBe(1);
    expect(store.statsFor('alice').wins).toBe(0);
  });

  it('splits aggregates by mode', () => {
    store.recordMatch(match());
    store.recordMatch(match({
      mode: 'variable_isolation',
      winReason: 'variable_isolation',
      players: [
        { sessionId: 'json-1', displayName: 'alice', result: 'loss' },
        { sessionId: 'json-2', displayName: 'bob', result: 'win' },
      ],
    }));
    const alice = store.statsFor('alice');
    expect(alice).toMatchObject({ wins: 1, losses: 1, draws: 0 });
    expect(alice.byMode['nerdiclash']).toMatchObject({ wins: 1, losses: 0 });
    expect(alice.byMode['variable_isolation']).toMatchObject({ wins: 0, losses: 1 });
  });

  it('returns zeroed stats for a name with no recorded matches', () => {
    expect(store.statsFor('nobody')).toEqual({ wins: 0, losses: 0, draws: 0, byMode: {} });
  });

  it('lists recent matches newest-first with the opponent resolved', () => {
    store.recordMatch(match({ endedAt: 2000 }));
    store.recordMatch(match({
      mode: 'classic_clash',
      winReason: 'hp_zero',
      endedAt: 3000,
      players: [
        { sessionId: 'json-1', displayName: 'alice', result: 'loss' },
        { sessionId: 'json-3', displayName: 'carol', result: 'win' },
      ],
    }));
    const recent = store.recentFor('alice', 8);
    expect(recent).toHaveLength(2);
    expect(recent[0]).toMatchObject({ mode: 'classic_clash', result: 'loss', opponent: 'carol' });
    expect(recent[1]).toMatchObject({ mode: 'nerdiclash', result: 'win', opponent: 'bob' });
  });

  it('honors the recent limit', () => {
    for (let i = 0; i < 5; i++) store.recordMatch(match({ endedAt: 2000 + i }));
    expect(store.recentFor('alice', 3)).toHaveLength(3);
  });

  it('orders the leaderboard by wins then fewest matches', () => {
    store.recordMatch(match());
    store.recordMatch(match({
      players: [
        { sessionId: 'json-3', displayName: 'carol', result: 'win' },
        { sessionId: 'json-4', displayName: 'dan', result: 'loss' },
      ],
    }));
    store.recordMatch(match({
      players: [
        { sessionId: 'json-3', displayName: 'carol', result: 'win' },
        { sessionId: 'json-1', displayName: 'alice', result: 'loss' },
      ],
    }));
    const top = store.topPlayers(5);
    expect(top[0]).toMatchObject({ name: 'carol', wins: 2, matches: 2 });
    expect(top[1]).toMatchObject({ name: 'alice', wins: 1, matches: 2 });
  });
});
