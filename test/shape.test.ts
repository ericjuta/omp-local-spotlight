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
    const m = /^\[spotlight_read id=abc start=(\d+) end=(\d+)\]$/.exec(line);
    if (!m) restored.push(line);
    else {
      expect(Number(m[1])).toBe(restored.length + 1);
      expect(Number(m[2])).toBeLessThanOrEqual(lines.length);
      restored.push(...lines.slice(Number(m[1]) - 1, Number(m[2])));
    }
  }
  expect(restored.join('\n')).toBe(text);
});

test('folds repeats and already seen raw lines without changing caller state', () => {
  const known = '   already read   ';
  const seen = new Set([known]);
  const text = [known, ...Array(500).fill('heartbeat'), 'done'].join('\n');
  expect(plan(text, '', seen).render('r')).toBe([
    '[spotlight_read id=r start=1 end=1]', 'heartbeat',
    '[spotlight_read id=r start=3 end=501]', 'done',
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
  expect(compact).toContain('[spotlight_read id=one start=1 end=1]');
  expect(compact.startsWith('{"events":[')).toBe(true);
  expect(compact.endsWith('"cursor":"next-page"}')).toBe(true);
});

test('window reservations never displace mandatory diagnostics', () => {
  const errors = Array.from({length: 180}, (_, i) => `fatal: unique diagnostic number ${i}`);
  const p = plan(`${log}\n${errors.join('\n')}`, 'processing', new Set(), true);
  for (const policy of [true, 'overflow'] as const) {
    const lines = new Set(p.render('x'.repeat(36), p.items.map(() => 0.99), policy).split('\n'));
    expect(errors.every(line => lines.has(line))).toBe(true);
  }
});
