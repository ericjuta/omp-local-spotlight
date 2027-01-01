import { expect, test } from 'bun:test';
import { plan } from '../src/shape';

const log = Array.from({ length: 1200 }, (_, i) => `INFO processing record ${i} ...`).join('\n');

test('small input and unprofitable diagnostic output pass through exactly', () => {
  const small = '  first\r\nsecond\r\n';
  const p = plan(small, '', new Set(['  first\r']));
  expect(p.items).toEqual([]);
  expect(p.render('s')).toBe(small);
  const errors = Array.from({ length: 200 }, (_, i) => `error TS2322: mismatch ${i}`).join('\n');
  expect(plan(errors, '', new Set()).render('e')).toBe(errors);
});

test('every gap is recoverable by exact inclusive line numbers, even with CRLF', () => {
  const lines = log.split('\n').map(line => line + '\r');
  lines[600] = '  WARN: cannot open file\r';
  lines[601] = 'TypeError: bad path\r';
  lines[602] = '    at load (index.ts:30:4)\r';
  const text = lines.join('\n');
  const p = plan(text, '', new Set([lines[601]!]));
  const result = p.render('abc', p.items.map(() => 0));
  expect(result.length).toBeLessThan(text.length / 2);
  expect(result).toContain(lines.slice(600, 603).join('\n'));
  const restored: string[] = [];
  for (const line of result.split('\n')) {
    const m = /^\[spotlight_read id=abc start=(\d+) end=(\d+) of (\d+) lines?\]$/.exec(line);
    if (!m) restored.push(line);
    else {
      expect(Number(m[1])).toBe(restored.length + 1);
      expect(Number(m[2])).toBeLessThanOrEqual(lines.length);
      expect(Number(m[3])).toBe(lines.length);
      restored.push(...lines.slice(Number(m[1]) - 1, Number(m[2])));
    }
  }
  expect(restored.join('\n')).toBe(text);
});

test('folds repeats and already seen raw lines without changing caller state', () => {
  const known = '   already read   ';
  const seen = new Set([known]);
  const text = [known, ...Array(500).fill('heartbeat'), 'done'].join('\n');
  // The known line is shorter than a marker, so hiding it would cost more.
  expect(plan(text, '', seen).render('r')).toBe([
    known, 'heartbeat',
    '[spotlight_read id=r start=3 end=501 of 502 lines]', 'done',
  ].join('\n'));
  expect([...seen]).toEqual([known]);
});

test('code outline and intent matches survive long bodies', () => {
  const body = Array.from({ length: 900 }, (_, i) => `  visit(${i});`);
  body[500] = '  refreshCredentials(token);';
  body[700] = 'export async function submit() {';
  const result = plan(body.join('\n'), 'refreshCredentials', new Set()).render('c');
  expect(result).toContain(body[500]!);
  expect(result).toContain(body[700]!);
  expect(result).toContain('spotlight_read');
});

test('judge items are bounded source chunks and scores only affect their own render', () => {
  const p = plan(log, '', new Set());
  expect(p.items.length).toBeGreaterThan(1);
  expect(p.items.length).toBeLessThanOrEqual(12);
  for (const item of p.items) {
    expect(item.length).toBeLessThanOrEqual(800);
    expect(log).toContain(item);
  }
  const original = p.render('log');
  const index = p.items.findIndex(item => !original.includes(item));
  expect(index).toBeGreaterThanOrEqual(0);
  const ranked = p.render('log', p.items.map((_, i) => Number(i === index)));
  expect(ranked).toContain(p.items[index]!);
  expect(p.render('log')).toBe(original);
});

