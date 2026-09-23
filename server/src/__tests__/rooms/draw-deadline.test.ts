import { describe, expect, it } from 'vitest';
import { DRAW_MS, Phase, PhaseFSM, createFSMState } from '../../logic/fsm.js';
import { NerdiClashGame, type GameEvent } from '../../rooms/NerdiClashGame.js';
import type { PlayerSchema } from '../../state/schema.js';
import type { CommandResult } from '../../commands/base.js';

/**
 * Wave-15 T1: the draw phase was the only interactive phase with no
 * deadline — a connected-AFK or disconnected-seated active player stalled
 * the match forever (the turn never ends, so §8.5 stalling counters can't
 * fire). The draw deadline now auto-draws for the absent player and
 * advances to play, re-engaging the normal termination stack.
 */

function boardIdFor(game: NerdiClashGame, sessionId: string): string {
  const board = game.getPlayer(sessionId)?.boards[0];
  if (!board) throw new Error(`missing board for ${sessionId}`);
  return board.boardId;
}

function requirePlayer(game: NerdiClashGame, sessionId: string): PlayerSchema {
  const player = game.getPlayer(sessionId);
  if (!player) throw new Error(`missing player ${sessionId}`);
  return player;
}

function dispatch(game: NerdiClashGame, sessionId: string, intent: string, payload: Record<string, unknown> = {}): Promise<CommandResult> {
  return Promise.resolve(game.dispatchIntent(sessionId, intent, payload));
}

/** Drive a fresh game through construction into the draw phase (p1's draw). */
async function gameInDraw(): Promise<{ game: NerdiClashGame; events: GameEvent[] }> {
  const game = new NerdiClashGame();
  game.addPlayer('p1', 'Player One');
  game.addPlayer('p2', 'Player Two');
  const events: GameEvent[] = [];
  game.setEventListener((event) => events.push(event));
  game.startGame();
  await dispatch(game, 'p1', 'build_function', { boardId: boardIdFor(game, 'p1'), expression: 'x^2' });
  await dispatch(game, 'p2', 'build_function', { boardId: boardIdFor(game, 'p2'), expression: 'x^3+x' });
  if (game.state.phase !== Phase.draw) throw new Error(`expected draw phase, got ${game.state.phase}`);
  if (game.state.currentTurnPlayerId !== 'p1') throw new Error('expected p1 to draw first');
  return { game, events };
}

function clearSupply(player: PlayerSchema): void {
  for (const pile of [player.deckFCC, player.deckNumber, player.deckAction, player.discardGraveyard]) {
    while (pile.length > 0) pile.pop();
  }
}

