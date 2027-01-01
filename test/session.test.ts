import { call } from './fixture.ts';
import { expect, test } from 'bun:test';
import type { ToolResultMessage } from '@oh-my-pi/pi-ai';
import type { ContextEvent } from '@oh-my-pi/pi-coding-agent';
import { RecoveryError, Spotlight } from '../src/session.ts';

type Messages = ContextEvent['messages'];
type Score = Parameters<Spotlight['context']>[1];
const signal = new AbortController().signal;
const text = Array.from({ length: 320 }, (_, i) => `record ${i}: processed sample`).join('\n');
const rank: Score = async (_, items) => ({ model: 'fake', scores: items.map(() => 0.5), costUsd: 0.002 });

function result(id = 'a', body = text, toolName = 'bash', timestamp = 120): ToolResultMessage {
  return { role: 'toolResult', toolCallId: id, toolName, content: [{ type: 'text', text: body }], isError: false, timestamp };
}

function pair(id = 'a', body = text) {
  return [call(id, 'grep', { pattern: 'sample' }), result(id, body, 'grep')];
}

function bodyOf(messages: Messages | undefined, index = -1) {
  const message = messages?.at(index);
  if (message?.role !== 'toolResult' || message.content[0]?.type !== 'text') throw new Error('Expected text result');
  return message.content[0].text;
}

function marker(body: string) {
  const match = /\[spotlight_read id=(\S+) start=(\d+) end=(\d+) of (\d+) lines?\]/.exec(body);
  if (!match) throw new Error('Missing recovery marker');
  return { id: match[1]!, start: Number(match[2]), end: Number(match[3]), of: Number(match[4]) };
}

test('off is inert; local applies without scoring', async () => {
  const input = [result()];
  const off = new Spotlight('off');
  expect(await off.context(input, rank, signal)).toBeUndefined();
  expect(off.stats.results).toBe(0);
  const local = new Spotlight('local');
  const folded = bodyOf(await local.context(input, rank, signal));
  const saved = text.length - folded.length;
  expect(saved).toBeGreaterThan(0);
  expect(local.stats).toMatchObject({ applied: 1, savedChars: saved, savedTokens: Math.round(saved / 4), judgeCalls: 0 });
});

test('optional end returns through the last line and full reads are counted', async () => {
  const session = new Spotlight('local');
  const folded = bodyOf(await session.context([result()], rank, signal));
  const { id, of } = marker(folded);
  expect(of).toBe(320);
  expect(id).toMatch(/^[0-9a-f]{8}$/);
  expect(session.read(id, 300)).toBe(text.split('\n').slice(299).join('\n'));
  expect(session.stats).toMatchObject({ reads: 1, fullReads: 0, openReads: 1, repeatReads: 0 });
  expect(session.read(id, 1)).toBe(text);
  expect(session.stats).toMatchObject({ reads: 2, fullReads: 1, openReads: 2, repeatReads: 1 });
  expect(session.read(id, 40, 320)).toBe(text.split('\n').slice(39).join('\n'));
  expect(session.stats).toMatchObject({ reads: 3, fullReads: 1, repeatReads: 2 });
  expect(() => session.read(id, 1, 0)).toThrow(RecoveryError);
  expect(session.stats.readFailures).toBe(1);
});

test('recovery ids stay short and unique per folded result', async () => {
  const session = new Spotlight('local');
  const other = text.replaceAll('sample', 'other');
  const first = marker(bodyOf(await session.context([result('a')], rank, signal)));
  const second = marker(bodyOf(await session.context([result('b', other)], rank, signal)));
  expect(first.id).toMatch(/^[0-9a-f]{8}$/);
  expect(second.id).toMatch(/^[0-9a-f]{8}$/);
  expect(first.id).not.toBe(second.id);
  expect(session.read(first.id, 1, 2)).toBe(text.split('\n').slice(0, 2).join('\n'));
  expect(session.read(second.id, 1, 2)).toBe(other.split('\n').slice(0, 2).join('\n'));
});

