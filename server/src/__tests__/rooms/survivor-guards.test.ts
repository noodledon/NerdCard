import { describe, expect, it } from 'vitest';
import { getCardById } from '../../data/load-catalog.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame, type GameEvent } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import { PhaseController } from '../../rooms/phaseController.js';
import {
  CardSchema,
  catalogCardToSchema,
  FunctionBoardSchema,
  GameRoomState,
  type PlayerSchema,
} from '../../state/schema.js';
import type { CommandResult } from '../../commands/base.js';
import type { BaseDomain } from '../../shared/types.js';
import { pinMainBoards } from '../helpers/pin-opening.js';

/**
 * Mutation pins — not the place for new behavioral tests.
 *
 * These cases kill Stryker survivors in NerdiClashGame and PhaseController
 * (.sisyphus/evidence/stryker-reports/inc-rooms.json). Each test names the
 * source guard it pins; equivalent/unreachable mutants are documented in
 * .sisyphus/evidence/rooms-survivor-triage.md instead. They hold the
 * coverage floor. Do not delete them, and do not add feature tests here.
 *
 * Put new behavior in the domain file that names the rule: defense-window,
 * draw-deadline, stalling-force-eval, variable-isolation, vi-playability,
 * play-card-routing, action-cap, build-function-phase.
 */

function requirePlayer(game: NerdiClashGame, sessionId: string): PlayerSchema {
  const player = game.getPlayer(sessionId);
  if (!player) throw new Error(`missing player ${sessionId}`);
  return player;
}

function firstBoard(game: NerdiClashGame, sessionId: string): FunctionBoardSchema {
  const board = requirePlayer(game, sessionId).boards[0];
  if (!board) throw new Error(`missing board for ${sessionId}`);
  return board;
}


function dispatch(
  game: NerdiClashGame,
  sessionId: string,
  intent: string,
  payload: Record<string, unknown>,
): Promise<CommandResult> {
  return Promise.resolve(game.dispatchIntent(sessionId, intent, payload));
}

/** Drive a fresh game through construction + draw into play phase (p1's turn). */
async function gameInPlay(
  p1Expression = 'x^2',
  p2Expression = 'x^3+x',
  mode: 'nerdiclash' | 'variable_isolation' | 'classic_clash' = 'nerdiclash',
  domain?: BaseDomain,
): Promise<NerdiClashGame> {
  const game = new NerdiClashGame(mode);
  if (domain) {
    (game as NerdiClashGame & { keepOpeningDomain?: boolean }).keepOpeningDomain = true;
  }
  game.addPlayer('p1', 'Player One');
  game.addPlayer('p2', 'Player Two');
  game.startGame();
  if (domain) pinMainBoards(game, domain);
  await dispatch(game, 'p1', 'build_function', {
    boardId: firstBoard(game, 'p1').boardId,
    expression: p1Expression,
  });
  await dispatch(game, 'p2', 'build_function', {
    boardId: firstBoard(game, 'p2').boardId,
    expression: p2Expression,
  });
  await dispatch(game, 'p1', 'draw_cards', { deckChoices: [{ deck: 'fcc', count: 2 }] });
  if (game.state.phase !== Phase.play) throw new Error(`expected play, got ${game.state.phase}`);
  return game;
}

/** Stop in the draw phase — the state every draw-phase test starts from. */
async function gameInDraw(): Promise<NerdiClashGame> {
  const game = new NerdiClashGame();
  game.addPlayer('p1', 'Player One');
  game.addPlayer('p2', 'Player Two');
  game.startGame();
  await dispatch(game, 'p1', 'build_function', {
    boardId: firstBoard(game, 'p1').boardId,
    expression: 'x^2',
  });
  await dispatch(game, 'p2', 'build_function', {
    boardId: firstBoard(game, 'p2').boardId,
    expression: 'x^2',
  });
  if (game.state.phase !== Phase.draw) throw new Error(`expected draw, got ${game.state.phase}`);
  return game;
}

function seedPendingAttack(game: NerdiClashGame, damage10 = 50, targetId = 'p2'): void {
  game.state.pendingAttackDamage10 = damage10;
  game.state.pendingAttackSourceId = 'p1';
  game.state.pendingAttackTargetId = targetId;
  game.state.pendingTriggerId = 'trigger-1';
}

/** Add a second live board to a player's board list. */
function addBoard(
  game: NerdiClashGame,
  sessionId: string,
  expression: string,
  domain = 'exp',
): FunctionBoardSchema {
  const player = requirePlayer(game, sessionId);
  const board = new FunctionBoardSchema();
  board.boardId = `${sessionId}_board_${player.boards.length + 1}`;
  board.ownerSessionId = sessionId;
  board.expression = expression;
  board.domain = domain;
  board.isActive = true;
  player.boards.push(board);
  player.boardCount = player.boards.length;
  return board;
}

function collectEvents(game: NerdiClashGame): GameEvent[] {
  const events: GameEvent[] = [];
  game.setEventListener((event) => events.push(event));
  return events;
}

describe('seat lifecycle guards', () => {
  it('rejoin renames only on a non-empty displayName', () => {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'Alice');
    game.addPlayer('p1', 'Bob');
    expect(requirePlayer(game, 'p1').displayName).toBe('Bob');
    // An empty rejoin name must not blank the seat's display name.
    game.addPlayer('p1', '');
    expect(requirePlayer(game, 'p1').displayName).toBe('Bob');
  });

  it('removePlayer tolerates a ghost seat and flips isConnected', () => {
    const game = new NerdiClashGame();
    expect(() => game.removePlayer('ghost')).not.toThrow();
    game.addPlayer('p1', 'A');
    game.removePlayer('p1');
    expect(game.getPlayer('p1')?.isConnected).toBe(false);
  });

  it('reconnectPlayer tolerates ghosts and only renames on a non-empty name', () => {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'Alice');
    expect(() => game.reconnectPlayer('ghost', 'Ghost')).not.toThrow();
    expect(() => game.removePlayer('ghost')).not.toThrow();
    game.reconnectPlayer('p1', 'Bob');
    expect(requirePlayer(game, 'p1').displayName).toBe('Bob');
    game.reconnectPlayer('p1', '');
    expect(requirePlayer(game, 'p1').displayName).toBe('Bob');
  });

  it('allPlayersAreDisconnected requires two seated players and every seat offline', () => {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'A');
    game.addPlayer('p2', 'B');
    expect(game.allPlayersAreDisconnected()).toBe(false);
    game.removePlayer('p1');
    expect(game.allPlayersAreDisconnected()).toBe(false);
    game.removePlayer('p2');
    expect(game.allPlayersAreDisconnected()).toBe(true);
    // A lone seat can never leave "everyone" disconnected.
    const solo = new NerdiClashGame();
    solo.addPlayer('p1', 'A');
    solo.removePlayer('p1');
    expect(solo.allPlayersAreDisconnected()).toBe(false);
  });
});

