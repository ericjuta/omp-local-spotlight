// bun bench/retention.ts — synthetic data and simulated scores only. No provider calls.
import assert from 'node:assert/strict';
import type { rank } from '../src/judge.ts';
import { Spotlight } from '../src/session.ts';
import { call } from '../test/fixture.ts';

// Ask two questions of the same incident log. Each answer competes with the
// other incident and with keyword matches from unrelated staging checks.
const cases = [
  {
    intent: 'Explain duplicate payments',
    cue: /ledger|debit|charge|invoice/i,
    facts: new Map([
      [0, 'Ledger replayed the same debit twice after a restart.'],
      [8, 'The invoice handler lost its deduplication key on reboot.'],
      [16, 'A retry issued a second charge before settlement.'],
      [19, 'Both debit entries carry the same transaction reference.'],
    ]),
  },
  {
    intent: 'Explain missing emails',
    cue: /smtp|outbox|relay|recipient/i,
    facts: new Map([
      [2, 'SMTP rejected outbound traffic after a policy change.'],
      [10, 'The outbox discarded undelivered messages after one attempt.'],
      [20, 'The relay blocked the production sender domain.'],
      [21, 'No recipient received a notification after the policy rollout.'],
    ]),
  },
];

// Eight fixed-width records per 800-character chunk, two chunks per sampling
// band. Include late evidence both inside and outside the candidate sample.
const lines = Array.from({ length: 24 * 8 }, (_, i) => {
  const chunk = Math.floor(i / 8);
  const fact = cases.find(c => c.facts.has(chunk))?.facts.get(chunk);
  const message = i === 1 ? 'ERROR telemetry buffer overflow' :
    i % 8 === 0 ? 'Staging checklist: duplicate payments and missing emails tests disabled.' :
    i % 8 === 3 && fact ? fact : 'Routine worker heartbeat; capacity within normal operating limits.';
  return `event=${String(i).padStart(3, '0')} ${message}`.padEnd(94, ' ');
});
const text = lines.join('\n');
const decoys = lines.filter(line => line.includes('Staging checklist'));

async function measure({ intent, facts }: typeof cases[number], mode: 'local' | 'on', live?: (q:string, items:string[]) => ReturnType<typeof rank>) {
  const session = new Spotlight(mode);
  const gold = [...facts.keys()].map(chunk => lines[chunk * 8 + 3]);
  let candidates: string[] = [];
  const messages = await session.context([
    call('log', 'read', { path: 'worker.log' }, intent),
    { role: 'toolResult', toolCallId: 'log', toolName: 'read', isError: false, timestamp: 120,
      content: [{ type: 'text', text }] },
  ], async (query, items) => {
    // Optimistic simulation: match domain synonyms, never event IDs or gold positions.
    const topic = cases.find(c => c.intent === query)!;
    candidates = items;
    if (live) return live(query, items);
    return { model: 'simulated', scores: items.map(item => topic.cue.test(item) ? 1 : 0) };
  }, new AbortController().signal);
  assert.equal(session.stats.fallbacks, 0);
  assert.equal(session.stats.judgeCalls, Number(mode === 'on'));
  const result = messages?.at(-1);
  assert(result?.role === 'toolResult' && result.content[0]?.type === 'text');
  const output = result.content[0].text;
  assert(output.length < text.length);
  const visible = new Set(output.split('\n'));
  assert(visible.has(lines[1]), 'lost diagnostic');
  const hits = gold.filter(line => visible.has(line)).length;
  const sampled = gold.filter(line => candidates.some(item => item.includes(line))).length;

  // Expand every actual marker through the session, not a fixture lookup.
  const restored = output.replace(/^\[spotlight_read id=(\S+) start=(\d+) end=(\d+) of \d+ lines?\]$/gm,
    (_, id, start, end) => session.read(id, Number(start), Number(end)));
  assert(session.stats.reads > 0);
  assert(restored === text, `${intent}: ${mode} recovery did not reproduce the source`);
  return {
    intent, arm: live ? 'Clef 2' : mode === 'on' ? 'simulated judge' : 'structural',
    hits, gold: gold.length, recallPct: 100 * hits / gold.length,
    sampledGold: mode === 'on' ? sampled : '-',
    keywordDecoys: decoys.filter(line => visible.has(line)).length,
    chars: output.length, savedPct: +(100 * (1 - output.length / text.length)).toFixed(1),
    recoveryReads: session.stats.reads,
  };
}

export async function compare(live?: (q:string, items:string[]) => ReturnType<typeof rank>) {
const rows = [];
for (const fixture of cases) {
  const baseline = await measure(fixture, 'local');
  const simulated = await measure(fixture, 'on');
  assert.equal(simulated.sampledGold, 4, 'expected full candidate coverage');
  assert.equal(baseline.hits, 4, 'local ranking lost a one-off record');
  assert(simulated.hits >= baseline.hits, 'the simulated judge lost evidence');
  rows.push(baseline, simulated);
  if (live) rows.push(await measure(fixture, 'on', live));
}
return rows;
}
if (import.meta.main) {
const rows = await compare();
console.log(`Synthetic log: ${text.length} chars, ${decoys.length} keyword decoys. First-pass recall; exact recovery verified for every row.`);
console.log('Simulated synonym scores, not measured model performance. Savings include markers, not recovery reads.');
console.table(rows);
}
