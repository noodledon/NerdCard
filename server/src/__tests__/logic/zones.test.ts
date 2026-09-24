import { describe, it, expect, vi } from 'vitest';
import { moveCard } from '../../logic/zones.js';
import { ZoneType } from '../../logic/types.js';
import type { LogicState, CardData } from '../../logic/types.js';

function makeState(): LogicState {
  return {
    players: new Map(),
    decks: { fcc: [], number: [], action: [] },
    graveyard: [],
    callbacks: {},
  };
}

describe('moveCard', () => {
  it('fires both callbacks in order (rm then add)', () => {
    const calls: string[] = [];
    const state = makeState();
    state.callbacks = {
      onCardRemovedFromZone: (_c: CardData, z) => calls.push('rm:' + z),
      onCardAddedToZone: (_c: CardData, z) => calls.push('add:' + z),
    };

    moveCard(state, 'c9', ZoneType.Hand, ZoneType.Graveyard, 'sessA');

    expect(calls.join(',')).toBe('rm:Hand,add:Graveyard');
  });

  it('returns a CardMoveEvent with correct fields', () => {
    const state = makeState();
    const ev = moveCard(state, 'c9', ZoneType.Hand, ZoneType.Graveyard);
    expect(ev).toEqual({
      cardId: 'c9',
      from: ZoneType.Hand,
      to: ZoneType.Graveyard,
      ownerSessionId: '',
      timestamp: expect.any(Number),
    });
  });

  it('derives ownerSessionId from the LogicState player', () => {
    const state = makeState();
    state.players.set('sessA', {
      sessionId: 'sessA',
      displayName: 'A',
      hp10: 0,
      isConnected: true,
      hand: [{ id: 'c9', deckType: 'fcc', cardType: 'add_term', domain: 'poly' }],
      boards: [],
      variableUsagesLeft: 10,
      baseFunctionUnlocked: false,
      hasUsedVariableThisConstruction: false,
      handCount: 1,
      boardCount: 0,
    });

    const ev = moveCard(state, 'c9', ZoneType.Hand, ZoneType.Graveyard);
    expect(ev.ownerSessionId).toBe('sessA');
  });

  it('mutates the LogicState (removes from hand, adds to graveyard)', () => {
    const state = makeState();
    const card: CardData = { id: 'c9', deckType: 'fcc', cardType: 'add_term', domain: 'poly' };
    state.players.set('sessA', {
      sessionId: 'sessA',
      displayName: 'A',
      hp10: 0,
      isConnected: true,
      hand: [card],
      boards: [],
      variableUsagesLeft: 10,
      baseFunctionUnlocked: false,
      hasUsedVariableThisConstruction: false,
      handCount: 1,
      boardCount: 0,
    });

    moveCard(state, 'c9', ZoneType.Hand, ZoneType.Graveyard);

    expect(state.players.get('sessA')!.hand).toHaveLength(0);
    expect(state.graveyard).toHaveLength(1);
    expect(state.graveyard[0].id).toBe('c9');
  });

  it('uses explicit ownerSessionId when provided even if not in state', () => {
    const ev = moveCard(makeState(), 'c1', ZoneType.DeckFCC, ZoneType.Hand, 'explicit');
    expect(ev.ownerSessionId).toBe('explicit');
  });
});

describe('moveCard — extraction guards', () => {
  const card = (id: string): CardData => ({ id, deckType: 'fcc', cardType: 'add_term', domain: 'poly' });
  const board = (boardId: string) => ({
    boardId, ownerSessionId: '', expression: 'x', domain: 'poly' as const,
    compositionDepth: 0, dimension: 0, isSingular: false, isActive: true,
  });
  const player = (sessionId: string, hand: CardData[], boards: ReturnType<typeof board>[] = []) => ({
    sessionId, displayName: sessionId, hp10: 0, isConnected: true, hand,
    boards, variableUsagesLeft: 10, baseFunctionUnlocked: false,
    hasUsedVariableThisConstruction: false, handCount: hand.length, boardCount: boards.length,
  });

  it('extracts the matching card, not the first card (findIndex predicate)', () => {
    const state = makeState();
    state.players.set('A', player('A', [card('c0'), card('c1'), card('c2')]));
    moveCard(state, 'c1', ZoneType.Hand, ZoneType.Graveyard);
    const hand = state.players.get('A')!.hand;
    expect(hand.map((c) => c.id)).toEqual(['c0', 'c2']);
    expect(state.graveyard[0]?.id).toBe('c1');
  });

  it('extracts a card sitting at hand index 1 (idx !== -1 boundary)', () => {
    const state = makeState();
    state.players.set('A', player('A', [card('c0'), card('c1')]));
    moveCard(state, 'c1', ZoneType.Hand, ZoneType.Graveyard);
    expect(state.players.get('A')!.hand.map((c) => c.id)).toEqual(['c0']);
  });

  it('extracts from DeckFCC into the graveyard', () => {
    const state = makeState();
    state.decks.fcc.push(card('f0'), card('f1'));
    moveCard(state, 'f1', ZoneType.DeckFCC, ZoneType.Graveyard);
    expect(state.decks.fcc.map((c) => c.id)).toEqual(['f0']);
    expect(state.graveyard.map((c) => c.id)).toEqual(['f1']);
  });

  it('leaves the source array intact when the card is absent', () => {
    const state = makeState();
    state.decks.action.push(card('a0'), card('a1'));
    moveCard(state, 'missing', ZoneType.DeckAction, ZoneType.Graveyard);
    expect(state.decks.action.map((c) => c.id)).toEqual(['a0', 'a1']);
  });

  it('reports a stub card when extracting from an unmapped zone (BoardEq)', () => {
    const state = makeState();
    const seen: string[] = [];
    state.callbacks = { onCardAddedToZone: (c: CardData) => seen.push(c.id) };
    moveCard(state, 'board-9', ZoneType.BoardEq, ZoneType.Graveyard);
    expect(seen).toEqual(['board-9']);
    expect(state.graveyard.map((c) => c.id)).toEqual(['board-9']);
  });

  it('passes the stub card object to callbacks for a missing card', () => {
    const state = makeState();
    const seen: string[] = [];
    state.callbacks = { onCardRemovedFromZone: (c: CardData) => seen.push(c.id) };
    moveCard(state, 'ghost', ZoneType.DeckFCC, ZoneType.Graveyard);
    expect(seen).toEqual(['ghost']);
  });

  it('explicit ownerSessionId wins over a discovered owner', () => {
    const state = makeState();
    state.players.set('A', player('A', [card('c9')]));
    const ev = moveCard(state, 'c9', ZoneType.Hand, ZoneType.Graveyard, 'explicit');
    expect(ev.ownerSessionId).toBe('explicit');
  });

  it('discovers the owner across a multi-card hand', () => {
    const state = makeState();
    state.players.set('A', player('A', [card('c0'), card('c1')]));
    const ev = moveCard(state, 'c1', ZoneType.Hand, ZoneType.Graveyard);
    expect(ev.ownerSessionId).toBe('A');
  });

  it('discovers the owner via board ids across multiple boards', () => {
    const state = makeState();
    state.players.set('A', player('A', [], [board('b0'), board('b1')]));
    const ev = moveCard(state, 'b1', ZoneType.BoardEq, ZoneType.Graveyard);
    expect(ev.ownerSessionId).toBe('A');
  });

  it('does not re-place the card on a same-zone move', () => {
    const state = makeState();
    state.decks.fcc.push(card('f0'));
    moveCard(state, 'f0', ZoneType.DeckFCC, ZoneType.DeckFCC);
    expect(state.decks.fcc).toHaveLength(0);
  });
});
