# Public source benchmark

The question is how much evidence a model sees **before** it asks for more lines. Each task pairs a question with a full source file and three annotated lines. A complete set means all three lines were visible, not that the model answered correctly. [Verification](verify.md) lists the offline replay commands.

## Puppeteer CDP validation

The [CDP replay](../bench/cdp-report.ts) compares four policies on six questions about network requests, frames and execution contexts. These three source files were not in the earlier Puppeteer API set. Each policy started with 33,686 tool-result tokens across the six questions.

| Policy | Lines offered to judge | Lines visible | Complete sets | Rendered tool-result tokens | Tokens saved |
| --- | ---: | ---: | ---: | ---: | ---: |
| v0.3.2 baseline | 4/18 | 7/18 | 1/6 | 10,978 | 67.41% |
| Query windows alone | 18/18 | 8/18 | 2/6 | 10,938 | 67.53% |
| Query windows, diagnostics first | 18/18 | 14/18 | 4/6 | 11,460 | 65.98% |
| **v0.3.3 onward: bounded reservation** | **18/18** | **14/18** | **4/6** | **11,693** | **65.29%** |

The shipped [judge policy](reference.md#selection-and-output-limits) kept seven more evidence lines than the baseline at a cost of 715 additional tool-result tokens in the chat input. The strict variant kept the same number of lines with fewer tokens here. Bounded reservation kept more evidence on the earlier API set. Local-only folding uses neither reservation.

The replay uses 12 recorded Clef 2 batches, one per selector and question. It checks the SHA-256 of each question and candidate list before applying scores. The three query-window rows share scores. Structural priorities can retain lines never sent to the judge. This is a small test of selection, not a comparison of agent success, cache reuse or bills.

## Puppeteer API development set

The [API replay](../bench/heldout-report.ts) uses six questions that informed the renderer design. They are no longer independent validation. Twelve Clef 2 batches took 157–421 ms each (estimated $0.01016 total). The original inputs totaled 66,080 tokens.

| Policy | Lines offered to judge | Lines visible | Complete sets | Rendered tool-result tokens | Tokens saved |
| --- | ---: | ---: | ---: | ---: | ---: |
| v0.3.2 baseline | 6/18 | 6/18 | 2/6 | 12,192 | 81.55% |
| Query windows alone | 15/18 | 6/18 | 2/6 | 12,135 | 81.64% |
| Query windows, diagnostics first | 15/18 | 9/18 | 3/6 | 11,950 | 81.92% |
| Bounded reservation | 15/18 | 15/18 | 5/6 | 12,451 | 81.16% |

All nine newly sampled lines landed in windows ranked first or second, but none survived the original rendering step. Reserving space for those windows increased the longest result from 8,103 to 9,690 UTF-16 code units.

## Earlier ten-question comparison

The [development benchmark](../bench/public.ts) reads seven files from `ws` 8.23.3, `yaml` 2.9.1 and `wrap-ansi` 9.0.2 as data. It checks source hashes and requires each annotated line to occur exactly once. Native score-free shaping produced the fewest tokens.

Linux x86-64, Bun 1.4.5, OMP 19.8.2. Two runs agreed on all per-task token counts and line selections. Times are historical measurements, not speed targets. The Clef 2 column uses the earlier selector, not the policy shipped in v0.3.3.

| Method | Rendered tool-result tokens | Tokens saved | Lines retained | All 3 lines | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unmodified | 38,255 | 0% | 30/30 | 10/10 | — | — |
| Native scoreFree | 7,705 | 79.86% | 6/30 (20%) | 1/10 | 1.220 | 3.323 |
| Local structural | 13,322 | 65.18% | 7/30 (23.33%) | 1/10 | 0.514 | 1.221 |
| Local + BM25 proxy | 12,904 | 66.27% | 13/30 (43.33%) | 2/10 | 0.676 | 1.402 |
| Local + Clef 2 replay | 12,890 | 66.31% | 15/30 (50%) | 3/10 | — | — |

Each cell below shows **lines retained out of three / rendered tool-result tokens**. The prompts are hand-written maintenance questions about real implementations, not upstream issue reports or a random sample. Each question counts separately, including repeated files.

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
- The offline judge is a lexical proxy, **not Clef 2**. It splits camel case, scores the same sampled windows with BM25 and scales each batch by its maximum. It sees no labels. A separate arm replays Clef 2 scores bound to each intent and candidate list by SHA-256. Ten live public-source batches took 188–322 ms each (median 215 ms), estimated $0.00871 total. Replay timings exclude inference. These timings cannot predict inference cost or latency.
- With the original selector, only 21/30 labeled lines reached a candidate window. No redirect anchors reached the judge. A line outside the sample can still survive by structural priority. Conversely, both YAML scalar tasks had full candidate coverage but BM25 kept none of their labels. On payload limits BM25 displaced two useful lines. Scoring can hurt as well as help.
- Recall requires exact complete source lines, including indentation. It can miss equivalent evidence or reformatted snippets and gives credit for isolated lines without context. The small JavaScript-only sample and manually chosen anchors do not measure precision, recovery, session behavior or end-to-end correctness.
- Each task rotates method order across three warm-up rounds and 30 measured rounds. The runner checks output stability on every round. Nearest-rank percentiles pool 300 wall-clock measurements per method. They include shaping and local scoring, not file loading, token counting, verification, real spill I/O or host hooks. Machine load, JIT and GC affect timings; CI does not enforce speed thresholds.

### Query windows with a simulated judge

The runner also reports `cluster`, which combines query windows with **diagnostics-first** reservations. With the same BM25 proxy, candidate coverage rose from 21/30 to 30/30, visible lines from 13/30 to 17/30, and complete sets from 2/10 to 4/10. Token savings fell from 66.27% to 66.13%. This is a development check, not a Clef 2 result. The recorded Clef 2 scores above apply only to the original candidate lists.
