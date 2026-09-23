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
 * Wave-22 adds stable player identity: clients persist a per-install UUID
 * and send it on join, so match_players gained a nullable `identity`
 * column (real migration in the constructor — pre-existing DB files get
 * ALTER TABLE). Stats queries take a StatsKey: {identity} preferred,
 * {name} the legacy fallback for pre-identity rows and clients.
 *
 * Two tables, deliberately minimal:
 *   matches(id, room, mode, win_reason, turns, started_at, ended_at)
 *   match_players(match_id, session_id, display_name, result, identity?)
 * result ∈ win|loss|draw — draws have no winner, so both sides still get a
 * row and the draw count is derivable per name.
 *
 * The store is strictly best-effort: callers wrap recordMatch in try/catch
 * (json-bridge broadcastGameEvent) — persistence must never break a match.
 */

export type MatchResult = 'win' | 'loss' | 'draw';

/**
 * Stats lookup key. {identity} matches only rows the client joined with
 * its stable per-install UUID; {name} matches every row carrying that
 * displayName (the legacy surface — it merges same-named players, which
 * is exactly what identity exists to undo).
 */
export type StatsKey = { identity: string } | { name: string };

export interface MatchPlayerInput {
  sessionId: string;
  displayName: string;
  result: MatchResult;
  /** Stable per-install id (wave-22). Absent → NULL → name-keyed stats. */
  identity?: string;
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
  result TEXT NOT NULL CHECK (result IN ('win','loss','draw')),
  identity TEXT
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
  players: { values(): Iterable<{ sessionId: string; displayName: string; identity?: string }> };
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
      // '' is the schema default for pre-identity clients — store NULL so
      // the row stays in the name-keyed legacy surface.
      identity: p.identity ? p.identity : undefined,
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
    this.migrate();
  }

  /**
   * Bring a pre-existing DB file forward. CREATE TABLE IF NOT EXISTS can't
   * retro-fit a column, so inspect the live schema: wave-22's `identity`
   * column is ALTERed in only when missing (a DB created before wave-22
   * has the four-column match_players). The identity index is created
   * unconditionally — it exists on fresh DBs via SCHEMA only if listed
   * there, and keeping it here means migrated DBs get it too.
   */
  private migrate(): void {
    const cols = this.db.prepare('PRAGMA table_info(match_players)').all() as { name: string }[];
    if (!cols.some((c) => c.name === 'identity')) {
      this.db.exec('ALTER TABLE match_players ADD COLUMN identity TEXT');
    }
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_match_players_identity ON match_players(identity)');
  }

  recordMatch(rec: MatchRecordInput): void {
    const insertMatch = this.db.prepare(
      'INSERT INTO matches (room, mode, win_reason, turns, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const insertPlayer = this.db.prepare(
      'INSERT INTO match_players (match_id, session_id, display_name, result, identity) VALUES (?, ?, ?, ?, ?)',
    );
    const { lastInsertRowid } = insertMatch.run(
      rec.room, rec.mode, rec.winReason, rec.turns, rec.startedAt, rec.endedAt,
    );
    const matchId = Number(lastInsertRowid);
    for (const p of rec.players) {
      insertPlayer.run(matchId, p.sessionId, p.displayName, p.result, p.identity ?? null);
    }
  }

  /** Column + value a StatsKey selects on — the only place keys map to SQL. */
  private static keyCondition(key: StatsKey): { column: 'identity' | 'display_name'; value: string } {
    return 'identity' in key
      ? { column: 'identity', value: key.identity }
      : { column: 'display_name', value: key.name };
  }

  /** Aggregate W/L/D for one player key, overall + per mode. */
  statsFor(key: StatsKey): PlayerStats {
    const { column, value } = MatchStore.keyCondition(key);
    const rows = this.db.prepare(
      `SELECT p.result AS result, m.mode AS mode, COUNT(*) AS n
       FROM match_players p JOIN matches m ON m.id = p.match_id
       WHERE p.${column} = ? GROUP BY p.result, m.mode`,
    ).all(value) as unknown as { result: MatchResult; mode: string; n: number }[];
    const stats: PlayerStats = { wins: 0, losses: 0, draws: 0, byMode: {} };
    for (const { result, mode, n } of rows) {
      const bucket = result === 'win' ? 'wins' : result === 'loss' ? 'losses' : 'draws';
      stats[bucket] += n;
      const modeStats = (stats.byMode[mode] ??= { wins: 0, losses: 0, draws: 0 });
      modeStats[bucket] += n;
    }
    return stats;
  }

  /**
   * Newest-first matches involving a player key, with the opponent's name.
   * The opponent is the OTHER seat's row (session_id differs per seat) —
   * two same-named players no longer confuse it the way a name != did.
   */
  recentFor(key: StatsKey, limit = 8): RecentMatch[] {
    const { column, value } = MatchStore.keyCondition(key);
    return this.db.prepare(
      `SELECT m.mode AS mode, m.win_reason AS winReason, m.turns AS turns,
              m.ended_at AS endedAt, p.result AS result,
              (SELECT p2.display_name FROM match_players p2
                WHERE p2.match_id = m.id AND p2.session_id != p.session_id
                LIMIT 1) AS opponent
       FROM match_players p JOIN matches m ON m.id = p.match_id
       WHERE p.${column} = ? ORDER BY m.id DESC LIMIT ?`,
    ).all(value, limit) as unknown as RecentMatch[];
  }

  /**
   * Leaderboard — most wins first, fewest games as tiebreak. Players group
   * by identity when present (COALESCE → display_name for legacy rows), so
   * two same-named installs stay separate rows. The row's display name is
   * whichever the player used in their most recent match.
   */
  topPlayers(limit = 5): TopPlayer[] {
    return this.db.prepare(
      `WITH agg AS (
         SELECT COALESCE(identity, display_name) AS k,
                SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END) AS wins,
                COUNT(*) AS matches,
                MAX(match_id) AS last_match
         FROM match_players
         GROUP BY COALESCE(identity, display_name)
       )
       SELECT (SELECT p2.display_name FROM match_players p2
                WHERE p2.match_id = agg.last_match
                  AND COALESCE(p2.identity, p2.display_name) = agg.k
                LIMIT 1) AS name,
              agg.wins AS wins,
              agg.matches AS matches
       FROM agg
       ORDER BY wins DESC, matches ASC LIMIT ?`,
    ).all(limit) as unknown as TopPlayer[];
  }

  close(): void {
    this.db.close();
  }
}