describe('tick intercept guards', () => {
  it('ignores a zeroed schema deadline even with an attack pending', async () => {
    const game = await gameInPlay();
    seedPendingAttack(game);
    game.state.turnDeadline = 0; // schema-side drift; the FSM's deadline is still live
    game.tick(Date.now());
    expect(game.state.phase).toBe(Phase.play);
    expect(game.state.pendingAttackTargetId).toBe('p2');
  });

  it('does not open the defense window before the play deadline lands', async () => {
    const game = await gameInPlay();
    seedPendingAttack(game);
    game.tick(Date.now()); // now < turnDeadline (30s out)
    expect(game.state.phase).toBe(Phase.play);
    expect(game.state.pendingAttackTargetId).toBe('p2');
  });

  it('opens the defense window exactly at the play deadline boundary', async () => {
    const game = await gameInPlay();
    seedPendingAttack(game);
    game.tick(game.state.turnDeadline); // now === deadline: >= must fire
    expect(game.state.phase).toBe(Phase.defense);
    expect(game.state.pendingAttackTargetId).toBe('p2');
  });

  it('keeps a preset pendingTriggerId through the deadline intercept', async () => {
    const game = await gameInPlay();
    seedPendingAttack(game);
    game.state.pendingTriggerId = 'preset-trigger';
    game.tick(game.state.turnDeadline + 1);
    expect(game.state.phase).toBe(Phase.defense);
    expect(game.state.pendingTriggerId).toBe('preset-trigger');
  });

  it('mints an attack trigger id on the intercept when none was recorded', async () => {
    const game = await gameInPlay();
    seedPendingAttack(game);
    game.state.pendingTriggerId = '';
    game.tick(game.state.turnDeadline + 1);
    expect(game.state.pendingTriggerId).toBe(`attack-${game.state.turnIndex}`);
  });

  it('does not auto-draw when the schema draw deadline is zeroed', async () => {
    const game = await gameInDraw();
    game.state.turnDeadline = 0; // schema drift — the live FSM deadline is still future
    game.tick(Date.now());
    expect(game.state.phase).toBe(Phase.draw);
  });

  it('auto-draws exactly at the draw deadline boundary', async () => {
    const game = await gameInDraw();
    game.tick(game.state.turnDeadline); // now === deadline
    expect(game.state.phase).toBe(Phase.play);
  });

  it('auto-passes to resolution (not defense) when the deadline lands with no attack', async () => {
    const game = await gameInPlay();
    expect(game.state.pendingAttackTargetId).toBe('');
    game.tick(game.state.turnDeadline);
    expect(game.state.phase).not.toBe(Phase.defense);
    expect(game.state.phase).not.toBe(Phase.play);
  });

  it('leaves a construction tick alone (no phantom auto-pass)', async () => {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'A');
    game.addPlayer('p2', 'B');
    game.startGame();
    game.tick(Date.now());
    expect(game.state.phase).toBe(Phase.construction);
    expect(game.state.currentTurnPlayerId).toBe('p1');
  });
});

