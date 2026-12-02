import { GameRoomState, PlayerSchema, type FunctionBoardSchema } from '../state/schema.js';
import { loadCatalog } from '../data/load-catalog.js';
import { consumeVariableBudget, dealOpening, releaseVariableBudget } from '../logic/setup.js';
import { distinctVariablesInExpression, parseExpression } from '../math/expressions.js';
import { listVariables } from '../math/counters.js';
import type { BaseDomain } from '../shared/types.js';
import { Phase, STALLING_CONSECUTIVE_LIMIT, STALLING_GLOBAL_LIMIT } from '../logic/fsm.js';
import { PhaseController } from './phaseController.js';
import { CommandDispatcher, type CommandIntent } from '../commands/CommandDispatcher.js';
import { evaluate, forceEval as engineForceEval, type ForceEvalPlayer } from '../logic/evalEngine.js';
import { checkWin, eliminationReason, type WinPlayer } from '../logic/winEngine.js';
import { DEFAULT_MODE, MODE_PROFILES, type GameMode, type ModeProfile } from '../logic/modes.js';
import { isBoardAlive, type CommandResult, type CommandState } from '../commands/base.js';
import { toCommandIntent, unroutedPlayCardReason } from './intent-router.js';
import { buildStateSnapshot, buildStateSnapshotForPlayer } from './snapshot.js';

export interface GameEvent {
  event: string;
  actorId: string;
  details: Record<string, unknown>;
}

export type GameEventListener = (event: GameEvent) => void;

const WIN_REASON_BY_ENGINE: Record<string, string> = {
  hp0: 'hp_zero',
  isolation: 'variable_isolation',
  'force-dom': 'force_eval_domination',
  singular: 'singular_board',
  dim0: 'singular_board',
};

// Catalog id → display name: `catalogCardName` in data/load-catalog.ts —
// shared with commands/* so game_event details and snapshot card entries
// resolve names through the same join (CardSchema has no name field).


/**
 * Rulebook §6 turn economy: at most two actions per play phase, on top of
 * the existing one-aggressive-action lockout. A wire intent in this set —
 * any routed play_card (trap-set included), set_trap, eval_function or
 * force_eval — consumes one action when it resolves (ok:true), fizzles
 * included: the card was spent, the action was used. Rejected intents
 * (ok:false) never consume. draw_cards/build_function/play_defense/
 * end_turn/leave_room never count — wrong phase or lifecycle.
 */
const ACTION_COUNTING_INTENTS = new Set(['play_card', 'set_trap', 'eval_function', 'force_eval']);
const MAX_ACTIONS_PER_TURN = 2;

/**
 * Core game logic for NerdiClash, transport-agnostic.
 *
 * This class owns all authoritative game state and rules. It knows nothing
 * about WebSockets, Colyseus, or JSON — it only mutates GameRoomState and
 * emits game events through a listener callback.
 *
 * Both the Colyseus room wrapper and the JSON bridge create an instance of
 * this class and forward player intents to it.
 */
export class NerdiClashGame {
  public readonly state: GameRoomState;
  public readonly phaseController: PhaseController;
  /** Rules overlay resolved once from the room's mode — see logic/modes.ts. */
  public readonly profile: ModeProfile;
  private readonly commandDispatcher = new CommandDispatcher();
  private eventListener: GameEventListener | undefined;
  private readonly rng: () => number;

  constructor(mode: GameMode = DEFAULT_MODE, rng: () => number = Math.random) {
    this.state = new GameRoomState();
    this.state.phase = Phase.waiting;
    this.state.config.mode = mode;
    this.profile = MODE_PROFILES[mode];
    this.phaseController = new PhaseController(this.state);
    this.rng = rng;
  }

  setEventListener(listener: GameEventListener | undefined): void {
    this.eventListener = listener;
  }

  // ─── Player lifecycle ──────────────────────────────────────────────────────

  addPlayer(sessionId: string, displayName: string, identity?: string): PlayerSchema {
    let player = this.state.players.get(sessionId);
    if (!player) {
      player = new PlayerSchema();
      player.sessionId = sessionId;
      player.displayName = displayName || sessionId;
      // Stable per-install id (wave-22) — '' keeps the seat on the legacy
      // name-keyed stats surface.
      player.identity = identity ?? '';

      this.seedPlayerDecks(player);

      this.state.players.set(sessionId, player);
      if (!this.state.currentTurnPlayerId) {
        this.state.currentTurnPlayerId = sessionId;
      }
    } else {
      player.isConnected = true;
      if (displayName) player.displayName = displayName;
      if (identity) player.identity = identity;
    }
    return player;
  }

  removePlayer(sessionId: string): void {
    const player = this.state.players.get(sessionId);
    if (!player) return;
    player.isConnected = false;
  }

  reconnectPlayer(sessionId: string, displayName?: string, identity?: string): void {
    const player = this.state.players.get(sessionId);
    if (!player) return;
    player.isConnected = true;
    if (displayName) player.displayName = displayName;
    if (identity) player.identity = identity;
  }

  playerCount(): number {
    return this.state.players.size;
  }

