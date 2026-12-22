# Verify a release

## Run the CI checks without inference credentials

From the [tutorial checkout](first-result.md), use Bun 1.4.5. Installation may need network access. The benchmarks use local rules or recorded scores.

```sh
unset SPOTLIGHT_ENTRY SMOKE_SAMPLE
bun install --frozen-lockfile
bun run typecheck
bun test
bun bench/compare.ts
bun bench/retention.ts
bun bench/public.ts
bun bench/heldout-report.ts
bun bench/cdp-report.ts
OMP_BIN=./node_modules/.bin/omp bun smoke/host.ts
SMOKE_SAMPLE=1 OMP_BIN=./node_modules/.bin/omp bun smoke/host.ts
```

Check that both smoke runs end with `"ok":true`. Each starts OMP with a disposable home and a loopback chat provider. The first checks default `on` startup, then switches to `local`. The second checks sampled startup. Both verify folding, recovery and unchanged transcript text. The fixture uses shell output, so neither proves a live judge call. Set `SPOTLIGHT_ENTRY` to an installed `index.ts` by absolute path to test another copy.

Compare the output with the [public coding results](public-benchmark.md) and [synthetic fixtures](evidence.md). For per-task line numbers and timing samples, run `bun bench/public.ts --json`. In the two Puppeteer reports, `arm: 0` means the original selector. The shipped judge policy uses `arm: 1` with `reserve: "overflow"`.

## Replay your own sessions

`bun bench/replay.ts` replays the structural folder over recorded OMP sessions from the last 7 days. Pass `--sessions DIR` or `--since YYYY-MM-DD` to change the input. It is offline: the judge always fails, so no text leaves the machine. It prints totals only, never session text, paths, IDs or commands. CI does not run it because CI has no recorded sessions. It measures what stays visible after folding, not whether agents do better work.

[Run the optional OptChat integration and compressor checks](optchat-check.md).

## Cross-file routing regression

From the same [tutorial checkout](first-result.md), run the five seeded cases, then the scripted loopback check with OMP installed:

```sh
bun test test/routing.test.ts
SMOKE_ROUTING=1 OMP_BIN=./node_modules/.bin/omp bun smoke/host.ts
```

The routing smoke ends with JSON containing `"ok":true` and `"routing":true`, plus `original`, `folded`, `start` and `end` fields. It streams the three files with `sed`, checks the original text in history, and uses `spotlight_read` to recover an earlier telemetry gap after all three folds.

## Dependency repair fixtures

`bun bench/dependencies.ts` emits synthetic CSV, lockfile and INI originals, views and grading keys as JSON, with no model runs.

## Optional: send synthetic examples to a live judge

**These probes send data and can incur charges.** They are not part of CI. Never install either probe globally.

- For two incident-log questions, set `SPOTLIGHT_RETENTION=clef-2` and run `omp --no-session --no-optchat --mode rpc -e "$PWD/bench/clef.ts"` with that variable exported. Expect `CLEF_RESULTS` on stderr when both batches succeed. Exit the process after the result.
- For three synthetic fixtures, loading [bench/probe.ts](../bench/probe.ts) as an OMP extension with `SPOTLIGHT_PROBE_JUDGE` set to the configured judge selector authorizes three batches at startup.