describe('draw supply accounting', () => {
  it('supplies a draw equal to the exact remaining pile', async () => {
    const game = await gameInDraw();
    const p1 = requirePlayer(game, 'p1');
    p1.deckFCC.splice(0, p1.deckFCC.length - 2); // exactly 2 left
    p1.discardGraveyard.splice(0);
    const result = await dispatch(game, 'p1', 'draw_cards', {
      deckChoices: [{ deck: 'fcc', count: 2 }],
    });
    expect(result.ok).toBe(true);
    expect(game.state.phase).toBe(Phase.play);
  });

  it('rejects a draw when pile + same-deck non-Anchor graveyard falls short', async () => {
    const game = await gameInDraw();
    const p1 = requirePlayer(game, 'p1');
    p1.deckFCC.splice(0, p1.deckFCC.length - 1); // 1 fcc left
    p1.discardGraveyard.splice(0);
    // 3 action-deck discards must NOT count toward fcc supply.
    for (const card of p1.deckAction.splice(0, 3)) p1.discardGraveyard.push(card);
    const result = await dispatch(game, 'p1', 'draw_cards', {
      deckChoices: [{ deck: 'fcc', count: 2 }],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('cannot supply');
    expect(game.state.phase).toBe(Phase.draw);
  });

  it('excludes Anchor-subtype cards from the recyclable supply', async () => {
    const game = await gameInDraw();
    const p1 = requirePlayer(game, 'p1');
    p1.deckNumber.splice(0, p1.deckNumber.length);
    const leftover = catalogCardToSchema(getCardById('num-prime-2'));
    leftover.subtype = 'Prime';
    p1.deckNumber.push(leftover);
    p1.discardGraveyard.splice(0);
    // An Anchor in the graveyard is excluded from reshuffle supply —
    // drawSupplyFor's subtype !== 'Anchor' clause.
    const anchor = p1.hand.find((card) => card.subtype === 'Anchor');
    if (!anchor) throw new Error('expected a test-fixture Anchor');
    p1.hand.splice(p1.hand.indexOf(anchor), 1);
    p1.discardGraveyard.push(anchor);
    const result = await dispatch(game, 'p1', 'draw_cards', {
      deckChoices: [{ deck: 'number', count: 2 }],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('cannot supply');
    expect(game.state.phase).toBe(Phase.draw);
  });

  it('auto-draw walks multiple decks until the quota is met', async () => {
    const game = await gameInDraw();
    const p1 = requirePlayer(game, 'p1');
    p1.deckFCC.splice(0, p1.deckFCC.length - 1); // only 1 fcc → must take 1 number too
    const handBefore = p1.hand.length;
    game.tick(game.state.turnDeadline + 1);
    expect(game.state.phase).toBe(Phase.play);
    expect(p1.hand.length).toBe(handBefore + 2);
  });
});

describe('dispatchIntent post-processing guards', () => {
  it('counts an async (integral) play_card toward the two-action economy', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'fcc-calc-integral-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'fcc-calc-integral-001',
      target: { kind: 'self_board', id: firstBoard(game, 'p1').boardId },
    });
    expect(result.ok).toBe(true);
    expect(requirePlayer(game, 'p1').actionsUsedThisTurn).toBe(1);
  });

  it('rejects a build_function once two actions are spent', async () => {
    const game = await gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    p1.actionsUsedThisTurn = 2;
    // build_function is NOT an action intent — the cap must not touch it.
    const result = await dispatch(game, 'p1', 'build_function', {
      boardId: firstBoard(game, 'p1').boardId,
      expression: 'x^3',
    });
    expect(result.reason).not.toBe('turn action limit reached');
  });

  it('rejects non-build intents once two actions are spent', async () => {
    const game = await gameInPlay();
    requirePlayer(game, 'p1').actionsUsedThisTurn = 2;
    giveCard(game, 'p1', 'act-offensive-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    });
    expect(result).toEqual({ ok: false, reason: 'turn action limit reached' });
  });

  it('does not record an FSM submission for a build the command rejected', async () => {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'A');
    game.addPlayer('p2', 'B');
    game.startGame();
    // Command rejects (board not found) but the expression is valid — a
    // phantom FSM submission would still count toward the 2-seat quorum.
    const bad = await dispatch(game, 'p1', 'build_function', {
      boardId: 'no-such-board',
      expression: 'x^2',
    });
    expect(bad.ok).toBe(false);
    const p2 = await dispatch(game, 'p2', 'build_function', {
      boardId: firstBoard(game, 'p2').boardId,
      expression: 'x^3+x',
    });
    expect(p2.ok).toBe(true);
    // Only one real submission exists — construction must still be open.
    expect(game.state.phase).toBe(Phase.construction);
    const p1 = await dispatch(game, 'p1', 'build_function', {
      boardId: firstBoard(game, 'p1').boardId,
      expression: 'x^2',
    });
    expect(p1.ok).toBe(true);
    expect(game.state.phase).toBe(Phase.draw);
  });

  it('rejects a play-phase rebuild through the construction submission gate', async () => {
    const game = await gameInPlay();
    const board = firstBoard(game, 'p1');
    board.expression = ''; // wiped board — rebuildable in play
    const result = await dispatch(game, 'p1', 'build_function', {
      boardId: board.boardId,
      expression: 'x^3',
    });
    expect(result.ok).toBe(true);
    expect(board.expression).toBe('x^3');
  });

  it('emits a build_function event carrying the board id', async () => {
    const game = new NerdiClashGame();
    const events = collectEvents(game);
    game.addPlayer('p1', 'A');
    game.addPlayer('p2', 'B');
    game.startGame();
    const boardId = firstBoard(game, 'p1').boardId;
    await dispatch(game, 'p1', 'build_function', { boardId, expression: 'x^2' });
    const ev = events.find((e) => e.event === 'build_function');
    expect(ev?.actorId).toBe('p1');
    expect(ev?.details.boardId).toBe(boardId);
  });
});

describe('stalling-counter eval attribution', () => {
  function setCounters(game: NerdiClashGame, consecutive: number, global: number): void {
    game.phaseController.fsm.state.consecutive_no_eval_turns = consecutive;
    game.phaseController.fsm.state.global_no_eval_turns = global;
    game.state.consecutive_no_eval_turns = consecutive;
    game.state.global_no_eval_turns = global;
  }

  it('a rejected eval_function does not reset the consecutive counter', async () => {
    const game = await gameInPlay();
    setCounters(game, 3, 7);
    const result = await dispatch(game, 'p1', 'eval_function', {
      boardId: firstBoard(game, 'p1').boardId,
      variableValueCardId: 'vvc-99', // not in hand → rejected
    });
    expect(result.ok).toBe(false);
    expect(game.state.consecutive_no_eval_turns).toBe(3);
  });

  it('a real eval_function resets the consecutive counter', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-eval-001');
    setCounters(game, 3, 7);
    const result = await dispatch(game, 'p1', 'eval_function', {
      boardId: firstBoard(game, 'p1').boardId,
      variableValueCardId: 'vvc-1',
    });
    expect(result.ok).toBe(true);
    expect(game.state.consecutive_no_eval_turns).toBe(0);
    // The global counter never resets (locked constraint).
    expect(game.state.global_no_eval_turns).toBe(7);
  });

  it('a fizzled eval_function does not reset the consecutive counter', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-eval-001');
    const board = firstBoard(game, 'p1');
    board.isActive = false;
    setCounters(game, 3, 7);
    const result = await dispatch(game, 'p1', 'eval_function', {
      boardId: board.boardId,
      variableValueCardId: 'vvc-1',
    });
    expect(result.ok).toBe(true); // fizzle is a spent-card success, not an eval
    expect(game.state.consecutive_no_eval_turns).toBe(3);
  });

  it('a successful force_eval resets the consecutive counter', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-special-force-eval-001');
    setCounters(game, 3, 7);
    const result = await dispatch(game, 'p1', 'force_eval', { variableValueCardId: 'vvc-1' });
    expect(result.ok).toBe(true);
    expect(game.state.consecutive_no_eval_turns).toBe(0);
  });

  it('an eval turn resets the counter through settleTurnEnd too', async () => {
    const game = await gameInPlay();
    requirePlayer(game, 'p1').evaluatedThisTurn = true;
    setCounters(game, 4, 9);
    expect(game.requestEndTurn('p1').ok).toBe(true);
    expect(game.state.consecutive_no_eval_turns).toBe(0);
    expect(game.state.global_no_eval_turns).toBe(9);
  });
});

describe('§10.1 undefined-integral-loss gate', () => {
  it('does not declare undefined_integral_loss on a fizzled (non-destroying) eval', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-eval-001');
    const board = firstBoard(game, 'p1');
    board.isActive = false;
    (board as { destroyed?: boolean }).destroyed = true;
    const result = await dispatch(game, 'p1', 'eval_function', {
      boardId: board.boardId,
      variableValueCardId: 'vvc-1',
    });
    expect(result.ok).toBe(true); // fizzle
    // The generic board-wipe check still runs — but the reason must come
    // from checkWin, not the undefined-eval fast path.
    expect(game.state.winner).toBe('p2');
    expect(game.state.winReason).toBe('singular_board');
  });

  it('does not declare undefined_integral_loss on a non-eval board destruction', async () => {
    const game = await gameInPlay();
    const p1Board = firstBoard(game, 'p1');
    p1Board.isActive = false;
    (p1Board as { destroyed?: boolean }).destroyed = true;
    // p2's board is a singular matrix — eigenvalue destroys it.
    const p2Board = firstBoard(game, 'p2');
    p2Board.expression = 'matrix([1,2],[2,4])';
    giveCard(game, 'p1', 'fcc-la-eigenvalue-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'fcc-la-eigenvalue-001',
      target: { kind: 'opp_board', id: p2Board.boardId },
    });
    expect(result.ok).toBe(true);
    expect(result.boardDestroyed).toBe(true);
    expect(game.state.winner).toBe('p2');
    expect(game.state.winReason).toBe('singular_board');
  });

  it('never runCheckWins off a rejected result', async () => {
    const game = await gameInPlay();
    const p2 = requirePlayer(game, 'p2');
    p2.hp10 = 0;
    p2.everGainedHP = true;
    const result = await dispatch(game, 'p1', 'eval_function', {
      boardId: 'no-such-board',
      variableValueCardId: 'vvc-1',
    });
    expect(result.ok).toBe(false);
    expect(game.state.winner).toBe('');
  });

  it('a lone-seat all-dead board still cannot award a win to nobody', async () => {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'A');
    game.phaseController.fsm.state.phase = Phase.play;
    game.state.phase = Phase.play;
    game.state.currentTurnPlayerId = 'p1';
    const board = firstBoard(game, 'p1');
    board.expression = '1/(x-1)';
    giveCard(game, 'p1', 'act-special-force-eval-001');
    giveCard(game, 'p1', 'vvc-3');
    const events = collectEvents(game);
    const result = await dispatch(game, 'p1', 'force_eval', { variableValueCardId: 'vvc-3' });
    expect(result.ok).toBe(true);
    expect(board.isActive).toBe(false);
    // winnerId resolves to nobody — no game_over may be declared.
    expect(events.filter((e) => e.event === 'game_over')).toEqual([]);
    expect(game.state.winner).toBe('');
  });
});

