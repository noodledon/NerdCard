import { describe, it, expect } from 'vitest';
import { Deck, seededRng } from '../../logic/deck.js';
import type { CardData } from '../../logic/types.js';

function makeCards(n: number): CardData[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `c${i}`,
    deckType: 'action',
    cardType: 'offensive',
    domain: 'rational',
  }));
}

describe('Deck', () => {
  it('initializes with given cards', () => {
    const deck = new Deck('fcc', makeCards(2));
    expect(deck.size()).toBe(2);
  });

  it('draws cards from the top', () => {
    const cards = makeCards(2);
    const deck = new Deck('fcc', cards);
    expect(deck.draw()?.id).toBe('c0');
    expect(deck.size()).toBe(1);
    expect(deck.draw()?.id).toBe('c1');
    expect(deck.draw()).toBeNull();
    expect(deck.size()).toBe(0);
  });

  it('drawN draws up to n cards', () => {
    const deck = new Deck('fcc', makeCards(3));
    const drawn = deck.drawN(2);
    expect(drawn).toHaveLength(2);
    expect(drawn[0].id).toBe('c0');
    expect(drawn[1].id).toBe('c1');
    expect(deck.size()).toBe(1);
  });

  it('draw on empty returns null (does not throw)', () => {
    const deck = new Deck('fcc', []);
    expect(deck.draw()).toBeNull();
    expect(deck.drawN(3)).toEqual([]);
  });

  it('peeks at top card without removing', () => {
    const deck = new Deck('fcc', makeCards(2));
    expect(deck.peek()?.id).toBe('c0');
    expect(deck.size()).toBe(2);
  });

  it('toArray returns a copy', () => {
    const cards = makeCards(2);
    const deck = new Deck('fcc', cards);
    const arr = deck.toArray();
    expect(arr).toEqual(cards);
    arr.push(makeCards(1)[0]);
    expect(deck.size()).toBe(2);
  });
});

