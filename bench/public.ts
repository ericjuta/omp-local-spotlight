// bun bench/public.ts [--json] — read locked npm sources as data, never execute them.
import { recorded } from './public-scores.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { plan } from '../src/shape.ts';

const files = {
  receiver: ['ws/lib/receiver.js', 'f649de29a73c072f9e4d1c283b14e874a2528f357cf1ba921803da41893093b0'],
  sender: ['ws/lib/sender.js', 'b343e24310aeb924e713767fb7cd445bccf4f3cc3504ceb2c56ce76b89c1cf45'],
  client: ['ws/lib/websocket.js', '80be452383aab2073f632abf3825f61454e458fc6487b05d770ee15bb0ff5a23'],
  inflate: ['ws/lib/permessage-deflate.js', '0ae32d7dda0ce24d9db8ee36ecfa24204e2a03b6596cd922a81a25e7a2dc4ffd'],
  style: ['yaml/dist/stringify/stringifyString.js', '4113b71a9c4c087a197f71452794a6acb9929111f569c973ff4efe7caee8f777'],
  scalar: ['yaml/dist/compose/resolve-block-scalar.js', 'af562e2e3cd7ee7b3cb9342984177f6b5c77de73121e87695db3ff635e12d152'],
  wrap: ['wrap-ansi/index.js', 'b63b3245e7ea7646b4637671afd3e4e59a05e5f25d41205c0d8e758b1f11c1c5'],
} as const;

// One-based implementation evidence, not injected sentinels. Keep labels out of both rankers.
const tasks: [string, keyof typeof files, string, number[]][] = [
  ['payload', 'receiver', 'Trace maxPayload enforcement across fragments and after decompression.', [491, 492, 609]],
  ['mask', 'receiver', 'Locate the mask flag, reading the key and unmasking incoming data.', [398, 521, 546]],
  ['compress', 'sender', 'Explain how compression threshold and continuation frames affect RSV1 and the saved compression decision.', [385, 387, 389]],
  ['redirect', 'client', 'When does a redirect discard authorization and cookie headers?', [876, 881, 882]],
  ['inflate', 'inflate', 'Trace inflated byte accounting, the payload limit and stopping data delivery on overflow.', [513, 518, 527]],
  ['style', 'style', 'How do explicit literal and folded blockQuote options override line width?', [169, 171, 175]],
  ['chomp', 'scalar', 'Find how keep chomping preserves trailing lines and ensures a final newline.', [110, 114, 116]],
  ['fold', 'scalar', 'Why do more indented folded lines behave differently from ordinary space separated text?', [87, 95, 106]],
  ['hard', 'wrap', 'How does hard wrapping decide whether a long word should start on the next row?', [136, 138, 140]],
  ['links', 'wrap', 'Trace how hyperlink URLs are detected, closed and reopened across newlines.', [184, 192, 204]],
];

// Offline judge proxy: BM25 over just the sampled windows. No per-task rules.
function words(text: string) {
  return text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
}
function judge(intent: string, items: string[]) {
  const docs = items.map(words);
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length || 1;
  const scores = docs.map(() => 0);
  for (const word of new Set(words(intent))) {
    const counts = docs.map(d => d.filter(w => w === word).length);
    const df = counts.filter(Boolean).length;
    const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
    counts.forEach((tf, i) => {
      scores[i] += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * docs[i].length / avg));
    });
  }
  const max = Math.max(...scores, 1e-9);
  return scores.map(s => s / max);
}

const base = '../node_modules/@oh-my-pi/pi-coding-agent/src/spotlight/shape';
const { countTokens, shapeResult }: typeof import('../node_modules/@oh-my-pi/pi-coding-agent/dist/types/spotlight/shape/shape.js') = await import(`${base}/shape.ts`);
const { newShapeState }: typeof import('../node_modules/@oh-my-pi/pi-coding-agent/dist/types/spotlight/shape/state.js') = await import(`${base}/state.ts`);
const id = '5ee72a1c-cc97-4d97-877a-7c54ddd12b24';
const modes = ['native', 'structural', 'bm25', 'cluster', 'clefReplay'] as const;
const warmups = 3, repeats = 30;
const rows: { task: string; mode: string; input: number; tokens: number; hits: number; gold: number[]; kept: number[]; sampled: number[]; times: number[] }[] = [];
function percentile(times: number[], p: number) {
  const sorted = [...times].sort((a, b) => a - b);
  return +sorted[Math.ceil(sorted.length * p) - 1].toFixed(3);
}

