# NerdCard — plans

Living roadmap. Keep this file at the **repo root** (`plan.md`).

**Cleanup plan: done (2026-11-30).** Phases 0–7 below are a finished archive. Do not reopen them. `.sisyphus/` wave tickets are historical and finished. Test count after that work: **1028 passed / 3 skipped**.

## Current build: the table

Done 2026-11-30. A seat is `client/scenes/Lobby.tscn`. The match is `client/scenes/Table.tscn`, hosted by `client/game.tscn`. Portrait faces are `client/scenes/CardFace.tscn`. `client/game.gd` still owns every click and calls `ConnectionManager.send_intent`. The server remains the only judge of a legal play. `docs/gameplay-flow.md` section 16 is the retired test client. Do not put that form back.

## First Match (done)

A new player who only looks at the Godot window should gain HP in NerdiClash before the five-turn stall. The server already does this. The last real match never drew the Evaluate card, so HP stayed at 0 and the stall destroyed a board.

Checked on the game kernel, 2026-11-30, without clicking Godot:

| Board | Result |
|-------|--------|
| `x + y`, Anchor `vvc-1`, Evaluate card drawn from the action deck | `hp10` 0 → 10, shown as 1.0 |
| `x^2 + 1`, same Anchor and card | Evaluate succeeds, `hp10` stays 0 |

**Done (2026-11-30).** The waiting hint and the Draw Evaluate button are in the client. Label smoke covers both. A kernel match scored `x + y` to 1.0 HP, left `x^2 + 1` at 0, rejected a one-card draw, resolved an attack through a defense pass, and ended a no-Evaluate match as `singular_board`.

### What to build

Client only. No new cards, no rule changes, no Colyseus work, no new theme.

1. On the waiting screen, four lines: same room, NerdiClash, build `x + y`, draw Evaluate from the action deck, select an Anchor, press Evaluate.
2. On your draw step, while that card is not in hand, the action-deck button is the one that says so. The other two decks stay usable. The server still requires exactly two cards.
3. Leave the play hint, the orange stall warning, and the game-over sentence that are already there.

### Done when

- Label smoke still passes, and the waiting line and the draw-button text are in that smoke.
- Headless scene check is clean.
- A kernel match like the table above still moves HP for `x + y` and stays at 0 for `x^2 + 1`.

### Where

`client/game.tscn` for the waiting line. `client/game.gd` for the draw-button text. `docs/how-to-play.html` is the long version and already matches this loop.

### Not in this build

Catalog stays at 30. Colyseus stays the dev server. Do not extract `CardIntentRouter`, `tick`, or `settleTurnEnd`. Do not auto-play the Evaluate for the player.

---

## Cleanup archive (done)

## Diagnosis (historical)

This is not a dumpster fire. It is a **working 2-player authoritative card game** (178 commits, ~23 waves, **1124 tests / 3 skipped**, coverage above the 90/89/82 floor). Cheap agents did not leave TODOs, `any`, or half-wired features. They left **accretion**: three god files, a second validation surface for a transport the client never uses, a never-wired “pure logic” layer, 4.7k lines of mutation-triage tests, ~20 local probe scripts, and docs that still describe earlier waves as if they were now.

The danger of a cleanup is the opposite of the usual one: **a pretty refactor that stays green and silently reintroduces unendable matches, leaked hands, or a client that cannot strike in Variable Isolation.** This repo’s own history is exactly that class of bug (stalling counters never called, draw-park stall, post-cap showdown hang, VI soft-wipe rescuing the loser). That is why every phase below has a verification gate, and why Phase 0 (baseline) and Phase 7 (QA campaign) are first-class work, not a checklist at the end.

### What is actually messy

