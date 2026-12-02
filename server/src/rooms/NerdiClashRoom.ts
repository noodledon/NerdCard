import colyseus from 'colyseus';
import { GameRoomState, PlayerSchema } from '../state/schema.js';
import { Phase } from '../logic/fsm.js';
import { ErrorCode, errorCodeForReason } from '../shared/ErrorCode.js';
import { registerHandlers, type HandlerClient } from './handlers.js';
import { NerdiClashGame } from './NerdiClashGame.js';
import { DEFAULT_MODE, isGameMode, type GameMode } from '../logic/modes.js';
import { MatchStore, recordGameOver } from '../persistence/match-store.js';
import { IdentitySchema } from '../shared/messages.js';

interface NerdiClashClient {
  sessionId: string;
  send(type: string, payload: unknown): void;
  leave(code?: number): void;
  view?: { add(value: unknown): void };
}

interface RoomBase {
  state: GameRoomState;
  clients: { length: number };
  maxClients: number;
  patchRate: number;
  autoDispose: boolean;
  maxMessagesPerSecond: number;
  locked: boolean;
  setState(state: GameRoomState): void;
  setPatchRate(milliseconds: number): void;
  setMetadata(metadata: Record<string, string>): Promise<void>;
  setSimulationInterval(callback: (deltaTime: number) => void, delay?: number): void;
  lock(): Promise<void>;
  disconnect(): Promise<unknown>;
  allowReconnection(client: NerdiClashClient, seconds: number): Promise<unknown>;
  onMessage(messageType: string, callback: (client: NerdiClashClient, payload: unknown) => void): void;
  broadcast(type: string, payload: unknown): void;
}

type RoomConstructor = new (...args: never[]) => RoomBase;
const ColyseusRoom = (colyseus as unknown as { Room: RoomConstructor }).Room;

type JoinOptions = { displayName?: string; identity?: string };

/** options.mode → GameMode; anything absent/unknown keeps the v1 default. */
function readModeOption(options: unknown): GameMode {
  if (typeof options !== 'object' || options === null) return DEFAULT_MODE;
  const candidate = (options as { mode?: unknown }).mode;
  return isGameMode(candidate) ? candidate : DEFAULT_MODE;
}

/**
 * options.matchStore → MatchStore — delivered via server.define's
 * defaultOptions (app.config merges them into onCreate options). Absent
 * means persistence is disabled (NERDICARD_DB=off or tests).
 */
function readMatchStoreOption(options: unknown): MatchStore | undefined {
  if (typeof options !== 'object' || options === null) return undefined;
  const candidate = (options as { matchStore?: unknown }).matchStore;
  return candidate instanceof MatchStore ? candidate : undefined;
}

/**
 * T10 — Colyseus transport wrapper for NerdiClash.
 *
 * All game logic lives in NerdiClashGame. This class only handles:
 * - Colyseus room lifecycle (onCreate, onJoin, onLeave)
 * - Client transport (broadcast, private views, reconnection)
 * - Delegating intents to the game instance
 */
export class NerdiClashRoom extends ColyseusRoom {
  private game!: NerdiClashGame;
  private mode: GameMode = DEFAULT_MODE;
  private disconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private matchStore: MatchStore | undefined;
  private matchStartedAt = 0;
  private matchRecorded: boolean | undefined;
  /**
   * Single ordered mutation lane — same rationale as the JSON bridge: a
   * SymPy-backed command awaits HTTP inside dispatchIntent, so concurrent
   * onMessage deliveries (or a simulation tick) could otherwise interleave
   * with it. Join/leave stay off the lane.
   */
  private intentQueue: Promise<void> = Promise.resolve();
  private tickQueued = false;

  async onCreate(options: unknown): Promise<void> {
    // Bridge parity: the room's mode arrives via creation options and is
    // fixed for the room's life. Unknown/absent values keep the v1 default.
    this.mode = readModeOption(options);
    this.matchStore = readMatchStoreOption(options);
    this.game = new NerdiClashGame(this.mode);
    this.matchStartedAt = Date.now();
    this.matchRecorded = false;
    this.setState(this.game.state);

    this.maxClients = 2;
    this.patchRate = 50;
    this.autoDispose = true;
    this.maxMessagesPerSecond = 10;

    this.game.setEventListener((ev) => {
      this.broadcast('game_event', {
        event: JSON.stringify({ type: ev.event, ...ev.details }),
        actorId: ev.actorId,
        turnId: this.game.state.turnIndex,
      });
      if (ev.event === 'game_over') {
        // Same dedicated game_over frame the JSON bridge sends — one
        // core emit, both transports translate.
        this.broadcast('game_over', {
          winnerId: typeof ev.details.winner === 'string' ? ev.details.winner : null,
          winReason: typeof ev.details.winReason === 'string' ? ev.details.winReason : null,
        });
        this.recordMatch(ev.details);
      }
    });

    await this.setMetadata({ mode: this.mode });

    this.onMessage('ping', () => undefined);
    registerHandlers(this, (type, handler) => {
      this.onMessage(type, (client, payload) => handler(client, payload));
    });
    this.setSimulationInterval(() => {
      this.queueTick();
    }, 250);
  }

