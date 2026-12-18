# Check what OptChat compresses

Use Bash, Bun 1.4.5, OMP 19.8.2 on PATH and OptChat v0.19.0 installed globally. From this checkout run:

```sh
SPOTLIGHT_ENTRY="$PWD/index.ts" bash smoke/optchat/run
```

Set `OPTCHAT_ENTRY` to OptChat's absolute `src/index.ts` if it is not in the default global plugin directory. The script creates disposable homes and stores, runs two conversations against a loopback provider per mode and deletes the request captures. It uses synthetic results and fixed summaries, not live inference.

Look for four `full compressor input OK` lines per mode. In this fixture the chat model saw 111 station records with local folding and 422 with Spotlight off. OptChat's compressor received the same complete 34,086-byte source in both modes. The check reconstructs the pages and compares the source exactly. It also checks six local telemetry rows versus none in off mode.

Folding reduced chat input here, not compressor input. Keep the original available to compression: a summary based on folded excerpts could lose evidence after the session's recovery handles expire. This test does not measure real summary quality, cache reads or cost.

## Should the compressor see folded pages?

Run `bun bench/compressor.ts` with OptChat 0.19.0 installed globally. For a separate checkout, set `OPTCHAT_ENTRY` to its `src/index.ts`. The offline benchmark uses OptChat paging and reduction with fixed replies, not a real summary model.

On three coding fixtures, folding first reduced compressor input from 83,601 to 16,617 bytes and calls from nine to three. It preserved four diagnostic lines but omitted three source facts and two call sites. Recovery worked in the original session, but a later summary cannot depend on those handles. Keep the original pages. These are input sizes, not billed tokens or summary quality.