  allPlayersAreDisconnected(): boolean {
    if (this.state.players.size < 2) return false;
    for (const player of this.state.players.values()) {
      if (player.isConnected) return false;
    }
    return true;
  }

  // ─── Game loop ─────────────────────────────────────────────────────────────

  tick(now: number): void {
    const previousPhase = this.phaseController.phase;
    // A play deadline that elapses with a pending attack must open the same
    // defense window the end_turn path grants — otherwise an AFK attacker
    // would bypass the defender's reactive cards entirely. play→defense is a
    // legal transition but resolution→defense is not, so this intercept must
    // run BEFORE phaseController.tick performs the FSM's play→resolution
    // auto-pass. The defense deadline then lands the attack on a later tick
    // via the defense→resolution auto-pass below.
    if (
      previousPhase === Phase.play
      && this.state.turnDeadline > 0
      && now >= this.state.turnDeadline
      && this.state.pendingAttackTargetId
    ) {
      // The attacker's turn ends here, same as requestEndTurn: settle its
      // bookkeeping BEFORE the window opens (stalling counters, flag resets,
      // isolation tick) so the later defense deadline can't count it twice.
      this.settleTurnEnd(this.state.currentTurnPlayerId);
      if (!this.state.pendingTriggerId) {
        this.state.pendingTriggerId = `attack-${this.state.turnIndex}`;
      }
      this.phaseController.requestTransition(Phase.defense, now);
      this.runCheckWin();
      return;
    }
    // A draw deadline that elapses without draw_cards resolves the step for
    // the absent player — otherwise a connected-AFK or disconnected-seated
    // active player stalls the match forever (the turn never ends, so even
    // the §8.5 stalling counters can't fire). Like the pending-attack
    // intercept this must run BEFORE phaseController.tick: the FSM's default
    // case would just clear the deadline, and the FSM can't draw cards.
    if (
      previousPhase === Phase.draw
      && this.state.turnDeadline > 0
      && now >= this.state.turnDeadline
    ) {
      this.autoDrawForDeadline(this.state.currentTurnPlayerId);
      return;
    }
    const fsmEvents = this.phaseController.tick(now);
    const phase = this.phaseController.phase;
    if ((previousPhase === Phase.play || previousPhase === Phase.defense) && phase === Phase.resolution) {
      // Auto-pass: a play/defense deadline elapsed, so the turn resolves here.
      // The defender already had (or never earned) a defense window, so any
      // pending attack lands now.
      this.applyPendingAttack();
      // Bookkeeping runs only on the play→resolution auto-pass: a
      // defense→resolution auto-pass continues a turn whose play-phase end
      // was already settled (end_turn or the intercept above) — settling
      // again would double-count the stalling counters and isolation tick.
      if (previousPhase === Phase.play) {
        this.settleTurnEnd(this.state.currentTurnPlayerId);
      }
      this.phaseController.requestTransition(Phase.draw);
      this.rotateTurnOwner();
    } else if (previousPhase === Phase.resolution && phase === Phase.draw) {
      this.rotateTurnOwner();
    }
    if (fsmEvents.includes('game-over')) {
      this.resolveConstructionAbandonment();
    }
    this.runCheckWin();
  }

  startGame(): void {
    this.phaseController.fsm.state.expectedPlayers = this.state.players.size;
    this.phaseController.requestTransition(Phase.construction);
  }

  // ─── Intent dispatch ───────────────────────────────────────────────────────

