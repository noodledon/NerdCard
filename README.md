# NerdCard

A mathematically-driven strategic card game where players construct functions, manipulate expressions, and attack each other's math. The live MVP is **NerdiClash**, a 2-player authoritative-server mode.

> How to play: `docs/how-to-play.html` · Rules: `docs/gameplay-flow.md` · Next build: `plan.md` · Diary: `report.md`

## Stack

| Layer | Tech | Role |
|-------|------|------|
| Server | Node.js + TypeScript + Colyseus | Authoritative rules engine |
| Math | mathjs + optional SymPy service | Local math (pure-TS polynomial integrate/limit) plus symbolic integration, limits, RREF, and rank |
| Client | Godot 4.7 + GDScript | Dumb UI — renders server state, sends intents |
| Tests | vitest | Server-side unit/integration tests |

## Quick start

### Server

```bash
cd server
npm install
npm run dev          # Colyseus on :2567 + JSON bridge on :2568
```

Wait for:

```
NerdiClash server listening on :2567
[JsonBridge] Listening on ws://localhost:2568
```

### Tests

```bash
cd server
npm run typecheck    # tsc --noEmit
npm test             # vitest (1028 passed / 3 skipped — SymPy live-service)
npm run test:coverage # vitest + v8 coverage gate (lines/stmts 90, funcs 89, branches 82)
./scripts/verify.sh  # typecheck + test + coverage + headless Godot scene check
                     # (Godot is local-only; CI runs the three server commands)
```

Live 2P / pacing (not the merge gate): `node tools/soak-bot/soak.mjs --matches N --mode nerdiclash` (add `--no-eval` to skip voluntary evals; the match must still reach `game_over`). The committed two-client pin is `node tools/testkit-mcp/drive.mjs tools/testkit-mcp/campaign-2p.jsonl` with the server already on `:2568`. Mutation testing is report-only: `cd server && npm run test:mutants`. Each Godot install also sends a client-generated identity UUID (`user://identity.cfg`) on join for lobby stats.

### SymPy mode

Normal development auto-prefers a running SymPy service (`USE_SYMPY` unset → `auto` mode: SymPy per call, math.js fallback, 30s circuit-breaker). `USE_SYMPY=true`/`required` forces strict SymPy-only routing for integrate/limit/rref/rank; `false`/`off` forces math.js. `SYMPY_URL` defaults to `http://localhost:2569`. Tests pin `off` unless run via `test-with-sympy.sh`.

```bash
python -m venv sympy-service/.venv
sympy-service/.venv/bin/pip install -r sympy-service/requirements.txt
```

Three entry points, by intent:

```bash
cd server
npm run dev                          # everyday dev — mathjs only, no Python needed
npm run dev:sympy                    # SymPy dev stack — boots uvicorn :2569 plus
                                     # tsx watch under USE_SYMPY=true; Ctrl-C or
                                     # dev-server exit tears down both
./server/scripts/test-with-sympy.sh  # one-shot check — service + full vitest
                                     # suite under SymPy, then teardown
```

`dev:sympy` exits non-zero with the setup commands above if the venv is missing — it never falls back to mathjs silently.

To run the application stack containerized:

```bash
docker compose up --build
```

Compose enables `USE_SYMPY=true`, starts SymPy on `:2569`, and waits for its health check before starting Node.

### Client

`godot` is not on PATH. The binary is expected at:

```bash
/Applications/Godot.app/Contents/MacOS/Godot
```

This path is also configured in `opencode.json` for the Godot MCP servers.

```bash
GODOT="/Applications/Godot.app/Contents/MacOS/Godot"
"$GODOT" --path client/                    # play
"$GODOT" --path client/ --editor           # edit
"$GODOT" --headless --path client/ --import  # re-import after asset/script changes
```

Main scene: `client/game.tscn`. It hosts `scenes/Lobby.tscn` (the seat) and `scenes/Table.tscn` (the match). Portrait cards are `scenes/CardFace.tscn`. `game.gd` wires both screens and sends intents; the server still decides whether a play is legal. Autoloads: `GameModel`, `ConnectionManager`, `Sfx`. `TestKit` is registered and stays inert unless the process is launched with the testkit env vars.

## Architecture

- **Authoritative server.** The client never validates rules; it only renders state and sends intents like `play_card` or `eval_function`.
- **Two transports, one game core**
  - Colyseus native: `ws://localhost:2567`, room `nerdiclash` — dev/parity, not product. Single room. Handlers only Zod-parse and forward to the game. Do not add lobby, rematch, or stats (matches do still persist). The shipped client does not use it.
  - JSON WebSocket bridge (what Godot uses): `ws://localhost:2568` — the product surface: rooms, lobby, reconnect, rematch, stats.
