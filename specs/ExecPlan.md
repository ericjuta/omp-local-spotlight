# Recoverable Spotlight for OMP

[Wayfinder #1](https://github.com/ericjuta/omp-local-spotlight/issues/1) · Historical plan for the private v0.1.0 release. For current defaults, see the [command reference](../docs/reference.md).

## Destination

Install a global extension that lets a user keep their chat provider, use their configured judge for relevance, and recover verbatim tool text. Installation starts in local shadow mode. Do not modify OMP, impersonate Stencil or overwrite a transcript.

## Milestones

1. [Judge #2](https://github.com/ericjuta/omp-local-spotlight/issues/2): resolve the configured judge, score a bounded batch and test refusal/failure. Demonstrate the installed runtime with synthetic input, not private tools.
2. [Shaping #3](https://github.com/ericjuta/omp-local-spotlight/issues/3): deterministic code, log, JSON and repeated-line cuts. Verify that retained lines are verbatim and diagnostics survive.
3. [Session #4](https://github.com/ericjuta/omp-local-spotlight/issues/4) depends on both. Test session isolation, stable replay, opt-in scoring, protected reads, fallback, recovery and estimates. Test the model-facing boundary on a real OMP process.
4. [Release #5](https://github.com/ericjuta/omp-local-spotlight/issues/5) follows integration. Compare vanilla, native score-free and extension outputs on common fixtures. Check CI on the candidate. Publish the signed Git tag and private release, verify the global installation, then close the map with evidence.

## Decision log

- The user delegated the full release. Keep ranking an explicit session choice. Cloudflare is external, even when orchestration runs locally. No new subscription, account or provider setting.
- Target OMP 19.8.2. The [context runner](https://github.com/can1357/oh-my-pi/blob/v19.8.2/packages/coding-agent/src/extensibility/extensions/runner.ts) permits a replacement array. Do not mutate inputs: the host can fall back to a shallow clone. Use the injected schema builder for a read-only recovery tool.
- Keep the original text available in memory, never write user output to a new log. Use aggregate counters. Distinguish projected cuts from applied cuts and measured scores from a simulated ranking.
- Limit assessment to text the hook receives. A previous tool truncation or another extension's rewrite is not reversible here. No change to native find, judge or Spotlight settings.
- Review: never submit a shell result or an unpaired tool result to the judge. Repeating a mode command must preserve recovery. Limit shadow work between messages and skip replays. The retention comparison uses recorded synthetic Clef scores, not a simulated judge.
- [Actions run](https://github.com/ericjuta/omp-local-spotlight/actions/runs/50270032642) was refused before execution for billing. The owner approved running the same install, typecheck, full suite, benchmark and host smoke locally as the v0.1.0 release gate. No billing changes.

## Risks and evidence

Host authentication, tool availability and request latency are integration risks. Any missing capability must leave the original or a recoverable structural cut. Compare fixtures for size and retention, not just size. Do not infer real savings from synthetic output. GitHub Issues hold the verification record for each milestone.
