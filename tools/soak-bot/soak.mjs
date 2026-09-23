#!/usr/bin/env node
/**
 * NerdCard soak bot — plays BOTH seats of a real match on the JSON bridge
 * (ws://localhost:2568) with a competent policy: build, draw, eval whenever
 * an Evaluate card + Anchor are available (keeps the §8.5 consecutive
 * counter reset), play addBoard→composition / offensive / trap, defend
 * with shield, pass otherwise.
 *
 * Purpose (wave-18): measure whether competent play reaches NATURAL wins
 * (hp_zero / domination / isolation) or whether the stalling bounds still
 * resolve every match — plus drive a real composition E2E.
 *
 * Usage:
 *   node tools/soak-bot/soak.mjs [--matches N] [--mode nerdiclash]
 *                                [--room name] [--url ws://localhost:2568]
 *                                [--prefer-compose] [--verbose]
 *
 * Exit 0 on clean completion; writes tools/soak-bot/last-run.json.
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
// `ws` is a server dependency — resolve it from server/node_modules so the
// bot runs from repo root without its own package.json.
const require = createRequire(join(HERE, '../../server/package.json'));
const { WebSocket } = require('ws');

// ---------------------------------------------------------------- CLI --
const opts = { matches: 5, mode: 'nerdiclash', room: `soak-${process.pid}`, url: 'ws://localhost:2568', preferCompose: false, verbose: false, noEval: false };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--verbose') opts.verbose = true;
  else if (a === '--prefer-compose') opts.preferCompose = true;
  else if (a === '--no-eval') opts.noEval = true; // stall-regression: never eval → forces the global cap → 'stalled' draw (wave-19)
  else if (a === '--matches') opts.matches = Number(process.argv[++i]);
  else if (a === '--mode') opts.mode = process.argv[++i];
  else if (a === '--room') opts.room = process.argv[++i];
  else if (a === '--url') opts.url = process.argv[++i];
}
const log = (...a) => console.log(...a);
const dbg = (...a) => { if (opts.verbose) console.log('   ', ...a); };

// ------------------------------------------------------------- client --
function mkClient(name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(opts.url);
    const buf = [];
    const waiters = [];
    const errors = [];
    const events = [];
    let lastSnap = null;
    const client = {
      name, ws, buf, errors, events,
      snap: () => lastSnap,
      send(m) { dbg(`${name} ->`, m.type, JSON.stringify(m).slice(0, 140)); ws.send(JSON.stringify(m)); },
      next(type, ms = 8000) {
        const i = buf.findIndex(m => m.type === type);
        if (i >= 0) return Promise.resolve(buf.splice(i, 1)[0]);
        return new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error(`${name} timeout ${type}`)), ms);
          waiters.push({ type, res, t });
        });
      },
    };
    ws.on('open', () => resolve(client));
    ws.on('error', reject);
    ws.on('message', (d) => {
      let m;
      try { m = JSON.parse(d.toString()); } catch { return; }
      if (m.type === 'state_snapshot') { lastSnap = m.state; return; }
      if (m.type === 'error') errors.push({ code: m.code, message: m.message, t: Date.now() });
      if (m.type === 'game_event') events.push(m);
      const i = waiters.findIndex(w => w.type === m.type);
      if (i >= 0) { const w = waiters.splice(i, 1)[0]; clearTimeout(w.t); w.res(m); }
      else buf.push(m);
    });
  });
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------- helpers --
const RESERVED = new Set(['exp','ln','log','log2','log10','sin','cos','tan','cot','sec','csc','sqrt','abs','pi','e','matrix']);
function varsOf(expr) {
  const found = new Set();
  for (const m of String(expr || '').matchAll(/[A-Za-z_]+/g)) {
    if (!RESERVED.has(m[0])) found.add(m[0]);
  }
  return [...found].sort();
}

const me = (s, sid) => s?.players?.[sid];
const oppId = (s, sid) => Object.keys(s?.players ?? {}).find(k => k !== sid);
const liveBoards = (p) => (p?.boards ?? []).filter(b => b && b.isActive !== false && b.destroyed !== true);
const exprBoards = (p) => liveBoards(p).filter(b => String(b.expression ?? '').trim() !== '');
const emptyBoards = (p) => liveBoards(p).filter(b => String(b.expression ?? '').trim() === '');
// VI allows build_function to resurrect destroyed boards (rebuildDestroyedBoards)
// — for builds, "empty" means any board with a blank expression.
const buildableBoards = (p) => opts.mode === 'variable_isolation'
  ? (p?.boards ?? []).filter(b => b && String(b.expression ?? '').trim() === '')
  : emptyBoards(p);
const card = (p, pred) => (p?.hand ?? []).find(pred);
const byType = (t) => (c) => String(c.cardType) === t;
const occurrences = (expr, v) => (String(expr ?? '').match(new RegExp(`\\b${v}\\b`, 'g')) ?? []).length;

// --no-eval also pins every build to the same expression: symmetric boards
// tie at vvc=1 → stalling showdowns keep failing → the match survives to
// the global cap, reproducing wave-18's unbounded-showdown regime so the
// 'stalled' resolution is observable (wave-19).
const BUILD_EXPRS = opts.noEval ? ['x^2 + y'] : ['x*y + t', 'x^2 + y', 'x + z + w', 'x*y*z'];
const DRAW_TRIES = opts.mode === 'variable_isolation'
  ? [ // VI: strikes live in the FCC deck — draw it first, action second
      // (Eval action cards still reset the consecutive counter).
      [{ deck: 'fcc', count: 2 }],
      [{ deck: 'fcc', count: 1 }, { deck: 'action', count: 1 }],
      [{ deck: 'action', count: 2 }],
      [{ deck: 'number', count: 2 }],
      [{ deck: 'number', count: 1 }, { deck: 'fcc', count: 1 }],
    ]
  : [
      [{ deck: 'action', count: 2 }],
      [{ deck: 'action', count: 1 }, { deck: 'number', count: 1 }],
      [{ deck: 'number', count: 2 }],
      [{ deck: 'fcc', count: 2 }],
      [{ deck: 'number', count: 1 }, { deck: 'fcc', count: 1 }],
    ];

// --------------------------------------------------------- match state --
function freshStats() {
  return {
    winReason: null, winner: null, turns: 0, evals: {}, showdowns: 0,
    errors: {}, compositionLanded: false, phases: new Set(),
  };
}

// ------------------------------------------------------------- policy --
// Each entry point runs once per phase-instance (edge-triggered by the
// driver). Between every send it re-reads the snapshot and bails if the
// phase/turn moved on — deadlines auto-advance under us (wave-15).

// Snapshots are viewer-scoped — a client's `hand` exists only on ITS OWN
// snapshot (getStateSnapshotForPlayer strips it for opponents). Every
// policy fn therefore re-reads `c.snap()` (the acting seat's view) rather
// than trusting the driver-loop snapshot, which is just whichever client
// had one handy.

async function pConstruction(c, s, sid) {
  const p = me(c.snap(), sid);
  for (const b of emptyBoards(p)) {
    c.send({ type: 'build_function', boardId: b.boardId, expression: BUILD_EXPRS[Math.floor(Math.random() * BUILD_EXPRS.length)] });
    await sleep(150);
    const s2 = c.snap();
    if (!s2 || s2.phase !== 'construction') return;
  }
  // No end_turn here — construction is SIMULTANEOUS for both seats and
  // ends when both have submitted (end_turn is play-phase only;
  // NOT_PHASE_NOT_DRAW otherwise). The deadline resolves non-submitters
  // as 'abandoned'.
}

async function pDraw(c, s, sid) {
  // Hand-aware preference: VI needs fcc strikes AND action Evals — pick by
  // what's missing rather than always the first successful entry (an
  // fcc-only diet starved Eval draws → consecutive-cap soft_wipes every
  // 5 turns wiped all strike progress → stalled, never isolated).
  const hand = me(c.snap(), sid)?.hand ?? [];
  const hasStrike = hand.some(h => String(h.cardType) === 'derivative' || String(h.cardType) === 'limit');
  const hasEval = hand.some(h => String(h.subtype) === 'Eval');
  let tries = DRAW_TRIES;
  if (opts.mode === 'variable_isolation') {
    if (!hasStrike) tries = [[{ deck: 'fcc', count: 2 }], [{ deck: 'fcc', count: 1 }, { deck: 'action', count: 1 }], ...DRAW_TRIES.slice(2)];
    else if (!hasEval) tries = [[{ deck: 'action', count: 2 }], [{ deck: 'fcc', count: 1 }, { deck: 'action', count: 1 }], ...DRAW_TRIES];
    else tries = [[{ deck: 'fcc', count: 1 }, { deck: 'action', count: 1 }], ...DRAW_TRIES];
  }
  for (const choices of tries) {
    c.send({ type: 'draw_cards', deckChoices: choices });
    await sleep(350);
    const s2 = c.snap();
    if (!s2 || s2.phase !== 'draw' || s2.currentTurnPlayerId !== sid) return; // advanced or auto-drew
  }
}

async function pPlay(c, s, sid, stats) {
  let actions = 0, aggressive = false;
  const still = () => {
    const s2 = c.snap();
    return s2 && s2.phase === 'play' && s2.currentTurnPlayerId === sid;
  };
  const snapMe = () => me(c.snap(), sid);
  const snapOpp = () => me(c.snap(), oppId(c.snap(), sid));
  const send = async (m) => { c.send(m); await sleep(320); };

  // 1. addBoard — needed for composition; top priority when preferring.
  let p = snapMe();
  let c1 = card(p, byType('addBoard'));
  if (c1 && liveBoards(p).length < 2 && actions < 2) {
    await send({ type: 'play_card', cardId: c1.id, target: { kind: 'self' } });
    if (still()) actions++;
  }

  // 2. (re)build any empty own boards — free, not an action. VI also
  //    resurrects destroyed boards (rebuildDestroyedBoards).
  if (still()) {
    for (const b of buildableBoards(snapMe())) {
      await send({ type: 'build_function', boardId: b.boardId, expression: BUILD_EXPRS[Math.floor(Math.random() * BUILD_EXPRS.length)] });
      if (!still()) return;
    }
  }

  // 2.5 VI strike — the mode's win path. derivative/limit on the opponent's
  //     most-isolated board (fewest vars); variable pick = rarest-occurring
  //     var (differentiating a lone additive var collapses the board hardest,
  //     e.g. d/dw(x*z + w) = 1 → constant → ≤1 var → isolation countdown).
  if (opts.mode === 'variable_isolation' && actions < 2 && still()) {
    p = snapMe();
    const strike = card(p, (h) => String(h.cardType) === 'derivative' || String(h.cardType) === 'limit');
    const oppBoards = exprBoards(snapOpp());
    if (strike && oppBoards.length) {
      const target = [...oppBoards].sort((a, b) => varsOf(a.expression).length - varsOf(b.expression).length)[0];
      const v = varsOf(target.expression).sort((a, b) => occurrences(target.expression, a) - occurrences(target.expression, b) || a.localeCompare(b))[0];
      dbg(`${c.name} VI strike: ${strike.cardType} on opp board '${target.expression}' var=${v}`);
      await send({ type: 'play_card', cardId: strike.id, target: { kind: 'opp_board', id: target.boardId }, ...(v ? { variable: v } : {}) });
      if (still()) { actions++; aggressive = true; stats.strikes = (stats.strikes ?? 0) + 1; }
    }
  }

  // 3. composition — the wave-17/18 target. Outer = most variables.
  p = snapMe();
  const comp = card(p, byType('composition'));
  const ready = exprBoards(p);
  if (comp && ready.length >= 2 && actions < 2 && still()) {
    const outer = [...ready].sort((a, b) => varsOf(b.expression).length - varsOf(a.expression).length)[0];
    const inner = ready.find(b => b.boardId !== outer.boardId);
    const v = varsOf(outer.expression)[0];
    dbg(`${c.name} composing: outer=${outer.boardId} '${outer.expression}' inner=${inner.boardId} '${inner.expression}' var=${v}`);
    await send({ type: 'play_card', cardId: comp.id, target: { kind: 'self_board', id: outer.boardId }, secondaryBoardId: inner.boardId, ...(v ? { variable: v } : {}) });
    // Landed = no error frame AND (outer expr changed or card consumed).
    const s3 = c.snap();
    const after = me(s3, sid)?.boards?.find(b => b.boardId === outer.boardId);
    dbg(`${c.name} compose result: '${after?.expression}'`);
    const err = c.errors[c.errors.length - 1];
    if (after && String(after.expression) !== String(outer.expression)) stats.compositionLanded = true;
    else if (!err || (Date.now() - err.t) > 900) stats.compositionLanded = true; // acked, shape TBD
    if (still()) actions++;
  }

  // 4. eval — survival: resets the consecutive no-eval counter. Needs an
  //    'Eval' action card (subtype) + an Anchor (cardType 'eval'). Showdown
  //    (forceEval) is a dead card in VI — OQ-10 rejects it, so skip there.
  p = snapMe();
  const evalCard = card(p, (h) => String(h.subtype) === 'Eval' || (opts.mode !== 'variable_isolation' && String(h.cardType) === 'forceEval'));
  const anchor = card(p, (h) => String(h.subtype) === 'Anchor' || (String(h.cardType) === 'eval' && String(h.subtype) !== 'Eval'));
  const tgt = exprBoards(p)[0];
  if (!opts.noEval && evalCard && anchor && tgt && actions < 2 && still()) {
    if (String(evalCard.cardType) === 'forceEval') {
      await send({ type: 'force_eval', variableValueCardId: anchor.id });
    } else {
      await send({ type: 'eval_function', boardId: tgt.boardId, variableValueCardId: anchor.id });
    }
    if (still()) { actions++; stats.evals[sid] = (stats.evals[sid] ?? 0) + 1; }
  }

  // 5. cheap offense / setup with the remaining action slot.
  p = snapMe();
  const off = card(p, byType('offensive'));
  const nt = card(p, byType('ntTheorem'));
  const trap = card(p, byType('trap'));
  const opp = snapOpp();
  if (!aggressive && actions < 2 && still()) {
    if (off && opp) {
      await send({ type: 'play_card', cardId: off.id, target: { kind: 'opp', id: oppId(c.snap(), sid) } });
      if (still()) { actions++; aggressive = true; }
    } else if (nt && exprBoards(opp).length) {
      await send({ type: 'play_card', cardId: nt.id, target: { kind: 'opp_board', id: exprBoards(opp)[0].boardId } });
      if (still()) { actions++; aggressive = true; }
    } else if (trap && !p.trapSet) {
      await send({ type: 'set_trap', cardId: trap.id });
      if (still()) { actions++; aggressive = true; }
    }
  }

  if (still()) c.send({ type: 'end_turn' });
}

async function pDefense(c, s, sid) {
  const p = me(c.snap(), sid);
  const shield = card(p, byType('shield'));
  if (shield && s.pendingTriggerId) {
    c.send({ type: 'play_defense', cardId: shield.id, targetTriggerId: s.pendingTriggerId });
    await sleep(300);
  } else {
    c.send({ type: 'end_turn' });
  }
}

// ------------------------------------------------------------- driver --
async function playMatch(n, p1, p2, ids) {
  const stats = freshStats();
  const clientOf = { [ids[0]]: p1, [ids[1]]: p2 };
  let prevWindow = '';
  const fired = new Set(); // `${phase}|${actor}` within the current phase window
  let pending = null; // in-flight policy coroutine
  const t0 = Date.now();

  for (let step = 0; step < 2400; step++) {
    await sleep(100);
    const s = p1.snap() ?? p2.snap();
    if (!s) continue;
    stats.phases.add(s.phase);
    if (s.gameOver === true || s.phase === 'gameOver' || (typeof s.winner === 'string' && s.winner !== '') || (typeof s.winReason === 'string' && s.winReason !== '')) {
      stats.winner = s.winner || null;
      stats.winReason = s.winReason || 'unknown';
      stats.turns = s.turnIndex ?? s.roundNumber ?? 0;
      return stats;
    }
    if (Date.now() - t0 > 10 * 60 * 1000) { stats.winReason = 'BOT_TIMEOUT'; return stats; }

    // A "phase window" = one stable (phase, turn-owner) span. When it flips
    // the instance is new — reset the fired set so the same seat can act
    // again next time it hits this phase (e.g. its second draw).
    const window = `${s.phase}|${s.currentTurnPlayerId}|${s.pendingTriggerId ?? ''}`;
    if (window !== prevWindow) { fired.clear(); prevWindow = window; dbg(`window -> ${window}`); }

    // Edge-detect the acting seat(s) for this phase instance. Construction
    // is SIMULTANEOUS — both seats must submit — so it drives one policy
    // run per seat; other phases have a single actor.
    const actors = s.phase === 'construction'
      ? ids
      : [s.phase === 'defense' ? s.pendingAttackTargetId : s.currentTurnPlayerId];
    if (pending) continue;
    for (const actor of actors) {
      const c = clientOf[actor];
      if (!c) continue;
      const key = `${s.phase}|${actor}`;
      if (fired.has(key)) continue;
      fired.add(key);
      const snap = c.snap() ?? s;
      const run = (async () => {
        try {
          if (s.phase === 'construction') await pConstruction(c, snap, actor);
          else if (s.phase === 'draw') await pDraw(c, snap, actor);
          else if (s.phase === 'play') await pPlay(c, snap, actor, stats);
          else if (s.phase === 'defense') await pDefense(c, snap, actor);
        } catch (e) { dbg(`${c.name} policy error:`, e.message); }
      })();
      pending = run.finally(() => { pending = null; });
    }
  }
  stats.winReason = 'STEP_CAP';
  return stats;
}

// ---------------------------------------------------------------- main --
const tally = (arr, k) => arr.reduce((m, x) => (m[k(x) ?? 'null'] = (m[k(x) ?? 'null'] ?? 0) + 1, m), {});

async function main() {
  const p1 = await mkClient('P1');
  const p2 = await mkClient('P2');
  p1.send({ type: 'join_room', room: opts.room, displayName: 'SoakA', mode: opts.mode });
  const j1 = await p1.next('joined');
  p2.send({ type: 'join_room', room: opts.room, displayName: 'SoakB', mode: opts.mode });
  const j2 = await p2.next('joined');
  const ids = [j1.sessionId, j2.sessionId];
  log(`joined room '${opts.room}' mode=${opts.mode}: ${ids[0]} vs ${ids[1]}`);

  const results = [];
  for (let n = 1; n <= opts.matches; n++) {
    // wait for construction of a live game (first match + rematches)
    for (let w = 0; w < 100; w++) {
      const s = p1.snap();
      if (s && s.phase === 'construction') break;
      await sleep(100);
    }
    const stats = await playMatch(n, p1, p2, ids);
    // fold client-side error/event tallies in
    for (const c of [p1, p2]) {
      for (const e of c.errors) stats.errors[e.code ?? '?'] = (stats.errors[e.code ?? '?'] ?? 0) + 1;
      stats.showdowns += c.events.filter(ev => ev.event === 'force_eval' && ev.details?.trigger === 'stalling').length;
      c.errors.length = 0; c.events.length = 0;
    }
    results.push(stats);
    log(`match ${n}: ${stats.winReason} winner=${stats.winner} turns=${stats.turns} showdowns=${stats.showdowns} strikes=${stats.strikes ?? 0} comp=${stats.compositionLanded} errors=${JSON.stringify(stats.errors)} evals=${JSON.stringify(stats.evals)}`);
    if (n < opts.matches) {
      p1.send({ type: 'rematch' });
      p2.send({ type: 'rematch' });
      await sleep(800);
    }
  }

  const summary = {
    mode: opts.mode, matches: opts.matches, room: opts.room, at: new Date().toISOString(),
    winReasons: tally(results, r => r.winReason),
    turns: results.map(r => r.turns),
    showdowns: results.map(r => r.showdowns),
    compositions: results.filter(r => r.compositionLanded).length,
    errors: tally(results.flatMap(r => Object.entries(r.errors).flatMap(([k, v]) => Array(v).fill(k))), x => x),
    results: results.map(r => ({ ...r, phases: [...r.phases] })),
  };
  writeFileSync(join(HERE, 'last-run.json'), JSON.stringify(summary, null, 2));
  log('\nsummary:', JSON.stringify({ winReasons: summary.winReasons, compositions: summary.compositions, errors: summary.errors, medianTurns: summary.turns.sort((a, b) => a - b)[Math.floor(summary.turns.length / 2)] }, null, 1));
  p1.ws.close(); p2.ws.close();
}
main().catch(e => { console.error('FATAL', e); process.exit(1); });
