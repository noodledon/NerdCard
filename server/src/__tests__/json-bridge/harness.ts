import { afterEach, beforeEach, expect } from 'vitest';
import http from 'http';
import { WebSocket } from 'ws';
import { JsonBridgeServer } from '../../json-bridge.js';
import { ErrorCode } from '../../shared/ErrorCode.js';
import { pinMainBoards } from '../helpers/pin-opening.js';

/**
 * Shared socket harness for the JSON bridge suite (the transport Godot uses).
 * Each test file calls `installBridgeHarness()`, which boots a fresh
 * JsonBridgeServer on an OS-assigned port (`start(0)`) so the suite never
 * collides with a dev server on :2567/:2568.
 *
 * The bridge streams a `state_snapshot` every 100ms. Every message wait goes
 * through `waitFor`/`waitForNext`, which match on type or predicate and ignore
 * non-matching frames — never wait for "any" message or a snapshot wins.
 *
 * Files (same assertions as the old `json-bridge.test.ts`, split by describe):
 *   core, multi-room, directory, leave-to-lobby, rematch,
 *   probe-parity (includes match persistence), modes, classic-clash, fidelity.
 *
 * Tests that swap the server write `bridgeRef.bridge` / `bridgeRef.bridgeUrl`.
 * `connect()` reads those fields on each call.
 */

export interface BridgeMessage {
  type: string;
  [key: string]: unknown;
}

export interface SnapshotPlayer {
  hand?: Array<{ id: string; name?: string; cardType?: string; subtype?: string }>;
  graveyard?: Array<{ id: string; name?: string; cardType?: string; subtype?: string }>;
  boards?: Array<{ boardId: string; expression?: string; isActive?: boolean }>;
  isConnected?: boolean;
  hp10?: number;
  everGainedHP?: boolean;
  trapSet?: boolean;
  [key: string]: unknown;
}

export interface SnapshotState {
  phase?: string;
  currentTurnPlayerId?: string;
  maxPlayers?: number;
  winner?: string;
  winReason?: string;
  forceEvalRequested?: boolean;
  pendingAttackTargetId?: string;
  pendingTriggerId?: string;
  consecutive_no_eval_turns?: number;
  global_no_eval_turns?: number;
  players?: Record<string, SnapshotPlayer>;
}

export type MessagePred = (msg: BridgeMessage) => boolean;

export const ofType = (type: string): MessagePred => (msg) => msg.type === type;
export const isSnapshot = (msg: BridgeMessage): boolean => msg.type === 'state_snapshot';
export const isResponse = (msg: BridgeMessage): boolean => msg.type === 'ack' || msg.type === 'error';
export const snapshotPhase = (phase: string): MessagePred =>
  (msg) => isSnapshot(msg) && (msg.state as SnapshotState | undefined)?.phase === phase;

export function snapshotState(msg: BridgeMessage): SnapshotState {
  return (msg.state ?? {}) as SnapshotState;
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class BridgeClient {
  private readonly ws: WebSocket;
  private readonly received: BridgeMessage[] = [];
  private readonly waiters: Array<{
    pred: MessagePred;
    resolve: (msg: BridgeMessage) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  private readonly closed: Promise<void>;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    this.closed = new Promise((resolve) => ws.once('close', () => resolve()));
    ws.on('message', (data) => this.onMessage(data));
    ws.on('error', () => { /* surfaces through 'close' / waiter rejection */ });
    ws.on('close', () => {
      for (const waiter of this.waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error('socket closed while waiting'));
      }
    });
  }

  static connect(url: string): Promise<BridgeClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.once('open', () => resolve(new BridgeClient(ws)));
      ws.once('error', reject);
    });
  }

  send(msg: Record<string, unknown>): void {
    this.ws.send(JSON.stringify(msg));
  }

  sendRaw(raw: string): void {
    this.ws.send(raw);
  }

  /** First buffered-or-future message matching `pred`; non-matches stay buffered. */
  waitFor(pred: MessagePred, timeoutMs = 3000, label = 'message'): Promise<BridgeMessage> {
    const idx = this.received.findIndex(pred);
    if (idx >= 0) {
      const [msg] = this.received.splice(idx, 1);
      return Promise.resolve(msg);
    }
    return this.enqueue(pred, timeoutMs, label);
  }

  /** Like waitFor but ignores the buffer — for state observed after an action. */
  waitForNext(pred: MessagePred, timeoutMs = 3000, label = 'message'): Promise<BridgeMessage> {
    return this.enqueue(pred, timeoutMs, label);
  }

  /** Remove and return every buffered message matching pred (non-matches stay). */
  drain(pred: MessagePred): BridgeMessage[] {
    const matches: BridgeMessage[] = [];
    for (let i = this.received.length - 1; i >= 0; i -= 1) {
      if (pred(this.received[i])) matches.unshift(...this.received.splice(i, 1));
    }
    return matches;
  }

  close(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
      this.ws.close();
    }
    return this.closed;
  }

  private enqueue(pred: MessagePred, timeoutMs: number, label: string): Promise<BridgeMessage> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.resolve === resolve);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error(`timed out waiting for ${label} (${timeoutMs}ms)`));
      }, timeoutMs);
      this.waiters.push({ pred, resolve, reject, timer });
    });
  }

  private onMessage(data: unknown): void {
    const msg = JSON.parse(String(data)) as BridgeMessage;
    const idx = this.waiters.findIndex((w) => w.pred(msg));
    if (idx >= 0) {
      const [waiter] = this.waiters.splice(idx, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(msg);
      return;
    }
    if (isSnapshot(msg)) {
      // Collapse buffered snapshots: only the newest is ever worth asserting.
      const old = this.received.findIndex(isSnapshot);
      if (old >= 0) this.received.splice(old, 1);
    }
    this.received.push(msg);
  }
}

