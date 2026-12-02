import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { NerdiClashRoom } from '../../rooms/NerdiClashRoom.js';
import { MatchStore } from '../../persistence/match-store.js';
import { getCardById } from '../../data/load-catalog.js';
import { catalogCardToSchema, type PlayerSchema } from '../../state/schema.js';
import type { CommandResult } from '../../commands/base.js';

/**
 * Mutation pins — not the place for new behavioral tests.
 *
 * These cases kill Stryker survivors in NerdiClashRoom (Colyseus lifecycle).
 * The room is prototype-created (the Colyseus base hides state behind
 * #private fields), matching the match-persistence.test.ts harness; no
 * ports are bound. They hold the coverage floor. Do not delete them, and
 * do not add feature tests here.
 *
 * Put new room lifecycle in wave4-lifecycle or match-persistence. Put new
 * game rules in defense-window, draw-deadline, stalling-force-eval, or
 * command-semantics. Product transport coverage belongs in json-bridge/.
 */

interface TestClient {
  sessionId: string;
  send(type: string, payload: unknown): void;
  leave(code?: number): void;
  view?: { add(value: unknown): void };
}

interface TestRoom {
  game: NerdiClashGame;
  mode: string;
  matchStore?: MatchStore;
  matchStartedAt: number;
  matchRecorded: boolean;
  disconnectTimer: unknown;
  intentQueue: Promise<void>;
  tickQueued: boolean;
  clients: { length: number };
  autoDispose: boolean;
  locked: boolean;
  broadcast(type: string, payload: unknown): void;
  setState(state: unknown): void;
  setMetadata(metadata: Record<string, string>): Promise<void>;
  onMessage(type: string, cb: unknown): void;
  setSimulationInterval(cb: (dt: number) => void, delay?: number): void;
  lock(): Promise<void>;
  disconnect(): Promise<unknown>;
  allowReconnection(client: TestClient, seconds: number): Promise<unknown>;
  onCreate(options: unknown): Promise<void>;
  onJoin(client: TestClient, options?: unknown): Promise<void>;
  onLeave(client: TestClient, consented: boolean): Promise<void>;
  onDispose(): void;
  dispatchIntent(client: TestClient, intent: string, payload: Record<string, unknown>): Promise<void>;
  requestEndTurn(client: TestClient): Promise<void>;
}

interface RoomHarness {
  room: TestRoom;
  broadcasts: Array<{ type: string; payload: Record<string, unknown> }>;
  messageTypes: string[];
  metadata: Record<string, string> | undefined;
  tickCb: (() => void) | undefined;
  lockCount: () => number;
  disconnectCount: () => number;
  allowReconnection: ReturnType<typeof vi.fn>;
  clients: TestClient[];
}

function makeRoom(opts: { allowReconnectionImpl?: () => Promise<unknown> } = {}): RoomHarness {
  const broadcasts: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const messageTypes: string[] = [];
  const joined: TestClient[] = [];
  let metadata: Record<string, string> | undefined;
  let tickCb: (() => void) | undefined;
  let locks = 0;
  let disconnects = 0;
  const room = Object.create(NerdiClashRoom.prototype) as TestRoom;
  for (const key of [
    'maxClients', 'patchRate', 'autoDispose', 'maxMessagesPerSecond',
    'locked', 'state', 'clients', 'roomId', 'roomName',
  ]) {
    Object.defineProperty(room, key, { value: undefined, writable: true, configurable: true });
  }
  const allowReconnection = vi.fn(opts.allowReconnectionImpl ?? (() => Promise.resolve({})));
  // Class fields never initialize on a prototype-created instance.
  room.intentQueue = Promise.resolve();
  room.tickQueued = false;
  room.disconnectTimer = undefined;
  room.broadcast = (type, payload) => broadcasts.push({ type, payload: payload as Record<string, unknown> });
  room.setState = () => undefined;
  room.setMetadata = async (m) => { metadata = m; };
  room.onMessage = (type) => { messageTypes.push(type); };
  room.setSimulationInterval = (cb) => { tickCb = cb as () => void; };
  room.lock = async () => { locks += 1; };
  room.disconnect = async () => { disconnects += 1; };
  room.allowReconnection = allowReconnection as unknown as TestRoom['allowReconnection'];
  return {
    room,
    broadcasts,
    messageTypes,
    get metadata() { return metadata; },
    get tickCb() { return tickCb; },
    lockCount: () => locks,
    disconnectCount: () => disconnects,
    allowReconnection,
    clients: joined,
  } as unknown as RoomHarness;
}