| Hotspot | Size | Why it hurts |
|---------|------|--------------|
| `client/game.gd` | 1883 lines, 87 funcs | Lobby, HUD, targeting, card routing, rematch, construction all in one script. Widgets were **code-built to avoid editing `game.tscn`** — the cheapest-agent residue. |
| `server/src/rooms/NerdiClashGame.ts` | 1366 lines | Real game kernel (keep) plus a 260-line card router and a 100-line snapshot mapper that can move. |
| `server/src/json-bridge.ts` | 820 lines | Coherent multiplexed transport. Leftover default-room `game`/`clients` getters exist only so tests can poke internals. |
| `handlers.ts` vs `dispatchIntent` | 273 + guards | Two validation surfaces. Godot never hits handlers. Drift is a standing bug class. |
| Unused T7 modules | `logic/zones.ts`, `Graveyard`, `Deck` class | Tests pin code nothing production calls. The live path is `commands/base.ts` (`addToHand` / `moveCardToGraveyard`). |
| Survivor test files | ~4717 lines | Wave-23 Stryker triage. They hold the coverage floor. **Do not delete to look tidy.** |
| `json-bridge.test.ts` | was 2484 lines | Split in Phase 3 into `src/__tests__/json-bridge/*.test.ts`. |
| Docs | `report.md`, `megaplan.md`, `game-modes.md`, `gameplay-flow.md` §12 | First files a human opens still say “no DB”, “Colyseus is the multiplayer”, “v1/CC keep showdown at cap”, `ready_inst` is protocol, 649–686 tests. Live: SQLite, JSON bridge `:2568`, all modes `'stalled'` at cap, 1124 tests. |
| Local probe pile | `server/*probe*.mjs`, `qa-runner.mjs` | Gitignored one-offs. `qa-runner` is **not** the gate. |

### What is well structured — do not “clean”

- `logic/fsm.ts` + `phaseController.ts` (pure FSM vs schema mirror). Tick intercepts live in the game **because** `resolution → defense` is illegal in the FSM.
- `logic/modes.ts` — mode is data (`ModeProfile`), not subclasses.
- `commands/*.ts` — one command per card, `CommandDispatcher` switch.
- `evalEngine.ts` / `winEngine.ts` — small, tested, used.
- `persistence/match-store.ts` + shared `recordGameOver`.
- `math/` layering (`auto` / `hybrid` / `mathjs` / `sympy`). `vitest.setup.ts` pinning `USE_SYMPY=off` is load-bearing.
- Client autoload split: `GameModel` (mirror) / `ConnectionManager` (sole network I/O) / `raw-ws-client.gd` (tiny poll machine). **Do not merge these.**
- Domain tests: `defense-window`, `stalling-force-eval`, `draw-deadline`, `variable-isolation`, `vi-playability`, `action-cap`, `build-function-phase`. These **are** the spec.
- VI soft-wipe spare rule (wave-22) and deadline-intercept comments — soak-derived, look like special cases because they are.

---

## How to understand the project

Do this in order. Do not start by reading `report.md` from the top (it is a diary starting at wave 4). Do not start by grepping. Code is the spec; prose is a map.

### Session 1 — Play it (30–45 min)

1. `cd server && npm run dev` — wait for `[JsonBridge] Listening on ws://localhost:2568`.
2. Launch two Godot clients (`/Applications/Godot.app/Contents/MacOS/Godot --path client/`).
3. Join the same room, pick **NerdiClash**, build a function, draw 2, play something, end turn.
4. Watch: phase label, HP starting at **0**, hand rebuild, error banner.

You now know the product. Everything else is “how that round-trip is enforced.”

### Session 2 — Shape and contract (60 min)

Read **`teach.md`** sections 1, 2, 2.5, 5, 6 — it is the best living field guide (gitignored, for you + agents). Then `docs/gameplay-flow.md` for how a match actually plays.

Hold these invariants; breaking any of them is a bug even when tests are green:

- Server is authoritative. Client sends **intents**, draws **snapshots**. Never “fix a rule” in Godot.
- One game core (`NerdiClashGame.dispatchIntent`), two transports. **Product is the JSON bridge `:2568`.** Colyseus `:2567` is single-room legacy/dev.
- All mutation in a room is serialized (`intentQueue`) because SymPy commands `await`. Arrival-time validity ≠ execution-time validity.
- Attacks are deferred. Damage lands when the defense window closes. `resolution → defense` is illegal; a tick intercept in `NerdiClashGame.tick` runs **before** the FSM.
- Turn-end bookkeeping runs **exactly once** in `settleTurnEnd`. Defense→resolution must not call it again.
- HP is `hp10` (integer ×10). Start is **0**. `everGainedHP` gates the hp-zero win.
- Expressions are **strings** on the wire. Anchors π/e/φ live in `numericValue`; use `cardNumericValue()`, never `card.value ?? 0`.
- Snapshots are viewer-filtered. Opponent never sees `hand`, `trapCardId`, `evalLegal`, `drawsRemaining`.
- Stalling: consecutive 5 (resets on eval) / global 20 (never resets). Global cap → `'stalled'` draw in **all three modes** (wave-19).
- Isolation kill band is **≤1** distinct var (constants die too). VI spare-wipe does not erase boards already in the net (wave-22).

