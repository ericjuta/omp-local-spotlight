#!/usr/bin/env bun
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { routingCases } from '../bench/routing.ts';
import { telemetry } from './fixture.ts';

type Message = {
  role: string;
  tool_call_id?: string;
  toolCallId?: string;
  content: string | { type: string; text?: string }[];
};
type Chat = { model: string; messages: Message[]; tools: { function: { name: string } }[] };

function text(message: Message | undefined): string {
  assert(message, 'Missing tool result');
  if (typeof message.content === 'string') return message.content;
  return message.content.filter(part => part.type === 'text').map(part => part.text).join('\n');
}

function reply(turn: number, name?: string, args?: object): Response {
  const chunk = (delta: object, finish_reason: string | null = null) => `data: ${JSON.stringify({
    id: `chatcmpl-smoke-${turn}`, object: 'chat.completion.chunk', created: 1, model: 'fixture-chat',
    choices: [{ index: 0, delta, finish_reason }],
  })}\n\n`;
  const delta = name ? { tool_calls: [{
    index: 0, id: `call_${turn}`, type: 'function', function: { name, arguments: JSON.stringify(args) },
  }] } : { content: 'Telemetry recovered.' };
  return new Response(chunk({ role: 'assistant' }) + chunk(delta) +
    chunk({}, name ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n', {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
  });
}

