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

test('a task is answered only when every fact is visible', () => {
  const view = [...lines.slice(0, 10), marker(11, 100)].join('\n');
  expect(missing(view, ['row 3.', 'row 50.'])).toEqual(['row 50.']);
  const both = score({ id: 'both', facts: ['row 3.', 'row 9.'] }, 'shipped', source, view);
  expect(both).toMatchObject({ answered: true, shown: 2, reads: 0, readTokens: 0, viewTokens: countTokens(view) });
  const one = score({ id: 'one', facts: ['row 3.', 'row 50.'] }, 'shipped', source, view);
  expect(one).toMatchObject({ answered: false, shown: 1, facts: 2, reads: 1 });
  expect(one.readTokens).toBe(countTokens(lines.slice(10, 100).join('\n')));
});

test('recovery reads each range that hides a fact, once', () => {
  const view = [lines[0], marker(2, 40), lines[40], marker(42, 99), lines[99]].join('\n');
  expect(recovery(source, view, ['row 5.', 'row 30.'])).toEqual([lines.slice(1, 40).join('\n')]);
  expect(recovery(source, view, ['row 5.', 'row 42.'])).toEqual([lines.slice(1, 40).join('\n'), lines.slice(41, 99).join('\n')]);
  expect(recovery(source, view, [])).toEqual([]);
});

test('a cut line is priced by its line when the view carries a marker', () => {
  const long = `{"a":1,${'x'.repeat(5000)},"b":2}`;
  const text = ['start', long, 'middle', 'end'].join('\n');
  const view = ['start', `{"a":1, …[+5,007 chars: line 2]`, marker(3, 3, 4), 'end'].join('\n');
  expect(recovery(text, view, ['"b":2'])).toEqual([long]);
});

test('a cut line in a view with no marker has nothing to read, so the command runs again', () => {
  const long = `{"a":1,${'x'.repeat(5000)},"b":2}`;
  const text = ['start', long, 'middle', 'end'].join('\n');
  // What the shipped selector leaves for a result that is one long line: a note, and no id to read with.
  const view = ['start', `{"a":1, …[+5,007 chars: line 2]`, 'middle', 'end'].join('\n');
  expect(recovery(text, view, ['"b":2'])).toEqual([text]);
});

test('recovery follows native gaps and reruns a command that left no handle', () => {
  const native = [lines[0], '… [2-99]', lines[99], '', '[cut: local://1.log]'].join('\n');
  expect(recovery(source, native, ['row 50.'])).toEqual([lines.slice(1, 99).join('\n')]);
  expect(recovery(source, `${lines[0]}\n[cut]\n${lines[99]}`, ['row 50.'])).toEqual([source]);
});

test('a line hidden without a marker or a note is an error, not a cost', () => {
  expect(() => recovery(source, [lines[0], marker(2, 40), ...lines.slice(60)].join('\n'), ['row 50.']))
    .toThrow('Line 50 is hidden without a marker');
  const long = `{"a":1,${'x'.repeat(5000)},"b":2}`;
  const text = ['start', long, 'middle', 'end'].join('\n');
  // The note names line 3, so the fact hidden on line 2 is unnamed.
  expect(() => recovery(text, ['start', `{"a":1, …[+5,007 chars: line 3]`, 'middle', 'end'].join('\n'), ['"b":2']))
    .toThrow('Line 2 is hidden without a marker');
});

const two = ['f1', 'f2'];
const row = (task: string, shown: string[], all: string[], viewTokens = 100, readTokens = 0): Row => ({
  task, arm: 'shipped', facts: all.length,
  factKey: createHash('sha256').update(JSON.stringify(all)).digest('hex'),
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

test('the gate catches a task whose tokens rose while another fell', () => {
  const now = pin('same', [row('a', ['f1', 'f2'], two, 90), row('b', ['f1'], two, 100, 60)]);
  expect(now.gate.taskTokens).toBe(pinned.gate.taskTokens);
  expect(regressions(now, pinned)).toEqual(['taskTokens: b 160 is above the pinned 150']);
});

test('the gate refuses numbers pinned on other tasks or not pinned at all', () => {
  expect(regressions(pin('other', [row('a', ['f1', 'f2'], two)]), pinned))
    .toEqual(['inputs: the tasks or fixtures changed, so the pinned numbers do not apply']);
  const { viewTokens: _, ...gate } = pinned.gate;
  expect(regressions(pinned, { ...pinned, gate } as Baseline)).toEqual(['gate.viewTokens: 200 is above the pinned undefined']);
  const nulled = { ...pinned, gate: { ...pinned.gate, answered: null as unknown as number } };
  expect(regressions(pinned, nulled)).toEqual(['gate.answered: 1 is below the pinned null']);
});

test('a pin from another commit compares only the tasks it shares', () => {
  const old = pin('old', [row('a', ['f1', 'f2'], two)]);
  expect(regressions(pin('new', [row('a', ['f1', 'f2'], two), row('b', ['g1'], ['g1'])]), old, true)).toEqual([]);
  expect(regressions(pin('new', [row('a', ['f1'], two), row('b', ['g1'], ['g1'])]), old, true))
    .toEqual(['facts: a no longer shows "f2"']);
  // A changed fact set is a different task, so its numbers are not compared.
  expect(regressions(pin('new', [row('a', ['f1'], ['f1', 'f2 rewritten'])]), old, true)).toEqual([]);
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
  const task = { command: 'ci logs nightly', intent: 'Why is the ledger volume full?' };
  const view = await shipped(task, text);
  expect(view.length).toBeLessThan(text.length);
  expect(view).toContain('[spotlight_read id=5ee72a1c ');
  expect(view).toContain('ledger volume is full');
  expect(await shipped(task, text)).toBe(view);
});
