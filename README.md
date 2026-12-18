# OMP Local Spotlight

When a command prints hundreds of lines, your coding agent may need only the error and a few nearby lines. This plugin for [Oh My Pi (OMP)](https://github.com/can1357/oh-my-pi) sends the chat model selected excerpts and a tool to retrieve omitted lines. It leaves the original tool result in the transcript.

**Local by default** means this plugin makes no extra model requests. Your chat provider still receives the conversation. The optional `on` and `sample` modes send data to a judge and may cost money. No Stencil account is required.

| I want to… | Start here |
| --- | --- |
| See a result disappear and come back without a paid model | [First result](docs/first-result.md) |
| Install v0.3.2, migrate from a manual copy or remove it | [Install and manage](docs/install.md) |
| Check commands, eligibility, privacy or counters | [Reference](docs/reference.md) |
| Understand what happens with OptChat and prompt caching | [How the layers interact](docs/cache.md) |
| Compare selection methods | [Measurements and limits](docs/evidence.md) |
| Run the release checks | [Verification](docs/verify.md) |

[Changelog](CHANGELOG.md) · [Report a bug](https://github.com/ericjuta/omp-local-spotlight/issues) — omit private prompts, credentials and tool output. Public source, no open-source license granted.

[Measure provider cache reads and judge overhead](docs/metrics.md) with optional local counters.
