import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { MatchStore, type MatchRecordInput } from '../../persistence/match-store.js';

/**
 * Wave-20 match-store units — in-memory SQLite, no bridge involved. The
 * store is the only persistent layer; every assertion here is about the
 * rows a finished match leaves behind and the aggregates get_stats serves.
 *
 * Wave-22 adds the identity column + StatsKey queries; the migration test
 * below writes a real pre-identity DB file first, so it needs the same
 * createRequire indirection as the store itself (vite's builtin table
 * can't resolve a static node:sqlite import).
 */
const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

let store: MatchStore;
const tempDbPaths: string[] = [];

beforeEach(() => {
  store = new MatchStore(':memory:');
});

afterEach(() => {
  store.close();
  for (const path of tempDbPaths.splice(0)) rmSync(path, { force: true });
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
    expect(store.statsFor({ name: 'alice' })).toMatchObject({ wins: 1, losses: 0, draws: 0 });
    expect(store.statsFor({ name: 'bob' })).toMatchObject({ wins: 0, losses: 1, draws: 0 });
  });

  it('records a stalled/abandoned match as a draw for both players', () => {
    store.recordMatch(match({
      winReason: 'stalled',
      players: [
        { sessionId: 'json-1', displayName: 'alice', result: 'draw' },
        { sessionId: 'json-2', displayName: 'bob', result: 'draw' },
      ],
    }));
    expect(store.statsFor({ name: 'alice' }).draws).toBe(1);
    expect(store.statsFor({ name: 'bob' }).draws).toBe(1);
    expect(store.statsFor({ name: 'alice' }).wins).toBe(0);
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
    const alice = store.statsFor({ name: 'alice' });
    expect(alice).toMatchObject({ wins: 1, losses: 1, draws: 0 });
    expect(alice.byMode['nerdiclash']).toMatchObject({ wins: 1, losses: 0 });
    expect(alice.byMode['variable_isolation']).toMatchObject({ wins: 0, losses: 1 });
  });

  it('returns zeroed stats for a name with no recorded matches', () => {
    expect(store.statsFor({ name: 'nobody' })).toEqual({ wins: 0, losses: 0, draws: 0, byMode: {} });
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
    const recent = store.recentFor({ name: 'alice' }, 8);
    expect(recent).toHaveLength(2);
    expect(recent[0]).toMatchObject({ mode: 'classic_clash', result: 'loss', opponent: 'carol' });
    expect(recent[1]).toMatchObject({ mode: 'nerdiclash', result: 'win', opponent: 'bob' });
  });

  it('honors the recent limit', () => {
    for (let i = 0; i < 5; i++) store.recordMatch(match({ endedAt: 2000 + i }));
    expect(store.recentFor({ name: 'alice' }, 3)).toHaveLength(3);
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

describe('MatchStore identity (wave-22)', () => {
  it('keys stats by identity — same displayName, different identities stay separate', () => {
    // Two installs both calling themselves 'alice': identity-keyed queries
    // see one row each; the legacy name key still merges them (that's the
    // surface pre-identity clients share).
    store.recordMatch(match({ players: [
      { sessionId: 's1', displayName: 'alice', identity: 'uuid-1', result: 'win' },
      { sessionId: 's2', displayName: 'bob', result: 'loss' },
    ] }));
    store.recordMatch(match({ players: [
      { sessionId: 's3', displayName: 'alice', identity: 'uuid-2', result: 'loss' },
      { sessionId: 's4', displayName: 'carol', result: 'win' },
    ] }));

    expect(store.statsFor({ identity: 'uuid-1' })).toMatchObject({ wins: 1, losses: 0, draws: 0 });
    expect(store.statsFor({ identity: 'uuid-2' })).toMatchObject({ wins: 0, losses: 1, draws: 0 });
    expect(store.statsFor({ name: 'alice' })).toMatchObject({ wins: 1, losses: 1, draws: 0 });
    // The leaderboard splits them too — two rows, both displayed 'alice'.
    expect(store.topPlayers(10).filter((t) => t.name === 'alice')).toHaveLength(2);
  });

  it('resolves the opponent by seat, not name — a same-name match still lists them', () => {
    store.recordMatch(match({ players: [
      { sessionId: 's1', displayName: 'alice', identity: 'uuid-1', result: 'win' },
      { sessionId: 's2', displayName: 'alice', identity: 'uuid-2', result: 'loss' },
    ] }));
    const recent = store.recentFor({ identity: 'uuid-1' }, 8);
    expect(recent).toHaveLength(1);
    expect(recent[0]).toMatchObject({ result: 'win', opponent: 'alice' });
  });

  it('shows the leaderboard name of the most recent match after a rename', () => {
    store.recordMatch(match({ players: [
      { sessionId: 's1', displayName: 'alice', identity: 'uuid-1', result: 'win' },
      { sessionId: 's2', displayName: 'bob', result: 'loss' },
    ] }));
    store.recordMatch(match({ players: [
      { sessionId: 's3', displayName: 'alicia', identity: 'uuid-1', result: 'loss' },
      { sessionId: 's4', displayName: 'carol', result: 'win' },
    ] }));
    const top = store.topPlayers(10);
    // One identity group (2 matches, 1 win) presented under the newest name.
    const group = top.filter((t) => t.matches === 2);
    expect(group).toHaveLength(1);
    expect(group[0]).toMatchObject({ name: 'alicia', wins: 1, matches: 2 });
    // Renames don't fragment the identity-keyed record either.
    expect(store.statsFor({ identity: 'uuid-1' })).toMatchObject({ wins: 1, losses: 1 });
    expect(store.recentFor({ identity: 'uuid-1' }, 8)).toHaveLength(2);
  });

  it('records NULL identity for legacy joins — they stay on the name-keyed surface', () => {
    store.recordMatch(match()); // players carry no identity
    expect(store.statsFor({ name: 'alice' }).wins).toBe(1);
    expect(store.statsFor({ identity: 'alice' }).wins).toBe(0);
  });

  it('migrates a pre-identity DB file — adds the column, keeps old rows readable', () => {
    // Hand-build a wave-20-shaped DB (4-column match_players, no identity)
    // exactly as the old SCHEMA did, with one recorded match.
    const path = join(tmpdir(), `nerdicard-identity-test-${randomUUID()}.db`);
    tempDbPaths.push(path);
    const legacy = new DatabaseSync(path);
    legacy.exec(`
      CREATE TABLE matches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room TEXT NOT NULL, mode TEXT NOT NULL, win_reason TEXT NOT NULL,
        turns INTEGER NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL
      );
      CREATE TABLE match_players (
        match_id INTEGER NOT NULL REFERENCES matches(id),
        session_id TEXT NOT NULL,
        display_name TEXT NOT NULL,
        result TEXT NOT NULL CHECK (result IN ('win','loss','draw'))
      );
      CREATE INDEX idx_match_players_name ON match_players(display_name);
    `);
    legacy.prepare(
      'INSERT INTO matches (room, mode, win_reason, turns, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('nerdiclash', 'nerdiclash', 'hp_zero', 9, 1000, 2000);
    const ins = legacy.prepare(
      'INSERT INTO match_players (match_id, session_id, display_name, result) VALUES (?, ?, ?, ?)',
    );
    ins.run(1, 's1', 'alice', 'win');
    ins.run(1, 's2', 'bob', 'loss');
    legacy.close();

    // Reopening through the current store must not throw, must keep the
    // legacy rows on the name-keyed surface, and must accept identity rows.
    const migrated = new MatchStore(path);
    tempDbPaths.push(path); // same file — rmSync is idempotent under force:true
    expect(migrated.statsFor({ name: 'alice' })).toMatchObject({ wins: 1, losses: 0, draws: 0 });
    expect(migrated.recentFor({ name: 'bob' }, 8)).toHaveLength(1);
    migrated.recordMatch(match({ players: [
      { sessionId: 's3', displayName: 'alice', identity: 'uuid-9', result: 'win' },
      { sessionId: 's4', displayName: 'carol', result: 'loss' },
    ] }));
    expect(migrated.statsFor({ identity: 'uuid-9' }).wins).toBe(1);
    // Legacy row + identity row share the 'alice' name: merged by name key.
    expect(migrated.statsFor({ name: 'alice' })).toMatchObject({ wins: 2 });
    migrated.close();
  });
});

describe('recordGameOver coercion guards', () => {
  const ctx = () => ({
    room: 'nerdiclash', mode: 'nerdiclash', startedAt: Date.now(),
    state: { turnIndex: 3, players: { values: () => [
      { sessionId: 's1', displayName: 'A' }, { sessionId: 's2', displayName: 'B' },
    ] } },
  });

  it('non-string winner records a draw, not a bogus match', async () => {
    const { recordGameOver } = await import('../../persistence/match-store.js');
    recordGameOver(store, ctx(), { winner: 42, winReason: 'weird' });
    const a = store.statsFor({ name: 'A' });
    expect(a.draws).toBe(1);
    expect(a.losses).toBe(0);
    expect(a.wins).toBe(0);
  });

  it('non-string winReason records as unknown', async () => {
    const { recordGameOver } = await import('../../persistence/match-store.js');
    recordGameOver(store, ctx(), { winner: 's1', winReason: { nested: true } });
    const recent = store.recentFor({ name: 'A' });
    expect(recent[0]?.winReason).toBe('unknown');
  });
});

describe('MatchStore path handling', () => {
  it('creates nested parent directories for a file path', () => {
    const dir = join(tmpdir(), `nerdicard-nested-${randomUUID()}`);
    const nested = join(dir, 'sub', 'deeper', 'm.db');
    const s = new MatchStore(nested);
    s.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