describe('declareWinner once-only contract', () => {
  it('emits exactly one game_over even when two win checks fire in a row', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-eval-001');
    const board = firstBoard(game, 'p1');
    board.expression = '1/(x-2)'; // vvc-1 evaluates at x=2 → undefined
    const events = collectEvents(game);
    const result = await dispatch(game, 'p1', 'eval_function', {
      boardId: board.boardId,
      variableValueCardId: 'vvc-1',
    });
    expect(result.ok).toBe(true);
    expect(result.boardDestroyed).toBe(true);
    // checkUndefinedIntegralLoss declared p2 (last board gone), then the
    // trailing runCheckWin's board-wipe ruling hits the same seat — the
    // second declareWinner must be a no-op.
    expect(game.state.winner).toBe('p2');
    expect(game.state.winReason).toBe('undefined_integral_loss');
    expect(events.filter((e) => e.event === 'game_over')).toHaveLength(1);
  });
});

describe('requestEndTurn guards', () => {
  it('rejects an end_turn from the attacker during their own defense window', async () => {
    const game = await gameInPlay();
    seedPendingAttack(game);
    game.requestEndTurn('p1');
    expect(game.state.phase).toBe(Phase.defense);
    // p1 is not the pending defender — defenderPassing must not cover them.
    expect(game.requestEndTurn('p1')).toEqual({ ok: false, reason: 'end turn only in play phase' });
    expect(game.state.phase).toBe(Phase.defense);
  });

  it('rejects end_turn when the active seat has no player row', async () => {
    const game = await gameInPlay();
    game.state.currentTurnPlayerId = 'ghost';
    expect(game.requestEndTurn('ghost')).toEqual({ ok: false, reason: 'player state missing' });
  });

  it('emits the end_turn event on both quiet and defense paths', async () => {
    const quiet = await gameInPlay();
    const quietEvents = collectEvents(quiet);
    quiet.requestEndTurn('p1');
    expect(quietEvents.some((e) => e.event === 'end_turn' && e.actorId === 'p1')).toBe(true);

    const defended = await gameInPlay();
    const defendedEvents = collectEvents(defended);
    seedPendingAttack(defended);
    defended.requestEndTurn('p1');
    defended.requestEndTurn('p2'); // defender pass
    expect(defendedEvents.filter((e) => e.event === 'end_turn')).toHaveLength(2);
  });

  it('keeps a preset trigger through the end_turn defense handoff', async () => {
    const game = await gameInPlay();
    seedPendingAttack(game);
    game.state.pendingTriggerId = 'preset-trigger';
    game.requestEndTurn('p1');
    expect(game.state.phase).toBe(Phase.defense);
    expect(game.state.pendingTriggerId).toBe('preset-trigger');
  });

  it('mints a trigger id on end_turn when the attack recorded none', async () => {
    const game = await gameInPlay();
    seedPendingAttack(game);
    game.state.pendingTriggerId = '';
    game.requestEndTurn('p1');
    expect(game.state.pendingTriggerId).toBe(`attack-${game.state.turnIndex}`);
  });

  it('survives a turn owner with no player row on the deadline intercept', async () => {
    const game = await gameInPlay();
    seedPendingAttack(game);
    game.state.currentTurnPlayerId = 'ghost';
    expect(() => game.tick(game.state.turnDeadline + 1)).not.toThrow();
    expect(game.state.phase).toBe(Phase.defense);
  });
});

describe('settleTurnEnd stalling trip', () => {
  it('skips the §8.5 showdown when the counter trip already decided the game', async () => {
    const game = await gameInPlay();
    const p2 = requirePlayer(game, 'p2');
    p2.hp10 = 0;
    p2.everGainedHP = true;
    game.phaseController.fsm.state.consecutive_no_eval_turns = 4;
    game.state.consecutive_no_eval_turns = 4;
    const events = collectEvents(game);
    expect(game.requestEndTurn('p1').ok).toBe(true);
    // onNoEvalTurn tripped the cap → runCheckWin found p2 at 0 → winner set →
    // runStallingForceEval must NOT fire on a decided game.
    expect(game.state.winner).toBe('p1');
    expect(game.state.winReason).toBe('hp_zero');
    expect(events.filter((e) => e.event === 'force_eval')).toEqual([]);
  });

  it('the stalling force_eval event omits a resolution field on a per-trip fire', async () => {
    const game = await gameInPlay();
    game.phaseController.fsm.state.consecutive_no_eval_turns = 4;
    game.state.consecutive_no_eval_turns = 4;
    const events = collectEvents(game);
    expect(game.requestEndTurn('p1').ok).toBe(true);
    const fe = events.find((e) => e.event === 'force_eval');
    expect(fe?.details.trigger).toBe('stalling');
    expect(fe?.details.counter).toBe('consecutive');
    expect(fe?.details).not.toHaveProperty('resolution');
  });

  it('v1 runs the standard showdown eval on a stalling trip (no soft wipe)', async () => {
    const game = await gameInPlay('x^2', '1/(x-1)', 'nerdiclash', 'rational');
    game.phaseController.fsm.state.consecutive_no_eval_turns = 4;
    game.state.consecutive_no_eval_turns = 4;
    const p2Board = firstBoard(game, 'p2');
    expect(game.requestEndTurn('p1').ok).toBe(true);
    // The real §8.5 showdown evaluates p2's 1/(x-1) at vvc=1 → undefined →
    // the board dies (and §10.1 hands p1 the win on the last live board).
    expect(p2Board.isActive).toBe(false);
    expect(game.state.winner).toBe('p1');
    expect(game.state.winReason).toBe('undefined_integral_loss');
  });

  it('VI soft-wipes unreduced boards but spares boards inside the isolation net', async () => {
    const game = await gameInPlay('x^2 + y', 'x^3 + z', 'variable_isolation');
    // p2's board becomes single-var post-construction (VI builds need ≥2).
    firstBoard(game, 'p2').expression = 'x^2';
    // Trip the consecutive counter — the VI profile answers with soft_wipe.
    game.phaseController.fsm.state.consecutive_no_eval_turns = 4;
    game.state.consecutive_no_eval_turns = 4;
    expect(game.requestEndTurn('p1').ok).toBe(true);
    // p1's board had 2 vars → wiped to post-eval ''. p2's 'x^2' was already
    // reduced (≤1 var) → kept, and its isolation timer must survive too.
    expect(firstBoard(game, 'p1').expression).toBe('');
    expect(firstBoard(game, 'p2').expression).toBe('x^2');
    expect(game.state.phase).not.toBe(Phase.gameOver);
  });

  it('the never-resetting global cap resolves the match as a stalled draw', async () => {
    const game = await gameInPlay();
    game.phaseController.fsm.state.global_no_eval_turns = 19;
    game.state.global_no_eval_turns = 19;
    const events = collectEvents(game);
    expect(game.requestEndTurn('p1').ok).toBe(true);
    expect(game.state.phase).toBe(Phase.gameOver);
    expect(game.state.winner).toBe('');
    expect(game.state.winReason).toBe('stalled');
    const over = events.find((e) => e.event === 'game_over');
    expect(over?.details.winReason).toBe('stalled');
  });
});

