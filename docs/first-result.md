# Your first recovered result

You will watch a scripted chat model request a large log and read back three lines it could not see. You need Git, [Bun](https://bun.sh/) 1.4.5 and a terminal on Linux. The download needs network access. The exercise uses a loopback server, not your chat account. It does not install a global plugin.

## Start in an empty directory

```sh
git clone --depth 1 --branch v0.4.0 https://github.com/ericjuta/omp-local-spotlight.git
cd omp-local-spotlight
bun install --frozen-lockfile
```

Git may report a detached HEAD. That means you have the release tag checked out.

## Run one conversation

```sh
unset SPOTLIGHT_ENTRY SMOKE_SAMPLE
OMP_BIN=./node_modules/.bin/omp bun smoke/host.ts
```

Look for a final line like this. Counts and line numbers can differ.

```json
{"ok":true,"original":34080,"folded":7955,"start":110,"end":112}
```

Compare `original` with `folded`. The transcript kept about 34,000 characters. The model saw about 8,000. Now look at `start` and `end`: the model asked `spotlight_read` for lines 110 through 112. The script checked those lines against the original before printing `ok`.

You have verified recovery of the requested lines without changing your regular sessions. [Install the plugin](install.md) when you want to use it in OMP.
