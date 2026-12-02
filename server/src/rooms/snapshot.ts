import { catalogCardName } from '../data/load-catalog.js';
import { openingCardName } from '../logic/setup.js';
import { Phase } from '../logic/fsm.js';
import type { GameRoomState, PlayerSchema } from '../state/schema.js';

/**
 * Viewer snapshots. Privacy rules live only in `buildStateSnapshotForPlayer`:
 * an opponent entry loses hand, decks, trapCardId, evalLegal, and
 * drawsRemaining. Graveyard stays — it is a public discard.
 */

function isEvalLegalFor(state: GameRoomState, player: PlayerSchema): boolean {
  if (state.phase !== Phase.play || state.currentTurnPlayerId !== player.sessionId) {
    return false;
  }
  const hasLiveBoard = [...player.boards].some(
    (board) => board !== undefined && board.isActive !== false
      && (board as { destroyed?: boolean }).destroyed !== true,
  );
  if (!hasLiveBoard) return false;
  const hand = [...player.hand];
  return hand.some((card) => card?.subtype === 'Anchor')
    && hand.some((card) => card?.subtype === 'Eval');
}

/**
 * Wave-10 T6 client-truth flag: cards still drawable on this player's draw
 * step. The draw phase ends on the first accepted batch (finalizeDraw →
 * play), so the quota is the full 2 while the step is open, 0 otherwise.
 */
function drawsRemainingFor(state: GameRoomState, player: PlayerSchema): number {
  return state.phase === Phase.draw && state.currentTurnPlayerId === player.sessionId ? 2 : 0;
}

function cardLabel(cardId: string, subtype: string): string {
  return catalogCardName(cardId) ?? openingCardName(cardId) ?? subtype;
}