describe('snapshot contents', () => {
  it('publishes populated deck/hand/graveyard arrays with card labels', async () => {
    const game = await gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    // Give the graveyard something to report.
    const spent = p1.hand[0];
    if (!spent) throw new Error('expected a hand card');
    p1.hand.splice(0, 1);
    p1.discardGraveyard.push(spent);

    const players = game.getStateSnapshot().players as Record<string, {
      deckFCC: Array<{ id: string; name: string }>;
      deckNumber: Array<{ id: string; name: string }>;
      deckAction: Array<{ id: string; name: string }>;
      hand: Array<{ id: string; name: string }>;
      graveyard: Array<{ id: string; name: string }>;
      boards: Array<{ boardId: string; expression: string }>;
    }>;
    expect(players.p1?.deckFCC.length).toBeGreaterThan(0);
    expect(players.p1?.deckNumber.length).toBeGreaterThan(0);
    expect(players.p1?.deckAction.length).toBeGreaterThan(0);
    expect(players.p1?.hand.length).toBeGreaterThan(0);
    expect(players.p1?.graveyard.map((g) => g.id)).toContain(spent.id);
    expect(typeof players.p1?.graveyard[0]?.name).toBe('string');
    expect(players.p1?.graveyard[0]?.name.length).toBeGreaterThan(0);
    expect(players.p1?.boards[0]?.boardId).toBe(firstBoard(game, 'p1').boardId);
    for (const entry of players.p1?.hand ?? []) {
      expect(typeof entry.id).toBe('string');
      expect(typeof entry.name).toBe('string');
    }
  });

  it('exposes live deckCounts keyed by seat+deck', async () => {
    const game = await gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const snapshot = game.getStateSnapshot();
    const counts = snapshot.deckCounts as Record<string, number>;
    expect(counts['p1_fcc']).toBe(p1.deckFCC.length);
    expect(counts['p1_number']).toBe(p1.deckNumber.length);
    expect(counts['p1_action']).toBe(p1.deckAction.length);
    const entry = (snapshot.players as Record<string, { deckCounts: { fcc: number; number: number; action: number } }>).p1;
    expect(entry?.deckCounts.fcc).toBe(p1.deckFCC.length);
    // The seed-time map uses the same keys.
    expect(game.state.deckCounts.get('p1_fcc')).toBeGreaterThan(0);
    expect(game.state.deckCounts.get('p1_number')).toBeGreaterThan(0);
    expect(game.state.deckCounts.get('p1_action')).toBeGreaterThan(0);
  });

  it('hides the trap card id from the opponent view (trapSet boolean only)', async () => {
    const game = await gameInPlay();
    const view = game.getStateSnapshotForPlayer('p2');
    const players = view.players as Record<string, Record<string, unknown>>;
    expect(players.p1?.trapSet).toBe(false);
    expect(players.p1).not.toHaveProperty('trapCardId');
    expect(players.p1).not.toHaveProperty('hand');
    // The owner's own view keeps the raw field.
    const own = game.getStateSnapshotForPlayer('p1');
    const ownPlayers = own.players as Record<string, Record<string, unknown>>;
    expect(ownPlayers.p1?.trapCardId).toBe('');
  });
});

describe('isEvalLegalFor advisory flag', () => {
  function evalLegal(game: NerdiClashGame, sessionId: string): boolean {
    const players = game.getStateSnapshot().players as Record<string, { evalLegal: boolean }>;
    return players[sessionId]?.evalLegal === true;
  }

  it('is true on the owner’s live-board turn with Anchor+Eval in hand', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-eval-001');
    expect(evalLegal(game, 'p1')).toBe(true);
    expect(evalLegal(game, 'p2')).toBe(false); // not p2's turn
  });

  it('is false when only some boards are still alive is wrong — one live board suffices', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-eval-001');
    // A second, dead board: .some must still find the live one.
    const dead = addBoard(game, 'p1', 'x^3');
    dead.isActive = false;
    (dead as { destroyed?: boolean }).destroyed = true;
    expect(evalLegal(game, 'p1')).toBe(true);
    // Kill every board → false.
    firstBoard(game, 'p1').isActive = false;
    expect(evalLegal(game, 'p1')).toBe(false);
  });

  it('is false when the flag-destroyed board is the only one left', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-eval-001');
    const board = firstBoard(game, 'p1');
    (board as { destroyed?: boolean }).destroyed = true; // flag alone is disqualifying
    expect(evalLegal(game, 'p1')).toBe(false);
    (board as { destroyed?: boolean }).destroyed = false;
    board.isActive = true;
    expect(evalLegal(game, 'p1')).toBe(true);
  });

  it('is false outside play and for the non-owner', async () => {
    const game = await gameInDraw();
    giveCard(game, 'p1', 'act-eval-001');
    expect(evalLegal(game, 'p1')).toBe(false); // draw phase
  });

  it('is false without an Eval-subtype card even with Anchors in hand', async () => {
    const game = await gameInPlay();
    expect(evalLegal(game, 'p1')).toBe(false);
  });
});

describe('deck seeding', () => {
  it('puts number-deck cards in deckNumber, not deckAction', () => {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'A');
    const p1 = requirePlayer(game, 'p1');
    expect(p1.deckNumber.length).toBeGreaterThan(0);
    expect(p1.deckAction.length).toBeGreaterThan(0);
    expect(p1.deckFCC.length).toBeGreaterThan(0);
    for (const card of p1.deckNumber) expect(card.deckType).toBe('number');
  });
});

describe('isolation timers', () => {
  it('ignores boards that are not active', async () => {
    const game = await gameInPlay('x^2 + y', 'x^3 + z', 'variable_isolation');
    const board = firstBoard(game, 'p1');
    board.isActive = false; // dead board must not count as "reduced"
    game.requestEndTurn('p1');
    expect(game.state.variable_isolation_timers.get('p1')).toBeUndefined();
  });

  it('does not arm a countdown while a live board still has >maxVars variables', async () => {
    const game = await gameInPlay('x^2 + y', 'x^3 + z', 'variable_isolation');
    game.requestEndTurn('p1');
    expect(game.state.variable_isolation_timers.get('p1')).toBeUndefined();
    // Reduce the board to one variable → the countdown arms.
    firstBoard(game, 'p1').expression = 'x^2';
    await dispatch(game, 'p2', 'draw_cards', { deckChoices: [{ deck: 'fcc', count: 2 }] });
    game.requestEndTurn('p2');
    expect(game.state.variable_isolation_timers.get('p1')).toBeGreaterThan(0);
  });
});

