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
| `sandboxMcp` | `[]` | Local MCP servers that only start inside the sandbox: a name (`*` matches anything) or `{ "name": "...", "args": ["..."] }`. See [MCP servers](mcp.md) |
| `allow` | `[]` | Global allowlist entries (regexes on `host:port`) |
| `deny` | `[]` | Global blocklist entries (regexes on `host:port`) |
| `askTimeoutSeconds` | `20` | How long the ask popup waits |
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
