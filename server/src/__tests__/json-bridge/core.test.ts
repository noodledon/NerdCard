import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { ErrorCode } from '../../shared/ErrorCode.js';
import { mathEngine } from '../../math/index.js';
import type { EngineResult } from '../../math/index.js';
import type { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { CardSchema, addToHand } from '../../state/schema.js';
import { installBridgeHarness, BridgeClient, ofType, isSnapshot, isResponse, snapshotPhase, snapshotState, sleep, connect, joinRoom, joinRoomWithRetry, joinTwoPlayers, bridgeRef } from './harness.js';

/**
 * Join, privacy, reclaim, heartbeat, teardown, and intent guards on the JSON bridge.
 * Shared socket setup: `installBridgeHarness` in ./harness.ts.
 */

installBridgeHarness();

describe('JsonBridgeServer', () => {
  it('answers join_room with joined {sessionId, role, reconnectToken}', async () => {
    const client = await connect();
    const joined = await joinRoom(client);
    expect(joined.type).toBe('joined');
    expect(typeof joined.sessionId).toBe('string');
    expect(joined.role).toBe('p1');
    expect(typeof joined.reconnectToken).toBe('string');
    expect(String(joined.reconnectToken).length).toBeGreaterThan(0);
  });

  it('assigns p2 to the second join and broadcasts the construction snapshot', async () => {
    const { c1, sid1, sid2 } = await joinTwoPlayers();

    const snap = await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');
    const state = snapshotState(snap);
    expect(state.phase).toBe('construction');
    expect(state.currentTurnPlayerId).toBe(sid1);
    expect(Object.keys(state.players ?? {})).toEqual([sid1, sid2]);
  });

  it('rejects a third join with ROOM_FULL', async () => {
    await joinTwoPlayers();

    const third = await connect();
    const resp = await joinRoom(third);
    expect(resp.type).toBe('error');
    expect(resp.code).toBe(ErrorCode.ROOM_FULL);
  });

  it('replies INVALID_JSON to malformed frames', async () => {
    const client = await connect();
    client.sendRaw('not valid json {{{');
    const resp = await client.waitFor(ofType('error'), 3000, 'error');
    expect(resp.code).toBe('INVALID_JSON');
  });

  it('rejects a malformed join identity with INVALID_PAYLOAD; a missing one still joins', async () => {
    const nonString = await connect();
    nonString.send({ type: 'join_room', identity: 42 });
    const err1 = await nonString.waitFor(ofType('error'), 3000, 'error');
    expect(err1.code).toBe(ErrorCode.INVALID_PAYLOAD);

    const tooLong = await connect();
    tooLong.send({ type: 'join_room', identity: 'x'.repeat(65) });
    const err2 = await tooLong.waitFor(ofType('error'), 3000, 'error');
    expect(err2.code).toBe(ErrorCode.INVALID_PAYLOAD);

    // Pre-identity clients — no field at all — seat exactly as before.
    const client = await connect();
    const joined = await joinRoom(client);
    expect(joined.type).toBe('joined');
  });

  it('replies INVALID_PAYLOAD with the failing path to schema-invalid intents', async () => {
    const client = await connect();
    const joined = await joinRoom(client);
    expect(joined.type).toBe('joined');

    client.send({ type: 'play_card' });
    const resp = await client.waitFor(ofType('error'), 3000, 'error');
    expect(resp.code).toBe(ErrorCode.INVALID_PAYLOAD);
    expect(String(resp.message)).toContain('cardId');
  });

  it('rejects the removed ready_inst intent with UNKNOWN_TYPE', async () => {
    const client = await connect();
    const joined = await joinRoom(client);
    expect(joined.type).toBe('joined');

    client.send({ type: 'ready_inst' });
    const resp = await client.waitFor(ofType('error'), 3000, 'error');
    expect(resp.code).toBe('UNKNOWN_TYPE');
  });

  it('hides opponent hand and decks in state_snapshot', async () => {
    const { c1, c2, sid1, sid2 } = await joinTwoPlayers();

    const snap = await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');
    const players = snapshotState(snap).players ?? {};

    const mine = players[sid1];
    const theirs = players[sid2];
    expect(mine).toBeDefined();
    expect(theirs).toBeDefined();
    expect(Array.isArray(mine?.hand)).toBe(true);
    expect((mine?.hand ?? []).length).toBeGreaterThan(0);
    for (const key of ['hand', 'deckFCC', 'deckNumber', 'deckAction']) {
      expect(theirs).not.toHaveProperty(key);
    }
    // The graveyard is PUBLIC (schema.ts: "both players see the
    // discard/graveyard") — present on both entries, opponent included.
    expect(Array.isArray(mine?.graveyard)).toBe(true);
    expect(Array.isArray(theirs?.graveyard)).toBe(true);

    const snap2 = await c2.waitFor(isSnapshot, 3000, 'state_snapshot');
    const players2 = snapshotState(snap2).players ?? {};
    expect(players2[sid1]).not.toHaveProperty('hand');
    expect(Array.isArray(players2[sid1]?.graveyard)).toBe(true);
    expect(Array.isArray(players2[sid2]?.hand)).toBe(true);
  });

  it('restores the seat when a disconnected client rejoins with sessionId + reconnectToken', async () => {
    const { c1, sid1, sid2, tok1 } = await joinTwoPlayers();
    await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');

    await c1.close();

    const { client: rejoined, msg } = await joinRoomWithRetry({ sessionId: sid1, reconnectToken: tok1, displayName: 'tester' });
    expect(msg.type).toBe('joined');
    expect(msg.sessionId).toBe(sid1);
    expect(msg.role).toBe('p1');

    const snap = await rejoined.waitForNext(isSnapshot, 3000, 'state_snapshot');
    const players = snapshotState(snap).players ?? {};
    expect(Object.keys(players)).toEqual([sid1, sid2]);
    expect(players[sid1]?.isConnected).toBe(true);
  });

  it('rejects a seat reclaim that omits the reconnectToken — and keeps the seat reserved', async () => {
    const { c1, sid1, tok1 } = await joinTwoPlayers();
    await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');
    await c1.close();

    // A bare sessionId is guessable (json-N) — it must NOT reclaim the seat.
    // The rejection surfaces as ROOM_FULL, identical to any other fresh join
    // against a full room, so a probe learns nothing about the seat's state.
    const attacker = await connect();
    const resp = await joinRoom(attacker, { sessionId: sid1 });
    expect(resp.type).toBe('error');
    expect(resp.code).toBe(ErrorCode.ROOM_FULL);

    const { msg } = await joinRoomWithRetry({ sessionId: sid1, reconnectToken: tok1 });
    expect(msg.type).toBe('joined');
    expect(msg.sessionId).toBe(sid1);
  });

  it('rejects a seat reclaim with a wrong reconnectToken', async () => {
    const { c1, sid1, tok1 } = await joinTwoPlayers();
    await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');
    await c1.close();

    const attacker = await connect();
    const resp = await joinRoom(attacker, { sessionId: sid1, reconnectToken: 'forged-token' });
    expect(resp.type).toBe('error');
    expect(resp.code).toBe(ErrorCode.ROOM_FULL);

    const { msg } = await joinRoomWithRetry({ sessionId: sid1, reconnectToken: tok1 });
    expect(msg.type).toBe('joined');
    expect(msg.sessionId).toBe(sid1);
  });

  it('rejects a second join on an already-seated socket (ALREADY_JOINED)', async () => {
    const client = await connect();
    const first = await joinRoom(client);
    expect(first.type).toBe('joined');

    // One seat per socket — a repeat join on the same socket must not mint
    // a dual-seat ghost (both private hands to one socket, room can never
    // tear down). It must leave_room first.
    const second = await joinRoom(client);
    expect(second.type).toBe('error');
    expect(second.code).toBe(ErrorCode.ALREADY_JOINED);
  });

  it('reclaims a seat while its old socket is still live (fast reconnect)', async () => {
    const { c1, sid1, tok1 } = await joinTwoPlayers();
    await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');

    const staleWs = bridgeRef.bridge.slot()?.clients.get(sid1)?.ws;
    expect(staleWs?.readyState).toBe(WebSocket.OPEN);

    // A fast reconnect can arrive before the old socket's close event fires
    // (heartbeat is ~10s behind) — the token is the ownership proof, so the
    // seat rebinds and the stale socket is closed rather than ROOM_FULL.
    const rejoined = await connect();
    const j = await joinRoom(rejoined, { sessionId: sid1, reconnectToken: tok1 });
    expect(j.type).toBe('joined');
    expect(j.sessionId).toBe(sid1);
    expect(bridgeRef.bridge.slot()?.clients.get(sid1)?.ws).not.toBe(staleWs);

    // The superseded socket is closed server-side so its later 'close'
    // can't unseat the new entry.
    for (let i = 0; i < 40 && staleWs?.readyState !== WebSocket.CLOSED; i += 1) {
      await sleep(25);
    }
    expect(staleWs?.readyState).toBe(WebSocket.CLOSED);

    const snap = await rejoined.waitForNext(isSnapshot, 3000, 'state_snapshot');
    expect(snapshotState(snap).players?.[sid1]?.isConnected).toBe(true);
  });

  it('keeps live sockets and terminates dead ones in the heartbeat sweep', async () => {
    const { c1, c2, sid1, tok1 } = await joinTwoPlayers();
    await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');

    const internals = bridgeRef.bridge as unknown as {
      socketLiveness: WeakMap<WebSocket, boolean>;
      runHeartbeat(): void;
    };
    const ws1 = bridgeRef.bridge.slot()?.clients.get(sid1)?.ws;
    expect(ws1).toBeDefined();

    // A responsive client pongs automatically between sweeps and survives.
    // Each sweep marks every socket false and pings; the sleep lets the
    // auto-pongs flip them back to true before the next sweep checks.
    internals.runHeartbeat();
    await sleep(50);
    internals.runHeartbeat();
    expect(ws1?.readyState).toBe(WebSocket.OPEN);
    await sleep(50);

    // Simulate a half-open peer: the last interval's pong never arrived, so
    // the next sweep terminates the socket and frees the seat. The flag set
    // and the sweep are synchronous — no in-flight pong can interleave.
    internals.socketLiveness.set(ws1 as WebSocket, false);
    internals.runHeartbeat();
    await c1.close();

    const gone = await c2.waitForNext(
      (msg) => isSnapshot(msg) && snapshotState(msg).players?.[sid1]?.isConnected === false,
      3000,
      'disconnect snapshot',
    );
    expect(gone.type).toBe('state_snapshot');

    const { msg } = await joinRoomWithRetry({ sessionId: sid1, reconnectToken: tok1 });
    expect(msg.type).toBe('joined');
    expect(msg.sessionId).toBe(sid1);
  });

  it('tears the game down once every client disconnects', async () => {
    const { c1, c2 } = await joinTwoPlayers();
    await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');

    await Promise.all([c1.close(), c2.close()]);

    const { client: fresh, msg } = await joinRoomWithRetry();
    expect(msg.type).toBe('joined');
    expect(msg.role).toBe('p1');

    // A torn-down room starts a brand-new game: the first joiner is alone.
    const snap = await fresh.waitForNext(isSnapshot, 3000, 'state_snapshot');
    expect(Object.keys(snapshotState(snap).players ?? {})).toHaveLength(1);
  });

  it('rejects an off-turn play_card with NOT_YOUR_TURN', async () => {
    const { c1, c2, sid1, sid2 } = await joinTwoPlayers();

    const conSnap = await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');
    const players = snapshotState(conSnap).players ?? {};
    const board1 = players[sid1]?.boards?.[0]?.boardId;
    const board2 = players[sid2]?.boards?.[0]?.boardId;
    expect(board1).toBeTruthy();
    expect(board2).toBeTruthy();

    c1.send({ type: 'build_function', boardId: board1, expression: 'x' });
    const b1 = await c1.waitFor(isResponse, 3000, 'build_function response');
    expect(b1).toMatchObject({ type: 'ack', intent: 'build_function' });
    c2.send({ type: 'build_function', boardId: board2, expression: 'x' });
    const b2 = await c2.waitFor(isResponse, 3000, 'build_function response');
    expect(b2).toMatchObject({ type: 'ack', intent: 'build_function' });

    const drawSnap = await c1.waitFor(snapshotPhase('draw'), 3000, 'draw snapshot');
    const turnId = snapshotState(drawSnap).currentTurnPlayerId;
    const turnClient = turnId === sid1 ? c1 : c2;
    const offClient = turnId === sid1 ? c2 : c1;
    const offSid = turnId === sid1 ? sid2 : sid1;

    turnClient.send({ type: 'draw_cards', deckChoices: [{ deck: 'action', count: 2 }] });
    const draw = await turnClient.waitFor(isResponse, 3000, 'draw_cards response');
    expect(draw).toMatchObject({ type: 'ack', intent: 'draw_cards' });

    const playSnap = await offClient.waitFor(snapshotPhase('play'), 3000, 'play snapshot');
    const offState = snapshotState(playSnap).players?.[offSid];
    const cardId = offState?.hand?.[0]?.id;
    expect(cardId).toBeTruthy();

    offClient.send({ type: 'play_card', cardId, target: { kind: 'none' } });
    const resp = await offClient.waitFor(isResponse, 3000, 'play_card response');
    expect(resp.type).toBe('error');
    expect(resp.code).toBe(ErrorCode.NOT_YOUR_TURN);
  });

  /**
   * Wave-10 T2: drive a joined pair through construction into the draw phase
   * and report which client owns the turn.
   */
  async function driveToDraw(): Promise<{
    turnClient: BridgeClient; offClient: BridgeClient; turnId: string;
  }> {
    const { c1, c2, sid1, sid2 } = await joinTwoPlayers();
    const conSnap = await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');
    const players = snapshotState(conSnap).players ?? {};
    const board1 = players[sid1]?.boards?.[0]?.boardId;
    const board2 = players[sid2]?.boards?.[0]?.boardId;
    c1.send({ type: 'build_function', boardId: board1, expression: 'x' });
    c2.send({ type: 'build_function', boardId: board2, expression: 'x' });
    await c1.waitFor(isResponse, 3000, 'build_function response');
    await c2.waitFor(isResponse, 3000, 'build_function response');

    const drawSnap = await c1.waitFor(snapshotPhase('draw'), 3000, 'draw snapshot');
    const turnId = String(snapshotState(drawSnap).currentTurnPlayerId);
    return {
      turnClient: turnId === sid1 ? c1 : c2,
      offClient: turnId === sid1 ? c2 : c1,
      turnId,
    };
  }

  it('rejects draw batches that do not total exactly 2 with INVALID_PAYLOAD', async () => {
    const { turnClient } = await driveToDraw();

    for (const deckChoices of [
      [{ deck: 'fcc', count: 1 }],
      [{ deck: 'fcc', count: 2 }, { deck: 'action', count: 2 }],
      [{ deck: 'fcc', count: 2 }, { deck: 'number', count: 1 }],
    ]) {
      turnClient.send({ type: 'draw_cards', deckChoices });
      const resp = await turnClient.waitFor(isResponse, 3000, 'draw_cards response');
      expect(resp.type).toBe('error');
      expect(resp.code).toBe(ErrorCode.INVALID_PAYLOAD);
    }

    // The exact-2 batch still works afterwards — nothing mutated.
    turnClient.send({ type: 'draw_cards', deckChoices: [{ deck: 'action', count: 2 }] });
    const draw = await turnClient.waitFor(isResponse, 3000, 'draw_cards response');
    expect(draw).toMatchObject({ type: 'ack', intent: 'draw_cards' });
  });

  it('surfaces NOT_YOUR_TURN for an off-turn end_turn and NOT_PHASE_NOT_DRAW in draw', async () => {
    const { turnClient, offClient } = await driveToDraw();

    // Draw phase: even the turn owner can't end a turn that hasn't started —
    // the phase check precedes the owner check, matching the handler order.
    turnClient.send({ type: 'end_turn' });
    const wrongPhase = await turnClient.waitFor(isResponse, 3000, 'end_turn response');
    expect(wrongPhase.type).toBe('error');
    expect(wrongPhase.code).toBe(ErrorCode.NOT_PHASE_NOT_DRAW);

    turnClient.send({ type: 'draw_cards', deckChoices: [{ deck: 'action', count: 2 }] });
    await turnClient.waitFor(isResponse, 3000, 'draw_cards response');
    await offClient.waitFor(snapshotPhase('play'), 3000, 'play snapshot');

    offClient.send({ type: 'end_turn' });
    const offResp = await offClient.waitFor(isResponse, 3000, 'end_turn response');
    expect(offResp.type).toBe('error');
    expect(offResp.code).toBe(ErrorCode.NOT_YOUR_TURN);
  });

  it('rejects a build_function rewrite of a live board during play', async () => {
    const { turnClient, offClient, turnId } = await driveToDraw();

    turnClient.send({ type: 'draw_cards', deckChoices: [{ deck: 'action', count: 2 }] });
    await turnClient.waitFor(isResponse, 3000, 'draw_cards response');
    const playSnap = await turnClient.waitFor(snapshotPhase('play'), 3000, 'play snapshot');
    const players = snapshotState(playSnap).players ?? {};
    const turnBoard = players[turnId]?.boards?.[0]?.boardId;

    turnClient.send({ type: 'build_function', boardId: turnBoard, expression: 'x*y*z' });
    const resp = await turnClient.waitFor(isResponse, 3000, 'build_function response');
    expect(resp.type).toBe('error');

    const next = await offClient.waitForNext(isSnapshot, 3000, 'state_snapshot');
    expect(snapshotState(next).players?.[turnId]?.boards?.[0]).toMatchObject({
      boardId: turnBoard, expression: 'x',
    });
  });

  /**
   * Wave-10 T4: intents and ticks share one FIFO lane. With the math engine
   * stalled mid-`play_card`, neither a following `end_turn` nor an expired
   * play deadline (which the 250ms interval tick would otherwise consume)
   * may mutate state until the in-flight intent resolves.
   */
  it('serializes intents and ticks — a slow engine cannot interleave', async () => {
    const { c1, c2, sid1, sid2 } = await joinTwoPlayers();

    const conSnap = await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');
    const players = snapshotState(conSnap).players ?? {};
    const board1 = players[sid1]?.boards?.[0]?.boardId;
    const board2 = players[sid2]?.boards?.[0]?.boardId;

    c1.send({ type: 'build_function', boardId: board1, expression: 'x' });
    c2.send({ type: 'build_function', boardId: board2, expression: 'x' });
    await c1.waitFor(isResponse, 3000, 'build_function response');
    await c2.waitFor(isResponse, 3000, 'build_function response');

    const drawSnap = await c1.waitFor(snapshotPhase('draw'), 3000, 'draw snapshot');
    const turnId = String(snapshotState(drawSnap).currentTurnPlayerId);
    const turnClient = turnId === sid1 ? c1 : c2;

    turnClient.send({ type: 'draw_cards', deckChoices: [{ deck: 'action', count: 2 }] });
    const draw = await turnClient.waitFor(isResponse, 3000, 'draw_cards response');
    expect(draw).toMatchObject({ type: 'ack', intent: 'draw_cards' });
    await turnClient.waitFor(snapshotPhase('play'), 3000, 'play snapshot');

    // Hand the turn player an Integral card straight into state — the FCC
    // draw is shuffled, so seeding beats drawing and praying.
    const game = bridgeRef.bridge.slot()?.game;
    expect(game).toBeDefined();
    const player = game?.state.players.get(turnId);
    expect(player).toBeDefined();
    const integral = new CardSchema();
    integral.id = 'fcc-calc-integral-001';
    integral.cardType = 'integral';
    integral.subtype = 'Integral';
    integral.deckType = 'fcc';
    addToHand(player as NonNullable<typeof player>, integral);

    let release!: (result: EngineResult) => void;
    const gate = new Promise<EngineResult>((resolve) => { release = resolve; });
    const spy = vi.spyOn(mathEngine, 'integrate').mockImplementation(() => gate);

    try {
      turnClient.send({ type: 'play_card', cardId: integral.id, target: { kind: 'none' } });
      turnClient.send({ type: 'end_turn' });

      // Wait long enough for the intent to be in-flight, then let the play
      // deadline lapse and outlast several tick intervals — an unqueued tick
      // would auto-pass play→resolution→draw and rotate the turn owner.
      await sleep(50);
      if (game) game.state.turnDeadline = Date.now() - 1;
      await sleep(600);

      expect(game?.state.phase).toBe('play');
      expect(game?.state.currentTurnPlayerId).toBe(turnId);

      release({ ok: true, supported: true, value: 'x^2/2' });

      const playResp = await turnClient.waitFor(isResponse, 3000, 'play_card response');
      expect(playResp).toMatchObject({ type: 'ack', intent: 'play_card' });
      const endResp = await turnClient.waitFor(isResponse, 3000, 'end_turn response');
      expect(endResp).toMatchObject({ type: 'ack', intent: 'end_turn' });

      const next = await turnClient.waitFor(snapshotPhase('draw'), 3000, 'post-resolve draw');
      expect(snapshotState(next).currentTurnPlayerId).not.toBe(turnId);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});
