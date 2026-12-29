// bun bench/compressor.ts  (Bun 1.4.5, Spotlight 0.3.1, OptChat 0.19.0)
// OPTCHAT_ENTRY may point to another checkout's src/index.ts. No host or provider.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Spotlight } from '../src/session.ts';
import { call } from '../test/fixture.ts';

const src = dirname(resolve(process.env.OPTCHAT_ENTRY ??
  join(homedir(), '.omp/plugins/node_modules/@ericjuta/omp-optchat/src/index.ts')));
const { version } = await Bun.file(join(src, '../package.json')).json();
assert.equal(version, '0.19.0');
const { Memory } = await import(join(src, 'memory.ts'));
const { Store } = await import(join(src, 'store.ts'));
const bytes = (s: string) => Buffer.byteLength(s);

type Request = { context: string; instruction: string; feedback: unknown[] };
// A fresh first leaf makes the prior context identical. A fixed reply controls
// reduction size; it is NOT a prediction of what a model would remember.
async function measure(text: string) {
  const dir = await mkdtemp(join(tmpdir(), 'compressor-'));
  const requests: Request[] = [];
  try {
    const store = await Store.open(dir);
    try {
      const memory = new Memory(store, async (request: Request) => {
        requests.push(request);
        return 'echo: Offline fixture processed.';
      });
      try {
        memory.append('echo', text, new Date(0));
        assert(await memory.settle(AbortSignal.timeout(5000)));
        assert.equal(memory.readiness().state, 'ready');
      } finally { await memory.close(); }
    } finally { await store.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }

  const pages: string[] = [];
  let input = 0;
  for (const { context, instruction, feedback } of requests) {
    assert.equal(feedback.length, 0);
    input += bytes(context) + bytes(instruction);
    const body = instruction.match(/<input>\n([\s\S]*)\n<\/input>$/)?.[1];
    assert(body !== undefined);
    if (!body.startsWith('Ordered partial summaries')) pages.push(body);
  }
  const source = pages.join('');
  assert(source === `echo: ${text}`, 'compressor did not receive the expected source');
  assert.equal(requests.length, pages.length + Number(pages.length > 1));
  return { source: bytes(source), pages: pages.length, calls: requests.length, input };
}

// Gold = unique whole lines needed to explain the behavior, not search terms.
const metrics = (await Bun.file(join(import.meta.dir, '../src/metrics.ts')).text()).trimEnd();
const build = Array.from({ length: 700 }, (_, i) => `ok packages/module-${i}/test/cache.spec.ts > refreshes stale entries (${i % 7} ms)`);
build.splice(351, 0, 'FAIL packages/time/test/offset.spec.ts', 'Expected: 3600', 'Received: 0', '    at convert (packages/time/src/offset.ts:74:9)');
const matches = Array.from({ length: 290 }, (_, i) => `packages/client${i}/src/index.ts:21:  const store = openStore(opts);`);
matches[172] = 'packages/worker/src/retry.ts:58:  return openStore({ ...opts, durable: false });';
matches[201] = 'packages/worker/src/start.ts:19:  const db = openStore({ durable: true });';
const cases = [
  { name: 'telemetry', tool: 'read', args: { path: 'src/metrics.ts' }, intent: 'Explain cache hit reporting',
    text: metrics, gold: ['row.v !== 1', 'row.complete === true', 'if (total) t.cacheReadPct'] },
  { name: 'tests', tool: 'bash', args: { command: 'bun test' }, intent: 'Diagnose test regression',
    text: build.join('\n'), gold: ['FAIL packages/time', 'Expected:', 'Received:', 'at convert'] },
  { name: 'callers', tool: 'grep', args: { pattern: 'openStore' }, intent: 'Compare openStore options across callers',
    text: matches.join('\n'), gold: ['worker/src/retry', 'worker/src/start'] },
];
type Measurement = Awaited<ReturnType<typeof measure>>;
const rows: { name: string; raw: Measurement; fold: Measurement; gold: number; lost: number; missing: string[]; recoveryReads: number }[] = [];
for (const { name, tool, args, intent, text, gold } of cases) {
  const session = new Spotlight('local');
  const output = await session.context([
    call(name, tool, args, intent),
    { role: 'toolResult', toolName: tool, toolCallId: name, isError: false, timestamp: 120,
      content: [{ type: 'text', text }] },
  ], async () => { throw Error('unexpected judge'); }, new AbortController().signal);
  assert.equal(session.stats.judgeCalls, 0);
  const result = output?.at(-1);
  assert(result?.role === 'toolResult' && result.content[0]?.type === 'text');
  const folded = result.content[0].text;
  const restored = folded.replace(/^\[spotlight_read id=(\S+) start=(\d+) end=(\d+) of \d+ lines?\]$/gm,
    (_, id, start, end) => session.read(id, +start, +end));
  assert(session.stats.reads > 0 && restored === text, `${name}: incomplete session recovery`);
  const visible = new Set(folded.split('\n'));
  const missing = gold.filter(key => {
    const found = text.split('\n').filter(line => line.includes(key));
    assert.equal(found.length, 1, key);
    return !visible.has(found[0]);
  });
  const raw = await measure(text);
  const fold = await measure(folded);
  rows.push({ name, raw, fold, gold: gold.length, lost: missing.length, missing, recoveryReads: session.stats.reads });
}
const sum = (arm: 'raw' | 'fold', metric: 'source' | 'pages' | 'calls' | 'input') =>
  rows.reduce((n, row) => n + row[arm][metric], 0);
const totals = Object.fromEntries((['source', 'pages', 'calls', 'input'] as const).map(metric => {
  const raw = sum('raw', metric), fold = sum('fold', metric);
  return [metric, { raw, fold, savedPct: +(100 * (1 - fold / raw)).toFixed(1) }];
}));
console.log(JSON.stringify({ version, rows, totals }, null, 2));
console.log('UTF-8 bytes: source includes echo prefix; input sums context + instruction across calls including reductions.');
console.log('Fold is hypothetical. No system prefix, wire framing, cache, output, recovery or downstream tree costs.');
console.log('Loss measures absent input lines, not answer accuracy. Recovery requires the original Spotlight session.');