describe('draw-phase deadline auto-draw', () => {
  it('stamps a draw deadline on entering draw and none on resolution', async () => {
    const { game } = await gameInDraw();
    const remaining = game.state.turnDeadline - Date.now();
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(DRAW_MS);

    // Resolution stays deadline-free — it auto-advances within the tick.
    const state = createFSMState(1_000_000);
    state.phase = Phase.play;
    const fsm = new PhaseFSM(state);
    expect(fsm.requestTransition(Phase.resolution, 2_000_000).ok).toBe(true);
    expect(state.turnDeadline).toBe(0);
  });

  it('auto-draws exactly 2 and lands in play when the deadline elapses', async () => {
    const { game, events } = await gameInDraw();
    const p1 = requirePlayer(game, 'p1');
    const handBefore = p1.hand.length;

    game.tick(game.state.turnDeadline + 1);

    expect(game.state.phase).toBe(Phase.play);
    expect(p1.hand.length).toBe(handBefore + 2);
    const autoDraws = events.filter((event) => event.event === 'auto_draw');
    expect(autoDraws).toHaveLength(1);
    expect(autoDraws[0]?.actorId).toBe('p1');
    expect(autoDraws[0]?.details).toEqual({ decks: [{ deck: 'fcc', count: 2 }], reason: 'deadline' });
    // The usual per-deck draw_cards events still fire — supply came from fcc.
    expect(events.some((event) => event.event === 'draw_cards' && event.actorId === 'p1')).toBe(true);
    // A fresh play deadline was stamped by the transition.
    expect(game.state.turnDeadline).toBeGreaterThan(0);
  });

  it('draws only what supply allows, in fixed deck order', async () => {
    const { game, events } = await gameInDraw();
    const p1 = requirePlayer(game, 'p1');
    clearSupply(p1);
    // Leave exactly one drawable card, in the action deck (fcc/number empty
    // — order must skip them and still take the one available card).
    const donor = requirePlayer(game, 'p2');
    const card = donor.deckAction.pop();
    if (!card) throw new Error('missing action card to seed');
    p1.deckAction.push(card);
    const handBefore = p1.hand.length;

    game.tick(game.state.turnDeadline + 1);

    expect(game.state.phase).toBe(Phase.play);
    expect(p1.hand.length).toBe(handBefore + 1);
    const autoDraw = events.find((event) => event.event === 'auto_draw');
    expect(autoDraw?.details).toEqual({ decks: [{ deck: 'action', count: 1 }], reason: 'deadline' });
  });

  it('auto-draws from the graveyard when every pile is empty (supply includes recyclables)', async () => {
    const { game, events } = await gameInDraw();
    const p1 = requirePlayer(game, 'p1');
    clearSupply(p1);
    // Two real FCC cards in the graveyard: the piles are empty, but the
    // recyclable supply must still feed the auto-draw (the same term the
    // manual-draw preflight aggregates).
    const donor = requirePlayer(game, 'p2');
    for (let i = 0; i < 2; i += 1) {
      const card = donor.deckFCC.pop();
      if (!card) throw new Error('missing fcc card to seed');
      p1.discardGraveyard.push(card);
    }
    const handBefore = p1.hand.length;

    game.tick(game.state.turnDeadline + 1);

    expect(game.state.phase).toBe(Phase.play);
    expect(p1.hand.length).toBe(handBefore + 2);
    const autoDraw = events.find((event) => event.event === 'auto_draw');
    expect(autoDraw?.details).toEqual({ decks: [{ deck: 'fcc', count: 2 }], reason: 'deadline' });
  });

  it('advances to play drawing nothing when all supply is empty', async () => {
    const { game, events } = await gameInDraw();
    const p1 = requirePlayer(game, 'p1');
    clearSupply(p1);
    const handBefore = p1.hand.length;

    game.tick(game.state.turnDeadline + 1);

    expect(game.state.phase).toBe(Phase.play);
    expect(p1.hand.length).toBe(handBefore);
    const autoDraw = events.find((event) => event.event === 'auto_draw');
    expect(autoDraw?.details).toEqual({ decks: [], reason: 'deadline' });
  });

  it('does not fire before the deadline, and a manual draw disarms it', async () => {
    const { game, events } = await gameInDraw();
    const deadline = game.state.turnDeadline;
    const p1 = requirePlayer(game, 'p1');
    const handBefore = p1.hand.length;

    game.tick(deadline - 1);
    expect(game.state.phase).toBe(Phase.draw);
    expect(p1.hand.length).toBe(handBefore);
    expect(events.some((event) => event.event === 'auto_draw')).toBe(false);

    const result = await dispatch(game, 'p1', 'draw_cards', { deckChoices: [{ deck: 'action', count: 1 }, { deck: 'number', count: 1 }] });
    expect(result.ok).toBe(true);
    expect(game.state.phase).toBe(Phase.play);

    // The stale draw deadline must not retro-fire: play runs on its own clock.
    game.tick(deadline + 1);
    expect(game.state.phase).toBe(Phase.play);
    expect(events.some((event) => event.event === 'auto_draw')).toBe(false);
  });

  it('auto-draws for a disconnected seat so the match keeps moving', async () => {
    const { game, events } = await gameInDraw();
    const p1 = requirePlayer(game, 'p1');
    const handBefore = p1.hand.length;
    game.removePlayer('p1');
    expect(p1.isConnected).toBe(false);

    game.tick(game.state.turnDeadline + 1);

    expect(game.state.phase).toBe(Phase.play);
    expect(p1.hand.length).toBe(handBefore + 2);
    expect(events.some((event) => event.event === 'auto_draw')).toBe(true);
    // The seat stays reclaimable.
    expect(game.getPlayer('p1')).toBe(p1);
  });

  it('re-engages the §8.5 stalling stack on the auto-advanced turn', async () => {
    const { game } = await gameInDraw();
    game.tick(game.state.turnDeadline + 1); // draw deadline → auto-draw → play
    expect(game.state.phase).toBe(Phase.play);

    game.tick(game.state.turnDeadline + 1); // play deadline → auto-pass → next draw

    expect(game.state.phase).toBe(Phase.draw);
    expect(game.state.currentTurnPlayerId).toBe('p2');
    // settleTurnEnd ran exactly once for p1's turn — the no-eval counter
    // that a parked draw used to freeze now increments.
    expect(game.state.consecutive_no_eval_turns).toBe(1);
    // p2's draw carries its own deadline.
    expect(game.state.turnDeadline).toBeGreaterThan(0);
  });
});
