# OMP Local Spotlight

Local Spotlight is a plugin for [Oh My Pi (OMP)](https://github.com/can1357/oh-my-pi) that keeps long tool results from filling the chat model’s context. It ranks lines on your machine by what the call was looking for, and can also ask your configured OMP judge to rank eligible excerpts. The agent can still read the lines it needs later.

OMP’s [built-in Spotlight](https://github.com/can1357/oh-my-pi/tree/main/packages/coding-agent/src/spotlight) uses Stencil’s [Whiskers](https://github.com/can1357/oh-my-pi/blob/main/packages/catalog/src/compat/rules/runtime/behavior.kdl) model to rank results. This plugin is an independent alternative. It uses the structure of the output and the words of the request to select lines without a Stencil account or a second model. It does not run Whiskers locally.

For example, after a long test run, the chat model might see the failure and a few nearby lines. If the agent needs an earlier warning, it can request those lines with `spotlight_read`. The original result stays in the transcript.

**Local refers to excerpt selection.** Your chat provider still receives the conversation. A new installation starts in `on`, which sends eligible excerpts and intent to your configured OMP judge for ranking. Charges may apply. Set `local` mode persistently to avoid judge requests.

**Syntax first.** Ask for a single top-level JavaScript or TypeScript function by name. If it fits, Spotlight keeps the complete declaration and skips paid ranking. Otherwise it uses the [existing selection policy](docs/reference.md#selection-and-output-limits).

**Before and after.** In the [first-result exercise](docs/first-result.md), the transcript kept a 34,094-character log. The chat model saw 12,138 characters, including markers like this one (ID shortened):

```text
0020 telemetry station=alpine temperature=19 humidity=59 status=normal
[spotlight_read id=… start=21 end=33 of 480 lines]
0034 telemetry station=alpine temperature=24 humidity=43 status=normal
```

The marker covers lines 21–33 and states that the result has 480 lines. In this run the model requested just lines 21–23 by ID. A mode change or session reset clears those handles.

**With OptChat**, the chat model can see a shorter result while the compressor still receives the original. [See what the integration test checks](docs/optchat-check.md) and [why the original stays available to compression](docs/optchat.md).

**With optional judge ranking**, the shipped policy kept all 18 annotated lines visible on six coding questions (all six sets complete), up from 7 with the v0.3.2 selector. It cut tool-result tokens by 56.93%, against 67.41% for that v0.3.2 baseline, because v0.8.0 keeps a larger share of each result. The [Clef 2 replay](docs/public-benchmark.md#puppeteer-cdp-validation) measures visible evidence, not coding accuracy or cost.

| I want to… | Start here |
| --- | --- |
| Recover omitted lines without a paid model | [First result](docs/first-result.md) |
| Install v0.10.1, migrate from a manual copy or remove it | [Install and manage](docs/install.md) |
| Check commands, eligibility, privacy or counters | [Reference](docs/reference.md) |
| Understand what happens with OptChat and prompt caching | [How the layers interact](docs/cache.md) |
| Compare selection methods | [Measurements and limits](docs/evidence.md) |
| Check a ranking change against the task-level ratchet | [The ratchet](docs/ratchet.md) |
| Measure cache reads and judge overhead | [Local telemetry](docs/telemetry.md) |
| Understand the telemetry counters and limits | [Telemetry counters](docs/metrics.md) |
| Run the release checks | [Verification](docs/verify.md) |

[Changelog](CHANGELOG.md) · [Report a bug](https://github.com/ericjuta/omp-local-spotlight/issues) — omit private prompts, credentials and tool output. Public source, no open-source license granted.