  dispatchIntent(sessionId: string, intent: string, payload: Record<string, unknown>): CommandResult | Promise<CommandResult> {
    // gameOver without a winner (abandoned construction) must also refuse
    // intents — every per-intent phase check would reject anyway, but the
    // reason should say the game is over, not misreport the phase.
    if (this.state.winner || this.state.phase === Phase.gameOver) {
      return { ok: false, reason: 'game is over' };
    }

    if (intent === 'draw_cards') {
      if (this.state.phase !== Phase.draw) {
        return { ok: false, reason: 'draw_cards only in draw phase' };
      }
      if (sessionId !== this.state.currentTurnPlayerId) {
        return { ok: false, reason: 'not the active player' };
      }
      const choices = this.readDrawChoices(payload);
      if (!choices) {
        return { ok: false, reason: 'invalid draw choices' };
      }
      // The batch must total exactly 2. Handlers do not re-check this.
      const drawTotal = choices.reduce((sum, choice) => sum + choice.count, 0);
      if (drawTotal !== 2) {
        return { ok: false, reason: 'deckChoices must draw exactly 2 cards' };
      }
      // Pre-flight availability: DrawCommand consumes pile+graveyard as it
      // goes, so a batch that can't be fully satisfied must reject BEFORE
      // the first mutation — otherwise the earlier choice's cards stay in
      // hand while the phase remains draw, and a retry overdraws the quota.
      // Aggregate per deck first: duplicate-deck choices ({fcc:1},{fcc:1})
      // share one pile, so per-choice checks would undercount.
      const drawingPlayer = this.state.players.get(sessionId);
      const needed = new Map<'fcc' | 'number' | 'action', number>();
      for (const choice of choices) {
        needed.set(choice.deck, (needed.get(choice.deck) ?? 0) + choice.count);
      }
      for (const [deck, count] of needed) {
        if (this.drawSupplyFor(drawingPlayer, deck) < count) {
          return { ok: false, reason: `deck ${deck} cannot supply ${count} card(s)` };
        }
      }
      for (const choice of choices) {
        const result = this.dispatchCommand({
          intent: 'draw',
          payload: { playerId: sessionId, deck: choice.deck, count: choice.count },
        });
        // DrawCommand is always synchronous, but dispatchCommand's return type
        // is the union. Guard for type safety.
        if (result instanceof Promise) {
          return result.then((resolved) => {
            if (!resolved.ok) return resolved;
            return this.finalizeDraw(sessionId);
          });
        }
        if (!result.ok) return result;
      }
      return this.finalizeDraw(sessionId);
    }

    // Sole authority for both transports. handlers.ts only Zod-parses, then
    // calls this. Do not grow a second phase/turn/card check on :2567.
    if (intent === 'build_function') {
      // Construction takes simultaneous builds from both players. In play
      // only the turn owner may rebuild a wiped board (BuildFunctionCommand
      // enforces the empty-expression rule itself).
      if (this.state.phase !== Phase.construction && this.state.phase !== Phase.play) {
        return { ok: false, reason: 'build_function only in construction or play phase' };
      }
      if (this.state.phase === Phase.play && sessionId !== this.state.currentTurnPlayerId) {
        return { ok: false, reason: 'not the active player' };
      }
    }
    if (
      intent === 'play_card'
      || intent === 'set_trap'
      || intent === 'eval_function'
      || intent === 'force_eval'
    ) {
      if (this.state.phase !== Phase.play || sessionId !== this.state.currentTurnPlayerId) {
        return { ok: false, reason: 'not the active player' };
      }
    }
    if (intent === 'play_defense') {
      if (this.state.phase !== Phase.defense || sessionId !== this.state.pendingAttackTargetId) {
        return { ok: false, reason: 'not the defending player' };
      }
      if (payload.targetTriggerId !== this.state.pendingTriggerId) {
        return { ok: false, reason: 'unknown trigger' };
      }
    }

    // §6 two-action cap — after the winner/phase/ownership guards but before
    // toCommandIntent, so a rejected or unrouted intent never burns an
    // action. EvalCommand also permits Phase.resolution; an eval landing
    // there is still this turn's economy (the counter only resets in
    // requestEndTurn), so the cap counts — and can block — it here too.
    if (ACTION_COUNTING_INTENTS.has(intent)) {
      const player = this.state.players.get(sessionId);
      if (player && player.actionsUsedThisTurn >= MAX_ACTIONS_PER_TURN) {
        return { ok: false, reason: 'turn action limit reached' };
      }
    }

    const routed = toCommandIntent(this.state, this.profile, sessionId, intent, payload);
    if (routed && 'ok' in routed) {
      return routed;
    }
    if (!routed) {
      const unrouted = intent === 'play_card' ? unroutedPlayCardReason(this.state, sessionId, payload) : undefined;
      return { ok: false, reason: unrouted ?? `unsupported intent ${intent}` };
    }
    const commandIntent = routed;
    const result = this.dispatchCommand(commandIntent);
    if (result instanceof Promise) {
      return result.then((resolved) => this.applyPostPlayProcessing(resolved, intent, payload, sessionId));
    }
    return this.applyPostPlayProcessing(result, intent, payload, sessionId);
  }

  /**
   * Cards a deck can supply right now: pile length plus the graveyard cards
   * DrawCommand's accepts-rule could reshuffle in (same deckType, non-Anchor).
   * Shared by the draw_cards preflight and the draw-deadline auto-draw.
   */
  private drawSupplyFor(
    player: PlayerSchema | undefined,
    deck: 'fcc' | 'number' | 'action',
  ): number {
    const pile = deck === 'fcc'
      ? player?.deckFCC
      : deck === 'number'
        ? player?.deckNumber
        : player?.deckAction;
    const recyclable = player
      ? [...player.discardGraveyard].filter(
        (card) => card?.deckType === deck && card?.subtype !== 'Anchor',
      ).length
      : 0;
    return (pile?.length ?? 0) + recyclable;
  }

  /**
   * Draw-deadline resolution: the absent active player still draws — take up
   * to 2 cards in fixed deck order (the house default is deterministic and
   * supply-bound), then advance draw→play so the normal turn cadence (play
   * deadline → settleTurnEnd → §8.5 counters) resumes. Runs for disconnected
   * seats too — the seat stays reclaimable while the match moves on.
   */
  private autoDrawForDeadline(playerId: string): void {
    const player = this.state.players.get(playerId);
    const decks: Array<{ deck: 'fcc' | 'number' | 'action'; count: number }> = [];
    let needed = 2;
    if (player) {
      for (const deck of ['fcc', 'number', 'action'] as const) {
        if (needed <= 0) break;
        const take = Math.min(needed, this.drawSupplyFor(player, deck));
        if (take > 0) {
          decks.push({ deck, count: take });
          needed -= take;
        }
      }
      for (const choice of decks) {
        const result = this.dispatchCommand({
          intent: 'draw',
          payload: { playerId, deck: choice.deck, count: choice.count },
        });
        // DrawCommand is synchronous and the supply was preflighted, so a
        // failure here shouldn't happen — but never strand the phase on one.
        if (result instanceof Promise || !result.ok) break;
      }
    }
    this.emitGameEvent('auto_draw', playerId, { decks, reason: 'deadline' });
    this.finalizeDraw(playerId);
  }

