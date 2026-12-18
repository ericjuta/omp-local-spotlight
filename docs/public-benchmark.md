# Public source benchmark

Native scoreFree returned the fewest tokens. Recorded Clef 2 scores retained 15/30 annotated lines (50%) while saving 66.31% of tokens. All three lines survived on only 3/10 tasks. This measures the first view of source code, not whether an agent can fix a bug.

## Reproduce

Use Bun 1.4.5 and the repository's frozen `bun.lock`. Provision `node_modules` with `bun install --frozen-lockfile` before disconnecting (installation may require network access). From the checkout, run either command offline:

```sh
bun bench/public.ts
bun bench/public.ts --json > public-results.json
```

The [runner](../bench/public.ts) uses no credentials, provider, shell subprocess or model downloads. It reads seven complete public npm files as data from `ws` 8.23.3, `yaml` 2.9.1 and `wrap-ansi` 9.0.2. It verifies SHA-256 hashes and checks that each annotated line occurs exactly once in its input. If a dependency changes, review the source and line labels before updating the hashes. JSON includes gold, sampled and retained line numbers and raw timing samples in milliseconds. `sampled` always describes the local candidate set, not native selection.

## Measured results

Linux x86-64, Bun 1.4.5, OMP 19.8.2. Two runs agreed on all per-task token counts and line selections. Times below are from the first run.

| Method | Output tokens | Tokens saved | Lines retained | All 3 lines | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unmodified | 38,255 | 0% | 30/30 | 10/10 | — | — |
| Native scoreFree | 7,705 | 79.86% | 6/30 (20%) | 1/10 | 1.220 | 3.323 |
| Local structural | 13,322 | 65.18% | 7/30 (23.33%) | 1/10 | 0.514 | 1.221 |
| Local + BM25 proxy | 12,904 | 66.27% | 13/30 (43.33%) | 2/10 | 0.676 | 1.402 |
| Local + Clef 2 replay | 12,890 | 66.31% | 15/30 (50%) | 3/10 | — | — |

Each cell below shows **lines retained out of three / output tokens**. The prompts are hand-written maintenance questions about real implementations, not upstream issue reports or a random sample. Each question counts separately, including repeated files.

| Task | Input tokens | Native | Structural | BM25 | Clef 2 replay |
| --- | ---: | ---: | ---: | ---: | ---: |
| ws fragment payload limits | 4,952 | 0 / 1163 | 3 / 1776 | 1 / 1751 | 1 / 1,747 |
| ws incoming mask handling | 4,952 | 1 / 1163 | 0 / 1774 | 1 / 1546 | 1 / 1,533 |
| ws compression threshold | 4,447 | 0 / 1078 | 0 / 1576 | 3 / 1499 | 3 / 1,437 |
| ws redirect headers | 10,023 | 0 / 687 | 0 / 2753 | 0 / 2753 | 0 / 2,764 |
| ws inflate limit | 3,892 | 1 / 788 | 1 / 1511 | 1 / 1510 | 1 / 1,528 |
| YAML block style | 3,189 | 3 / 938 | 1 / 1267 | 3 / 1170 | 3 / 1,180 |
| YAML keep chomping | 1,768 | 1 / 568 | 0 / 756 | 0 / 762 | 0 / 757 |
| YAML folded indentation | 1,768 | 0 / 568 | 0 / 756 | 0 / 735 | 1 / 756 |
| ANSI hard wrapping | 1,632 | 0 / 376 | 0 / 563 | 2 / 610 | 3 / 596 |
| ANSI hyperlink continuation | 1,632 | 0 / 376 | 2 / 590 | 2 / 568 | 2 / 592 |

## What the numbers mean

