# Soak bot

Plays **both seats** of a real match on the JSON bridge (`ws://localhost:2568`) with a competent policy: build, draw, eval when an Evaluate card + Anchor are available, addBoard→composition / offense / trap, defend with shield, pass otherwise.

This is a **pacing / termination tool**, not the merge gate. `cd server && npm test` is authoritative.

## Usage

Server must already be listening on `:2568` (`cd server && npm run dev`).

```bash
# from repo root
node tools/soak-bot/soak.mjs --matches 5 --mode nerdiclash
node tools/soak-bot/soak.mjs --matches 3 --mode variable_isolation
node tools/soak-bot/soak.mjs --matches 3 --mode classic_clash
node tools/soak-bot/soak.mjs --matches 1 --no-eval   # never eval → global cap → 'stalled' draw
```

Flags: `--matches N` `--mode nerdiclash|variable_isolation|classic_clash` `--room name` `--url ws://localhost:2568` `--prefer-compose` `--verbose` `--no-eval`.

Exit 0 on clean completion. Writes `tools/soak-bot/last-run.json`.

Wave-18 found classic_clash matches that never ended after the global cap. Wave-19 made every shipped profile resolve that cap once as `winReason: 'stalled'`. `--no-eval` is the regression harness for that path.
