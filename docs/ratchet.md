# The task-level ratchet

`bun bench/ratchet.ts` asks the question the other benches cannot: **is the answer still in the first view, and what does it cost to get it?**

The other measurements count how much annotated evidence stays visible. That is a fraction: a selector can trade one gold line for another and score the same, and no fixture in `public`, `cdp-report`, `heldout-report` or `retention` contained a pipe table, a `git log` record or a line cut inside itself — which is why the structural work in v0.8.3 changed every one of those benchmarks by zero.

This bench scores a whole task. A task is a synthetic tool result, the call that produced it, the question asked of it, and the **facts** an answer needs. A task is **answered** when every one of its facts is visible in the first view.

## Fixtures

| Shape | Fixture | Tasks | What the facts require |
| --- | --- | ---: | --- |
| `table` | a nightly latency report, 198 rows | 3 | a row, and the column names that say what the row's numbers mean |
| `git-log` | `git log -p -5` | 3 | a commit line, its subject, and a changed line in its patch |
| `line-cut` | an API response whose body is one 36,737-character line | 3 | records near the start, about three quarters along, and near the end of that line |
| `diff` | `git diff` over 51 files | 2 | a `diff --git` header, and a changed line in that file |
| `log` | two build/CI logs, 60 kB and 83 kB | 3 | the line that reports the failure, and the line that names its cause |

Fixtures are synthetic and hashed in [`bench/ratchet-tasks.ts`](../bench/ratchet-tasks.ts). The bench refuses to run when a fixture changed, a fact is not unique in its text, a question contains its own answer, two tasks need the same fact, or a shape has fewer than two tasks.

## What a task costs

| Measure | Meaning |
| --- | --- |
| `answered` | every fact is visible in the first view |
| `viewTokens` | OMP tokenizer count of the first view |
| `reads` | how many read-backs a hidden fact needs |
| `taskTokens` | `viewTokens` plus the tokens those read-backs return |

A hidden fact is not free. `taskTokens` prices the text an agent would have to read to see it: the whole range of the marker over the fact, or the whole line when the cut is inside a line, or the whole result again when the view left no handle to read from. An agent that gets everything on the first pass pays nothing extra.

A view this plugin wrote must name every hidden line, with a marker or with a cut note. A cut note must also carry the recovery id and the range it covers, because a note without an id leaves `spotlight_read` uncallable for that line. When it does not, the bench fails instead of pricing the loss.

## Arms (v0.10.1)

| Arm | Answered | Facts | viewTokens | Saved | Reads | taskTokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `raw` — unfolded | 14/14 | 29/29 | 183,209 | 0% | 0 | 183,209 |
| `headTail` — truncate to the fold's size | 4/14 | 12/29 | 49,426 | 73.02% | 10 | 194,570 |
| `native` — OMP 19.9.1 Spotlight, score-free | 4/14 | 14/29 | 11,696 | 93.62% | 10 | 113,642 |
| `structural` — `plan` without local ranking | 8/14 | 22/29 | 50,894 | 72.22% | 6 | 76,083 |
| **`shipped`** — the real `Spotlight('local')` session | **7/14** | 20/29 | 50,264 | 72.56% | 7 | 86,620 |

Only `shipped` is gated. `raw` shows what is lost by folding at all; `headTail` shows that cutting the middle is not enough; `native` is the official implementation at its own, much smaller budget.

## The gate

[`bench/ratchet-baseline.json`](../bench/ratchet-baseline.json) pins the `shipped` arm per task — which facts it showed, its `viewTokens` and its `taskTokens`, keyed by the fixture hash, command, question and facts — and the totals over all tasks. The bench exits 1 when:

- a pinned fact stops being shown, in any task, answered or not; a task that gains elsewhere does not pay for it;
- one task's `viewTokens` or `taskTokens` rises, even if another's falls;
- a pinned task was removed or changed, so its pin no longer applies;
- the totals move the wrong way, or the tasks or fixtures changed, so the pinned numbers no longer apply.