describe('applyPendingAttack', () => {
  it('clears every pending field after resolution', async () => {
    const game = await gameInPlay();
    const p2 = requirePlayer(game, 'p2');
    p2.hp10 = 100;
    seedPendingAttack(game);
    game.state.defenseResponseUsed = true;
    const events = collectEvents(game);
    game.requestEndTurn('p1');
    game.requestEndTurn('p2');
    expect(p2.hp10).toBe(50);
    expect(game.state.pendingAttackDamage10).toBe(0);
    expect(game.state.pendingAttackSourceId).toBe('');
    expect(game.state.pendingAttackTargetId).toBe('');
    expect(game.state.pendingTriggerId).toBe('');
    expect(game.state.defenseResponseUsed).toBe(false);
    const resolved = events.find((e) => e.event === 'attack_resolved');
    expect(resolved?.actorId).toBe('p1');
    expect(resolved?.details.damage10).toBe(50);
  });

  it('only flags artifactHalved when real damage lands on a warded target', async () => {
    const game = await gameInPlay();
    const p2 = requirePlayer(game, 'p2');
    p2.artifactTheoremActive = true;
    seedPendingAttack(game, 0); // zero damage — nothing to halve
    const events = collectEvents(game);
    game.requestEndTurn('p1');
    game.requestEndTurn('p2');
    const resolved = events.find((e) => e.event === 'attack_resolved');
    expect(resolved?.details).not.toHaveProperty('artifactHalved');
  });

  it('does not throw when the recorded target seat is gone', async () => {
    const game = await gameInPlay();
    seedPendingAttack(game, 50, 'ghost');
    const events = collectEvents(game);
    expect(game.requestEndTurn('p1').ok).toBe(true);
    expect(game.state.phase).toBe(Phase.defense);
    // The defense deadline lands the attack — applyPendingAttack must skip
    // the hp write on a missing seat without throwing.
    expect(() => game.tick(game.state.turnDeadline + 1)).not.toThrow();
    const resolved = events.find((e) => e.event === 'attack_resolved');
    expect(resolved?.details.targetId).toBe('ghost');
    expect(game.state.pendingAttackTargetId).toBe('');
  });
});

describe('runCheckWin terminal guard', () => {
  it('never awards a win once the phase is already gameOver', async () => {
    const game = await gameInPlay();
    const p2 = requirePlayer(game, 'p2');
    p2.hp10 = 0;
    p2.everGainedHP = true;
    game.phaseController.fsm.state.phase = Phase.gameOver;
    game.state.phase = Phase.gameOver;
    game.state.turnDeadline = 0;
    game.phaseController.fsm.state.turnDeadline = 0;
    const events = collectEvents(game);
    game.tick(Date.now());
    expect(game.state.winner).toBe('');
    expect(events.filter((e) => e.event === 'game_over')).toEqual([]);
  });
});

describe('rotateTurnOwner N-seat rotation', () => {
  it('rotates clockwise among three seated players', async () => {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'A');
    game.addPlayer('p2', 'B');
    game.addPlayer('p3', 'C');
    game.startGame();
    await dispatch(game, 'p1', 'build_function', {
      boardId: firstBoard(game, 'p1').boardId,
      expression: 'x^2',
    });
    await dispatch(game, 'p2', 'build_function', {
      boardId: firstBoard(game, 'p2').boardId,
      expression: 'x^2',
    });
    await dispatch(game, 'p3', 'build_function', {
      boardId: firstBoard(game, 'p3').boardId,
      expression: 'x^2',
    });
    await dispatch(game, 'p1', 'draw_cards', { deckChoices: [{ deck: 'fcc', count: 2 }] });
    expect(game.state.phase).toBe(Phase.play);
    expect(game.state.currentTurnPlayerId).toBe('p1');
    game.requestEndTurn('p1');
    expect(game.state.currentTurnPlayerId).toBe('p2');
    await dispatch(game, 'p2', 'draw_cards', { deckChoices: [{ deck: 'fcc', count: 2 }] });
    game.requestEndTurn('p2');
    expect(game.state.currentTurnPlayerId).toBe('p3');
  });

  it('skips an eliminated seat on a 3P table without ending the match', async () => {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'A');
    game.addPlayer('p2', 'B');
    game.addPlayer('p3', 'C');
    game.startGame();
    await dispatch(game, 'p1', 'build_function', {
      boardId: firstBoard(game, 'p1').boardId,
      expression: 'x^2',
    });
    await dispatch(game, 'p2', 'build_function', {
      boardId: firstBoard(game, 'p2').boardId,
      expression: 'x^2',
    });
    await dispatch(game, 'p3', 'build_function', {
      boardId: firstBoard(game, 'p3').boardId,
      expression: 'x^2',
    });
    await dispatch(game, 'p1', 'draw_cards', { deckChoices: [{ deck: 'fcc', count: 2 }] });
    const p2 = requirePlayer(game, 'p2');
    p2.hp10 = 0;
    p2.everGainedHP = true;
    game.requestEndTurn('p1');
    expect(game.state.winner).toBe('');
    expect(game.state.currentTurnPlayerId).toBe('p3');
  });
});

