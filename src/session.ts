import { syntaxView } from './syntax.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { ToolCall } from '@oh-my-pi/pi-ai';
import type { ContextEvent } from '@oh-my-pi/pi-coding-agent';
import type { rank } from './judge.ts';
import { plan } from './shape.ts';

export type Mode = 'off' | 'shadow' | 'local' | 'on' | 'sample';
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

function hash(...values: string[]) {
  const digest = createHash('sha256');
  for (const value of values) digest.update(`${value.length}:`).update(value, 'utf16le');
  return digest.digest('hex');
}

export class Spotlight {
  readonly stats = {
    results: 0, projected: 0, applied: 0, inputChars: 0, outputChars: 0,
    projectedChars: 0, savedChars: 0, projectedTokens: 0, savedTokens: 0,
    prefixReuses: 0, joined: 0, judgeCalls: 0, judgeMs: 0, costUsd: 0, fallbacks: 0, cacheHits: 0, reads: 0,
    readFailures: 0, readChars: 0,
  };
  readonly arms = Object.fromEntries(['control', 'structural', 'judge', 'excluded'].map(name =>
    [name, { results: 0, inputChars: 0, savedChars: 0, reads: 0 }]));
  readonly tools = Object.fromEntries(supported.map(name =>
    [name, { applied: 0, savedChars: 0, reads: 0, readChars: 0 }]));
  private readonly owners = new Map<string, string>();
  private readonly sources = new Map<string, string>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly history = new Map<string, string | null>();
  private readonly cache = new Map<string, string | null>();
  private readonly originals = new Map<string, string>();
  private readonly seen = new Set<string>();
  // Lines from judge-eligible results only, so blocked text cannot shape what is sent.
  private readonly sharedSeen = new Set<string>();
  private retained = 0;

  constructor(readonly mode: Mode, private readonly baseline = 0, private readonly draw = Math.random) {}

