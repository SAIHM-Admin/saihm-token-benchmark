#!/usr/bin/env node
// SAIHM token benchmark — measures CONTEXT/INPUT tokens for an agent session two ways:
//   (1) naive  : every turn re-sends system prompt + the full growing transcript + the new user turn
//   (2) SAIHM  : every turn sends system prompt + a small set of recalled memory cells + the new user turn
// Deterministic. Offline. $0 — no model API calls; we only TOKENIZE context strings.
// Tokenizer: gpt-tokenizer (cl100k_base BPE — the GPT-4 / widely-used encoding).
//
// Honesty notes:
//  - This compares INPUT/CONTEXT tokens, which is the part SAIHM reduces. Output tokens are identical
//    under both strategies and are NOT counted here.
//  - In real agentic loops each turn is a separate model call that re-sends context, so cumulative
//    input tokens (summed across turns) is the real cost driver. That is what we sum.
//  - The savings scale with session length and how compact your memory cells are. Short sessions save
//    less; long sessions save more (naive grows ~O(N^2); recall stays ~O(N*cap)).
//  - Bring your own transcript:  node benchmark.mjs --file your-session.json   (same schema as scenario.json)

import { readFileSync } from 'node:fs';
import { encode } from 'gpt-tokenizer';

const tok = (s) => encode(s).length;
const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };

const file = arg('--file', new URL('./scenario.json', import.meta.url).pathname);
const recallCap = parseInt(arg('--recall-cap', '6'), 10);
const sc = JSON.parse(readFileSync(file, 'utf8'));

const sys = sc.system || '';
const mem = sc.memoryAddendum || '';
const facts = sc.facts || {};
const turns = sc.turns || [];

// Both arms are computed PER TURN and the cumulative figures are summed from
// those arrays, so the headline reduction and the per-step breakdown printed
// below are arithmetically the same numbers at two resolutions — one cannot
// drift from the other.

// (1) naive: system + full transcript so far + current user, every turn
function seriesNaive(upto) {
  const out = [];
  const hist = [];
  for (let t = 0; t < upto; t++) {
    const ctx = [sys, ...hist, `User: ${turns[t].user}`].join('\n');
    out.push(tok(ctx));
    hist.push(`User: ${turns[t].user}`, `Assistant: ${turns[t].assistant}`);
  }
  return out;
}

// (2) SAIHM: system + memory addendum + recalled cells (capped) + current user, every turn. No transcript resend.
function seriesSaihm(upto, cap) {
  const out = [];
  for (let t = 0; t < upto; t++) {
    const ids = (turns[t].recall || []).slice(0, cap);
    const cells = ids.map((id) => `- ${facts[id] ?? id}`).join('\n');
    const ctx = [sys, mem, cells, `User: ${turns[t].user}`].join('\n');
    out.push(tok(ctx));
  }
  return out;
}

const sum = (a) => a.reduce((x, y) => x + y, 0);
const costNaive = (upto) => sum(seriesNaive(upto));
const costSaihm = (upto, cap) => sum(seriesSaihm(upto, cap));

const pct = (n, s) => ((n - s) / n) * 100;
const N = turns.length;
const naiveSeries = seriesNaive(N);
const saihmSeries = seriesSaihm(N, recallCap);
const naive = sum(naiveSeries);
const saihm = sum(saihmSeries);

console.log(`SAIHM token benchmark — ${sc.name || file}`);
console.log(`turns=${N}  recall-cap=${recallCap}  tokenizer=gpt-tokenizer (cl100k_base)\n`);
console.log(`context tokens, naive full-transcript resend : ${naive.toLocaleString()}`);
console.log(`context tokens, SAIHM memory (recall)        : ${saihm.toLocaleString()}`);
console.log(`reduction                                    : ${pct(naive, saihm).toFixed(1)}%\n`);
console.log('sensitivity by session length (turns -> reduction):');
for (const k of [...new Set([5, 10, 15, N])].filter((v) => v <= N)) {
  const n = costNaive(k), s = costSaihm(k, recallCap);
  console.log(`  ${String(k).padStart(3)} turns : naive ${n.toLocaleString().padStart(9)}  saihm ${s.toLocaleString().padStart(7)}  -> ${pct(n, s).toFixed(1)}%`);
}
// Per-step breakdown: context tokens before and after memory selection, per turn.
// The aggregate alone cannot show WHERE a reduction accrues — early turns can be
// negative, because the SAIHM arm carries a fixed memory addendum the naive arm
// does not, and it only pays for itself once the transcript outgrows it.
//
// These are LOCAL tokenizer counts, not provider-reported usage. There is
// deliberately no cached-token column: the benchmark makes no API calls, so a
// prompt-cache hit cannot flatter (or distort) any number here. Distinguishing a
// context-reduction saving from a cache-hit saving needs provider usage fields
// on the same trace, which is a measurement this harness does not attempt.
console.log('\nper-step context tokens (before -> after memory selection):');
console.log('  turn     naive     saihm  reduction   cells');
for (let t = 0; t < N; t++) {
  const cells = Math.min((turns[t].recall || []).length, recallCap);
  console.log(
    `  ${String(t + 1).padStart(4)}` +
    `${naiveSeries[t].toLocaleString().padStart(10)}` +
    `${saihmSeries[t].toLocaleString().padStart(10)}` +
    `${pct(naiveSeries[t], saihmSeries[t]).toFixed(1).padStart(10)}%` +
    `${String(cells).padStart(8)}`
  );
}

console.log('\nMeasures INPUT/CONTEXT tokens only (output tokens are unchanged). Run with your own --file to verify.');