### Session 3 — Trace one intent (45 min)

Pick `draw_cards` (the simplest full path) and walk it:

```
Godot click
  → game.gd `_send_draw` (must total exactly 2)
  → ConnectionManager.send_intent
  → raw-ws-client JSON text frame
  → json-bridge parseClientMessage (Zod)
  → slot.intentQueue → NerdiClashGame.dispatchIntent
       phase + turn + exact-2 + pre-flight supply
  → DrawCommand (pile + same-deckType graveyard)
  → finalizeDraw → play
  → getStateSnapshotForPlayer (privacy)
  → state_snapshot every 100ms
  → GameModel.state → game.gd `_render_from_model`
```

Then read the eight “machine in code” spots in `teach.md` §2.5 (serialized lane, dispatch guards, settleTurnEnd, deadline intercept, privacy filter, seat reclaim, ModeProfile, `cardNumericValue`).

### Session 4 — Where to change what (30 min)

| You want to… | Touch | Verify |
|---|---|---|
| Game rule (eval, wins, phases, timers) | `server/src/logic/` | `npx vitest run src/__tests__/logic/` |
| Card behavior | `commands/<X>Command.ts` + catalog | `src/__tests__/commands/` |
| Wire field / intent | `shared/messages.ts` + client sender | `messages.test.ts` + bridge tests |
| Join / rooms / rematch / stats | `json-bridge.ts` | `src/__tests__/json-bridge/` |
| Mode rules | `modes.ts` (data) | `modes.test.ts`, `variable-isolation.test.ts` |
| Client rendering / clicks | `game.gd` / `ConnectionManager.gd` | headless Godot + testkit 2P |
| Privacy | `getStateSnapshotForPlayer` + schema `@filter` | privacy it in `json-bridge/core.test.ts` |

Two rules of thumb from this codebase’s actual bugs:

1. Change the **shared** layer, not one transport. If behavior differs between Colyseus and the bridge, that is a smell.
2. A function is not a feature. After adding logic, confirm a production call path reaches it. Isolation timers and stalling counters shipped defined-but-never-called.

### Mental model (keep this diagram)

```
Godot (dumb UI)                         Colyseus :2567 (legacy/dev)
  raw-ws-client.gd                        NerdiClashRoom + handlers.ts
        │                                          │
        ▼                                          │
  JSON bridge :2568  ──────────────────────┐       │
  json-bridge.ts  (rooms, lobby, rematch)  │       │
        │                                  ▼       ▼
        │                         NerdiClashGame.dispatchIntent
        │                         Zod → phase/turn guards → 2-action cap
        │                                    │
        │                          CommandDispatcher → commands/*.ts
        │                                    │
        │                    fsm · evalEngine · winEngine · modes.ts
        │                                    │
        └──────── per-viewer snapshots ◄─────┘  (100 ms, privacy-filtered)
```

### How to keep learning while developing

Before any non-trivial edit: `codegraph explore "<symbol or question>"` (server TS is indexed; GDScript is not). Then the focused test file. After: the verification loop in Phase 0. When something looks broken, debug the **earliest failing layer** (`teach.md` §8) — never the UI when the server rejected the intent.

---

## Source of truth (after Phase 1)

1. **Code** — `modes.ts`, `fsm.ts`, `winEngine.ts`, `NerdiClashGame.ts`, `messages.ts`, `card-catalog.json`
2. **`docs/gameplay-flow.md`** — how it plays, including house rules that differ from the original rulebook
3. **`docs/NerdiCard.txt`** — original design (do not “fix” it to match code)
4. **`docs/game-modes.md`** — archived OQ/design rationale, stamped shipped
5. **`teach.md` / `AGENTS.md`** — how to change and verify (local-only)
6. **`report.md`** — dated diary of *why*; never the live protocol

When prose and code disagree, **code wins**. Write the conclusion back into `report.md` so nobody re-investigates.

---

## Principles for the cleanup

1. **Verify before and after every phase.** A green `npm test` is necessary and not sufficient for deadline, reconnect, or transport-parity bugs.
2. **Surgical, not architectural.** Extract routers and snapshots. Do not carve `tick` / `settleTurnEnd` / `runForceEval`. Do not introduce HudManager autoloads.
3. **Do not delete survivor tests** to hit a line-count goal. They exist because Stryker found real holes.
4. **Do not “fix” qa-runner** by weakening server validation. `npm test` is the gate.
5. **One concern per PR / wave.** Scene-fold + hand-reconcile + Theme + router extract in one change will hide regressions.
6. **Agents get a map, not a rewrite brief.** Cheap-agent mess came from “improve the code” with no stop conditions.

