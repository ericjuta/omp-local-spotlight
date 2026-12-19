# Install and manage the plugin

Use a shell with Git, Bun and [OMP](https://github.com/can1357/oh-my-pi) on PATH. Tested with Bun 1.4.5 and OMP 19.8.2. Run `omp --version` to check. Your usual chat provider must already work for real conversations. OptChat is optional.

## Migrate a manual v0.1.0 installation

Skip this section for a new installation. Remove any `-e` argument for this extension. If you copied the old runtime into the default extension directory, move it outside discovery before installing. Keep the backup until verification succeeds.

```sh
old="$HOME/.omp/agent/extensions/omp-local-spotlight"
backup="$HOME/omp-local-spotlight.backup"
if test -e "$backup" || test -L "$backup"; then
  printf 'Stop: choose a different backup path.\n' >&2
else
  mv "$old" "$backup"
fi
```

Do not proceed if the move failed or the original directory still exists.

## Install globally or upgrade

```sh
omp plugin install --force 'git+https://github.com/ericjuta/omp-local-spotlight.git#v0.6.0'
omp plugin list
```

Start a new `omp` process. Enter `/spotlight-local status` inside OMP. A new installation shows `Spotlight: local.` No separate activation command is needed. If you previously enabled [persistent sampling](#optional-start-every-session-with-sampled-clef-2-ranking), expect `Spotlight: sample.` Upgrading does not revoke consent. Use `/spotlight-local stats` after a long tool result. A zero `applied` count can mean the result did not qualify; check the [limits](reference.md).

If the command is missing, check that the plugin appears in `omp plugin list`, extension loading is enabled and you restarted OMP. If it appears twice, check for a manual copy or a second `-e` entry. Do not enable native Spotlight for a clean comparison.

## Stop or roll back

Use `/spotlight-local off` to stop for this session. Session changes restore the startup mode. To remove the plugin across sessions:

```sh
omp plugin uninstall @ericjuta/omp-local-spotlight
```

Restart OMP. To restore a manual installation instead, move the backup back to its original path after uninstalling and before restarting. Do not overwrite an existing directory.

## Optional: start every session with sampled Clef 2 ranking

This applies across projects. Only proceed if you permit sending eligible user intent and tool excerpts to Cloudflare and accept possible charges. Review [sampling and exclusions](reference.md#sampled-ranking). Set the OMP judge role to the exact model below. Then run:

```sh
mkdir -p ~/.config/omp-local-spotlight
printf '%s\n' 'cloudflare-workers-ai/@cf/cloudflare/clef-2' > ~/.config/omp-local-spotlight/sample
```

Restart OMP and check `/spotlight-local status` for `sample`. This confirms selection, not a successful judge call. To revoke persistent consent, delete `~/.config/omp-local-spotlight/sample` and restart all OMP processes. Uninstalling the plugin alone leaves the file in place.
