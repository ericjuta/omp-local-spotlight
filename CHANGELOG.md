# Changelog

## v0.10.1

A line cut inside itself is readable again. When the fold keeps a fragment of a long line and hides the rest, the note that ends the fragment now carries the recovery id — `…[+1,234 chars: line 7; spotlight_read id=ff784ece start=7 end=7]` — so `spotlight_read` returns that line whole. Before, the note named only the line, and a view whose only cuts were mid-line carried no id at all: the agent could see that text was hidden and had no way to ask for it. A long line cut in several places names the id once, on its first note; the rest stay `…[+N chars: line 7]`.

- `bench/ratchet.ts` now requires a cut note to carry an id and a range covering the hidden line, not just the line number, so dropping the id fails the gate instead of pricing a rerun.
- `bench/ratchet.ts` prices a cut note by the range it names. It used to treat any view without a bracketed marker as a full rerun, which is exactly what a cut-only view looks like, so a note naming the wrong range now fails the gate instead of passing at the price of a rerun. It also normalizes the recovery ids inside cut notes as it already did at the start of markers, so the pinned token counts no longer move with the random id.
- The synthetic ratchet moved from 50,213 to 50,264 viewTokens over its fourteen tasks and from 86,569 down to 86,488 taskTokens: the notes cost 51 tokens, and the two cut-only tasks are now priced at the line their note names instead of the whole result. The four increases are recorded in the baseline's `accepted` list.
- A gap inside a line is shown when it is no longer than the cut note that would hide it, not the shorter whole-line marker, so a short tail is not hidden behind a longer note. A folded view that carries only cut notes is no longer folded a second time.

## v0.10.0

No runtime changes. This release adds a gate for the next ranking change.

- `bench/ratchet.ts` scores a task instead of a fraction of annotated lines: a task is answered when every fact its answer needs is visible in the first view, and `taskTokens` adds the ranges an agent would have to read to see the ones that are hidden. Fourteen synthetic tasks cover a pipe table, a `git log -p` record and a line cut inside itself — shapes no existing benchmark contained, which is why the v0.8.3 structural work changed every one of them by zero — plus a 51-file diff and two build logs as controls. See [the ratchet](docs/ratchet.md).
- The shipped local selector answers 7 of 14 tasks at 72.59% fewer tokens than the raw result; plain structural selection answers 8, and OMP 19.9.1's score-free Spotlight answers 4 on 4.3× less output. The fixtures were written while watching what the shipped selector shows, and one task the selector answered was replaced by one it does not, so this does not rank the selectors; ranking changes are still decided on recorded sessions.
- `bench/ratchet-baseline.json` pins the shipped arm per task — the facts it showed, its `viewTokens` and its `taskTokens` — and the totals. CI runs the bench with `--against origin/main`, so a branch cannot quietly lower the line: adding tasks is allowed, but a pinned fact that is lost, a task that costs more tokens, or a pinned task that was removed or changed fails unless the branch's re-pin lists it as accepted, which a reviewer sees in the diff. There is no tolerance, so re-pin deliberately with `bun bench/ratchet.ts --update --against origin/main`.

## v0.9.0

