# What the measurements show

[Replay your own recorded sessions offline](verify.md#replay-your-own-sessions) with `bun bench/replay.ts` to see what stays visible after folding.

## Evidence visible before recovery

On [six Puppeteer CDP questions](public-benchmark.md#puppeteer-cdp-validation), the shipped judge-ranked policy kept all 18 annotated lines visible (all six sets complete), up from 7 with the v0.3.2 selector. Tool-result tokens fell 56.93% (14,507 of 33,686), less than v0.6.4's 67.47% because v0.8.0 keeps a larger share of each result. This result does not describe structural local mode.

The [earlier comparisons](public-benchmark.md#earlier-ten-question-comparison) use different files and selection policies. The native comparison uses score-free rules, not a live Stencil judge. Neither test measures whether a model solved the task.

## Replay of recorded sessions

An offline replay of one person's recorded OMP sessions (67 sessions, 634 folds, 3,676,446 input characters) with the judge disabled covers structural folding only. It measures what stays visible after folding, not task quality or speed.

| Measure | v0.6.3 | v0.6.4 |
| --- | ---: | ---: |
| Output characters | 1,031,820 | 1,029,756 |
| Markers no shorter than the hidden text | 732 | 0 |
| Folds keeping under 5% of the last quarter | 214 | 92 |
| Folds keeping under 5% of the first quarter | 37 | 51 |
| Shell sections with no visible content | 103 of 337 | 32 of 337 |

Folds that almost hide the last quarter fell sharply, and fewer shell sections appear with no body line visible. More folds almost hide the first quarter than before, and total output size changed little.

A later replay of the same person's sessions compared v0.6.4 with v0.7.0, which also folds `eval` output and results the judge must not see. Folds rose from 650 to 906, and the characters removed rose from 2,747,696 to 4,372,023. A separate check ran 4,365 recorded results through both versions with a recording scorer. Both sent the same 104 ranking requests with identical text.

### v0.8.0 replay (406 sessions, Dec 23–29)

An offline replay of the week's recorded OMP sessions with the judge disabled compares v0.7.0 with v0.8.0 on the same input. Recovery calls are recorded in the sessions, so they cannot differ between versions.

| Measure | v0.7.0 | v0.8.0 |
| --- | ---: | ---: |
| Sessions | 406 | 406 |
| Folds | 12,815 | 12,774 |
| Input characters | 106,250,190 | 106,086,055 |
| Output characters | 29,726,765 | 42,778,142 |
| Markers no shorter than the hidden text | 0 | 0 |
| Folds keeping under 5% of the last quarter | 2,173 | 747 |
| Folds keeping under 5% of the first quarter | 670 | 226 |
| Shell sections with no visible content | 695 of 2,940 | 500 of 2,950 |
| Recovery calls (failed) | 4,878 (5) | 4,878 (5) |

Folds hiding almost all of either quarter fell by about two thirds, and empty shell sections fell by about 30%. Quarters kept 23/20/21/19% of input in v0.7.0 and 32/30/30/29% in v0.8.0. Output characters rose 44% because the kept share grew from 28% / 8,000 units to 40% / 12,000 units and each marker carries the original line count. Folds fell by 41 because small read-only shell output is no longer folded. This measures visibility, not task quality; live `fullReads` telemetry is the check on whether larger excerpts reduce whole-result recovery.

### v0.8.1 replay (108 sessions, Dec 30–31)

Shortening recovery ids from UUIDs to eight hexadecimal characters makes each marker about 28 characters cheaper, which changes two decisions: a marker costs less of the excerpt budget, and a gap is shown in full only when it is no longer than its marker. An offline replay of the same recorded sessions with the judge disabled:

| Measure | v0.8.0 | v0.8.1 |
| --- | ---: | ---: |
| Folds | 3,735 | 3,735 |
| Input characters | 26,853,858 | 26,853,858 |
| Output characters | 10,950,684 | 10,942,033 |
| Saved | 59.22% | 59.25% |
| Markers | 31,882 | 34,970 |
| Marker characters (estimated) | 2.74M | 2.03M |
| Kept by quarter | 32.6 / 30.7 / 29.5 / 29.3% | 35.2 / 33.1 / 32.2 / 32.0% |
| First quarters nearly hidden | 62 | 45 |
| Last quarters nearly hidden | 215 | 154 |
| Shell sections with no visible content | 102 of 771 | 91 of 771 |

More markers hide more small gaps, but each is cheaper, so the freed budget buys visible content: output shrank slightly while every quarter kept more. Recovery calls are recorded in the sessions, so they cannot differ between versions: 733 calls, 678 folds and 0 failures in both. This measures visibility, not task quality.

### v0.8.3 replay (411 sessions, last seven days)

The same session set replayed with the judge disabled against v0.8.2 and v0.8.3, which shows a table's structure and a commit's header with the lines they name and names a line cut inside itself by line.

| Measure | v0.8.2 | v0.8.3 |
| --- | ---: | ---: |
| Sessions | 411 | 411 |
| Folds | 12,417 | 12,416 |
| Input characters | 103,604,255 | 103,604,896 |
| Output characters | 41,795,331 | 41,863,697 |
| Markers | 129,904 | 130,005 |
| Markers no shorter than the hidden text | 0 | 9 |
| Kept by quarter | 34.8 / 32.9 / 32.4 / 32.1% | 35.0 / 32.9 / 32.4 / 32.2% |
| Shell sections with no visible content | 412 | 410 |
| Recovery calls (failed) | 4,735 (5) | 4,735 (5) |

Output grew 0.16%: naming lines costs characters, and the structural lines that show with a row or a commit are charged to the budget. The CDP, held-out and public benchmarks are identical in both versions, because none of their fixtures contain a table, a `git log` record or a line cut inside itself. Nine markers now hide less text than they cost; a note is not a marker, so a following marker over one short line counts on its own.

## Synthetic incident log

The [retention test](../bench/retention.ts) asks two questions about one development log. Structural folding kept 2 of 8 answer lines visible. A simulated synonym scorer kept 8 of 8. The test checks that every omitted range can be recovered exactly. Folds were 7,500–7,533 characters, saving 58.7–58.9% including markers and excluding recovery reads. An earlier live Clef 2 run kept 4/4 for each question at 72.4% character reduction; its two batches took 337 and 163 ms (estimated $0.00144 total).

## Synthetic result sizes

This [fixture replay](../bench/compare.ts) uses the original selector without ranked reservations. It is not a replay of the current judge policy.

The table shows OMP tokenizer counts for the **rendered tool result only**. All three fixtures contain one diagnostic and one relevant record. All methods kept both. The unmodified input represents vanilla output, not a complete vanilla session.

| Synthetic output | Original | Native score-free | Local | Clef 2 replay | Live batch latency |
| --- | ---: | ---: | ---: | ---: | ---: |
| TypeScript | 6,834 | 141 | 1,234 | 1,036 | 235 ms |
| Worker log | 5,393 | 197 | 2,431 | 2,405 | 234 ms |
| JSON | 8,996 | 181 | 1,411 | 1,419 | 310 ms |

**Native score-free produced the shortest outputs.** The extension kept more surrounding material. Clef changed selection, but these three fixtures do not establish a quality improvement over local rules. We did not measure end-to-end task success, Nexus usage, cache hit rates or real billing.

The comparison calls OMP 19.8.2's native `shapeResult` with score-free rules and a synthetic spill URL. The extension processes the same strings with a fixed example UUID. These are shaping functions, not the hook's eligibility filter. The separate live probe sent only synthetic samples through the configured Cloudflare Clef 2 role. It did not forward real shell output. [Saved scores](../bench/measured.ts) let CI replay the selection without network inference. Three batches cost an estimated $0.003564 combined.

## What about OptChat?

In the [OptChat loopback test](optchat.md), the foreground request got shorter, but the compressor still received the same 34,086-byte input. In a separate simulation, folding pages before compression lost five of nine evidence lines. The [cache explanation](cache.md) describes why shorter inputs alone do not establish savings. [Verification](verify.md) lists the offline checks.
