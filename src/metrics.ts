import { appendFileSync, closeSync, openSync, constants, mkdirSync, readFileSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { supported, type Spotlight, type Mode } from './session.ts';

const count = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0;
const day = () => new Date().toISOString().slice(0, 10);
const limit = 8 * 1024 * 1024;
// Rows from different releases share a file, so each one names its writer.
function pluginVersion() {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8'));
    const version = manifest && typeof manifest === 'object' && 'version' in manifest ? manifest.version : undefined;
    return typeof version === 'string' ? version : 'unknown';
  } catch { return 'unknown'; }
}
const plugin = pluginVersion();
export class Metrics {
  private previous: Record<string, number> = {};
  // Random per process: groups one run's rows without naming anything about it.
  private readonly run = randomBytes(4).toString('hex');
  constructor(private root = join(homedir(), '.config/omp-local-spotlight')) {}
  private file(date = day()) { return join(this.root, 'metrics', `${date}.jsonl`); }
  record(mode: Mode, spotlight: Spotlight, message: unknown) {
    if (mode === 'off' || !message || typeof message !== 'object') return;
    const m = message as { role?: unknown; provider?: unknown; usage?: {input?: number; output?: number; cacheRead?: number; cacheWrite?: number; cost?: {total?: number}} };
    if (m.role !== 'assistant') return;
    const totals: Record<string, number> = {};
    for (const key of ['applied','savedChars','judgeCalls','judgeMs','costUsd','fallbacks','reads','readFailures','readChars','fullReads','openReads','repeatReads','limitHits','cacheHits','prefixReuses','joined'] as const) totals[key] = spotlight.stats[key];
    for (const tool of supported) {
      for (const key of ['applied','savedChars','reads','readChars'] as const) totals[`${tool}_${key}`] = spotlight.tools[tool][key];
    }
    const delta: Record<string, number> = Object.fromEntries(Object.entries(totals).map(([k,v]) => [k,count(v - (this.previous[k] ?? 0))]));
    for (const tool of supported) {
      for (const key of ['applied','savedChars','reads','readChars'] as const) {
        if (delta[`${tool}_${key}`] === 0) delete delta[`${tool}_${key}`];
      }
    }
    this.previous = totals;
    try {
      if (readFileSync(join(this.root,'telemetry'),'utf8').trim() !== 'local-v1') return;
      mkdirSync(join(this.root,'metrics'), {recursive:true,mode:0o700});
      const file = this.file();
      if ((statSync(file,{throwIfNoEntry:false})?.size ?? 0) >= limit) return;
      const u = m.usage;
      const complete = [u?.input,u?.cacheRead,u?.cacheWrite].every(n => typeof n === "number" && count(n) === n);
      const row = {complete,v:1, plugin, run:this.run, mode, nexus:m.provider === 'fireworks-nexus', ...delta,
        input:count(u?.input), output:count(u?.output), read:count(u?.cacheRead), write:count(u?.cacheWrite), reportedUsd:count(u?.cost?.total)};
      const fd = openSync(file, constants.O_APPEND|constants.O_CREAT|constants.O_WRONLY|constants.O_NOFOLLOW, 0o600);
      try { appendFileSync(fd, JSON.stringify(row)+'\n'); } finally { closeSync(fd); }
    } catch { /* Missing consent or unavailable disk: never block the conversation. */ }
  }
  week(now = Date.now()) {
    return Array.from({length: 7}, (_, i) =>
      this.report(new Date(now - i * 86400000).toISOString().slice(0,10))).join('\n');
  }
  report(date = day()) {
    const rows = new Map<string, Record<string,number>>();
    try {
      const file = this.file(date);
      if (statSync(file).size > limit + 4096) return 'Metrics file too large.';
      for (const line of readFileSync(file,'utf8').split('\n')) {
        if (!line) continue;
        try {
          const row = JSON.parse(line);
          // sample and shadow are legacy row modes written before v0.8.0.
          if (row.v !== 1 || !['on','local','sample','shadow'].includes(row.mode) || typeof row.nexus !== 'boolean') continue;
          const key = `${row.nexus?'Nexus':'other'}/${row.mode}`;
          const t = rows.get(key) ?? {turns:0};
          t.turns++;
          for (const k of ['input','read','write','output','reportedUsd','costUsd','judgeCalls','fallbacks','reads','savedChars']) t[k] = (t[k] ?? 0) + count(row[k]);
          for (const k of ['judgeMs','cacheHits','prefixReuses','joined','readFailures','readChars','fullReads','openReads','repeatReads','limitHits']) {
            if (typeof row[k] === 'number') t[k] = (t[k] ?? 0) + count(row[k]);
          }
          for (const tool of supported) {
            for (const field of ['applied','savedChars','reads','readChars']) {
              const k = `${tool}_${field}`;
              if (count(row[k])) t[k] = (t[k] ?? 0) + count(row[k]);
            }
          }
          if (row.complete === true) {
            t.promptTokens = (t.promptTokens ?? 0)+count(row.input)+count(row.read)+count(row.write);
            t.completeReads = (t.completeReads ?? 0)+count(row.read);
          } else t.incomplete = (t.incomplete ?? 0)+1;
          const total = t.promptTokens;
          if (total) t.cacheReadPct = Math.round(10000*t.completeReads/total)/100;
          rows.set(key,t);
        } catch { continue; }
      }
    } catch { /* No data today. */ }
    return `${date} UTC: ${rows.size ? JSON.stringify(Object.fromEntries(rows)) : 'No local telemetry.'}`;
  }
}
