import { describe, expect, it } from 'vitest';
import { loadCatalog } from '../../data/load-catalog.js';
import {
  SETUP_BASE_DOMAINS,
  SETUP_CATALOG_NUMBER_IDS,
  SETUP_EXTRA_NUMBERS,
  SETUP_STARTER_COUNT,
  SETUP_VARIABLE_LABELS,
  consumeVariableBudget,
  dealOpening,
  openingCardName,
  pickOpeningDomain,
  releaseVariableBudget,
} from '../../logic/setup.js';
import { MODE_PROFILES } from '../../logic/modes.js';
import { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { PlayerSchema } from '../../state/schema.js';
import { pinMainBoards } from '../helpers/pin-opening.js';

function sequentialRng(values: number[]): () => number {
  let i = 0;
  return () => {
    const value = values[i] ?? 0;
    i += 1;
    return value;
  };
}

describe('official match setup', () => {
  it('picks only the three rulebook base domains', () => {
    expect(SETUP_BASE_DOMAINS).toEqual(['rational', 'trig', 'exp']);
    expect(pickOpeningDomain(() => 0)).toBe('rational');
    expect(pickOpeningDomain(() => 0.5)).toBe('trig');
    expect(pickOpeningDomain(() => 0.99)).toBe('exp');
  });

  it('does not always open a polynomial board', () => {
    const seen = new Set<string>();
    for (const seed of [0, 0.4, 0.8]) {
      const game = new NerdiClashGame('nerdiclash', () => seed);
      const player = game.addPlayer('p1', 'A');
      seen.add(player.boards[0]!.domain);
    }
    expect(seen.has('poly')).toBe(false);
    expect(seen.size).toBeGreaterThan(1);
  });

  it('deals five unique FCC/Action starters, not the 30-card catalog', () => {
    const player = new PlayerSchema();
    player.sessionId = 'p1';
    dealOpening({
      player,
      catalog: loadCatalog(),
      rng: sequentialRng([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.15, 0.25]),
    });
    const handIds = [...player.hand].map((card) => card!.id);
    expect(new Set(handIds).size).toBe(handIds.length);
    expect(player.hand.length).toBe(SETUP_CATALOG_NUMBER_IDS.length + SETUP_EXTRA_NUMBERS.length + SETUP_STARTER_COUNT);
    expect(player.handCount).toBe(player.hand.length);
    expect(player.hand.length).toBeLessThan(30);
    const starters = [...player.hand].filter(
      (card) => card && card.subtype !== 'Prime' && card.subtype !== 'Irrational',
    );
    expect(starters).toHaveLength(SETUP_STARTER_COUNT);
    expect(starters.every((card) => card!.subtype !== 'Anchor')).toBe(true);
    expect([...player.hand].some((card) => card?.subtype === 'Anchor')).toBe(false);
    expect([...player.deckNumber].every((card) => card?.subtype === 'Anchor')).toBe(true);
    expect(player.deckNumber.length).toBe(5);
    expect(player.deckFCC.length + player.deckAction.length).toBe(29 - SETUP_STARTER_COUNT);
  });

  it('allocates ten labeled variable cards and ten number cards', () => {
    const game = new NerdiClashGame('nerdiclash', () => 0);
    const player = game.addPlayer('p1', 'A');
    expect([...player.variableCards].map((card) => card?.expressionPayload)).toEqual([...SETUP_VARIABLE_LABELS]);
    expect(player.variableUsagesLeft).toBe(10);
    expect(player.baseFunctionUnlocked).toBe(true);
    const numberIds = [...player.hand]
      .filter((card) => card?.subtype === 'Prime' || card?.subtype === 'Irrational')
      .map((card) => card!.id)
      .sort();
    expect(numberIds).toEqual(
      [...SETUP_CATALOG_NUMBER_IDS, ...SETUP_EXTRA_NUMBERS.map((card) => card.id)].sort(),
    );
    expect(openingCardName('num-irrational-sqrt2')).toBe('√2');
  });

  it('spends and releases the variable budget', () => {
    const game = new NerdiClashGame('nerdiclash', () => 0);
    const player = game.addPlayer('p1', 'A');
    expect(consumeVariableBudget(player, ['x', 'y']).ok).toBe(true);
    expect(player.variableUsagesLeft).toBe(8);
    expect(player.hasUsedVariableThisConstruction).toBe(true);
    releaseVariableBudget(player);
    expect(consumeVariableBudget(player, ['x1']).ok).toBe(true);
    expect([...player.variableCards].find((card) => card?.expressionPayload === 'x1')?.isFlipped).toBe(true);
    expect(consumeVariableBudget(player, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']).ok).toBe(true);
    expect(consumeVariableBudget(player, ['z']).ok).toBe(false);
    releaseVariableBudget(player);
    expect(player.variableUsagesLeft).toBe(10);
    expect([...player.variableCards].every((card) => card?.isFlipped === false)).toBe(true);
  });

  it('hides variable cards from the opponent snapshot', () => {
    const game = new NerdiClashGame();
    game.addPlayer('p1', 'A');
    game.addPlayer('p2', 'B');
    const own = game.getStateSnapshotForPlayer('p1').players as Record<string, { variableCards?: unknown; hand?: unknown }>;
    expect(own.p1?.variableCards).toBeDefined();
    expect(own.p1?.hand).toBeDefined();
    expect(own.p2?.variableCards).toBeUndefined();
    expect(own.p2?.hand).toBeUndefined();
  });

  it('lets tests pin a polynomial board without changing production deal', () => {
    const game = new NerdiClashGame('nerdiclash', () => 0.99);
    game.addPlayer('p1', 'A');
    expect(game.getPlayer('p1')?.boards[0]?.domain).toBe('exp');
    pinMainBoards(game, 'poly');
    expect(game.getPlayer('p1')?.boards[0]?.domain).toBe('poly');
  });

  it('lets a test keep the dealt domain through startGame', () => {
    const game = new NerdiClashGame('nerdiclash', () => 0.99);
    game.addPlayer('p1', 'A');
    game.addPlayer('p2', 'B');
    (game as NerdiClashGame & { keepOpeningDomain?: boolean }).keepOpeningDomain = true;
    game.startGame();
    expect(game.getPlayer('p1')?.boards[0]?.domain).toBe('exp');
    expect(game.getPlayer('p2')?.boards[0]?.domain).toBe('exp');
  });

  it('shares the same opening counts across mode profiles', () => {
    for (const profile of Object.values(MODE_PROFILES)) {
      expect(profile.setup.starterCount).toBe(5);
      expect(profile.setup.baseDomains).toEqual([...SETUP_BASE_DOMAINS]);
    }
  });
});