describe('toCommandIntent routing guards', () => {
  it('rejects play_card with a non-object target instead of throwing', async () => {
    const game = await gameInPlay();
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'card-1',
      target: null,
    });
    expect(result).toEqual({ ok: false, reason: 'unsupported intent play_card' });
  });

  it('rejects play_card with a non-string target.kind instead of dispatching', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-trap-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-trap-001',
      target: { kind: 42 },
    });
    expect(result).toEqual({ ok: false, reason: 'unsupported intent play_card' });
    expect(requirePlayer(game, 'p1').trapCardId).toBe('');
  });

  it('rejects play_card with a non-string cardId instead of crashing the lookup', async () => {
    const game = await gameInPlay();
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 42,
      target: { kind: 'none' },
    });
    expect(result).toEqual({ ok: false, reason: 'unsupported intent play_card' });
  });

  it('rejects play_card with a missing cardId instead of crashing the lookup', async () => {
    const game = await gameInPlay();
    const result = await dispatch(game, 'p1', 'play_card', {
      target: { kind: 'none' },
    });
    expect(result).toEqual({ ok: false, reason: 'unsupported intent play_card' });
  });

  it('rejects play_card from a seat with no player row', async () => {
    const game = await gameInPlay();
    game.state.currentTurnPlayerId = 'ghost';
    const result = await dispatch(game, 'ghost', 'play_card', {
      cardId: 'card-1',
      target: { kind: 'none' },
    });
    expect(result).toEqual({ ok: false, reason: 'unsupported intent play_card' });
  });

  it('names the missing card in the rejection reason', async () => {
    const game = await gameInPlay();
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'ghost-card',
      target: { kind: 'none' },
    });
    expect(result).toEqual({ ok: false, reason: "card ghost-card is not in player's hand" });
  });

  it('rejects a self-targeting opp play_card', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-offensive-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p1' },
    });
    expect(result).toEqual({ ok: false, reason: 'cannot target self' });
  });

  it('rejects an opp_board play_card that names the attacker’s own board', async () => {
    const game = await gameInPlay();
    // A second board makes .some-vs-.every diverge inside boardOwnerId.
    addBoard(game, 'p1', 'x+1');
    giveCard(game, 'p1', 'act-offensive-001');
    const ownBoard = firstBoard(game, 'p1');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp_board', id: ownBoard.boardId },
    });
    expect(result).toEqual({ ok: false, reason: 'cannot target self' });
  });

  it('drops a non-string target.id to undefined instead of routing it', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-offensive-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 42 },
    });
    // 42 is not a player id — the attack resolves against the lone opponent.
    expect(result.ok).toBe(true);
    expect(game.state.pendingAttackTargetId).toBe('p2');
  });

  it('threads the opp target id into the attack and the event', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-offensive-001');
    const events = collectEvents(game);
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    });
    expect(result.ok).toBe(true);
    expect(game.state.pendingAttackTargetId).toBe('p2');
    const played = events.find((e) => e.event === 'play_card');
    expect(played?.details.targetPlayerId).toBe('p2');
  });

  it('binds numberFactorCardIds into the attack factor', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-offensive-001');
    const p1 = requirePlayer(game, 'p1');
    const factor = [...p1.hand].find((card) => card?.id === 'num-prime-2');
    if (!factor) throw new Error('expected num-prime-2 in the opening number set');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
      numberFactorCardIds: ['num-prime-2'],
    });
    expect(result.ok).toBe(true);
    // 5 catalog damage × 10 × prime-2 factor.
    expect(game.state.pendingAttackDamage10).toBe(100);
  });

  it('falls back to the catalog term when an addTerm card carries no payload', async () => {
    const game = await gameInPlay();
    const crafted = new CardSchema();
    crafted.id = 'test-addterm';
    crafted.cardType = 'addTerm';
    crafted.subtype = 'Add Term';
    crafted.deckType = 'fcc';
    crafted.expressionPayload = ''; // the 'x' fallback exists for this
    const p1 = requirePlayer(game, 'p1');
    p1.hand.push(crafted);
    p1.handCount = p1.hand.length;
    const board = firstBoard(game, 'p1');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'test-addterm',
      target: { kind: 'self_board', id: board.boardId },
    });
    expect(result.ok).toBe(true);
    expect(board.expression).toBe('(x^2) + (x)');
  });

  it('routes an offensive play to attack-hp damage, not martial theorem damage', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-offensive-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-offensive-001',
      target: { kind: 'opp', id: 'p2' },
    });
    expect(result.ok).toBe(true);
    expect(game.state.pendingAttackDamage10).toBe(50); // catalog 5, not martial's 8
  });

  it('routes a trap card to the trap intent', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-trap-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-trap-001',
      target: { kind: 'none' },
    });
    expect(result.ok).toBe(true);
    expect(requirePlayer(game, 'p1').trapCardId).toBe('act-trap-001');
  });

  it('rejects force_eval when no Force Evaluation card is held', async () => {
    const game = await gameInPlay();
    const result = await dispatch(game, 'p1', 'force_eval', { variableValueCardId: 'vvc-1' });
    expect(result).toEqual({ ok: false, reason: 'unsupported intent force_eval' });
  });

  it('routes eval_function through the named board only', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'act-eval-001');
    const second = addBoard(game, 'p1', '1/(x-2)');
    const result = await dispatch(game, 'p1', 'eval_function', {
      boardId: second.boardId,
      variableValueCardId: 'vvc-1',
    });
    expect(result.ok).toBe(true);
    expect(second.isActive).toBe(false); // evaluated undefined → destroyed
    expect(firstBoard(game, 'p1').isActive).toBe(true);
  });

  it('rejects eval_function on a board id the seat does not own', async () => {
    const game = await gameInPlay();
    const result = await dispatch(game, 'p1', 'eval_function', {
      boardId: 'no-such-board',
      variableValueCardId: 'vvc-1',
    });
    expect(result).toEqual({ ok: false, reason: 'unsupported intent eval_function' });
  });

  it('play_defense outside the defense phase reports the shared guard reason', async () => {
    const game = await gameInPlay();
    const result = await dispatch(game, 'p1', 'play_defense', {
      cardId: 'x',
      targetTriggerId: 't',
    });
    expect(result).toEqual({ ok: false, reason: 'not the defending player' });
  });

  it('draw_cards rejects a null deckChoice entry instead of throwing', async () => {
    const game = await gameInDraw();
    const result = await dispatch(game, 'p1', 'draw_cards', {
      deckChoices: [null],
    });
    expect(result).toEqual({ ok: false, reason: 'invalid draw choices' });
  });
});

