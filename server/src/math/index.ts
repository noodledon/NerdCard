import { sympyMode } from '../config.js';
import { mathjsEngine } from './mathjs-engine.js';
import { hybridEngine } from './hybrid-engine.js';
import { autoEngine } from './auto-engine.js';
import type { MathEngine } from './engine.js';

/**
 * 'required' → strict hybrid (dev:sympy); 'off' → pure math.js; 'auto' (the
 * default) → SymPy-preferred with math.js fallback (math/auto-engine.ts).
 */
export const mathEngine: MathEngine =
  sympyMode === 'required' ? hybridEngine : sympyMode === 'off' ? mathjsEngine : autoEngine;

export type { MathEngine, EngineResult, EngineNode } from './engine.js';