  private finalizeDraw(sessionId: string): CommandResult {
    this.phaseController.requestTransition(Phase.play);
    void sessionId;
    return { ok: true };
  }

  private applyPostPlayProcessing(
    result: CommandResult,
    intent: string,
    payload: Record<string, unknown>,
    sessionId: string,
  ): CommandResult {
    if (result.ok && intent === 'build_function' && this.state.phase === Phase.construction) {
      const board = this.findBoardForPlayer(sessionId, String(payload.boardId));
      const domain = (board?.domain ?? 'poly') as BaseDomain;
      const submission = this.phaseController.submitBuildFunction(sessionId, {
        expression: String(payload.expression),
        domain,
      });
      if (!submission.ok) {
        return { ok: false, reason: submission.reason ?? 'build_function rejected by phase' };
      }
      // The submission gate owns the write during construction — the command
      // stayed write-free so a rejected intent mutates nothing.
      const player = this.state.players.get(sessionId);
      if (player) {
        releaseVariableBudget(player);
        const symbols = listVariables(parseExpression(String(payload.expression)));
        const budget = consumeVariableBudget(player, symbols);
        if (!budget.ok) return { ok: false, reason: budget.reason };
      }
      if (board) board.expression = String(payload.expression);
      this.emitGameEvent('build_function', sessionId, { boardId: String(payload.boardId) });
    }
    if (result.ok && intent === 'play_defense') {
      // PlayDefenseCommand already zeroed the pending damage for a successful
      // defense; applyPendingAttack records the (negated) hit and clears state.
      this.applyPendingAttack();
      this.resolveTurn();
    }
    if (result.ok && !result.fizzled && (intent === 'eval_function' || intent === 'force_eval')) {
      this.phaseController.onEvalTurn();
    }
    // Spend one of the turn's two actions on any resolved action intent —
    // fizzles included (the card was used). Validation failures (ok:false)
    // don't consume.
    if (result.ok && ACTION_COUNTING_INTENTS.has(intent)) {
      const player = this.state.players.get(sessionId);
      if (player) player.actionsUsedThisTurn += 1;
    }
    // Rulebook §10.1: an undefined/infinite eval that destroyed the player's
    // last live board is an immediate loss — declared before the generic
    // board-wipe check so the winReason names the true cause.
    if (result.ok && intent === 'eval_function' && result.boardDestroyed === true) {
      this.checkUndefinedIntegralLoss(sessionId);
    }
    if (result.ok) this.runCheckWin();
    return result;
  }

  requestEndTurn(sessionId: string): CommandResult {
    // Same winnerless-gameOver guard as dispatchIntent: an abandoned
    // construction ends in phase=gameOver with state.winner === ''.
    if (this.state.winner || this.state.phase === Phase.gameOver) {
      return { ok: false, reason: 'game is over' };
    }
    const defenderPassing = this.state.phase === Phase.defense
      && sessionId === this.state.pendingAttackTargetId;
    if (this.state.phase !== Phase.play && !defenderPassing) {
      return { ok: false, reason: 'end turn only in play phase' };
    }
    if (this.state.phase === Phase.play && sessionId !== this.state.currentTurnPlayerId) {
      return { ok: false, reason: 'not the active player' };
    }
    const player = this.state.players.get(sessionId);
    if (!player) {
      return { ok: false, reason: 'player state missing' };
    }

    if (defenderPassing) {
      // The defender declines to respond — the pending attack lands.
      this.applyPendingAttack();
      this.resolveTurn();
      this.emitGameEvent('end_turn', sessionId);
      return { ok: true };
    }

    // All turn-end bookkeeping lives in settleTurnEnd so the manual end_turn,
    // deadline auto-pass, and defense-window intercept paths share exactly
    // one implementation (stalling counters, flag resets, isolation tick).
    this.settleTurnEnd(sessionId);

    if (this.state.pendingAttackTargetId) {
      // An attack was recorded this turn — open the defense window instead of
      // resolving. pendingTriggerId/defenseResponseUsed stay live until the
      // attack actually resolves.
      if (!this.state.pendingTriggerId) {
        this.state.pendingTriggerId = `attack-${this.state.turnIndex}`;
      }
      this.phaseController.requestTransition(Phase.defense);
    } else {
      this.applyPendingAttack();
      this.resolveTurn();
    }
    this.emitGameEvent('end_turn', sessionId);
    return { ok: true };
  }