---

## Phase 0 — Baseline verification (do this before any code)

Goal: a recorded snapshot of “the game as it is today” so later phases cannot silently lose behavior.

### Work

1. Record the gate:
   - `cd server && npm run typecheck && npm test && npm run test:coverage`
   - Expected today: **1124 passed / 3 skipped**, coverage **≥ 90/89/82** (last measured ~93.6 / 91.2 / 91.7).
   - `server/scripts/verify.sh` (headless Godot compile). Note: docs wrongly say `scripts/verify.sh` at repo root — the file is under `server/scripts/`.
2. Record one soak: `node tools/soak-bot/soak.mjs --matches 3 --mode nerdiclash` plus one `--no-eval` (must terminate `stalled`, not hang).
3. Optional but recommended: one 2P testkit pass (`tools/testkit-mcp/drive.mjs demo-calls.jsonl`) with the server on `:2568`.
4. Write a 15-line **Current status** block at the top of `report.md` (suite numbers, bridge primary, DB exists, `ready_inst` gone, stalling draw-all-modes, VI spare-wipe). Do not rewrite the diary.

### Gate to proceed

Typecheck clean, 1124/3, coverage floor held, soak matches terminate. If the baseline is already red, **stop and fix that** — do not start cleanup on a broken gate.

If macOS says it cannot verify `fsevents.node` (or another `.node` file) is free of malware: **do not move `node_modules` to Trash.** Restore with `cd server && npm ci`, then `xattr -d com.apple.quarantine path/to/file.node`, or allow the binary in System Settings. Vitest needs those natives.

### Stop

No production code. Status header in `report.md` is the only write.

---

## Phase 1 — Document hygiene (allowed now; first work after approval)

Goal: the files you (and the next agent) open first describe the **current** game.

### Update (living)

| File | Fix |
|------|-----|
| `README.md` | Verify path → `server/scripts/verify.sh`. Mention soak-bot, identity UUID, mutation (report-only), CI sympy non-blocking. Pin test count 1124/3 or “1100+”. |
| `docs/gameplay-flow.md` | §12 and §21: **all modes** resolve global cap as `'stalled'` draw (wave-19). Soften Colyseus table row (legacy `:2567`; product is JSON bridge `:2568`). Note VI spare-wipe (wave-22). Isolation kill band ≤1. |
| `docs/game-modes.md` | Banner: **shipped waves 13–14**. Remaining text is OQ disposition archive. Strike OQ-12 “never-emitted”. Point to `modes.ts` as live profile. |
| `AGENTS.md` | One test number (1124/3). Completed waves 1–23. Soak: wave-19 fixed the CC hang. Verify path. |
| `teach.md` / `teach.zh.md` | Verify path; completed list through 23. |
| `sympy-service/README.md` | Drop `/continuity` (removed wave-17). |
| `server/src/math/capability-matrix.md` | Default engine is `auto`. |
| `tools/soak-bot/README.md` | Add the missing one-pager (usage, `--no-eval`, “not a gate”). |

### Archive (stamp, do not delete)

- `report.md` — Current status header (Phase 0). Rest stays a ledger. Do not treat early sections as live protocol.
- `client/scripts/colyseus-verify.md` — title it historical (SDK 404 → raw-WS). Keep next to scripts.
- `.sisyphus/` — unused. Do not add new plans, indexes, or archives there. Historical wave files can stay put.

### Do not rewrite

`docs/NerdiCard.txt` stays the original rulebook. House rules live in `gameplay-flow.md` labeled as such.

### Gate

A new reader can follow Session 2 of the learning path without hitting a contradiction on DB, transport, stalling cap, or test count.

---

## Phase 2 — Dead surface (low risk)

Goal: delete things that lie to the next agent. No behavior change.

### Server