export function buildStateSnapshot(state: GameRoomState): Record<string, unknown> {
  return {
    // Mode lives on state.config (schema); snapshots surface it flat since
    // config is not otherwise snapshotted.
    mode: state.config.mode,
    maxPlayers: state.config.maxPlayers,
    phase: state.phase,
    currentTurnPlayerId: state.currentTurnPlayerId,
    turnDeadline: state.turnDeadline,
    turnIndex: state.turnIndex,
    roundNumber: state.roundNumber,
    winner: state.winner,
    winReason: state.winReason,
    pendingAttackDamage10: state.pendingAttackDamage10,
    pendingAttackSourceId: state.pendingAttackSourceId,
    pendingAttackTargetId: state.pendingAttackTargetId,
    pendingTriggerId: state.pendingTriggerId,
    defenseResponseUsed: state.defenseResponseUsed,
    forceEvalRequested: state.forceEvalRequested,
    consecutive_no_eval_turns: state.consecutive_no_eval_turns,
    global_no_eval_turns: state.global_no_eval_turns,
    players: Object.fromEntries(
      [...state.players.entries()].map(([id, player]: [string, PlayerSchema]) => [
        id,
        {
          sessionId: player.sessionId,
          displayName: player.displayName,
          hp10: player.hp10,
          everGainedHP: player.everGainedHP,
          isConnected: player.isConnected,
          handCount: player.handCount,
          boardCount: player.boardCount,
          boards: [...player.boards].filter((b): b is NonNullable<typeof b> => b !== undefined).map((b) => ({
            boardId: b.boardId,
            expression: b.expression,
            domain: b.domain,
            dimension: b.dimension,
            isActive: b.isActive,
            isSingular: b.isSingular,
            compositionDepth: b.compositionDepth,
          })),
          deckFCC: [...player.deckFCC].filter((c): c is NonNullable<typeof c> => c !== undefined).map((c) => ({ id: c.id, name: c.subtype })),
          deckNumber: [...player.deckNumber].filter((c): c is NonNullable<typeof c> => c !== undefined).map((c) => ({ id: c.id, name: c.subtype })),
          deckAction: [...player.deckAction].filter((c): c is NonNullable<typeof c> => c !== undefined).map((c) => ({ id: c.id, name: c.subtype })),
          hand: [...player.hand].filter((c): c is NonNullable<typeof c> => c !== undefined).map((c) => ({
            id: c.id,
            // Display name joined from the catalog — CardSchema deliberately
            // has no name field (keeps the ≤64-field guard happy); unknown
            // ids fall back to the subtype so clients always get a label.
            name: cardLabel(c.id, c.subtype),
            cardType: c.cardType,
            subtype: c.subtype,
            numericValue: c.numericValue,
            value: c.value,
            expressionPayload: c.expressionPayload,
          })),
          variableCards: [...player.variableCards].filter((c): c is NonNullable<typeof c> => c !== undefined).map((c) => ({
            id: c.id,
            name: c.expressionPayload || c.subtype,
            subtype: c.subtype,
            expressionPayload: c.expressionPayload,
            spent: c.isFlipped,
          })),
          // Public discard pile — schema.ts: "both players see the
          // discard/graveyard". Every entry keeps the field (opponent
          // views included — getStateSnapshotForPlayer must NOT strip it).
          // Same catalog name join as hand entries.
          graveyard: [...player.discardGraveyard].filter((c): c is NonNullable<typeof c> => c !== undefined).map((c) => ({
            id: c.id,
            name: cardLabel(c.id, c.subtype),
            cardType: c.cardType,
            subtype: c.subtype,
          })),
          variableUsagesLeft: player.variableUsagesLeft,
          baseFunctionUnlocked: player.baseFunctionUnlocked,
          hasUsedVariableThisConstruction: player.hasUsedVariableThisConstruction,
          aggressiveActionUsedThisTurn: player.aggressiveActionUsedThisTurn,
          offensivePlayedThisTurn: player.offensivePlayedThisTurn,
          trapCardId: player.trapCardId,
          boundFactorNumberCardId: player.boundFactorNumberCardId,
          boundFactorSpellId: player.boundFactorSpellId,
          evaluatedThisTurn: player.evaluatedThisTurn,
          actionsUsedThisTurn: player.actionsUsedThisTurn,
          artifactTheoremActive: player.artifactTheoremActive,
          // Wave-10 T6 advisory flags — computed for every entry here and
          // stripped from opponent entries in getStateSnapshotForPlayer
          // (evalLegal encodes private hand contents).
          evalLegal: isEvalLegalFor(state, player),
          drawsRemaining: drawsRemainingFor(state, player),
          deckCounts: {
            fcc: player.deckFCC.length,
            number: player.deckNumber.length,
            action: player.deckAction.length,
          },
        },
      ]),
    ),
    // Live per-player pile sizes — the seeded state.deckCounts map is only
    // written at seat time, so derive the snapshot counts from the decks.
    deckCounts: Object.fromEntries([...state.players.values()].flatMap((p) => [
      [`${p.sessionId}_fcc`, p.deckFCC.length],
      [`${p.sessionId}_number`, p.deckNumber.length],
      [`${p.sessionId}_action`, p.deckAction.length],
    ])),
    variable_isolation_timers: Object.fromEntries(state.variable_isolation_timers.entries()),
  };
}

export function buildStateSnapshotForPlayer(state: GameRoomState, sessionId: string): Record<string, unknown> {
  const base = buildStateSnapshot(state);
  const players = base.players as Record<string, Record<string, unknown>>;
  for (const [id, playerData] of Object.entries(players)) {
    if (id !== sessionId) {
      // Hide private fields from opponents
      delete playerData.hand;
      delete playerData.variableCards;
      delete playerData.deckFCC;
      delete playerData.deckNumber;
      delete playerData.deckAction;
      // §16: trap content is hidden from non-owners — swap the exact card
      // id for a boolean so the UI can still show "trap armed".
      playerData.trapSet = typeof playerData.trapCardId === 'string' && playerData.trapCardId !== '';
      delete playerData.trapCardId;
      // Wave-10 T6: the advisory flags are viewer-scoped — evalLegal reveals
      // whether the holder has Anchor+Eval cards in hand, so an opponent's
      // copy must not carry it (§16 privacy). Flags derive only from the
      // viewer's own visible state.
      delete playerData.evalLegal;
      delete playerData.drawsRemaining;
    }
  }
  return base;
}