- **Join handshake (bridge):** client sends `join_room` → server replies `joined` with `sessionId`, `role`, and a `reconnectToken`; rejoin requires the `sessionId` + token pair. A ~10s WS heartbeat drops dead sockets and frees their seats.
- **Wire protocol:** gameplay intents are validated against `server/src/shared/messages.ts` (Zod) and serialized through a per-game queue. The client message types are `build_function`, `play_card`, `draw_cards`, `set_trap`, `play_defense`, `eval_function`, `force_eval`, `end_turn`, and `leave_room`. Server→client: `state_snapshot`, `game_event`, `defense_resumed`, and a dedicated `game_over` frame on win.
- **State snapshots** stream every 100ms from `rooms/snapshot.ts` and hide the opponent's hand/deck/trap card (opponent sees a `trapSet` boolean instead).
- **Client shell.** The lobby and the felt table are separate scenes under `game.tscn`. Clicks leave through `ConnectionManager.send_intent`. Card plays are routed in `rooms/intent-router.ts`.
- **Match store:** finished matches persist to a local SQLite file (`server/data/nerdicard.db`, `node:sqlite` — no extra dependency; `NERDICARD_DB` env overrides, `:memory:`/`off` supported). Lobby-level `get_stats {identity?|name?}` → `stats {name, you, recent, top}` — W/L/D keyed by a stable client `identity` UUID (name fallback), recent matches with opponents, and a wins leaderboard. The client shows it under the room list (name field on the connect row sets `join_room.displayName`).

## Project layout

```
server/src/
  logic/          # Rules, eval, win, decks, FSM
  commands/       # Intent handlers / command dispatch
  state/schema.ts # Colyseus Schema definitions
  shared/messages.ts # Zod wire contracts
  shared/types.ts    # Shared TS types
  json-bridge.ts  # Godot-facing WebSocket bridge
  rooms/          # NerdiClashGame, intent-router, snapshot, Colyseus shell
  data/           # Card catalog
  math/           # math.js engine and optional SymPy adapter

client/
  game.gd         # Host: lobby + table, click routing, render from snapshots
  game.tscn       # Main scene
  scenes/         # Lobby, Table, CardFace, PlayerPanel
  scripts/        # Widgets, GameModel, ConnectionManager, raw WebSocket
  shaders/        # Paper and felt
  fonts/          # Newsreader, Inter, IBM Plex Mono
  project.godot   # Autoloads, main scene, display settings

docs/
  how-to-play.html # Player-facing match loop
  gameplay-flow.md # Rules explainer
  game-modes.md    # Mode profiles

sympy-service/     # FastAPI/SymPy calculator service

plan.md                  # Roadmap (cleanup, the table, and First Match are done)
nerdicard-table-v3.html  # Reading-room visual reference for the table
```

## Development workflow

Server changes:

```bash
cd server
npm run typecheck && npm test
```

GDScript changes — verify via full scene run, not `--check-only` (autoload references fail in isolated checks):

```bash
timeout 6 "$GODOT" --headless --path client/ 2>&1 | grep -iE "SCRIPT ERROR|Compile Error|node not found"
```

Kill stuck server ports:

```bash
lsof -ti :2567 :2568 | xargs kill -9
```

Run focused server tests:

```bash
npx vitest run src/__tests__/logic/deck.test.ts
npx vitest run --testNamePattern="schema"
```

## Key constraints

- **Expressions are strings on the wire.** `Board.expression` and card payloads are math.js strings; math.js `Node` objects are never stored in Colyseus Schema.
- **HP is `hp10`** (integer ×10). Display = `hp10 / 10`. Starting HP is `0`; you gain HP by evaluating functions.
- **Schema ≤64 fields per class** — nest sub-schemas instead of flattening.
- **TypeScript `strict: true`** — no ESLint/Prettier; quality gate is `tsc --noEmit` + vitest.
- **Decorators:** `experimentalDecorators` + `useDefineForClassFields: false` (required for `@colyseus/schema`).
- **Colyseus Godot SDK unavailable for Godot 4.7** — the client uses a custom raw WebSocket client (`client/scripts/raw-ws-client.gd`), the only client transport; the `ColyseusConnection.gd` stub was removed.
- **SymPy is auto-preferred when running.** Default `auto` mode uses it per call with math.js fallback; `USE_SYMPY=true` forces strict, `false` disables; endpoint via `SYMPY_URL`.

## How to learn this repo

1. Play a 2P match (server `:2568`, two Godot clients). The first screen is the lobby; the match is the table.
2. Read `docs/how-to-play.html`, then `docs/gameplay-flow.md`. `teach.md` §§1–2, 2.5, 5, 6 is the local field guide (invariants, eight code spots, failure patterns) when you have it.
3. Trace one intent (`draw_cards`) from `game.gd` → `json-bridge.ts` → `NerdiClashGame.dispatchIntent` → `rooms/snapshot.ts` → `_render_from_model`.
4. Before editing: `codegraph explore "<symbol>"` (server TS). After: focused vitest, then `npm test` if you touched rules or the bridge.

Cleanup, the table client, and First Match are done. `plan.md` is the roadmap. `.sisyphus/` tickets are historical and finished.

## Notes

- The official `qa-runner.mjs` exists for bridge smoke tests but has known runner-side issues; `npm test` is the authoritative gate.
- `client/tools/run_screenshots.sh` generates UI screenshots but the `client/tools/` directory is gitignored.
- `teach.md` and `AGENTS.md` are local-only and gitignored. `report.md` is a dated diary, not the spec. `.sisyphus/` is unused historical material. The living roadmap is `plan.md` at the repo root.
