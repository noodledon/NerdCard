import type { BaseDomain } from '../../shared/types.js';
import type { NerdiClashGame } from '../../rooms/NerdiClashGame.js';

/** Tests that submit polynomial expressions pin the opening board. */
export function pinMainBoards(game: NerdiClashGame, domain: BaseDomain = 'poly'): void {
  for (const player of game.state.players.values()) {
    const board = player.boards[0];
    if (board) board.domain = domain;
  }
}
