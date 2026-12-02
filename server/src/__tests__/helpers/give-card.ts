import { getCardById } from '../../data/load-catalog.js';
import { addToHand, catalogCardToSchema } from '../../state/schema.js';
import type { NerdiClashGame } from '../../rooms/NerdiClashGame.js';

/** Put a catalog card in hand without duplicating an opening-deal copy. */
export function giveCard(game: NerdiClashGame, playerId: string, cardId: string): void {
  const player = game.getPlayer(playerId);
  if (!player) throw new Error(`missing player ${playerId}`);
  for (const pile of [player.deckFCC, player.deckNumber, player.deckAction]) {
    const index = [...pile].findIndex((card) => card?.id === cardId);
    if (index >= 0) {
      const card = pile.splice(index, 1)[0];
      if (card) addToHand(player, card);
      return;
    }
  }
  addToHand(player, catalogCardToSchema(getCardById(cardId)));
}

/** Test fixture: after construction, eval tests still need an Anchor in hand. */
export function seatEvalAnchors(game: NerdiClashGame): void {
  for (const sessionId of game.state.players.keys()) {
    giveCard(game, sessionId, 'vvc-1');
    giveCard(game, sessionId, 'vvc-3');
    giveCard(game, sessionId, 'vvc-4');
  }
}
