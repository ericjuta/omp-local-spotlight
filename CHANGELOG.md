# Changelog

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
