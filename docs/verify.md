# Reproduce the checks without inference credentials

From the [tutorial checkout](first-result.md), with Bun 1.4.5 and SPOTLIGHT_ENTRY unset:

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun bench/compare.ts
bun bench/retention.ts
bun bench/public.ts
OMP_BIN=./node_modules/.bin/omp bun smoke/host.ts
```

The smoke script starts OMP in an isolated directory. A loopback chat provider requests a sort of synthetic telemetry, then retrieves part of a gap. The script checks local startup, model-facing content, verbatim recovery and the original in session history. Set `SPOTLIGHT_ENTRY` to an absolute installed `index.ts` path to test a separate copy.

The [live probe](../bench/probe.ts) is separate. Loading it as an OMP extension with `SPOTLIGHT_PROBE_JUDGE` set to the configured native judge selector authorizes three provider batches at session start. Do not install this probe globally. It is not part of CI.

See the [public coding benchmark](public-benchmark.md) for the native scoreFree, structural, BM25 and recorded Clef 2 comparison.

## Interpret the retention check

`bun bench/retention.ts` asks two questions about the same synthetic incident log. It counts visible answer lines before recovery and then checks that every omitted range restores exactly. Structural folding retained 1 of 8 answer lines. The simulated synonym scorer retained 8 of 8, up from 6 of 8 before template deduplication. All eight lines now reach the scorer.

A separate live Clef 2 run retained 4/4 for each query, at 72.4% character reduction with exact recovery. Two batches took 337 and 163 ms (estimated $0.00144 total). This is one synthetic log used during development, not a held-out evaluation or an agent success rate. To reproduce, load `bench/clef.ts` via `omp --no-session --no-optchat --mode rpc -e "$PWD/bench/clef.ts"` with `SPOTLIGHT_RETENTION=clef-2` set. That authorizes two potentially billed batches of synthetic excerpts at startup. Wait for `CLEF_RESULTS` on stderr, then exit. Never install the probe globally.

[Run the optional OptChat integration check](optchat.md) to compare chat and compressor inputs.
