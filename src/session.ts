import { syntaxView } from './syntax.ts';
import { createHash, randomBytes } from 'node:crypto';
import type { ToolCall } from '@oh-my-pi/pi-ai';
import type { ContextEvent } from '@oh-my-pi/pi-coding-agent';
import type { rank } from './judge.ts';
import { lexicalScores } from './lexical.ts';
import { plan } from './shape.ts';

export type Mode = 'off' | 'local' | 'on';
type Messages = ContextEvent['messages'];
type Score = (intent: string, items: string[], signal: AbortSignal) => ReturnType<typeof rank>;
export const supported = ['read', 'bash', 'eval', 'grep', 'find', 'glob'];
// Code and shell syntax are not a security boundary, so their results are never sent.
const unranked = ['bash', 'eval'];
export class RecoveryError extends Error {}
const instructions = /(?:^|[\\/\s"'=])(?:agents?\.md|claude\.md|gemini\.md|instructions?|skills?|skill\.md|\.cursorrules|copilot-instructions\.md)(?:[.\\/\s"':?#]|$)|\bskill:\/\//i;
// Internal documents such as agent:// reports were asked for whole.
const internal = /\b(?!https?:)\w+:\/\//i;
const secretPath = /(?:^|[\\/\s"'=])(?:\.env|\.ssh|\.aws|\.gnupg|\.npmrc|\.netrc|auth\.json|credentials?|secrets?|id_(?:rsa|ed25519|ecdsa))\b|\.(?:pem|p12|pfx|key)\b|\b\w+:\/\//i;
// Key material and recognizable credentials. Results with these are left whole.
const credential = /-----BEGIN\b|\bb3BlbnNzaC1rZXktdjE|\b(?:bearer|basic)\s+[\w+/.=-]{8,}|\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza)[\w-]{8,}|:\/\/[^\s/:]+:[^\s/]+@/i;
// Assignments that may hold a secret, common in source code. These only block the judge.
const assignment = /(?:password|passwd|api[_-]?key|authorization|secret|token|cookie|session[_-]?id|access[_-]?key|client[_-]?secret)["']?\s*[:=]\s*\S/i;
const range = /:(?:raw\b|L?\d|[-+~]\d)|#L?\d|[?&](?:offset|limit|lines?|range)=/i;
const maxChars = 4_000_000;
const maxResults = 512;

// Text that may leave the machine for ranking. Local folding does not need this.
function shareable(value: string) {
  return ![instructions, secretPath, credential, assignment].some(pattern => pattern.test(value));
}

function strings(call?: ToolCall) {
  return Object.values(call?.arguments ?? {}).filter(value => typeof value === 'string');
}

function foldable(name: string, call?: ToolCall) {
  if (!supported.includes(name) || (call && call.name !== name)) return false;
  const args = call?.arguments ?? {};
  if (name === 'read') {
    if (typeof args.path !== 'string' || !args.path || range.test(args.path)) return false;
    if (Object.keys(args).some(key => key !== 'path' && key !== 'i')) return false;
  }
  // Code can call the recovery tool. Folding its output would hide the text again.
  if (name === 'eval' && strings(call).some(value => value.includes('spotlight_read'))) return false;
  // Template strings quote paths too, but backticks in ordinary text mean nothing.
  return !strings(call).some(value => instructions.test(value.replaceAll('`', '"')) || internal.test(value));
}

// Small read-only shell output is often cheaper to keep than to recover.
const readOnly = /^\s*(?:git\s+(?:(?:-C\s+\S+|--no-pager)\s+)*(?:show|diff|log)\b|cat\b|sed\s+-n\b|nl\b|head\b|tail\b)/;
const shellOps = /[;&|<>`\n]|\$\(|--(?:ext-diff|output)\b/;
function smallRead(name: string, call: ToolCall | null | undefined, length: number) {
  if (name !== 'bash' || length >= 8000) return false;
  const command = call?.arguments?.command;
  return typeof command === 'string' && readOnly.test(command) && !shellOps.test(command);
}

function hash(...values: string[]) {
  const digest = createHash('sha256');
  for (const value of values) digest.update(`${value.length}:`).update(value, 'utf16le');
  return digest.digest('hex');
}

export class Spotlight {
  readonly stats = {
    results: 0, applied: 0, inputChars: 0, outputChars: 0,
    savedChars: 0, savedTokens: 0,
    prefixReuses: 0, joined: 0, judgeCalls: 0, judgeMs: 0, costUsd: 0, fallbacks: 0, cacheHits: 0,
    reads: 0, readFailures: 0, readChars: 0, fullReads: 0,
    openReads: 0, repeatReads: 0, limitHits: 0,
  };
  readonly tools = Object.fromEntries(supported.map(name =>
    [name, { applied: 0, savedChars: 0, reads: 0, readChars: 0 }]));
  private readonly sources = new Map<string, string>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly history = new Map<string, string | null>();
  private readonly cache = new Map<string, string | null>();
  private readonly originals = new Map<string, string>();
  // One copy of each folded text, however many calls returned it.
  private readonly texts = new Map<string, string>();
  // Ranges already returned per marker, for repeat-read telemetry only.
  private readonly returned = new Map<string, [number, number][]>();
  private readonly seen = new Set<string>();
  // Lines from judge-eligible results only, so blocked text cannot shape what is sent.
  private readonly sharedSeen = new Set<string>();
  private retained = 0;

  constructor(readonly mode: Mode, private readonly baseline = 0) {}

  read(id: string, start: number, end?: number): string {
    const original = this.originals.get(id);
    if (!original) {
      this.stats.readFailures++;
      throw new RecoveryError('Unknown Spotlight id. Copy it exactly from a marker in this session, or rerun the source tool.');
    }
    const lines = original.split('\n');
    if (original.endsWith('\n')) lines.pop();
    const count = lines.length;
    if (!Number.isSafeInteger(start) || start < 1 || (end !== undefined && (!Number.isSafeInteger(end) || end < start))) {
      this.stats.readFailures++;
      throw new RecoveryError(`Invalid line range. Use 1 <= start <= end; this result has ${count} lines.`);
    }
    if (start > count) {
      this.stats.readFailures++;
      throw new RecoveryError(`Line ${start} is past the end. This result has ${count} lines.`);
    }
    const last = end === undefined ? count : Math.min(end, count);
    const clamped = end !== undefined && end > count;
    const text = lines.slice(start - 1, last).join('\n');
    this.stats.reads++;
    this.stats.readChars += text.length;
    if (end === undefined) this.stats.openReads++;
    if ((last - start + 1) / count >= 0.9) this.stats.fullReads++;
    const ranges = this.returned.get(id) ?? [];
    if (ranges.some(([first, done]) => first <= last && start <= done)) this.stats.repeatReads++;
    // Bound the bookkeeping: a few overlapping ranges are enough to spot repeats.
    if (ranges.length < 32) this.returned.set(id, [...ranges, [start, last]]);
    const tool = this.sources.get(id);
    if (tool) {
      const group = this.tools[tool];
      if (group) {
        group.reads++;
        group.readChars += text.length;
      }
    }
    return clamped ? `${text}\n[spotlight_read: returned lines ${start}-${count}; this result has ${count} lines]` : text;
  }

  private async judge(score: Score, intent: string, items: string[], signal: AbortSignal, deadline: number) {
    const started = performance.now();
    if (signal.aborted || started >= deadline) {
      this.stats.fallbacks++;
      return;
    }
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, Math.ceil(deadline - started));
    signal.addEventListener('abort', abort, { once: true });
    try {
      // A provider can ignore cancellation. Stop waiting even in that case.
      const { promise: cancelled, reject } = Promise.withResolvers<never>();
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
      this.stats.judgeCalls++;
      const result = await Promise.race([score(intent, items, controller.signal), cancelled]);
      if (result.costUsd && Number.isFinite(result.costUsd) && result.costUsd > 0) this.stats.costUsd += result.costUsd;
      if (result.scores.length !== items.length || !result.scores.every(s => Number.isFinite(s) && s >= 0 && s <= 1)) {
        throw new Error('Invalid ranking');
      }
      return result.scores;
    } catch {
      this.stats.fallbacks++;
      return;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      this.stats.judgeMs += performance.now() - started;
    }
  }

  async context(messages: Messages, score: Score, signal: AbortSignal): Promise<Messages | undefined> {
    if (this.mode === 'off') return;
    const deadline = performance.now() + 2000;
    const calls = new Map<string, ToolCall | null>();
    let request = '';
    let output: Messages | undefined;
    for (const [index, message] of messages.entries()) {
      if (message.role === 'user' && !message.synthetic) {
        const raw = typeof message.content === 'string' ? message.content :
          message.content.map(block => block.type === 'text' ? block.text : '').join('\n');
        const body = raw.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, '').trim();
        request = message.timestamp >= this.baseline && shareable(body) ? body.slice(0, 500) : '';
      }
      if (message.role === 'assistant') {
        for (const block of message.content) {
          if (block.type === 'toolCall') calls.set(block.id, message.timestamp >= this.baseline ? block : null);
        }
      }
      if (message.role !== 'toolResult' || !(message.timestamp >= this.baseline) || message.isError ||
        message.content.length !== 1 || message.content[0]?.type !== 'text') continue;
      const block = message.content[0];
      const text = block.text;
      if (text.length <= 2400 || text.length > 500_000) continue;
      // Both handles mean the text is already a fold: a marker, or a cut note inside a line.
      if (text.includes('\0') || text.includes('spotlight_read id=')) continue;
      const call = calls.get(message.toolCallId);
      if (call === null || !foldable(message.toolName, call) || credential.test(text) ||
        smallRead(message.toolName, call, text.length)) continue;
      const key = hash(message.toolCallId, message.toolName, String(message.timestamp), text);
      // Concurrent sends must not resample a prefix or mint competing recovery IDs.
      const pending = this.inFlight.get(key);
      if (pending) {
        this.stats.joined++;
        await pending;
      }
      let replacement = this.history.get(key);
      if (replacement !== undefined) this.stats.prefixReuses++;
      else {
        const gate = Promise.withResolvers<void>();
        this.inFlight.set(key, gate.promise);
        try {
          // Never evict a decision or invalidate an outstanding recovery marker.
          if (this.history.size >= maxResults) { this.stats.limitHits++; continue; }
          const purpose = call?.intent || call?.arguments.i ||
            (call?.name === 'eval' && call.arguments.title) || message.toolName;
          if (typeof purpose !== 'string' || instructions.test(purpose)) continue;
          const intent = [purpose.slice(0, 299), request].filter(Boolean).join('\n');
          // Folding stays in memory; ranking sends text out. Every string that could
          // describe or contain a secret must be clean, and orphans have no call to check.
          const eligibleForJudge = !!call && !unranked.includes(call.name) &&
            [purpose, text, ...strings(call)].every(shareable);
          const mayRank = eligibleForJudge && this.mode === 'on';
          // The call's own arguments say what was looked for. They rank lines here and are never sent.
          const query = mayRank ? undefined : [intent, ...strings(call)].join('\n').slice(0, 20_000);
          const cacheKey = hash(mayRank ? 'rank' : 'local', query ?? intent, text);
          replacement = this.cache.get(cacheKey);
          if (replacement !== undefined) this.stats.cacheHits++;
          else {
            const stored = this.texts.get(text);
            if ((stored === undefined && this.retained + text.length > maxChars) || text.split('\n', 10001).length > 10000) { this.stats.limitHits++; continue; }
            // Short ids keep markers cheap: a UUID costs 28 more characters each time.
            let id = randomBytes(4).toString('hex');
            while (this.originals.has(id)) id = randomBytes(4).toString('hex');
            let folded = syntaxView(text, intent, id);
            if (folded === undefined) {
              const known = mayRank ? this.sharedSeen : this.seen;
              const { items, render } = plan(text, query ?? intent, known, true, query);
              const judged = mayRank && items.length ? await this.judge(score, intent, items, signal, deadline) : undefined;
              // A short result has no room to set aside for whole windows; its line ranks suffice.
              const scores = judged ?? (text.length > 5000 ? lexicalScores(query ?? intent, items) : undefined);
              folded = render(id, scores, scores ? 'overflow' : false);
            }
            replacement = folded.length < text.length ? folded : null;
            this.cache.set(cacheKey, replacement);
            if (replacement) {
              this.originals.set(id, stored ?? text);
              this.sources.set(id, message.toolName);
              if (stored === undefined) {
                this.texts.set(text, text);
                this.retained += text.length;
              }
              for (const line of replacement.split('\n')) {
                if (line.length > 256 || line.startsWith('[spotlight_read ')) continue;
                if (this.seen.size < 4096) this.seen.add(line);
                if (eligibleForJudge && this.sharedSeen.size < 4096) this.sharedSeen.add(line);
              }
            }
          }
          this.history.set(key, replacement);
          const stats = this.stats;
          stats.results++;
          stats.inputChars += text.length;
          if (replacement) {
            const saved = text.length - replacement.length;
            stats.applied++;
            stats.savedChars += saved;
            stats.savedTokens = Math.round(stats.savedChars / 4);
            const group = this.tools[message.toolName];
            if (group) {
              group.applied++;
              group.savedChars += saved;
            }
          }
          stats.outputChars = stats.inputChars - stats.savedChars;
        } finally {
          this.inFlight.delete(key);
          gate.resolve();
        }
      }
      if (replacement) {
        output ??= messages.slice();
        output[index] = { ...message, content: [{ ...block, text: replacement }] };
      }
    }
    return output;
  }
}
