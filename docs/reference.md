# Command and data reference

Run these commands inside OMP, not your shell. Example: `/spotlight-local status`.

`/spotlight-local` is a session command. It does not change `config.yml`.

| Argument | Behavior |
| --- | --- |
| `local` | Apply structural cuts to new results. No judge requests. |
| `on` | Default startup mode. Send eligible intent and excerpts to the authenticated provider configured as your OMP judge. This can incur charges. |
| `off` | Stop analysis and disable recovery. |
| `status` | Show the current mode and command help. |
| `report` | Show today's [local telemetry](telemetry.md) by mode and provider group (UTC). |
| `week` | Show today and the six preceding UTC dates separately. |
| `stats`, `debug` | Show aggregate counters, without raw tool text, credentials or paths. |

A real mode change resets the in-memory state. Repeating the same ready mode preserves it. Session start, switch, branch, tree navigation and clear reset to the startup mode. Startup mode comes from `~/.config/omp-local-spotlight/mode` when it contains `local`, `on` or `off`; otherwise startup is `on`. On shutdown the extension releases the state. Previously sent requests cannot be recalled.

## What reaches each provider

- The `context` hook returns new messages only for the model. It does not edit the stored transcript. In active modes the extension adds one read-only recovery tool. If OMP cannot activate it, the extension sends no ranking requests and makes no cuts.
- **What can fold.** Folding happens in memory on this machine. Eligible results contain one text block from `read`, `grep`, `glob`, `find`, `bash` or `eval`. The size window is 2,401–500,000 UTF-16 code units and at most 10,000 lines. These stay whole: tool errors, images, recognized instructions and skills, reads with an explicit line selector, calls that name an internal address such as `agent://` or `local://`, `eval` code that calls `spotlight_read`, results that contain key material or a recognizable credential, and shell output under 8,000 units from a small read-only command. Small read-only commands are a single `git show`, `git diff` or `git log` (optionally with `-C DIR` or `--no-pager`), or `cat`, `sed -n`, `nl`, `head` or `tail` command with no shell operators, command substitution, `--ext-diff` or `--output`.
- **What can reach the judge.** Fewer results qualify, because ranking sends text out. `bash` and `eval` results never do. For other tools, the call's text arguments (not lists), its stated purpose and the result must all be free of URLs, secret-looking file names, assignments such as `token =`, credentials and recognized instructions. Most results refused here still fold locally; the exceptions above stay whole. These are heuristics, **not redaction**. The context hook runs before final provider obfuscation.
- A ranking request needs a matching post-activation call. A batch includes at most 12 excerpts of 800 code units each, up to 299 units of tool purpose and up to 500 of the current eligible user request. The model scores samples; it cannot supply replacement text. The chat provider still gets the ordinary chat context, including visible excerpts and any text retrieved later.
- The adapter looks up an exact authenticated native judge `provider/id`. It does not try fallback providers or use chat completion as a judge. Missing or unsupported roles, `--no-judge`, `--offline`, invalid scores and timeouts leave structural selection in place. The judge wait budget is two seconds per context pass, not per tool. The extension does not call Stencil Spotlight. Native OMP Spotlight, `find` and other extensions remain independent; turn off native shaping for clean comparisons.

## Selection and output limits

Sizes below are UTF-16 code units, not tokens. A window is a group of adjacent lines or part of a long line.

- **Syntax first (v0.4.0):** Except for untouched controls, the plugin first checks eligible results up to 100,000 UTF-16 units with Babel’s TypeScript parser. When the intent names exactly one top-level function declaration, it keeps that whole declaration, two lines on each side and diagnostic lines. The view including gap markers must fit both 40% of the input and 11,429 units; a gap no longer than its marker is shown in full. A match skips judge inference. Assignment does not count as a judge call. Parse errors, ambiguous names, unsupported syntax and oversized views continue to normal selection. Numbered or incomplete source often falls back. Methods, arrow functions and nested functions are not targets. A complete function does not guarantee its dependencies are visible; use recovery for omitted helpers.

