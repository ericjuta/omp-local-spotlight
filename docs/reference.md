# Command and data reference

Run these commands inside OMP, not your shell. Example: `/spotlight-local status`.

`/spotlight-local` is a session command. It does not change `config.yml`.

| Argument | Behavior |
| --- | --- |
| `shadow` | Estimate structural cuts in memory. Do not replace messages or call a judge. Stop taking new work between messages after 25 ms per pass. |
| `local` | Default. Apply structural cuts to new results. No judge requests. |
| `sample` | Opt in to sampled Clef 2 ranking for this session. See below. |
| `on` | Apply cuts and request relevance scores for eligible new calls. This is an explicit opt-in to sending data. |
| `off` | Stop analysis and disable recovery. |
| `status` | Show the current mode and command help. |
| `stats`, `debug` | Show aggregate counters, without raw tool text, credentials or paths. |

A real mode change resets the in-memory state. Repeating the same ready mode preserves it. Session start, switch, branch, tree navigation and clear reset to the startup mode. On shutdown the extension releases the state. Previously sent requests cannot be recalled.

## What reaches each provider

- The `context` hook returns new messages only for the model. It does not edit the stored transcript. In active modes the extension adds one read-only recovery tool. If OMP cannot activate it, the extension sends no ranking requests and makes no cuts.
- Eligible results contain one text block from `read`, `grep`, `glob`, `find` or `bash`. The size window is 2,401–500,000 UTF-16 code units and at most 10,000 lines. Tool errors, images, recognized instructions, common credential patterns, internal URLs and explicit read selectors are excluded or kept local. These are heuristics, **not redaction**. The context hook runs before final provider obfuscation.
- A ranking request needs a matching post-activation call. Shell results never go to the judge. A batch includes at most 12 excerpts of 800 code units each, up to 299 units of tool purpose and up to 500 of the current eligible user request. The model scores samples; it cannot supply replacement text. The chat provider still gets the ordinary chat context, including visible excerpts and any text retrieved later.
- The adapter looks up an exact authenticated native judge `provider/id`. It does not try fallback providers or use chat completion as a judge. Missing or unsupported roles, `--no-judge`, `--offline`, invalid scores and timeouts leave structural selection in place. The judge wait budget is two seconds per context pass, not per tool. The extension does not call Stencil Spotlight. Native OMP Spotlight, `find` and other extensions remain independent; turn off native shaping for clean comparisons.

## Excerpts and recovery

The selector favors recognized diagnostics, intent terms, declaration lines, JSON keys and boundary lines. It suppresses exact repeats and some previously seen lines. It does not parse an AST or guarantee valid JSON. A very long line can appear in fragments. Marker line numbers refer to the hook's input, not file line numbers.

`spotlight_read({id, start, end})` returns the requested original lines, 1-based and inclusive. Read small ranges. A marker on a fragmented line refers to the whole line. The tool cannot restore bytes already removed by the host, another extension or the source tool. Expired or invalid handles return `Spotlight text unavailable.` Rerun a narrow source read if necessary.

Selections stay stable on replay. The session caches equal intent and text in separate ranked and local groups. New work stops at 512 decisions or the four-million-character retention budget instead of evicting active recovery handles. An activation change discards the cache.

## Counters

`results`, `inputChars` and `outputChars` count processed decisions, not every replay. `projected` counts possible folds; `applied` counts replacements selected in active modes. `projectedTokens` and `savedTokens` divide the character delta by four. They exclude the recovery schema, follow-up requests and provider cache effects. `cacheHits` counts reuse across calls and `reads` counts successful recovery requests.

`judgeCalls` counts attempts, including failures before the network. `judgeMs` sums time spent waiting. `fallbacks` includes exhausted budgets. `costUsd` uses reported cost, then host model rates with reported or estimated tokens. Missing prices and failed requests can undercount. This is neither a billing meter nor a spending cap.

## Sampled ranking

`sample` permits sending eligible excerpts and intent to Cloudflare Workers AI. Charges may apply. The judge role must resolve to `cloudflare-workers-ai/@cf/cloudflare/clef-2`. Other selectors or scoring errors cause structural fallback, not provider substitution.

Each new rankable result gets one random assignment in the session: 5% unchanged (`control`), 14.25% structural only (`structural`), 80.75% judge-assisted (`judge`). Replays reuse that decision. Shell and other locally handled results outside this experiment count as `excluded`. Skipped content is not counted. Cache reuse and fallback mean assignment does not guarantee a request. `/spotlight-local stats` reports results, inputChars, savedChars and reads by group. Reads count successful range requests, not unique recoveries. Judge time and estimated cost are session totals, not billing records or a measure of accuracy.

`/spotlight-local report` shows [today’s local telemetry](metrics.md), if enabled.
