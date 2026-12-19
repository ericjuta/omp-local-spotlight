# Measure cache reads and judge overhead

Telemetry is off by default. It stays local; this switch does not enable judging or send metrics anywhere.

## Enable telemetry

For this OS user, run:

```sh
mkdir -p ~/.config/omp-local-spotlight
printf 'local-v1\n' > ~/.config/omp-local-spotlight/telemetry
```

## View reports

Use `/spotlight-local report` after an assistant turn. It groups today's UTC records by Nexus (`fireworks-nexus`) or other provider and Spotlight mode. It combines all sessions and projects for this user. `off` does not record.

Use `/spotlight-local week` to see today and the previous six UTC dates separately. Missing days are not zero-usage observations. The current day is partial.

## Stop and erase

To stop, remove `~/.config/omp-local-spotlight/telemetry`. Delete the dated JSONL files separately to erase history.

See [metrics.md](metrics.md) for counter definitions and limits.