function makeClient(h: RoomHarness, sessionId: string, withView = true): TestClient & { sent: Array<{ type: string; payload: Record<string, unknown> }>; viewAdds: unknown[] } {
  const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const viewAdds: unknown[] = [];
  const client = {
    sessionId,
    sent,
    viewAdds,
    send(type: string, payload: unknown) {
      sent.push({ type, payload: payload as Record<string, unknown> });
    },
    leave: vi.fn(),
    view: withView ? { add(value: unknown) { viewAdds.push(value); } } : undefined,
  };
  h.clients.push(client);
  h.room.clients = { length: h.clients.length };
  return client;
}

function requirePlayer(game: NerdiClashGame, sessionId: string): PlayerSchema {
  const player = game.getPlayer(sessionId);
  if (!player) throw new Error(`missing player ${sessionId}`);
  return player;
}

function boardIdFor(game: NerdiClashGame, sessionId: string): string {
  const board = requirePlayer(game, sessionId).boards[0];
  if (!board) throw new Error(`missing board for ${sessionId}`);
  return board.boardId;
}

function dispatch(game: NerdiClashGame, sessionId: string, intent: string, payload: Record<string, unknown>): Promise<CommandResult> {
  return Promise.resolve(game.dispatchIntent(sessionId, intent, payload));
}

/** Drive the room's game to a decided hp_zero win for p1. */
async function driveToHpZeroWin(game: NerdiClashGame): Promise<void> {
  await dispatch(game, 'p1', 'build_function', { boardId: boardIdFor(game, 'p1'), expression: 'x^2' });
  await dispatch(game, 'p2', 'build_function', { boardId: boardIdFor(game, 'p2'), expression: 'x^3+x' });
  await dispatch(game, 'p1', 'draw_cards', { deckChoices: [{ deck: 'fcc', count: 2 }] });
  const p2 = requirePlayer(game, 'p2');
  p2.hp10 = 5;
  p2.everGainedHP = true;
  requirePlayer(game, 'p1').hand.push(catalogCardToSchema(getCardById('act-offensive-001')));
  const attack = await dispatch(game, 'p1', 'play_card', {
    cardId: 'act-offensive-001',
    target: { kind: 'opp', id: 'p2' },
  });
  if (!attack.ok) throw new Error(`attack rejected: ${attack.reason}`);
  game.requestEndTurn('p1');
  game.requestEndTurn('p2');
  if (game.state.winner !== 'p1') throw new Error(`expected p1 win, got ${game.state.winner}`);
}

describe('onCreate option guards', () => {
  it('tolerates a null options bag', async () => {
    const h = makeRoom();
    await expect(h.room.onCreate(null)).resolves.toBeUndefined();
  });

  it('tolerates an undefined options bag', async () => {
    const h = makeRoom();
    await expect(h.room.onCreate(undefined)).resolves.toBeUndefined();
  });

  it('tolerates a primitive options bag', async () => {
    const h = makeRoom();
    await expect(h.room.onCreate('x')).resolves.toBeUndefined();
  });

  it('reads the requested mode through to metadata + profile', async () => {
    const h = makeRoom();
    await h.room.onCreate({ mode: 'variable_isolation' });
    expect(h.metadata).toEqual({ mode: 'variable_isolation' });
    expect(h.room.game.profile.win.isolation).toBe(true);
  });

  it('keeps the default mode for an unknown/absent value', async () => {
    const h = makeRoom();
    await h.room.onCreate({ mode: 'bogus' });
    expect(h.metadata).toEqual({ mode: 'nerdiclash' });
    const h2 = makeRoom();
    await h2.room.onCreate({});
    expect(h2.metadata).toEqual({ mode: 'nerdiclash' });
  });

  it('accepts a real MatchStore from options and records with room nerdiclash', async () => {
    const store = new MatchStore(':memory:');
    const h = makeRoom();
    await h.room.onCreate({ matchStore: store });
    const game = h.room.game;
    game.addPlayer('p1', 'Alice');
    game.addPlayer('p2', 'Bob');
    game.startGame();
    await driveToHpZeroWin(game);
    const db = (store as unknown as { db: { prepare(sql: string): { all(): unknown[] } } }).db;
    const rows = db.prepare('SELECT room FROM matches').all() as Array<{ room: string }>;
    expect(rows[0]?.room).toBe('nerdiclash');
    store.close();
  });
});