- Delete unused: `NerdiClashGame.isFull()`, `NerdiClashPhase` export.
- Delete never-wired T7: `logic/zones.ts` `moveCard`, `logic/graveyard.ts` `Graveyard` class, `logic/deck.ts` `Deck` + `seededRng` (keep **`drawFromDeck`** and `limits.ts`). Delete/fold their tests; fold `wave4-edges` draw tests into `deck.test.ts`.
- Delete unused interfaces in `shared/types.ts` (`GameRoomState` / `PlayerState` parallel universe) and `types.test.ts` that validates the unused type, not the schema.
- Rewrite stale comments that lie (`math/stubs.ts` “SymPy arrives in Wave 3”; T7/T10/T14 fiction on zones/deck). Keep load-bearing comments (deadline intercepts, parity matrix, VI spare-wipe).
- Delete local ignored probes from disk (`server/probe-*.mjs`, `m6-probe-*.mjs`, `playmatch.mjs`). Keep `stryker.config.mjs`. Keep `qa-runner.mjs` only if you still run it; it is not the gate.

### Client (comments only in this phase)

- Fix `MainGame.gd` ghosts, `_format_match_event` vs `_on_match_event` in AGENTS, RawWs default export `2567` → `2568` or drop it.
- Add missing `"stalled"` to `WIN_REASON_LABELS`.
- Stamp `colyseus-verify.md` historical (keep in `client/scripts/`).

### Gate

`npm run typecheck && npm test && npm run test:coverage` — count may drop (deleted unused-module tests) but **coverage floor must hold or rise**. Headless Godot still clean. No gameplay change.

**Done (2026-11-24):** unused `isFull` / `NerdiClashPhase`; T7 `zones.ts` + `Graveyard` + `Deck`/`seededRng` (kept `drawFromDeck`); unused `shared/types` state interfaces; local `*probe*.mjs` / `playmatch.mjs`. Gate: **1079/3**, coverage **93.84 / 91.19 / 91.71**.

---

## Phase 3 — Test navigability (no coverage loss)

Goal: a human can find the test for a behavior. **Do not delete survivor-*.**

1. Split `json-bridge.test.ts` (2484) by existing describes into `src/__tests__/json-bridge/*.test.ts` (multi-room, directory, leave-to-lobby, rematch, probe-parity, modes, classic clash, fidelity). Shared `BridgeClient` / `waitFor` helper module. Same assertions.
2. Add a 10-line header on each `survivor-*` file: “mutation pins, not the place for new behavioral tests — put those in `defense-window` / `command-semantics` / …”
3. Stop growing survivor files. New tests go in domain files.
4. Optional, only if a later phase already touches 3+ rooms tests: extract `gameInPlay` / `giveCard` into `__tests__/helpers/gameInPlay.ts`. Do not do this as its own wave.
5. Fold or delete `hello.test.ts` / `schema-smoke.test.ts` after coverage check.

### Gate

Same 1124-ish count (splits must not drop cases). Coverage floor held. `npx vitest run src/__tests__/json-bridge/` green. If survivor files are only *headed*, not moved: `npm run test:mutants` is **not** required.

**Done (2026-11-24):** `json-bridge.test.ts` split into `src/__tests__/json-bridge/` (core, multi-room, directory, leave-to-lobby, rematch, probe-parity, modes, classic-clash, fidelity) plus `harness.ts`. All 69 bridge cases kept. `survivor-*` files headed as mutation pins. `hello.test.ts` folded into `app-config.test.ts`. `schema-smoke.test.ts` deleted (real schema round-trip already lives in `schema.test.ts`). Item 4 (gameInPlay helper) not done — later phase only. Gate: **1078/3** (the −1 is schema-smoke), coverage **93.84 lines / 91.71 funcs / 91.27 branches**.

---

## Phase 4 — Surgical server splits

Goal: `NerdiClashGame` stays the kernel. Two extracts that are routing/presentation, not rules.

1. Extract `toCommandIntent` + `unroutedPlayCardReason` + `boardOwnerId` → `rooms/intent-router.ts`.
2. Extract `getStateSnapshot` / `getStateSnapshotForPlayer` → `rooms/snapshot.ts`. Privacy rules live only there.
3. Replace default-room `game`/`clients` getters with a test helper (`slot(name)` / peek `slots`), then delete the getters.
4. **Do not** extract `tick`, `settleTurnEnd`, `runForceEval`, `runStallingForceEval`, `dispatchIntent` guards.

### Gate (this is a rules-adjacent change)

- `npx vitest run src/__tests__/commands/command-matrix.test.ts src/__tests__/rooms/play-card-routing.test.ts src/__tests__/rooms/vi-playability.test.ts`
- Privacy it in `json-bridge/core.test.ts` (opponent must not see `hand` / `trapCardId` / `evalLegal` / `drawsRemaining`)
- `defense-window`, `stalling-force-eval`, `draw-deadline`, `variable-isolation`, `bridge-authority`
- Full `npm test` + coverage
- One soak `--matches 3 --mode nerdiclash`

