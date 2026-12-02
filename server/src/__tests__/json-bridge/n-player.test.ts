import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../../shared/ErrorCode.js';
import { Phase } from '../../logic/fsm.js';
import {
  installBridgeHarness,
  ofType,
  isResponse,
  snapshotPhase,
  snapshotState,
  connect,
  joinRoom,
  joinRoomWithRetry,
  joinThreePlayers,
  bridgeRef,
} from './harness.js';

installBridgeHarness();

describe('JsonBridgeServer N-player rooms', () => {
  it('rejects a third join on the default 2-seat room and accepts three when maxPlayers is 3', async () => {
    const first = await connect();
    expect((await joinRoom(first, { room: 'duo' })).type).toBe('joined');
    const second = await connect();
    expect((await joinRoom(second, { room: 'duo' })).type).toBe('joined');
    const third = await connect();
    const full = await joinRoom(third, { room: 'duo' });
    expect(full.type).toBe('error');
    expect(full.code).toBe(ErrorCode.ROOM_FULL);

    const { c1, sid1, sid2, sid3 } = await joinThreePlayers('trio');
    expect(c1).toBeDefined();
    const snap = await c1.waitFor(snapshotPhase('construction'), 3000, 'trio construction');
    const state = snapshotState(snap);
    expect(state.phase).toBe('construction');
    expect(state.maxPlayers).toBe(3);
    expect(state.currentTurnPlayerId).toBe(sid1);
    expect(Object.keys(state.players ?? {})).toEqual([sid1, sid2, sid3]);
  });

  it('assigns p3 to the third join and ROOM_FULL to a fourth', async () => {
    const { c3 } = await joinThreePlayers('seats');
    // The third joiner already received joined via joinThreePlayers; a fourth is full.
    const fourth = await connect();
    const resp = await joinRoom(fourth, { room: 'seats' });
    expect(resp.type).toBe('error');
    expect(resp.code).toBe(ErrorCode.ROOM_FULL);

    // Role is on the joined frame of the third seat — re-read from a fresh 3P room.
    const a = await connect();
    const j1 = await joinRoom(a, { room: 'roles', maxPlayers: 3 });
    expect(j1.role).toBe('p1');
    const b = await connect();
    expect((await joinRoom(b, { room: 'roles' })).role).toBe('p2');
    const c = await connect();
    expect((await joinRoom(c, { room: 'roles' })).role).toBe('p3');
    expect(c3).toBeDefined();
  });

  it('rejects a malformed maxPlayers with INVALID_PAYLOAD and still joins at the default', async () => {
    const client = await connect();
    for (const maxPlayers of [1, 9, 2.5, 'huge']) {
      const resp = await joinRoom(client, { maxPlayers });
      expect(resp.type).toBe('error');
      expect(resp.code).toBe(ErrorCode.INVALID_PAYLOAD);
    }
    const ok = await joinRoom(client);
    expect(ok.type).toBe('joined');
    expect(ok.role).toBe('p1');
  });

  it('lists maxPlayers on room_list rows', async () => {
    await joinThreePlayers('listed');
    const watcher = await connect();
    watcher.send({ type: 'list_rooms' });
    const resp = await watcher.waitFor(ofType('room_list'), 3000, 'room_list');
    const rooms = (resp.rooms ?? []) as Array<{ name: string; maxPlayers: number; playerCount: number }>;
    expect(rooms.find((r) => r.name === 'listed')).toMatchObject({
      playerCount: 3,
      maxPlayers: 3,
    });
  });

  it('reclaims the third seat with sessionId + reconnectToken', async () => {
    const { c3, sid1, sid2, sid3, tok3 } = await joinThreePlayers('reclaim');
    await c3.waitFor(snapshotPhase('construction'), 3000, 'construction');
    await c3.close();

    const { client: rejoined, msg } = await joinRoomWithRetry({
      room: 'reclaim',
      sessionId: sid3,
      reconnectToken: tok3,
    });
    expect(msg.type).toBe('joined');
    expect(msg.sessionId).toBe(sid3);
    expect(msg.role).toBe('p3');

    const snap = await rejoined.waitForNext(
      (frame) => frame.type === 'state_snapshot',
      3000,
      'state_snapshot',
    );
    const players = snapshotState(snap).players ?? {};
    expect(Object.keys(players)).toEqual([sid1, sid2, sid3]);
    expect(players[sid3]?.isConnected).toBe(true);
  });

  it('resets a 3P rematch only after every seated player votes', async () => {
    const { c1, c2, c3, sid1, sid2, sid3 } = await joinThreePlayers('rematch3');
    await c1.waitFor(snapshotPhase('construction'), 3000, 'construction');
    const game = bridgeRef.bridge.slot('rematch3')?.game;
    if (!game) throw new Error('rematch3 game missing');
    game.state.winner = sid1;
    game.phaseController.requestTransition(Phase.gameOver);

    c1.send({ type: 'rematch' });
    await c1.waitFor(isResponse, 3000, 'vote 1');
    c2.send({ type: 'rematch' });
    await c2.waitFor(isResponse, 3000, 'vote 2');

    const stillOver = await c1.waitFor(snapshotPhase('gameOver'), 3000, 'still gameOver');
    expect(snapshotState(stillOver).phase).toBe('gameOver');

    c3.send({ type: 'rematch' });
    await c3.waitFor(isResponse, 3000, 'vote 3');
    const reset = await c1.waitFor(snapshotPhase('construction'), 3000, '3P rematch construction');
    expect(Object.keys(snapshotState(reset).players ?? {})).toEqual([sid1, sid2, sid3]);
    expect(snapshotState(reset).maxPlayers).toBe(3);
  });
});