test('small read-only shell output stays whole; large or compound shell output folds', async () => {
  const small = Array.from({ length: 120 }, (_, i) => `diff --git a/file${i}.ts b/file${i}.ts`).join('\n');
  expect(small.length).toBeGreaterThan(2400);
  expect(small.length).toBeLessThan(8000);
  for (const command of ['git show HEAD:src/app.ts', 'git diff --stat', 'git log --oneline -5',
    'git -C repo diff', 'git --no-pager log -5',
    'cat src/app.ts', "sed -n '1,40p' src/app.ts", 'nl -ba src/app.ts', 'head -n 40 src/app.ts', 'tail -n 40 src/app.ts']) {
    const session = new Spotlight('local');
    const output = await session.context([call('a', 'bash', { command }), result('a', small, 'bash')], rank, signal);
    expect(output, command).toBeUndefined();
    expect(session.stats.results, command).toBe(0);
  }
  const large = Array.from({ length: 300 }, (_, i) => `diff --git a/file${i}.ts b/file${i}.ts`).join('\n');
  for (const [command, body] of [
    ['cat src/app.ts', large], ['git show HEAD:src/app.ts', large],
    ['cat a | sh', small], ['cat a > out', small], ['git show --ext-diff HEAD', small],
    ['git diff --output=x', small], ['git -c diff.external=evil diff', small],
    ['cat a && rm b', small], ['sort log', small],
  ] as const) {
    const session = new Spotlight('local');
    const output = await session.context([call('a', 'bash', { command }), result('a', body, 'bash')], rank, signal);
    expect(output, command).toBeDefined();
    expect(session.stats.results, command).toBe(1);
  }
});

test('immutable replacements, stable history, exact session-only recovery and aggregate accounting', async () => {
  const session = new Spotlight('on');
  const input: Messages = [result('small', 'short'), ...pair()];
  const before = structuredClone(input);
  const output = await session.context(input, rank, signal);
  expect(output).not.toBe(input);
  expect(output?.[0]).toBe(input[0]);
  expect(output?.[2]).not.toBe(input[2]);
  expect(input).toEqual(before);
  const folded = bodyOf(output);
  const { id, start, end } = marker(folded);
  const range = text.split('\n').slice(start - 1, end).join('\n');
  expect(session.read(id, start, end)).toBe(range);
  const unknown = new Spotlight('local');
  expect(() => unknown.read(id, start, end)).toThrow(RecoveryError);
  expect(() => unknown.read(id, start, end)).toThrow('Unknown Spotlight id. Copy it exactly from a marker in this session, or rerun the source tool.');
  for (const [a, b] of [[0, 2], [2, 1], [1.5, 2]]) expect(() => session.read(id, a!, b!)).toThrow(RecoveryError);
  expect(() => session.read(id, 0, 2)).toThrow('Invalid line range. Use 1 <= start <= end; this result has 320 lines.');
  expect(() => session.read(id, 321, 321)).toThrow('Line 321 is past the end. This result has 320 lines.');
  expect(session.read(id, 1, 321)).toBe(`${text}\n[spotlight_read: returned lines 1-320; this result has 320 lines]`);
  const trailing = new Spotlight('local');
  const trailingView = bodyOf(await trailing.context(pair('t', `${text}\n`), rank, signal));
  const { id: trailingId } = marker(trailingView);
  expect(trailing.read(trailingId, 1, 321)).toBe(`${text}\n[spotlight_read: returned lines 1-320; this result has 320 lines]`);
  expect(() => trailing.read(trailingId, 321, 321)).toThrow('Line 321 is past the end. This result has 320 lines.');
  const readChars = range.length + text.length;
  expect(session.stats).toMatchObject({ reads: 2, readFailures: 5, readChars });
  expect(session.tools.grep).toEqual({ applied: 1, savedChars: text.length - folded.length, reads: 2, readChars });
  const later = await session.context([...before, { role: 'user', timestamp: 130, content: 'different request' }], rank, signal);
  expect(bodyOf(later, 2)).toBe(bodyOf(output));
  expect(session.stats).toMatchObject({ applied: 1, reads: 2, readFailures: 5, readChars, judgeCalls: 1, costUsd: 0.002 });
  expect(session.stats.judgeMs).toBeGreaterThanOrEqual(0);
  expect(JSON.stringify(session.stats)).not.toContain('record');
});

test('only new results, tool intent and current post-opt-in request reach the ranker', async () => {
  const session = new Spotlight('on', 100);
  const sent: string[] = [];
  const messages: Messages = [
    { role: 'user', timestamp: 80, content: 'old prompt' },
    result('old', 'old output '.repeat(500), 'bash', 90),
    call('pending', 'bash', {}, 'old purpose', 95), result('pending'),
    call('a', 'grep', { pattern: 'private command' }), result('a', text, 'grep'),
    { role: 'user', timestamp: 130, content: [{ type: 'text', text: 'current request' }] },
    call('b', 'grep', {}, 'inspect records', 140), result('b', text, 'grep', 150),
    call('c', 'grep', {}, 'inspect records', 140), result('c', text, 'grep', 151),
  ];
  const output = await session.context(messages, async (intent, items, abort) => {
    sent.push([intent, ...items].join('\n'));
    return rank(intent, items, abort);
  }, signal);
  expect(sent).toHaveLength(2);
  expect(sent.join('')).not.toMatch(/old prompt|old output|old purpose|private command/);
  expect(sent[0]).toContain('inspect records');
  expect(sent[0]).not.toContain('current request');
  expect(sent[1]).toContain('current request');
  expect(bodyOf(output, -1)).toBe(bodyOf(output, -3));
  expect(session.stats).toMatchObject({ results: 3, cacheHits: 1, judgeCalls: 2, costUsd: 0.004 });
});

