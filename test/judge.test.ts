import { expect, test } from 'bun:test';
import type { ExtensionContext } from '@oh-my-pi/pi-coding-agent';
import { createRank, resolveJudge } from '../src/judge';

const model = {
  provider: 'example', id: '@test/org/decision', api: 'workers-ai-systemone',
  baseUrl: 'https://judge.invalid/run', input: ['text'],
};
const role = () => `${model.provider}/${model.id}`;
const ctx = {
  sessionManager: { getSessionId: () => 'session' },
  modelRegistry: {
    getAvailable: (kind: string) => kind === 'judge' ? [{ ...model, provider: 'alternate' }, model] : [],
    resolveModelHeaders: async () => ({ 'X-Test': 'synthetic' }),
    resolver: () => () => 'synthetic',
  },
} as unknown as ExtensionContext;
const answer = (noul: number) => ({ type: 'noul', noul });
const signal = new AbortController().signal;

test('requires an exact available primary and reads role changes', () => {
  expect(resolveJudge(ctx, role).provider).toBe('example');
  expect(resolveJudge(ctx, () => `alternate/${model.id}`).provider).toBe('alternate');
  for (const selector of [undefined, model.id, `missing/${model.id}`]) {
    expect(() => resolveJudge(ctx, () => selector)).toThrow();
  }
});

test('batches bounded excerpts, returns scores in source order and ignores generated text', async () => {
  const calls: string[] = [];
  const rank = createRank(role, async (url, init) => {
    calls.push(String(url));
    const body = JSON.parse(String(init?.body));
    expect(body.state).toEqual({ intent: 'x'.repeat(800), item0: 'a'.repeat(800), item1: 'b' });
    expect(body.model).toBe('decision');
    expect(Object.keys(body.questions)).toEqual(['item0', 'item1']);
    return Response.json({ result: {
      model: 'decision', usage: { cost: 0.003 },
      answers: { item1: answer(1), item0: answer(0) }, text: 'replacement',
    } });
  });
  const items = ['a'.repeat(900), 'b'];
  expect(await rank(ctx, 'x'.repeat(900), items, signal)).toEqual({ model: role(), scores: [0, 1], costUsd: 0.003 });
  expect(items[0]).toHaveLength(900);
  expect(calls).toEqual([`${model.baseUrl}/${model.id}`]);
});

test('rejects incomplete, invalid or substituted results instead of selecting a fallback', async () => {
  for (const result of [
    { answers: {} },
    { answers: { item0: answer(-0.1) } },
    { answers: { item0: answer(1.1) } },
    { model: 'other', answers: { item0: answer(0.5) } },
  ]) {
    let calls = 0;
    const rank = createRank(role, async () => {
      calls++;
      return Response.json({ result });
    });
    await expect(rank(ctx, 'intent', ['a'], signal)).rejects.toThrow();
    expect(calls).toBe(1);
  }
});

test('rejects oversized and cancelled batches before sending data', async () => {
  let calls = 0;
  const rank = createRank(role, async () => {
    calls++;
    return new Response(null, { status: 400 });
  });
  await expect(rank(ctx, '', Array(13).fill('a'), signal)).rejects.toThrow(RangeError);
  await expect(rank(ctx, '', ['a'], AbortSignal.abort(new Error('deadline')))).rejects.toThrow('deadline');
  expect(calls).toBe(0);
});

test('propagates a caller deadline to an in-flight native request', async () => {
  const controller = new AbortController();
  let cancelled = false;
  const rank = createRank(role, async (_, init) => {
    controller.abort(new Error('deadline'));
    cancelled = init?.signal?.aborted === true;
    throw new Error('cancelled');
  });
  await expect(rank(ctx, '', ['a'], controller.signal)).rejects.toThrow();
  expect(cancelled).toBe(true);
});
