// Draw-from-pile with graveyard recycle. Production draw uses this helper
// (DrawCommand); live piles live on PlayerSchema, not a parallel Deck class.

export interface MutableDeckZone<Card> {
  length: number;
  push(card: Card): number;
  pop(): Card | undefined;
  shift(): Card | undefined;
  [index: number]: Card | undefined;
}

export type DrawFromDeckResult<Card> =
  | { ok: true; card: Card }
  | { ok: false; code: 'DECK_EMPTY' };

/**
 * Draw with deterministic injectable reshuffling when the draw pile is empty.
 * Draws come off the END (pop). Only graveyard cards that `accepts` allows
 * are reshuffled into this pile — the graveyard is shared, so other decks'
 * cards (and Anchors) must not contaminate it. Rejected cards rotate to the
 * back of the graveyard.
 */
export function drawFromDeck<Card>(
  deck: MutableDeckZone<Card>,
  graveyard: MutableDeckZone<Card>,
  rng: () => number = Math.random,
  accepts: (card: Card) => boolean = () => true,
): DrawFromDeckResult<Card> {
  if (deck.length === 0) {
    if (graveyard.length === 0) return { ok: false, code: 'DECK_EMPTY' };
    const candidates = graveyard.length;
    for (let count = 0; count < candidates; count += 1) {
      const card = graveyard.shift();
      if (card === undefined) break;
      if (accepts(card)) deck.push(card);
      else graveyard.push(card);
    }
    if (deck.length === 0) return { ok: false, code: 'DECK_EMPTY' };
    for (let index = deck.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(rng() * (index + 1));
      const current = deck[index];
      const swap = deck[swapIndex];
      if (current === undefined || swap === undefined) continue;
      deck[index] = swap;
      deck[swapIndex] = current;
    }
  }
  const card = deck.pop();
  return card === undefined ? { ok: false, code: 'DECK_EMPTY' } : { ok: true, card };
}
