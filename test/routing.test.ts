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
