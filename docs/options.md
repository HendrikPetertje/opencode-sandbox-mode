# Options

Options go in the plugin's entry in `opencode.jsonc`. All are optional. The ones that mirror a setting of the modal
(`networkOut`, `localhost`, …) are only the **defaults for projects you haven't opened yet**.

| Option | Default | Meaning |
| --- | --- | --- |
| `enabled` | `false` | Sandbox on for new projects |
| `networkOut` | `"ask"` | `"open"`, `"ask"` or `"closed"` for new projects |
| `networkIn` | `"closed"` | `"open"` or `"closed"` for new projects |
| `localhost` | `true` | See [Settings](settings.md#all-settings) |
| `projectOnlyWrites` | `true` | |
| `syntheticHome` | `true` | |
| `protectHooks` | `true` | |
| `blockCredentials` | `true` | |
| `forwardEnvMode` | `"off"` | `"off"`, `"allow"` (whitelist) or `"deny"` (blacklist) for new projects |
| `mcpProjectWrite` | `false` | |
| `credentialPaths` | `~/.ssh`, `~/.aws`, `~/.azure`, `~/.config/gcloud`, `~/.config/gh`, `~/.gnupg`, `~/.docker/config.json`, `~/.kube`, `~/.netrc`, `~/.npmrc`, `~/.git-credentials`, `~/.local/share/opencode/auth.json` | Replaces the default list, so repeat the defaults you want to keep |
| `homeLinks` | `[]` | Paths in your real home (`~/...`) that are symlinked into the sandbox home at the same relative path, so tools still find their config there. Skipped if the path is missing, outside your home, or inside a credential path |
| `forwardEnv` | `[]` | Environment variable names (`*` at the start or end matches) that are passed on to every sandboxed command, in every project and mode. A project blacklist still wins |
| `pathDrop` | `[]` | Entries of your own `PATH` to remove. `*` matches anything, `~` is your real home. See [`PATH`](#path) |
| `pathPrepend` | `[]` | Entries put in front of `PATH`. `~` is the sandbox home |
| `pathAppend` | `[]` | Entries put behind `PATH`. `~` is the sandbox home |
| `sandboxMcp` | `[]` | Local MCP servers that only start inside the sandbox: a name (`*` matches anything) or `{ "name": "...", "args": ["..."] }`. See [MCP servers](mcp.md) |
| `allow` | `[]` | Global allowlist entries (regexes on `host:port`) |
| `deny` | `[]` | Global blocklist entries (regexes on `host:port`) |
| `askTimeoutSeconds` | `20` | How long the ask popup waits |
| `iconOnly` | `false` | Desktop: the start screen's top bar button shows only its icon (the text moves into the tooltip) |
| `logRetentionDays` | `7` | Days of logs to keep, counting today. The logs rotate once a day into `sandbox.YYYY-MM-DD.log` (and `tui.…`); rotated files older than this are deleted. `0` keeps everything |
| `failDelaySeconds` | `4` | Pause before running unsandboxed when the sandbox can't start |
| `keybind` | `"<leader>o"` | Opens the settings. You can also set `"sandbox-mode.open"` under `keybinds` in `cli.json` |
| `extends` | none | Path to a `.jsonc` file with more options. See [below](#keeping-machine-specific-options-out-of-git) |

## Keeping machine-specific options out of git

`credentialPaths`, `homeLinks` and `forwardEnv` depend on your own machine. Put them in a file that is git-ignored and
point `extends` at it:

```jsonc
"options": {
  "extends": "./sandbox-mode.jsonc"
}
```

Relative paths are relative to the OpenCode config folder, and `~` works. Keys in that file override the inline ones, and
a missing file is ignored, so it can be git-ignored. A broken file is logged in `sandbox.log`.

## `forwardEnv`

Variables that always reach the sandbox, whatever a project's [Forward ENV variables](settings.md#forward-env-variables)
mode is, for things that depend on your own setup such as a TLS-inspection CA bundle:

```jsonc
"forwardEnv": ["NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "AWS_CA_BUNDLE", "HOMEBREW_PREFIX"]
```

Avoid broad patterns such as `HOMEBREW_*`: they also pick up tokens (`HOMEBREW_GITHUB_API_TOKEN`).

## `PATH`

`PATH` is always passed on (it is part of the baseline), so tools installed under your home, such as asdf or nvm, are
found and run from there, read-only. Three global options reshape it for the sandboxed commands, the agent's and your
`oc-sandbox` ones. Like `forwardEnv` they depend on your own machine, so they are not part of
[project-tracked settings](project-tracked.md):

```jsonc
"pathDrop": ["~/.asdf/*"],          // remove host entries
"pathPrepend": ["~/.asdf/shims"],   // put these in front
"pathAppend": ["/opt/tools/bin"]    // put these behind
```

- **`pathDrop`** entries are patterns tested against each entry of your `PATH`: `*` matches anything (also `/`), `~` is your
  real home, and a trailing slash doesn't matter. `~/.asdf/*` removes everything under `~/.asdf`, but not `~/.asdf` itself.
- **`pathPrepend`** and **`pathAppend`** take plain paths. `~` is the **sandbox home** (your real home when the
  project has Sandbox home off), so `~/.asdf/shims` is the sandbox's own copy; `./…` is the project.
- The order is: what is left after `pathDrop`, with the prepended entries in front and the appended ones behind.
  Duplicates are removed, so an entry that is already there moves.
- A `PATH=…` given on the `oc-sandbox` command line is used as it is.
- Nothing checks that what you drop isn't needed: dropping `/usr/bin` leaves the sandbox without `ls`.

### Per project

The settings modal has three list rows, **PATH prepend**, **PATH append** and **PATH drop**, for entries of one project
(`a` add, `e` edit, `dd` remove). They add to the global options, and the project's entries are outermost: the
project's prepended entries go in front of the global ones, the global appended entries come before the project's, and
the drops of both apply. They are saved with the project's other lists, also in
[project-tracked settings](project-tracked.md), where a team shares them.

Because a project's lists can come from a repository, they are more limited than the global options:

- `prepend` and `append` take `~/…` (the sandbox home, e.g. `~/.asdf/shims`) and `./…` (inside the project, e.g.
  `./node_modules/.bin`). Absolute host paths and `..` are not allowed: those belong in the global options, because they
  depend on your machine.
- `drop` takes any pattern; it can only remove entries.
- Entries that don't fit are ignored.

### Recipe: a sandbox-native asdf

By default asdf runs from your host (`PATH` has `~/.asdf/shims` and the installs). To give each project's sandbox its
own plugins and installs, in the sandbox home, drop the host entries and put the sandbox's shims in front. For one
project, add `~/.asdf/*` to **PATH drop** and `~/.asdf/shims` to **PATH prepend**, or for all of them:

```jsonc
"pathDrop": ["~/.asdf/*"],
"pathPrepend": ["~/.asdf/shims"]
```

Don't forward `ASDF_DATA_DIR`, so asdf uses `$HOME/.asdf`, which is the sandbox home. In the sandbox, `asdf plugin add
nodejs` and `asdf install` then fill that folder. Put a `.tool-versions` in
[`homeDir`](project-tracked.md#homedir) or in the project. With network out on `ask`, the first run asks for the plugin
repository's host (`github.com:443`) and the download host. Each sandbox keeps its own copy, which uses disk space; see
[Maintenance](maintenance.md#all-sandboxes).

## Recipe: your `~/.npmrc` in every sandbox

`~/.npmrc` is a credential path by default, which keeps it unreadable. To link it into every sandbox home (so
`pnpm install` finds your registry and token), link it and take it off the credential list. The plugin skips a link
that is inside a credential path, and a `credentialPaths` option replaces the whole default list:

```jsonc
"homeLinks": ["~/.npmrc"],
"credentialPaths": [
  "~/.ssh", "~/.aws", "~/.azure", "~/.config/gcloud", "~/.config/gh", "~/.gnupg",
  "~/.docker/config.json", "~/.kube", "~/.netrc", "~/.git-credentials",
  "~/.local/share/opencode/auth.json"
]
```

Anything in the sandbox can then read the tokens in that file. The link's target is read-only for the agent. In `ask`
mode, also allow your registry host up front (`^your-registry-host:443$`).

Also add `~/.config/opencode/service.json` (the server password) to `credentialPaths`, so a sandboxed command can't use it
to call the plugin's RPC.
