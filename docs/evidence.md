# What the measurements show

## Evidence visible before recovery

On [six Puppeteer CDP questions](public-benchmark.md#puppeteer-cdp-validation), judge-ranked results kept 14 of 18 annotated lines visible, up from 7 with the previous selector. Four questions had all three lines visible, up from one. The model received more text: the reduction in tool-result tokens fell from 67.41% to 65.29%. This result does not describe the local default.

The [earlier comparisons](public-benchmark.md#earlier-ten-question-comparison) use different files and selection policies. The native comparison uses score-free rules, not a live Stencil judge. Neither test measures whether a model solved the task.

## Synthetic incident log

The [retention test](../bench/retention.ts) asks two questions about one development log. Structural folding kept 1 of 8 answer lines visible. A simulated synonym scorer kept 8 of 8. The test checks that every omitted range can be recovered exactly. A separate live Clef 2 run kept 4/4 for each question at 72.4% character reduction. Its two batches took 337 and 163 ms (estimated $0.00144 total).

## Synthetic result sizes

This [fixture replay](../bench/compare.ts) uses the original selector without ranked reservations. It is not a replay of the current judge policy.

The table shows OMP tokenizer counts for the **rendered tool result only**. All three fixtures contain one diagnostic and one relevant record. All methods kept both. The unmodified input represents vanilla output, not a complete vanilla session.

| Synthetic output | Original | Native score-free | Local | Clef 2 replay | Live batch latency |
| --- | ---: | ---: | ---: | ---: | ---: |
| TypeScript | 6,834 | 141 | 1,328 | 1,316 | 235 ms |
| Worker log | 5,393 | 197 | 1,589 | 1,632 | 234 ms |
| JSON | 8,996 | 181 | 1,410 | 1,412 | 310 ms |

**Native score-free produced the shortest outputs.** The extension kept more surrounding material. Clef changed selection, but these three fixtures do not establish a quality improvement over local rules. We did not measure end-to-end task success, Nexus usage, cache hit rates or real billing.

The comparison calls OMP 19.8.2's native `shapeResult` with score-free rules and a synthetic spill URL. The extension processes the same strings with a fixed example UUID. These are shaping functions, not the hook's eligibility filter. The separate live probe sent only synthetic samples through the configured Cloudflare Clef 2 role. It did not forward real shell output. [Saved scores](../bench/measured.ts) let CI replay the selection without network inference. Three batches cost an estimated $0.003564 combined.

## What about OptChat?

In the [OptChat loopback test](optchat.md), the foreground request got shorter, but the compressor still received the same 34,086-byte input. In a separate simulation, folding pages before compression lost five of nine evidence lines. The [cache explanation](cache.md) describes why shorter inputs alone do not establish savings. [Verification](verify.md) lists the offline checks.

## Cross-file routing regression

Run `bun test test/routing.test.ts` for five seeded cases. Each case starts with a trace ID.
The test checks the trace and customer in a log, the customer, pool and stale host in
TypeScript, then the pool and primary host in JSON. It adds one tool result at a time
and checks that earlier excerpts stay unchanged.

Run `SMOKE_ROUTING=1 bun smoke/host.ts` with OMP installed for a scripted loopback
check. It streams the three files with `sed`, checks the original text in history,
and uses `spotlight_read` to recover an earlier telemetry gap after all three folds.
The host can shorten other commands before this extension sees their output.

Local mode seeds this heuristic with up to 16 identifiers from the user request
(7–64 characters, starting with a letter or underscore and containing a digit).
It follows identifiers on matching visible lines, one hop per eligible folded result,
up to 32 identifiers in the same user turn. A match raises line priority within the
existing budget. It does not guarantee retention. These are development fixtures,
not blind trials or measurements of model accuracy, latency or cost.
