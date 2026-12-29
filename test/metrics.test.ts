import {test,expect} from 'bun:test';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Metrics} from '../src/metrics.ts';
import {Spotlight} from '../src/session.ts';

test('local consent, mode, content isolation, per-turn deltas and weighted cache share', () => {
  const root = mkdtempSync(join(tmpdir(),'metrics-'));
  try {
    const metrics = new Metrics(root);
    const spot = new Spotlight('on');
    const msg = {role:'assistant',provider:'fireworks-nexus',content:'PRIVATE',usage:{input:10,cacheWrite:10,cacheRead:80,cost:{total:0.1},model:'PRIVATE'}};
    metrics.record('on',spot,msg);
    expect(readdirSync(root)).toEqual([]);
    writeFileSync(join(root,'telemetry'),'local-v1');
    metrics.record('off',spot,msg);
    spot.stats.judgeCalls++;
    spot.stats.prefixReuses += 3; spot.stats.fullReads += 1;
    metrics.record('on',spot,msg);
    metrics.record('on',spot,{...msg,usage:{input:100,cacheRead:0,cacheWrite:0}});
    const dir = join(root,'metrics');
    const file = join(dir,readdirSync(dir)[0]!);
    expect(statSync(file).mode & 0o077).toBe(0);
    expect(readFileSync(file,'utf8')).not.toContain('PRIVATE');
    expect(metrics.report()).toContain('"cacheReadPct":40');
    expect(metrics.report()).toContain('"judgeCalls":1');
    expect(metrics.report()).toContain(`"prefixReuses":3`);
    expect(metrics.report()).toContain('"fullReads":1');
    expect(metrics.week().split('\n')).toHaveLength(7);
    expect(metrics.week()).toContain(metrics.report());
    expect(metrics.week(Date.UTC(2000,0,1))).toContain('1999-12-26 UTC: No local telemetry.');
    expect(metrics.report()).toContain('"turns":2');
  } finally { rmSync(root,{recursive:true,force:true}); }
});

test('recovery and per-tool counters report additively and older rows still work', () => {
  const root = mkdtempSync(join(tmpdir(),'metrics-'));
  try {
    writeFileSync(join(root,'telemetry'),'local-v1');
    const metrics = new Metrics(root);
    const spot = new Spotlight('local');
    const msg = {role:'assistant',provider:'fireworks-nexus',usage:{input:10,cacheRead:0,cacheWrite:0}};
    spot.stats.readFailures += 1;
    spot.stats.readChars += 20;
    spot.stats.fullReads += 1;
    spot.tools.grep!.applied += 1;
    spot.tools.grep!.savedChars += 100;
    spot.tools.grep!.reads += 1;
    spot.tools.grep!.readChars += 20;
    metrics.record('local',spot,msg);
    const dir = join(root,'metrics');
    const file = join(dir,readdirSync(dir)[0]!);
    const line = readFileSync(file,'utf8').trim();
    expect(line).toContain('"readFailures":1');
    expect(line).toContain('"readChars":20');
    expect(line).toContain('"fullReads":1');
    expect(line).toContain('"grep_applied":1');
    expect(line).toContain('"grep_savedChars":100');
    expect(line).toContain('"grep_reads":1');
    expect(line).toContain('"grep_readChars":20');
    expect(line).not.toContain('"bash_applied"');
    const report = metrics.report();
    expect(report).toContain('"readFailures":1');
    expect(report).toContain('"readChars":20');
    expect(report).toContain('"fullReads":1');
    expect(report).toContain('"grep_applied":1');
    expect(report).toContain('"grep_savedChars":100');
    expect(report).toContain('"grep_reads":1');
    expect(report).toContain('"grep_readChars":20');
    const old = {v:1,complete:true,mode:'local',nexus:true,input:10,output:1,read:0,write:0,reportedUsd:0};
    writeFileSync(file,`${line}\n${JSON.stringify(old)}\n`);
    const combined = metrics.report();
    expect(combined).toContain('"turns":2');
    expect(combined).toContain('"readFailures":1');
    expect(combined).toContain('"fullReads":1');
    expect(combined).toContain('"grep_readChars":20');
  } finally { rmSync(root,{recursive:true,force:true}); }
});
