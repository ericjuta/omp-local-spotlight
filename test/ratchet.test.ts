import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { check, missing, pin, recovery, regressions, score, shipped, type Baseline, type Row } from '../bench/ratchet.ts';
import { shapes, type Task } from '../bench/ratchet-tasks.ts';

// Loaded at run time and typed from the pinned declarations, as bench/ratchet.ts does:
// a static import would typecheck the host's private build graph.
const base = '../node_modules/@oh-my-pi/pi-coding-agent/src/spotlight/shape';
const { countTokens }: typeof import('../node_modules/@oh-my-pi/pi-coding-agent/dist/types/spotlight/shape/shape.js') = await import(`${base}/shape.ts`);

const marker = (start: number, end: number, of = 100) => `[spotlight_read id=5ee72a1c start=${start} end=${end} of ${of} lines]`;
const lines = Array.from({ length: 100 }, (_, i) => `row ${i + 1}.`);
const source = lines.join('\n');
const long = `{"a":1,${'x'.repeat(5000)},"b":2}`;
const cutText = ['start', long, 'middle', 'end'].join('\n');
const task = (id: string, facts: string[]) => ({ id, facts, sha256: 's', command: 'c', intent: 'q' });

test('a task is answered only when every fact is visible', () => {
  const view = [...lines.slice(0, 10), marker(11, 100)].join('\n');
  expect(missing(view, ['row 3.', 'row 50.'])).toEqual(['row 50.']);
  const both = score(task('both', ['row 3.', 'row 9.']), 'shipped', source, view);
  expect(both).toMatchObject({ answered: true, shown: 2, reads: 0, readTokens: 0, viewTokens: countTokens(view) });
  const one = score(task('one', ['row 3.', 'row 50.']), 'shipped', source, view);
  expect(one).toMatchObject({ answered: false, shown: 1, facts: 2, reads: 1 });
  expect(one.readTokens).toBe(countTokens(lines.slice(10, 100).join('\n')));
});

test('recovery reads each range that hides a fact, once', () => {
  const view = [lines[0], marker(2, 40), lines[40], marker(42, 99), lines[99]].join('\n');
  expect(recovery(source, view, ['row 5.', 'row 30.'], true)).toEqual([lines.slice(1, 40).join('\n')]);
  expect(recovery(source, view, ['row 5.', 'row 42.'], true)).toEqual([lines.slice(1, 40).join('\n'), lines.slice(41, 99).join('\n')]);
  expect(recovery(source, view, [], true)).toEqual([]);
});

test('a cut line is priced by its line when its note carries the recovery id', () => {
  // A cut note is the view's only handle: no marker, nothing to fall back to.
  const view = ['start', `{"a":1, …[+5,007 chars: line 2; spotlight_read id=5ee72a1c start=2 end=2]`, 'middle', 'end'].join('\n');
  expect(recovery(cutText, view, ['"b":2'], true)).toEqual([long]);
  // The range the note names is what gets read, not the line it happens to sit on.
  const wide = view.replace('start=2 end=2', 'start=2 end=3');
  expect(recovery(cutText, wide, ['"b":2'], true)).toEqual([`${long}\nmiddle`]);
});

test('a cut note without a recovery id fails the named check instead of pricing a rerun', () => {
  const view = ['start', `{"a":1, …[+5,007 chars: line 2]`, 'middle', 'end'].join('\n');
  expect(() => recovery(cutText, view, ['"b":2'], true))
    .toThrow('Line 2 is hidden without a marker or a recoverable cut note');
  // An arm this plugin does not write is still priced by running the command again.
  expect(recovery(cutText, view, ['"b":2'], false)).toEqual([cutText]);
});

test('recovery follows native gaps and reruns a command that left no handle', () => {
  const native = [lines[0], '… [2-99]', lines[99], '', '[cut: local://1.log]'].join('\n');
  expect(recovery(source, native, ['row 50.'], false)).toEqual([lines.slice(1, 99).join('\n')]);
  expect(recovery(source, `${lines[0]}\n[cut]\n${lines[99]}`, ['row 50.'], false)).toEqual([source]);
});

