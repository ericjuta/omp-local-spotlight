# How Spotlight and OptChat affect the prompt

A tool result can have two representations. The transcript might contain a complete build log. The chat request might contain only the error, selected lines and a marker for the missing range. The marker refers to memory in this session, not a permanent archive.

## Two different decisions

Spotlight chooses lines from individual tool results before the chat request. OptChat manages conversation memory across turns. A shorter result in the chat request does not prove that OptChat's compressor saw less text. The compressor can have its own input and model costs. Neither plugin needs the other.

Folding reduced chat input here, not compressor input. The loopback check does not measure real summary quality, cache reads or cost. [optchat-check.md](optchat-check.md) shows how to run the loopback and compressor checks.

## Why a shorter prompt can cost more

A provider may reuse an identical beginning of a previous request. Changing an early tool definition or excerpt can make the rest ineligible for reuse. For example, switching from shadow to local adds the recovery tool. Keeping local active from the start avoids that particular mid-session change.

Spotlight reuses decisions and recovery identifiers within the active session. Session changes discard those decisions. OptChat summaries, other extensions and provider routing can also change what the provider sees. Spotlight's `cacheHits` counts local decision reuse, **not** provider cache reads. [cache.md](cache.md) covers this behaviour.

A loopback test with OMP 19.8.2, OptChat 0.19.0 and simulated summaries showed smaller foreground requests. It did not measure provider cache hits. The fixture used synthetic results and fixed summaries, not live inference. With local folding the chat model saw 111 station records instead of 422 with Spotlight off, while OptChat's compressor received the same complete 34,086-byte source in both modes. A useful comparison needs fresh input, cached input, compressor requests, recovery calls and task correctness for the same workload. [Synthetic result sizes](evidence.md) alone cannot establish a billing benefit. [verify.md](verify.md) describes the checks that run without inference credentials.

If two context requests overlap while the judge is running, the second waits for the first decision for that result. Both reuse the same text and recovery ID. This protects the rendered tool prefix, not the whole provider request. It does not persist prompts across restarts.

## Should the compressor see folded pages?

Keep the original pages available to compression. A summary based on folded excerpts could lose evidence after the session's recovery handles expire.

The offline compressor benchmark on three coding fixtures is evidence for this concern. Folding first reduced compressor input from 83,601 to 16,617 bytes and calls from nine to three. It preserved four diagnostic lines but omitted three source facts and two call sites. Recovery worked in the original session, but a later summary cannot depend on those handles. These are input sizes, not billed tokens or summary quality. [optchat-check.md](optchat-check.md) shows how to run the benchmark.
