let prev="";
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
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
  const d=join(home,".config/omp-local-spotlight"); await mkdir(d,{recursive:true}); await writeFile(join(d,"telemetry"),"local-v1");
  assert(telemetry.length > 24000);
  await writeFile(join(cwd, 'telemetry.txt'), telemetry + '\n');
  const config = join(root, 'config.yml');
  await writeFile(config, 'tools:\n  intentTracing: false\nproviders:\n  cacheWarming: off\nautolearn:\n  enabled: false\n');

  let turn = 0;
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
      require("fs").appendFileSync("requests",JSON.stringify(body)+"\n");
      console.error(body.model,body.tools?.length)
      if(body.messages.length===2)return reply(100);
      assert.equal(body.model, 'fixture-chat');
      const p=JSON.stringify([body.tools,...body.messages]);let i=0;while(i<prev.length&&prev[i]===p[i])i++;
console.log(++turn,p.length,prev.length-i, p.includes('[spotlight_read '),p.includes('<chat>'),body.tools.some(t=>t.function.name==='zoom'),body.messages.map(m=>m.role).join(','));prev=p;
return turn%3?reply(turn,'bash',{command:`sort telemetry.txt | sed 's/alpine/alpin${turn}/'`}):reply(turn);
    } catch (error) {
      fatal.reject(error);
      return new Response(null, { status: 400 });
    }
  } });

  const child = spawn(executable, [
    '--mode', 'rpc', '--no-title', '--no-skills', '--no-rules', '--no-spotlight', '--no-extensions',
    ...(process.env.OC?['-e',resolve(process.env.OPTCHAT_ENTRY!),'--optchat-model','spotlight-smoke/fixture-chat','--optchat-dir',join(root,'memory'),'--no-optchat-prefetch','--no-optchat-value-score','--no-optchat-rules','--no-optchat-recall']:[]), '--config', config, '--session-dir', join(root, 'sessions'),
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
      console.error(frame.type,frame.method??"",frame.message?.slice?.(0,90)??"")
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
    assert.match(notice, process.env.SAMPLE ? /^Spotlight: sample/ : /^Spotlight: on\./);
    if(process.env.MODE==="local") await rpc("local","prompt","/spotlight-local local");
    if(process.env.MODE==="off") await rpc("off","prompt","/spotlight-local off");
    for(let j=0;j<2;j++){
if(j===Number(process.env.SW))await rpc('local','prompt','/spotlight-local local');
await rpc('exercise'+j,'prompt','Inspect the station records '+j);}
    await Bun.sleep(1200);
    const records = Bun.file(join(d,"metrics",new Date().toISOString().slice(0,10)+".jsonl"));
    if(process.env.MODE === "off") assert(!(await records.exists()));
    else assert.equal((await records.text()).trim().split("\n").length,6);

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