describe('onCreate wiring', () => {
  it('configures the room shell', async () => {
    const h = makeRoom();
    await h.room.onCreate({});
    expect(h.room.autoDispose).toBe(true);
    expect(h.tickCb).toBeDefined();
  });

  it('registers ping plus every canonical gameplay message', async () => {
    const h = makeRoom();
    await h.room.onCreate({});
    expect(h.messageTypes).toContain('ping');
    for (const type of [
      'build_function', 'play_card', 'draw_cards', 'set_trap', 'play_defense',
      'eval_function', 'force_eval', 'end_turn', 'leave_room',
    ]) {
      expect(h.messageTypes).toContain(type);
    }
  });

  it('broadcasts game events as { event: json-string, actorId, turnId }', async () => {
    const h = makeRoom();
    await h.room.onCreate({});
    const game = h.room.game;
    game.addPlayer('p1', 'A');
    game.addPlayer('p2', 'B');
    game.startGame();
    await dispatch(game, 'p1', 'build_function', {
      boardId: boardIdFor(game, 'p1'),
      expression: 'x^2',
    });
    const frame = h.broadcasts.find((b) => b.type === 'game_event');
    expect(frame).toBeDefined();
    expect(typeof frame?.payload.event).toBe('string');
    const parsed = JSON.parse(String(frame?.payload.event)) as { type?: string; boardId?: string };
    expect(parsed.type).toBe('build_function');
    expect(frame?.payload.actorId).toBe('p1');
  });

  it('broadcasts the dedicated game_over frame with winnerId + winReason', async () => {
    const h = makeRoom();
    await h.room.onCreate({});
    const game = h.room.game;
    game.addPlayer('p1', 'Alice');
    game.addPlayer('p2', 'Bob');
    game.startGame();
    await driveToHpZeroWin(game);
    const over = h.broadcasts.find((b) => b.type === 'game_over');
    expect(over?.payload).toEqual({ winnerId: 'p1', winReason: 'hp_zero' });
  });
});

describe('onJoin', () => {
  it('locks the room and starts the game at two seats', async () => {
    const h = makeRoom();
    await h.room.onCreate({});
    const p1 = makeClient(h, 'p1');
    await h.room.onJoin(p1, { displayName: 'Alice' });
    const p2 = makeClient(h, 'p2');
    await h.room.onJoin(p2, { displayName: 'Bob' });
    expect(h.lockCount()).toBe(1);
    expect(h.room.game.state.phase).toBe(Phase.construction);
  });

  it('uses the join displayName over the sessionId', async () => {
    const h = makeRoom();
    await h.room.onCreate({});
    const p1 = makeClient(h, 'p1');
    await h.room.onJoin(p1, { displayName: 'Alice' });
    expect(h.room.game.getPlayer('p1')?.displayName).toBe('Alice');
    // An empty option bag falls back to the sessionId.
    const h2 = makeRoom();
    await h2.room.onCreate({});
    const bare = makeClient(h2, 'seat-x');
    await h2.room.onJoin(bare, {});
    expect(h2.room.game.getPlayer('seat-x')?.displayName).toBe('seat-x');
  });

  it('ignores non-string/non-object join options without throwing', async () => {
    const h = makeRoom();
    await h.room.onCreate({});
    const p1 = makeClient(h, 'p1');
    await expect(h.room.onJoin(p1, null)).resolves.toBeUndefined();
    expect(h.room.game.getPlayer('p1')?.displayName).toBe('p1');
    const h2 = makeRoom();
    await h2.room.onCreate({});
    const p2 = makeClient(h2, 'p2');
    await expect(h2.room.onJoin(p2, { displayName: 42 })).resolves.toBeUndefined();
    expect(h2.room.game.getPlayer('p2')?.displayName).toBe('p2');
  });

  it('registers the player and hand cards into the private view', async () => {
    const h = makeRoom();
    await h.room.onCreate({});
    const p1 = makeClient(h, 'p1');
    await h.room.onJoin(p1, {});
    const player = h.room.game.getPlayer('p1');
    expect(p1.viewAdds).toContain(player);
    expect(p1.viewAdds.length).toBeGreaterThanOrEqual(1 + player!.hand.length);
  });

  it('skips the private view entirely when the client has none', async () => {
    const h = makeRoom();
    await h.room.onCreate({});
    const p1 = makeClient(h, 'p1', false);
    await expect(h.room.onJoin(p1, {})).resolves.toBeUndefined();
    expect(h.room.game.getPlayer('p1')).toBeDefined();
  });
});

