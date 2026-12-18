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
    const spot = new Spotlight('sample');
    const msg = {role:'assistant',provider:'fireworks-nexus',content:'PRIVATE',usage:{input:10,cacheWrite:10,cacheRead:80,cost:{total:0.1},model:'PRIVATE'}};
    metrics.record('sample',spot,msg);
    expect(readdirSync(root)).toEqual([]);
    writeFileSync(join(root,'telemetry'),'local-v1');
    metrics.record('off',spot,msg);
    spot.stats.judgeCalls++;
    spot.stats.prefixReuses += 3; spot.arms.judge!.results++;
    metrics.record('sample',spot,msg);
    metrics.record('sample',spot,{...msg,usage:{input:100,cacheRead:0,cacheWrite:0}});
    const dir = join(root,'metrics');
    const file = join(dir,readdirSync(dir)[0]!);
    expect(statSync(file).mode & 0o077).toBe(0);
    expect(readFileSync(file,'utf8')).not.toContain('PRIVATE');
    expect(metrics.report()).toContain('"cacheReadPct":40');
    expect(metrics.report()).toContain('"judgeCalls":1');
    expect(metrics.report()).toContain(`"prefixReuses":3`);
    expect(metrics.report()).toContain(`"judge_results":1`);
    expect(metrics.week().split('\n')).toHaveLength(7);
    expect(metrics.week()).toContain(metrics.report());
    expect(metrics.week(Date.UTC(2000,0,1))).toContain('1999-12-26 UTC: No local telemetry.');
    expect(metrics.report()).toContain('"turns":2');
  } finally { rmSync(root,{recursive:true,force:true}); }
});