  read(id: string, start: number, end: number): string {
    const original = this.originals.get(id);
    if (!original) {
      this.stats.readFailures++;
      throw new RecoveryError('Unknown Spotlight id. Copy it exactly from a marker in this session, or rerun the source tool.');
    }
    const lines = original.split('\n');
    if (original.endsWith('\n')) lines.pop();
    const count = lines.length;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start) {
      this.stats.readFailures++;
      throw new RecoveryError(`Invalid line range. Use 1 <= start <= end; this result has ${count} lines.`);
    }
    if (start > count) {
      this.stats.readFailures++;
      throw new RecoveryError(`Line ${start} is past the end. This result has ${count} lines.`);
    }
    const clamped = end > count;
    const text = lines.slice(start - 1, Math.min(end, count)).join('\n');
    this.stats.reads++;
    this.stats.readChars += text.length;
    const tool = this.sources.get(id);
    if (tool) {
      const group = this.tools[tool];
      if (group) {
        group.reads++;
        group.readChars += text.length;
      }
    }
    const owner = this.owners.get(id);
    if (owner) this.arms[owner].reads++;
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
    const shadow = this.mode === 'shadow';
    const deadline = performance.now() + (shadow ? 25 : 2000);
    const calls = new Map<string, ToolCall | null>();
    let request = '';
    let output: Messages | undefined;
    for (const [index, message] of messages.entries()) {
      if (shadow && (this.history.size >= maxResults || this.retained >= maxChars || performance.now() >= deadline)) break;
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
      // A shadow replay can never change model input, so avoid rehashing old outputs.
      const shadowKey = `${message.timestamp}:${message.toolName}:${message.toolCallId}:${text.length}`;
      if (shadow && this.history.has(shadowKey)) continue;
      if (text.includes('\0') || text.includes('[spotlight_read id=')) continue;
      const call = calls.get(message.toolCallId);
      if (call === null || !foldable(message.toolName, call) || credential.test(text)) continue;
      const key = shadow ? shadowKey : hash(message.toolCallId, message.toolName, String(message.timestamp), text);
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
          if (this.history.size >= maxResults) continue;
          const purpose = call?.intent || call?.arguments.i ||
            (call?.name === 'eval' && call.arguments.title) || message.toolName;
          if (typeof purpose !== 'string' || instructions.test(purpose)) continue;
          const intent = [purpose.slice(0, 299), request].filter(Boolean).join('\n');
          // Folding stays in memory; ranking sends text out. Every string that could
          // describe or contain a secret must be clean, and orphans have no call to check.
          const eligibleForJudge = !!call && !unranked.includes(call.name) &&
            [purpose, text, ...strings(call)].every(shareable);
          // Draw once per new eligible result. History includes untouched controls.
          const sample = this.mode === 'sample';
          if (sample && (this.retained + text.length > maxChars || text.split("\n", 10001).length > 10000)) continue;
          const draw = sample && eligibleForJudge ? this.draw() : 1;
          const arm = !eligibleForJudge ? 'excluded' : draw < 0.05 ? 'control' :
            draw < 0.1925 ? 'structural' : 'judge';
          const mayRank = eligibleForJudge && (sample ? arm === 'judge' : this.mode === 'on');
          const cacheKey = hash(sample ? arm : mayRank ? 'rank' : 'local', intent, text);
          if (sample && arm === 'control') replacement = null;
          else {
            replacement = this.cache.get(cacheKey);
            if (replacement !== undefined) this.stats.cacheHits++;
            else {
              if (this.retained + text.length > maxChars || text.split('\n', 10001).length > 10000) continue;
              const id = randomUUID();
              let folded = syntaxView(text, intent, id);
              if (folded === undefined) {
                const known = mayRank || (sample && eligibleForJudge) ? this.sharedSeen : this.seen;
                const { items, render } = plan(text, intent, known, mayRank);
                const scores = mayRank && items.length ? await this.judge(score, intent, items, signal, deadline) : undefined;
                folded = render(id, scores, scores ? 'overflow' : false);
              }
              replacement = folded.length < text.length ? folded : null;
              this.cache.set(cacheKey, replacement);
              if (replacement) {
                if (sample) this.owners.set(id, arm);
                if (this.mode !== 'shadow') {
                  this.originals.set(id, text);
                  this.sources.set(id, message.toolName);
                }
                this.retained += this.mode === 'shadow' ? replacement.length : text.length;
                for (const line of replacement.split('\n')) {
                  if (line.length > 256 || line.startsWith('[spotlight_read ')) continue;
                  if (this.seen.size < 4096) this.seen.add(line);
                  if (eligibleForJudge && this.sharedSeen.size < 4096) this.sharedSeen.add(line);
                }
              }
            }
          }
          if (sample) {
            const group = this.arms[arm];
            group.results++;
            group.inputChars += text.length;
            if (replacement) group.savedChars += text.length - replacement.length;
          }
          this.history.set(key, replacement);
          const stats = this.stats;
          stats.results++;
          stats.inputChars += text.length;
          if (replacement) {
            stats.projected++;
            stats.projectedChars += text.length - replacement.length;
            stats.projectedTokens = Math.round(stats.projectedChars / 4);
            if (this.mode !== 'shadow') {
              stats.applied++;
              stats.savedChars = stats.projectedChars;
              stats.savedTokens = stats.projectedTokens;
              const group = this.tools[message.toolName];
              if (group) {
                group.applied++;
                group.savedChars += text.length - replacement.length;
              }
            }
          }
          stats.outputChars = stats.inputChars - stats.savedChars;
        } finally {
          this.inFlight.delete(key);
          gate.resolve();
        }
      }
      if (replacement && this.mode !== 'shadow') {
        output ??= messages.slice();
        output[index] = { ...message, content: [{ ...block, text: replacement }] };
      }
    }
    return output;
  }
}
