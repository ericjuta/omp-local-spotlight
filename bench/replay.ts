import { Glob } from 'bun';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { ToolResultMessage } from '@oh-my-pi/pi-ai';
import type { ContextEvent } from '@oh-my-pi/pi-coding-agent';
import { Spotlight } from '../src/session.ts';

type Messages = ContextEvent['messages'];
type Message = Messages[number];
type Fold = { inputChars: number; outputChars: number; text: string };
type RawMessage = { role?: unknown; content?: unknown; timestamp?: unknown };
type RawRow = { timestamp?: unknown; message?: RawMessage } | null;

const markerPattern = /^\[spotlight_read id=\S+ start=(\d+) end=(\d+) of \d+ lines?\]$/;
const failurePattern = /^(?:Spotlight text unavailable|Unknown Spotlight id|Invalid line range|Line \d+ is past the end)/;
const notePattern = /\n\[spotlight_read: returned lines [^\]]*\]$/;

function isMessage(value: RawMessage): value is Message {
  return typeof value.role === 'string' && value.role.length > 0 &&
    (typeof value.content === 'string' || (Array.isArray(value.content) &&
      value.content.every(block => typeof block === 'object' && block !== null)));
}

function textOf(message: ToolResultMessage): string {
  return typeof message.content === 'string' ? message.content :
    message.content.map(block => block.type === 'text' ? block.text : '').join('');
}

async function readMessages(file: string, since: number): Promise<Messages> {
  const messages: Message[] = [];
  for (const line of (await Bun.file(file).text()).split('\n')) {
    if (!line) continue;
    let row: RawRow;
    try { row = JSON.parse(line) as RawRow; } catch { continue; }
    const message = row?.message;
    if (!row || !message || !isMessage(message)) continue;
    const timestamp = typeof message.timestamp === 'number' ? message.timestamp :
      Date.parse(typeof row.timestamp === 'string' ? row.timestamp : '');
    if (!(timestamp >= since)) continue;
    message.timestamp = timestamp;
    messages.push(message);
  }
  return messages;
}

