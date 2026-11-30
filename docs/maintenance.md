# Maintenance

## Where things live

Everything the sandbox makes lives in `~/.local/state/opencode-sandbox-mode/` and **stays after a reboot**. **Open state
folder** in the settings modal opens it in Finder (or your file manager on Linux).

| Path | What |
| --- | --- |
| `projects/<hash>.json` | A project's settings and lists (in project-tracked mode, a copy, plus the location pointer and the on/off flag) |
| `global.json` | The global allow/block lists |
| `homes/<hash>/` | A project's sandbox home |
| `homes/<hash>.sync.json` | What was last copied from the project's `homeDir` into its home |
| `mcp/<name>/<hash>/` | The folder of a sandboxed MCP server for a project |
| `run/<hash>/` (Linux) | A session's or a project's proxy socket and forwarder, removed when released |
| `live/<pid>.json` | The heartbeat of each running OpenCode (see below) |
| `sandbox.log` | Today's log: ask popups, answers, timeouts, settings reloads and errors, for troubleshooting |
| `sandbox.YYYY-MM-DD.log` | Earlier days, rotated when the first line of a new day is written. Deleted after `logRetentionDays` (7) |
| `tui.log` | Whether each OpenCode window showed a popup, for troubleshooting. Rotated and cleaned the same way (`tui.YYYY-MM-DD.log`) |

In a project, `.opencode-sandbox/` (project-tracked mode) is yours: the plugin never deletes it.

## Cleaning up

While the sandbox is off for a project, the row **Remove sandbox files for this project** (second to last) deletes that
project's home folder, its sync record, its MCP server folders, and its saved settings and lists, after you confirm.
The row is greyed out while the sandbox is on. The confirmation reminds you that the project's allow and block lists go
with it: move the entries you want to keep to the global lists first (open the project list and press `p`).

The project itself is not touched, neither is its `.opencode-sandbox` folder, nor the targets of `homeLinks` (the
symlinks in the home are removed, not followed). The next time you open the modal for the project it starts from the
defaults again. The global lists and the log are not per project; delete them from the state folder by hand, as well as
the old `mcp/<name>/` folders from before the folders were per project.

## All sandboxes

The last row, **List all sandboxes**, opens a list of every sandbox the plugin knows, also those of projects you are
not in. Each entry shows the project folder, whether the sandbox is on, and how many allow and block entries it has:

- **on in this OpenCode** (blue dot) and **on in another OpenCode** (purple dot): in use.
- **on, but no OpenCode is running it**: the saved flag says on, but nothing is using it (OpenCode was closed or
  crashed).
- **off**.
- **Yellow**: the project folder no longer exists. A **leftover home folder** is a sandbox home whose settings file is
  gone; it is yellow too.

Sandboxes in use can't be wiped. For the others, `dd` wipes the sandbox after a confirmation, as with *Remove sandbox
files for this project*, but from anywhere, so you can clean up after a project was removed. `r` refreshes the list and
`h` goes back. If you want to keep white-listed or black-listed hosts of a project that still exists, move them to the
global lists first.

How "in use" is known: every OpenCode process writes a small heartbeat file (`live/<pid>.json`, every 20 seconds) with
the projects it has the sandbox on for, and what [`oc-sandbox`](oc-sandbox.md) needs to run commands in them. A project
is in use when a fresh heartbeat of a running process lists it. The saved on/off flag alone isn't enough: it stays on
when OpenCode quits.

Each sandbox of a project that runs tools such as asdf keeps its own installs in its home, so wiping old ones also
frees disk space.