test('pretty JSON retains top-level fields; single-line JSON gaps point to line one', () => {
  const value = { events: log.split('\n'), cursor: 'next-page' };
  const pretty = JSON.stringify(value, null, 2);
  const result = plan(pretty, '', new Set()).render('j');
  expect(result).toContain('  "cursor": "next-page"');
  expect(result.length).toBeLessThan(pretty.length / 2);
  const raw = JSON.stringify(value);
  const compact = plan(raw, '', new Set()).render('one');
  expect(compact.length).toBeLessThan(raw.length / 2);
  // A cut inside the one line names that line instead of claiming a range,
  // and keeps the recovery id so the line can still be read whole.
  expect(compact).toMatch(/…\[\+[\d,]+ chars: line 1; spotlight_read id=one start=1 end=1\]/);
  expect(compact.startsWith('{"events":[')).toBe(true);
  expect(compact.endsWith('"cursor":"next-page"}')).toBe(true);
});

test('a line cut inside itself names the rest by line and keeps a Git path whole', () => {
  const long = `{"payload":"${'x'.repeat(20000)}"}`;
  const cut = plan(long, '', new Set()).render('x'.repeat(36));
  const id = 'x'.repeat(36);
  expect(cut).toMatch(/…\[\+[\d,]+ chars: line 1; spotlight_read id=x{36} start=1 end=1\]/);
  expect(cut.startsWith('{"payload":"')).toBe(true);
  // The id is the one the session registered the original under, so the line reads back.
  expect(cut).toContain(`[+`);
  expect(cut.includes(`spotlight_read id=${id} `)).toBe(true);
  const path = `a/${'nested/'.repeat(60)}src/target-file.ts`;
  const header = [`diff --git ${path} ${path.replace(/^a\//, 'b/')}`, 'index 1111111..2222222 100644'];
  const body = Array.from({ length: 300 }, (_, i) => `+added line ${i} of the change with padding text`);
  const view = plan([...header, ...body].join('\n'), '', new Set()).render('x'.repeat(36));
  expect(view).toContain('target-file.ts');
});

test('a table row brings its column names; the structure is never chosen alone', () => {
  const structure = ['## Measured runs', '', '| case | kept | saved |', '| --- | --- | --- |'];
  const rows = Array.from({ length: 120 }, (_, i) => `| case ${i} | ${i * 7} | ${i * 3} |`);
  const prose = Array.from({ length: 200 }, (_, i) => `Ordinary note ${i} about the run and its settings.`);
  const text = [...structure, ...rows.slice(0, 30), '', ...prose, '', ...rows.slice(30)].join('\n');
  const view = plan(text, 'qqq zzz', new Set()).render('x'.repeat(36)).split('\n');
  for (const line of structure.slice(2)) expect(view).toContain(line);
  expect(view.some(line => line.startsWith('| case '))).toBe(true);
});

test('a commit keeps its header and subject even when an earlier call showed them', () => {
  const commits = Array.from({ length: 40 }, (_, i) => [
    `commit ${String(i).repeat(40).slice(0, 40)}`,
    `Author: Dev ${i} <dev${i}@example.com>`,
    `Date:   Mon Jan ${i % 28 + 1} 10:00:00 2026 +0000`,
    '',
    `    change ${i} reworks the parser and its tests`,
    '',
    ` src/file${i}.ts | 12 ++++++------`,
    ' 1 file changed, 6 insertions(+), 6 deletions(-)',
  ].join('\n'));
  const text = commits.join('\n\n');
  const seen = new Set(commits.slice(0, 20).flatMap(commit => commit.split('\n')));
  const view = plan(text, 'parser', seen).render('x'.repeat(36));
  const visible = new Set(view.split('\n'));
  let subjects = 0;
  for (const line of view.split('\n')) {
    const match = /^ {4}change (\d+) reworks/.exec(line);
    if (!match) continue;
    subjects++;
    expect(visible.has(commits[Number(match[1])]!.split('\n')[0]!)).toBe(true);
  }
  expect(subjects).toBeGreaterThan(0);
});

test('uniform output keeps lines from every part, not just the top', () => {
  const lines = log.split('\n');
  const kept = new Set(plan(log, '', new Set()).render('x'.repeat(36)).split('\n'));
  for (let quarter = 0; quarter < 4; quarter++) {
    const part = lines.slice(quarter * 300, (quarter + 1) * 300);
    expect(part.filter(line => kept.has(line)).length / part.length).toBeGreaterThan(0.12);
  }
});

