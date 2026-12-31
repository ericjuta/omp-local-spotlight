import { Glob } from 'bun';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { ContextEvent } from '@oh-my-pi/pi-coding-agent';
import { Spotlight } from '../src/session.ts';
import { diagnostic } from '../src/shape.ts';

// Does a fold still show what the agent went on to use? Sessions recorded
// before folding was switched on are the fair test: the agent saw every line.
// Evidence is an identifier that a result introduced and that the agent then
// wrote, in its text or a tool call, before any other result repeated it.
// Lines the agent later wrote out verbatim, such as edit anchors, are counted
// apart: they do not depend on what looks like an identifier.
// Both miss a failure the agent answered in its own words, so the share of
// distinct lines naming an error or failure that stay visible in shell output is
// reported next to them. In other tools' results, those are mostly source code.
// Everything stays offline, and only totals are printed. Folding is measured
// without a judge.
type Messages = ContextEvent['messages'];
type Message = Messages[number];
type Raw = { timestamp?: unknown; message?: { role?: unknown; content?: unknown; timestamp?: unknown } } | null;
type Folder = { context: Spotlight['context'] };
type Case = { tool: string; index: number; turn: number; used: Set<string>; quoted: Set<string> };
type Total = { folds: number; inputChars: number; outputChars: number; evidence: number; shown: number; quotes: number; quotesShown: number };
type Failures = { lines: number; shown: number };

const horizon = 30;
const identifier = /[\p{L}\p{N}_$@][\p{L}\p{N}_$@./:-]{4,}[\p{L}\p{N}_$]/gu;
// Ordinary words coincide by chance; a digit, separator or inner capital does not.
const distinctive = /[\d_$/@.:-]|\p{Ll}\p{Lu}/u;

function identifiers(text: string): Set<string> {
  const found = new Set<string>();
  for (const [token] of text.matchAll(identifier)) if (token.length <= 120 && distinctive.test(token)) found.add(token);
  return found;
}

/** Lines without the line number or diff sign a tool put in front of them. */
function bodies(text: string): Set<string> {
  return new Set(text.split('\n').map(line => line.replace(/^\s*(?:\*?\d+[:|-]|[+-])/, '').trim())
    .filter(line => line.length >= 16 && line.length <= 400));
}

function textOf(message: Message): string {
  if (!('content' in message)) return '';
  const { content } = message;
  if (typeof content === 'string') return content;
  return Array.isArray(content) ? content.map(block => 'text' in block ? block.text : '').join('\n') : '';
}

function written(message: Message): string {
  if (message.role !== 'assistant') return '';
  return message.content.map(block => block.type === 'text' ? block.text :
    block.type === 'toolCall' ? Object.values(block.arguments).map(value =>
      typeof value === 'string' ? value : JSON.stringify(value)).join('\n') : '').join('\n');
}

/** Results that introduced at least one identifier or line the agent then wrote. */
export function evidence(messages: Messages): Case[] {
  const known = new Set<string>();
  const pending = new Map<string, Case>();
  const cases: Case[] = [];
  const knownLines = new Set<string>();
  const pendingLines = new Map<string, Case>();
  let turn = 0;
  for (const [index, message] of messages.entries()) {
    if (message.role === 'assistant') {
      turn++;
      for (const token of identifiers(written(message))) {
        const source = pending.get(token);
        if (source && turn - source.turn <= horizon) source.used.add(token);
        pending.delete(token);
        known.add(token);
      }
      for (const line of bodies(written(message))) {
        const source = pendingLines.get(line);
        if (source && turn - source.turn <= horizon) source.quoted.add(line);
        pendingLines.delete(line);
        knownLines.add(line);
      }
      continue;
    }
    const text = textOf(message);
    const item: Case | undefined = message.role === 'toolResult' && text.length > 2400 && text.length <= 500_000
      ? { tool: message.toolName, index, turn, used: new Set(), quoted: new Set() } : undefined;
    if (item) cases.push(item);
    // An identifier on many lines is a theme, not a line worth keeping.
    const lines = new Map<string, number>();
    for (const line of text.split('\n')) for (const token of identifiers(line)) lines.set(token, (lines.get(token) ?? 0) + 1);
    for (const [token, count] of lines) {
      if (known.has(token)) pending.delete(token);
      else if (item && count <= 3) pending.set(token, item);
      known.add(token);
    }
    for (const line of bodies(text)) {
      if (knownLines.has(line)) pendingLines.delete(line);
      else if (item) pendingLines.set(line, item);
      knownLines.add(line);
    }
  }
  return cases.filter(item => item.used.size || item.quoted.size);
}

async function load(file: string, until: number): Promise<Messages> {
  const messages: Message[] = [];
  for (const line of (await Bun.file(file).text()).split('\n')) {
    if (!line) continue;
    let row: Raw;
    try { row = JSON.parse(line) as Raw; } catch { continue; }
    const message = row?.message;
    if (!row || !message || typeof message.role !== 'string') continue;
    if (typeof message.content !== 'string' && !Array.isArray(message.content)) continue;
    const timestamp = typeof message.timestamp === 'number' ? message.timestamp :
      Date.parse(typeof row.timestamp === 'string' ? row.timestamp : '');
    if (!(timestamp < until)) continue;
    message.timestamp = timestamp;
    messages.push(message as Message);
  }
  return messages;
}

const offline = async () => { throw new Error('offline'); };

