---
name: sandbox-project-config
description: Use when the user wants to set up or change the sandbox configuration of a git-tracked project (the .opencode-sandbox folder of the sandbox-mode plugin), for example sandboxed tool versions such as asdf with Node and pnpm, which network hosts to allow, which environment variables to forward, or a version-controlled sandbox home. Available only while the sandbox is off for the project.
---

# Setting up a sandbox project configuration

You help the user make a project run well inside the sandbox-mode sandbox, and write that setup into the project so the
team shares it. The result is a small set of files in the project:

```
.opencode-sandbox/
  sandbox.settings.json   the sandbox settings, network lists and environment lists
  homeDir/                files copied into the sandbox home (a .tool-versions, .npmrc, .gitconfig, ...)
```

This skill only exists while the sandbox is **off** for the project. While it is on, `.opencode-sandbox` is read-only
for you. If the user turns the sandbox on in the middle of the work, you can no longer write there; say so and let them
turn it off to continue.

Work in steps and ask before you write anything. Keep the setup as small as the project allows.

## 1. Look at the project (read-only)

Find out what the project needs before asking anything:

- the git root, and whether `.opencode-sandbox/` already exists (read it, and build on it);
- tool versions: `.tool-versions`, `.nvmrc`, `.node-version`, `mise.toml`, `package.json` (`engines`, `packageManager`),
  `rust-toolchain`, `.python-version`, `Gemfile`, `go.mod`;
- package manager and registries: the lock file, `.npmrc` / `.yarnrc.yml` (look at registry URLs, never at tokens);
- how it runs: the scripts in `package.json`, `Makefile`, README, `docker-compose.yml`, a `.env.example` (names only);
- never read `.env` files or anything that looks like a secret.

Then ask the user, in as few questions as possible:

1. **Tools:** keep using the tools installed on their machine, or give the sandbox its own copies (recipe B)?
2. **Network:** which hosts must be reachable (registries, git hosts, APIs)? Should a dev server listen on a port?
3. **Environment:** which variables, by name, must reach commands (a registry token, a region, a CA bundle)?
4. **Sharing:** is this for a team (tracked in git) or only for themselves?

## 2. How the pieces fit

### `sandbox.settings.json`

Plain JSON, no comments. Always write **every** key of `settings`, so that everyone gets the same sandbox.

```json
{
  "settings": {
    "networkOut": "ask",
    "networkIn": "closed",
    "localhost": true,
    "projectOnlyWrites": true,
    "syntheticHome": true,
    "protectHooks": true,
    "blockCredentials": true,
    "forwardEnvMode": "off",
    "mcpProjectWrite": false
  },
  "lists": { "allow": [], "deny": [] },
  "env": { "allow": [], "deny": [] },
  "path": { "prepend": [], "append": [], "drop": [] }
}
```

| Key | Values | Meaning |
| --- | --- | --- |
| `networkOut` | `open`, `ask`, `closed` | `ask`: only the plugin's proxy is reachable and the user is asked per new host. Prefer `ask` |
| `networkIn` | `open`, `closed` | `open` lets commands listen on ports (a dev server). On Linux in and out are linked: `open` also opens out |
| `localhost` | boolean | With `ask` or `closed`, still allow connections to this machine (macOS) |
| `projectOnlyWrites` | boolean | Writes only in the project, temp folders and the sandbox home |
| `syntheticHome` | boolean | `HOME` is an empty per-project folder. Needed for `homeDir` and for sandbox-native tools |
| `protectHooks` | boolean | `.git/hooks`, `.git/config`, `.opencode`, `.envrc` read-only |
| `blockCredentials` | boolean | `~/.ssh`, `~/.aws` and the like can't be read |
| `forwardEnvMode` | `off`, `allow`, `deny` | `off`: only a baseline (`PATH`, `TERM`, `LANG`, ...) plus the user's global `forwardEnv`. `allow`: also the names in `env.allow`. `deny`: everything except `env.deny` |
| `mcpProjectWrite` | boolean | Sandboxed MCP servers may write to the project |

- **`lists`** are regexes tested against `host:port` (case-insensitive). Block wins over allow. Escape dots and anchor
  them: `^registry\\.npmjs\\.org:443$` (in JSON the backslash is doubled). The proxy only sees host and port, never a URL.
