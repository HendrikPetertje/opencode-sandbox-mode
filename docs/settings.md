# Settings

Open the settings with the cube in the prompt footer, `<leader>o` (the `keybind` option) or `/sandbox`. They belong to
the project of the current session and are remembered for it. Where they are stored is itself a setting: see
[Project-tracked settings](project-tracked.md).

## The modal

The keys below are for the terminal. In the desktop app everything is clicked: a row changes its setting or opens a
list, an entry opens a menu (edit, remove, move to the global list), and "Edit the ENV list" and "Open
.opencode-sandbox" are rows of their own. On the start screen a "Project" row picks the project the settings apply to.

| Key | Action |
| --- | --- |
| `j` / `k` | move |
| `gg` / `G` | top / bottom |
| `h` / `l` | change the setting |
| `space` / `enter` | change the setting, or open a list |
| `e` | edit the environment list (on the "Forward ENV variables" row) |
| `o` | open the project's `.opencode-sandbox` folder (on the "Settings location" row) |
| `-` | sandbox on / off (the power button, bottom right) |
| `?` | all shortcuts |
| `esc` | close |

The modal uses a wider dialog when the terminal is at least 124 columns wide.

## All settings

| Setting | Default | What it does |
| --- | --- | --- |
| Network out | `ask` | `open`: no limits. `ask`: only the plugin's proxy is reachable, and it asks per host. `closed`: no network, lists are ignored |
| Network in | `closed` | Commands can't listen on ports. Turn it on to run a dev server |
| Localhost | on | With network out on ask or closed, connections to this machine (dev servers, databases) still work (macOS only) |
| Project-only writes | on | Writes only inside the project, the temp folders and the sandbox home |
| Sandbox home | on | `HOME` is an empty per-project folder under `~/.local/state/opencode-sandbox-mode/homes/` |
| Protect hooks | on | `.git/hooks`, `.git/config`, `.opencode` and `.envrc` are read-only |
| Block credentials | on | `credentialPaths` can't be read or written |
| Forward ENV variables | off | Which of your environment variables the commands get. See [below](#forward-env-variables) |
| Lock opencode config edits | on | The OpenCode config can't be changed. See [Config lock](#config-lock) |
| MCP writes to project | off | Sandboxed MCP servers of this project may write to the project folder and start in it. See [MCP servers](mcp.md) |
| Settings location | local | `local` or `project-tracked`. See [Project-tracked settings](project-tracked.md) |
| Project and global allow/block lists | | See [Allow and block lists](#allow-and-block-lists) |
| PATH prepend, PATH append, PATH drop | | This project's entries for `PATH`, on top of the global options. See [`PATH`](options.md#per-project) |
| Run your own commands | | Enter copies `oc-sandbox -- `. See [Running your own commands](oc-sandbox.md) |
| Open state folder | | Opens the plugin's state folder in your file manager |
| Remove sandbox files for this project | | Only while the sandbox is off. See [Maintenance](maintenance.md) |
| List all sandboxes | | Every sandbox on the machine. See [Maintenance](maintenance.md) |

Commands in the sandbox see `OPENCODE_SANDBOX=seatbelt` (or `bubblewrap`).

## Allow and block lists

There are four lists: project allow, project block, global allow and global block. Each entry is a regex tested against
**`host:port`**, case-insensitive. For example:

```
^registry\.npmjs\.org:443$
\.githubusercontent\.com:443$
^10\.1\.2\.3:5432$
```

The proxy only sees the host and port of an HTTPS connection, never the `https://` or the path. That's why entries
match `host:port` and not URLs. Block lists win over allow lists. Project and global lists count the same.

In a list:

| Key | Action |
| --- | --- |
| `j` / `k` | move |
| `e` / `enter` | edit the entry |
| `a` | add an entry |
| `dd` | remove the entry |
| `p` | move a project entry to the matching global list |
| `h` | back to settings |

The `allow` and `deny` options in `opencode.jsonc` add to the global lists. They show greyed out in the global list
modals and can only be changed in the config file.

## The ask popup

In **ask** mode, the first connection to a `host:port` that no list matches opens a popup:

| Key | Meaning |
| --- | --- |
| `a` allow | allow this host for the rest of this session |
| `w` white-list | add `^host:port$` to the project allowlist |
| `r` reject | refuse this host for the rest of this session |
| `b` black-list | add `^host:port$` to the project blocklist |

The popup only shows in the OpenCode window that has the session open, also while you're looking at one of its
subagents. If you're on another session in that window, you get a notification instead; clicking it opens the session
and the popup appears there.

Other connections to the same host wait for the same answer. If you don't answer within `askTimeoutSeconds` (20 by
default):

1. The connection is refused, so the command fails.
2. The agent is stopped. (Not for connections from your own `oc-sandbox` commands or from MCP servers with no call in
   flight: those are refused only.)
3. You get a notification.

The popup closes, and the next connection to that host asks again. Prompt the agent again to retry. If a tool gives up
on a connection faster than you can answer, add its host to a list in advance with `a` in the list modal.

`webfetch` runs inside OpenCode, but its host goes through the same setting, lists and popup. With network out on
closed it is denied. `websearch` isn't covered.

## One sandbox per session

Settings and lists are per project, but each session (with its subagents) gets its own sandbox runtime: its own proxy
and its own allow/reject answers. The sandbox home folder is shared by all sessions of a project, so caches survive.

A session's runtime is released when you close its tab. Runtimes of tabs closed while OpenCode wasn't watching (a
crash, quitting OpenCode) are released after two hours without network use or shell commands.

Your own `!` shell commands in OpenCode aren't tied to a session either. In ask mode they use the project's proxy, like
[`oc-sandbox`](oc-sandbox.md): new hosts open the popup in the session used last in that project, and if you don't
answer, the connection is refused but the agent isn't stopped.

## Forward ENV variables

Sandboxed commands (the agent's, and your `oc-sandbox` ones) don't get your whole environment. They get a **baseline**
(`PATH`, `TERM`, `COLORTERM`, `NO_COLOR`, `FORCE_COLOR`, `LANG`, `LC_*`, `TZ`, `USER`, `LOGNAME`, `SHELL`, `TMPDIR`),
plus the global [`forwardEnv`](options.md#forwardenv) option, plus what the project's **Forward ENV variables** setting
adds. Enter, `h` and `l` cycle it:

- **off** (default): nothing more.
- **on: whitelist**: also the variables that match the whitelist.
- **on: blacklist**: everything except the variables that match the blacklist.

Press `e` on the row to edit the list of the mode that is on (`a` add, `e` edit, `dd` remove). `e` does nothing while
it is off. Both lists are kept per project, so cycling between the modes doesn't lose either. Entries are variable
names, case-sensitive, with `*` allowed at the start or the end: `AWS_*`, `*_TOKEN`.

The global `forwardEnv` option is for things that depend on your own setup, such as your CA bundle. It applies in every
project and every mode, is never copied into a project's lists, and a project blacklist still wins over it.

`HOME`, the proxy variables and `OPENCODE_SANDBOX` are set by the sandbox. Variables starting with `OPENCODE_` are never
passed on (they can carry OpenCode's server password). The command is started with `env -i`, so nothing else leaks in.
`PATH` can also be filtered and extended, with the global [`pathDrop`, `pathPrepend` and `pathAppend`](options.md#path)
options and per project (**PATH prepend**, **PATH append**, **PATH drop**).

## Config lock

With **Lock opencode config edits** on, these are read-only for the agent:

- the OpenCode config folder (`~/.config/opencode`, or `$OPENCODE_CONFIG_DIR`), also when it is the project
- this plugin's state folder (it holds the on/off flag)
- the project's `opencode.json`, `opencode.jsonc` and `.opencode`
- the targets of `homeLinks`

Shell commands are blocked by the OS sandbox itself (a deny rule placed after the project-write allow, so it holds
inside the project and through `homeLinks` symlinks; `--ro-bind` on Linux). OpenCode's `edit`, `write` and patch tools
run outside the sandbox, so the plugin denies them through the permission check. The sandbox home inside the state
folder stays writable.

The lock is never stored. It is on whenever the sandbox is turned on and after every OpenCode start; switching it off in
the settings modal is a deliberate step each time. Add `service.json` (the server password, which can drive the
plugin's RPC) to `credentialPaths` so a shell command can't read it.

The project's `.opencode-sandbox` folder is protected separately and always: see
[Project-tracked settings](project-tracked.md#read-only-while-the-sandbox-is-on).