- **Structural selection:** The normal output target is the smaller of 12,000 units and 40% of the input. Gap markers count toward this target, except the informational `of N lines` suffix. The result is divided by size into 2 to 12 regions, about one per 400 units of target. Equal-priority lines alternate between regions. Diagnostics, section headers, diff headers and changed lines, and windows the judge scored at least 0.5 go first; then each region contributes its best lines from 40% of the target, and rank alone decides the rest. A second pass spends budget freed when a hidden gap is shown instead of a marker. Ordinary excerpts stop opening new gaps at 24. Recognized, nonduplicate diagnostic fragments bypass both limits.
- **Section headers:** A line that begins, after optional spaces, with two or more `=` or three or more `-` counts as a section header when the result has at most 12 such lines. The header and the next nonblank line are protected. More than 12 headers usually means a test log and gets no special handling.
- **Unified diffs:** Lines inside a hunk (`@@ -a,b +c,d @@`) are classified: file and hunk headers (`diff --git`, `index`, `---`, `+++`, `@@`, mode, rename and binary lines) are protected, `+`/`-` lines rank above context lines, and context lines are dropped unless they match the intent or fill leftover budget. Lines outside hunks, such as commit messages in `git log -p` or prose around a quoted diff, keep normal priorities. This applies to `git diff` and `git show` output and any other unified diff.
- **Judge candidates:** In `on` mode, the plugin offers up to 12 windows of at most 800 units each. When more than 12 qualify, up to six slots favor distinctive query terms. The other slots draw from across the result. The selector favors distinct windows and restores source order before scoring.
- **Ranked output:** With valid scores, lines in windows that score at least 0.5 go first, alongside diagnostics and section headers; up to two top windows get extra priority. If the result exceeds the target by more than 1,800 units, the plugin renders again with diagnostics first. On this second pass, ranked windows can cross the gap limit but not the remaining size budget. This uses the same scores, not another judge request.
- **Fallback:** Without scores, the plugin uses structural priorities. If the rendered text is at least 85% as long as the original, it keeps the original. Diagnostics and unchanged originals can exceed the target plus 1,800 units. This threshold is not a hard output limit.

## Excerpts and recovery

The selector favors recognized diagnostics, section headers, diff headers and changed lines, intent terms, declaration lines, JSON keys and boundary lines. It spreads equal-priority lines across regions of the result rather than filling from the top. A marker is never longer than the text it hides: a hidden gap no longer than its marker is shown in full, in both normal and syntax-first selection. It suppresses exact repeats and some previously seen lines. It does not parse an AST or guarantee valid JSON. A very long line can appear in fragments. Marker line numbers refer to the hook's input, not file line numbers.

Two kinds of line name the lines under them, so they show with those lines and never on their own. A pipe table's structure is its title heading, the blank lines under it, its column names and the rule: it appears, charged to the budget, only when a row of that table appears. A `git log` commit's header, subject and `--stat` total appear with any line of that commit, even when an earlier call showed the header without the lines under it. Neither rule applies to a result short enough to pass whole.

A line cut inside itself — a fragment kept, the rest of that line hidden — ends with `…[+N chars: line 12]` instead of a marker, because the marker would claim a line range the cut does not have. A cut Git header (`diff --git`, `rename`, `copy`, `---`, `+++`) keeps its path after the note, so the file it names is never lost. Ask for that line by number to read it whole.

A recovery marker looks like `[spotlight_read id=… start=10 end=40 of 334 lines]`. The `of N lines` count is the original result's line count, so you can see how much exists without asking. The id is eight lowercase hexadecimal characters, unique within the session, and a marker costs about 58 characters.

`spotlight_read({id, start, end})` returns the requested original lines, 1-based and inclusive. Omit `end` to return from `start` through the last line. A marker on a fragmented line refers to the whole line. The tool cannot restore bytes already removed by the host, another extension or the source tool. A trailing newline does not add an extra line.

If `end` is past the last line, the tool returns the lines from `start` to the last line, then a note such as `[spotlight_read: returned lines 1-320; this result has 320 lines]`. An unknown id returns `Unknown Spotlight id. Copy it exactly from a marker in this session, or rerun the source tool.` A non-integer range, a `start` below 1 or an `end` before `start` returns `Invalid line range. Use 1 <= start <= end; this result has N lines.` A `start` past the last line returns `Line N is past the end. This result has M lines.`

A mode change, session switch, clear, branch, tree navigation or shutdown clears recovery handles. `Spotlight text unavailable.` appears when the recovery tool is inactive, the session state is missing or changed, or the request was aborted. Rerun a narrow source read if necessary.

Selections stay stable on replay. The session caches equal intent and text in separate ranked and local groups. New work stops at 512 decisions or the four-million-character retention budget instead of evicting active recovery handles. An activation change discards the cache.

## Counters

`results`, `inputChars` and `outputChars` count processed decisions, not every replay. `applied` counts replacements selected. `savedTokens` divides the character delta by four. They exclude the recovery schema, follow-up requests and provider cache effects. `cacheHits` counts reuse across calls. `reads` counts successful recovery requests, including clamped ones; `readFailures` counts rejected requests. `readChars` counts original characters returned, excluding the clamp note. `fullReads` counts successful reads that returned at least 90% of the result's lines. `openReads` counts reads that omit `end`; `repeatReads` counts reads whose range overlaps lines already returned for that marker; `limitHits` counts results left whole because the session reached 512 decisions or the four-million-character retention budget. Per-tool counters report `applied`, `savedChars`, `reads` and `readChars` for `read`, `bash`, `eval`, `grep`, `find` and `glob`.

`judgeCalls` counts attempts, including failures before the network. `judgeMs` sums time spent waiting. `fallbacks` includes exhausted budgets. `costUsd` uses reported cost, then host model rates with reported or estimated tokens. Missing prices and failed requests can undercount. This is neither a billing meter nor a spending cap.