**Done (2026-11-24):** `toCommandIntent` / `unroutedPlayCardReason` / `boardOwnerId` live in `rooms/intent-router.ts`. Snapshots and the privacy strip live in `rooms/snapshot.ts`. Default-room `game`/`clients` getters are gone; tests use `slot()`. `tick` / `settleTurnEnd` / `runForceEval` stayed in the kernel. Gate: 1078/3, coverage 93.84 lines / 91.74 funcs / 91.28 branches, soak 3 nerdiclash matches all reached `game_over`.

---

## Phase 5 — Client archaeology (UI, not a new architecture)

Goal: `game.gd` becomes an orchestrator again. **Do not** create HudManager / EventFeedService autoloads. Godot coupling is the scene tree.

Do as **separate PRs**:

1. **Promote code-built widgets into `game.tscn`** (lobby row, defense banner, target bar, rematch, badges). Delete `_build_*` + `move_child` index pinning. Highest-value, lowest-philosophy change.
2. **Split error vs match feed.** `ErrorModal` for `error` frames only. Dedicated last-N-lines feed for `game_event`. Handle `defense_resumed` in the feed.
3. **Hand reconciliation** by `card_id` (same pattern as `_board_row_cache`). Stops 10 Hz `queue_free` of every card (kills hover/focus).
4. **HUD gaps:** play-phase countdown (30s already on the wire); `"stalled"` reason (if not done in Phase 2); optional stalling counters + graveyard strip.
5. **Optional** only if `game.gd` is still > ~1200 lines after (1): extract `_on_card_clicked` to a RefCounted `CardIntentRouter` (no Node, takes GameModel + send callback). Optional PackedScenes: `TargetBar.tscn`, `DefenseBanner.tscn`.
6. **Do not** in this phase: Theme redesign, layout rewrite, fullscreen change, “first active board” → full targeting for every card (product call, not cleanup).

### Gate (client has almost no unit tests — this is the substitute)

- `server/scripts/verify.sh` headless scene check (not `--check-only`).
- `bash client/tools/run_screenshots.sh` — connect row, construction, play, gameOver.
- **Testkit smoke** (required for this phase): join → build → draw total 2 → one play → defense window. If (1) or (5) touched routing: VI strike (`derivative`/`limit` → opp_board + variable) and composition two-board pick.
- Reconnect recipe if ConnectionManager flags are touched: `ws_close` → auto-retry reclaim, hand intact. **Do not “simplify” CM flags** without this.

**Done (2026-11-24):** lobby row, defense banner, target bar, rematch, mode/isolation badges, countdowns, and the event feed are nodes in `game.tscn`. `_build_*` and index-pinning `move_child` calls are gone. Errors stay on `ErrorModal`; match lines stay on `EventFeed` (including `defense_resumed`). Hand buttons reconcile by `card_id`. Play countdown and `"stalled"` were already on the HUD; this pass added quiet-turn counters (0/5 and 0/20) and a discard line. `CardIntentRouter` was not extracted — click routing still reads the target bar and the feed, and pulling it out would be a new object with a wide callback surface. ConnectionManager flags were not touched. Headless scene check clean.

---

## Phase 6 — Dual-transport decision (product call)

Colyseus `:2567` costs ~550 src lines (`NerdiClashRoom` + `handlers`) plus ~1480 Colyseus-only tests, and a **second validation surface** that will drift. Schema (`@colyseus/schema`) stays either way — the bridge uses it as in-memory state.

**Recommended default: freeze, then thin.**

- Document `:2567` as “dev/parity, not product.” Do not add lobby/rematch/stats to it.
- Thin `handlers.ts` to Zod parse → `dispatchIntent`. Delete `requirePhase` / `requireTurnOwner` / `requireCard` / `requireTarget` / `drawChoiceTotal` so the game is the only authority. That removes the parity matrix.
- Optional later: `startColyseus: false` analog to `startBridge`, or retire the room and keep `@colyseus/schema`.

**If you want to retire it in this cleanup:** delete `NerdiClashRoom.ts`, `handlers.ts`, Colyseus-only tests (`handlers`, `survivor-handlers`, `survivor-room`, `wave4-lifecycle`), `@colyseus/command`. Keep schema. This is a dedicated wave with its own coverage rebaseline — not mixed with Phase 4.

