# Evidence for v0.1.0

For the current release, see [verification](verify.md).

## How much text remained?

The table shows OMP tokenizer counts for the **rendered tool result only**. All three fixtures contain one diagnostic and one relevant record. All methods kept both. The unmodified input represents vanilla output, not a complete vanilla session.

| Synthetic output | Original | Native score-free | Local | Clef 2 replay | Live batch latency |
| --- | ---: | ---: | ---: | ---: | ---: |
| TypeScript | 6,834 | 141 | 1,328 | 1,316 | 235 ms |
| Worker log | 5,393 | 197 | 1,589 | 1,632 | 234 ms |
| JSON | 8,996 | 181 | 1,410 | 1,416 | 310 ms |

**Native score-free produced the shortest outputs.** The extension kept more surrounding material. Clef changed selection, but these three fixtures do not establish a quality improvement over local rules. We did not measure end-to-end task success, Nexus usage, cache hit rates or real billing.

The comparison calls OMP 19.8.2's native `shapeResult` with score-free rules and a synthetic spill URL. The extension processes the same strings with a fixed example UUID. These are shaping functions, not the hook's eligibility filter. The separate live probe sent only synthetic samples through the configured Cloudflare Clef 2 role. It did not forward real shell output. [Saved scores](../bench/measured.ts) let CI replay the selection without network inference. Three batches cost an estimated $0.003564 combined.
