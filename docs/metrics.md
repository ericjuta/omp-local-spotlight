# What the telemetry counters mean

See [telemetry.md](telemetry.md) for enabling, viewing and stopping telemetry.

- `cacheReadPct` = 100 × cache reads / (fresh input + cache reads + cache writes), summed over complete prompts. Missing when no denominator exists. This is a token share, not a request hit rate. `incomplete` counts turns with missing or invalid prompt fields.
- `input`, `read`, `write`, `output` are reported token totals. `reads` counts recovery calls. `savedChars` is a folding counter, not billed savings.
- `reportedUsd` sums reported assistant costs; `costUsd` sums available judge costs. Missing numbers contribute zero. Neither is an invoice. Separate compressor calls may be absent.

Compare matched workloads, routes and first versus continuation requests separately before attributing any change to folding. These aggregates alone cannot do that. Sample mode mixes strategies within requests. A judge assignment can fall back to structural selection.

Daily JSONL files under `~/.config/omp-local-spotlight/metrics/` contain numeric counts (including arm deltas), schema version, mode and a Nexus flag. No prompts, paths, IDs, model names or result text. Activity volume is still private. Files stop growing around 8 MiB per UTC day and remain until deleted. Recording is best effort at assistant turn end: switching modes, exiting early or disk errors can lose data.

From v0.3.2, `prefixReuses` counts previously decided tool results encountered again (including unchanged controls). `joined` counts waits for a concurrent decision. Neither indicates a provider cache hit. Older records lack these counters. The report also shows nonzero totals by sampling arm, such as `judge_results` and `judge_reads`. Judge assignments include fallbacks. One request can mix arms, so do not allocate its cost or cache reads to one arm.