### Gate

- If thinned: `handlers.test.ts`, `bridge-authority.test.ts`, `survivor-handlers.test.ts`, full `npm test`.
- If retired: coverage floor rebaseline (expect a drop of Colyseus-only lines; remaining src coverage should rise). Bridge suite + soak unchanged.

**Done (2026-11-24), option A:** `:2567` stays. `handlers.ts` is Zod parse → `dispatchIntent` / `requestEndTurn`. `requirePhase`, `requireTurnOwner`, `requireCard`, `requireTarget`, `requireBoard`, `drawChoiceTotal`, and `requirePendingTrigger` are gone. The parity-matrix comment in `dispatchIntent` is gone with them. Lobby, rematch, and stats were not added to Colyseus. Gate: **1028/3** (the drop is deleted preflight pins), coverage **93.75 lines / 91.50 funcs / 91.18 branches**.

---

## Phase 7 — Verification and QA campaign (required, not optional)

This phase exists so cleanup cannot ship on “tests still pass.” It is a **behavior pin**, not a file pin.

### 7a. Merge-blocking (every phase already ran these; re-run as a bundle)

1. `cd server && npm run typecheck && npm test && npm run test:coverage`
2. `server/scripts/verify.sh`
3. Mode matrix: at least one automated path each for `nerdiclash` / `variable_isolation` / `classic_clash` (already in vitest — confirm they still run, do not skip).
4. Privacy: opponent snapshot still strips hand / trap / advisory flags.
5. Turn-end exactly once: stalling tests still pin `settleTurnEnd` call sites.

### 7b. Must add because cleanup touched client and/or kernel

6. **Testkit 2P recipe** (commit a JSONL under `tools/testkit-mcp/`):
   - join with names + identity
   - construction (multi-var in VI)
   - draw exact-2
   - play offensive → defense window (negate or pass)
   - rematch vote
   - `ws_close` reclaim mid-match
7. **Soak sanity:** `--matches 5 --mode nerdiclash`, `--matches 3 --mode variable_isolation`, `--matches 3 --mode classic_clash`, plus `--no-eval` once. All must `game_over` (natural or `stalled`). No STEP_CAP.
8. **Screenshot fixtures** extended: `draw`, `defense`, `winReason: stalled`, isolation badge. Not pixel-gated; they are a human visual pin.

### 7c. Selective / expensive (run if the matching layer moved)

9. `npx stryker run --mutate "src/rooms"` (or `src/commands` / `src/logic`) after Phase 4. Pin literals (`=== 2`, `> 2×`, `<= isolationMaxVars`). Report-only; do not invent a CI threshold in this cleanup.
10. `./server/scripts/test-with-sympy.sh` if integral/limit/hybrid routing moved.
11. Re-read `teach.md` §5 failure patterns against the full diff (lifecycle one-path, presence vs type, private ids, `card.value ?? 0`, throws in the serialized lane).

### 7d. Explicitly not a signal

- `qa-runner.mjs` pass/fail. If it fails, reproduce with a typed `ws` wait or vitest.
- Coverage going up because we deleted unused modules. That is fine; coverage going down on **remaining** src is not.
- Headless Godot with no SCRIPT ERROR. That only proves compile.

### 7e. Client test gap — close the cheap hole, not GUT

Godot has zero unit tests. Do not introduce a GDScript test framework in this cleanup. Do:

- Headless **label smoke**: instantiate `game.tscn`, inject a fixture snapshot, assert `Phase:` / HP / mode badge / trap text. Runs under `--headless` (text, not pixels).
- Keep testkit as the 2P gate.
- Extend screenshot fixtures (7b.8).

### Campaign pass criteria

| Check | Pass |
|-------|------|
| typecheck | clean |
| vitest | ≥ baseline count, 3 skips only (SymPy live) |
| coverage | floor held on remaining src |
| verify.sh | headless Godot clean |
| soak 5+3+3+no-eval | all terminate |
| testkit JSONL | all steps pass |
| privacy | still stripped |
| VI spare-wipe | still spares ≤ isolationMaxVars boards |
| stalled draw | still emits `winReason: 'stalled'` at global cap in all modes |

Fail any of these → do not call the cleanup done. Fix or revert the phase that broke it.

