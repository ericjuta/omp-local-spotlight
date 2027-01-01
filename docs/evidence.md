# What the measurements show

[Replay your own recorded sessions offline](verify.md#replay-your-own-sessions) with `bun bench/replay.ts` to see what stays visible after folding.

## Evidence visible before recovery

On [six Puppeteer CDP questions](public-benchmark.md#puppeteer-cdp-validation), the shipped judge-ranked policy kept all 18 annotated lines visible (all six sets complete), up from 7 with the v0.3.2 selector. Tool-result tokens fell 56.93% (14,507 of 33,686), less than v0.6.4's 67.47% because v0.8.0 keeps a larger share of each result. This result does not describe structural local mode.

The [earlier comparisons](public-benchmark.md#earlier-ten-question-comparison) use different files and selection policies. The native comparison uses score-free rules, not a live Stencil judge. Neither test measures whether a model solved the task.

## Task-level ratchet

[`bench/ratchet.ts`](../bench/ratchet.ts) scores a whole task instead of a fraction of annotated lines: a task is answered when every fact its answer needs is visible in the first view, and `taskTokens` adds the ranges an agent would have to read to see the ones that are hidden. Fourteen synthetic tasks cover the shapes the other benches never contained — a pipe table, a `git log -p` record, a 36,737-character line cut inside itself — plus a 51-file diff and two build logs. See [the ratchet](ratchet.md) for the fixtures, the arms and the gate.

| Arm (v0.10.0) | Answered | Facts | viewTokens | Saved | taskTokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unfolded | 14/14 | 29/29 | 183,209 | 0% | 183,209 |
| Truncate to the fold's size | 4/14 | 12/29 | 49,389 | 73.04% | 194,533 |
| Native OMP 19.9.1, score-free | 4/14 | 14/29 | 11,696 | 93.62% | 113,642 |
| Structural, no local ranking | 8/14 | 22/29 | 50,843 | 72.25% | 76,032 |
| Shipped local selector | 7/14 | 20/29 | 50,213 | 72.59% | 86,569 |

`bench/ratchet-baseline.json` pins the shipped arm per task — the facts it showed, its `viewTokens` and its `taskTokens` — and CI fails if a pinned fact is lost, if a task costs more tokens, if a pinned task was removed or changed, or if the totals rise. Structural answered one more task here, and one task the shipped selector answered was replaced by one it does not, which counts against it; the fixtures were written while watching what the shipped selector shows, so this does not rank the two selectors, and the session measurement above is still the one that decides ranking changes.

## What the agent went on to use

[`bench/use.ts`](../bench/use.ts) asks whether a fold still shows what the agent needed next. It reads sessions recorded **before** folding was switched on, so the agent saw every line and its choices were not shaped by any selector. Evidence is an identifier that a result introduced and the agent then wrote, in text or a tool call, before another result repeated it. Lines the agent later wrote out word for word are counted separately. Both versions fold the same messages in the same run, without a judge.

The final check used 107 session trees that no tuning run had touched:

| Measure | v0.8.3 | v0.9.0 |
| --- | ---: | ---: |
| Folds with evidence | 623 | 623 |
| Identifiers still shown (of 1,512) | 41.0% | **47.9%** |
| Quoted lines still shown (of 195) | 40.0% | 42.1% |
| Output as a share of input | 38.6% | 38.4% |

v0.9.0 showed more evidence in 166 folds and less in 102. By tool, identifiers rose from 41.0% to 46.8% for `bash`, 39.2% to 49.0% for `read` and 39.1% to 48.4% for `grep`. The change in quoted lines is too small for this sample to settle; for `bash` alone it fell from 37.9% to 35.0% of 140. The development set (600 sessions, 2,201 folds) showed 41.7% to 49.9% for identifiers and 37.4% to 42.2% for quoted lines.

v0.8.3 showed 41.0% of the evidence in 38.6% of the text, little better than choosing lines at random. Two habits caused most of that: many small excerpts spent the budget on markers, and every line containing a word such as `error` bypassed the budget, which in source code is a large share of the file.

This has a price. Of the distinct shell-output lines that contain an error word, v0.9.0 shows 69%, where v0.8.3 showed all of them. A sample of the hidden ones was source code that throws or handles errors and repeated log warnings. Lines that report a failure keep their bypass.

These are one person's sessions. The measure rewards rare identifiers, misses evidence the agent used in its own words, and does not show whether tasks went better.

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

### v0.9.0 replay (Dec 29–31)

The judge is disabled. The second run followed the first while sessions were still being written, so its input is 0.6% larger; compare shares rather than totals.

| Measure | v0.8.3 | v0.9.0 |
| --- | ---: | ---: |
| Sessions | 376 | 379 |
| Folds | 8,544 | 8,601 |
| Input characters | 74,492,393 | 74,947,314 |
| Output characters | 29,902,052 | 29,464,884 |
| Markers | 90,234 | 47,503 |
| Kept by quarter | 34.8 / 32.9 / 32.5 / 32.1% | 39.5 / 31.5 / 31.7 / 39.8% |
| Folds keeping under 5% of the first quarter | 111 | 410 |
| Folds keeping under 5% of the last quarter | 319 | 162 |
| Shell sections with no visible content | 154 of 1,273 | 128 of 1,287 |

Half as many markers means longer unbroken excerpts. More folds nearly hide the first quarter than before.

## Synthetic incident log

The [retention test](../bench/retention.ts) asks two questions about one development log. Local ranking keeps 8 of 8 answer lines visible since v0.9.0, because each is a one-off among routine records; earlier versions kept 6. A simulated synonym scorer also keeps 8 of 8. The test checks that every omitted range can be recovered exactly. Folds are about 7,450 characters, saving about 59% including markers and excluding recovery reads. An earlier live Clef 2 run kept 4/4 for each question at 72.4% character reduction; its two batches took 337 and 163 ms (estimated $0.00144 total).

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
