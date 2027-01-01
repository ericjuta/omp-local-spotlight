// bun bench/ratchet.ts [--json] [--update] [--against REF] — can the first view answer the task? Offline, synthetic fixtures.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { Spotlight } from '../src/session.ts';
import { plan } from '../src/shape.ts';
import { call } from '../test/fixture.ts';
import { shapes, tasks, type Task } from './ratchet-tasks.ts';

// A task counts as answered when every fact its answer needs is visible in the
// first view. When one is hidden, the agent must read it back, so a task also
// costs the ranges that hide its facts. This is a proxy: no model runs, and a
// visible fact can still be overlooked.
// Loaded at run time and typed from the pinned declarations, as in compare.ts:
// a static import would typecheck the host's private build graph.
const base = '../node_modules/@oh-my-pi/pi-coding-agent/src/spotlight/shape';
const { countTokens, shapeResult }: typeof import('../node_modules/@oh-my-pi/pi-coding-agent/dist/types/spotlight/shape/shape.js') = await import(`${base}/shape.ts`);
const { newShapeState }: typeof import('../node_modules/@oh-my-pi/pi-coding-agent/dist/types/spotlight/shape/state.js') = await import(`${base}/state.ts`);

const id = '5ee72a1c';
const baselineFile = new URL('./ratchet-baseline.json', import.meta.url);
export const arms = ['raw', 'headTail', 'native', 'structural', 'shipped'] as const;
export type Arm = typeof arms[number];
/** The arms whose views this plugin writes, and which must therefore name every line they hide. */
const named = new Set<Arm>(['structural', 'shipped']);
export type Row = {
  task: string; arm: Arm; facts: number; key: string; shown: number; shownFacts: string[]; answered: boolean;
  /** Tokens in the first view, and in the ranges read back for hidden facts. */
  viewTokens: number; reads: number; readTokens: number;
};
export type Gate = { answered: number; facts: number; viewTokens: number; taskTokens: number };
/**
 * What one task pins. `key` covers the fixture, the command, the question and
 * the facts, so a changed task is never compared with the pin of an older one.
 */
export type TaskPin = { key: string; shown: string[]; viewTokens: number; taskTokens: number };
/**
 * `accepted` lists the losses against `--against REF` that this file
 * deliberately takes on, and is written by `--update` for a reviewer to read.
 */
export type Baseline = { inputs: string; gate: Gate; tasks: Record<string, TaskPin>; accepted?: string[] };

/** Facts the view does not show. A marker never holds one: facts come from the source alone. */
export function missing(view: string, facts: readonly string[]): string[] {
  return facts.filter(fact => !view.includes(fact));
}

/** Identifies a task, so a changed fixture, command, question or fact set is a different task. */
function taskKey(task: Pick<Task, 'sha256' | 'command' | 'intent' | 'facts'>): string {
  return createHash('sha256').update(JSON.stringify([task.sha256, task.command, task.intent, task.facts])).digest('hex');
}

/**
 * The text an agent reads back to see `hidden`: the whole range of each marker
 * over a hidden fact, or the whole line when the cut is inside it. Without
 * a marker there is nothing to read from, so the command runs again.
 *
 * `requireNamed` is set for the arms this plugin writes. Those must name every
 * hidden line, with a marker or with a cut note, or the agent cannot know the
 * line is there and no read can reach it. A cut note must also carry the
 * recovery id and range, or `spotlight_read` cannot be called for that line at
 * all. That is an error here, not a cost.
 */