There is no tolerance, so a change to the OMP tokenizer also trips it. Re-pin deliberately with `bun bench/ratchet.ts --update --against origin/main`, which prints everything it loosened as `Accepted …` and writes those lines into the baseline's `accepted` list, so a reviewer sees exactly what the re-pin took on.

CI runs `bun bench/ratchet.ts --against origin/main`, which compares against the pin on `main` as well as against the working tree. A branch cannot quietly lower the line: a loss relative to `main` fails unless the branch's own baseline lists it in `accepted`, which is a diff a reviewer reads. Adding a task is allowed. A `--against` ref that does not resolve is an error, not a skipped check.

An improvement is not enforced until it is pinned. The bench prints `better than pinned` and the `--update` command, and a later change can still lose the gain.

## What it found in v0.10.1

A cut note now names the line's recovery id, so `spotlight_read` can be called for a line the fold cut inside itself. In v0.10.0 the note named the line and nothing else: `line-cut-paused` and `line-cut-superseded` carried no id anywhere in their views, so the only way back was to run the command again.

- The notes cost 51 tokens: **50,213 → 50,264** viewTokens over the fourteen tasks, all of it on the three `line-cut` tasks. **`taskTokens` fell, 86,569 → 86,488**, because those two cut-only tasks are now priced at the line their note names (12,534 tokens) instead of the whole result (12,600).
- The reads are still large on these fixtures: line 7 of `line-cut.txt` is 36,737 of its 36,952 characters, so reading that line whole costs nearly what the rerun did. The gain is reachability, and it is bigger on a long line inside a much larger result.
- A long line cut in several places names the id once, on its first note. The three shipped views carry 8, 9 and 8 cut notes; naming the id on every one of them would cost 374 more viewTokens (50,264 → 50,638).
- `recovery()` priced any view without a bracketed marker as a full rerun — the exact shape a cut-only view has — so the first re-pin priced these tasks at 12,600 tokens. It now prices a cut note by the range the note names, which also makes a note naming the wrong range fail the gate.

## What it found in v0.10.0

- The shipped selector answers **7 of 14** tasks and hides the rest, at 72.59% fewer tokens than the raw result.
- **`structural` answers 8, with lower `taskTokens`.** It keeps facts the shipped selector hides for `git-log-norway-postcode`, `line-cut-paused`, `diff-stray-behavior` and `log-full-volume`; the shipped selector answers three tasks structural does not: `git-log-newest`, `git-log-retry-ceiling` and `log-worker-size`.
- For `line-cut-paused` and `line-cut-superseded` the shipped view carried a cut note and **no recovery id**, so `spotlight_read` could not be called for them at all; the bench priced those as running the command again. Fixed in v0.10.1.
- `native` answers 4, on 4.3× less output. It is not measured on the same budget and is not a target.

Read structural's lead carefully. These fixtures were written while watching what the shipped selector shows, and one task the selector answered was replaced by one it does not, which lowers the shipped score; **7 of 14 is not an estimate of how often the selector succeeds in practice, and `structural` is not a promotion candidate on this evidence.** Ranking changes are decided on [`bench/use.ts`](evidence.md#what-the-agent-went-on-to-use) and sessions the tuning never saw; the ratchet is the gate that keeps a decided change from losing what it gained.

## Limits

- No model runs, so this measures visible facts, not task success. An agent can overlook a fact that is shown.
- Facts are hand-picked. A fact hidden behind a marker is priced by the read it forces, not by whether the agent would notice the marker.
- Fourteen synthetic tasks cannot rank two selectors that are close. They can catch a regression.
- Folding is measured without a judge, as in the other benches, so the `shipped` arm is `local` mode and the part of `on` mode the judge never sees.
- `taskTokens` is an estimate of recovery cost, not a count of the reads an agent actually makes.