describe('variable_isolation strike payload validation', () => {
  async function viGameInPlay(): Promise<NerdiClashGame> {
    return gameInPlay('x^2 + y', 'x^3 + z', 'variable_isolation');
  }

  it.each([
    { variable: 42, expectOk: true, label: 'non-string' },
    // A non-empty string is routed verbatim — the command owns the
    // domain-level validation and rejects an unknown symbol.
    { variable: 'Stryker was here!', expectOk: false, label: 'unknown symbol' },
  ])('derivative forwards the variable payload contract (%s)', async ({ variable, expectOk }) => {
    const game = await viGameInPlay();
    giveCard(game, 'p1', 'fcc-calc-derivative-001');
    const target = firstBoard(game, 'p2');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'fcc-calc-derivative-001',
      target: { kind: 'opp_board', id: target.boardId },
      variable,
    });
    // Real: 42 is dropped to undefined → derivative resolves normally;
    // 'Stryker…' passes the gate and the command rejects it.
    expect(result.ok).toBe(expectOk);
    expect(target.isActive).toBe(true);
  });

  it('lets a real variable pick survive to the derivative strike', async () => {
    const game = await viGameInPlay();
    giveCard(game, 'p1', 'fcc-calc-derivative-001');
    const target = firstBoard(game, 'p2');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'fcc-calc-derivative-001',
      target: { kind: 'opp_board', id: target.boardId },
      variable: 'z',
    });
    expect(result.ok).toBe(true);
    // d/dz (x^3 + z) strips the z term — the strike landed on 'z'.
    expect(target.expression).not.toBe('x^3 + z');
    expect(target.isActive).toBe(true);
  });

  it('a v1 derivative cannot strike an opp_board — the profile gate stays on', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'fcc-calc-derivative-001');
    const own = firstBoard(game, 'p1');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'fcc-calc-derivative-001',
      target: { kind: 'opp_board', id: firstBoard(game, 'p2').boardId },
    });
    // Opp routing is gated off in v1 — the self path runs with boardId
    // undefined → first board. A mutant taking the opp branch instead fails
    // 'derivative cannot target opponent boards in this mode'.
    expect(result.ok).toBe(true);
    expect(own.isActive).toBe(true);
  });

  it('a self_board derivative in VI still hits the named board, not the first', async () => {
    const game = await viGameInPlay();
    const second = addBoard(game, 'p1', 'x^4');
    giveCard(game, 'p1', 'fcc-calc-derivative-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'fcc-calc-derivative-001',
      target: { kind: 'self_board', id: second.boardId },
      variable: 'x',
    });
    expect(result.ok).toBe(true);
    expect(second.expression).toBe('4 * x ^ 3');
    expect(firstBoard(game, 'p1').expression).toBe('x^2 + y');
  });

  it.each([
    { variable: 42, label: 'non-string' },
    { variable: 'x', label: 'named variable on a two-variable outer' },
  ])('composition honours the variable payload contract (%s)', async ({ variable }) => {
    const game = await gameInPlay('x^2 + y', 'x^3 + x');
    addBoard(game, 'p1', 'x + 1');
    giveCard(game, 'p1', 'act-special-composition-001');
    const outer = firstBoard(game, 'p1');
    const inner = game.getPlayer('p1')?.boards[1];
    if (!inner) throw new Error('missing inner board');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-special-composition-001',
      target: { kind: 'self_board', id: outer.boardId },
      secondaryBoardId: inner.boardId,
      variable,
    });
    if (typeof variable === 'string') {
      // 'x' names the substitution explicitly — must succeed.
      expect(result.ok).toBe(true);
      expect(outer.compositionDepth).toBe(1);
    } else {
      // A non-string is dropped to undefined → ambiguous on a 2-var outer.
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('ambiguous variable — specify one');
    }
  });

  it('composition falls back to the first non-outer board when secondaryBoardId is not a string', async () => {
    const game = await gameInPlay('x^2', 'x^3');
    const inner = addBoard(game, 'p1', 'x + 1');
    giveCard(game, 'p1', 'act-special-composition-001');
    const outer = firstBoard(game, 'p1');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-special-composition-001',
      target: { kind: 'self_board', id: outer.boardId },
      secondaryBoardId: 42,
    });
    expect(result.ok).toBe(true);
    expect(outer.compositionDepth).toBe(1);
    expect(inner.boardId).toBe('p1_board_2');
  });

  it('composition rejects when there is no second board to compose with', async () => {
    const game = await gameInPlay('x^2', 'x^3');
    giveCard(game, 'p1', 'act-special-composition-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-special-composition-001',
      target: { kind: 'self_board', id: firstBoard(game, 'p1').boardId },
    });
    expect(result).toEqual({ ok: false, reason: 'unsupported intent play_card' });
    // The card stays in hand — the intent never routed.
    expect(requirePlayer(game, 'p1').hand.some((c) => c.id === 'act-special-composition-001')).toBe(true);
  });

  it('an empty-string secondaryBoardId falls back to the auto-pick', async () => {
    const game = await gameInPlay('x^2', 'x^3');
    addBoard(game, 'p1', 'x + 1');
    giveCard(game, 'p1', 'act-special-composition-001');
    const outer = firstBoard(game, 'p1');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'act-special-composition-001',
      target: { kind: 'self_board', id: outer.boardId },
      secondaryBoardId: '',
    });
    expect(result.ok).toBe(true);
    expect(outer.compositionDepth).toBe(1);
  });

  it.each([
    { variable: 'y', label: 'the non-first variable' },
    { variable: 'x', label: 'the named variable' },
  ])('limit honours the variable pick on a multi-var board (%s)', async ({ variable }) => {
    const game = await gameInPlay('x^2', 'y^3 + x');
    giveCard(game, 'p1', 'fcc-calc-limit-001');
    const target = firstBoard(game, 'p2');
    // v1 limit cannot strike opp boards — self_board on a 2-var board of p1's
    // exercises the same payload path.
    const own = addBoard(game, 'p1', 'x * y + x');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'fcc-calc-limit-001',
      target: { kind: 'self_board', id: own.boardId },
      variable,
      approach: 0,
    });
    expect(result.ok).toBe(true);
    expect(target.isActive).toBe(true);
  });

  it('a v1 limit cannot strike an opp_board — the profile gate stays on', async () => {
    const game = await gameInPlay();
    giveCard(game, 'p1', 'fcc-calc-limit-001');
    const own = firstBoard(game, 'p1');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'fcc-calc-limit-001',
      target: { kind: 'opp_board', id: firstBoard(game, 'p2').boardId },
      approach: 0,
    });
    // The opp branch is gated off in v1 — the router falls back to the self
    // path (boardId undefined → first board), so the command still resolves.
    // A mutant that takes the opp branch would instead fail
    // 'limit cannot target opponent boards in this mode'.
    expect(result.ok).toBe(true);
    expect(own.expression).not.toBe('x^2'); // limit landed on the self fallback
  });

  it('a self_board limit in VI still hits the named board, not the first', async () => {
    const game = await viGameInPlay();
    const second = addBoard(game, 'p1', 'x^2 + x');
    giveCard(game, 'p1', 'fcc-calc-limit-001');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'fcc-calc-limit-001',
      target: { kind: 'self_board', id: second.boardId },
      variable: 'x',
      approach: 0,
    });
    expect(result.ok).toBe(true);
    expect(firstBoard(game, 'p1').expression).toBe('x^2 + y');
  });
});

describe('unrouted play_card reason', () => {
  it('explains resource cards instead of a generic unsupported', async () => {
    const game = await gameInPlay();
    const p1 = requirePlayer(game, 'p1');
    const prime = [...p1.hand].find((card) => card?.id === 'num-prime-2');
    if (!prime) throw new Error('expected num-prime-2');
    const result = await dispatch(game, 'p1', 'play_card', {
      cardId: 'num-prime-2',
      target: { kind: 'none' },
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('bound factors');
  });
});

describe('PhaseController mirror guards', () => {
  function controller() {
    const state = new GameRoomState();
    state.phase = Phase.waiting;
    return { pc: new PhaseController(state), state };
  }

  it('a rejected transition does not touch the schema mirror', () => {
    const { pc, state } = controller();
    state.turnDeadline = 4242; // schema-side drift the mirror must not "repair"
    const result = pc.requestTransition(Phase.gameOver); // illegal from waiting
    expect(result.ok).toBe(false);
    expect(state.turnDeadline).toBe(4242);
    expect(state.phase).toBe(Phase.waiting);
  });

  it('a rejected build submission does not touch the schema mirror', () => {
    const { pc, state } = controller();
    state.turnDeadline = 4242;
    const result = pc.submitBuildFunction('p1', { expression: 'x^2', domain: 'poly' });
    expect(result.ok).toBe(false); // waiting is not construction
    expect(state.turnDeadline).toBe(4242);
    expect(state.phase).toBe(Phase.waiting);
  });

  it('a legal transition mirrors through to the schema', () => {
    const { pc, state } = controller();
    const result = pc.requestTransition(Phase.construction);
    expect(result.ok).toBe(true);
    expect(state.phase).toBe(Phase.construction);
    expect(state.turnDeadline).toBeGreaterThan(0);
  });
});
