import { createHash } from "node:crypto";
// Use the pinned declarations, not the host monorepo's private TS build graph.
import { measured } from './measured.ts';
import { plan } from '../src/shape.ts';
import { intent, fixtures, diagnostic, relevant } from './data.ts';
const base = '../node_modules/@oh-my-pi/pi-coding-agent/src/spotlight/shape';
const { countTokens, shapeResult }: typeof import('../node_modules/@oh-my-pi/pi-coding-agent/dist/types/spotlight/shape/shape.js') = await import(`${base}/shape.ts`);
const { newShapeState }: typeof import('../node_modules/@oh-my-pi/pi-coding-agent/dist/types/spotlight/shape/state.js') = await import(`${base}/state.ts`);
const id = '5ee72a1c-cc97-4d97-877a-7c54ddd12b24';

const rows = [];
for (const [fixture, text] of Object.entries(fixtures)) {
  // Model the same raw command output, not a numbered editor read. Never execute it.
  const command = `cat ${fixture}`;
  const native = await shapeResult(
    { tool: 'bash', command, text },
    { task: intent, intent, source: command, said: '', commands: [] },
    { scoreFree: true, score: async () => null },
    newShapeState(),
    { save: async () => 'local://1.log' },
  );
  const local = plan(text, intent, new Set<string>());
  const { scores } = measured[fixture];
  if (scores.length !== local.items.length || measured[fixture].hash !== createHash("sha256").update(JSON.stringify([intent, local.items])).digest("hex")) throw new Error('Refresh the judge sample');
  const baseline = countTokens(text);
  for (const [mode, output] of Object.entries({
    vanilla: text,
    'native scoreFree': native.text,
    'extension unscored': local.render(id),
    'extension Clef 2 replay': local.render(id, scores),
  })) {
    const tokens = countTokens(output);
    if (mode.startsWith('extension') &&
        (tokens >= baseline || !output.includes(diagnostic) || !output.includes(relevant))) {
      throw new Error(`Lost a sentinel or expanded the output: ${fixture} ${mode}`);
    }
    rows.push({
      fixture, mode, chars: output.length, bytes: Buffer.byteLength(output), tokens,
      savedPct: Number((100 * (baseline - tokens) / baseline).toFixed(1)),
      diagnostic: output.includes(diagnostic), relevant: output.includes(relevant),
    });
  }
}
console.log('Rendered output only; savedPct is token savings vs vanilla. Clef 2 scores replayed offline.');
console.table(rows);
