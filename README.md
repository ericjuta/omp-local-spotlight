# omp-local-spotlight

Keep long tool results in your OMP transcript, but send the chat model short, recoverable excerpts. This private extension runs the selection logic locally. It does not need a Stencil account or change your chat model.

**Start with `local`.** The optional `on` mode can send your request and tool text to an external judge and incur charges. In the [fixture comparison](docs/evidence.md), ranking changed which lines survived but did not prove better task outcomes.

## Install v0.1.0

Use OMP 19.8.2 and an SSH key with access to this private repository. No build or npm login is needed. This first-install command refuses an existing destination.

```sh
git clone --depth 1 --branch v0.1.0 git@github.com:ericjuta/omp-local-spotlight.git
cd omp-local-spotlight
dest="$HOME/.omp/agent/extensions/omp-local-spotlight"
mkdir -p "$HOME/.omp/agent/extensions" && mkdir "$dest" && cp -R index.ts src "$dest/"
```

Start a fresh OMP session. Run `/spotlight-local status`. Expect `Spotlight: shadow.` If the command is missing, check the install location and make sure extension discovery is enabled. Do not also load a second copy with `-e`.

## Try one result

1. Run `/spotlight-local local` before the tool call.
2. Ask OMP to read a large, non-sensitive source file without a line range. Look for the original in the transcript.
3. Run `/spotlight-local stats`. A nonzero `applied` means the extension returned a shorter result for the chat model. If the model needs a gap, it can call `spotlight_read` using the marker's `id`, `start` and `end`.
4. Run `/spotlight-local off` to stop. Changing mode clears the counters and recovery handles, not your original transcript.

For optional relevance ranking, verify your native `modelRoles.judge` selection first. Then run `/spotlight-local on` **only in sessions whose contents you can send to that provider**. The extension uses OMP credentials. It does not ask for a second key. For Fireworks Nexus chat with a Cloudflare judge, Cloudflare receives the ranking requests independently of Nexus.

## Remove it

Stop the affected sessions. Move the installation outside the discovery directory, then restart OMP:

```sh
mv -i "$HOME/.omp/agent/extensions/omp-local-spotlight" "$(mktemp -d)/"
```

## Further reading

- [Modes, data flow, limits and recovery](docs/reference.md)
- [Measurements, proof commands and limitations](docs/evidence.md)
- [Wayfinder plan](specs/ExecPlan.md) · [Release history](CHANGELOG.md)
