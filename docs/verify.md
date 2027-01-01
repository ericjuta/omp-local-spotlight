# Verify a release

## Run the CI checks without inference credentials

From the [tutorial checkout](first-result.md), use Bun 1.4.5. Installation may need network access. The benchmarks use local rules or recorded scores.

```sh
unset SPOTLIGHT_ENTRY
bun install --frozen-lockfile
bun run typecheck
bun test
bun bench/compare.ts
bun bench/retention.ts
bun bench/public.ts
bun bench/heldout-report.ts
bun bench/cdp-report.ts
bun bench/ratchet.ts --against origin/main
OMP_BIN=./node_modules/.bin/omp bun smoke/host.ts
```

`bun bench/ratchet.ts` is the [task-level ratchet](ratchet.md): it fails when the shipped local selector stops showing a fact that an answer needs, when a task costs more tokens, or when a pinned task was removed or changed, against the numbers pinned in `bench/ratchet-baseline.json`. CI also passes `--against origin/main` so the pin on `main` applies to a branch. Re-pin deliberately with `--update --against origin/main`, which records what the re-pin accepts.

Check that the smoke run ends with `"ok":true`. It starts OMP with a disposable home and a loopback chat provider, checks default `on` startup, then switches to `local`. It verifies folding, recovery and unchanged transcript text. The fixture uses shell output, so it does not prove a live judge call. Set `SPOTLIGHT_ENTRY` to an installed `index.ts` by absolute path to test another copy.

Compare the output with the [public coding results](public-benchmark.md) and [synthetic fixtures](evidence.md). For per-task line numbers and timing samples, run `bun bench/public.ts --json`. In the two Puppeteer reports, `arm: 0` means the original selector. The shipped judge policy uses `arm: 1` with `reserve: "overflow"`.

## Replay your own sessions

`bun bench/replay.ts` replays local folding over recorded OMP sessions from the last 7 days. Pass `--sessions DIR` or `--since YYYY-MM-DD` to change the input. It is offline: the judge always fails, so no text leaves the machine. It prints totals only, never session text, paths, IDs or commands. CI does not run it because CI has no recorded sessions. It measures what stays visible after folding, not whether agents do better work.

`bun bench/use.ts --against OTHER_CHECKOUT` compares two versions on what the agent [went on to use](evidence.md#what-the-agent-went-on-to-use). It reads only messages from before `--until` (2026-12-18, when folding was switched on here), so choose a date before you installed the plugin. Tune with `--split dev` and confirm once with `--split holdout`. It is offline and prints totals only.

[Run the optional OptChat integration and compressor checks](optchat-check.md).

## Optional: send synthetic examples to a live judge

**These probes send data and can incur charges.** They are not part of CI. Never install either probe globally.

- For two incident-log questions, set `SPOTLIGHT_RETENTION=clef-2` and run `omp --no-session --no-optchat --mode rpc -e "$PWD/bench/clef.ts"` with that variable exported. Expect `CLEF_RESULTS` on stderr when both batches succeed. Exit the process after the result.
- For three synthetic fixtures, loading [bench/probe.ts](../bench/probe.ts) as an OMP extension with `SPOTLIGHT_PROBE_JUDGE` set to the configured judge selector authorizes three batches at startup.
