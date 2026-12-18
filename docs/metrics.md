# Measure cache reads and judge overhead

Telemetry is off by default. To enable it for this OS user, run:

```sh
mkdir -p ~/.config/omp-local-spotlight
printf 'local-v1\n' > ~/.config/omp-local-spotlight/telemetry
```

Use `/spotlight-local report` after an assistant turn. It groups today's UTC records by Nexus (`fireworks-nexus`) or other provider and Spotlight mode. It combines all sessions and projects for this user. `off` does not record. This switch does not enable judging or send metrics anywhere.

- `cacheReadPct` = 100 × cache reads / (fresh input + cache reads + cache writes), summed over complete prompts. Missing when no denominator exists. This is a token share, not a request hit rate. `incomplete` counts turns with missing or invalid prompt fields.
- `input`, `read`, `write`, `output` are reported token totals. `reads` counts recovery calls. `savedChars` is a folding counter, not billed savings.
- `reportedUsd` sums reported assistant costs; `costUsd` sums available judge costs. Missing numbers contribute zero. Neither is an invoice. Separate compressor calls may be absent.

Compare matched workloads, routes and first versus continuation requests separately before attributing any change to folding. These aggregates alone cannot do that. Sample mode mixes strategies within requests. A judge assignment can fall back to structural selection.

Daily JSONL files under `~/.config/omp-local-spotlight/metrics/` contain numeric counts (including arm deltas), schema version, mode and a Nexus flag. No prompts, paths, IDs, model names or result text. Activity volume is still private. Files stop growing around 8 MiB per UTC day and remain until deleted. Recording is best effort at assistant turn end: switching modes, exiting early or disk errors can lose data.

To stop, remove `~/.config/omp-local-spotlight/telemetry`. Delete the dated JSONL files separately to erase history.

Use `/spotlight-local week` to see today and the previous six UTC dates separately. Missing days are not zero-usage observations. The current day is partial.

From v0.3.2, `prefixReuses` counts previously decided tool results encountered again (including unchanged controls). `joined` counts waits for a concurrent decision. Neither indicates a provider cache hit. Older records lack these counters. The report also shows nonzero totals by sampling arm, such as `judge_results` and `judge_reads`. Judge assignments include fallbacks. One request can mix arms, so do not allocate its cost or cache reads to one arm.