**Done (2026-11-24).** `server/scripts/verify.sh` green: typecheck clean, vitest **1028 passed / 3 skipped**, coverage **93.75 lines / 91.50 funcs / 91.19 branches** (floor 90/89/82), headless Godot clean. Privacy strip, VI spare-wipe, and `'stalled'` at the global cap stayed covered by that suite. `tools/testkit-mcp/campaign-2p.jsonl` passed on the JSON bridge: named Variable Isolation join, multi-var construction, exact-2 draw, offensive into a defense pass, mid-match `ws_close` reclaim, Flux Delta strike, `winReason: variable_isolation`, both rematch votes back to construction. Soaks in the same session (nerdiclash ×5, variable_isolation ×3, classic_clash ×3, `--no-eval` ×1) all reached `game_over` with no STEP_CAP. Headless label smoke printed `LABEL_SMOKE_OK`. Screenshot fixtures include `stalled` and `isolation`. Stryker `--mutate src/rooms` was not re-run (report-only, no new threshold). Live SymPy was not re-run; integral/limit routing changed file, not behavior. Phase 8 is the ongoing workflow, not another cleanup wave.

---

## Phase 8 — How you continue development (so cheap agents don’t re-mess it)

After the cleanup, new work should look like waves 10–15, not “improve the code.”

1. **One concern per change.** Spec the invariant in a sentence (`draw_cards` totals 2; `settleTurnEnd` once; privacy strip).
2. **Point at the table in Session 4.** If an agent starts editing `game.gd` to fix a win condition, stop it.
3. **Write the test in the domain file**, not in `survivor-*`.
4. **Verification loop** for every change:
   - focused vitest
   - `npm test` if it touched `logic/` / `commands/` / `NerdiClashGame` / `json-bridge`
   - headless Godot if it touched `client/`
   - testkit if it touched ConnectionManager, card routing, or targeting
   - soak `--no-eval` if it touched stalling / wins / eval
5. **Do not** code-build new HUD into `game.gd` to “avoid touching the scene.” Put nodes in `game.tscn`.
6. **Do not** add probe scripts under `server/`. Add a vitest, or a testkit JSONL, or a soak flag.
7. **Update `teach.md` §5** when a new failure pattern appears. That file is how you (and agents) remember.
8. Catalog stays frozen at 30 for v1. New cards are a product decision, not a cleanup.

---

## Suggested order and effort

| Phase | Effort | Risk | When |
|-------|--------|------|------|
| 0 Baseline | 1 session | none | First |
| 1 Docs | 1 session | none | First (can start on approval) |
| 2 Dead surface | 1 session | low | After 0 |
| 3 Split bridge tests | 1 session | low | After 0 |
| 4 Server extracts | 1–2 sessions | medium | After 2–3 |
| 5 Client (PRs 1→4) | 3–5 sessions | medium | Parallel with 4 if people/agents split |
| 6 Transport | 1 session (thin) or 2 (retire) | high if retire | After 4; needs your call |
| 7 QA campaign | 1–2 sessions | — | After 4+5, before calling done |
| 8 Workflow | ongoing | — | Always |

Phases 2–3 are independent. Phase 4 and Phase 5.1 are independent. Phase 7 is the merge gate for the whole cleanup, not a per-file afterthought.

**Default recommendation:** 0 → 1 → 2 → 3 → 4 → 5.1–5.3 → 6 thin (not retire) → 7. Defer 5.4–5.5 and Colyseus retirement unless you want them.

---

## What the cleanup will not do

- Rewrite Godot onto a new UI framework / rewrite state off Colyseus Schema.
- Merge ConnectionManager into `game.gd`.
- Extract `tick` / `settleTurnEnd` / `runForceEval` “for testability.”
- Delete `survivor-*` tests.
- Trust or “fix” `qa-runner.mjs` as server truth.
- Unify rematch/lobby onto Colyseus unless a second client needs it.
- Lower the coverage floor so a deletion looks green.
- Implement construction `variableIds` / `numberCardIds` economy (documented dead wire; product, not cleanup).
- Add GUT / a Godot unit-test framework as a prerequisite to cleanup.

---

## Decision for you

One product call forks Phase 6:

- **A (recommended):** Keep Colyseus `:2567` as frozen dev transport; thin handlers to Zod → `dispatchIntent`.
- **B:** Retire the Colyseus room this cleanup (keep `@colyseus/schema`). Dedicated wave, coverage rebaseline.

Everything else can proceed on the default path without a further call. After you approve, I start Phase 1 (docs) and can run Phase 0’s baseline commands in the same session.
