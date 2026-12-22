# What the measurements show

[Replay your own recorded sessions offline](verify.md#replay-your-own-sessions) with `bun bench/replay.ts` to see what stays visible after folding.

## Evidence visible before recovery

On [six Puppeteer CDP questions](public-benchmark.md#puppeteer-cdp-validation), the shipped judge-ranked policy kept 17 of 18 annotated lines visible, up from 7 with the v0.3.2 selector. Five questions had all three lines visible, up from one. The reduction in tool-result tokens rose from 67.41% to 67.47%. This result does not describe structural local mode.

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

## Synthetic incident log

The [retention test](../bench/retention.ts) asks two questions about one development log. Structural folding kept 0 of 8 answer lines visible. A simulated synonym scorer kept 8 of 8. The test checks that every omitted range can be recovered exactly. Folds were 5,002–5,063 characters, saving 72.2–72.6% including markers and excluding recovery reads. An earlier live Clef 2 run kept 4/4 for each question at 72.4% character reduction; its two batches took 337 and 163 ms (estimated $0.00144 total).

## Synthetic result sizes

This [fixture replay](../bench/compare.ts) uses the original selector without ranked reservations. It is not a replay of the current judge policy.

The table shows OMP tokenizer counts for the **rendered tool result only**. All three fixtures contain one diagnostic and one relevant record. All methods kept both. The unmodified input represents vanilla output, not a complete vanilla session.

| Synthetic output | Original | Native score-free | Local | Clef 2 replay | Live batch latency |
| --- | ---: | ---: | ---: | ---: | ---: |
| TypeScript | 6,834 | 141 | 1,164 | 1,011 | 235 ms |
| Worker log | 5,393 | 197 | 1,719 | 1,690 | 234 ms |
| JSON | 8,996 | 181 | 1,341 | 1,407 | 310 ms |

**Native score-free produced the shortest outputs.** The extension kept more surrounding material. Clef changed selection, but these three fixtures do not establish a quality improvement over local rules. We did not measure end-to-end task success, Nexus usage, cache hit rates or real billing.

The comparison calls OMP 19.8.2's native `shapeResult` with score-free rules and a synthetic spill URL. The extension processes the same strings with a fixed example UUID. These are shaping functions, not the hook's eligibility filter. The separate live probe sent only synthetic samples through the configured Cloudflare Clef 2 role. It did not forward real shell output. [Saved scores](../bench/measured.ts) let CI replay the selection without network inference. Three batches cost an estimated $0.003564 combined.

## What about OptChat?

In the [OptChat loopback test](optchat.md), the foreground request got shorter, but the compressor still received the same 34,086-byte input. In a separate simulation, folding pages before compression lost five of nine evidence lines. The [cache explanation](cache.md) describes why shorter inputs alone do not establish savings. [Verification](verify.md) lists the offline checks.

## Cross-file routing regression

The regression covers five seeded cases. Each case starts with a trace ID.
The test checks the trace and customer in a log, the customer, pool and stale host in
TypeScript, then the pool and primary host in JSON. It adds one tool result at a time
and checks that earlier excerpts stay unchanged.

A scripted loopback check streams the three files with `sed`, checks the original
text in history, and uses `spotlight_read` to recover an earlier telemetry gap after
all three folds. The host can shorten other commands before this extension sees
their output. [Verify a release](verify.md#cross-file-routing-regression) describes
how to run both checks.

Local mode seeds this heuristic with up to 16 identifiers from the user request
(7–64 characters, starting with a letter or underscore and containing a digit).
It follows identifiers on matching visible lines, one hop per eligible folded result,
up to 32 identifiers in the same user turn. A match raises line priority within the
existing budget. It does not guarantee retention. These are development fixtures,
not blind trials or measurements of model accuracy, latency or cost.

### Multi-file repair pilots (2026-12-19)

Each mode returned the exact requested replacement values on 5/5 tasks in each
pilot. We graded values, not applied patches. Local used the fewest total tokens
on the routing development cases, but native used the fewest on the new dependency
cases. Local retained the full chain on both sets. That did not eliminate searches.

| Task | View | Chain visible / 5 | Greps | Input | Cache reads | Output | Total tokens | Median seconds |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Routing | Vanilla | 5 | 11 | 86,115 | 126,778 | 1,117 | 214,010 | 5.45 |
| Routing | Native | 0 | 22 | 20,135 | 87,301 | 2,280 | 109,716 | 9.43 |
| Routing | Local | 5 | 9 | 24,521 | 43,553 | 1,132 | 69,206 | 5.79 |
| Dependencies | Vanilla | 5 | 10 | 63,920 | 87,675 | 1,245 | 152,840 | 5.45 |
| Dependencies | Native | 1 | 10 | 21,275 | 34,995 | 1,134 | 57,404 | 5.22 |
| Dependencies | Local | 5 | 9 | 33,589 | 57,388 | 1,132 | 92,109 | 5.57 |

The fixtures are synthetic CSV, lockfile and INI originals, with views and
grading keys as JSON. No model runs. The task joins a failed job to a library,
its pinned revision and its approved stable revision. We generated these cases
after fixing the selector, without tuning it on them.
[Verify a release](verify.md#dependency-repair-fixtures) gives the command.

For each task we rotated mode order and sent only the intent and pre-shaped view
to OMP `codex-lb/gpt-5.6-sol` with low reasoning and grep on the originals.
Native means scoreFree, not Whiskers. Local replayed cumulative original results
within one turn. Input excludes cache reads. Totals include all continuation calls.
These small synthetic samples do not measure billing, OptChat compression or
live extension recovery. The separate loopback tests exercise `spotlight_read`.

### Compact linked excerpts (offline replay)

Local mode caps the ordinary excerpt budget at 1,200 characters when exactly one fragment matches a tracked identifier, that fragment and its successor are each at most 256 characters, and there are no protected diagnostics. The usual smaller percentage limit still applies. A unique match is a heuristic, not proof of relevance.

Replaying the five routing and five dependency histories against the previous local pilot views gave these OMP token counts for the joined file names and rendered excerpts only:

| Cases | Previous | Compact | Complete chains |
| --- | ---: | ---: | ---: |
| Routing | 21,189 | 7,303 | 5/5 |
| Dependency repair | 30,950 | 24,014 | 5/5 |

Every build CSV row says `failed`, so diagnostic protection keeps that file intact. Both sets are now development fixtures. These counts exclude prompts, recovery, cache reads and responses. They do not establish a live token advantage over native Spotlight.

### Repeated status rows (offline, after v0.5.0)

In local mode, a unique linked row can use the compact budget in a table
of at least 32 short, unquoted, equal-width records ending in `,failed`.
Other fields must be simple tokens without a recognized diagnostic. Mixed
statuses, ambiguous links and free-form logs keep the usual policy.
Omitted rows remain recoverable with `spotlight_read`.

On the five dependency fixtures, counting joined Local views with the OMP
shape tokenizer gave 23,996 tokens for the saved v0.5.0 trial inputs and
7,808 for this replay. All five evidence chains remained visible. Marker IDs
can affect counts. These are excerpt counts, not live task or billing savings.

### v0.6.0 dependency replay

We reran the same five synthetic repairs with OMP `codex-lb/gpt-5.6-sol`,
rotating mode order. The model received pre-shaped views and could grep the
originals. This is a regression check, not a fresh holdout or a live test of
`spotlight_read`, OptChat compression or billing.

| Mode | Correct | Input | Cache reads | Output | Total | Greps | Median time |
|---|---:|---:|---:|---:|---:|---:|---:|
| Vanilla | 5/5 | 69,085 | 82,556 | 1,190 | 152,831 | 10 | 5.58 s |
| Native scoreFree (no judge) | 5/5 | 16,154 | 40,111 | 1,182 | 57,447 | 10 | 5.46 s |
| Local | 5/5 | 10,526 | 34,252 | 1,224 | 46,002 | 9 | 5.82 s |

Local retained all five evidence chains and used fewer total tokens in every
pair, but its median time was higher than either control.
