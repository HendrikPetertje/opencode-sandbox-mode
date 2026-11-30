# Project-tracked settings

By default a project's settings and lists live in the plugin's state folder (`~/.local/state/opencode-sandbox-mode/`).
With **Settings location** on **project-tracked** they live in the project instead, so a team can share them in source
control:

```
.opencode-sandbox/
  sandbox.settings.json   the settings and lists
  homeDir/                files copied into the sandbox home
```

Enter, `h` and `l` on the row switch between the two. `o` opens the folder.

## What happens when you switch

- **To project-tracked:** the current settings, lists and environment lists are copied into a new
  `sandbox.settings.json` when there is none, and `homeDir` is made. An existing file (a teammate's) is used as it is
  and not rewritten.
- **Back to local:** the current settings stay as they are in the state folder.

## What is in the file

The settings of the modal, the host allow/block lists, and the environment whitelist and blacklist.

Not in it:
- whether the sandbox is on (that is yours);
- the location setting itself. The state folder keeps that pointer, so a repository can't switch itself on;
- the config lock;
- the plugin options (`credentialPaths`, `homeLinks`, `forwardEnv`, …), which stay in your OpenCode config.

Changes are picked up on the next command or modal refresh, so a `git pull` or an edit by hand takes effect without
restarting. A broken file is logged and the modal shows the error; the last good settings stay in force.

Only `.json`, no comments: the plugin rewrites the file when you change a setting or answer "white-list" in a popup.

## Read-only while the sandbox is on

The whole `.opencode-sandbox` folder, `homeDir` included, can't be changed by the agent's shell, by its file tools or by
your `oc-sandbox` commands. That includes creating, renaming and replacing files in it. The plugin itself and your own
editor can still write it. Turn the sandbox off to let the agent change files there.

On Linux a folder that doesn't exist yet can't be protected until it exists.

## Trust

Settings in a repository are written by whoever can commit to it. After a pull, someone else's change (say
`networkOut: open`, or a blacklist that forwards your secrets) applies to everyone who tracks the project's settings,
and the plugin doesn't ask for confirmation. Review changes to this file like you review CI configuration. This is
meant for teams that already do that.

## `homeDir`

Files in `.opencode-sandbox/homeDir` are **copied** into the project's sandbox home, one way: nothing in the home goes
back. A file is copied when the home doesn't have it or when the source changed since the last copy, so tools can
change their own copy in between. Use it for a `.zshrc`, `.gitconfig`, `.tool-versions` or tool configuration you want
to version. Everything else the sandbox accumulates (an asdf install, package caches) stays in the sandbox home and
out of the repository.

- Only in project-tracked mode, and only with **Sandbox home** on.
- It wins over `homeLinks` at the same path. A link in the home is replaced by the copy, never written through.
- Symlinks in `homeDir` are ignored, and a symlinked folder in the home is skipped.
- The agent can't change `homeDir` while the sandbox is on. Anything in it is reviewed by you, like other files in the
  repository.
