import { Spotlight } from '../src/session.ts';
import { call } from '../test/fixture.ts';
const base = '../node_modules/@oh-my-pi/pi-coding-agent/src/spotlight/shape';
const {
  shapeResult,
}: typeof import('../node_modules/@oh-my-pi/pi-coding-agent/dist/types/spotlight/shape/shape.js') =
  await import(`${base}/shape.ts`);
const {
  newShapeState,
}: typeof import('../node_modules/@oh-my-pi/pi-coding-agent/dist/types/spotlight/shape/state.js') =
  await import(`${base}/state.ts`);
const rows = [];
let seed = 13827;
const next = () => (seed = (seed * 16807) % 2147483647).toString(36);
for (const n of [31, 68, 122, 156, 209]) {
  const a = Array.from({ length: 240 }, () => [
    'job' + next(),
    'lib' + next(),
    'rev' + next(),
    'rev' + next(),
    'rev' + next(),
  ]);
  const [job, lib, bad, good] = a[n];
  const files = {
    'build.csv': a.map(([j, l]) => `${j},${l},linux,failed`).join('\n'),
    'deps.lock': a
      .slice()
      .sort()
      .reverse()
      .map(([, l, b]) => `${l} pinned=${b} scope=runtime`)
      .join('\n'),
    'approved.ini': a
      .slice()
      .sort((a, b) => a[4].localeCompare(b[4]))
      .map(([, l, , g, t]) => `${l} stable=${g} preview=${t}`)
      .join('\n'),
  };
  const intent = `Fix build ${job}. build.csv columns are job,library,platform,status. Update only the failing library in deps.lock to its stable revision in approved.ini. Reply only with three space-separated values: library oldRevision newRevision. If needed grep originals in cwd. No guessing.`;
  for (const mode of ['vanilla', 'native', 'local']) {
    const session = new Spotlight('local');
    const messages: Parameters<Spotlight['context']>[0] = [
      { role: 'user', content: intent, timestamp: 100 },
    ];
    const views: string[] = [];
    for (const [file, text] of Object.entries(files)) {
      const command = `cat ${file}`;
      let view = text;
      if (mode === 'native')
        view = (
          await shapeResult(
            { tool: 'bash', command, text },
            { task: intent, intent, source: command, said: '', commands: [] },
            { scoreFree: true, score: async () => null },
            newShapeState(),
            { save: async () => 'local://1.log' },
          )
        ).text;
      if (mode === 'local') {
        messages.push(call(file, 'bash', { command }, intent), {
          role: 'toolResult',
          toolCallId: file,
          toolName: 'bash',
          timestamp: 120 + messages.length,
          content: [{ type: 'text', text }],
          isError: false,
        });
        const result = (
          await session.context(
            messages,
            async () => {
              throw Error('Unexpected judge');
            },
            new AbortController().signal,
          )
        )?.at(-1);
        if (result?.role === 'toolResult' && result.content[0]?.type === 'text')
          view = result.content[0].text;
      }
      views.push(file + '\n' + view);
    }
    rows.push({
      intent,
      mode,
      files,
      view: views.join('\n'),
      answer: [lib, bad, good].join(' '),
      direct: [
        [job, lib],
        [lib, bad],
        [lib, good],
      ].every((pair, i) => pair.every((x) => views[i].includes(x))),
    });
  }
}
console.log(JSON.stringify(rows));