export function recovery(text: string, view: string, hidden: readonly string[], requireNamed: boolean): string[] {
  if (!hidden.length) return [];
  const lines = text.split('\n');
  const gaps = Array.from(view.matchAll(/^(?:\[spotlight_read id=\S+ start=(\d+) end=(\d+)|… \[(\d+)(?:-(\d+))?\])/gm), match => {
    const start = Number(match[1] ?? match[3]);
    return [start, Number(match[2] ?? match[4] ?? start)] as const;
  });
  // A cut inside a line names that line and the id its whole text reads back with.
  const cuts = Array.from(view.matchAll(/…\[\+[\d,]+ chars: line (\d+); spotlight_read id=(\S+) start=(\d+) end=(\d+)\]/g),
    match => ({ named: Number(match[1]), id: match[2]!, start: Number(match[3]), end: Number(match[4]) }));
  const lineOf = (fact: string) => text.slice(0, text.indexOf(fact)).split('\n').length;
  const reachable = (line: number) => gaps.some(([start, end]) => start <= line && line <= end) ||
    cuts.some(cut => cut.named === line && cut.start <= line && line <= cut.end && cut.id.length > 0);
  if (requireNamed) {
    for (const fact of hidden) {
      const line = lineOf(fact);
      assert(reachable(line), `Line ${line} is hidden without a marker or a recoverable cut note`);
    }
  }
  // A cut note carries the id inside the line, without the bracket a marker has.
  if (!cuts.length && !view.includes('[spotlight_read id=') && !view.includes('local://')) return [text];
  const ranges = new Map<string, string>();
  for (const fact of hidden) {
    const line = lineOf(fact);
    const gap = gaps.find(([start, end]) => start <= line && line <= end) ??
      cuts.filter(cut => cut.start <= line && line <= cut.end).map(cut => [cut.start, cut.end] as const)[0];
    const [start, end] = gap ?? [line, line];
    ranges.set(`${start}-${end}`, lines.slice(start - 1, end).join('\n'));
  }
  return [...ranges.values()];
}

export function score(task: Pick<Task, 'id' | 'sha256' | 'command' | 'intent' | 'facts'>, arm: Arm, text: string, view: string): Row {
  const hidden = missing(view, task.facts);
  const reads = recovery(text, view, hidden, named.has(arm));
  return {
    task: task.id, arm, facts: task.facts.length, key: taskKey(task),
    shown: task.facts.length - hidden.length, shownFacts: task.facts.filter(fact => !hidden.includes(fact)),
    answered: !hidden.length,
    viewTokens: countTokens(view), reads: reads.length, readTokens: reads.reduce((sum, read) => sum + countTokens(read), 0),
  };
}

const sum = (rows: readonly Row[], value: (row: Row) => number) => rows.reduce((total, row) => total + value(row), 0);

/** What the baseline pins: every fact a task showed, its tokens, and the totals over all tasks. */
export function pin(inputs: string, shipped: readonly Row[]): Baseline {
  return {
    inputs,
    gate: {
      answered: shipped.filter(row => row.answered).length, facts: sum(shipped, row => row.shown),
      viewTokens: sum(shipped, row => row.viewTokens), taskTokens: sum(shipped, row => row.viewTokens + row.readTokens),
    },
    tasks: Object.fromEntries(shipped.map(row => [row.task, {
      key: row.key, shown: [...row.shownFacts], viewTokens: row.viewTokens, taskTokens: row.viewTokens + row.readTokens,
    }])),
  };
}

/**
 * One message per way `now` is worse than `pinned`. A task gained elsewhere
 * never pays for a fact or a token lost in another one, and a task that was
 * removed or changed is named rather than dropped. `partial` compares only the
 * tasks pinned in both, for a pin taken from another commit where the task
 * list may legitimately differ; the caller then decides what it accepts.
 */
export function regressions(now: Baseline, pinned: Baseline, partial = false): string[] {
  const worse: string[] = [];
  for (const [task, was] of Object.entries(pinned.tasks)) {
    const is = now.tasks[task];
    if (!is) { worse.push(`task: ${task} is no longer in the suite`); continue; }
    if (is.key !== was.key) { worse.push(`task: ${task} changed, so the pin for it no longer applies`); continue; }
    for (const fact of was.shown) {
      if (!is.shown.includes(fact)) worse.push(`facts: ${task} no longer shows ${JSON.stringify(fact)}`);
    }
    // Written so that a missing or malformed pin fails instead of passing.
    for (const [name, value, limit] of [['viewTokens', is.viewTokens, was.viewTokens], ['taskTokens', is.taskTokens, was.taskTokens]] as const) {
      if (!Number.isFinite(limit) || value > limit) worse.push(`${name}: ${task} ${value} is above the pinned ${limit}`);
    }
  }
  if (partial) return worse;
  // Totals only mean something over the same tasks.
  if (now.inputs !== pinned.inputs) {
    return ['inputs: the tasks or fixtures changed, so the pinned numbers do not apply', ...worse];
  }
  for (const task of Object.keys(now.tasks)) {
    if (!pinned.tasks[task]) worse.push(`task: ${task} is not pinned`);
  }
  for (const key of ['answered', 'facts', 'viewTokens', 'taskTokens'] as const) {
    const [value, limit] = [now.gate[key], pinned.gate[key]];
    const more = key === 'answered' || key === 'facts';
    if (!Number.isFinite(limit) || !(more ? value >= limit : value <= limit)) {
      worse.push(`gate.${key}: ${value} is ${more ? 'below' : 'above'} the pinned ${limit}`);
    }
  }
  return worse;
}

/** Reject tasks that would make the score meaningless: a changed source, an ambiguous fact, or a question that gives it away. */
export function check(all: readonly Task[], sources: ReadonlyMap<string, string>) {
  assert.equal(new Set(all.map(task => task.id)).size, all.length, 'Task ids repeat');
  for (const shape of shapes) assert(all.filter(task => task.shape === shape).length >= 2, `Fewer than two ${shape} tasks`);
  const claimed = new Set<string>();
  for (const { id, file, sha256, intent, facts } of all) {
    const text = sources.get(file);
    assert(text !== undefined, `${id}: no fixture ${file}`);
    assert.equal(createHash('sha256').update(text).digest('hex'), sha256, `Changed fixture: ${file}`);
    assert(text.length > 2400 && text.length <= 500_000 && !text.includes('\r'), `${file}: unsupported size or line ending`);
    assert(facts.length >= 1 && facts.length <= 4, `${id}: needs one to four facts`);
    for (const fact of facts) {
      assert(fact.trim() && fact.length <= 200 && !fact.includes('\n'), `${id}: unusable fact ${fact}`);
      assert.equal(text.split(fact).length, 2, `${id}: not exactly once in ${file}: ${fact}`);
      assert(!intent.includes(fact), `${id}: the question holds its answer`);
      assert(!claimed.has(`${file}\n${fact}`), `${id}: another task needs the same fact`);
      claimed.add(`${file}\n${fact}`);
    }
  }
}

/** The fold a session makes, through the session itself. Only its random ids are replaced, to keep token counts stable. */
export async function shipped({ command, intent }: Pick<Task, 'command' | 'intent'>, text: string): Promise<string> {
  const session = new Spotlight('local');
  const messages = await session.context([
    call('task', 'bash', { command }, intent),
    { role: 'toolResult', toolCallId: 'task', toolName: 'bash', isError: false, timestamp: 120,
      content: [{ type: 'text', text }] },
  ], async () => { throw new Error('offline'); }, new AbortController().signal);
  // A result that no longer folds is a regression in tokens, not an error.
  const result = messages?.at(-1);
  if (!result) return text;
  assert(result.role === 'toolResult' && result.content[0]?.type === 'text');
  return result.content[0].text
    .replace(/^\[spotlight_read id=[0-9a-f]{8} /gm, `[spotlight_read id=${id} `)
    // A cut note names the id inside the line, so it is normalized there too.
    .replace(/(; spotlight_read id=)[0-9a-f]{8} /g, `$1${id} `);
}

async function views({ command, intent }: Task, text: string, fold: string): Promise<Record<Arm, string>> {
  const half = Math.floor(fold.length / 2);
  return {
    raw: text,
    // Plain truncation to the size of the shipped fold: what selection must beat.
    headTail: `${text.slice(0, half)}\n[cut]\n${text.slice(text.length - half)}`,
    native: (await shapeResult(
      { tool: 'bash', command, text },
      { task: intent, intent, source: command, said: '', commands: [] },
      { scoreFree: true, score: async () => null },
      newShapeState(), { save: async () => 'local://1.log' },
    )).text,
    structural: plan(text, intent, new Set()).render(id),
    shipped: fold,
  };
}

export async function measure() {
  const sources = new Map<string, string>();
  for (const file of new Set(tasks.map(task => task.file))) {
    sources.set(file, await Bun.file(new URL(`./ratchet-fixtures/${file}`, import.meta.url)).text());
  }
  check(tasks, sources);
  const rows: Row[] = [];
  for (const task of tasks) {
    const text = sources.get(task.file)!;
    const view = await views(task, text, await shipped(task, text));
    for (const arm of arms) rows.push(score(task, arm, text, view[arm]));
  }
  const raw = sum(rows.filter(row => row.arm === 'raw'), row => row.viewTokens);
  const summary = arms.map(arm => {
    const group = rows.filter(row => row.arm === arm);
    const viewTokens = sum(group, row => row.viewTokens);
    return {
      arm, answered: group.filter(row => row.answered).length, tasks: group.length,
      facts: sum(group, row => row.shown), needed: sum(group, row => row.facts),
      viewTokens, savedPct: +(100 * (1 - viewTokens / raw)).toFixed(2),
      reads: sum(group, row => row.reads), taskTokens: viewTokens + sum(group, row => row.readTokens),
    };
  });
  const inputs = createHash('sha256').update(JSON.stringify(tasks.map(({ id, sha256, command, intent, facts }) =>
    [id, sha256, command, intent, facts]))).digest('hex');
  return { rows, summary, now: pin(inputs, rows.filter(row => row.arm === 'shipped')) };
}

/** The pinned line as it stands in another commit, so a branch cannot lower its own. */
async function pinnedAt(ref: string): Promise<Baseline | undefined> {
  const known = Bun.spawnSync(['git', 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { stdout: 'pipe', stderr: 'pipe' });
  if (known.exitCode !== 0) throw new Error(`--against ${ref}: no such commit`);
  const shown = Bun.spawnSync(['git', 'show', `${ref}:bench/ratchet-baseline.json`], { stdout: 'pipe', stderr: 'pipe' });
  // A ref that exists but has no baseline yet is the first landing, not an error.
  if (shown.exitCode !== 0) return undefined;
  return JSON.parse(shown.stdout.toString()) as Baseline;
}

if (import.meta.main) {
  const { values } = parseArgs({ args: Bun.argv.slice(2), options: {
    json: { type: 'boolean' }, update: { type: 'boolean' }, against: { type: 'string' },
  } });
  const { rows, summary, now } = await measure();
  const file = Bun.file(baselineFile);
  const pinned = await file.exists() ? await file.json() as Baseline : undefined;
  let upstream: Baseline | undefined;
  let failed = '';
  try {
    upstream = values.against ? await pinnedAt(values.against) : undefined;
  } catch (error) {
    failed = (error as Error).message;
  }
  if (values.against && !failed) {
    console.error(upstream ? `Also pinned by ${values.against}.`
      : `note: no baseline at ${values.against}; the pinned line is the working tree only.`);
  }
  const accepted = new Set(pinned?.accepted ?? []);
  now.accepted = pinned?.accepted ?? [];
  const upstreamLosses = upstream ? regressions(now, upstream, true) : [];
  const worse = [...new Set([
    ...(failed ? [`against: ${failed}`] : []),
    ...(pinned ? regressions(now, pinned) : ['baseline: bench/ratchet-baseline.json is missing']),
    ...upstreamLosses.filter(line => !accepted.has(line)),
  ])];
  const improved = !!pinned && !worse.length && regressions(pinned, now).length > 0;
  if (values.json) {
    console.log(JSON.stringify({ bun: Bun.version, summary, now, pinned, upstreamLosses, regressions: worse, improved, rows }, null, 2));
  } else {
    console.log('Facts visible in the first view; synthetic fixtures, no model. taskTokens adds the ranges read back for hidden facts.');
    console.table(tasks.map(({ id, shape }) => {
      const of = (arm: Arm) => rows.find(row => row.task === id && row.arm === arm)!;
      const shown = (arm: Arm) => `${of(arm).shown}/${of(arm).facts}`;
      const row = of('shipped');
      return {
        task: id, shape, answered: row.answered, shipped: shown('shipped'), structural: shown('structural'),
        native: shown('native'), headTail: shown('headTail'),
        viewTokens: row.viewTokens, reads: row.reads, taskTokens: row.viewTokens + row.readTokens,
      };
    }));
    console.table(summary);
  }
  // Messages go to stderr, so --json output stays parseable.
  if (values.update) {
    // A re-pin takes on the losses against the pin it was told to compare with.
    if (values.against && !failed) now.accepted = upstreamLosses;
    await Bun.write(baselineFile, `${JSON.stringify(now, null, 2)}\n`);
    console.error('Pinned bench/ratchet-baseline.json.');
    for (const line of pinned ? worse : []) console.error(`Accepted ${line}`);
  } else if (worse.length) {
    for (const line of worse) console.error(`Ratchet failed: ${line}`);
    console.error(`If this is intended, pin it with: bun bench/ratchet.ts --update${values.against ? ` --against ${values.against}` : ''}`);
    process.exitCode = 1;
  } else {
    console.error(improved ? 'Ratchet passed, better than pinned. Keep the gain with: bun bench/ratchet.ts --update' : 'Ratchet passed.');
  }
}