test('many intent matches at the top cannot hide the end', () => {
  const top = Array.from({ length: 600 }, (_, i) => `sample match ${i} payload`);
  const tail = Array.from({ length: 200 }, (_, i) => `closing entry ${i} done`);
  const view = plan([...top, ...tail].join('\n'), 'sample', new Set()).render('x'.repeat(36));
  expect(tail.filter(line => view.split('\n').includes(line)).length).toBeGreaterThan(5);
});

test('each shell section keeps its header and first line, even when seen before', () => {
  const names = ['status', 'package', 'plugins', 'runs'];
  const text = names.map(name => [`=== ${name}`, '', `${name} answer`,
    ...Array.from({ length: 120 }, (_, i) => `${name} detail ${i} of the listing`)].join('\n')).join('\n');
  const view = plan(text, 'status', new Set(['=== plugins'])).render('x'.repeat(36)).split('\n');
  for (const name of names) {
    expect(view).toContain(`=== ${name}`);
    expect(view).toContain(`${name} answer`);
  }
});

test('header-like records and long section lines do not crowd out intent matches', () => {
  const id = 'x'.repeat(36);
  const go = Array.from({ length: 300 }, (_, i) => [`=== RUN   TestCase${i}`,
    `    case_test.go:${i}: ${i % 50 === 25 ? 'timeout after' : 'finished in'} ${i}ms`,
    `--- PASS: TestCase${i} (0.0${i}s)`]).flat();
  const log = plan(go.join('\n'), 'Checking timeout', new Set()).render(id).split('\n');
  for (const line of go.filter(line => line.includes('timeout'))) expect(log).toContain(line);

  const settings = Array.from({ length: 150 }, (_, i) => `setting_${i} = ${i % 30 === 15 ? 'timeout' : 'value'}_${i}`);
  const json = JSON.stringify(Array.from({ length: 900 }, (_, i) => ({ item: i, state: 'ready' })));
  const api = plan(['=== api', json, '=== config', ...settings].join('\n'), 'Checking timeout', new Set())
    .render(id).split('\n');
  for (const line of settings.filter(line => line.includes('timeout'))) expect(api).toContain(line);
});

test('no marker is longer than the text it hides', () => {
  const lines = Array.from({ length: 400 }, (_, i) => i % 3 ? `row ${i} with ordinary padding text` : '');
  lines[200] = 'ERROR first'; lines[202] = 'ERROR second';
  const text = lines.join('\n');
  const markers = Array.from(plan(text, 'row', new Set()).render('x'.repeat(36))
    .matchAll(/^\[spotlight_read id=x+ start=(\d+) end=(\d+) of \d+ lines?\]$/gm));
  expect(markers.length).toBeGreaterThan(0);
  for (const [marker, start, end] of markers) {
    expect(lines.slice(Number(start) - 1, Number(end)).join('\n').length).toBeGreaterThan(marker.length);
  }
});

test('unified diffs keep file and hunk headers and changed lines, dropping most context', () => {
  const lines = ['diff --git a/src/app.ts b/src/app.ts', 'index 1111111..2222222 100644', '--- a/src/app.ts', '+++ b/src/app.ts'];
  for (let hunk = 0; hunk < 12; hunk++) {
    lines.push(`@@ -${hunk * 40 + 1},30 +${hunk * 40 + 1},32 @@ function section${hunk}()`);
    for (let i = 0; i < 14; i++) lines.push(` context line ${hunk} ${i} ${'padding '.repeat(6)}`);
    lines.push(`-removed line ${hunk}`);
    lines.push(`+added line ${hunk}`);
    for (let i = 0; i < 14; i++) lines.push(` context after ${hunk} ${i} ${'padding '.repeat(6)}`);
  }
  const text = lines.join('\n');
  const id = 'x'.repeat(36);
  const view = plan(text, 'inspect changes', new Set()).render(id);
  expect(view.length).toBeLessThan(text.length * 0.5);
  for (const line of lines.filter(l => /^(?:diff --git |index |--- |\+\+\+ |@@ |-removed |\+added )/.test(l))) {
    expect(view).toContain(line);
  }
  const visible = new Set(view.split('\n'));
  const context = lines.filter(l => l.startsWith(' context'));
  const keptContext = context.filter(l => visible.has(l)).length;
  expect(keptContext).toBeGreaterThan(0);
  expect(keptContext).toBeLessThan(context.length * 0.6);
  expect(view).toMatch(/\[spotlight_read id=x+ start=\d+ end=\d+ of \d+ lines\]/);
});

