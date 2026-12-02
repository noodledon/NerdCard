import { describe, expect, it, beforeEach } from 'vitest';
import http from 'http';
import { JsonBridgeServer } from '../../json-bridge.js';
import { MatchStore } from '../../persistence/match-store.js';
import { ErrorCode } from '../../shared/ErrorCode.js';
import type { NerdiClashGame } from '../../rooms/NerdiClashGame.js';
import { FunctionBoardSchema, addToHand } from '../../state/schema.js';
import { getCardById } from '../../data/load-catalog.js';
import type { BridgeMessage, SnapshotState, MessagePred } from './harness.js';
import { installBridgeHarness, BridgeClient, ofType, isSnapshot, isResponse, snapshotPhase, snapshotState, connect, joinRoom, joinRoomWithRetry, joinTwoPlayers, bridgeRef, clients } from './harness.js';

/**
 * Wire backfill for eval, stalling, traps, game_over, and match stats.
 * Shared socket setup: `installBridgeHarness` in ./harness.ts.
 */

installBridgeHarness();

describe('JsonBridgeServer', () => {

  /**
   * Wave-12 T3: wire-level backfill for the paths that only the gitignored
   * `server/*probe*.mjs` drivers ever exercised — eval success, the §8.5
   * stalling showdown broadcast, an armed trap countering force_eval, and the
   * dedicated `game_over` frame. Determinism comes from reaching bridge
   * internals via `slot()` on the default room (same peek the serialization
   * test uses): cards are moved out of the shuffled decks into hands and FSM
   * counters/deadlines are set on `phaseController.fsm.state` (the mirror the
   * schema reads), never on the schema copy.
   */
  describe('probe-parity gameplay', () => {
    const gameEvent = (event: string): MessagePred =>
      (msg) => msg.type === 'game_event' && msg.event === event;

    const snapshotTurn = (phase: string, playerId: string): MessagePred =>
      (msg) => isSnapshot(msg)
        && snapshotState(msg).phase === phase
        && snapshotState(msg).currentTurnPlayerId === playerId;

    function liveGame(): NerdiClashGame {
      const game = bridgeRef.bridge.slot()?.game;
      if (!game) throw new Error('default room has no live game');
      return game;
    }

    /** Move a catalog card out of the player's decks into their hand. */
    function seedHand(game: NerdiClashGame, sessionId: string, cardId: string): void {
      const player = game.getPlayer(sessionId);
      if (!player) throw new Error(`missing player ${sessionId}`);
      if ([...player.hand].some((card) => card?.id === cardId)) return;
      for (const pile of [player.deckFCC, player.deckNumber, player.deckAction]) {
        const index = [...pile].findIndex((card) => card?.id === cardId);
        if (index >= 0) {
          const card = pile.splice(index, 1)[0];
          if (card) addToHand(player, card);
          return;
        }
      }
      throw new Error(`card ${cardId} not in ${sessionId}'s decks`);
    }

    /** A second live board so a failed showdown nomination can't end the game. */
    function addLiveBoard(game: NerdiClashGame, sessionId: string, expression: string): void {
      const player = game.getPlayer(sessionId);
      if (!player) throw new Error(`missing player ${sessionId}`);
      const board = new FunctionBoardSchema();
      board.boardId = `${sessionId}_board_extra`;
      board.ownerSessionId = sessionId;
      board.expression = expression;
      board.domain = 'poly';
      board.isActive = true;
      player.boards.push(board);
      player.boardCount = player.boards.length;
    }

    function setStalling(game: NerdiClashGame, consecutive: number, global: number): void {
      game.phaseController.fsm.state.consecutive_no_eval_turns = consecutive;
      game.phaseController.fsm.state.global_no_eval_turns = global;
    }

    /**
     * Join a pair and drive them through construction into the play phase.
     * The construction snapshot already names the first turn owner, so each
     * side's expression is chosen by seat: `exprTurn` always lands on the
     * player who holds turn 1.
     */
    async function driveToPlay(
      exprTurn: string,
      exprOff: string,
      names: [string?, string?] = [],
      extras: [Record<string, unknown>, Record<string, unknown>] = [{}, {}],
    ): Promise<{
      turnClient: BridgeClient; offClient: BridgeClient; turnId: string; offId: string; offTok: string;
    }> {
      const { c1, c2, sid1, sid2, tok1, tok2 } = await joinTwoPlayers(names, extras);
      const conSnap = await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');
      const conState = snapshotState(conSnap);
      const turnId = String(conState.currentTurnPlayerId);
      const players = conState.players ?? {};
      const exprFor = (sid: string): string => (sid === turnId ? exprTurn : exprOff);
      for (const [client, sid] of [[c1, sid1], [c2, sid2]] as const) {
        const boardId = players[sid]?.boards?.[0]?.boardId;
        expect(boardId).toBeTruthy();
        client.send({ type: 'build_function', boardId, expression: exprFor(sid) });
      }
      for (const client of [c1, c2]) {
        const built = await client.waitFor(isResponse, 3000, 'build_function response');
        expect(built).toMatchObject({ type: 'ack', intent: 'build_function' });
      }

      const turnClient = turnId === sid1 ? c1 : c2;
      const offClient = turnId === sid1 ? c2 : c1;
      const offId = turnId === sid1 ? sid2 : sid1;
      const offTok = turnId === sid1 ? tok2 : tok1;
      await drawToPlay(turnClient, turnId);
      return { turnClient, offClient, turnId, offId, offTok };
    }

    /** On `sid`'s draw phase, take the 2-FCC draw and wait for their play phase. */
    async function drawToPlay(client: BridgeClient, sid: string): Promise<void> {
      await client.waitFor(snapshotTurn('draw', sid), 3000, 'draw snapshot');
      client.send({ type: 'draw_cards', deckChoices: [{ deck: 'fcc', count: 2 }] });
      const draw = await client.waitFor(isResponse, 3000, 'draw_cards response');
      expect(draw).toMatchObject({ type: 'ack', intent: 'draw_cards' });
      await client.waitFor(snapshotTurn('play', sid), 3000, 'play snapshot');
    }

    async function endTurn(client: BridgeClient): Promise<void> {
      client.send({ type: 'end_turn' });
      const resp = await client.waitFor(isResponse, 3000, 'end_turn response');
      expect(resp).toMatchObject({ type: 'ack', intent: 'end_turn' });
    }

    function firstBoardId(state: SnapshotState, sid: string): string {
      const boardId = state.players?.[sid]?.boards?.[0]?.boardId;
      if (!boardId) throw new Error(`no board for ${sid}`);
      return boardId;
    }

    it('eval_function consumes VVC + Eval card, clears the board, and lands HP', async () => {
      // 'x*y + x' at vvc-1 (=2) → value 6, complexity 3 → hpGain10 = 10.
      // Multi-var boards keep the isolation timer and stalling showdown away.
      const { turnClient, offClient, turnId } = await driveToPlay('x*y + x', 'x + y');
      const game = liveGame();
      seedHand(game, turnId, 'act-eval-001');
      // Seed a nonzero counter so the eval's reset is observable on the wire.
      game.phaseController.fsm.state.consecutive_no_eval_turns = 2;

      const playSnap = await turnClient.waitForNext(isSnapshot, 3000, 'play snapshot');
      const boardId = firstBoardId(snapshotState(playSnap), turnId);
      turnClient.send({ type: 'eval_function', boardId, variableValueCardId: 'vvc-1' });
      const ack = await turnClient.waitFor(isResponse, 3000, 'eval_function response');
      expect(ack).toMatchObject({ type: 'ack', intent: 'eval_function' });

      for (const watcher of [turnClient, offClient]) {
        const event = await watcher.waitFor(gameEvent('eval_function'), 3000, 'eval_function event');
        expect(event.actorId).toBe(turnId);
        expect(event.details).toMatchObject({ vvcCardId: 'vvc-1', hpGain10: 10 });
      }

      const own = snapshotState(await turnClient.waitForNext(isSnapshot, 3000, 'post-eval snapshot'));
      const mine = own.players?.[turnId];
      expect(mine?.hp10).toBe(10);
      expect(mine?.everGainedHP).toBe(true);
      expect(mine?.boards?.[0]?.expression).toBe('');
      const handIds = (mine?.hand ?? []).map((card) => card.id);
      expect(handIds).not.toContain('vvc-1');
      expect(handIds).not.toContain('act-eval-001');
      // A successful eval is an eval turn — the counter reset mirrors out now.
      expect(own.consecutive_no_eval_turns).toBe(0);

      await endTurn(turnClient);
      const after = snapshotState(await turnClient.waitForNext(isSnapshot, 3000, 'post-turn snapshot'));
      expect(after.consecutive_no_eval_turns).toBe(0);
      expect(after.phase).toBe('draw');
    });

    it('broadcasts the §8.5 stalling force_eval to both clients on the 5th consecutive no-eval turn', async () => {
      // 'x^3' vs 'x' tie at the fixed vvc=1 → failed nomination: the staller's
      // main board is destroyed and hp10 halves; a spare board keeps the game
      // alive so the counter semantics stay observable after the showdown.
      const { turnClient, offClient, turnId, offId } = await driveToPlay('x^3', 'x');
      const game = liveGame();
      addLiveBoard(game, turnId, 'x+1');
      const nominator = game.getPlayer(turnId);
      const opponent = game.getPlayer(offId);
      if (!nominator || !opponent) throw new Error('players missing');
      nominator.hp10 = 100;
      opponent.hp10 = 100;
      setStalling(game, 4, 4);

      await endTurn(turnClient);

      for (const watcher of [turnClient, offClient]) {
        const event = await watcher.waitFor(gameEvent('force_eval'), 3000, 'stalling force_eval event');
        expect(event.actorId).toBe(turnId);
        expect(event.details).toMatchObject({ trigger: 'stalling', counter: 'consecutive' });
      }

      const after = snapshotState(await offClient.waitForNext(isSnapshot, 3000, 'post-showdown snapshot'));
      expect(after.consecutive_no_eval_turns).toBe(0);
      expect(after.global_no_eval_turns).toBe(5);
      expect(after.phase).toBe('draw');
      expect(after.currentTurnPlayerId).toBe(offId);
      const nom = after.players?.[turnId];
      expect(nom?.hp10).toBe(75);
      expect(nom?.boards?.[0]?.isActive).toBe(false);
      expect(nom?.boards?.[1]?.isActive).toBe(true);
    });

    it('broadcasts trap_triggered and skips the showdown when an armed trap counters force_eval', async () => {
      const { turnClient, offClient, turnId, offId } = await driveToPlay('x*y + x', 'x + y');
      const game = liveGame();

      // Turn 1: attacker passes quietly (consecutive counter → 1, far from 5).
      await endTurn(turnClient);

      // Turn 2: defender draws, then arms the catalog trap in their play phase.
      await drawToPlay(offClient, offId);
      seedHand(game, offId, 'act-trap-001');
      offClient.send({ type: 'set_trap', cardId: 'act-trap-001' });
      const trapped = await offClient.waitFor(isResponse, 3000, 'set_trap response');
      expect(trapped).toMatchObject({ type: 'ack', intent: 'set_trap' });

      // §16: the attacker's snapshot shows only the armed flag, never the card.
      const armed = snapshotState(await turnClient.waitForNext(isSnapshot, 3000, 'post-trap snapshot'));
      const defenderView = armed.players?.[offId];
      expect(defenderView?.trapSet).toBe(true);
      expect(defenderView).not.toHaveProperty('trapCardId');
      await endTurn(offClient);

      // Turn 3: the attacker's force_eval is countered before it can resolve.
      await drawToPlay(turnClient, turnId);
      seedHand(game, turnId, 'act-special-force-eval-001');
      turnClient.send({ type: 'force_eval', variableValueCardId: 'vvc-1' });
      const fe = await turnClient.waitFor(isResponse, 3000, 'force_eval response');
      expect(fe).toMatchObject({ type: 'ack', intent: 'force_eval' });

      for (const watcher of [turnClient, offClient]) {
        const event = await watcher.waitFor(gameEvent('trap_triggered'), 3000, 'trap_triggered event');
        expect(event.actorId).toBe(offId);
        expect(event.details).toMatchObject({
          trapCardId: 'act-trap-001',
          countered: 'force_eval',
          attackerId: turnId,
        });
        // Events precede the response on the wire and a full snapshot interval
        // has elapsed — a showdown event would already be buffered if it existed.
        await watcher.waitForNext(isSnapshot, 3000, 'post-counter snapshot');
        expect(watcher.drain(gameEvent('force_eval'))).toEqual([]);
      }

      const settled = snapshotState(await turnClient.waitForNext(isSnapshot, 3000, 'settled snapshot'));
      expect(settled.forceEvalRequested).toBe(false);
      expect(settled.players?.[offId]?.trapSet).toBe(false);
      const attackerHand = (settled.players?.[turnId]?.hand ?? []).map((card) => card.id);
      expect(attackerHand).not.toContain('act-special-force-eval-001');
      expect(attackerHand).not.toContain('vvc-1');
    });

    it('sends the dedicated game_over frame alongside the game_event when a winner is declared', async () => {
      // vvc-4 (=10): 'x*y + x' → 110 strictly dominates 'x - y' → 0.
      const { turnClient, offClient, turnId, offId } = await driveToPlay('x*y + x', 'x - y');
      seedHand(liveGame(), turnId, 'act-special-force-eval-001');

      turnClient.send({ type: 'force_eval', variableValueCardId: 'vvc-4' });
      const ack = await turnClient.waitFor(isResponse, 3000, 'force_eval response');
      expect(ack).toMatchObject({ type: 'ack', intent: 'force_eval' });

      for (const watcher of [turnClient, offClient]) {
        const cardPlay = await watcher.waitFor(gameEvent('force_eval'), 3000, 'force_eval event');
        expect(cardPlay.actorId).toBe(turnId);
        // Card-sourced, not stalling — no trigger field on a played Showdown.
        expect(cardPlay.details).toMatchObject({ cardId: 'act-special-force-eval-001' });
        expect(cardPlay.details).not.toMatchObject({ trigger: 'stalling' });

        const over = await watcher.waitFor(gameEvent('game_over'), 3000, 'game_over event');
        expect(over.details).toMatchObject({
          winner: turnId,
          loser: offId,
          winReason: 'force_eval_domination',
        });

        const frame = await watcher.waitFor(ofType('game_over'), 3000, 'game_over frame');
        expect(frame).toMatchObject({ winnerId: turnId, winReason: 'force_eval_domination' });
      }

      const over = snapshotState(await turnClient.waitForNext(isSnapshot, 3000, 'gameOver snapshot'));
      expect(over.phase).toBe('gameOver');
      expect(over.winner).toBe(turnId);
      expect(over.winReason).toBe('force_eval_domination');

      turnClient.send({ type: 'end_turn' });
      const post = await turnClient.waitFor(isResponse, 3000, 'post-game end_turn response');
      expect(post.type).toBe('error');
      expect(post.code).toBe(ErrorCode.GAME_OVER);
    });

    it('replays defense_resumed to a defender who reclaims their seat mid-window', async () => {
      const { turnClient, offClient, turnId, offId, offTok } = await driveToPlay('x*y + x', 'x + y');
      const game = liveGame();
      seedHand(game, turnId, 'act-offensive-001');

      // A real attack defers damage and end_turn opens the defense window.
      turnClient.send({
        type: 'play_card',
        cardId: 'act-offensive-001',
        target: { kind: 'opp', id: offId },
      });
      const attack = await turnClient.waitFor(isResponse, 3000, 'play_card response');
      expect(attack).toMatchObject({ type: 'ack', intent: 'play_card' });
      await endTurn(turnClient);
      const defense = await offClient.waitFor(snapshotPhase('defense'), 3000, 'defense snapshot');
      expect(snapshotState(defense).pendingAttackTargetId).toBe(offId);

      await offClient.close();

      const { client: rejoined, msg } = await joinRoomWithRetry({
        sessionId: offId,
        reconnectToken: offTok,
        displayName: 'tester',
      });
      expect(msg.type).toBe('joined');
      expect(msg.sessionId).toBe(offId);

      // The open window is replayed to the rejoining socket only — the
      // attacker never sees a defense_resumed it can't act on.
      const resumed = await rejoined.waitFor(gameEvent('defense_resumed'), 3000, 'defense_resumed event');
      expect(resumed.details).toMatchObject({ deadline: expect.any(Number) });
      const resynced = snapshotState(await rejoined.waitForNext(isSnapshot, 3000, 'resync snapshot'));
      expect(resynced.phase).toBe('defense');
      expect(resynced.pendingAttackTargetId).toBe(offId);
      expect(Array.isArray(resynced.players?.[offId]?.hand)).toBe(true);

      await turnClient.waitForNext(isSnapshot, 3000, 'attacker snapshot');
      expect(turnClient.drain(gameEvent('defense_resumed'))).toEqual([]);
    });

    it('frames a winnerless game_over when construction is abandoned', async () => {
      const { c1, c2 } = await joinTwoPlayers();
      await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');

      // Expire the construction deadline on the FSM (the authoritative copy);
      // the next 250ms bridge tick resolves the AFK abandonment.
      liveGame().phaseController.fsm.state.turnDeadline = Date.now() - 1;

      for (const watcher of [c1, c2]) {
        const frame = await watcher.waitFor(ofType('game_over'), 3000, 'game_over frame');
        expect(frame).toMatchObject({ winnerId: null, winReason: 'abandoned' });
        const over = await watcher.waitFor(gameEvent('game_over'), 3000, 'game_over event');
        expect(over.details).toMatchObject({ winner: null, winReason: 'abandoned' });
      }

      const over = snapshotState(await c1.waitForNext(isSnapshot, 3000, 'gameOver snapshot'));
      expect(over.phase).toBe('gameOver');
      expect(over.winner).toBeFalsy();
    });

    /**
     * Wave-17 T1: game_event details carry display names (cardName for a
     * single card, cardNames parallel to cardIds) so the client renders
     * match lines without a catalog — and the public graveyard rides every
     * snapshot player entry with the same catalog name join as hand cards.
     */
    it('names the played card on play_card and lands it named in the opponent-visible graveyard', async () => {
      const { turnClient, offClient, turnId, offId } = await driveToPlay('x*y + x', 'x + y');
      const game = liveGame();
      seedHand(game, turnId, 'act-offensive-001');

      turnClient.send({
        type: 'play_card',
        cardId: 'act-offensive-001',
        target: { kind: 'opp', id: offId },
      });
      const play = await turnClient.waitFor(isResponse, 3000, 'play_card response');
      expect(play).toMatchObject({ type: 'ack', intent: 'play_card' });

      for (const watcher of [turnClient, offClient]) {
        const event = await watcher.waitFor(gameEvent('play_card'), 3000, 'play_card event');
        expect(event.actorId).toBe(turnId);
        expect(event.details).toMatchObject({
          cardId: 'act-offensive-001',
          cardName: 'Power Spike',
        });
      }

      // The spent card sits in the PUBLIC graveyard — the defender's view of
      // the attacker's entry carries it with the catalog name joined (and
      // the attacker's own view sees it too).
      const theirSnap = snapshotState(await offClient.waitForNext(isSnapshot, 3000, 'post-play snapshot'));
      expect(theirSnap.players?.[turnId]?.graveyard).toEqual([
        { id: 'act-offensive-001', name: 'Power Spike', cardType: 'offensive', subtype: 'Offensive' },
      ]);
      expect(theirSnap.players?.[offId]?.graveyard).toEqual([]);
      const ownSnap = snapshotState(await turnClient.waitForNext(isSnapshot, 3000, 'own post-play snapshot'));
      expect(ownSnap.players?.[turnId]?.graveyard).toEqual([
        { id: 'act-offensive-001', name: 'Power Spike', cardType: 'offensive', subtype: 'Offensive' },
      ]);
    });

    it('emits fizzle with cardName and a snake_case reason when an attack targets a dead board', async () => {
      const { turnClient, offClient, turnId, offId } = await driveToPlay('x*y + x', 'x + y');
      const game = liveGame();
      seedHand(game, turnId, 'act-offensive-001');
      // A second live board keeps the defender in the game — killing their
      // only board would let the post-play win check end the match mid-test.
      addLiveBoard(game, offId, 'x + 1');
      const deadBoard = game.getPlayer(offId)?.boards[0];
      expect(deadBoard).toBeDefined();
      deadBoard!.isActive = false;

      turnClient.send({
        type: 'play_card',
        cardId: 'act-offensive-001',
        target: { kind: 'opp_board', id: deadBoard!.boardId },
      });
      const play = await turnClient.waitFor(isResponse, 3000, 'play_card response');
      expect(play).toMatchObject({ type: 'ack', intent: 'play_card' });

      for (const watcher of [turnClient, offClient]) {
        const event = await watcher.waitFor(gameEvent('fizzle'), 3000, 'fizzle event');
        expect(event.actorId).toBe(turnId);
        expect(event.details).toMatchObject({
          source: 'play_card',
          cardId: 'act-offensive-001',
          cardName: 'Power Spike',
          targetId: deadBoard!.boardId,
          reason: 'target_gone',
        });
      }
    });

    it('carries cardNames (same order as cardIds) on draw_cards events', async () => {
      // driveToPlay's draw step emits the event before it resolves — it is
      // buffered on BOTH clients (game_events are room-local broadcasts).
      const { turnClient, offClient, turnId } = await driveToPlay('x*y + x', 'x + y');

      for (const watcher of [turnClient, offClient]) {
        const event = await watcher.waitFor(gameEvent('draw_cards'), 3000, 'draw_cards event');
        expect(event.actorId).toBe(turnId);
        const details = event.details as { cardIds?: unknown; cardNames?: unknown };
        expect(Array.isArray(details.cardIds)).toBe(true);
        expect(Array.isArray(details.cardNames)).toBe(true);
        const cardIds = details.cardIds as string[];
        const cardNames = details.cardNames as string[];
        expect(cardIds).toHaveLength(2);
        expect(cardNames).toEqual(cardIds.map((id) => getCardById(id).name));
      }
    });

    /**
     * Wave-20 persistence: the bridge records each finished match into the
     * injected MatchStore on the game_over event and serves get_stats at
     * lobby level (any socket, seated or not). Each test swaps the outer
     * beforeEach's storeless bridge for one backed by an in-memory store —
     * the helpers below read `bridgeRef` dynamically, so nothing
     * else needs to know.
     */
    describe('match persistence', () => {
      let store: MatchStore;

      beforeEach(async () => {
        bridgeRef.bridge.dispose();
        store = new MatchStore(':memory:');
        bridgeRef.bridge = new JsonBridgeServer(store);
        bridgeRef.bridge.start(0);
        const server = (bridgeRef.bridge as unknown as { httpServer?: http.Server }).httpServer;
        if (!server) throw new Error('JsonBridgeServer did not create its http server');
        if (!server.listening) {
          await new Promise<void>((resolve) => server.once('listening', resolve));
        }
        const address = server.address();
        if (address === null || typeof address === 'string') {
          throw new Error('JsonBridgeServer is not bound to a TCP port');
        }
        bridgeRef.bridgeUrl = `ws://localhost:${address.port}`;
      });

      /** Drive to game_over via a real force_eval domination. */
      async function driveToGameOver(): Promise<{ turnId: string; offId: string }> {
        const { turnClient, turnId, offId } = await driveToPlay('x*y + x', 'x - y', ['alice', 'bob']);
        seedHand(liveGame(), turnId, 'act-special-force-eval-001');
        turnClient.send({ type: 'force_eval', variableValueCardId: 'vvc-4' });
        const over = await turnClient.waitFor(ofType('game_over'), 3000, 'game_over frame');
        expect(over).toMatchObject({ winnerId: turnId, winReason: 'force_eval_domination' });
        // The ack lands after the game_over broadcast on the wire — drain it
        // so a later isResponse/intent wait can't trip on the stale frame.
        expect(await ackFor(turnClient, 'force_eval')).toMatchObject({ type: 'ack' });
        return { turnId, offId };
      }

      async function getStats(
        client: BridgeClient,
        query: { name?: string; identity?: string } = {},
      ): Promise<BridgeMessage> {
        client.send({ type: 'get_stats', ...query });
        return client.waitFor(ofType('stats'), 3000, 'stats reply');
      }

      /** Intent-matched ack wait — skips stale responses buffered earlier. */
      function ackFor(client: BridgeClient, intent: string): Promise<BridgeMessage> {
        return client.waitFor(
          (msg) => (msg.type === 'ack' || msg.type === 'error') && msg.intent === intent,
          3000,
          `${intent} response`,
        );
      }

      it('records a decided match and answers get_stats on an unseated lobby socket', async () => {
        await driveToGameOver();

        const browser = await connect(); // never joins — get_stats is lobby-level
        const alice = await getStats(browser, { name: 'alice' });
        expect(alice).toMatchObject({ type: 'stats', name: 'alice' });
        expect(alice.you).toMatchObject({ wins: 1, losses: 0, draws: 0 });
        expect((alice.you as { byMode: Record<string, unknown> }).byMode['nerdiclash'])
          .toMatchObject({ wins: 1 });
        expect(alice.recent).toEqual([
          expect.objectContaining({
            result: 'win',
            opponent: 'bob',
            winReason: 'force_eval_domination',
            // Pin the recorded turn count to the game's final turnIndex —
            // an off-by-one here is invisible to wins/losses assertions.
            turns: liveGame().state.turnIndex,
          }),
        ]);
        expect(alice.top).toEqual([
          expect.objectContaining({ name: 'alice', wins: 1, matches: 1 }),
          expect.objectContaining({ name: 'bob', wins: 0, matches: 1 }),
        ]);

        const bob = await getStats(browser, { name: 'bob' });
        expect(bob.you).toMatchObject({ wins: 0, losses: 1, draws: 0 });
      });

      it('records a winnerless (abandoned) match as a draw for both seats', async () => {
        const { c1 } = await joinTwoPlayers(['alice', 'bob']);
        await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');
        liveGame().phaseController.fsm.state.turnDeadline = Date.now() - 1;
        await c1.waitFor(ofType('game_over'), 3000, 'game_over frame');

        const stats = await getStats(c1, { name: 'alice' });
        expect(stats.you).toMatchObject({ wins: 0, losses: 0, draws: 1 });
        const bob = await getStats(c1, { name: 'bob' });
        expect(bob.you).toMatchObject({ wins: 0, losses: 0, draws: 1 });
      });

      it('counts a rematch as a second match — one row set per game, never a double-record', async () => {
        await driveToGameOver();

        // Both seated sockets vote rematch → fresh game, second match.
        const [c1, c2] = clients.slice(-2);
        c1.send({ type: 'rematch' });
        expect(await ackFor(c1, 'rematch')).toMatchObject({ type: 'ack' });
        c2.send({ type: 'rematch' });
        expect(await ackFor(c2, 'rematch')).toMatchObject({ type: 'ack' });

        const conSnap = await c1.waitFor(snapshotPhase('construction'), 3000, 'rematch construction');
        const conState = snapshotState(conSnap);
        const turnId2 = String(conState.currentTurnPlayerId);
        const players = conState.players ?? {};
        // Same pattern as driveToPlay: build each seat's first board, the
        // turn owner's expression chosen to dominate (vvc-4 → 110 vs 0).
        for (const [client, sid] of [[c1, Object.keys(players)[0]], [c2, Object.keys(players)[1]]] as const) {
          const boardId = players[sid]?.boards?.[0]?.boardId;
          client.send({ type: 'build_function', boardId, expression: sid === turnId2 ? 'x*y + x' : 'x - y' });
          expect(await ackFor(client, 'build_function')).toMatchObject({ type: 'ack' });
        }
        const turnClient2 = Object.keys(players)[0] === turnId2 ? c1 : c2;
        await drawToPlay(turnClient2, turnId2);
        seedHand(liveGame(), turnId2, 'act-special-force-eval-001');
        turnClient2.send({ type: 'force_eval', variableValueCardId: 'vvc-4' });
        await turnClient2.waitFor(ofType('game_over'), 3000, 'second game_over');

        const stats = await getStats(c1, { name: 'alice' });
        const you = stats.you as { wins: number; losses: number; draws: number };
        expect(you.wins + you.losses + you.draws).toBe(2);
      });

      it('answers get_stats for an unknown name with zeroed aggregates', async () => {
        const browser = await connect();
        const stats = await getStats(browser, { name: 'ghost' });
        expect(stats.you).toMatchObject({ wins: 0, losses: 0, draws: 0 });
        expect(stats.recent).toEqual([]);
        expect(stats.top).toEqual([]);
      });

      /**
       * Wave-22 stable identity: join_room.identity lands on PlayerSchema
       * and rides recordGameOver into the store, so two installs sharing a
       * displayName produce separate stat rows instead of merging.
       */
      it('separates same-named players by join identity and resolves get_stats by it', async () => {
        const { turnClient, turnId, offId } = await driveToPlay(
          'x*y + x', 'x - y',
          ['alice', 'alice'], // same displayName on BOTH seats
          [{ identity: 'uuid-alpha' }, { identity: 'uuid-beta' }],
        );
        seedHand(liveGame(), turnId, 'act-special-force-eval-001');
        turnClient.send({ type: 'force_eval', variableValueCardId: 'vvc-4' });
        const over = await turnClient.waitFor(ofType('game_over'), 3000, 'game_over frame');
        expect(over).toMatchObject({ winnerId: turnId, winReason: 'force_eval_domination' });
        expect(await ackFor(turnClient, 'force_eval')).toMatchObject({ type: 'ack' });

        // Join order doesn't pick the turn owner — read which identity won
        // straight off the recorded seat.
        const winnerIdentity = String(liveGame().getPlayer(turnId)?.identity);
        const loserIdentity = String(liveGame().getPlayer(offId)?.identity);
        expect([winnerIdentity, loserIdentity].sort()).toEqual(['uuid-alpha', 'uuid-beta']);

        const browser = await connect();
        const won = await getStats(browser, { identity: winnerIdentity });
        expect(won.you).toMatchObject({ wins: 1, losses: 0, draws: 0 });
        expect(won.recent).toEqual([
          expect.objectContaining({ result: 'win', opponent: 'alice' }),
        ]);
        const lost = await getStats(browser, { identity: loserIdentity });
        expect(lost.you).toMatchObject({ wins: 0, losses: 1, draws: 0 });

        // The legacy name surface still merges both rows under 'alice',
        // and the leaderboard splits them into two same-named rows.
        const merged = await getStats(browser, { name: 'alice' });
        const you = merged.you as { wins: number; losses: number; draws: number };
        expect(you.wins + you.losses + you.draws).toBe(2);
        const top = merged.top as Array<{ name: string; matches: number }>;
        expect(top.filter((t) => t.name === 'alice')).toHaveLength(2);
      });

      /**
       * get_stats resolution order: explicit msg.identity → msg.name → the
       * requesting seat's stored identity → its displayName. A seated
       * socket that sends neither field still lands on its own record —
       * proven by seating the same identity under a name that has none.
       */
      it('falls back to the seat identity on a bare get_stats', async () => {
        const { c1 } = await joinTwoPlayers(
          ['alice', 'bob'],
          [{ identity: 'uuid-seat' }, { identity: 'uuid-other' }],
        );
        await c1.waitFor(snapshotPhase('construction'), 3000, 'construction snapshot');
        liveGame().phaseController.fsm.state.turnDeadline = Date.now() - 1;
        await c1.waitFor(ofType('game_over'), 3000, 'game_over frame');

        // Same identity, different room + displayName: a name lookup on
        // 'whoever' finds nothing, but the bare request resolves the seat's
        // stored identity and returns the match it recorded as 'alice'.
        const migrant = await connect();
        const joined = await joinRoom(migrant, {
          room: 'beta', displayName: 'whoever', identity: 'uuid-seat',
        });
        expect(joined.type).toBe('joined');
        const stats = await getStats(migrant); // no name, no identity
        expect(stats.you).toMatchObject({ wins: 0, losses: 0, draws: 1 });
      });
    });
  });
});
