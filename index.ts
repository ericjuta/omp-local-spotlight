import { Metrics } from "./src/metrics.ts";
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ExtensionAPI, ExtensionContext } from '@oh-my-pi/pi-coding-agent';
import { rank, resolveJudge } from './src/judge.ts';
import { RecoveryError, Spotlight, type Mode } from './src/session.ts';

const clef = 'cloudflare-workers-ai/@cf/cloudflare/clef-2';
const startupModes: Record<Mode, true> = { shadow: true, local: true, sample: true, on: true, off: true };
export function startup(root = join(homedir(), '.config/omp-local-spotlight')): Mode {
  try {
    const mode = readFileSync(join(root, 'mode'), 'utf8').trim();
    if (Object.hasOwn(startupModes, mode)) return mode as Mode;
  } catch { /* Missing or unreadable mode falls through to legacy consent or the default. */ }
  try {
    if (readFileSync(join(root, 'sample'), 'utf8').trim() === clef) return 'sample';
  } catch { /* Missing or unreadable consent is not a persistent sample choice. */ }
  return 'on';
}

const tool = 'spotlight_read';
const usage = '/spotlight-local shadow | local | sample | on | off | status | stats | report | week | debug';
const consent = '“sample” or “on” authorizes sending user intent and tool excerpts to the configured judge, which may be external.';

function session(ctx: ExtensionContext, mode: Mode) {
  const active = mode === 'sample' || mode === 'local' || mode === 'on';
  return {
    id: ctx.sessionManager.getSessionId(), mode, active,
    controller: new AbortController(),
    metrics: new Metrics(),
    spotlight: new Spotlight(mode, active ? Date.now() : undefined),
    ready: false,
  };
}

export default function spotlightLocal(pi: ExtensionAPI, score = rank, initial = startup) {
  // OMP binds the factory per session, but can switch transcripts in place.
  let current: ReturnType<typeof session> | undefined;
  let pending = Promise.resolve();

  function available(ctx: ExtensionContext, state: typeof current) {
    return state && current === state && state.id === ctx.sessionManager.getSessionId() &&
      state.ready && state.active && pi.getActiveTools().includes(tool);
  }

  async function change(ctx: ExtensionContext, mode: Mode) {
    current?.controller.abort();
    const next = current = session(ctx, mode);
    // Serialize host writes, not cancellation. A delayed activation must not outlive /off.
    pending = pending.then(async () => {
      if (next !== current) return;
      try {
        const tools = pi.getActiveTools();
        if (tools.includes(tool) !== next.active) {
          await pi.setActiveTools(next.active ? [...tools, tool] : tools.filter(name => name !== tool));
        }
        next.ready = pi.getActiveTools().includes(tool) === next.active;
      } catch {
        // A restricted host may reject changes or silently filter the tool.
        next.ready = false;
      }
    });
    await pending;
    return next;
  }

  const reset = async (_event: unknown, ctx: ExtensionContext) => { await change(ctx, initial()); };
  pi.on('session_start', reset);
  pi.on('session_switch', reset);
  pi.on('session_clear', reset);
  pi.on('session_branch', reset);
  pi.on('session_tree', reset);
  pi.on('session_shutdown', async (_event, ctx) => {
    const last = await change(ctx, 'off');
    if (current === last) current = undefined;
  });

  pi.on("turn_end", ({message}, ctx) => {
    const state = current;
    if (state?.ready && state.id === ctx.sessionManager.getSessionId()) state.metrics.record(state.mode, state.spotlight, message);
  });

  pi.registerCommand('spotlight-local', {
    description: `${usage}. ${consent}`,
    async handler(args, ctx) {
      const action = args.trim();
      if (action === "week") { ctx.ui.notify(new Metrics().week(), "info"); return; }
      if (action === "report") { ctx.ui.notify(new Metrics().report(), "info"); return; }
      let state = current;
      if (action === 'sample' || action === 'on' || action === 'local' || action === 'off' || action === 'shadow') {
        if (!state?.ready || state.mode !== action || state.id !== ctx.sessionManager.getSessionId()) {
          state = await change(ctx, action);
        }
        if (state !== current) return;
      } else if (state?.id !== ctx.sessionManager.getSessionId()) {
        state = await change(ctx, initial());
      }
      if (action === 'debug' || action === 'stats') {
        const counters = Object.entries(state.spotlight.stats).filter(([, value]) => Number.isFinite(value));
        for (const [tool, group] of Object.entries(state.spotlight.tools)) {
          for (const [key, value] of Object.entries(group)) {
            if (value) counters.push([`${tool}_${key}`, value]);
          }
        }
        if (state.mode === 'sample') {
          for (const [arm, group] of Object.entries(state.spotlight.arms)) {
            for (const [key, value] of Object.entries(group)) counters.push([`${arm}_${key}`, value]);
          }
        }
        ctx.ui.notify(JSON.stringify(Object.fromEntries(counters)), 'info');
      } else if (!state.ready) {
        ctx.ui.notify('Spotlight could not update spotlight_read. Tool results stay unchanged.', 'warning');
      } else {
        ctx.ui.notify(`Spotlight: ${state.mode}. ${usage}. ${consent}`, 'info');
      }
    },
  });

  const z = pi.zod;
  pi.registerTool({
    name: tool, label: 'Spotlight read', defaultInactive: true, loadMode: 'essential', approval: 'read',
    description: 'Recover original tool text from a Spotlight marker. Copy its id and inclusive line numbers.',
    parameters: z.object({ id: z.string(), start: z.number().int().positive(), end: z.number().int().positive() }),
    async execute(_call, { id, start, end }, signal, _update, ctx) {
      let text = 'Spotlight text unavailable.';
      try {
        const state = current;
        if (state && !signal?.aborted && available(ctx, state)) text = state.spotlight.read(id, start, end);
      } catch (error) {
        if (error instanceof RecoveryError) text = error.message;
        /* Other errors keep the generic message and do not disclose host state or another session's data. */
      }
      return { content: [{ type: 'text', text }], details: {} };
    },
  });

  pi.on('context', async ({ messages }, ctx) => {
    try {
      const state = current;
      if (!state || state.id !== ctx.sessionManager.getSessionId() || state.mode === 'off') return;
      if (state.active && !available(ctx, state)) return;
      const replacement = await state.spotlight.context(messages, (intent, items, signal) => {
        if (state.mode === 'sample') {
          const model = resolveJudge(ctx);
          if (`${model.provider}/${model.id}` !== clef) throw new Error('Expected Clef 2');
        }
        if ((state.mode !== 'on' && state.mode !== 'sample') || !available(ctx, state)) throw new Error('Scoring disabled');
        return score(ctx, intent, items, signal);
      }, state.controller.signal);
      if (replacement && available(ctx, state)) return { messages: replacement };
    } catch {
      // Return nothing so OMP keeps the original model input.
    }
  });
}
