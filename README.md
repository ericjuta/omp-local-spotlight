# OMP Local Spotlight

When a command prints hundreds of lines, your coding agent may need only the error and a few nearby lines. This plugin for [Oh My Pi (OMP)](https://github.com/can1357/oh-my-pi) sends the chat model selected excerpts and a tool to retrieve omitted lines. It leaves the original tool result in the transcript.

**Local by default** means this plugin makes no extra model requests. Your chat provider still receives the conversation. The optional `on` and `sample` modes send data to a judge and may cost money. No Stencil account is required.

**Syntax first.** Ask for a single top-level JavaScript or TypeScript function by name. If it fits, Spotlight keeps the complete declaration and skips paid ranking. Otherwise it uses the [existing selection policy](docs/reference.md#selection-and-output-limits).

**Before and after.** In the [first-result exercise](docs/first-result.md), the transcript kept a 34,080-character log. The chat model saw 7,955 characters, including markers like this one (ID shortened):

```text
0109 telemetry station=alpine temperature=18 humidity=58 status=normal
[spotlight_read id=… start=110 end=478]
0479 telemetry station=alpine temperature=19 humidity=68 status=normal
```

The marker covers lines 110–478. In this run the model requested just lines 110–112 by ID. A mode change or session reset clears those handles.

**With OptChat**, the chat model can see a shorter result while the compressor still receives the original. [See what the integration test checks](docs/optchat.md).

**With optional judge ranking**, the new selection kept 14 of 18 annotated lines visible on six coding questions, up from 7. It cut tool-result tokens by 65.3% instead of 67.4%. The [Clef 2 replay](docs/public-benchmark.md#puppeteer-cdp-validation) measures visible evidence, not coding accuracy or cost.

| I want to… | Start here |
| --- | --- |
| Recover omitted lines without a paid model | [First result](docs/first-result.md) |
| Install v0.4.0, migrate from a manual copy or remove it | [Install and manage](docs/install.md) |
| Check commands, eligibility, privacy or counters | [Reference](docs/reference.md) |
| Understand what happens with OptChat and prompt caching | [How the layers interact](docs/cache.md) |
| Compare selection methods | [Measurements and limits](docs/evidence.md) |
| Measure cache reads and judge overhead | [Local telemetry](docs/metrics.md) |
| Run the release checks | [Verification](docs/verify.md) |

[Changelog](CHANGELOG.md) · [Report a bug](https://github.com/ericjuta/omp-local-spotlight/issues) — omit private prompts, credentials and tool output. Public source, no open-source license granted.
