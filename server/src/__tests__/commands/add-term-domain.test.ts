import { describe, expect, it } from 'vitest';
import { AddTermCommand } from '../../commands/AddTermCommand.js';
import type { CommandState, GameCommand } from '../../commands/base.js';
import { Phase } from '../../logic/fsm.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { giveCard } from '../helpers/give-card.js';
import { pinMainBoards } from '../helpers/pin-opening.js';
import type { FunctionBoardSchema } from '../../state/schema.js';

interface TestCard { id: string; cardType?: string; }
interface TestBoard {
  boardId: string;
  expression: string;
  domain?: string;
  isActive?: boolean;
  destroyed?: boolean;
}

function player(id: string, boards?: TestBoard[], hand: TestCard[] = [{ id: 'c1', cardType: 'addTerm' }]) {
  return {
    sessionId: id,
    hp10: 100,
    hand,
    boards: boards ?? [
      { boardId: `${id}-board`, expression: 'x^2', domain: 'poly', isActive: true, destroyed: false },
    ],
    discardGraveyard: [] as TestCard[],
  };
}

type TestPlayer = ReturnType<typeof player>;

function state(players: TestPlayer[]): CommandState {
  const byId = Object.fromEntries(players.map((entry) => [entry.sessionId, entry]));
  return {
    phase: 'play',
    turnIndex: 2,
    players: {
      ...byId,
      get(id: string) { return byId[id]; },
      *values() { yield* players; },
    },
  };
}

async function run(p1: TestPlayer, term: string) {
  const command = new AddTermCommand() as GameCommand<{ playerId: string; cardId: string; boardId: string; term: string }>;
  command.state = state([p1, player('p2')]);
  return Promise.resolve(command.execute({
    playerId: 'p1', cardId: 'c1', boardId: 'p1-board', term,
  }));
}

describe('AddTermCommand domain re-validation (§6.1 / §5.2)', () => {
  it('rejects catalog t on a legal polynomial — board and card untouched', async () => {
    const p1 = player('p1');
    const result = await run(p1, 't');
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/unofficial variable t/);
    expect(p1.boards[0]!.expression).toBe('x^2');
    expect(p1.hand.map((card) => card.id)).toEqual(['c1']);
    expect(p1.discardGraveyard).toEqual([]);
  });

  it('still appends official x on a legal polynomial', async () => {
    const p1 = player('p1');
    await expect(run(p1, 'x')).resolves.toEqual({ ok: true });
    expect(p1.boards[0]!.expression).toBe('(x^2) + (x)');
    expect(p1.hand).toEqual([]);
    expect(p1.discardGraveyard.map((card) => card.id)).toEqual(['c1']);
  });

  it('still appends historic official y on a legal polynomial', async () => {
    const p1 = player('p1');
    await expect(run(p1, 'y')).resolves.toEqual({ ok: true });
    expect(p1.boards[0]!.expression).toBe('(x^2) + (y)');
  });

  it('still appends t when the target board already contains t', async () => {
    const p1 = player('p1', [{
      boardId: 'p1-board', expression: 'x^2 + t', domain: 'poly', isActive: true, destroyed: false,
    }]);
    await expect(run(p1, 't')).resolves.toEqual({ ok: true });
    expect(p1.boards[0]!.expression).toBe('(x^2 + t) + (t)');
  });

  it('accepts a chosen term that stays inside the poly caps (gameplay-flow x^2 + 2*x)', async () => {
    const p1 = player('p1');
    await expect(run(p1, '2*x')).resolves.toEqual({ ok: true });
    expect(p1.boards[0]!.expression).toBe('(x^2) + (2*x)');
  });

  it('rejects a degree-6 add-on after a legal degree-5 build — board and card untouched', async () => {
    const p1 = player('p1', [{
      boardId: 'p1-board', expression: 'x^5', domain: 'poly', isActive: true, destroyed: false,
    }]);
    const result = await run(p1, 'x^6');
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/degree 6 exceeds max 5/);
    expect(p1.boards[0]!.expression).toBe('x^5');
    expect(p1.hand.map((card) => card.id)).toEqual(['c1']);
    expect(p1.discardGraveyard).toEqual([]);
  });

  it('rejects combining like terms past the coefficient cap (5x + x)', async () => {
    const p1 = player('p1', [{
      boardId: 'p1-board', expression: '5*x', domain: 'poly', isActive: true, destroyed: false,
    }]);
    const result = await run(p1, 'x');
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/coefficient 6 is outside/);
    expect(p1.boards[0]!.expression).toBe('5*x');
    expect(p1.hand.map((card) => card.id)).toEqual(['c1']);
  });

  it('rejects a seventh top-level trig summand after a legal six-term build', async () => {
    const p1 = player('p1', [{
      boardId: 'p1-board',
      expression: 'sin(x)+sin(y)+sin(z)+cos(x)+cos(y)+cos(z)',
      domain: 'trig',
      isActive: true,
      destroyed: false,
    }]);
    const result = await run(p1, 'tan(x)');
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/too many terms/);
    expect(p1.boards[0]!.expression).toBe('sin(x)+sin(y)+sin(z)+cos(x)+cos(y)+cos(z)');
    expect(p1.hand.map((card) => card.id)).toEqual(['c1']);
  });

  it('plants a domain-legal official term onto a wiped (empty) board', async () => {
    const p1 = player('p1', [{
      boardId: 'p1-board', expression: '', domain: 'poly', isActive: true, destroyed: false,
    }]);
    await expect(run(p1, 'x')).resolves.toEqual({ ok: true });
    expect(p1.boards[0]!.expression).toBe('x');
  });

  it('rejects planting unofficial t onto a wiped (empty) board — board and card untouched', async () => {
    const p1 = player('p1', [{
      boardId: 'p1-board', expression: '', domain: 'poly', isActive: true, destroyed: false,
    }]);
    const result = await run(p1, 't');
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/unofficial variable t/);
    expect(p1.boards[0]!.expression).toBe('');
    expect(p1.hand.map((card) => card.id)).toEqual(['c1']);
    expect(p1.discardGraveyard).toEqual([]);
  });

  it('accepts a chosen trig term that stays under the six-term cap', async () => {
    const p1 = player('p1', [{
      boardId: 'p1-board', expression: 'sin(x)', domain: 'trig', isActive: true, destroyed: false,
    }]);
    await expect(run(p1, 'cos(y)')).resolves.toEqual({ ok: true });
    expect(p1.boards[0]!.expression).toBe('(sin(x)) + (cos(y))');
  });

  it('rejects adding a seventh trig function onto a six-factor product', async () => {
    const expr = 'sin(x)*sin(y)*sin(z)*cos(x)*cos(y)*cos(z)';
    const p1 = player('p1', [{
      boardId: 'p1-board', expression: expr, domain: 'trig', isActive: true, destroyed: false,
    }]);
    const result = await run(p1, 'tan(x)');
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/too many terms/);
    expect(p1.boards[0]!.expression).toBe(expr);
    expect(p1.hand.map((card) => card.id)).toEqual(['c1']);
  });

  it('rejects adding an eleventh exp/log factor onto a ten-factor product', async () => {
    const expr = 'ln(x)*ln(y)*ln(z)*ln(a)*ln(b)*ln(c)*ln(d)*ln(f)*ln(g)*ln(h)';
    const p1 = player('p1', [{
      boardId: 'p1-board', expression: expr, domain: 'exp', isActive: true, destroyed: false,
    }]);
    const result = await run(p1, 'ln(x)');
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/too many terms/);
    expect(p1.boards[0]!.expression).toBe(expr);
    expect(p1.hand.map((card) => card.id)).toEqual(['c1']);
  });

  it('rejects an unparseable term without spending the card', async () => {
    const p1 = player('p1');
    const result = await run(p1, 'x +');
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/./) });
    expect(p1.boards[0]!.expression).toBe('x^2');
    expect(p1.hand.map((card) => card.id)).toEqual(['c1']);
  });
});

