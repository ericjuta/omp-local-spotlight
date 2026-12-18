import type { ExtensionAPI } from '@oh-my-pi/pi-coding-agent';
import { rank, resolveJudge } from '../src/judge.ts';
import { compare } from './retention.ts';

export default function probe(pi: ExtensionAPI) {
  if (process.env.SPOTLIGHT_RETENTION !== 'clef-2') return;
  let started = false;
  pi.on('session_start', async (_, ctx) => {
    if (started) return;
    started = true;
    try {
      const model = resolveJudge(ctx);
      if (`${model.provider}/${model.id}` !== 'cloudflare-workers-ai/@cf/cloudflare/clef-2') return;
      const rows = await compare(async (query, items) => {
        const start = performance.now();
        const result = await rank(ctx, query, items, AbortSignal.timeout(2000));
        console.error('CLEF_BATCH', JSON.stringify({ms: Math.round(performance.now()-start), cost: result.costUsd}));
        return result;
      });
      console.error('CLEF_RESULTS', JSON.stringify(rows));
    } catch { console.error('CLEF_UNAVAILABLE'); }
  });
}
