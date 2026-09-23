import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';

/**
 * node:sqlite resolves fine under tsx/node but vite's builtin table (vitest
 * 1.x) predates it — a static import strips the node: prefix then fails to
 * resolve 'sqlite'. createRequire keeps the specifier opaque to vite's
 * resolver while `typeof import(...)` keeps full typings for tsc.
 */
const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
type DatabaseSync = InstanceType<typeof DatabaseSync>;

/**
 * Wave-20 — first persistence layer. One SQLite file (node:sqlite, zero
 * deps) recording every finished match plus a per-player row, so stats can
 * be keyed by displayName — the only stable identity the wire exposes
 * (sessionIds are per-seat, per-room, ephemeral).
 *
 * Two tables, deliberately minimal:
 *   matches(id, room, mode, win_reason, turns, started_at, ended_at)
 *   match_players(match_id, session_id, display_name, result)
 * result ∈ win|loss|draw — draws have no winner, so both sides still get a
 * row and the draw count is derivable per name.
 *
 * The store is strictly best-effort: callers wrap recordMatch in try/catch
 * (json-bridge broadcastGameEvent) — persistence must never break a match.
 */

export type MatchResult = 'win' | 'loss' | 'draw';

export interface MatchPlayerInput {
  sessionId: string;
  displayName: string;
  result: MatchResult;
}

export interface MatchRecordInput {
  room: string;
  mode: string;
  winReason: string;
  turns: number;
  startedAt: number;
  endedAt: number;
  players: MatchPlayerInput[];
}

export interface ModeRecord {
  wins: number;
  losses: number;
  draws: number;
}

export interface PlayerStats extends ModeRecord {
  byMode: Record<string, ModeRecord>;
}

export interface RecentMatch {
  mode: string;
  winReason: string;
  turns: number;
  result: MatchResult;
  opponent: string;
  endedAt: number;
}

export interface TopPlayer {
  name: string;
  wins: number;
  matches: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room TEXT NOT NULL,
  mode TEXT NOT NULL,
  win_reason TEXT NOT NULL,
  turns INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS match_players (
  match_id INTEGER NOT NULL REFERENCES matches(id),
  session_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('win','loss','draw'))
);
CREATE INDEX IF NOT EXISTS idx_match_players_name ON match_players(display_name);
`;

/**
 * Minimal game-state surface a transport hands to recordGameOver — the
 * NerdiClashGame state satisfies this structurally (players is a Colyseus
 * MapSchema; .values() yields PlayerSchema). Structural typing keeps the
 * persistence layer free of room/game imports.
 */
export interface GameOverState {
  turnIndex: number;
  players: { values(): Iterable<{ sessionId: string; displayName: string }> };
}

export interface GameOverContext {
  room: string;
  mode: string;
  startedAt: number;
  state: GameOverState;
}

/**
 * Shared match recording for both transports (wave-21): the JSON bridge and
 * the Colyseus room each call this once from their game_over listener.
 * Winner classification lives here so 'draw'/'win'/'loss' semantics can't
 * drift between transports. Callers own idempotency flags and try/catch —
 * persistence stays best-effort and must never break the game-over flow.
 */
export function recordGameOver(
  store: MatchStore,
  ctx: GameOverContext,
  details: Record<string, unknown>,
): void {
  const winner = typeof details.winner === 'string' ? details.winner : null;
  const winReason = typeof details.winReason === 'string' ? details.winReason : 'unknown';
  store.recordMatch({
    room: ctx.room,
    mode: ctx.mode,
    winReason,
    turns: ctx.state.turnIndex,
    startedAt: ctx.startedAt,
    endedAt: Date.now(),
    players: [...ctx.state.players.values()].map((p) => ({
      sessionId: p.sessionId,
      displayName: p.displayName,
      result: winner === null ? 'draw' : p.sessionId === winner ? 'win' : 'loss',
    })),
  });
}

export class MatchStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
  }

  recordMatch(rec: MatchRecordInput): void {
    const insertMatch = this.db.prepare(
      'INSERT INTO matches (room, mode, win_reason, turns, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const insertPlayer = this.db.prepare(
      'INSERT INTO match_players (match_id, session_id, display_name, result) VALUES (?, ?, ?, ?)',
    );
    const { lastInsertRowid } = insertMatch.run(
      rec.room, rec.mode, rec.winReason, rec.turns, rec.startedAt, rec.endedAt,
    );
    const matchId = Number(lastInsertRowid);
    for (const p of rec.players) {
      insertPlayer.run(matchId, p.sessionId, p.displayName, p.result);
    }
  }

  /** Aggregate W/L/D for one display name, overall + per mode. */
  statsFor(name: string): PlayerStats {
    const rows = this.db.prepare(
      `SELECT p.result AS result, m.mode AS mode, COUNT(*) AS n
       FROM match_players p JOIN matches m ON m.id = p.match_id
       WHERE p.display_name = ? GROUP BY p.result, m.mode`,
    ).all(name) as unknown as { result: MatchResult; mode: string; n: number }[];
    const stats: PlayerStats = { wins: 0, losses: 0, draws: 0, byMode: {} };
    for (const { result, mode, n } of rows) {
      const key = result === 'win' ? 'wins' : result === 'loss' ? 'losses' : 'draws';
      stats[key] += n;
      const bucket = (stats.byMode[mode] ??= { wins: 0, losses: 0, draws: 0 });
      bucket[key] += n;
    }
    return stats;
  }

  /** Newest-first matches involving a name, with the opponent's name. */
  recentFor(name: string, limit = 8): RecentMatch[] {
    return this.db.prepare(
      `SELECT m.mode AS mode, m.win_reason AS winReason, m.turns AS turns,
              m.ended_at AS endedAt, p.result AS result,
              (SELECT p2.display_name FROM match_players p2
                WHERE p2.match_id = m.id AND p2.display_name != p.display_name
                LIMIT 1) AS opponent
       FROM match_players p JOIN matches m ON m.id = p.match_id
       WHERE p.display_name = ? ORDER BY m.id DESC LIMIT ?`,
    ).all(name, limit) as unknown as RecentMatch[];
  }

  /** Leaderboard — most wins first, fewest games as tiebreak. */
  topPlayers(limit = 5): TopPlayer[] {
    return this.db.prepare(
      `SELECT display_name AS name,
              SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END) AS wins,
              COUNT(*) AS matches
       FROM match_players GROUP BY display_name
       ORDER BY wins DESC, matches ASC LIMIT ?`,
    ).all(limit) as unknown as TopPlayer[];
  }

  close(): void {
    this.db.close();
  }
}