/** Live server for this test. Suites that swap in a MatchStore assign these. */
export const bridgeRef: {
  bridge: JsonBridgeServer;
  bridgeUrl: string;
} = {
  bridge: undefined as unknown as JsonBridgeServer,
  bridgeUrl: '',
};

/** Sockets opened via `connect()`, closed by the harness afterEach. */
export const clients: BridgeClient[] = [];

export function installBridgeHarness(): void {
  beforeEach(async () => {
    bridgeRef.bridge = new JsonBridgeServer();
    bridgeRef.bridge.start(0);
    // start() creates the http server synchronously but binds async; the test
    // reaches the ephemeral port through the (private) server so no fixed port
    // is ever bound.
    const server = (bridgeRef.bridge as unknown as { httpServer?: http.Server }).httpServer;
    if (!server) throw new Error('JsonBridgeServer did not create its http server');
    if (!server.listening) {
      await new Promise<void>((resolve) => server.once('listening', resolve));
    }
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('JsonBridgeServer is not bound to a TCP port');
    }
    bridgeRef.bridgeUrl = `ws://localhost:${address.port}`;
    clients.length = 0;
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) {
      await client.close();
    }
    bridgeRef.bridge.dispose();
  });
}

export async function connect(): Promise<BridgeClient> {
  const client = await BridgeClient.connect(bridgeRef.bridgeUrl);
  clients.push(client);
  return client;
}

export function joinRoom(client: BridgeClient, extra: Record<string, unknown> = {}): Promise<BridgeMessage> {
  client.send({ type: 'join_room', room: 'nerdiclash', displayName: 'tester', ...extra });
  return client.waitFor(
    (msg) => msg.type === 'joined' || msg.type === 'error',
    3000,
    'joined|error',
  );
}

/**
 * Join, retrying while the room reports ROOM_FULL. Disconnect teardown and
 * seat reclaim happen on the server-side close event, which can lag the
 * client's own 'close' by a few ms — a ROOM_FULL reply mutates nothing, so
 * polling with fresh sockets is a safe way to wait for it.
 */
export async function joinRoomWithRetry(
  extra: Record<string, unknown> = {},
  attempts = 25,
): Promise<{ client: BridgeClient; msg: BridgeMessage }> {
  let client = await connect();
  let msg = await joinRoom(client, extra);
  for (
    let i = 1;
    i < attempts && msg.type === 'error' && msg.code === ErrorCode.ROOM_FULL;
    i += 1
  ) {
    await client.close();
    await sleep(50);
    client = await connect();
    msg = await joinRoom(client, extra);
  }
  return { client, msg };
}

export async function joinTwoPlayers(
  names: [string?, string?] = [],
  extras: [Record<string, unknown>, Record<string, unknown>] = [{}, {}],
): Promise<{
  c1: BridgeClient; c2: BridgeClient; sid1: string; sid2: string; tok1: string; tok2: string;
}> {
  const c1 = await connect();
  const j1 = await joinRoom(c1, { ...(names[0] ? { displayName: names[0] } : {}), ...extras[0] });
  expect(j1.type).toBe('joined');
  const c2 = await connect();
  const j2 = await joinRoom(c2, { ...(names[1] ? { displayName: names[1] } : {}), ...extras[1] });
  expect(j2.type).toBe('joined');
  const live = bridgeRef.bridge.slot()?.game;
  if (live) pinMainBoards(live, 'poly');
  return {
    c1, c2,
    sid1: String(j1.sessionId), sid2: String(j2.sessionId),
    tok1: String(j1.reconnectToken), tok2: String(j2.reconnectToken),
  };
}

/** Three seats into one room — creating join sets maxPlayers: 3. */
export async function joinThreePlayers(
  room = 'nerdiclash',
  names: [string?, string?, string?] = [],
): Promise<{
  c1: BridgeClient; c2: BridgeClient; c3: BridgeClient;
  sid1: string; sid2: string; sid3: string;
  tok1: string; tok2: string; tok3: string;
}> {
  const extras = { room, maxPlayers: 3 };
  const c1 = await connect();
  const j1 = await joinRoom(c1, { ...(names[0] ? { displayName: names[0] } : {}), ...extras });
  expect(j1.type).toBe('joined');
  const c2 = await connect();
  const j2 = await joinRoom(c2, { ...(names[1] ? { displayName: names[1] } : {}), room });
  expect(j2.type).toBe('joined');
  const c3 = await connect();
  const j3 = await joinRoom(c3, { ...(names[2] ? { displayName: names[2] } : {}), room });
  expect(j3.type).toBe('joined');
  const live = bridgeRef.bridge.slot(room)?.game;
  if (live) pinMainBoards(live, 'poly');
  return {
    c1, c2, c3,
    sid1: String(j1.sessionId), sid2: String(j2.sessionId), sid3: String(j3.sessionId),
    tok1: String(j1.reconnectToken), tok2: String(j2.reconnectToken), tok3: String(j3.reconnectToken),
  };
}