test('protected, ranged, unpaired or nontext reads and unsafe results stay untouched', async () => {
  const session = new Spotlight('on');
  const messages: Messages = [];
  for (const path of ['AGENTS.md', 'src/CLAUDE.md', 'skill://board', '/skills/x/notes', 'agent://Report',
    'vault://notes', 'foo.ts:2-12', 'foo.ts:raw', 'foo.ts#L4', 'foo.ts:5-', 'https://example.com/doc:5-9']) {
    messages.push(call(path, 'read', { path }), result(path, text, 'read'));
  }
  for (const [name, args] of [
    ['bash', { command: 'cat agent://Report' }], ['grep', { pattern: 'x', path: 'local://1.log' }],
    ['eval', { code: 'print(read("agent://Report"))' }], ['eval', { code: 'await read(`AGENTS.md`)' }],
    ['eval', { code: 'await tool.spotlight_read({ id, start: 1, end: 700 })' }],
  ] as const) {
    messages.push(call(JSON.stringify(args), name, args), result(JSON.stringify(args), text, name));
  }
  messages.push(call('range', 'read', { path: 'file', offset: 1 }), result('range', text, 'read'),
    result('unpaired', text, 'read'), result('unknown', text, 'custom'), result('recover', text, 'spotlight_read'),
    result('token', text + '\nghp_0123456789abcdef'), result('tiny', 'short'), { ...result('err'), isError: true },
    { ...result('mixed'), content: [{ type: 'text', text }, { type: 'image', data: 'AA==', mimeType: 'image/png' }] });
  expect(await session.context(messages, rank, signal)).toBeUndefined();
  expect(session.stats.judgeCalls).toBe(0);
  const normal = await session.context([call('ok', 'read', { path: 'src/main.ts' }), result('ok', text, 'read')], rank, signal);
  marker(bodyOf(normal));
  expect(session.stats.judgeCalls).toBe(1);
});

test('results the judge must not see still fold locally, and nothing is sent', async () => {
  const cases: [string, Parameters<typeof call>[2], string, string?][] = [
    ['read', { path: 'https://example.com/changelog' }, text],
    ['read', { path: '.env.local' }, text],
    ['read', { path: 'keys/id_rsa' }, text],
    ['read', { path: 'credentials.json' }, text],
    ['grep', { pattern: 'token = "abc"' }, text],
    ['grep', { pattern: 'sample' }, text + '\nAPI_KEY=do-not-send'],
    ['grep', { pattern: 'sample' }, text + '\nconst token = readToken();'],
    ['grep', { pattern: 'sample' }, text + '\nSESSION_COOKIE=123'],
    ['grep', { pattern: 'sample' }, text + '\nsee https://example.com'],
    ['grep', { pattern: 'sample' }, text, 'find password=hunter2'],
    ['bash', { command: 'curl https://example.com' }, text],
    ['eval', { language: 'py', code: 'print(rows)', title: 'List rows' }, text],
  ];
  for (const [name, args, body, intent] of cases) {
    const session = new Spotlight('on');
    const messages: Messages = [call('a', name, args, intent), result('a', body, name)];
    const label = `${name} ${JSON.stringify(args)}`;
    const { id } = marker(bodyOf(await session.context(messages, async () => { throw new Error('sent'); }, signal)));
    expect(session.read(id, 1, body.split('\n').length), label).toBe(body);
    expect(session.stats.judgeCalls, label).toBe(0);
    expect(session.tools[name]!.applied, label).toBe(1);
  }
});

test('blocked results do not change what a later allowed result sends', async () => {
  const sent: string[][] = [];
  const score: Score = async (intent, items, abort) => { sent.push([intent, ...items]); return rank(intent, items, abort); };
  for (const before of [[], pair('blocked', `${text}\npassword=hunter2`), [result('shell')]]) {
    await new Spotlight('on').context([...before, ...pair()], score, signal);
  }
  expect(sent).toHaveLength(3);
  expect(sent[1]).toEqual(sent[0]!);
  expect(sent[2]).toEqual(sent[0]!);
});

test('failure or malformed scores produce a stable structural fold', async () => {
  for (const score of [async () => { throw new Error('offline'); }, async () => ({ model: 'fake', scores: [NaN] })]) {
    const session = new Spotlight('on');
    const output = await session.context(pair(), score, signal);
    marker(bodyOf(output));
    expect(await session.context(pair(), rank, signal)).toEqual(output);
    expect(session.stats).toMatchObject({ fallbacks: 1, applied: 1, judgeCalls: 1 });
  }
});