- **`env`** lists hold variable **names**; `*` is allowed at the start or the end (`AWS_*`, `*_TOKEN`). Both lists are
  kept, only the one of the mode counts. Prefer `allow` with exact names over `deny`: a blacklist forwards everything it
  doesn't name, secrets included.
- **`path`** reshapes `PATH` for this project, on top of the user's global options (the project's entries are outermost).
  `prepend` and `append` take `~/...` (inside the sandbox home, e.g. `~/.asdf/shims`) and `./...` (inside the project,
  e.g. `./node_modules/.bin`). Absolute host paths and `..` are not allowed here, because the file comes from a
  repository: such entries are ignored, and belong in the user's global options. `drop` holds patterns for entries of the
  user's own `PATH` to remove (`*` matches anything, `~` is the real home), e.g. `~/.asdf/*`. Host entries come first in
  `PATH`, so appending a tool root doesn't make the sandbox use it: prepend it, and drop the host's.
- **Not in this file** (they stay with the user): whether the sandbox is on, where the settings are stored, the config
  lock. A file in a repository can't switch a user's sandbox on or move itself.

### `homeDir`

Every file in `.opencode-sandbox/homeDir` is copied one way into the project's sandbox home, so `homeDir/.tool-versions`
becomes `~/.tool-versions` inside the sandbox. Tools can then change their copy; the copy is only replaced when the
source changes. Symlinks in it are ignored. Use it for tool configuration, never for secrets. Everything a tool
builds up itself (an asdf install, package caches) stays in the sandbox home, outside the repository.

### Settings that belong to the user's machine

These are plugin **options** in the user's own OpenCode config (`~/.config/opencode/opencode.jsonc`, or the file its
`extends` option names). They are not part of the project. Propose them, show the snippet, and only edit those files
after the user says yes:

| Option | Meaning |
| --- | --- |
| `forwardEnv` | Variable names always passed on, in every project, e.g. `["NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE"]` for a TLS-inspecting proxy |
| `pathDrop` | Patterns for host `PATH` entries to remove, in every project; `*` matches anything, `~` is the real home. A project can also have its own in `path.drop` |
| `pathPrepend`, `pathAppend` | Entries put in front of or behind `PATH` in every project; `~` is the **sandbox home**. Absolute host paths such as `/opt/tools/bin` can only go here, not in the project file |
| `homeLinks` | Paths in the real home that are symlinked into the sandbox home, e.g. `["~/.npmrc"]` |
| `credentialPaths` | Paths that can't be read. Replaces the default list, so repeat the defaults. A `homeLinks` path inside it is skipped |

## 3. Recipes

### A. Node project, tools from the user's machine

No `PATH` changes. Set `networkOut: ask`, allow the registry host(s) in `lists.allow`
(`^registry\\.npmjs\\.org:443$`, the company registry), leave `forwardEnvMode: off`. Mention that `pnpm install` works,
but installing global tools into the host's asdf or nvm folders fails: they are read-only from the sandbox.

### B. Sandbox-native asdf, Node and pnpm

Each project's sandbox gets its own plugins and installs inside the sandbox home.

1. Put the versions in the project's `.tool-versions` (create it if the project has none, from `.nvmrc` or
   `package.json`). It is a normal tracked file; `homeDir/.tool-versions` is only for defaults you want everywhere.
2. Put these in the `path` block of `sandbox.settings.json`, so every teammate gets them (no global option needed):

   ```json
   "path": { "prepend": ["~/.asdf/shims"], "append": [], "drop": ["~/.asdf/*"] }
   ```

   `drop` removes the host's asdf entries from `PATH`; `prepend` puts the sandbox's own shims first. Do **not** forward
   `ASDF_DATA_DIR` or other `ASDF_*` variables: asdf must use `$HOME/.asdf`, which is the sandbox home. If the user
   prefers it for all their projects, the same entries can go in their global `pathDrop` and `pathPrepend` options.