  /** Append work to the mutation lane; the chain itself never rejects. */
  private runSerialized<T>(fn: () => T | Promise<T>): Promise<T> {
    const run = this.intentQueue.then(fn);
    this.intentQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  /** Enqueue the simulation tick behind any in-flight intent; coalesces. */
  private queueTick(): void {
    if (this.tickQueued) return;
    this.tickQueued = true;
    void this.runSerialized(() => {
      this.tickQueued = false;
      this.game.tick(Date.now());
    }).catch((err) => console.error('[NerdiClashRoom] tick error:', err));
  }

  onAuth(_client: NerdiClashClient, _options: unknown, _request: unknown): boolean {
    return true;
  }

  async onJoin(
    client: NerdiClashClient,
    options: unknown,
    _auth?: unknown,
  ): Promise<void> {
    this.cancelScheduledDisconnect();
    const joinOptions = this.readJoinOptions(options);
    const player = this.game.addPlayer(client.sessionId, joinOptions.displayName ?? client.sessionId, joinOptions.identity);

    this.registerPrivateView(client, player);
    if (this.game.state.phase === Phase.defense && this.game.state.turnDeadline > Date.now()) {
      client.send('game_event', {
        event: JSON.stringify({ type: 'defense_resumed', deadline: this.game.state.turnDeadline }),
        actorId: client.sessionId,
        turnId: this.game.state.turnIndex,
      });
    }

    if (this.clients.length === 2) {
      await this.lock();
      this.game.startGame();
    }
  }

  async onLeave(client: NerdiClashClient, consented: boolean): Promise<void> {
    this.game.removePlayer(client.sessionId);
    this.scheduleDisconnectWhenBothPlayersAreDisconnected();
    if (consented) return;

    try {
      await this.allowReconnection(client, 30);
    } catch {
      this.scheduleDisconnectWhenBothPlayersAreDisconnected();
    }
  }

  onDispose(): void {
    this.cancelScheduledDisconnect();
  }

  async dispatchIntent(client: HandlerClient, intent: string, payload: Record<string, unknown>): Promise<void> {
    const result = await this.runSerialized(async () =>
      this.game.dispatchIntent(client.sessionId, intent, payload));
    if (!result.ok) {
      client.send('error', {
        code: this.errorCodeFor(result.reason),
        message: result.reason ?? (intent === 'draw_cards' ? 'draw rejected' : 'command rejected'),
      });
    }
  }

  async requestEndTurn(client: HandlerClient): Promise<void> {
    const result = await this.runSerialized(() => this.game.requestEndTurn(client.sessionId));
    if (!result.ok) {
      client.send('error', { code: this.errorCodeFor(result.reason), message: result.reason ?? 'end turn failed' });
    }
  }

  private errorCodeFor(reason: string | undefined): ErrorCode {
    return errorCodeForReason(reason);
  }

  /**
   * Persist the finished match — parity with JsonBridgeServer.recordMatch
   * (wave-21). One game per room instance on this transport (no rematch
   * handler), so matchRecorded is belt-and-braces; persistence is
   * best-effort and must never break the game-over broadcast.
   */
  private recordMatch(details: Record<string, unknown>): void {
    if (!this.matchStore || this.matchRecorded) return;
    this.matchRecorded = true;
    try {
      recordGameOver(this.matchStore, {
        // This transport only ever serves the 'nerdiclash' room type —
        // unlike the bridge, room instances don't multiplex names. (Not
        // this.roomName: that's a #private-backed colyseus getter that
        // crashes on prototype-created test instances.)
        room: 'nerdiclash',
        mode: this.mode,
        startedAt: this.matchStartedAt,
        state: this.game.state,
      }, details);
    } catch (err) {
      console.error('[NerdiClashRoom] match record failed:', err);
    }
  }

  private registerPrivateView(client: NerdiClashClient, player: PlayerSchema): void {
    if (!client.view) return;
    client.view.add(player);
    for (const card of player.hand) client.view.add(card);
    for (const card of player.variableCards) client.view.add(card);
  }

  private allPlayersAreDisconnected(): boolean {
    return this.game.allPlayersAreDisconnected();
  }

  private scheduleDisconnectWhenBothPlayersAreDisconnected(): void {
    if (!this.allPlayersAreDisconnected() || this.disconnectTimer) return;
    this.disconnectTimer = setTimeout(() => {
      this.disconnectTimer = undefined;
      void this.disconnectIfBothPlayersAreStillDisconnected();
    }, 30_000);
  }

  private async disconnectIfBothPlayersAreStillDisconnected(): Promise<void> {
    if (this.allPlayersAreDisconnected()) await this.disconnect();
  }

  private cancelScheduledDisconnect(): void {
    if (!this.disconnectTimer) return;
    clearTimeout(this.disconnectTimer);
    this.disconnectTimer = undefined;
  }

  private readJoinOptions(options: unknown): JoinOptions {
    if (typeof options !== 'object' || options === null) return {};
    const candidate = options as { displayName?: unknown; identity?: unknown };
    // Lenient like displayName — the bridge hard-validates its wire, but a
    // malformed Colyseus join option just falls back to name-keyed stats
    // rather than blocking the seat.
    const identity = IdentitySchema.safeParse(candidate.identity);
    return {
      ...(typeof candidate.displayName === 'string' ? { displayName: candidate.displayName } : {}),
      ...(identity.success ? { identity: identity.data } : {}),
    };
  }
}
