// CRITICAL CONSTRAINT: math.js Node objects NEVER live in Colyseus Schema.
// Board.expression is @type("string") only — server parses via math.parse(str) on demand.

export const CardType = ['fcc', 'number', 'action'] as const;
export type CardType = (typeof CardType)[number];

export const DeckType = ['fcc', 'number', 'action'] as const;
export type DeckType = (typeof DeckType)[number];

export const BaseDomain = ['rational', 'poly', 'trig', 'exp', 'log', 'vector', 'matrix'] as const;
export type BaseDomain = (typeof BaseDomain)[number];

export const Phase = ['waiting', 'construction', 'draw', 'play', 'defense', 'resolution', 'gameOver'] as const;
export type Phase = (typeof Phase)[number];

export const Rarity = ['common', 'rare', 'epic', 'legendary'] as const;
export type Rarity = (typeof Rarity)[number];

export const EffectType = [
  'add_term',
  'derivative',
  'integral',
  'definite_integral',
  'limit',
  'continuity',
  'integrable',
  'modular',
  'prime',
  'nt_theorem',
  'vector',
  'matrix',
  'transform',
  'eigenvalue',
  'inverse',
  'rank',
  'linear_system',
  'offensive',
  'shield',
  'trap',
  'martial_theorem',
  'artifact_theorem',
  'add_board',
  'composition',
  'force_eval',
  'eval',
] as const;
export type EffectType = (typeof EffectType)[number];

export interface TargetRules {
  scope: 'self' | 'opp' | 'self_board' | 'opp_board' | 'global';
  requires: string[];
}

export interface Card {
  id: string;
  name: string;
  type: CardType;
  deck: DeckType;
  subtype: string;
  rarity: Rarity;
  effectType: EffectType;
  effectParams: Record<string, unknown>;
  targetRules: TargetRules;
}

export interface EffectPayload {
  kind: EffectType;
}

export type WinReason = 'hp_zero' | 'variable_isolation' | 'force_eval_domination' | 'singular_board' | 'undefined_integral_loss' | 'abandoned' | 'stalled';
