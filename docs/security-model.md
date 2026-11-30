# Security model

## What is sandboxed

- **The agent's `shell` tool**, and OpenCode `!` commands (they go through the same hook; with no session they use the
  project's proxy, like `oc-sandbox`).
- **Your own commands**, through [`oc-sandbox`](oc-sandbox.md).
- **Local MCP servers**, only the ones you list in [`sandboxMcp`](mcp.md).
- **`webfetch`**: it runs inside OpenCode, but its host goes through the same network setting, lists and popup.

Not sandboxed: OpenCode itself, its file tools (`read`, `edit`, `write`, …, see below), `websearch`, remote MCP servers
and MCP servers started through a container runtime.

## What the sandbox protects

| Threat | Protection |
| --- | --- |
| Writes outside the project | Only the project, the temp folders and the sandbox home are writable (Project-only writes) |
| Reading credentials | `credentialPaths` can't be read or written |
| Leaking secrets through the environment | Commands start from a clean environment (`env -i`) with only the baseline, `forwardEnv` and what the project allows |
| Reaching the network | `ask`: only the plugin's proxy is reachable, with per-host popups and lists. `closed`: no network |
| Weakening the sandbox itself | The OpenCode config, the plugin's state folder and the project's `.opencode-sandbox` are read-only for shell commands and for the agent's file tools |
| Git hooks and config as an escape | `.git/hooks`, `.git/config`, `.opencode` and `.envrc` are read-only (Protect hooks) |
| Using OpenCode's server password | Put `service.json` in `credentialPaths`; `OPENCODE_*` variables are never passed on |

## What it does not protect

- **Reading most of your disk.** The sandbox denies writes and credential reads, not reads in general. Anything not in
  `credentialPaths` is readable by a sandboxed command.
- **Variables you choose to forward.** A blacklist forwards everything it doesn't name, so secrets in your environment go
  with it.
- **Ask only covers proxy-aware tools.** The sandbox sets `HTTP(S)_PROXY`, `ALL_PROXY` (SOCKS5) and their lowercase
  forms. Tools that ignore them can't reach the network at all; nothing gets past without being checked.
- **Unix sockets stay open on macOS**, for DNS and local services. That includes the podman/docker socket, if your
  user can reach it.
- **Seatbelt is deprecated by Apple.** It still works and is what Chromium and Claude Code use. Some tools (browsers,
  podman) need extra paths or don't work in it.
- **Project-tracked settings are trusted.** Whoever can commit to the repository can change the sandbox of everyone who
  tracks its settings. See [Project-tracked settings](project-tracked.md#trust).
- **OpenCode's file tools** run outside the sandbox. See below.

## Files outside the project

The sandbox only contains shell commands. OpenCode's file tools (`read`, `edit`, `write`, …) run outside it, so for those
it depends on whether auto-mode is loaded. Without auto-mode, or with auto-mode off, OpenCode's own `external_directory`
rules apply unchanged. The plugin only adds its own denies: the config lock and the read-only `.opencode-sandbox`.

## Works with auto-mode

[auto-mode](https://github.com/HendrikPetertje/opencode-auto-mode) supports sandbox-mode. When both are loaded and the
sandbox is on for a project:

- **File tools reaching outside the project always ask you.** auto-mode doesn't review them or allow them on its own.
- **Shell commands are still reviewed.** The reviewer is told the project is sandboxed, so it asks you about anything
  that reads or changes things outside the project. It only denies what it would deny anyway. MCP tools (memory,
  docs, …) are reviewed as usual.
- **Sandbox denies stand.** When the sandbox refuses a `webfetch` host, auto-mode doesn't override it.
- **Its log says why.** These decisions show up with the source `sandbox` in auto-mode's modal and log.

Nothing to configure: auto-mode picks this up as soon as both plugins are loaded. With auto-mode turned off, OpenCode's
own rules apply.

## Platform notes

### macOS

Seatbelt filters connections, so network in and out are independent, and the Localhost setting lets commands reach
dev servers and databases on the machine even with network out on ask or closed.

### Linux

bubblewrap gives the sandbox its own network namespace instead of filtering connections, which changes a few things:

- **Network in and out change together.** With network out on open, the sandbox shares the machine's network both
  ways. With ask or closed, it has no network, so nothing can connect in either. Changing one setting changes the
  other, and the modal explains this under the list.
- **Localhost is the sandbox's own.** Dev servers and databases on the machine aren't reachable with network out on ask
  or closed, so the Localhost setting doesn't apply.
- **Ask mode uses a bridge.** The proxy also listens on a unix socket that's mounted into the sandbox. A small
  forwarder inside the sandbox, run with `python3` or `node` (whichever the machine has), connects the proxy port to it.
  With neither installed, ask acts as closed and the modal says so.
- **A missing `.opencode-sandbox` folder** can't be mounted read-only. Make it (switching to project-tracked does) if
  you need it protected.

## When the sandbox can't start

At the first tool call of each session in a sandboxed project, the plugin checks that `sandbox-exec` or `bwrap` works.
If it doesn't:

1. You get a notification with the reason.
2. That first tool call waits `failDelaySeconds` (4 by default), so you can press `esc` to stop the agent.
3. After that, commands run **without** the sandbox for the rest of the session, and the cube turns red.

A new session checks again. MCP servers in `sandboxMcp` fail closed instead: they are disabled rather than started
outside the sandbox. A command that was meant to be sandboxed but couldn't be wrapped doesn't run (exit code 126).

## Smaller things to know

- **Sandbox home:** git and other tools won't see your real dotfiles. Git needs `user.name`/`user.email` in the repo,
  turn the setting off, or share specific paths with `homeLinks` or [`homeDir`](project-tracked.md#homedir).
- **Without sandbox home**, `zsh -c` still reads `~/.zshenv`. If that file is inside a credential path, every command
  prints a permission error.
- **Host tools on `PATH`.** `PATH` is passed on as it is, so tools installed under your home (asdf, nvm) still run from
  there, read-only. Installing into them from the sandbox fails. To use the sandbox's own copies instead, see the
  [`PATH` options](options.md#path).
- **A tracked `PATH`.** A project's own `PATH` lists (in project-tracked settings) may only add entries inside the
  sandbox home or the project, never an absolute host path, so a repository can't put a directory of its choice in
  front of your tools. It can still point at a directory inside the project, which the agent can write.