describe('seededRng', () => {
  it('produces a deterministic sequence for the same seed', () => {
    const a = seededRng('seed-XYZ-123');
    const b = seededRng('seed-XYZ-123');
    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());
    expect(seqA).toEqual(seqB);
  });

  it('produces different sequences for different seeds', () => {
    const a = seededRng('seed-A');
    const b = seededRng('seed-B');
    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());
    expect(seqA).not.toEqual(seqB);
  });

  it('returns values in [0, 1)', () => {
    const r = seededRng('range');
    for (let i = 0; i < 100; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('Deck.shuffle', () => {
  it('reproduces byte-identical order for the same seed', () => {
    const a = new Deck('action', makeCards(20), seededRng('seed-XYZ-123'));
    const b = new Deck('action', makeCards(20), seededRng('seed-XYZ-123'));
    a.shuffle('seed-XYZ-123');
    b.shuffle('seed-XYZ-123');
    expect(JSON.stringify(a.toArray())).toBe(JSON.stringify(b.toArray()));
  });

  it('is a valid permutation of the same multiset', () => {
    const original = makeCards(20);
    const deck = new Deck('action', original, seededRng('seed-XYZ-123'));
    deck.shuffle('seed-XYZ-123');
    const sortedShuffled = [...deck.toArray()].sort((x, y) => x.id.localeCompare(y.id));
    const sortedOriginal = [...original].sort((x, y) => x.id.localeCompare(y.id));
    expect(JSON.stringify(sortedShuffled)).toBe(JSON.stringify(sortedOriginal));
  });

  it('diverges for different seeds', () => {
    const a = new Deck('action', makeCards(20), seededRng('seed-A'));
    const b = new Deck('action', makeCards(20), seededRng('seed-B'));
    a.shuffle('seed-A');
    b.shuffle('seed-B');
    expect(JSON.stringify(a.toArray())).not.toBe(JSON.stringify(b.toArray()));
  });

  it('pins the exact shuffle order for a fixed seed (golden)', () => {
    const deck = new Deck('action', makeCards(10), seededRng('ignored-constructor-rng'));
    deck.shuffle('golden-seed-v1');
    expect(deck.toArray().map((c) => c.id)).toEqual([
      'c6', 'c4', 'c9', 'c1', 'c2', 'c8', 'c5', 'c0', 'c7', 'c3',
    ]);
  });

  it('pins the seededRng sequence head for a fixed seed (golden)', () => {
    const r = seededRng('golden-seed-v1');
    expect([r(), r(), r()]).toEqual([
      0.3117956283967942, 0.7912339938338846, 0.0666029374115169,
    ]);
  });

  it('shuffle() without a seed shuffles with the constructor rng (no throw)', () => {
    const deck = new Deck('action', makeCards(5), seededRng('ctor'));
    expect(() => deck.shuffle()).not.toThrow();
    expect(deck.size()).toBe(5);
  });

  it('calls rng exactly cards.length - 1 times per shuffle', () => {
    let calls = 0;
    const counting = () => {
      calls += 1;
      return 0.4;
    };
    const deck = new Deck('action', makeCards(10), counting);
    deck.shuffle();
    expect(calls).toBe(9);
  });

  it('peek on an empty deck returns null', () => {
    expect(new Deck('fcc', []).peek()).toBeNull();
  });
});

describe('drawFromDeck (graveyard reshuffle)', () => {
  const acard = (id: string): CardData => ({ id, deckType: 'fcc', cardType: 'add_term', domain: 'poly' });

  it('returns DECK_EMPTY when pile and graveyard are both empty', async () => {
    const { drawFromDeck } = await import('../../logic/deck.js');
    expect(drawFromDeck([], [])).toEqual({ ok: false, code: 'DECK_EMPTY' });
  });

  it('reshuffles only accepted graveyard cards into the pile', async () => {
    const { drawFromDeck } = await import('../../logic/deck.js');
    const deck: CardData[] = [];
    const graveyard: CardData[] = [acard('g1'), { ...acard('x'), deckType: 'action' }, acard('g2')];
    const result = drawFromDeck(deck, graveyard, () => 0.9, (c) => c.deckType === 'fcc');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.card.id).toMatch(/^g/);
    // rejected card rotated back to the graveyard, not dropped
    expect(graveyard.map((c) => c.id)).toEqual(['x']);
    expect(deck).toHaveLength(1);
  });

  it('returns DECK_EMPTY when the graveyard holds only rejected cards', async () => {
    const { drawFromDeck } = await import('../../logic/deck.js');
    const deck: CardData[] = [];
    const graveyard: CardData[] = [{ ...acard('a'), deckType: 'action' }, { ...acard('b'), deckType: 'number' }];
    const result = drawFromDeck(deck, graveyard, () => 0.5, (c) => c.deckType === 'fcc');
    expect(result).toEqual({ ok: false, code: 'DECK_EMPTY' });
    expect(graveyard).toHaveLength(2);
  });

  it('an out-of-range rng result cannot corrupt the pile (guard stays)', async () => {
    const { drawFromDeck } = await import('../../logic/deck.js');
    const deck: CardData[] = [];
    const graveyard: CardData[] = [acard('g1'), acard('g2'), acard('g3')];
    // rng() >= 1.0 makes floor(rng() * (index + 1)) index out of bounds —
    // the undefined-guard must skip the swap instead of writing undefined in.
    const result = drawFromDeck(deck, graveyard, () => 1, () => true);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.card).toBeDefined();
    expect(deck).toHaveLength(2);
    expect(deck.every((c) => c !== undefined && typeof c.id === 'string')).toBe(true);
  });

  it('reshuffle order responds to the injected rng', async () => {
    const { drawFromDeck } = await import('../../logic/deck.js');
    const mk = () => ({ deck: [] as CardData[], graveyard: [acard('g1'), acard('g2'), acard('g3')] });
    const a = mk();
    const b = mk();
    // 0.9 -> swapIndex = index (self-swaps, graveyard order preserved, pop = last)
    drawFromDeck(a.deck, a.graveyard, () => 0.9, () => true);
    // 0.0 -> swapIndex = 0 always (rotates, pop differs)
    drawFromDeck(b.deck, b.graveyard, () => 0, () => true);
    const remA = a.deck.map((c) => c.id);
    const remB = b.deck.map((c) => c.id);
    expect(remA).not.toEqual(remB);
  });
});
