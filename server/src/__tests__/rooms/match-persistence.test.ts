import { describe, expect, it } from 'vitest';
import { getCardById } from '../../data/load-catalog.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { NerdiClashRoom } from '../../rooms/NerdiClashRoom.js';
import { MatchStore } from '../../persistence/match-store.js';
import { catalogCardToSchema, type PlayerSchema } from '../../state/schema.js';
import type { CommandResult } from '../../commands/base.js';

/**
 * Wave-21 — Colyseus-path persistence parity. The JSON bridge recorded
 * matches on game_over but NerdiClashRoom (the :2567 transport) never did.
 * The room now receives the shared MatchStore through onCreate options
 * (server.define defaultOptions) and records through the same
 * recordGameOver helper, so a Colyseus match lands in the same tables.
 */

interface TestRoom {
  game: NerdiClashGame;
  matchStore?: MatchStore;
  matchStartedAt: number;
  matchRecorded: boolean;
  broadcast(type: string, payload: unknown): void;
  setState(state: unknown): void;
  setMetadata(metadata: Record<string, string>): Promise<void>;
  onMessage(type: string, cb: unknown): void;
  setSimulationInterval(cb: (dt: number) => void, delay?: number): void;
  onCreate(options: unknown): Promise<void>;
  recordMatch(details: Record<string, unknown>): void;
}

function makeRoom(store?: MatchStore): { room: TestRoom; broadcasts: Array<{ type: string }> } {
  const broadcasts: Array<{ type: string }> = [];
  const room = Object.create(NerdiClashRoom.prototype) as TestRoom;
  // The colyseus Room base stores these behind #private fields — assigning
  // on a prototype-created instance crashes in the setter. Shadow each
  // accessor with a plain instance property so the real onCreate can run.
  for (const key of ['maxClients', 'patchRate', 'autoDispose', 'maxMessagesPerSecond', 'locked', 'state', 'clients', 'roomId', 'roomName']) {
    Object.defineProperty(room, key, { value: undefined, writable: true, configurable: true });
  }
  room.broadcast = (type) => broadcasts.push({ type });
  room.setState = () => undefined;
  room.setMetadata = async () => undefined;
  room.onMessage = () => undefined;
  room.setSimulationInterval = () => undefined;
  return { room, broadcasts };
}

function requirePlayer(game: NerdiClashGame, sessionId: string): PlayerSchema {
  const player = game.getPlayer(sessionId);
  if (!player) throw new Error(`missing player ${sessionId}`);
  return player;
}

function dispatch(game: NerdiClashGame, sessionId: string, intent: string, payload: Record<string, unknown>): Promise<CommandResult> {
  return Promise.resolve(game.dispatchIntent(sessionId, intent, payload));
}

/** Drive the room's game to a decided hp_zero win for p1 ('Alice'). */
async function driveToHpZeroWin(game: NerdiClashGame): Promise<void> {
  const boardIdFor = (sessionId: string) => {
    const board = requirePlayer(game, sessionId).boards[0];
    if (!board) throw new Error(`missing board for ${sessionId}`);
    return board.boardId;
  };
  await dispatch(game, 'p1', 'build_function', { boardId: boardIdFor('p1'), expression: 'x^2' });
  await dispatch(game, 'p2', 'build_function', { boardId: boardIdFor('p2'), expression: 'x^3+x' });
  await dispatch(game, 'p1', 'draw_cards', { deckChoices: [{ deck: 'fcc', count: 2 }] });
  if (game.state.phase !== Phase.play) throw new Error(`expected play, got ${game.state.phase}`);
  const p2 = requirePlayer(game, 'p2');
  p2.hp10 = 5;
  p2.everGainedHP = true;
  requirePlayer(game, 'p1').hand.push(catalogCardToSchema(getCardById('act-offensive-001')));
  const attack = await dispatch(game, 'p1', 'play_card', {
    cardId: 'act-offensive-001',
    target: { kind: 'opp', id: 'p2' },
  });
  if (!attack.ok) throw new Error(`attack rejected: ${attack.reason}`);
  if (!game.requestEndTurn('p1').ok || !game.requestEndTurn('p2').ok) {
    throw new Error('end_turn rejected');
  }
  if (game.state.winner !== 'p1') throw new Error(`expected p1 win, got ${game.state.winner}`);
}

describe('NerdiClashRoom match persistence', () => {
  it('records a decided Colyseus-path match into the shared store', async () => {
    const store = new MatchStore(':memory:');
    const { room, broadcasts } = makeRoom(store);
    await room.onCreate({ matchStore: store });
    const game = room.game;
    game.addPlayer('p1', 'Alice');
    game.addPlayer('p2', 'Bob');
    game.startGame();

    await driveToHpZeroWin(game);

    expect(broadcasts.some((b) => b.type === 'game_over')).toBe(true);
    expect(store.statsFor({ name: 'Alice' })).toMatchObject({ wins: 1, losses: 0, draws: 0 });
    expect(store.statsFor({ name: 'Bob' })).toMatchObject({ wins: 0, losses: 1, draws: 0 });
    const recent = store.recentFor({ name: 'Alice' }, 1);
    expect(recent).toHaveLength(1);
    expect(recent[0]).toMatchObject({
      result: 'win',
      opponent: 'Bob',
      winReason: 'hp_zero',
      turns: game.state.turnIndex,
    });
    store.close();
  });

  it('records a winnerless Colyseus-path game_over as a draw for both seats', async () => {
    const store = new MatchStore(':memory:');
    const { room } = makeRoom(store);
    await room.onCreate({ matchStore: store });
    const game = room.game;
    game.addPlayer('p1', 'Alice');
    game.addPlayer('p2', 'Bob');
    game.startGame();
    // Construction-deadline abandon — the same winnerless path the bridge
    // persistence test exercises.
    game.tick(game.state.turnDeadline);
    if (game.state.winner !== '') throw new Error(`expected no winner, got ${game.state.winner}`);

    expect(store.statsFor({ name: 'Alice' })).toMatchObject({ wins: 0, losses: 0, draws: 1 });
    expect(store.statsFor({ name: 'Bob' })).toMatchObject({ wins: 0, losses: 0, draws: 1 });
    store.close();
  });

  it('never double-records — the room flag is belt-and-braces on top of once-only emit', async () => {
    const store = new MatchStore(':memory:');
    const { room } = makeRoom(store);
    await room.onCreate({ matchStore: store });
    room.game.addPlayer('p1', 'Alice');
    room.game.addPlayer('p2', 'Bob');

    room.recordMatch({ winner: 'p1', winReason: 'hp_zero' });
    room.recordMatch({ winner: 'p1', winReason: 'hp_zero' });

    expect(store.statsFor({ name: 'Alice' })).toMatchObject({ wins: 1, losses: 0, draws: 0 });
    store.close();
  });

  it('is a no-op without a store (NERDICARD_DB=off / tests)', async () => {
    const { room, broadcasts } = makeRoom();
    await room.onCreate({});
    room.game.addPlayer('p1', 'Alice');
    room.game.addPlayer('p2', 'Bob');
    room.game.startGame();

    await driveToHpZeroWin(room.game);

    expect(broadcasts.some((b) => b.type === 'game_over')).toBe(true);
    // No store → recordMatch short-circuits before touching the flag.
    expect(room.matchRecorded).toBeFalsy();
  });
});
