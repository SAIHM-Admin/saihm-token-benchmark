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

// (1) naive: system + full transcript so far + current user, every turn
function costNaive(upto) {
  let total = 0;
  const hist = [];
  for (let t = 0; t < upto; t++) {
    const ctx = [sys, ...hist, `User: ${turns[t].user}`].join('\n');
    total += tok(ctx);
    hist.push(`User: ${turns[t].user}`, `Assistant: ${turns[t].assistant}`);
  }
  return total;
}

// (2) SAIHM: system + memory addendum + recalled cells (capped) + current user, every turn. No transcript resend.
function costSaihm(upto, cap) {
  let total = 0;
  for (let t = 0; t < upto; t++) {
    const ids = (turns[t].recall || []).slice(0, cap);
    const cells = ids.map((id) => `- ${facts[id] ?? id}`).join('\n');
    const ctx = [sys, mem, cells, `User: ${turns[t].user}`].join('\n');
    total += tok(ctx);
  }
  return total;
}

const pct = (n, s) => ((n - s) / n) * 100;
const N = turns.length;
const naive = costNaive(N);
const saihm = costSaihm(N, recallCap);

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
console.log('\nMeasures INPUT/CONTEXT tokens only (output tokens are unchanged). Run with your own --file to verify.');
