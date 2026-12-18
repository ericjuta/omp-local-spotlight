// Opt-in OMP extension: only canned inputs, no transcript or workspace text.
import type { ExtensionAPI } from '@oh-my-pi/pi-coding-agent';
import { rank, resolveJudge } from '../src/judge.ts';
import { plan } from '../src/shape.ts';
import { fixtures, diagnostic, relevant, intent } from './data.ts';

export default function probe(pi: ExtensionAPI) {
  if (!process.env.SPOTLIGHT_PROBE_JUDGE) return;
  pi.on('session_start', async (_, ctx) => {
    try {
      const model = resolveJudge(ctx);
      const selector = `${model.provider}/${model.id}`;
      if (selector !== process.env.SPOTLIGHT_PROBE_JUDGE) throw new Error('Unexpected judge');
      for (const [fixture, text] of Object.entries(fixtures)) {
        const cut = plan(text, intent, new Set());
        const start = performance.now();
        const result = await rank(ctx, intent, cut.items, AbortSignal.timeout(2000));
        const ms = Math.round(performance.now() - start);
        const output = cut.render('00000000-0000-4000-8000-000000000000', result.scores);
        console.error('RANK', JSON.stringify({ fixture, selector, ms, costUsd: result.costUsd,
          chars: output.length, diagnostic: output.includes(diagnostic), relevant: output.includes(relevant),
          scores: result.scores }));
      }
    } catch { console.error('RANK unavailable'); }
  });
}