test('text outside diff hunks keeps normal selection', () => {
  const prose = Array.from({ length: 20 }, (_, i) => [
    `## Section ${i}`,
    `Paragraph ${i} describes the deployment process and its ordinary checks.`,
    `- bullet ${i} is an ordinary list item`,
    `Closing note ${i} with more details about the process.`,
  ].join('\n'));
  const diffBlock = ['```diff', 'diff --git a/x.ts b/x.ts', '--- a/x.ts', '+++ b/x.ts',
    '@@ -1,3 +1,3 @@', ' keep', '-old', '+new', ' tail', '```'].join('\n');
  const text = [...prose.slice(0, 10), diffBlock, ...prose.slice(10)].join('\n');
  expect(text.length).toBeGreaterThan(2400);
  const view = plan(text, 'qqq zzz', new Set()).render('x'.repeat(36));
  const visible = new Set(view.split('\n'));
  const paragraphs = text.split('\n').filter(l => l.startsWith('Paragraph '));
  expect(paragraphs.filter(l => visible.has(l)).length).toBeGreaterThan(0);
  for (const line of ['diff --git a/x.ts b/x.ts', '@@ -1,3 +1,3 @@', '-old', '+new']) expect(view).toContain(line);
});

test('window reservations never displace mandatory diagnostics', () => {
  const errors = Array.from({length: 180}, (_, i) => `fatal: unique diagnostic number ${i}`);
  const p = plan(`${log}\n${errors.join('\n')}`, 'processing', new Set(), true);
  for (const policy of [true, 'overflow'] as const) {
    const lines = new Set(p.render('x'.repeat(36), p.items.map(() => 0.99), policy).split('\n'));
    expect(errors.every(line => lines.has(line))).toBe(true);
  }
});

test('local ranking prefers rare query words over words every line shares', () => {
  const lines = Array.from({ length: 300 }, (_, i) => `const value_${'abcdefghij'[i % 10]}${i} = handler(request, options); // step`);
  lines[173] = 'const limit = quotaFor(request, tenant); // step';
  const text = lines.join('\n');
  expect(plan(text, '', new Set(), false, 'request handler quotaFor').render('r')).toContain(lines[173]!);
});

test('local ranking shows one-off records among routine ones without a matching query', () => {
  const lines = Array.from({ length: 300 }, (_, i) => `event=${i} worker heartbeat within normal limits`);
  for (const i of [61, 147, 233]) lines[i] = `event=${i} ledger replayed debit ${'abc'[i % 3]} after restart`;
  const view = plan(lines.join('\n'), '', new Set(), false, 'heartbeat').render('r');
  for (const i of [61, 147, 233]) expect(view).toContain(lines[i]!);
});

test('a few diagnostics bypass the budget; a text about errors does not', () => {
  const line = (i: number) => `  step ${'abcdefghijklmnop'[i % 16]}${i} copies one more block of ordinary content`;
  const few = Array.from({ length: 400 }, (_, i) => i % 50 === 25 ? `ERROR ${i} ${'x'.repeat(700)}` : line(i));
  const kept = plan(few.join('\n'), '', new Set(), false, 'content').render('r');
  for (const i of few.keys()) if (i % 50 === 25) expect(kept).toContain(few[i]!);
  const themed = Array.from({ length: 400 }, (_, i) => `throw new ParseError(${i}, "${'abcdefghijklmnop'[i % 16]}${i}")`);
  const text = themed.join('\n');
  expect(plan(text, '', new Set(), false, 'content').render('r').length).toBeLessThan(text.length * 0.45);
});