async function fold(spotlight: Folder, messages: Messages): Promise<Messages> {
  return await spotlight.context(messages, offline, new AbortController().signal) ?? messages;
}

function add(totals: Record<string, Total>, item: Case, input: string, output: string) {
  const visible = identifiers(output);
  const shown = [...item.used].filter(token => visible.has(token)).length;
  const quotesShown = [...item.quoted].filter(line => output.includes(line)).length;
  for (const key of ['all', item.tool]) {
    const total = totals[key] ??= { folds: 0, inputChars: 0, outputChars: 0, evidence: 0, shown: 0, quotes: 0, quotesShown: 0 };
    total.folds++;
    total.inputChars += input.length;
    total.outputChars += output.length;
    total.evidence += item.used.size;
    total.shown += shown;
    total.quotes += item.quoted.size;
    total.quotesShown += quotesShown;
  }
}

const percent = (part: number, whole: number) => whole ? Math.round(part / whole * 1000) / 10 : 0;
const report = (totals: Record<string, Total>) => Object.fromEntries(Object.entries(totals).map(([tool, t]) => [tool, {
  ...t, shownPercent: percent(t.shown, t.evidence), quotesPercent: percent(t.quotesShown, t.quotes),
  outputPercent: percent(t.outputChars, t.inputChars),
}]));

if (import.meta.main) {
  const { values } = parseArgs({ args: Bun.argv.slice(2), options: {
    sessions: { type: 'string' }, until: { type: 'string', default: '2026-12-18' },
    limit: { type: 'string', default: '400' }, split: { type: 'string', default: 'dev' },
    against: { type: 'string' },
  } });
  const root = values.sessions ?? join(homedir(), '.omp/agent/sessions');
  const until = Date.parse(`${values.until}T00:00:00Z`);
  const limit = Number(values.limit);
  if (!Number.isFinite(until) || !(limit > 0) || !['dev', 'holdout'].includes(values.split)) {
    console.error('Usage: bun bench/use.ts [--split dev|holdout] [--limit N] [--until YYYY-MM-DD] [--sessions DIR] [--against CHECKOUT]');
    process.exit(1);
  }
  // The version to compare with is named at run time, so it cannot be a static import.
  const older = values.against
    ? (await import(join(resolve(values.against), 'src/session.ts')) as { Spotlight: typeof Spotlight }).Spotlight : undefined;
  // The hash of the session's folder fixes both the split and the sample, so runs
  // are repeatable and a session's subagents are never split from it.
  const files = [...new Glob('**/*.jsonl').scanSync(root)]
    .filter(name => !name.endsWith('changes.jsonl'))
    .map(name => ({ name, hash: createHash('sha256').update(name.split('/').slice(0, 2).join('/').replace(/\.jsonl$/, '')).digest('hex') }))
    .filter(({ hash }) => (parseInt(hash[0]!, 16) % 2 === 0) === (values.split === 'dev'))
    .sort((a, b) => a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : a.name < b.name ? -1 : 1);
  const calls = new Set<string>(), counted = new Set<string>();
  const failures: Record<'current' | 'against', Record<string, Failures>> = { current: {}, against: {} };
  const current: Record<string, Total> = {}, against: Record<string, Total> = {};
  let sessions = 0, better = 0, worse = 0;
  for (const { name } of files) {
    if (sessions >= limit) break;
    const file = join(root, name);
    if (statSync(file).size > 30_000_000) continue;
    const messages = await load(file, until);
    const cases = evidence(messages);
    if (!cases.length) continue;
    const now = await fold(new Spotlight('local'), messages);
    const then = older && await fold(new older('local'), messages);
    for (const [index, message] of messages.entries()) {
      if (message.role !== 'toolResult' || !['bash', 'eval'].includes(message.toolName) || counted.has(message.toolCallId)) continue;
      counted.add(message.toolCallId);
      const input = textOf(message);
      const outputs = { current: textOf(now[index]!), against: then && textOf(then[index]!) };
      if (outputs.current === input && (outputs.against === undefined || outputs.against === input)) continue;
      const lines = [...new Set(input.split('\n'))].filter(line => diagnostic.test(line));
      for (const version of ['current', 'against'] as const) {
        const output = outputs[version];
        if (output === undefined) continue;
        const visible = new Set(output.split('\n'));
        const total = failures[version][message.toolName] ??= { lines: 0, shown: 0 };
        total.lines += lines.length;
        total.shown += lines.filter(line => visible.has(line)).length;
      }
    }
    let kept = false;
    for (const item of cases) {
      // Forked sessions repeat their parent's calls.
      const source = messages[item.index]!;
      if (source.role !== 'toolResult' || calls.has(source.toolCallId)) continue;
      calls.add(source.toolCallId);
      const input = textOf(messages[item.index]!);
      const output = textOf(now[item.index]!);
      const previous = then && textOf(then[item.index]!);
      // Compare the same results: those that either version folds.
      if (output === input && (previous === undefined || previous === input)) continue;
      kept = true;
      add(current, item, input, output);
      if (previous === undefined) continue;
      add(against, item, input, previous);
      let gained = 0;
      const visible = identifiers(output), before = identifiers(previous);
      for (const token of item.used) gained += Number(visible.has(token)) - Number(before.has(token));
      if (gained > 0) better++;
      else if (gained < 0) worse++;
    }
    if (kept) sessions++;
  }
  console.log(JSON.stringify({ split: values.split, sessions, current: report(current),
    ...(older && { against: report(against), better, worse }),
    diagnosticLines: failures }, null, 1));
}
