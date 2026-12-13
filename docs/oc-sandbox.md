# Running your own commands (`oc-sandbox`)

Run your own commands in a project's sandbox from any terminal, so you don't have to run projects as your normal user.
The commands use the same sandbox, the same network settings and the same ask popups as the agent's.

```bash
oc-sandbox -- pnpm start:dev
oc-sandbox -- MY_VAR=foo pnpm test   # add variables like this
oc-sandbox                           # a shell inside the sandbox
```

## Install

Add a line like this to `~/.zshrc` or `~/.bashrc`. This is the one for a git install:

```bash
source ~/.config/opencode/configured-plugins/sandbox-mode/src/oc-sandbox-shell-exec/oc-sandbox.sh
```

If you installed the plugin from npm, OpenCode keeps the package in its own plugin folder, so the path differs. The
settings modal always shows the line with the right path for your install: select **Run your own commands** and look at
the description below the rows. Pressing enter on the row copies `oc-sandbox -- ` to the clipboard. It needs bun, or
node 24+.

## How it works

- **The project** is the one around your current folder (the deepest project that has its sandbox on). Its sandbox has
  to be on in a running OpenCode; otherwise `oc-sandbox` refuses to run. It also refuses to run inside a sandbox.
- **The same settings and lists apply.** In ask mode new hosts open the popup in the OpenCode window of that project
  (the session used last), for these commands too. "Allow" and "reject" last for that session, "white-list" and
  "black-list" are saved for the project. If you don't answer, the connection is refused but the agent isn't stopped.
- **Network in** is the project's setting: to run a dev server, allow it there (on Linux that's the linked setting).
- **Environment:** the project's [Forward ENV variables](settings.md#forward-env-variables) rules apply, and nothing
  else of your environment is passed on. Give variables as `NAME=value` in front of the command. `HOME` is the sandbox
  home and `OPENCODE_SANDBOX` is set; neither can be overridden.
- **Files and credentials** work as for the agent: the same sandbox home (so caches are shared), `homeLinks`, the config
  lock, and in project-tracked mode the `homeDir` copy. The project's `.opencode-sandbox` folder is read-only for these
  commands too.
- **Exit codes** and Ctrl-C work as you'd expect.
