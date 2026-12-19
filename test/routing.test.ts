import { plan } from '../src/shape.ts';
import { expect, test } from 'bun:test';
import { routingCases } from '../bench/routing.ts';
import { Spotlight } from '../src/session.ts';
import { call } from './fixture.ts';
import type { ContextEvent } from '@oh-my-pi/pi-coding-agent';

for (const { target, files, intent } of routingCases()) {
  test(`follow ${target.trace} through incrementally folded results`, async () => {
    const session = new Spotlight('local');
    const messages: ContextEvent['messages'] = [{ role: 'user', timestamp: 100, content: intent }];
    const expected = [[target.trace, target.customer], [target.customer, target.pool, target.stale],
      [target.pool, target.primary]];
    const views: string[] = [];
    for (const [file, text] of Object.entries(files)) {
      messages.push(call(file, 'bash', { command: `cat ${file}` }, 'inspect records'),
        { role: 'toolResult', toolName: 'bash', toolCallId: file, timestamp: 120, isError: false,
          content: [{ type: 'text', text }] });
      const output = await session.context(messages, async () => { throw Error('Unexpected judge'); }, new AbortController().signal);
      const current = output?.flatMap(m => m.role === 'toolResult' && m.content[0]?.type === 'text' ? [m.content[0].text] : []);
      expect(current?.slice(0, -1)).toEqual(views);
      const view = current!.at(-1)!;
      expect(view).toContain('[spotlight_read id=');
      expect(view.length).toBeLessThan(text.length * 0.3);
      expect(view.length).toBeLessThanOrEqual(1200);
      for (const token of expected[views.length]!) expect(view.includes(token)).toBe(true);
      views.push(view);
    }
  });
}

test('a new user turn discards links from earlier results', async () => {
  const { files, intent, target } = routingCases()[3]!;
  const session = new Spotlight('local');
  const messages: ContextEvent['messages'] = [];
  for (const [file, content] of [['requests.log', intent], ['routes.ts', 'Inspect route definitions']] as const) {
    messages.push({ role: 'user', timestamp: 100, content },
      call(file, 'bash', { command: `cat ${file}` }),
      { role: 'toolResult', toolName: 'bash', toolCallId: file, timestamp: 120, isError: false,
        content: [{ type: 'text', text: files[file] }] });
  }
  const output = await session.context(messages, async () => { throw Error('Unexpected judge'); }, new AbortController().signal);
  const route = output?.at(-1);
  if (route?.role !== 'toolResult' || route.content[0]?.type !== 'text') throw Error('Missing route view');
  expect(route.content[0].text).toContain('[spotlight_read id=');
  expect(route.content[0].text.includes(target.customer)).toBe(false);
});

test('ambiguous, absent, oversized or diagnostic links retain normal context', () => {
  const lines = Array.from({ length: 500 }, (_, i) => `record${i} field=background`);
  const render = (extra: string) => plan([...lines, extra].join('\n'), '', new Set(), false,
    new Set(['ticket123'])).render('fixture');
  for (const extra of ['unrelated', 'ticket123 a\nticket123 b', `ticket123 ${'x'.repeat(300)}`,
    'ticket123 result\nERROR diagnostic']) {
    expect(render(extra).length).toBeGreaterThan(2400);
  }
  expect(render('ticket123 result\nERROR diagnostic')).toContain('ERROR diagnostic');
});

test('only compact uniform failure tables with a unique link', () => {
  const rows = Array.from({ length: 240 }, (_, i) => `ticket${i},package${i},unix,failed`);
  const render = (lines: string[], id = 'ticket123') =>
    plan(lines.join('\n'), '', new Set(), false, new Set([id])).render('fixture');
  const view = render(rows);
  expect(view).toContain(rows[123]!);
  expect(view).toContain('[spotlight_read');
  expect(view.length).toBeLessThanOrEqual(1200);
  expect(render(rows, 'missing123')).toEqual(rows.join('\n'));
  for (const extra of ['ticket123,other,unix,failed', 'fatal: disk full',
    'job0001,TypeError,unix,failed', 'job0002,other,unix,panic',
    'job0003,"quoted,field",unix,failed', 'job0004,other,failed']) {
    const mixed = [...rows, extra];
    expect(render(mixed)).toEqual(mixed.join('\n'));
  }
});