  /**
   * Turn-end bookkeeping, run exactly once when a player's play phase ends —
   * by their own end_turn, a quiet deadline auto-pass, or the defense-window
   * intercept. Reads evaluatedThisTurn BEFORE resetting it (eval turns reset
   * the consecutive counter; no-eval turns increment both counters and may
   * trip the §8.5 showdown), clears the per-turn flags, and advances the
   * isolation countdown. Paths that merely continue a turn whose play-phase
   * end was already settled — defense→resolution auto-pass, defender pass,
   * play_defense — must NOT call this or the counters double.
   */
  private settleTurnEnd(playerId: string): void {
    const player = this.state.players.get(playerId);
    if (player) {
      if (player.evaluatedThisTurn) {
        this.phaseController.onEvalTurn();
      } else {
        const fsmEvents = this.phaseController.onNoEvalTurn();
        if (fsmEvents.includes('force-eval')) {
          // §8.5 anti-stall: settle a possible kill first and skip the
          // showdown entirely if the game is already decided. Any recorded
          // attack is still pending — it resolves via the defense window if
          // the game continues.
          this.runCheckWin();
          if (!this.state.winner) {
            this.runStallingForceEval(playerId);
          }
        }
      }
      player.aggressiveActionUsedThisTurn = false;
      player.offensivePlayedThisTurn = false;
      player.evaluatedThisTurn = false;
      player.actionsUsedThisTurn = 0;
    }
    this.state.forceEvalRequested = false;
    this.tickIsolationTimers();
  }

  // ─── State queries ─────────────────────────────────────────────────────────

  getPlayer(sessionId: string): PlayerSchema | undefined {
    return this.state.players.get(sessionId);
  }

  getStateSnapshot(): Record<string, unknown> {
    return buildStateSnapshot(this.state);
  }

  getStateSnapshotForPlayer(sessionId: string): Record<string, unknown> {
    return buildStateSnapshotForPlayer(this.state, sessionId);
  }

  // ─── Private helpers ───────────────────────────────────────────────────────


  private seedPlayerDecks(player: PlayerSchema): void {
    dealOpening({
      player,
      catalog: loadCatalog(),
      rng: this.rng,
      // Vitest fixtures give specific cards; a random starter five would
      // duplicate those ids. Production still deals profile.starterCount.
      starterCount: process.env.VITEST ? 0 : this.profile.setup.starterCount,
      baseDomains: this.profile.setup.baseDomains as BaseDomain[],
    });

    this.state.deckCounts.set(`${player.sessionId}_fcc`, player.deckFCC.length);
    this.state.deckCounts.set(`${player.sessionId}_number`, player.deckNumber.length);
    this.state.deckCounts.set(`${player.sessionId}_action`, player.deckAction.length);
  }

  private tickIsolationTimers(): void {
    // Modes without the isolation win path (Classic Clash) never run the
    // countdown — variable_isolation_timers stays empty in snapshots.
    if (!this.profile.win.isolation) return;
    for (const [id, p] of this.state.players.entries()) {
      // W9-T6 isolation pin (rulebook "reduce the opponent's function to a
      // single variable"): the countdown runs only while the player has at
      // least one ACTIVE board and every active board is reduced to <= 1
      // distinct variable — `3*x`, `x^2`, `x+1` now count, not just the
      // single-letter literal. An evaluated board stays active with
      // expression='' and is unparseable, so it cannot establish "reduced"
      // and pauses/clears the timer instead. checkWin kills on the MAIN
      // board landing in [isolationMinVars, isolationMaxVars] — 0..1 in
      // every shipped profile, the same <=1 semantics the countdown starts
      // on (W14 §10.3: the old exactly-1 kill band let constant-only
      // boards stall the win forever).
      const activeBoards = [...p.boards].filter(
        (board): board is NonNullable<typeof board> => board !== undefined && board.isActive,
      );
      const reduced = activeBoards.length > 0 && activeBoards.every((board) => {
        const vars = distinctVariablesInExpression(board.expression);
        return vars !== undefined && vars <= this.profile.isolationMaxVars;
      });
      if (reduced) {
        const current = this.state.variable_isolation_timers.get(id);
        if (current === undefined) {
          this.state.variable_isolation_timers.set(id, this.profile.isolationRebuildTurns);
        } else if (current > 0) {
          this.state.variable_isolation_timers.set(id, current - 1);
        }
      } else if (this.state.variable_isolation_timers.has(id)) {
        this.state.variable_isolation_timers.delete(id);
      }
    }
  }

  /** Map a seated player onto the win-engine surface (same fields checkWin uses). */
  private winPlayerFor(sessionId: string): WinPlayer | undefined {
    const player = this.state.players.get(sessionId);
    if (!player) return undefined;
    return {
      id: player.sessionId,
      hp10: player.hp10,
      everGainedHP: player.everGainedHP,
      mainBoardExpr: [...player.boards][0]?.expression,
      boards: [...player.boards]
        .filter((b): b is NonNullable<typeof b> => b !== undefined)
        .map((b) => ({
          destroyed: (b as { destroyed?: boolean }).destroyed,
          isActive: b.isActive,
          isSingular: b.isSingular,
          dimension: b.dimension > 0 ? b.dimension : undefined,
        })),
    };
  }

  private isEliminated(sessionId: string): boolean {
    const mapped = this.winPlayerFor(sessionId);
    if (!mapped) return false;
    return eliminationReason(mapped, {
      players: [mapped],
      variableIsolationTimers: this.state.variable_isolation_timers,
    }, this.profile) !== undefined;
  }

