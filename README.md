# SAIHM token benchmark

A small, **reproducible, offline** benchmark for one question: *how many context/input tokens does an AI agent burn re-sending its history every turn, versus recalling a compact memory instead?*

It runs in seconds, makes **no model API calls** (so it costs nothing and is deterministic), and you can point it at your own session.

## Result (representative scenario: a multi-session coding assistant, 18 turns)

| Session length | Naive (resend transcript) | SAIHM (recall memory) | Reduction |
|---:|---:|---:|---:|
| 5 turns | 1,628 | 605 | **62.8%** |
| 10 turns | 6,091 | 1,273 | **79.1%** |
| 15 turns | 13,175 | 2,023 | **84.6%** |
| 18 turns | 18,688 | 2,632 | **85.9%** |

Context tokens only. The longer the session, the bigger the gap — because resending the full transcript grows roughly **O(N²)** across N turns, while recalling a bounded set of memory cells stays roughly **O(N · cap)**.

Reproduce it:

```bash
npm install
node benchmark.mjs
```

## What it measures

Each turn of an agent loop is a separate model call that re-sends context. We sum the **input/context tokens across all turns** under two strategies, tokenizing with `gpt-tokenizer` (cl100k_base, the GPT-4 BPE):

1. **Naive** — every turn sends the system prompt + the *entire growing transcript* + the new user message.
2. **SAIHM** — every turn sends the system prompt + a *small set of recalled memory cells* (capped) + the new user message. The raw transcript is never resent; durable facts (decisions, conventions, file paths) live in memory and are recalled on demand.

`scenario.json` is a realistic build-a-feature session across three sittings, where decisions ("we chose Recharts", "store UTC", "named exports only") accumulate and later turns need to recall them.

## Honesty notes

- **Input tokens only.** Output tokens are identical under both strategies and are not counted. The win is on the context you pay to resend.
- **Selection is stated, not performed.** The cells recalled at each turn are pre-specified in the scenario file and truncated by `--recall-cap`. This measures the token arithmetic of a stated selection policy — full-transcript resend versus a bounded recall set — and *not* whether a memory layer picks the right cells. Those are separate claims and this benchmark only supports the first.
- **No provider calls, so no cached-token dimension.** Nothing here is billed or measured against an API; the only imports are `node:fs` and a tokenizer. That makes the result immune to prompt-cache effects, and equally means it cannot demonstrate an *observed* saving on a live workload. Note also that the naive baseline resends a strictly append-only prefix, which is the shape prompt caching serves best — so on a warm cache the *cost* gap is narrower than the *token* gap shown here. Distinguishing the two needs provider usage fields (`prompt_tokens`, cached-token counts) on the same trace, which this harness does not attempt.
- **It scales with your workload.** Short sessions save less (≈63% at 5 turns); long agent sessions save more. Your mileage depends on session length and how compact your memory cells are.
- **Representative, not cherry-picked.** The scenario is synthetic but ordinary; the reduction is a direct consequence of not resending history, not a tuned constant. **Run it on your own transcript** to see your number:

```bash
node benchmark.mjs --file your-session.json    # same schema as scenario.json
node benchmark.mjs --recall-cap 4              # change how many cells are recalled per turn
```

Output includes a **per-step breakdown** — context tokens before and after memory selection, for every turn, alongside the cumulative totals. The per-turn figures sum exactly to the headline number; they are the same measurement at two resolutions. Early turns can show a *negative* reduction, because the recall arm carries a fixed memory addendum the naive arm does not and only pays for itself once the transcript outgrows it.

## Why it matters

In real agentic loops the dominant cost is re-feeding context every call — the reason long Claude Code / Cursor / agent sessions get expensive and eventually overflow the window. A sovereign memory layer turns that quadratic resend into a bounded recall.

SAIHM is that memory layer: persistent across sessions, portable across models, and erasable by destroying the key. See the runnable demos at https://citw2.github.io/saihm-demos/ and join at https://saihm.coti.global/join.

## Part of SAIHM

This benchmark measures the memory layer shipped in these packages:

- [@saihm/mcp-server-pro](https://github.com/SAIHM-Admin/saihm-mcp-server-pro) — the production sealing client ([npm](https://www.npmjs.com/package/@saihm/mcp-server-pro)).
- [@saihm/client-pro](https://github.com/SAIHM-Admin/saihm-client-pro) — post-quantum client crypto ([npm](https://www.npmjs.com/package/@saihm/client-pro)).
- [@saihm/mcp-server](https://github.com/SAIHM-Admin/saihm-mcp) — the open MCP thin-client ([npm](https://www.npmjs.com/package/@saihm/mcp-server)).

Runnable demos: https://citw2.github.io/saihm-demos/ · Join the protocol: https://saihm.coti.global/join

## License

Apache-2.0 © SAIHM