test('abort stops waiting even when the ranker ignores its signal', async () => {
  const session = new Spotlight('on');
  const controller = new AbortController();
  let observed: AbortSignal | undefined;
  const pending = session.context(pair(), (_, __, abort) => {
    observed = abort;
    return new Promise(() => {});
  }, controller.signal);
  controller.abort();
  marker(bodyOf(await pending));
  expect(observed?.aborted).toBe(true);
  expect(session.stats.fallbacks).toBe(1);
});

test('the whole batch shares one timeout and later results fall back locally', async () => {
  const session = new Spotlight('on');
  let observed: AbortSignal | undefined;
  const output = await session.context([...pair(), ...pair('b', 'second ' + text)], (_, __, abort) => {
    observed = abort;
    return new Promise(() => {});
  }, signal);
  expect(observed?.aborted).toBe(true);
  expect(session.stats).toMatchObject({ applied: 2, fallbacks: 2, judgeCalls: 1 });
  marker(bodyOf(output));
});

test('a line cut inside itself names the id that reads it whole', async () => {
  const line = `{"payload":"${'x'.repeat(20000)}","cursor":"next-page"}`;
  const session = new Spotlight('local');
  const folded = bodyOf(await session.context([result('a', line, 'grep')], rank, signal));
  const note = /…\[\+[\d,]+ chars: line 1; spotlight_read id=([0-9a-f]{8}) start=1 end=1\]/.exec(folded);
  if (!note) throw new Error(`Missing recovery note: ${folded.slice(0, 200)}`);
  expect(session.read(note[1]!, 1, 1)).toBe(line);
});

test('capacity pressure leaves existing recovery and replay intact', async () => {
  const session = new Spotlight('local');
  const first = bodyOf(await session.context([result()], rank, signal));
  const { id } = marker(first);
  const batch = Array.from({ length: 520 }, (_, i) => result(`other-${i}`));
  const output = await session.context(batch, rank, signal);
  expect(output?.at(-1)).toBe(batch.at(-1));
  expect(session.read(id, 1, 1)).toBe(text.split('\n')[0]!);
  expect(bodyOf(await session.context([result()], rank, signal))).toBe(first);
});


test('orphan and shell results cannot be scored; local cache cannot replace a judge decision', async () => {
  const session = new Spotlight('on', 100);
  const input: Messages = [
    result('orphan', text, 'grep'),
    call('shell', 'bash', {command:'cat .env; echo done'}), result('shell'),
    call('ordinary', 'bash', {command:'sort log'}), result('ordinary'),
    call('page', 'read', {path:'https://example.com/notes'}), result('page', text, 'read'),
    ...pair('cookie', text + '\nSESSION_COOKIE=123'),
  ];
  await session.context(input, rank, signal);
  expect(session.stats.judgeCalls).toBe(0);
  const earlier = session.stats.cacheHits;
  await session.context(pair('paired'), rank, signal);
  expect(session.stats.judgeCalls).toBe(1);
  expect(session.stats.cacheHits).toBe(earlier);
});

test('overlapping sends preserve a byte-identical folded prefix and one decision', async () => {
  const session = new Spotlight('on');
  const gate = Promise.withResolvers<void>();
  const slow: Score = async (...args) => { await gate.promise; return rank(...args); };
  const first = session.context(pair(), slow, signal);
  const second = session.context([...pair(), result('tail', 'ok')], slow, signal);
  gate.resolve();
  const prefix = await first;
  const longer = await second;
  expect(JSON.stringify(longer?.slice(0, 2))).toBe(JSON.stringify(prefix));
  expect(session.stats).toMatchObject({ judgeCalls: 1, joined: 1, prefixReuses: 1 });
  const {id} = marker(bodyOf(longer, 1));
  expect(session.read(id, 1, 320)).toBe(text);
});

test('named syntax skips judge, keeps diagnostics and recovers; ambiguous and partial reads rank', async () => {
  const source = ['// error: invalid status', ...Array.from({length: 130}, (_, n) => `export function item${n}() { return ${n}; }`)].join('\n');
  for (const [intent, input, calls] of [
    ['change item56', source, 0], ['compare item56 and item77', source, 1],
    ['change item56', source + '\nfunction broken(', 1], ['find the bug', source, 1],
  ] as const) {
    const session = new Spotlight('on');
    const messages = [call('s', 'read', {path: 'items.ts'}, intent), result('s', input, 'read')];
    const view = bodyOf(await session.context(messages, rank, signal));
    expect(session.stats.judgeCalls).toBe(calls);
    expect(view).toContain('// error: invalid status');
    if (!calls) expect(view).toContain('export function item56() { return 56; }');
    const { id, start, end } = marker(view);
    expect(session.read(id, start, end)).toBe(input.split('\n').slice(start - 1, end).join('\n'));
    expect(bodyOf(messages)).toBe(input);
  }
});