- Each method receives the same raw source text (native `cat` fixture; direct planner comparison, not a shell upload through the extension) and intent with fresh state. Native runs `shapeResult` with `scoreFree: true`, a stub spill URL and an assertion that no scoring callback ran. Local runs `plan().render()` with a fixed UUID, with or without scores. The methods use their own budgets, **not equal token limits**. Token savings use summed OMP `countTokens` counts, including visible markers but excluding prompts and follow-up reads.
- The offline judge is a lexical proxy, **not Clef 2**. It splits camel case, scores the same sampled windows with BM25 and scales each batch by its maximum. It sees no labels. A separate fourth arm replays Clef 2 scores bound to each intent and candidate list by SHA-256. Ten live public-source batches took 188–322 ms each (median 215 ms), estimated $0.00871 total. Replay timings exclude inference. These timings cannot predict inference cost or latency.
- Only 21/30 labeled lines reached a candidate window. No redirect anchors reached the judge. A line outside the sample can still survive by structural priority. Conversely, both YAML scalar tasks had full candidate coverage but BM25 kept none of their labels. On payload limits BM25 displaced two useful lines. Scoring can hurt as well as help.
- Recall requires exact complete source lines, including indentation. It can miss equivalent evidence or reformatted snippets and gives credit for isolated lines without context. The small JavaScript-only sample and manually chosen anchors do not measure precision, recovery, session behavior or end-to-end correctness.
- Each task rotates method order across three warm-up rounds and 30 measured rounds. The runner checks output stability on every round. Nearest-rank percentiles pool 300 wall-clock measurements per method. They include shaping and local scoring, not file loading, token counting, verification, real spill I/O or host hooks. Machine load, JIT and GC affect timings; CI does not enforce speed thresholds.

### Query-window experiment (offline only)

`bun bench/public.ts` also runs `cluster`: reserve up to six of twelve windows for distinctive query terms, then fill from the original geographic bands. Diagnostic lines retain their mandatory rendering priority. The installed selector is unchanged. Both comparisons below use the same BM25 scorer, not Clef.

| Selector | Lines offered | Lines visible | All three visible | Tokens saved |
|---|---:|---:|---:|---:|
| Original | 21/30 | 13/30 | 2/10 | 66.27% |
| Query windows | 30/30 | 15/30 | 3/10 | 66.20% |

The selector was developed on these tasks. Coverage is a regression check, not held-out performance. Existing Clef scores apply only to the original windows. Test new tasks and obtain fresh scores before rollout.

### Query windows: first held-out run

Run `bun bench/heldout-report.ts` offline. Six new questions use three pinned Puppeteer API files, with three unique implementation lines per question. Only the question and candidate windows went to Clef 2. Twelve batches took 157–421 ms each (estimated $0.01016 total). Replay verifies prompt and window hashes. Arm 0 is released selection, arm 1 experimental.

- Sampled: 6/18 → 15/18. Visible after rendering: 6/18 → 6/18. Complete sets: 2/6 → 2/6. Output tokens: 12,192 → 12,135 of 66,080.
- All nine newly sampled lines fell in windows ranked first or second, but none survived rendering. Do not promote on candidate coverage alone. Investigate the final line and marker budget without removing diagnostic guarantees.
- This small correlated sample measures evidence visibility, not answer quality. Treat it as development data from now on.

### Renderer follow-up (experimental branch only)

Run `bun bench/heldout-report.ts` to replay the same hash-bound Clef batches.
These six questions informed the fix and are no longer independent validation.
The selector alone retained 6/18. Prioritizing two windows scoring at least 0.5
below mandatory diagnostics but above ordinary excerpts retained 9/18 (3/6
complete, 81.92% tokens saved). Reservations can cross the gap-count limit,
not the remaining character budget. Diagnostics alone can exceed that budget.
Placing those windows first retained 15/18 (5/6, 81.16%), but mandatory
lines then expanded the longest result from 8,103 to 9,690 characters.
On the ten development questions `bun bench/public.ts` compares baseline BM25
13/30 with query selection plus diagnostic-first reservation 17/30 (4/10
complete, 66.13% saved). The cluster row now includes reservation. This is
not a live Clef result or a task-success measurement. Neither change is enabled
in the extension. Validate on new sources before promotion.

### v0.3.3 rollout

Judge-eligible results use query windows. With valid scores, reserve the two highest windows scoring at least 0.5. If the fold exceeds the usual target by more than 1,800 characters, retry with diagnostics first and strict reservations. Mandatory diagnostics and unchanged originals remain exempt. Local-only results do not use this policy.

`bun bench/cdp-report.ts` replays 12 recorded Clef 2 rankings on six new Puppeteer CDP questions (three different source files from the prior API evaluation). Baseline vs bounded: 7/18 vs 14/18 lines, 1/6 vs 4/6 complete sets, 67.41% vs 65.29% tokens saved. Strict also kept 14/18 here; bounded kept more on the earlier API set. This is evidence retention, not coding accuracy or cache savings.
