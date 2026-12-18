# Evidence for v0.1.0

## How much text remained?

The table shows OMP tokenizer counts for the **rendered tool result only**. All three fixtures contain one diagnostic and one relevant record. All methods kept both. The unmodified input represents vanilla output, not a complete vanilla session.

| Synthetic output | Original | Native score-free | Local | Clef 2 replay | Live batch latency |
| --- | ---: | ---: | ---: | ---: | ---: |
| TypeScript | 6,834 | 141 | 1,328 | 1,316 | 277 ms |
| Worker log | 5,393 | 197 | 1,589 | 1,632 | 196 ms |
| JSON | 8,996 | 181 | 1,410 | 1,416 | 216 ms |

**Native score-free produced the shortest outputs.** The extension kept more surrounding material. Clef changed selection, but these three fixtures do not establish a quality improvement over local rules. We did not measure end-to-end task success, Nexus usage, cache hit rates or real billing.

The comparison calls OMP 19.8.2's native `shapeResult` with score-free rules and a synthetic spill URL. The extension processes the same strings with a fixed example UUID. These are shaping functions, not the hook's eligibility filter. The separate live probe sent only synthetic samples through the configured Cloudflare Clef 2 role. It did not forward real shell output. [Saved scores](../bench/measured.ts) let CI replay the selection without network inference. Three batches cost an estimated $0.00361 combined.

## Reproduce without inference credentials

From the checkout, with Bun 1.4.5:

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun bench/compare.ts
OMP_BIN=./node_modules/.bin/omp bun smoke/host.ts
```

The smoke script starts OMP in an isolated directory. A loopback chat provider requests a sort of synthetic telemetry, then retrieves part of a gap. The script checks shadow startup, local activation, model-facing content, verbatim recovery and the original in session history. Set `SPOTLIGHT_ENTRY` to an absolute installed `index.ts` path to test a separate copy.

The [live probe](../bench/probe.ts) is separate. Loading it as an OMP extension with `SPOTLIGHT_PROBE_JUDGE` set to the configured native judge selector authorizes three provider batches at session start. Do not install this probe globally. It is not part of CI.
