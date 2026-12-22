import { expect, test } from 'bun:test';
import type { ToolResultMessage } from '@oh-my-pi/pi-ai';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { replay } from '../bench/replay.ts';
import { call } from './fixture.ts';

function result(id: string, toolName: string, text: string, timestamp: number): ToolResultMessage {
  return {
    role: 'toolResult', toolCallId: id, toolName,
    content: [{ type: 'text', text }], isError: false, timestamp,
  };
}

// Root can read any file, so the failure cannot be staged there.
test.skipIf(process.getuid?.() === 0)('an unreadable session never prints its name', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spotlight-replay-'));
  try {
    await writeFile(join(root, 'PRIVATE-MARKER.jsonl'), '{}\n', { mode: 0o000 });
    const run = Bun.spawnSync(['bun', join(import.meta.dir, '../bench/replay.ts'), '--sessions', root]);
    expect(run.exitCode).toBe(1);
    expect(run.stdout.toString() + run.stderr.toString()).not.toContain('PRIVATE');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('replay folds, matches recoveries and never exposes session text', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spotlight-replay-'));
  try {
    const dir = join(root, 'project');
    await mkdir(dir, { recursive: true });
    const lines = ['=== one'];
    for (let i = 0; i < 140; i++) lines.push(`record ${i}: PRIVATE-MARKER status ok`);
    lines.push('=== two');
    for (let i = 140; i < 280; i++) lines.push(`record ${i}: PRIVATE-MARKER status ok`);
    const body = lines.join('\n');
    const returned = lines.slice(1, 3).join('\n');
    const base = Date.now() - 10_000;
    const rows = [
      { type: 'message', message: { role: 'user', content: 'inspect the log', timestamp: base } },
      { type: 'message', message: call('bash-1', 'bash', { command: 'cat build.log' }, 'inspect records', base + 1) },
      { type: 'message', message: result('bash-1', 'bash', body, base + 2) },
      { type: 'message', message: call('read-1', 'spotlight_read', { start: 2, end: 3 }, 'inspect records', base + 3) },
      { type: 'message', message: result('read-1', 'spotlight_read', returned, base + 4) },
      { type: 'message', message: call('read-2', 'spotlight_read', { start: 999, end: 1000 }, 'inspect records', base + 5) },
      { type: 'message', message: result('read-2', 'spotlight_read', 'Spotlight text unavailable.', base + 6) },
    ];
    const content = rows.map(row => JSON.stringify(row)).concat('{bad json', 'null',
      '{"message":{"role":"user","content":[null],"timestamp":' + (base + 7) + '}}').join('\n') + '\n';
    await writeFile(join(dir, 'session.jsonl'), content);
    const out = await replay(root, 0);
    expect(out.sessions).toBe(1);
    expect(out.folds).toBe(1);
    expect(out.outputChars).toBeLessThan(out.inputChars);
    expect(out.sections).toBe(2);
    expect(out.recoveries).toMatchObject({ calls: 2, failed: 1, folds: 1 });
    expect(out.recoveries.chars).toBe(returned.length);
    expect(out.byTool.bash).toMatchObject({ folds: 1, inputChars: body.length, outputChars: out.outputChars });
    expect(await replay(root, Date.now() + 1_000_000)).toMatchObject({ sessions: 0, folds: 0 });
    const json = JSON.stringify(out);
    expect(json).not.toContain('PRIVATE-MARKER');
    expect(json).not.toContain(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