- Results ranked on your machine now show more of what the agent goes on to use. In 107 recorded session trees kept out of tuning, folds kept 47.9% of the identifiers the agent used next, up from 41.0%, in slightly less text (38.4% of the input, was 38.6%). This covers `local` mode and, in `on` mode, everything the judge may not see, which is most results. See [evidence](docs/evidence.md#what-the-agent-went-on-to-use).
- Lines are ranked by the rare words of the request and of the call's own arguments, and by one-off records among routine ones. This happens in memory: call arguments are never sent for ranking.
- Excerpts are longer and fewer. Replayed sessions carry about half as many recovery markers, and folds that hide almost all of a result's last quarter fell from 319 to 162. More folds nearly hide the first quarter (410, was 111).
- Lines that only mention errors no longer push everything else out. Past eight diagnostic lines, only lines that report a failure (`FAILED`, `error TS2345:`, `npm error` and similar) bypass the budget, up to 100 lines and 12,000 characters. Source code that throws or handles errors competes for space like any other line, so some of those lines are now hidden behind a marker.
- A changed line in a diff always shows its file. In diffs of 40 files or more, about a third of the visible changed lines used to appear without their file's name. `git log -p` lines also bring their commit.
- When the judge fails or times out, local ranking takes over instead of plain structure.
- What the judge may receive has not widened. Which excerpts it is offered can differ from v0.8.3 after a diff or a failed judge call, because the lines already shown differ.
- `bench/use.ts` compares two versions on your own recorded sessions, offline.

## v0.8.3

- A pipe table's structure — its title, column names and rule — now shows with a row instead of competing on its own, so a table read in two places no longer arrives as bare rows. A `git log` commit's header, subject and `--stat` total show with any line of that commit, including when an earlier call already showed the header without the lines under it. A line cut inside itself now ends with `…[+N chars: line L]` instead of a recovery marker that claimed a range, and a Git header keeps its path. Replaying 411 recorded sessions with the judge disabled: folds 12,417 to 12,416, output 41,795,331 to 41,863,697 characters (+0.16%), markers 129,904 to 130,005, the kept share 34.8/32.9/32.4/32.1% to 35.0/32.9/32.4/32.2% by quarter, and shell sections with no visible content 412 to 410. CDP, held-out and public benchmarks are unchanged.
- Markers no shorter than the hidden text rose from 0 to 9 of 130,005: a note that hides the rest of a line is not a marker, so a following marker over one short line now counts on its own.

## v0.8.2

- Measures and tests against OMP 19.9.1, the current release, instead of 19.8.2. No plugin behaviour changed: the compare and public benchmarks produce the same numbers as on 19.8.2 (native score-free 7,705 tokens, 79.86% saved, 6/30 annotated lines; structural 13/30, BM25 17/30, query windows 22/30, recorded Clef replay 18/30).

## v0.8.1

- Recovery markers carry an eight-character hexadecimal id instead of a UUID, so a marker costs about 58 characters instead of 86. Ids stay unique within the session, and any id a marker carries is accepted. Replaying the same 108 sessions of Dec 30–31 kept the same 3,735 folds on 26,853,858 input characters, wrote 8,651 fewer output characters (10,950,684 to 10,942,033, 59.22% to 59.25% saved) and cut marker overhead from 2.74M to 2.03M characters. The cheaper marker also buys visible content: the kept share rose from 32.6/30.7/29.5/29.3% to 35.2/33.1/32.2/32.0% by quarter, quarters with almost nothing visible fell from 62 to 45 at the start and 215 to 154 at the end, and shell sections with no visible content from 102 to 91 of 771. See [evidence](docs/evidence.md).
- Telemetry rows name the release that wrote them (`plugin`) and carry a random per-process tag (`run`), so rows from different versions and runs can be told apart. Three counters are new: `openReads` counts recovery reads that omit `end`, `repeatReads` counts reads whose range overlaps lines already returned for that marker, and `limitHits` counts results left whole because the session reached 512 decisions or the four-million-character retention budget. Older rows remain readable.

## v0.8.0

- Recovery markers now include the original line count: `[spotlight_read id=… start=10 end=40 of 334 lines]`. `spotlight_read` accepts no `end` and returns through the last line. The count does not count toward the excerpt budget, but markers and the slightly longer tiny gaps shown instead of them make folded output a few percent larger.
- Telemetry adds `fullReads`: successful recovery reads that returned at least 90% of the result's lines. Older rows remain readable.
- Small read-only shell output stays whole: a single `git show`, `git diff`, `git log`, `cat`, `sed -n`, `nl`, `head` or `tail` command producing under 8,000 UTF-16 units is not folded. Compound commands, pipes, redirection, `--ext-diff` and `--output` still fold.
- Unified diffs keep file and hunk headers and `+`/`-` lines, dropping most context lines unless they match the intent or fit the leftover budget.
- Removed the `sample` and `shadow` modes. `local`, `on` and `off` remain. A mode file naming `shadow` starts in `off` and one naming `sample` starts in `local`; a legacy `sample` consent file starts in `local`, so upgrading never widens judge access. Older telemetry rows with those modes still count toward turns and tokens.
- The kept share grew from 28% / 8,000 units to 40% / 12,000 units. In replay of 406 sessions, folds hiding almost all of the first quarter fell from 670 to 226 and the last quarter from 2,173 to 747; output characters rose from 29.7M to 42.8M. On the six CDP questions the shipped judge policy kept 18/18 lines (6/6 complete sets) versus 17/18, at 56.93% token savings versus 67.47%. See [evidence](docs/evidence.md).

## v0.7.0

More results now fold on your machine. A URL, a secret-looking file name or a line such as `token =` used to block folding as well as judging. Now it blocks only the judge, because folding sends nothing out. Results that contain key material or a recognizable credential still stay whole. `eval` output folds too, and never goes to the judge. In a replay of recorded sessions this removed 59% more characters than v0.6.4.

What the judge may receive has not widened. Over 4,365 recorded results, both versions sent the same 104 requests with identical text. Results the judge must not see also no longer affect which excerpts of later results it receives.

Calls that name an internal address such as `agent://` or `local://` keep their full result.

Removed: following identifiers across results and shortening tables of failures, both from `local` mode. They changed none of 622 recorded folds. Their fixtures and the `SMOKE_ROUTING` check are gone. `local` mode otherwise works as before. See [what reaches each provider](docs/reference.md#what-reaches-each-provider).

## v0.6.4

Excerpts now spread across the whole output, so the end of a long result is less likely to disappear. In replay of recorded sessions, folds that hid almost all of the last quarter fell from 214 to 92, while folds that hid almost all of the first quarter rose from 37 to 51. Shell section headers and their first content line are protected when a result has at most 12 headers; diffs and test logs with more headers get no special handling. A recovery marker is never longer than the text it hides, so shorter gaps are shown in full.

`spotlight_read` returns the lines that exist when `end` is past the last line, plus a note with the real count; an unknown ID now has its own message. Telemetry adds failed reads, recovered characters and per-tool counters; see [telemetry counters](docs/metrics.md). Add offline session replay with `bun bench/replay.ts`; see [verification](docs/verify.md). CI now also runs on `main` and release tags. In the six-question CDP check, the shipped policy kept 17 of 18 annotated lines visible, up from 14 in v0.6.3, and saved 67.47% of tool-result tokens, up from 65.29%. Judge eligibility, consent and modes are unchanged.

## v0.6.3

Separate setup and measurement procedures from explanations. Add [telemetry setup](docs/telemetry.md) and [OptChat check](docs/optchat-check.md) guides, move routing and dependency fixture commands into [verification](docs/verify.md), and link each guide from the README and reference. No runtime changes.

## v0.6.2

Private-key material is now excluded from folding and judge requests even when its armor header is truncated. Any `-----BEGIN` marker or OpenSSH private-key body prefix is treated as sensitive, alongside existing credential patterns. Eligibility checks remain heuristic, not redaction.

## v0.6.1

Local Spotlight now starts in `on` mode by default, sending eligible intent and excerpts to your configured OMP judge. Charges may apply. Add `~/.config/omp-local-spotlight/mode` with `shadow`, `local`, `sample`, `on` or `off` to choose a persistent startup mode; it takes precedence over the legacy `sample` consent file. Existing legacy sample consent still selects `sample` when no mode file is present.

## v0.6.0

Local mode now keeps the matching row and shortens repetitive CSV tables when every row ends in `failed` and only one row matches a linked identifier. Mixed diagnostics, quoted records and ambiguous matches keep their previous handling. Use `spotlight_read` to recover omitted rows.

In five synthetic dependency repairs, all three modes solved every case. Local used 19.9% fewer tokens than native judge-free Spotlight, including cache reads. These trials used pre-shaped inputs and do not establish billing savings. See [benchmark evidence](https://github.com/ericjuta/omp-local-spotlight/blob/v0.6.0/docs/evidence.md).

## v0.5.0

- Local mode follows identifiers across tool results in the same user turn. This helps keep related log entries, source lines and configuration records together.
- A single short match can use a smaller excerpt. Ambiguous matches and protected diagnostics retain the normal budget. Use `spotlight_read` to recover omitted lines.
- Added routing and dependency-repair fixtures and an OMP test that recovers earlier lines after later results fold.

The smaller excerpts retained all 10 evidence chains in offline replay. Live comparisons of the earlier implementation were mixed. The final reduction in excerpt size has not been tested for end-to-end token savings. See [benchmark evidence](https://github.com/ericjuta/omp-local-spotlight/blob/v0.5.0/docs/evidence.md).

## v0.4.1

Explain how local excerpt selection differs from OMP’s built-in Spotlight and Stencil’s Whiskers model. No runtime changes.

## v0.4.0

Keep a uniquely named top-level JS/TS function intact before structural or optional judge ranking. Add @babel/parser as a runtime dependency. Preserve recovery, diagnostics, untouched controls and consent settings. Restart OMP after upgrading.

## v0.3.4

Documentation only. Add a recovery example, distinguish the shipped ranking policy from benchmark variants, and align verification steps with CI. No runtime or configuration changes.

## v0.3.3

Use distinctive query terms to select judge candidates. Prioritize up to two highly ranked windows and retry with diagnostics first if the result exceeds the target by more than 1,800 UTF-16 code units. Local folding, sampling probabilities and consent are unchanged. See the [paired comparison](docs/public-benchmark.md#puppeteer-cdp-validation).

## v0.3.2

Share overlapping prefix decisions and report reuse and sampling outcomes. No changes to sampling ratios, budgets or consent.

## v0.3.1

Favor distinct log windows for judge ranking. Add a live retention probe and seven daily telemetry reports. No change to compression budgets or judge consent.

## v0.3.0

Add opt-in local turn metrics, a daily cache report and evidence-retention evaluation. Folding and judge consent defaults are unchanged.

## v0.2.2

Add optional sampled Clef 2 ranking with session counters per group. Keep local folding as the default without a user consent file.

## v0.2.1

Separate first use, installation, verification, command reference and OptChat cache behavior. No runtime changes.

## v0.2.0

New sessions and session resets use local folding. Judge access still requires explicit opt-in.

## 0.1.0 — 2026-12-18

- Start in shadow mode. Select local folding or optional native judge ranking per session.
- Fold large text into verbatim excerpts. Recover omitted lines with `spotlight_read`.
- Keep shell outputs out of ranking requests. Fall back to structural rules on judge errors.
- Report aggregate estimates and ship a synthetic comparison and real OMP loopback smoke.
