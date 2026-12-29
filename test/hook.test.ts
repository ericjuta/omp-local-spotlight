import { call } from './fixture.ts';
import { expect, test } from 'bun:test';
import type { ContextEvent, ExtensionAPI, ExtensionContext } from '@oh-my-pi/pi-coding-agent';
import * as zod from '@oh-my-pi/omptype/zod';
import install from '../index.ts';

const output = Array.from({ length: 500 }, (_, i) => `private sample line ${i + 1}: observation accepted`).join('\n');
function history(timestamp = Date.now() + 100) {
  return [
    { role: 'user', content: 'check private observations', timestamp },
    call('call1', 'read', { path: 'input.txt' }, 'inspect input', timestamp),
    { role: 'toolResult', toolName: 'read', toolCallId: 'call1', isError: false, timestamp,
      content: [{ type: 'text', text: output }] },
  ] satisfies ContextEvent['messages'];
}

type Handler = (event: unknown, ctx: ExtensionContext) => Promise<{ messages: ReturnType<typeof history> } | undefined>;
type Read = { id: string; start: number; end: number };
type Tool = {
  execute(call: string, args: Read, signal: undefined, update: undefined, ctx: ExtensionContext): Promise<{ content: { text: string }[] }>;
};
function host(score?: Parameters<typeof install>[1]) {
  const events = new Map<string, Handler>();
  let command: (args: string, ctx: ExtensionContext) => Promise<void>;
  let tool: Tool;
  let notice = '';
  let id = 'first';
  const ctx = {
    ui: { notify(message: string) { notice = message; } },
    sessionManager: { getSessionId: () => id },
  } as unknown as ExtensionContext;
  const pi = {
    zod, tools: ['bash', 'read'],
    getActiveTools: (): string[] => pi.tools,
    async setActiveTools(names: string[]) { pi.tools = names; },
    on(name: string, handler: Handler) { events.set(name, handler); },
    registerCommand(name: string, options: { handler: typeof command }) {
      expect(name).toBe('spotlight-local');
      command = options.handler;
    },
    registerTool(def: Tool) {
      expect(def).toMatchObject({ name: 'spotlight_read', defaultInactive: true, loadMode: 'essential', approval: 'read' });
      tool = def;
    },
  };
  install(pi as unknown as ExtensionAPI, score, () => 'local');
  return {
    pi, ctx,
    switchId() { id = 'second'; },
    lifecycle: (type = 'session_start') => events.get(type)!({ type }, ctx),
    async run(args: string) { await command(args, ctx); return notice; },
    context: (messages = history()) => events.get('context')!({ type: 'context', messages }, ctx),
    async read(args: Read) { return (await tool.execute('read1', args, undefined, undefined, ctx)).content[0]!.text; },
  };
}

async function fold(h: ReturnType<typeof host>) {
  const messages = history();
  const before = structuredClone(messages);
  const result = await h.context(messages);
  expect(messages).toEqual(before);
  const message = result?.messages[2];
  const text = message?.role === 'toolResult' ? message.content : undefined;
  if (!Array.isArray(text) || text[0]?.type !== 'text') throw new Error('Expected a replacement tool result');
  const match = /\[spotlight_read id=(\S+) start=(\d+) end=(\d+) of \d+ lines?\]/.exec(text[0]!.text);
  if (!match) throw new Error('Missing recovery marker');
  return { id: match[1]!, start: Number(match[2]), end: Number(match[2]) };
}