  /**
   * Clockwise pass among seated players (rulebook §4.1). 2P still ping-pongs
   * every seat so a same-tick kill keeps the historical "rotate then
   * checkWin" owner. With 3+ seats, eliminated players are skipped so a
   * mid-match knockout cannot stall the table on a dead turn.
   */
  private rotateTurnOwner(): void {
    const playerIds = [...this.state.players.keys()];
    if (playerIds.length < 2) return;
    const alive = playerIds.filter((id) => !this.isEliminated(id));
    const ring = playerIds.length > 2 && alive.length >= 2 ? alive : playerIds;
    const currentIndex = ring.indexOf(this.state.currentTurnPlayerId);
    const from = currentIndex >= 0 ? currentIndex : 0;
    this.state.currentTurnPlayerId = ring[(from + 1) % ring.length] ?? ring[0];
  }

  private emitGameEvent(event: string, actorId: string, details: Record<string, unknown> = {}): void {
    this.eventListener?.({ event, actorId, details });
  }

  /** Apply a recorded attack once the defense window closes, then clear it. */
  private applyPendingAttack(): void {
    if (this.state.pendingAttackDamage10 <= 0 && !this.state.pendingAttackTargetId) return;
    const target = this.state.players.get(this.state.pendingAttackTargetId);
    let damage10 = this.state.pendingAttackDamage10;
    // Euler's Ward (act-artifact-theorem-001, {persistent:true}): halves every
    // incoming attack while active — pinned as a persistent passive, not a
    // consume-on-hit negate. Ordering pin: shield absorb already reduced the
    // pending amount upstream in PlayDefenseCommand, so the ward halves the
    // residual.
    const artifactHalved = damage10 > 0 && target?.artifactTheoremActive === true;
    if (artifactHalved) damage10 = Math.floor(damage10 / 2);
    if (target) {
      target.hp10 = Math.max(0, target.hp10 - damage10);
    }
    this.emitGameEvent('attack_resolved', this.state.pendingAttackSourceId, {
      damage10,
      targetId: this.state.pendingAttackTargetId,
      ...(artifactHalved ? { artifactHalved: true } : {}),
    });
    this.state.pendingAttackDamage10 = 0;
    this.state.pendingAttackSourceId = '';
    this.state.pendingAttackTargetId = '';
    this.state.pendingTriggerId = '';
    this.state.defenseResponseUsed = false;
  }

  /** Close out the current turn: resolution → draw, rotate the owner, check wins. */
  private resolveTurn(): void {
    const phase = this.phaseController.phase;
    if (phase === Phase.play || phase === Phase.defense) {
      this.phaseController.requestTransition(Phase.resolution);
    }
    this.phaseController.requestTransition(Phase.draw);
    this.rotateTurnOwner();
    this.runCheckWin();
  }

  private runCheckWin(): void {
    // gameOver is terminal for win adjudication too — a stalled draw leaves
    // winner unset, so without the phase check a same-tick isolation timer
    // could still award a win (and a second game_over) after the draw.
    if (this.state.winner || this.state.phase === Phase.gameOver) return;
    const result = checkWin({
      players: [...this.state.players.values()].map((player) => ({
        id: player.sessionId,
        hp10: player.hp10,
        everGainedHP: player.everGainedHP,
        mainBoardExpr: [...player.boards][0]?.expression,
        boards: [...player.boards]
          .filter((b): b is NonNullable<typeof b> => b !== undefined)
          .map((b) => ({
            destroyed: (b as { destroyed?: boolean }).destroyed,
            isActive: b.isActive,
            isSingular: b.isSingular,
            // Schema dimension 0 means "scalar board", not a collapsed vector
            // space — only a real rank may feed the dim0 win condition.
            dimension: b.dimension > 0 ? b.dimension : undefined,
          })),
      })),
      variableIsolationTimers: this.state.variable_isolation_timers,
    }, this.profile);
    if (!result.winner) return;
    this.declareWinner(result.winner, result.loser, WIN_REASON_BY_ENGINE[result.reason ?? ''] ?? '');
  }

  /**
   * Construction deadline elapsed with incomplete submissions — the FSM's
   * AFK safeguard already moved the game to gameOver. A lone submitter wins
   * by abandonment; with zero submissions the game ends a documented draw
   * (phase gameOver, no winner, winReason 'abandoned').
   */
  private resolveConstructionAbandonment(): void {
    const submissions = this.phaseController.fsm.state.buildSubmissions;
    const submitters = [...this.state.players.keys()].filter((id) => submissions?.get(id) === true);
    // 2P: a lone submitter wins; zero submissions draw. With 3+ seats a
    // partial table of submitters is also a draw — awarding the first
    // builder would invent a winner the rulebook never names.
    if (submitters.length === 1) {
      const submitter = submitters[0];
      const loser = [...this.state.players.keys()].find((id) => id !== submitter);
      this.declareWinner(submitter, loser, 'abandoned');
      return;
    }
    this.state.winReason = 'abandoned';
    this.emitGameEvent('game_over', '', { winner: null, loser: '', winReason: 'abandoned' });
  }

