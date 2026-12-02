import { describe, it, expect } from 'vitest';
import { drawFromDeck } from '../../logic/deck.js';
import type { CardData } from '../../logic/types.js';

const acard = (id: string): CardData => ({
  id,
  deckType: 'fcc',
  cardType: 'add_term',
  domain: 'poly',
});

describe('drawFromDeck (graveyard reshuffle)', () => {
  it('returns DECK_EMPTY when pile and graveyard are both empty', () => {
    expect(drawFromDeck([], [])).toEqual({ ok: false, code: 'DECK_EMPTY' });
  });

  it('reshuffles the graveyard before drawing from an empty deck', () => {
    const deck: number[] = [];
    const graveyard = [1, 2, 3];
    const result = drawFromDeck(deck, graveyard, () => 0.5);
    expect(result.ok).toBe(true);
    expect(deck).toHaveLength(2);
    expect(graveyard).toHaveLength(0);
  });

  it('reshuffles only accepted graveyard cards into the pile', () => {
    const deck: CardData[] = [];
    const graveyard: CardData[] = [acard('g1'), { ...acard('x'), deckType: 'action' }, acard('g2')];
    const result = drawFromDeck(deck, graveyard, () => 0.9, (c) => c.deckType === 'fcc');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.card.id).toMatch(/^g/);
    expect(graveyard.map((c) => c.id)).toEqual(['x']);
    expect(deck).toHaveLength(1);
  });

  it('reshuffles only cards the accepts predicate allows (numeric)', () => {
    const deck: number[] = [];
    const graveyard = [1, 2, 3, 4];
    const result = drawFromDeck(deck, graveyard, () => 0.5, (card) => card % 2 === 0);
    expect(result.ok).toBe(true);
    expect(deck).toHaveLength(1);
    expect(graveyard).toEqual([1, 3]);
  });

  it('returns DECK_EMPTY when the graveyard holds only rejected cards', () => {
    const deck: CardData[] = [];
    const graveyard: CardData[] = [
      { ...acard('a'), deckType: 'action' },
      { ...acard('b'), deckType: 'number' },
    ];
    const result = drawFromDeck(deck, graveyard, () => 0.5, (c) => c.deckType === 'fcc');
    expect(result).toEqual({ ok: false, code: 'DECK_EMPTY' });
    expect(graveyard).toHaveLength(2);
  });

  it('reports DECK_EMPTY when the graveyard holds no acceptable cards (numeric)', () => {
    const deck: number[] = [];
    const graveyard = [1, 3, 5];
    const result = drawFromDeck(deck, graveyard, Math.random, (card) => card % 2 === 0);
    expect(result).toEqual({ ok: false, code: 'DECK_EMPTY' });
    expect(deck).toEqual([]);
    expect(graveyard).toEqual([1, 3, 5]);
  });

  it('an out-of-range rng result cannot corrupt the pile (guard stays)', () => {
    const deck: CardData[] = [];
    const graveyard: CardData[] = [acard('g1'), acard('g2'), acard('g3')];
    const result = drawFromDeck(deck, graveyard, () => 1, () => true);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.card).toBeDefined();
    expect(deck).toHaveLength(2);
    expect(deck.every((c) => c !== undefined && typeof c.id === 'string')).toBe(true);
  });

  it('reshuffle order responds to the injected rng', () => {
    const mk = () => ({ deck: [] as CardData[], graveyard: [acard('g1'), acard('g2'), acard('g3')] });
    const a = mk();
    const b = mk();
    drawFromDeck(a.deck, a.graveyard, () => 0.9, () => true);
    drawFromDeck(b.deck, b.graveyard, () => 0, () => true);
    expect(a.deck.map((c) => c.id)).not.toEqual(b.deck.map((c) => c.id));
  });
});