test('a line hidden without a marker or a note is an error for the arms this plugin writes', () => {
  expect(() => recovery(source, [lines[0], marker(2, 40), ...lines.slice(60)].join('\n'), ['row 50.'], true))
    .toThrow('Line 50 is hidden without a marker');
  // A note that names another line leaves the fact on line 2 unnamed.
  expect(() => recovery(cutText, ['start', `{"a":1, …[+5,007 chars: line 3]`, 'middle', 'end'].join('\n'), ['"b":2'], true))
    .toThrow('Line 2 is hidden without a marker');
  // A cut line with no note at all is the same error, not a cheaper view.
  expect(() => recovery(cutText, ['start', '{"a":1,', 'middle', 'end'].join('\n'), ['"b":2'], true))
    .toThrow('Line 2 is hidden without a marker');
  // OMP's own views are not held to this: their notes are not ours.
  expect(recovery(cutText, ['start', '{"a":1,', 'middle', 'end'].join('\n'), ['"b":2'], false)).toEqual([cutText]);
});

const two = ['f1', 'f2'];
const keyOf = (facts: readonly string[]) => createHash('sha256').update(JSON.stringify(['s', 'c', 'q', facts])).digest('hex');
const row = (id: string, shown: string[], all: string[], viewTokens = 100, readTokens = 0): Row => ({
  task: id, arm: 'shipped', facts: all.length, key: keyOf(all),
  shown: shown.length, shownFacts: shown, answered: shown.length === all.length,
  viewTokens, reads: shown.length < all.length ? 1 : 0, readTokens,
});
const pinned = pin('same', [row('a', ['f1', 'f2'], two), row('b', ['f1'], two, 100, 50)]);

test('the gate passes equal and better results', () => {
  expect(pinned.gate).toEqual({ answered: 1, facts: 3, viewTokens: 200, taskTokens: 250 });
  expect(regressions(pinned, pinned)).toEqual([]);
  expect(regressions(pin('same', [row('a', ['f1', 'f2'], two, 90), row('b', ['f1', 'f2'], two)]), pinned)).toEqual([]);
});

test('the gate names each metric that got worse', () => {
  const tightened = (gate: Partial<Baseline['gate']>): Baseline => ({ ...pinned, gate: { ...pinned.gate, ...gate } });
  expect(regressions(pinned, tightened({ viewTokens: 199 }))).toEqual(['gate.viewTokens: 200 is above the pinned 199']);
  expect(regressions(pinned, tightened({ taskTokens: 249 }))).toEqual(['gate.taskTokens: 250 is above the pinned 249']);
  expect(regressions(pinned, tightened({ facts: 4 }))).toEqual(['gate.facts: 3 is below the pinned 4']);
  expect(regressions(pinned, tightened({ answered: 2 }))).toEqual(['gate.answered: 1 is below the pinned 2']);
});

test('the gate does not trade one answered task for another', () => {
  const swapped = pin('same', [row('a', ['f1'], two, 100, 50), row('b', ['f1', 'f2'], two)]);
  expect(swapped.gate).toEqual(pinned.gate);
  expect(regressions(swapped, pinned)).toEqual([
    'facts: a no longer shows "f2"',
    'taskTokens: a 150 is above the pinned 100',
  ]);
});

test('the gate catches a fact lost in a task that was already unanswered', () => {
  // "a" loses f2 while "b" gains g2: the fact total is unchanged and a task is newly answered.
  const was = pin('same', [row('a', ['f1', 'f2'], two), row('b', ['g1'], ['g1', 'g2'])]);
  const now = pin('same', [row('a', ['f1'], two), row('b', ['g1', 'g2'], ['g1', 'g2'])]);
  expect(now.gate.facts).toBe(was.gate.facts);
  expect(regressions(now, was)).toEqual(['facts: a no longer shows "f2"']);
});

test('the gate catches one task costing more while another costs less', () => {
  const taskTokens = pin('same', [row('a', ['f1', 'f2'], two, 90), row('b', ['f1'], two, 100, 60)]);
  expect(taskTokens.gate.taskTokens).toBe(pinned.gate.taskTokens);
  expect(regressions(taskTokens, pinned)).toEqual(['taskTokens: b 160 is above the pinned 150']);
  const viewTokens = pin('same', [row('a', ['f1', 'f2'], two, 110), row('b', ['f1'], two, 90, 50)]);
  expect(viewTokens.gate.viewTokens).toBe(pinned.gate.viewTokens);
  expect(regressions(viewTokens, pinned)).toContain('viewTokens: a 110 is above the pinned 100');
});