  /**
   * Rulebook §10.1 — "Undefined evaluation results in immediate loss of the
   * game", read with the "integral to the player's survival" qualifier: only
   * an undefined/infinite eval that destroyed the player's LAST live board
   * ends the game; while another board survives it is a board-kill like any
   * other. Called at the sites where an undefined eval result lands
   * (eval_function, runForceEval) so the winReason names the true cause
   * instead of surfacing later as a generic board-wipe. Variable Isolation
   * gates it off — an eval-mishap board is merely dead there, not fatal
   * (doc §3/OQ-12).
   */
  private checkUndefinedIntegralLoss(playerId: string): void {
    if (!this.profile.win.undefinedIntegralLoss || this.state.winner) return;
    const player = this.state.players.get(playerId);
    if (!player) return;
    if ([...player.boards].some((board) => isBoardAlive(board))) return;
    const remaining = [...this.state.players.keys()].filter(
      (id) => id !== playerId && !this.isEliminated(id),
    );
    // 2P: one remaining seat wins immediately. 3+: only the last survivor.
    if (remaining.length === 1 && remaining[0]) {
      this.declareWinner(remaining[0], playerId, 'undefined_integral_loss');
    }
  }

  /**
   * Single point where state.winner flips unset→set. Both runCheckWin and
   * runForceEval funnel here so the 'game_over' game_event fires exactly
   * once per game; transports translate it into their wire frame.
   */
  private declareWinner(winnerId: string, loserId: string | undefined, wireReason: string): void {
    if (this.state.winner) return;
    this.state.winner = winnerId;
    this.state.winReason = wireReason;
    this.phaseController.requestTransition(Phase.gameOver);
    this.emitGameEvent('game_over', winnerId, {
      winner: winnerId,
      loser: loserId ?? '',
      winReason: wireReason === '' ? null : wireReason,
    });
  }

  /**
   * CommandContext.forceEval — evaluate every player's main board at the VVC
   * value, resolve the showdown, and copy resulting HP back onto the schema.
   */
  private runForceEval(nominatorId: string, vvcValue: number): unknown {
    const wrappers: ForceEvalPlayer[] = [];
    // §10.1: players whose LIVE main board just eval'd undefined — the loss
    // lands during evaluation, ahead of the domination ruling. Only a board
    // that was alive can be "integral to survival" — re-marking an
    // already-dead board destroys nothing.
    const undefinedEvalPlayerIds: string[] = [];
    for (const player of this.state.players.values()) {
      const board = [...player.boards][0];
      const evaluated = evaluate({ expression: board?.expression ?? '' }, 0, vvcValue);
      let lastForceValue = 0;
      if (evaluated.undefined) {
        // A board already holding '' is a legitimately-evaluated/rebuildable
        // board (the post-eval state) — the showdown must not re-destroy it
        // as a failed evaluation and feed a boardWipe on an empty board.
        if (board && board.expression.trim() !== '') {
          if (isBoardAlive(board)) undefinedEvalPlayerIds.push(player.sessionId);
          board.isActive = false;
        }
      } else {
        lastForceValue = evaluated.value;
      }
      wrappers.push({
        id: player.sessionId,
        hp10: player.hp10,
        lastForceValue,
        boards: [...player.boards].filter((b): b is NonNullable<typeof b> => b !== undefined),
      });
    }
    const result = engineForceEval({ players: wrappers }, { nominatorId });
    for (const wrapper of wrappers) {
      const player = this.state.players.get(wrapper.id);
      if (player) player.hp10 = wrapper.hp10;
    }
    // §10.1 first: an undefined eval that took the player's last board is an
    // immediate loss — declared ahead of the domination ruling so the reason
    // reflects what actually ended the game.
    for (const playerId of undefinedEvalPlayerIds) {
      this.checkUndefinedIntegralLoss(playerId);
    }
    // Domination → declareWinner is a win path the profile may disable
    // (Variable Isolation). The HP redistribution / failed-nomination board
    // destruction above still runs — only the winner declaration is gated.
    if (result.winner && this.profile.win.forceDomination) {
      const winnerId = result.winner;
      const loserId = [...this.state.players.keys()].find((id) => id !== winnerId);
      this.declareWinner(winnerId, loserId, 'force_eval_domination');
    }
    // A failed nomination destroys the initiator's main board — which may also
    // end the game — so always follow up with a win check.
    this.runCheckWin();
    return result;
  }