test('off bypasses, local folds only new results and recovers verbatim', async () => {
  let calls = 0;
  const h = host(async () => { calls++; throw new Error(); });
  await h.lifecycle();
  expect(await h.run('status')).toContain('Spotlight: local.');
  await h.run('off');
  expect(await h.context(history())).toBeUndefined();
  expect(h.pi.tools).toEqual(['bash', 'read']);
  await h.run('local');
  expect(h.pi.tools).toEqual(['bash', 'read', 'spotlight_read']);
  expect(await h.context(history(1))).toBeUndefined();
  const marker = await fold(h);
  const counters = await h.run('stats');
  expect(await h.run('debug')).toBe(counters);
  const stats = Object.values(JSON.parse(counters));
  expect(stats.every(Number.isFinite)).toBe(true);
  expect(stats.some(n => Number(n) > 0)).toBe(true);
  expect(counters).toContain('"read_applied":1');
  expect(await h.read(marker)).toContain(output.split('\n')[marker.start - 1]!);
  expect(await h.read({ id: marker.id, start: 1, end: 9999 })).toBe(`${output}\n[spotlight_read: returned lines 1-500; this result has 500 lines]`);
  expect(await h.read({ id: 'missing-id', start: 1, end: 1 })).toBe('Unknown Spotlight id. Copy it exactly from a marker in this session, or rerun the source tool.');
  await h.run('off');
  expect(await h.context()).toBeUndefined();
  expect(h.pi.tools).toEqual(['bash', 'read']);
  expect(await h.read(marker)).not.toContain('private');
  expect(calls).toBe(0);
});

test('only explicit on permits judge data; judge failure preserves recovery and debug excludes content', async () => {
  const contexts: ExtensionContext[] = [];
  const h = host(async ctx => { contexts.push(ctx); throw new Error('private provider error'); });
  await h.lifecycle();
  expect(await h.run('status')).toContain('external');
  await h.run('on please');
  expect(contexts).toHaveLength(0);
  await fold(h);
  expect(await h.run('on')).toContain('external');
  const marker = await fold(h);
  expect(contexts).toEqual([h.ctx]);
  await h.run('on');
  expect(await h.read(marker)).toContain('private sample');
  expect(await h.run('debug')).not.toContain('private');
  h.switchId();
  expect(await h.read(marker)).not.toContain('private');
  expect(await h.context()).toBeUndefined();
});

test('mode changes abort scoring and discard late replacements', async () => {
  const started = Promise.withResolvers<AbortSignal>();
  const finish = Promise.withResolvers<void>();
  const h = host(async (_ctx, _intent, items, signal) => {
    started.resolve(signal);
    await finish.promise;
    return { model: 'fake', scores: items.map(() => 1) };
  });
  await h.lifecycle();
  await h.run('on');
  const result = h.context();
  const signal = await started.promise;
  await h.run('local');
  expect(signal.aborted).toBe(true);
  finish.resolve();
  expect(await result).toBeUndefined();
  expect(await h.run('status')).toContain('Spotlight: local.');
});

test('no recovery tool means no scoring or replacement, including delayed or rejected activation', async () => {
  let calls = 0;
  const h = host(async () => { calls++; throw new Error(); });
  const activation = Promise.withResolvers<void>();
  const activate = h.pi.setActiveTools;
  h.pi.setActiveTools = async (names: string[]) => { await activation.promise; return activate(names); };
  const starting = h.lifecycle();
  await Promise.resolve();
  expect(await h.context(history(1))).toBeUndefined();
  activation.resolve();
  await starting;
  expect(h.pi.tools).toEqual(['bash', 'read', 'spotlight_read']);
  h.pi.setActiveTools = async () => { throw new Error('restricted'); };
  await h.run('on');
  expect(await h.context(history(1))).toBeUndefined();
  h.pi.getActiveTools = () => { throw new Error('host error'); };
  await h.run('on');
  expect(await h.context(history(1))).toBeUndefined();
  expect(calls).toBe(0);
});

for (const type of ['session_start', 'session_clear', 'session_switch', 'session_tree', 'session_branch', 'session_shutdown']) {
  test(`${type} forgets consent and recovery`, async () => {
    const h = host();
    await h.lifecycle();
    await h.run('on');
    const marker = await fold(h);
    await h.lifecycle(type);
    expect(await h.read(marker)).not.toContain('private');
    if (type === 'session_shutdown') expect(await h.context()).toBeUndefined();
    else {
      expect(await h.run('status')).toContain('Spotlight: local.');
      await fold(h);
    }
  });
}