test('leftover budget extends excerpts but never spends it on repeated lines', () => {
  const lines = Array.from({ length: 400 }, (_, i) => i < 200 ? `unique ${'abcdefghijklmnop'[i % 16]}${i} statement about the run` : 'heartbeat ok');
  const view = plan(lines.join('\n'), '', new Set(), false, 'statement').render('r').split('\n');
  expect(view.filter(line => line === 'heartbeat ok').length).toBeLessThanOrEqual(2);
  expect(view.filter(line => line.startsWith('[spotlight_read ')).length).toBeLessThanOrEqual(12);
});

test('a changed line of a large diff never shows without the file it belongs to', () => {
  const lines = Array.from({ length: 100 }, (_, f) => [
    `diff --git a/src/mod${f}.ts b/src/mod${f}.ts`, `index 1111111..2222222 100644`, `--- a/src/mod${f}.ts`, `+++ b/src/mod${f}.ts`,
    '@@ -1,6 +1,12 @@', ...Array.from({ length: 6 }, (_, i) => [` context ${f} ${i} some surrounding code`, `+const added_${f}_${i} = compute(${i});`]).flat(),
  ]).flat();
  for (const query of [undefined, 'review the change']) {
    let file = '', changed = 0;
    for (const line of plan(lines.join('\n'), '', new Set(), false, query).render('r').split('\n')) {
      if (line.startsWith('diff --git ')) file = /mod\d+/.exec(line)![0];
      const owner = /^\+const added_(\d+)_/.exec(line);
      if (!owner) continue;
      changed++;
      expect(file).toBe(`mod${owner[1]}`);
    }
    expect(changed).toBeGreaterThan(20);
  }
});

test('local ranking keeps part of every quarter when all matches sit in one', () => {
  const lines = Array.from({ length: 600 }, (_, i) =>
    `${i < 100 ? 'needle setting' : 'other statement'} ${'abcdefghijklmnop'[i % 16]}${i} with some more ordinary text`);
  const view = plan(lines.join('\n'), '', new Set(), true, 'needle setting').render('r').split('\n');
  for (let quarter = 0; quarter < 4; quarter++) {
    expect(lines.slice(quarter * 150, quarter * 150 + 150).filter(line => view.includes(line)).length).toBeGreaterThan(5);
  }
});

test('common failure formats stay visible among many mentions of errors', () => {
  const formats: ((i: number) => string)[] = [
    i => `  ${i}:7  error  Unexpected value ${i}  no-undef`, i => `/src/a${i}.js:${i}:3: Unexpected [Error/no-undef]`, i => `Step ${i} failed: exit status 1`,
    i => `  ● suite ${i} › case failed`, i => `time=t${i} level=error msg="lost ${i}"`, i => `{"level":"error","msg":"lost ${i}"}`,
    i => `npm error code E${i}`, i => `[error] lost block ${i}`, i => `12:00:01 error lost block ${i}`, i => `src/a${i}.ts(3,1): error TS2345: bad ${i}`,
    i => `ValueError: bad value ${i}`, i => `not ok ${i} - failed case`, i => `test_${i} FAILED`, i => `(fail) case ${i} [1ms]`,
  ];
  for (const format of formats) {
    const lines = Array.from({ length: 1200 }, (_, i) => i % 30 === 7 ? format(i) : `record ${(i * 7919).toString(36)} copied to ${(i * 104729).toString(36)}`);
    const view = plan(lines.join('\n'), '', new Set(), true, 'copy records').render('r').split('\n');
    const shown = lines.filter((line, i) => i % 30 === 7 && view.includes(line)).length;
    expect([format(7), shown]).toEqual([format(7), 40]);
  }
});

test('more failures than the limit still show the first ones', () => {
  const lines = Array.from({ length: 1500 }, (_, i) => i % 10 === 3 ? `test_${i} FAILED in setup` : `test_${i} PASSED`);
  const view = plan(lines.join('\n'), '', new Set(), true, 'run tests').render('r').split('\n');
  expect(view.filter(line => line.includes('FAILED')).length).toBeGreaterThanOrEqual(100);
});

