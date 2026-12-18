# Reproduce the checks without inference credentials

From the [tutorial checkout](first-result.md), with Bun 1.4.5 and SPOTLIGHT_ENTRY unset:

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun bench/compare.ts
OMP_BIN=./node_modules/.bin/omp bun smoke/host.ts
```

The smoke script starts OMP in an isolated directory. A loopback chat provider requests a sort of synthetic telemetry, then retrieves part of a gap. The script checks local startup, model-facing content, verbatim recovery and the original in session history. Set `SPOTLIGHT_ENTRY` to an absolute installed `index.ts` path to test a separate copy.

The [live probe](../bench/probe.ts) is separate. Loading it as an OMP extension with `SPOTLIGHT_PROBE_JUDGE` set to the configured native judge selector authorizes three provider batches at session start. Do not install this probe globally. It is not part of CI.
