# sandbox-mode

An OpenCode V2 plugin that runs your agent's shell commands, and your own, in an OS sandbox: Seatbelt (`sandbox-exec`)
on macOS, bubblewrap on Linux. No containers, no images, no daemon. It's opt-in per project.

- **Per-project sandbox you control from the TUI.** Network, writes, credentials, environment variables and more, all
  changeable per project from a settings modal.
- **Network "ask" mode.** A popup for each new host, with per-project and global allow/block lists.
- **Your own commands too.** `oc-sandbox -- pnpm start:dev` runs in the same sandbox from any terminal, with the same
  network popups, so you can develop in the sandbox instead of as your normal user.
- **Clean environment.** Commands only get the environment variables you allow.
- **Shareable.** Project-tracked mode keeps a project's settings and a sandbox home template in the repository, so a
  team shares one sandbox setup.
- **A locked-down sandbox.** A poisoned agent can't weaken the sandbox: the OpenCode config and the sandbox's own
  settings are read-only for it.

Inspired by [Hamza-Abili/opencode-sandbox](https://github.com/Hamza-Abili/opencode-sandbox). It has moved a long way
from that idea: every setting is per project and lives in the TUI, outgoing network can be **ask**, and the sandbox
is also a place for you to work in, not only for the agent.

## Requirements

- OpenCode 2.6.4 or newer (see [Compatibility](#compatibility))
- macOS (Seatbelt ships with the OS), or Linux with
  [bubblewrap](https://github.com/containers/bubblewrap) (`apt install bubblewrap`). Ask mode on Linux also needs
  `python3` or `node` (see [Linux](docs/security-model.md#linux)).
- A Nerd Font in your terminal, for the icons
- Optional: the [auto-mode](https://github.com/HendrikPetertje/opencode-auto-mode) plugin, which supports sandbox-mode
  (see [auto-mode](docs/security-model.md#works-with-auto-mode))
- Optional, for `oc-sandbox`: bun, or node 24+

## Compatibility

Version 2.0 needs **OpenCode 2.6.4 or newer**. Check yours with `opencode --version`.

- The server and terminal parts use `@opencode/plugin` 2.6 (`peerDependencies` says `^2.6.4`).
- The desktop part is written for the Rust desktop app (plugin contract 1.22, OpenCode 2.6.x). OpenCode dropped the
  Electron `@opencode/plugin/gui` API in 2.6, and the desktop app no longer loads Electron GUI bundles, so the
  desktop part of version 1.x does nothing there.
- On an older OpenCode, stay on version 1.x (git tag `v1.0.1`, or `@hendrikpeter/opencode-sandboxmode@1`).

## Installation

Pick one of the two ways, then register it as described below and restart OpenCode.

### From npm

The package is published as [`@hendrikpeter/opencode-sandboxmode`](https://www.npmjs.com/package/@hendrikpeter/opencode-sandboxmode)
and ships with the desktop part already built. OpenCode installs npm plugins natively: list the package in the
`plugins` field of `opencode.jsonc` (see below). To pin a version, use `@hendrikpeter/opencode-sandboxmode@x.y.z` as the
package name.

### From git (clone or submodule)

```bash
cd ~/.config/opencode
git submodule add https://github.com/HendrikPetertje/opencode-sandbox-mode.git configured-plugins/sandbox-mode
# or, without submodules:
git clone https://github.com/HendrikPetertje/opencode-sandbox-mode.git configured-plugins/sandbox-mode
```

Don't put it in `plugins/`: OpenCode auto-loads every directory there **without options**. OpenCode loads the
TypeScript of the server and terminal parts directly, so they need no build; only the desktop part does (see
[Desktop app](#desktop-app)). Run the tests with `bun test` in the plugin folder.

Register it in `opencode.jsonc`. Every option is optional:

```jsonc
"plugins": [
  {
    // from git: "./configured-plugins/sandbox-mode"
    "package": "@hendrikpeter/opencode-sandboxmode",
    "options": {
      "networkOut": "ask"
    }
  }
]
```

The settings-like options are the **defaults for projects you haven't opened yet**. Once a project exists, its
settings are whatever you last picked in the TUI. See [Options](docs/options.md) for all of them, including the
machine-specific ones (`credentialPaths`, `homeLinks`, `forwardEnv`) and how to keep those in a git-ignored file.

## Quick start

1. Open a project in OpenCode.
2. Click the cube in the prompt footer, press `<leader>o` or run `/sandbox`.
3. Press `-` to turn the sandbox on for this project.
4. Ask the agent to run something. In the default **ask** mode a popup appears the first time a command connects to
   a host; answer it, or add hosts to the allowlist up front.

The cube in the prompt footer shows the state: foam outline = on, grey crossed-out = off, red = on but the sandbox
couldn't start (see [When the sandbox can't start](docs/security-model.md#when-the-sandbox-cant-start)).

## What you get by default

| Setting | Default | |
| --- | --- | --- |
| Network out | `ask` | Only the plugin's proxy is reachable, and it asks per new host |
| Network in | `closed` | Commands can't listen on ports |
| Project-only writes | on | Writes only inside the project, the temp folders and the sandbox home |
| Sandbox home | on | `HOME` is an empty per-project folder, so your dotfiles stay out |
| Block credentials | on | `~/.ssh`, `~/.aws` and similar can't be read or written |
| Forward ENV variables | off | Only a baseline of variables (`PATH`, `TERM`, `LANG`, …) is passed on |
| Lock opencode config edits | on | The agent can't change OpenCode's config, or the sandbox's own settings |

Every setting, with the keys of the modal, is in [Settings](docs/settings.md).

## Desktop app

The plugin also has a part for OpenCode Desktop (OpenCode 2.6.4 or newer): a cube button in the session header (the
titlebar on the start screen) opens the settings dialog: a table of settings (click a row to change it), the
allow/block/ENV/PATH lists (click an entry to edit, remove or move it) and all sandboxes with wipe. On the start screen
the dialog starts with a project row: pick one of your recent projects, and the settings you make apply to that
project, also once you open a session in it. A hotkey chord from the `keybind` option (for example `mod+shift+o`; the
`<leader>` forms are terminal only) and `/sandbox` open it. With network out on `ask`, a new host opens a dialog (allow /
reject once, always allow / block, with a countdown) for the session on screen, plus a system notification.

From npm the bundle is included. From git, build it once (the bundle `gui/init.js` is not committed):

```bash
cd ~/.config/opencode/configured-plugins/sandbox-mode
bun install && bun run build
```

Restart OpenCode after a build; the plugin's `gui/plugin.toml` is what the desktop app loads.

## Documentation

| | |
| --- | --- |
| [Settings](docs/settings.md) | The modal, every setting, allow/block lists, the ask popup, forwarded environment variables, the config lock |
| [Running your own commands](docs/oc-sandbox.md) | `oc-sandbox`: install, usage, how it relates to the agent's sandbox |
| [Project-tracked settings](docs/project-tracked.md) | Keep settings in the repository, the `sandbox-project-config` skill that sets it up with an assistant, and the `homeDir` template for the sandbox home |
| [MCP servers](docs/mcp.md) | Run local MCP servers inside the sandbox |
| [Options](docs/options.md) | Every plugin option, and recipes (`~/.npmrc`, CA bundles, a git-ignored config file) |
| [Security model](docs/security-model.md) | What the sandbox protects and what it doesn't, Linux differences, auto-mode, failure behaviour |
| [Maintenance](docs/maintenance.md) | Cleaning up, listing all sandboxes, the files on disk, logs |

## Development

`bun install`, then `bun run verify` (typecheck, Biome, tests, desktop build and a dependency check). The file map, the
flows and how releases are made are in [OUTLINE.md](OUTLINE.md), which is written for people (and agents) working on the
plugin.

## License

MIT