test('short sectioned output keeps every section start and its last line', () => {
  const sections = ['build', 'lint', 'types', 'deploy', 'smoke'].flatMap((name, s) =>
    [`=== ${name}`, ...Array.from({ length: 12 }, (_, i) => `${name} detail ${'abcdefghijkl'[i]}${s} with the ordinary text of a step`)]);
  const view = plan([...sections, 'exit 3'].join('\n'), '', new Set(), true, 'check the pipeline').render('r').split('\n');
  expect(view.at(-1)).toBe('exit 3');
  for (const [i, line] of sections.entries()) if (line.startsWith('===')) {
    expect(view).toContain(line);
    expect(view).toContain(sections[i + 1]!);
  }
});

test('a patch line in git log -p brings its commit and its file', () => {
  const commits = Array.from({ length: 30 }, (_, c) => [
    `commit ${String(c).padStart(8, 'a')}`, 'Author: A <a@example.com>', '', `    Subject number ${c}`, '',
    `diff --git a/src/m${c}.ts b/src/m${c}.ts`, `--- a/src/m${c}.ts`, `+++ b/src/m${c}.ts`, '@@ -1,8 +1,16 @@',
    ...Array.from({ length: 8 }, (_, i) => [` context ${c} ${i} surrounding code`, `+const added_${c}_${i} = compute(${i});`]).flat(), '',
  ]).flat();
  const view = plan(commits.join('\n'), '', new Set(), true, 'review changes').render('r').split('\n');
  let changed = 0;
  for (const line of view) {
    const owner = /^\+const added_(\d+)_/.exec(line);
    if (!owner) continue;
    changed++;
    expect(view).toContain(`    Subject number ${owner[1]}`);
    expect(view).toContain(`diff --git a/src/m${owner[1]}.ts b/src/m${owner[1]}.ts`);
  }
  expect(changed).toBeGreaterThan(10);
});

test('failures lead unrelated one-off lines in a routine log, however many there are', () => {
  const lines = Array.from({ length: 1500 }, (_, i) => i % 9 === 4 ? `collected plugin ${(i * 7919).toString(36)} from cache` : `test ${i} PASSED`);
  const failed = Array.from({ length: 12 }, (_, i) => 60 + i * 117);
  for (const i of failed) lines[i] = `test_${(i * 7919).toString(36)} FAILED in setup`;
  const view = plan(lines.join('\n'), '', new Set(), true, 'run tests').render('r');
  for (const i of failed) expect(view).toContain(lines[i]!);
});

test('leftover budget does not run into blank or wordless lines', () => {
  const rows = Array.from({ length: 60 }, (_, i) => `row ${'abcdefghijklmnop'[i % 16]}${i},value,note`);
  for (const filler of ['', ',,,,,,']) {
    const view = plan([...rows, ...Array(3000).fill(filler)].join('\n'), '', new Set(), true, 'row').render('r').split('\n');
    expect(view.filter(line => line === filler).length).toBeLessThan(5);
  }
});

test('one long line full of the word error does not bypass the budget', () => {
  const records = Array.from({ length: 1200 }, (_, i) => `{"id":${i},"name":"${(i * 7919).toString(36)}","error":null,"padding":"${'z'.repeat(40)}"}`);
  const text = `[${records.join(',')}]`;
  expect(plan(text, '', new Set(), true, 'records').render('r').length).toBeLessThan(16_000);
});

test('a long line cut in many places names the recovery id once, on that line', () => {
  const line = `{"payload":"${Array.from({ length: 60 }, (_, i) => `chunk-${i}-${'x'.repeat(700)}`).join('')}"}`;
  const view = plan(line, 'chunk-7', new Set(), true, 'chunk-7').render('5ee72a1c');
  const notes = view.match(/…\[\+[\d,]+ chars: line 1(; spotlight_read id=\S+ start=1 end=1)?\]/g) ?? [];
  expect(notes.length).toBeGreaterThan(1);
  const named = notes.filter(note => note.includes('spotlight_read'));
  expect(named.length).toBe(1);
  expect(named[0]).toContain('spotlight_read id=5ee72a1c start=1 end=1');
});