test('the gate refuses numbers pinned on other tasks or not pinned at all', () => {
  expect(regressions(pin('other', [row('a', ['f1', 'f2'], two)]), pinned)).toEqual([
    'inputs: the tasks or fixtures changed, so the pinned numbers do not apply',
    'task: b is no longer in the suite',
  ]);
  const { viewTokens: _, ...gate } = pinned.gate;
  expect(regressions(pinned, { ...pinned, gate } as Baseline)).toEqual(['gate.viewTokens: 200 is above the pinned undefined']);
  const nulled = { ...pinned, gate: { ...pinned.gate, answered: null as unknown as number } };
  expect(regressions(pinned, nulled)).toEqual(['gate.answered: 1 is below the pinned null']);
  expect(regressions(pin('same', [row('a', ['f1', 'f2'], two), row('b', ['f1'], two, 100, 50), row('c', ['z'], ['z'])]), pinned))
    .toContain('task: c is not pinned');
  const { viewTokens: _v, taskTokens: _t, ...pins } = pinned.tasks.a!;
  const stripped = { ...pinned, tasks: { ...pinned.tasks, a: pins as typeof pinned.tasks.a } };
  expect(regressions(pinned, stripped)).toContain('viewTokens: a 100 is above the pinned undefined');
});

test('an input change still names the shared tasks that got worse', () => {
  expect(regressions(pin('other', [row('a', ['f1'], two)]), pinned)).toEqual([
    'inputs: the tasks or fixtures changed, so the pinned numbers do not apply',
    'facts: a no longer shows "f2"',
    'task: b is no longer in the suite',
  ]);
});

test('a pin from another commit names tasks that were removed or changed', () => {
  const old = pin('old', [row('a', ['f1', 'f2'], two), row('b', ['g1'], ['g1'])]);
  expect(regressions(pin('new', [row('a', ['f1', 'f2'], two), row('b', ['g1'], ['g1']), row('c', ['z'], ['z'])]), old, true)).toEqual([]);
  expect(regressions(pin('new', [row('a', ['f1'], two), row('b', ['g1'], ['g1'])]), old, true))
    .toEqual(['facts: a no longer shows "f2"']);
  expect(regressions(pin('new', [row('a', ['f1', 'f2'], two)]), old, true))
    .toEqual(['task: b is no longer in the suite']);
  expect(regressions(pin('new', [row('a', ['f1'], ['f1', 'f2 rewritten']), row('b', ['g1'], ['g1'])]), old, true))
    .toEqual(['task: a changed, so the pin for it no longer applies']);
});

test('the manifest check rejects tasks that cannot be scored', () => {
  const text = Array.from({ length: 300 }, (_, i) => `row ${i + 1}.`).join('\n');
  const sha256 = createHash('sha256').update(text).digest('hex');
  const good: Task[] = shapes.flatMap((shape, i) => [1, 2].map(n => ({
    id: `${shape}-${n}`, shape, file: 'rows.txt', sha256, command: 'cat rows', intent: 'Which row?', facts: [`row ${i * 2 + n}.`], why: '',
  })));
  const sources = new Map([['rows.txt', text]]);
  const first = (change: Partial<Task>) => () => check([{ ...good[0]!, ...change }, ...good.slice(1)], sources);
  expect(first({})).not.toThrow();
  expect(first({ sha256: '0'.repeat(64) })).toThrow('Changed fixture');
  expect(first({ facts: ['row 1'] })).toThrow('not exactly once');
  expect(first({ facts: ['row 999.'] })).toThrow('not exactly once');
  expect(first({ facts: ['row 2.'] })).toThrow('another task needs the same fact');
  expect(first({ intent: 'Is it row 1.?' })).toThrow('the question holds its answer');
  expect(first({ id: good[1]!.id })).toThrow('Task ids repeat');
  expect(first({ shape: 'log' })).toThrow('Fewer than two table tasks');
});

test('the shipped arm is the same on every run, whatever id the session drew', async () => {
  const text = Array.from({ length: 400 }, (_, i) => `event ${i} ${i === 250 ? 'ledger volume is full' : 'heartbeat normal'}`).join('\n');
  const call = { command: 'ci logs nightly', intent: 'Why is the ledger volume full?' };
  const view = await shipped(call, text);
  expect(view.length).toBeLessThan(text.length);
  expect(view).toContain('[spotlight_read id=5ee72a1c ');
  expect(view).toContain('ledger volume is full');
  expect(await shipped(call, text)).toBe(view);
});