  /**
   * Rulebook §8.5 anti-stall showdown, fired when a no-eval counter trips.
   *
   * v1 auto-trigger contract:
   * - The nominator is the player whose turn just ended — the staller pays any
   *   failed-domination penalty, which is the anti-stall pressure.
   * - vvcValue is fixed at 1, a neutral fixed point: an automatic trigger has
   *   no per-player VVC choice.
   * - No Force Evaluation card is consumed — this is a phase event, not a
   *   card play.
   * - consecutive_no_eval_turns restarts afterward (a forced eval is an eval);
   *   global_no_eval_turns never resets (locked constraint).
   */
  private runStallingForceEval(nominatorId: string): void {
    const counter = this.state.consecutive_no_eval_turns >= STALLING_CONSECUTIVE_LIMIT ? 'consecutive' : 'global';
    // Once the never-resetting global counter sits at its cap a non-terminal
    // answer would fire every turn forever — the profile's endgame resolution
    // takes over there (wave-14 T2 / OQ-8; wave-19: every shipped profile now
    // resolves 'draw' — the CC soak showed per-trip showdowns never terminate
    // under symmetric play). 'soft_wipe' means "no special resolution — keep
    // the per-trip stallingEval" and ships unused by design.
    const resolution = this.state.global_no_eval_turns >= STALLING_GLOBAL_LIMIT
      ? this.profile.stallingResolution
      : 'soft_wipe';
    this.emitGameEvent('force_eval', nominatorId, resolution === 'soft_wipe'
      ? { trigger: 'stalling', counter }
      : { trigger: 'stalling', counter, resolution });
    if (resolution === 'draw') {
      this.declareStalledDraw();
      return;
    }
    const softWipe = resolution === 'soft_wipe' && this.profile.stallingEval === 'soft_wipe';
    if (!softWipe) {
      this.runForceEval(nominatorId, 1);
    } else {
      // VI §3.3/OQ-11: the standard showdown would destroy the staller's main
      // board — with boardWipe off that leaves them un-isolatable forever,
      // so the anti-stall trigger instead evaluates every active board at
      // vvc=1 and wipes each to '' (post-eval state, rebuildable through the
      // existing play-phase build_function path). No HP moves, nothing is
      // destroyed — stalling resets the siege for everyone.
      //
      // VI pacing (wt/vi-pacing): a board already inside the isolation net —
      // ≤ isolationMaxVars distinct vars, the same predicate the countdown
      // and the kill share — is the win path's progress, not stall debris.
      // Wiping it erased the strike AND cleared a running countdown ('' is
      // unparseable, so the next tickIsolationTimers deleted the timer):
      // every §8.5 trip rescued the about-to-be-isolated player, and soak
      // matches drew 'stalled' at the global cap despite double-digit
      // strikes. Reduced boards now keep their expressions (and their
      // timers) while every unreduced board still wipes — mid-siege strike
      // progress keeps its no-eval cost, and a reduced player can still
      // escape only by playing their way out (addTerm/eval/addBoard), not
      // by the stall counter firing on schedule.
      for (const player of this.state.players.values()) {
        for (const board of player.boards) {
          if (!board || !board.isActive) continue;
          const vars = distinctVariablesInExpression(board.expression);
          if (
            this.profile.win.isolation
            && vars !== undefined
            && vars <= this.profile.isolationMaxVars
          ) continue;
          evaluate({ expression: board.expression }, 0, 1);
          board.expression = '';
        }
      }
    }
    this.phaseController.onEvalTurn();
  }

  /**
   * §8.5 endgame for a 'draw' stallingResolution: the never-resetting global
   * cap means the players could not produce an eval in twenty turns, so the
   * match is declared a draw — no winner, winReason 'stalled'. Mirrors
   * declareWinner's once-only game_over contract minus the winner to name;
   * the client renders an empty winner as "Draw".
   */
  private declareStalledDraw(): void {
    if (this.state.winner || this.state.phase === Phase.gameOver) return;
    this.state.winReason = 'stalled';
    this.phaseController.requestTransition(Phase.gameOver);
    this.emitGameEvent('game_over', '', { winner: null, loser: '', winReason: 'stalled' });
  }


  private findBoardForPlayer(sessionId: string, boardId: string): FunctionBoardSchema | undefined {
    const player = this.state.players.get(sessionId);
    if (!player) return undefined;
    return [...player.boards].find((b) => b?.boardId === boardId);
  }

  private dispatchCommand(commandIntent: CommandIntent): CommandResult | Promise<CommandResult> {
    return this.commandDispatcher.dispatch(this.state as unknown as CommandState, {
      evalEngine: { evaluate },
      forceEval: (_state, nominatorId, vvcValue) => this.runForceEval(nominatorId, vvcValue),
      emitGameEvent: (event, actorId, details) => this.emitGameEvent(event, actorId, details ?? {}),
      // Commands read the room's resolved rules overlay from here — mode =
      // data, never a mode string re-resolved inside a command.
      profile: this.profile,
    }, commandIntent);
  }


  private readDrawChoices(
    payload: Record<string, unknown>,
  ): Array<{ deck: 'fcc' | 'number' | 'action'; count: number }> | undefined {
    if (!Array.isArray(payload.deckChoices)) return undefined;
    const choices: Array<{ deck: 'fcc' | 'number' | 'action'; count: number }> = [];
    for (const rawChoice of payload.deckChoices) {
      if (typeof rawChoice !== 'object' || rawChoice === null) return undefined;
      const choice = rawChoice as { deck?: unknown; count?: unknown };
      if (
        (choice.deck !== 'fcc' && choice.deck !== 'number' && choice.deck !== 'action')
        || typeof choice.count !== 'number'
        || !Number.isInteger(choice.count)
        || choice.count < 1
        || choice.count > 2
      ) {
        return undefined;
      }
      choices.push({ deck: choice.deck, count: choice.count });
    }
    return choices;
  }
}