describe('mid-defense rejoin', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function roomInDefense(h: RoomHarness, deadlineOffset: number): Promise<void> {
    await h.room.onCreate({});
    h.room.game.addPlayer('p1', 'A');
    h.room.game.addPlayer('p2', 'B');
    h.room.game.state.phase = Phase.defense;
    h.room.game.state.turnDeadline = Date.now() + deadlineOffset;
  }

  it('sends the rejoiner a defense_resumed frame while the window is live', async () => {
    const h = makeRoom();
    await roomInDefense(h, 5_000);
    const late = makeClient(h, 'late');
    await h.room.onJoin(late, {});
    const frame = late.sent.find((m) => m.type === 'game_event');
    expect(frame).toBeDefined();
    const parsed = JSON.parse(String(frame?.payload.event)) as { type?: string; deadline?: number };
    expect(parsed.type).toBe('defense_resumed');
    expect(parsed.deadline).toBe(1_005_000);
    expect(frame?.payload.actorId).toBe('late');
  });

  it('does not resume a defense window outside the defense phase', async () => {
    const h = makeRoom();
    await h.room.onCreate({});
    h.room.game.addPlayer('p1', 'A');
    h.room.game.addPlayer('p2', 'B');
    h.room.game.state.phase = Phase.play;
    h.room.game.state.turnDeadline = Date.now() + 5_000;
    const late = makeClient(h, 'late');
    await h.room.onJoin(late, {});
    expect(late.sent.filter((m) => m.type === 'game_event')).toEqual([]);
  });

  it('does not resume a defense window whose deadline already elapsed', async () => {
    const h = makeRoom();
    await roomInDefense(h, -1);
    const late = makeClient(h, 'late');
    await h.room.onJoin(late, {});
    expect(late.sent.filter((m) => m.type === 'game_event')).toEqual([]);
  });

  it('does not resume exactly at the deadline boundary (> not >=)', async () => {
    const h = makeRoom();
    await roomInDefense(h, 0); // deadline === now
    const late = makeClient(h, 'late');
    await h.room.onJoin(late, {});
    expect(late.sent.filter((m) => m.type === 'game_event')).toEqual([]);
  });
});

describe('disconnect scheduling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function twoSeatedRoom(h: RoomHarness): Promise<[TestClient, TestClient]> {
    await h.room.onCreate({});
    const p1 = makeClient(h, 'p1');
    const p2 = makeClient(h, 'p2');
    await h.room.onJoin(p1, {});
    await h.room.onJoin(p2, {});
    return [p1, p2];
  }

  it('disconnects the room 30s after the last unconsented leave', async () => {
    const h = makeRoom({ allowReconnectionImpl: () => Promise.reject(new Error('gone')) });
    const [p1, p2] = await twoSeatedRoom(h);
    await h.room.onLeave(p1, false);
    await h.room.onLeave(p2, false);
    expect(h.disconnectCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.disconnectCount()).toBe(1);
  });

  it('does not disconnect while a seat is still connected', async () => {
    const h = makeRoom({ allowReconnectionImpl: () => Promise.reject(new Error('gone')) });
    const [p1, p2] = await twoSeatedRoom(h);
    await h.room.onLeave(p1, false); // p2 still connected → nothing scheduled
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.disconnectCount()).toBe(0);
    expect(h.room.game.state.phase).toBe(Phase.construction);
  });

  it('re-checks connectivity when the timer fires — a rejoined seat blocks disconnect', async () => {
    const h = makeRoom({ allowReconnectionImpl: () => Promise.reject(new Error('gone')) });
    const [p1, p2] = await twoSeatedRoom(h);
    await h.room.onLeave(p1, false);
    await h.room.onLeave(p2, false);
    // Timer is armed; p1's seat flips back online before it fires.
    requirePlayer(h.room.game, 'p1').isConnected = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.disconnectCount()).toBe(0);
  });

  it('onDispose cancels the pending disconnect', async () => {
    const h = makeRoom({ allowReconnectionImpl: () => Promise.reject(new Error('gone')) });
    const [p1, p2] = await twoSeatedRoom(h);
    await h.room.onLeave(p1, false);
    await h.room.onLeave(p2, false);
    h.room.onDispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.disconnectCount()).toBe(0);
  });

  it('re-arms the disconnect when the reconnect window expires after the first timer fired', async () => {
    // The catch-path schedule matters only when the first timer already ran:
    // allowReconnection stays pending past the 30s mark, then rejects.
    const rejects: Array<(err: Error) => void> = [];
    const h = makeRoom({
      allowReconnectionImpl: () => new Promise((_res, rej) => { rejects.push(rej); }),
    });
    const [p1, p2] = await twoSeatedRoom(h);
    const leaves = Promise.all([
      h.room.onLeave(p1, false),
      h.room.onLeave(p2, false),
    ]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.disconnectCount()).toBe(1);
    for (const rej of rejects) rej(new Error('gone'));
    await leaves;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.disconnectCount()).toBe(2);
  });
});