3. Allow the hosts the setup needs, in `lists.allow`: `^github\\.com:443$` (the plugin repository), `^nodejs\\.org:443$`
   (the Node downloads), `^registry\\.npmjs\\.org:443$`. The user can also answer the popups with "white-list" during the
   first run, which writes them into this file.
4. After the sandbox is on, the user (or the agent, now inside the sandbox) runs `asdf plugin add nodejs`, `asdf install`
   and installs pnpm (`corepack enable`, or the asdf `pnpm` plugin), then checks `node --version`. If a plugin needs more
   (a signature check, extra build tools), read that plugin's documentation; don't guess.

### C. A registry that needs a token

Never commit a token. Two safe ways:

- **Token from the user's environment:** put `homeDir/.npmrc` with the registry and an interpolated token,
  `//registry.example.com/:_authToken=${NPM_TOKEN}`, and add `NPM_TOKEN` to `env.allow` with `forwardEnvMode: allow`.
  Say plainly that this puts the token into the sandbox.
- **The user's own `~/.npmrc`:** a `homeLinks` entry plus removing `~/.npmrc` from `credentialPaths` (global options).
  Say plainly that anything in the sandbox can then read it.

### D. TLS-inspecting proxy (corporate CA)

If installs fail with certificate errors, the user's CA bundle variables (`NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`,
`AWS_CA_BUNDLE`) must reach the sandbox: add them to the global `forwardEnv` option. The bundle file itself is readable.

### E. A dev server

Set `networkIn: open` (on Linux this also opens the network out; mention it) and keep `localhost: true`. The browser on
the user's machine can then reach the server.

## 4. Write the files

1. Summarise the plan in plain words: the settings you will set, the hosts, the variable names, the `homeDir` files and
   the global options you propose. Ask for confirmation.
2. Write `.opencode-sandbox/sandbox.settings.json` (valid JSON, every `settings` key) and the `homeDir` files.
3. Tell the user which tracked files you made, and that the team's trust model matters: a pull that changes this file
   changes everyone's sandbox, so changes to it deserve review like CI configuration.
4. Do not commit. Leave that to the user.

## 5. Hand over to the user

You can't do these, so give them as a short numbered list:

1. Open the sandbox settings (the cube in the prompt footer, or `<leader>o`).
2. Set **Settings location** to **project-tracked** (Enter). The file you wrote is used as it is.
3. Check the rows, then turn the sandbox on with `-`. This skill disappears while it is on: that is expected.
4. Run the setup commands (recipe B, `pnpm install`, the dev server). New network hosts open a popup: `w` white-lists a
   host into the tracked file, `a` allows it for the session. Afterwards review `git diff` of
   `.opencode-sandbox/sandbox.settings.json` and commit it.
5. To change the configuration later, turn the sandbox off and run this skill again. From a plain terminal,
   `oc-sandbox -- <command>` runs a command in the same sandbox.

## 6. When something fails

| Symptom | Likely cause |
| --- | --- |
| `Operation not permitted` writing outside the project | `projectOnlyWrites`; global installs into host tool folders are blocked by design |
| A tool can't find its config or credentials | The sandbox home is empty: add the file to `homeDir`, or a `homeLinks` option |
| Certificate errors | The CA bundle variables are not forwarded (recipe D) |
| A command hangs, then fails with a network error | A host is waiting for or was refused in the popup; allow it in `lists.allow` |
| `node`, `pnpm` or `asdf` runs the host's copy, or isn't found | `PATH` still has the host entries (add `path.drop`), or the shims aren't in front (`path.prepend`), recipe B |
| A variable is missing in the sandbox | `forwardEnvMode` is `off`; list the name in `env.allow` (mode `allow`) or the global `forwardEnv` |
| A dev server can't listen | `networkIn` is `closed` |
| Settings from the file don't apply | **Settings location** is still `local`, or the file is invalid JSON (the modal shows the error) |

## Rules

- Never put secrets in a tracked file, and never read `.env` files.
- Don't loosen `blockCredentials`, `protectHooks` or `projectOnlyWrites`, and don't use `networkOut: open`, unless the
  user asks for it. If they do, say what it costs.
- Don't edit the user's OpenCode config or global options without an explicit yes.
- Keep `lists` and `env` entries exact (anchored hosts, full variable names) rather than broad.