async function smoke(executable: string, root: string): Promise<void> {
  const home = join(root, 'home');
  const agent = join(root, 'agent');
  const cwd = join(root, 'workspace');
  await Promise.all([mkdir(home), mkdir(agent), mkdir(cwd)]);
  const sampled = process.env.SMOKE_SAMPLE === "1";
  if (sampled) {
    const dir = join(home, ".config/omp-local-spotlight");
    await mkdir(dir, {recursive:true});
    await writeFile(join(dir, "sample"), "cloudflare-workers-ai/@cf/cloudflare/clef-2\n");
  }
  const { target, files, intent } = routingCases()[3]!;
  const names = Object.keys(files);
  const evidence = [[target.trace, target.customer], [target.customer, target.pool, target.stale],
    [target.pool, target.primary]];
  const routing = !sampled && process.env.SMOKE_ROUTING === '1';
  if (routing) {
    for (const [name, text] of Object.entries(files)) await writeFile(join(cwd, name), text);
  }
  assert(telemetry.length > 24000);
  await writeFile(join(cwd, 'telemetry.txt'), telemetry + '\n');
  const config = join(root, 'config.yml');
  await writeFile(config, 'tools:\n  intentTracing: false\nproviders:\n  cacheWarming: off\nautolearn:\n  enabled: false\n');

  let turn = 0;
  let recoveryId = '';
  let folded = '';
  let recovered = '';
  let start = 0;
  let end = 0;
  const fatal = Promise.withResolvers<never>();
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    // Model discovery and engine probes must not consume scripted turns.
    if (new URL(request.url).pathname !== '/v1/chat/completions') return new Response(null, { status: 404 });
    try {
      assert.equal(request.method, 'POST');
      const body = await request.json() as Chat;
      assert.equal(body.model, 'fixture-chat');
      ++turn;
      if (routing && turn >= 3 && turn <= 5) {
        const view = text(body.messages.find(m => m.role === 'tool' && m.tool_call_id === `call_${turn - 1}`));
        assert.match(view, /\[spotlight_read id=/);
        for (const id of evidence[turn - 3]!) assert(view.includes(id), `Missing ${id} in ${names[turn - 3]}`);
        if (turn < 5) return reply(turn, 'bash', { command: `sed -n '1,1200p' ${names[turn - 2]}` });
        // Recover the first result after three more folds, not the latest result.
        assert.equal(text(body.messages.find(m => m.tool_call_id === 'call_1')), folded);
        return reply(turn, 'spotlight_read', { id: recoveryId, start, end });
      }
      switch (turn) {
        case 1: {
          const names = body.tools.map(t => t.function.name);
          assert(names.includes('bash') && names.includes('spotlight_read'), `Unexpected tools: ${names}`);
          return reply(turn, 'bash', { command: 'sort telemetry.txt' });
        }
        case 2: {
          folded = text(body.messages.find(m => m.role === 'tool' && m.tool_call_id === 'call_1'));
          assert(folded.length < telemetry.length && folded.includes('telemetry station=alpine'), 'Expected excerpts');
          const gap = /\[spotlight_read id=(\S+) start=(\d+) end=(\d+)\]/.exec(folded);
          assert(gap, 'No recovery marker in the model-facing bash result');
          recoveryId = gap[1]!;
          start = Number(gap[2]);
          end = Math.min(Number(gap[3]), start + 2);
          assert(start >= 1 && end >= start);
          if (routing) return reply(turn, 'bash', { command: `sed -n '1,1200p' ${names[0]}` });
          return reply(turn, 'spotlight_read', { id: recoveryId, start, end });
        }
        case routing ? 6 : 3:
          recovered = text(body.messages.find(m => m.role === 'tool' && m.tool_call_id === `call_${turn - 1}`));
          return reply(turn);
        default: throw new Error(`Unexpected chat request ${turn}`);
      }
    } catch (error) {
      fatal.reject(error);
      return new Response(null, { status: 400 });
    }
  } });

  const child = spawn(executable, [
    '--mode', 'rpc', '--no-title', '--no-skills', '--no-rules', '--no-spotlight', '--no-extensions',
    '--tools', 'bash', '--config', config, '--session-dir', join(root, 'sessions'),
    '-e', join(import.meta.dir, 'fixture.ts'), '-e', resolve(process.env.SPOTLIGHT_ENTRY ?? join(import.meta.dir, '../index.ts')),
    '--model', 'spotlight-smoke/fixture-chat',
  ], { cwd, stdio: 'pipe', env: {
    PATH: process.env.PATH, HOME: home, TMPDIR: root, LC_ALL: 'C', TERM: 'dumb', NO_COLOR: '1',
    PI_CODING_AGENT_DIR: agent, PI_AUTO_QA: '0', OMP_SPOTLIGHT_SMOKE_PORT: String(server.port),
    XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local/share'),
    XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local/state'),
  } });
  let diagnostics = '';
  child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-4000); });
  child.on('error', fatal.reject);
  child.stdin.on('error', fatal.reject);
  const closed = Promise.withResolvers<void>();
  child.once('close', () => closed.resolve());
  const lines = createInterface({ input: child.stdout });
  const frames = lines[Symbol.asyncIterator]();
  let phase = 'startup';
  let notice = '';
  const timer = setTimeout(() => fatal.reject(new Error(`OMP timeout: ${phase}`)), 90000);

  // Extension commands can finish locally in the acknowledgement or in a prompt_result.
  async function rpc(id: string, type: string, message?: string) {
    phase = id;
    child.stdin.write(JSON.stringify({ id, type, message }) + '\n');
    for (;;) {
      const line = await frames.next();
      assert(!line.done, `OMP exited during ${id}`);
      if (!line.value.startsWith('{')) continue;
      const frame = JSON.parse(line.value);
      if (frame.type === 'extension_ui_request' && frame.method === 'notify' && frame.message?.startsWith('Spotlight:')) {
        notice = frame.message;
      }
      if (frame.id !== id) continue;
      if (frame.type === 'response') {
        assert.equal(frame.success, true, frame.error ?? id);
        if (type !== 'prompt') return frame.data;
        if (frame.data?.agentInvoked === false) return frame.data;
      } else if (frame.type === 'prompt_result') {
        assert.equal(frame.status, 'completed', frame.error?.message ?? id);
        return frame;
      }
    }
  }

  async function exercise() {
    const { commands } = await rpc('commands', 'get_available_commands');
    assert(commands.some((c: { name: string; source: string }) =>
      c.source === 'extension' && c.name === 'spotlight-local'), 'Missing /spotlight-local');
    await rpc('status', 'prompt', '/spotlight-local status');
    assert.match(notice, sampled ? /^Spotlight: sample\./ : /^Spotlight: local\./);
    const local = await rpc('local', 'prompt', sampled ? '/spotlight-local status' : '/spotlight-local local');
    assert.match(notice, sampled ? /^Spotlight: sample\./ : /^Spotlight: local\./);
    assert.equal(local.agentInvoked, false);
    assert.equal(turn, 0, 'Local command reached the provider');
    const run = await rpc('exercise', 'prompt', routing ? intent : 'Inspect the station records and recover an omitted range.');
    assert.equal(run.agentInvoked, true);
    assert.equal(turn, routing ? 6 : 3);
    const { messages } = await rpc('history', 'get_messages') as { messages: Message[] };
    if (routing) {
      for (const [i, source] of Object.values(files).entries()) {
        const raw = text(messages.find(m => m.role === 'toolResult' && m.toolCallId === `call_${i + 2}`));
        assert(raw.includes(source), `Incomplete host input: ${names[i]}`);
      }
    }
    const original = text(messages.find(m => m.role === 'toolResult' && m.toolCallId === 'call_1'));
    assert(original.includes(telemetry), 'History lost the original telemetry');
    assert(!original.includes('[spotlight_read '), 'Fold leaked into history');
    const omitted = original.split('\n').slice(start - 1, end);
    assert.equal(omitted.length, end - start + 1);
    for (const line of omitted) assert(line.includes('telemetry') && !folded.includes(line));
    assert.equal(recovered, omitted.join('\n'), 'Provider did not receive the verbatim range');
    console.log(JSON.stringify({ ok: true, routing, original: original.length, folded: folded.length, start, end }));
  }

  try {
    await Promise.race([exercise(), fatal.promise]);
  } catch (error) {
    if (diagnostics) console.error(diagnostics);
    throw error;
  } finally {
    clearTimeout(timer);
    lines.close();
    child.stdin.end();
    child.kill('SIGKILL');
    await server.stop(true);
    await closed.promise;
  }
}

const executable = Bun.which(process.env.OMP_BIN ?? 'omp');
assert(executable, 'Set OMP_BIN to the installed OMP CLI');
const root = await mkdtemp(join(tmpdir(), 'spotlight-smoke-'));
try { await smoke(resolve(executable), root); }
finally { await rm(root, { recursive: true, force: true }); }
