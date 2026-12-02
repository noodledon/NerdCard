// Deterministic engine under test (wave-20): the 'auto' default would
// silently prefer a live SymPy service on :2569 and flip every
// stub-expectation test. Pin 'off' unless the runner explicitly asked for
// SymPy — scripts/test-with-sympy.sh sets USE_SYMPY=true, which ??= keeps.
process.env.USE_SYMPY ??= 'off';

// Existing tests submit polynomial openings (`x^2`, `x+y`). Official deal
// randomizes rational/trig/exp, so pin the main board after startGame unless
// a test opts out with `game.keepOpeningDomain = true`.
import { NerdiClashGame } from './src/rooms/NerdiClashGame.js';
import { pinMainBoards } from './src/__tests__/helpers/pin-opening.js';
import { seatEvalAnchors } from './src/__tests__/helpers/give-card.js';

const originalStartGame = NerdiClashGame.prototype.startGame;
NerdiClashGame.prototype.startGame = function startGameForTests(this: NerdiClashGame): void {
  originalStartGame.call(this);
  if ((this as NerdiClashGame & { keepOpeningDomain?: boolean }).keepOpeningDomain) return;
  pinMainBoards(this, 'poly');
  seatEvalAnchors(this);
};