for (const [task, key, intent, gold] of tasks) {
  const [path, hash] = files[key];
  const bytes = await Bun.file(new URL(`../node_modules/${path}`, import.meta.url)).arrayBuffer();
  assert.equal(createHash('sha256').update(new Uint8Array(bytes)).digest('hex'), hash, `Changed source: ${path}`);
  const text = new TextDecoder().decode(bytes);
  const lines = text.split('\n');
  const anchors = gold.map(n => {
    const line = lines[n - 1];
    assert(line?.trim() && lines.filter(l => l === line).length === 1, `${path}:${n} not unique`);
    return line;
  });
  const retained = (output: string) => {
    const visible = new Set(output.split('\n'));
    return gold.filter((_, i) => visible.has(anchors[i]));
  };
  assert.deepEqual(retained(text), gold);
  const input = countTokens(text);
  const command = `cat node_modules/${path}`;
  const candidates = plan(text, intent, new Set()).items;
  assert(candidates.length && candidates.length <= 12);
  const replay = recorded[task]!;
  assert.equal(replay.hash, createHash('sha256').update(JSON.stringify([intent,candidates])).digest('hex'));
  assert.equal(replay.scores.length,candidates.length);
  const sampled = retained(candidates.join('\n'));
  const trial = plan(text, intent, new Set(), true).items;
  assert(trial.length <= 12 && trial.every(item => item.length <= 800));
  const clustered = retained(trial.join('\n'));
  let scoreCalls = 0;
  const run = {
    native: async () => (await shapeResult(
      { tool: 'bash', command, text },
      { task: intent, intent, source: command, said: '', commands: [] },
      { scoreFree: true, score: async () => { scoreCalls++; return null; } },
      newShapeState(), { save: async () => 'local://1.log' },
    )).text,
    structural: () => plan(text, intent, new Set()).render(id),
    clefReplay: () => plan(text, intent, new Set()).render(id,replay.scores),
    cluster: () => {
      const local = plan(text, intent, new Set(), true);
      return local.render(id, judge(intent, local.items));
    },
    bm25: () => {
      const local = plan(text, intent, new Set());
      return local.render(id, judge(intent, local.items));
    },
  };
  const samples = modes.map(() => ({ output: '', times: [] as number[] }));
  for (let round = 0; round < warmups + repeats; round++) {
    for (let j = 0; j < modes.length; j++) {
      const i = (j + round) % modes.length;
      const fn = run[modes[i]];
      const start = performance.now();
      const output = await fn();
      const ms = performance.now() - start;
      if (!round) samples[i].output = output;
      else assert(output === samples[i].output, `Unstable ${task}/${modes[i]}`);
      if (round >= warmups) samples[i].times.push(ms);
    }
  }
  assert.equal(scoreCalls, 0, 'Native requested scores');
  for (const [i, mode] of modes.entries()) {
    const { output, times } = samples[i];
    assert(output.trim());
    const tokens = countTokens(output);
    const kept = retained(output);
    rows.push({ task, mode, input, tokens, hits: kept.length, gold, kept, sampled: mode === "cluster" ? clustered : sampled, times });
  }
}
const summary = modes.map(mode => {
  const group = rows.filter(r => r.mode === mode);
  const times = group.flatMap(r => r.times);
  const input = group.reduce((n, r) => n + r.input, 0);
  const tokens = group.reduce((n, r) => n + r.tokens, 0);
  const hits = group.reduce((n, r) => n + r.hits, 0);
  const gold = group.flatMap(r => r.gold).length;
  return { mode, input, tokens, savedPct: +(100 * (1 - tokens / input)).toFixed(2), hits, gold,
    recallPct: +(100 * hits / gold).toFixed(2), complete: group.filter(r => r.hits === r.gold.length).length,
    p50ms: percentile(times, 0.5), p95ms: percentile(times, 0.95) };
});
const coverage = rows.filter(r => r.mode === 'bm25').flatMap(r => r.sampled).length;
const clusterCoverage = rows.filter(r => r.mode === "cluster").flatMap(r => r.sampled).length;
assert.equal(clusterCoverage, summary[0].gold, "Query-window coverage regressed");
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ bun: Bun.version, warmups, repeats, coverage, clusterCoverage, summary, rows }, null, 2));
} else {
  console.log(`First-pass exact lines; BM25 proxy and recorded Clef scores, ${coverage}/${summary[0].gold} baseline anchors sampled; ${clusterCoverage} with query windows. OMP tokens; warm shaping only.`);
  console.table(rows.map(({ task, mode, input, tokens, hits, kept, times }) =>
    ({ task, mode, input, tokens, hits, kept: kept.join(','), p50ms: percentile(times, 0.5) })));
  console.table(summary);
}