describe('play_card Add Term routing', () => {
  function firstBoard(game: NerdiClashGame): FunctionBoardSchema {
    const board = game.getPlayer('p1')?.boards[0];
    if (!board) throw new Error('missing board');
    return board;
  }

  function room(): NerdiClashGame {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'Player One');
    game.addPlayer('p2', 'Player Two');
    pinMainBoards(game, 'poly');
    game.state.phase = Phase.play;
    game.state.currentTurnPlayerId = 'p1';
    firstBoard(game).expression = 'x^2';
    return game;
  }

  it('honors a play_card term pick that stays legal', async () => {
    const game = room();
    giveCard(game, 'p1', 'fcc-add-term-001');
    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-add-term-001',
      target: { kind: 'none' },
      term: '2*x',
    }));
    expect(result).toEqual({ ok: true });
    expect(firstBoard(game).expression).toBe('(x^2) + (2*x)');
  });

  it('falls back to catalog x when play_card omits term', async () => {
    const game = room();
    giveCard(game, 'p1', 'fcc-add-term-001');
    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-add-term-001',
      target: { kind: 'none' },
    }));
    expect(result).toEqual({ ok: true });
    expect(firstBoard(game).expression).toBe('(x^2) + (x)');
  });

  it('rejects a play_card term that would break the poly caps', async () => {
    const game = room();
    firstBoard(game).expression = '5*x';
    giveCard(game, 'p1', 'fcc-add-term-001');
    const result = await Promise.resolve(game.dispatchIntent('p1', 'play_card', {
      cardId: 'fcc-add-term-001',
      target: { kind: 'none' },
      term: 'x',
    }));
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/coefficient 6 is outside/);
    expect(firstBoard(game).expression).toBe('5*x');
    expect([...game.getPlayer('p1')!.hand].some((card) => card?.id === 'fcc-add-term-001')).toBe(true);
  });
});
