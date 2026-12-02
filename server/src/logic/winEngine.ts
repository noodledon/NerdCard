import { distinctVariablesInExpression } from '../math/expressions.js';
import type { ModeProfile } from './modes.js';

export type WinReason = 'hp0' | 'isolation' | 'force-dom' | 'singular' | 'dim0' | 'wipe';

export interface WinBoard {
  destroyed?: boolean;
  isActive?: boolean;
  isSingular?: boolean;
  dimension?: number;
  /** Board domain. Scalar domains keep schema dimension 0; that is not a collapse. */
  domain?: string;
}

export interface WinPlayer {
  id: string;
  hp10: number;
  everGainedHP?: boolean;
  mainBoardExpr?: string;
  boards?: WinBoard[];
}

export interface WinState {
  players: Iterable<WinPlayer>;
  variableIsolationTimers?: Map<string, number> | Record<string, number>;
}

export interface WinResult {
  winner?: string;
  loser?: string;
  reason?: WinReason;
  destroyedPlayerBoards: string[];
}

function timerFor(state: WinState, playerId: string): number | undefined {
  const timers = state.variableIsolationTimers;
  if (!timers) return undefined;
  return timers instanceof Map ? timers.get(playerId) : timers[playerId];
}

function opponentId(players: WinPlayer[], loserId: string): string | undefined {
  return players.find((player) => player.id !== loserId)?.id;
}

function isVectorSpace(board: WinBoard): boolean {
  return board.domain === 'vector' || board.domain === 'matrix';
}

/** Rulebook §9.4: a vector/matrix board whose rank actually collapsed to 0. */
function isCollapsedDim0(board: WinBoard): boolean {
  return isVectorSpace(board) && board.dimension === 0;
}

function isDestroyedOrInactive(board: WinBoard): boolean {
  return board.destroyed === true || board.isActive === false;
}

function wipedBoards(player: WinPlayer): WinBoard[] {
  const boards = player.boards ?? [];
  return boards.filter(
    (board) => isDestroyedOrInactive(board) || board.isSingular === true || isCollapsedDim0(board),
  );
}

/**
 * First matching elimination path for one seat. Order matches the original
 * 2P checkWin loops (hp0, then isolation, then board wipe / §9.4) so a dual-path
 * 2P death still names hp0.
 */
export function eliminationReason(
  player: WinPlayer,
  state: WinState,
  profile: ModeProfile,
): WinReason | undefined {
  if (profile.win.hpZero && player.everGainedHP === true && player.hp10 <= 0) {
    return 'hp0';
  }
  if (profile.win.isolation) {
    const vars = distinctVariablesInExpression(player.mainBoardExpr);
    if (
      vars !== undefined
      && vars >= profile.isolationMinVars
      && vars <= profile.isolationMaxVars
      && timerFor(state, player.id) === 0
    ) {
      return 'isolation';
    }
  }
  if (profile.win.boardWipe) {
    const boards = player.boards ?? [];
    // §9.4 is its own kill, not a last-board wipe: one singular matrix or
    // one collapsed vector space eliminates even when other boards still live.
    if (boards.some((board) => board.isSingular === true)) return 'singular';
    if (boards.some(isCollapsedDim0)) return 'dim0';
    const destroyed = boards.filter(isDestroyedOrInactive);
    if (boards.length > 0 && destroyed.length === boards.length) {
      return 'wipe';
    }
  }
  return undefined;
}

/**
 * Win adjudication. `profile.win` gates each branch independently — a mode
 * with a path switched off never emits its reason (e.g. Classic Clash has
 * `isolation: false`, so an expired timer can't kill). The force-domination
 * path is NOT here — runForceEval adjudicates it and reads
 * `profile.win.forceDomination` at the declaration site.
 *
 * 2P is last-survivor with one opponent, so the first eliminated seat still
 * awards the other player immediately. With 3+ seats the match continues
 * until one player remains (house rule: awarding a random remaining seat
 * the moment someone dies is a 2P leftover). Simultaneous total wipe keeps
 * the 2P fallback: first eliminated seat in iteration order loses, the
 * next other seat is named winner.
 */
export function checkWin(state: WinState, profile: ModeProfile): WinResult {
  const players = [...state.players];
  const base: WinResult = { destroyedPlayerBoards: [] };

  if (profile.win.boardWipe) {
    for (const player of players) {
      if (wipedBoards(player).length === 0) continue;
      base.destroyedPlayerBoards.push(player.id);
    }
  }

  const marked = players.map((player) => ({
    player,
    reason: eliminationReason(player, state, profile),
  }));
  const dead = marked.filter((row) => row.reason !== undefined);
  const survivors = marked.filter((row) => row.reason === undefined);

  if (survivors.length === 1 && dead.length >= 1) {
    const loser = dead[0];
    return {
      ...base,
      winner: survivors[0]?.player.id,
      loser: loser?.player.id,
      reason: loser?.reason,
    };
  }
  if (survivors.length === 0 && dead.length >= 1) {
    const loser = dead[0];
    return {
      ...base,
      winner: opponentId(players, loser?.player.id ?? ''),
      loser: loser?.player.id,
      reason: loser?.reason,
    };
  }

  return base;
}