export async function replay(root: string, since: number) {
  let sessions = 0, folds = 0, inputChars = 0, outputChars = 0, markers = 0, wastefulMarkers = 0;
  let firstQuarterHidden = 0, lastQuarterHidden = 0, sections = 0, emptySections = 0, longLineFolds = 0;
  const keptQ = [0, 0, 0, 0], totalQ = [0, 0, 0, 0];
  const byTool: Record<string, { folds: number; inputChars: number; outputChars: number }> = {};
  const recovered = new Set<Fold>();
  let calls = 0, failed = 0, recoveredChars = 0;
  const files = [...new Glob('**/*.jsonl').scanSync(root)]
    .filter(name => !name.endsWith('changes.jsonl'))
    .map(name => join(root, name))
    .filter(file => statSync(file).mtimeMs >= since)
    .sort();
  for (const file of files) {
    const messages = await readMessages(file, since);
    if (!messages.length) continue;
    sessions++;
    // A throwing scorer keeps replay offline; it measures structural selection only.
    const out = (await new Spotlight('on', 0).context(messages, async () => {
      throw new Error('offline');
    }, new AbortController().signal)) ?? messages;
    const fileFolds: Fold[] = [];
    for (const [index, message] of messages.entries()) {
      if (message.role !== 'toolResult') continue;
      const text = textOf(message);
      if (message.toolName === 'spotlight_read') {
        calls++;
        if (failurePattern.test(text)) { failed++; continue; }
        const returned = text.replace(notePattern, '');
        const match = returned ? fileFolds.findLast(fold => fold.text.includes(returned)) : undefined;
        if (match) { recovered.add(match); recoveredChars += returned.length; }
        continue;
      }
      const output = out[index];
      if (output?.role !== 'toolResult') continue;
      const folded = textOf(output);
      if (folded === text) continue;
      folds++;
      inputChars += text.length;
      outputChars += folded.length;
      const tool = byTool[message.toolName] ??= { folds: 0, inputChars: 0, outputChars: 0 };
      tool.folds++; tool.inputChars += text.length; tool.outputChars += folded.length;
      fileFolds.push({ inputChars: text.length, outputChars: folded.length, text });
      const lines = text.split('\n');
      const kept = new Set(lines.map((_, i) => i + 1));
      for (const line of folded.split('\n')) {
        const marker = markerPattern.exec(line);
        if (!marker) continue;
        markers++;
        let hidden = -1;
        const end = Math.min(Number(marker[2]), lines.length);
        for (let n = Number(marker[1]); n <= end; n++) {
          kept.delete(n);
          hidden += lines[n - 1]!.length + 1;
        }
        if (hidden <= line.length) wastefulMarkers++;
      }
      // Lines over 800 characters can be partly visible, which line numbers cannot show.
      if (lines.some(line => line.length > 800)) { longLineFolds++; continue; }
      const keptLine = [0, 0, 0, 0], totalLine = [0, 0, 0, 0];
      let offset = 0;
      for (const [i, line] of lines.entries()) {
        const q = Math.min(3, Math.floor(4 * offset / text.length));
        offset += line.length + 1;
        totalLine[q]! += line.length + 1;
        if (kept.has(i + 1)) keptLine[q]! += line.length + 1;
      }
      for (let q = 0; q < 4; q++) { keptQ[q]! += keptLine[q]!; totalQ[q]! += totalLine[q]!; }
      if (keptLine[0]! < 0.05 * totalLine[0]!) firstQuarterHidden++;
      if (keptLine[3]! < 0.05 * totalLine[3]!) lastQuarterHidden++;
      const headers = lines.map((line, i) => /^={2,}/.test(line) ? i + 1 : 0).filter(Boolean);
      headers.push(lines.length + 1);
      for (let j = 0; j < headers.length - 1; j++) {
        let body = 0, visible = 0;
        for (let n = headers[j]! + 1; n < headers[j + 1]!; n++) {
          if (!lines[n - 1]!.trim()) continue;
          body++;
          if (kept.has(n)) visible++;
        }
        if (body) { sections++; if (!visible) emptySections++; }
      }
    }
  }
  const hiddenChars = [...recovered].reduce((sum, fold) => sum + fold.inputChars - fold.outputChars, 0);
  return {
    sessions, folds, inputChars, outputChars, markers, wastefulMarkers, longLineFolds,
    keptPercentByQuarter: totalQ.map((total, q) => total ? Math.round(keptQ[q]! / total * 1000) / 10 : 0),
    firstQuarterHidden, lastQuarterHidden, sections, emptySections,
    recoveries: { calls, failed, folds: recovered.size, chars: recoveredChars, hiddenChars },
    byTool: Object.fromEntries(Object.entries(byTool).sort(([a], [b]) => a.localeCompare(b))),
  };
}

function parseSince(value: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time)) return;
  return new Date(time).toISOString().slice(0, 10) === value ? time : undefined;
}

function cliArgs() {
  try {
    return parseArgs({
      args: Bun.argv.slice(2),
      options: { sessions: { type: 'string' }, since: { type: 'string' } },
      allowPositionals: false,
    }).values;
  } catch {
    console.error('Usage: bun bench/replay.ts [--sessions DIR] [--since YYYY-MM-DD]');
    process.exit(1);
  }
}

if (import.meta.main) {
  const values = cliArgs();
  const root = values.sessions ?? join(homedir(), '.omp/agent/sessions');
  const since = values.since === undefined ? Date.now() - 7 * 24 * 60 * 60 * 1000 : parseSince(values.since);
  if (since === undefined) { console.error('Invalid --since date; use YYYY-MM-DD.'); process.exit(1); }
  let directory = false;
  try { directory = statSync(root).isDirectory(); } catch {}
  if (!directory) { console.error('Sessions directory not found.'); process.exit(1); }
  // File system errors carry session names, so never print them.
  try { console.log(JSON.stringify(await replay(root, since), null, 2)); }
  catch { console.error('Replay failed. Check that every session file is readable.'); process.exit(1); }
}
