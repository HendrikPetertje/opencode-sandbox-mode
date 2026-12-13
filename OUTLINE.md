# OUTLINE (for AI agents)

Read this before changing the plugin. It explains how the files fit together,
the flows, the decisions behind them, and the traps. User-facing docs are in
`README.md` (overview, install, quick start) and `docs/` (settings, oc-sandbox,
project-tracked settings, MCP, options, security model, maintenance). Keep them
in step with behaviour changes: a setting or option is documented in
`docs/settings.md` or `docs/options.md`, and a limit in `docs/security-model.md`.

## What it is

An OpenCode **V2** plugin (`@opencode/plugin` 2.3.x, V1 is not supported) that
runs the agent's `shell` tool inside an OS sandbox: Seatbelt (`sandbox-exec`)
on macOS, bubblewrap (`bwrap`) on Linux. Opt-in per project. Three halves from one
package (`package.json` `exports`: `.` -> `index.ts`, `./tui` -> `tui.tsx`, `./gui-experimental` -> `dist/gui-experimental.cjs`, built from `gui.tsx`):

- **Server half** (`index.ts`): wraps shell commands (`shell.hook("create.before")`),
  runs one network proxy per session for "ask" mode, checks `webfetch` hosts,
  keeps OpenCode's config read-only (the config lock), optionally wraps local MCP
  servers (`sandboxMcp`), stores settings, serves the RPC.
- **TUI half** (`tui.tsx`): footer cube icon, settings modal with list editors,
  the "ask" popup, notifications. It has **no access to server options or
  state** and talks to the server only through the RPC in `src/rpc.ts`.
- **GUI half** (`gui.tsx`, OpenCode Desktop): header/titlebar cube and the settings dialog. See "Desktop GUI half".

Registered in `~/.config/opencode/opencode.jsonc` as
`{ "package": "./configured-plugins/sandbox-mode", "options": { ... } }`, before
auto-mode (plugin order = footer icon order). It lives in `configured-plugins/`,
not `plugins/`: OpenCode auto-loads every directory under `plugins/` **without
options**. It's a git submodule (`HendrikPetertje/opencode-sandbox-mode`); the
user commits and pushes himself (GPG signing), agents never commit.

## File map

| File | Role | Imports from |
|---|---|---|
| `index.ts` | Server plugin: shared state, sessions and runtimes, the `decide` network pipeline, proxies, RPC handlers, hooks, idle sweep, `sandbox.log`. | everything in `src/` |
| `tui.tsx` | TUI plugin: `FooterIcon`, `Modal` (settings, list and all-sandboxes views), `AskPopup`, event listeners, tab-close tracking, keymaps, colours. | `src/rpc.ts`, `src/options.ts` (types), `src/patterns.ts` (`isValid`), `src/sandboxes.ts` (type `SandboxInfo`). No Node/filesystem access: folders are opened and `tui.log` is written by the server through RPC. |
| `src/options.ts` | `parseOptions` (plugin options -> `Options`; `defaults` are the settings for projects not seen yet), `ProjectSettings`, `SETTING_ROWS` (modal rows incl. list rows `list:<scope>:<kind>` and the action row `openState`), `adjust` (h/l/space), `linkNetwork` (Linux: in follows out), `DEFAULT_CREDENTIALS`, `resolveOptions` (reads the jsonc file named by the `extends` option; its keys win over the inline ones; `stripJsonc`), `lockConfig` (a setting that is never stored), `mcpProjectWrite`, `fillSettings` (defaults for keys a cached older state lacks), `homeLinks`, `sandboxMcp` entries (`{ name, args }`). | `paths.ts` |
| `src/state.ts` | `homeDir`, `mcpDirsOf`, `hasProjectFiles` and `removeProjectFiles` (home + MCP folders + `projects/<hash>.json` for one project; symlinks are removed, not followed). Sync JSON files: `projects/<hash>.json` (`{ directory, settings, lists }`) and `global.json` (`{ allow, deny }`). Atomic writes (tmp + rename). | `paths.ts` |
| `src/patterns.ts` | Allow/block entries are **regexes on `host:port`**, case-insensitive, compiled once (`compile` cache). `judge`: block wins, then allow, else `ask`. `exact(target)` = escaped `^host:port$` (what the popup saves). | - |
| `src/proxy.ts` | Forward proxy on `127.0.0.1:<random>` (plus an optional unix socket): HTTP `CONNECT`, plain HTTP with absolute URLs (rewritten to origin form, `Connection: close`), SOCKS5 CONNECT. Calls `decide(target)` per connection before connecting. | - |
| `src/backend.ts` | `Backend` per OS: `probe()` (does the sandbox start?), `wrap(spec)` (the command string), `supportsAsk`, `linkedNetwork`. `seatbeltProfile` builds the SBPL profile; `bwrapArgs` the bwrap flags. | `bridge.ts`, `paths.ts` |
| `src/bridge.ts` | Linux ask mode: forwarder source (python3, else node), `findForwarder`, `prepareBridge`, `bridgePrelude` (shell snippet that starts the forwarder, waits for a ready file, then `exec "$0" -c "$1"`). | - |
| `src/paths.ts` | `stateDir()` (respects `XDG_STATE_HOME`), `projectHash`, `expandHome`, `real` (resolves symlinks of the nearest existing parent; Seatbelt needs `/private/var`, not `/var`), `isInside`, `configDir`, `lockedPaths` (what the config lock protects), `linkIntoHome` (symlinks `homeLinks` into the sandbox home). | - |
| `src/rpc.ts` | `Rpc.define`: methods `state`, `toggle`, `setSetting`, `listAdd`, `listEdit`, `listRemove`, `listPromote`, `answer`, `release`, `removeFiles` (this project), `sandboxes` (list all), `removeSandbox` (by hash; refuses live ones); events `changed`, `ask`, `failed`, `halted`. Loose `{type:"object"}` schemas. | `@opencode/plugin/rpc` |
| `src/sandboxes.ts` | All sandboxes on the machine: per-process heartbeat files (`live/<pid>.json`: pid, time, projects with the sandbox on; `writeLive`, `readLive` drops dead or stale ones), `listSandboxes` (from `projects/*.json` and `homes/*`; `SandboxInfo`: exists, enabled, here/elsewhere/live, counts), `countSandboxes`. Used by the `sandboxes` and `removeSandbox` RPCs and the list view in the modal. | `paths.ts`, `state.ts` |
| `src/mcp.ts` | Wraps local MCP servers: `matchesName` (`*` globs), `sandboxServer` (backend `wrapArgv` around the server's argv, HOME = `state/mcp/<name>/<project hash>`, cwd = HOME, or the project with `mcpProjectWrite` (then the project is the writable folder, `protectHooks` is on and the lock still covers `.opencode` and `opencode.json(c)`), proxy env incl. `NODE_USE_ENV_PROXY=1`, `args` appended), `proxyEnv` (also used for shell commands). Network is `ask` through the project's proxy, or `closed` without a proxy port. | `backend.ts`, `paths.ts` |
| `src/oc-sandbox-shell-exec/` | **Everything for `oc-sandbox`** (commands you run from your own terminal). `config.ts`: all names, texts and knobs (command name, prefix, env allowlist, usage, install line, the guide the modal shows); the TUI and server read them from here. `index.ts`: `ExternalProject` (what a heartbeat publishes per project), `readExternal`, `parseArgs`, `pickProject`, `invocation` (spec + clean env), `run` (the command). `cli.ts`: entry (`run` + exit code). `oc-sandbox.sh`: the sourced shell function (bun, else node 24). Its tests: `index.test.ts`. The server side (per-project proxy, `decideExternal`, the `external` part of the heartbeat) is in `index.ts`. | `backend.ts`, `bridge.ts`, `mcp.ts` (`proxyEnv`), `options.ts`, `paths.ts`, `sandboxes.ts`, `state.ts` |
| `src/env.ts` | "Forward ENV variables" and `PATH`: `BASE_ENV` (the baseline), `NEVER_ENV` (`OPENCODE_*`), `isValidEnvPattern`, `envMatches` (`*` at the start/end, case-sensitive), `forwardedEnv(source, { mode, allow, deny, always })`, and `filterPath(PATH, { drop, prepend, append }, { sandbox, real })` for the global `pathDrop`/`pathPrepend`/`pathAppend` options (drop patterns: `*` anywhere, `~` = real home; prepend/append: `~` = sandbox home; deduplicated; runs after `forwardedEnv`, and an explicit `PATH=` on the `oc-sandbox` line skips it). Used by the shell hook and by `oc-sandbox` (the heartbeat's `external.path`). Off = baseline + global `forwardEnv`; allow adds matches; deny = everything except matches (baseline stays, so a blacklist wins over the global list but not over the baseline). | - |
| `src/project-tracked.ts` | Project-tracked mode: paths (`.opencode-sandbox/`, `sandbox.settings.json`, `homeDir/`), `readShared` (sanitizes: known keys and valid values only), `writeShared` (atomic, also makes `homeDir`), `sharedMtime`. `LOCAL_ONLY` keys (`enabled`, `lockConfig`, `storage`) never go in the file. | `env.ts`, `options.ts` |
| `src/home-sync.ts` | `syncHomeDir` / `syncProjectHome`: copies `homeDir` files into the sandbox home one way. Manifest (`homes/<hash>.sync.json`, outside the home) holds `size:mtime` of what was copied; a file is copied when missing or when its source signature changed. Never follows symlinks (source symlinks are skipped; a symlink in the home is replaced at a file's place, and a symlinked folder makes the file skip), because it runs outside the sandbox. | `state.ts`, `project-tracked.ts` |
| `src/config-skill.ts` | The `sandbox-project-config` skill: `loadConfigSkill` parses `skills/sandbox-project-config/SKILL.md` (frontmatter `name`/`description`, body = content; `path` is the file). `index.ts` registers it with `ctx.skill.transform` only while the sandbox is **off** for this copy's location (`project(fallbackDir())`), removes it when on, and `toggle` calls `reloadSkills` on every live copy (each location has its own skill list, like MCP). The test checks that the skill text still names every shared setting, value and option, and that its JSON example is valid, so changing those means updating the skill. | `project-tracked.ts` |
| `src/logs.ts` | `appendLog` (used by `log()` in `index.ts` and `tuiLog` in `tui.tsx`): one current file per log, rotated when a line of a new day is written (the old file becomes `<name>.YYYY-MM-DD.log`, named after its last write; an already existing dated file is never overwritten), then `cleanLogs` deletes the plugin's own dated files that are `logRetentionDays` or more days old (7 keeps today plus 6 days; 0 keeps all). The day each file was last checked is cached, so a line costs one comparison. | `paths.ts` |
| `src/sandbox.test.ts` | `bun test`: patterns, options, profiles, proxy (CONNECT, SOCKS5), a live Seatbelt run on macOS. | pure modules |

## Desktop GUI half (`gui.tsx`)

Experimental desktop API (`./gui-experimental`, https://opencode.ai/docs/build/plugins/gui). Same pattern as
auto-mode (see its OUTLINE: build, loading gotchas, layout rules). Only the cube and the modal are ported.

- **Entry points:** `Slot` `session.header` (icon button, cube / crossed cube, `pressed` while on), `TitlebarItem` on the
  start screen only, `Command` `/sandbox`. Icons are declared SVGs (`gui/icons/cube*.svg`, `ctx.icons`).
- **Modal** (`ctx.dialogs.open` + `ctx.ui.Dialog`, `x-large`): three views in one component: settings, list editor
  (`view`), all sandboxes (`sbx`). Sub-dialogs (`ctx.dialogs.prompt` / `confirm`) stack on top, so the modal is **not**
  closed and reopened like in the TUI; `subOpen` makes the document key handler ignore keys meanwhile.
- **Controls:** booleans are `ui.Switch`, `networkOut` / `networkIn` / `forwardEnvMode` / `storage` are `ui.Select`
  (`CHOICES`), the rest is text that acts on click. On Linux `networkIn` and `localhost` stay text (linked network).
- **Keys** on `document` (so footer clicks don't lose them): `j k gg G ctrl+d/u`, `h l space enter e o r a p dd -`;
  back in sub views is the top-left arrow button and `Backspace` (`h` still works but is not advertised).
- **Server additions for the windows (TUI and GUI):** the `state` payload carries `stateDir`, `stateDirLabel` and `command` (`name`, `prefix`,
  `placeholder`, `guide`), because a window has no filesystem/env. `setSetting` accepts `value` (exact value, used by
  the dropdowns; loops `adjust` so the Linux network linking still applies) next to `step` (TUI cycling).
- **Window code can't use Node:** only pure modules are imported at runtime (`patterns.ts`, `env.ts` validators);
  open-folder uses `ctx.desktop.reveal` (falls back to copying the path), clipboard `ctx.system.copy`.
- **Windows never touch the machine:** the RPC `openFolder` (only `state` or `tracked`, never an arbitrary path) and
  `log` exist so the TUI and the GUI follow the same access pattern: anything that needs Node runs on the server.
- **Ask dialog:** like the TUI's `syncAsks`, `apply` diffs `state.asks` for the current session into an `asks` signal;
  fresh ones notify (`ctx.attention.notify`, `id` = ask id so one window notifies), `showNextAsk` opens one
  `ctx.dialogs.open` dialog for an ask whose session (or root) is on screen, and a 500 ms ticker drives the countdown and
  re-checks after a session switch. Gone asks close their dialog (also when another window answered). Closing with
  escape adds the ask to `dismissed`: it isn't reopened, the server refuses it on timeout. `failed` / `halted` are toasts.
  Layout traps: the dialog is `size="fit"` (`large` left empty space) with one content box `width: min(520px, 70vw)`,
  `max-width: 100%`, `overflow: hidden` and `overflow-wrap: anywhere` on the command (a plain fixed-width spacer made the
  body scroll sideways). Buttons are a centred, wrapping flex row at their natural width: no grid, no full-width buttons.
- **Not ported:** releasing a runtime on tab close (the 2 h idle sweep does it).

## Concepts

- **Project** = the session's `location.directory`. Settings and the project
  allow/block lists are per project.
- **Runtime** = per **root session** (subagents share their root's): its proxy,
  its one-off (a)llow/(r)eject answers (`once`), `lastUsed`. Released when the
  session's tab closes (TUI -> `release`), or by the idle sweep. The sandbox
  HOME is **per project**, not per runtime (the user chose that so caches
  survive).
- **Lists**: project allow/deny (`projects/<hash>.json`), global allow/deny
  (`global.json`), and read-only global entries from the `allow`/`deny`
  options. All count the same; block always wins.

## Flows

### A shell command (the main flow)

1. `tool.hook("execute.before")` (has `sessionID`): `sessionInfo` resolves
   directory and root session; a `shell` call is recorded in `shared.running`
   with its command and time. First tool call of a root session in an enabled
   project runs `probe()` (see "When the sandbox can't start").
2. `shell.hook("create.before")` (has only `command`, `cwd`, `shell`, `env`, no
   session): `shellOwner(cwd)` takes the **oldest unmatched** running shell call
   whose project contains the cwd (within 30 s). No match = not an agent call
   (the user's `!` command): project = deepest known session directory around
   the cwd, no session. In ask mode such a command uses the project's proxy (`externalProxy`, the one `oc-sandbox`
    uses; Linux: `externalDir` for the bridge), whose asks go to the project's session used last (`decideExternal`, quiet).
3. Project disabled, or `shared.problem` set -> return (command runs normally).
4. Build a `Spec`: settings, synthetic HOME (`homes/<projectHash>`; project-tracked: `syncProjectHome` copies `homeDir` in
   after `homeLinks`), credential/extra paths (from the **current** options), `readOnlyDir` (`.opencode-sandbox`).
   The environment is rebuilt with `forwardedEnv({ ...process.env, ...event.env })`, plus `HOME`, the proxy variables
   and `OPENCODE_SANDBOX`, replaces `event.env`, and the command becomes `/usr/bin/env -i 'K=V' … <wrapped>`
   (whether `event.env` holds only overrides or everything, the result is the same).
5. Ask mode with a session: `proxyFor(runtime)` -> sets (in the new env) `HTTP(S)_PROXY`,
   lowercase forms, `npm_config_*proxy`, `ALL_PROXY=socks5h://…`, `NO_PROXY`
   (localhost when that setting is on). Linux also gets `spec.bridge`.
6. `event.command = backend.wrap(spec)`, `env.OPENCODE_SANDBOX=<backend>`.
   Any exception -> the command becomes an `exit 126` with a message
   (**fail closed**: never run unwrapped by accident).
7. `tool.hook("execute.after")` removes the running entry.

### A network connection in ask mode (`decide`)

`decide(rootSessionID, "host:port", command?)`:

1. Project disabled or network out `open` -> allow; `closed` -> deny.
2. `judge` against project + global + config lists -> allow / deny.
3. The runtime's `once` answer -> that.
4. An open ask for the same session + target -> wait for it (one popup per host).
5. Otherwise create an `Ask`, log it, emit `ask`, start the timeout
   (`askTimeoutSeconds`, default 20):
   - Answer (`answer` RPC): `allow`/`reject` -> `once`; `whitelist`/`blacklist` ->
     `exact(target)` into the **project** list. Resolves the ask.
   - Timeout: resolve `false` (the command's connection fails), **remove the
     ask** from `shared.asks`, `interrupt` the root session through the newest
     live copy, emit `changed` and `halted`. The next connection to that host
     asks again. (Keeping timed-out asks around once left a session refusing a
     host silently forever: nothing showed the old popup after a restart.)
     A settled ask still found in `shared.asks` is replaced, never reused.

Callers: the proxy (per runtime, via `latest().decide`), and the `webfetch`
permission hook (see below).

### Your own commands (`oc-sandbox`)

All of it is in `src/oc-sandbox-shell-exec/` (names and texts in its `config.ts`), plus a little server code in `index.ts`:

1. `beat()` (every 20 s, and after toggle and settings changes) writes the heartbeat with an `external` entry per
   enabled project: settings, the project's environment lists, the global `forwardEnv`, `credentialPaths`, `homeLinks`, and in ask mode the project's proxy (`shared.externalProxies`,
   one per project, stable port across reloads; closed when the project leaves ask mode or is switched off). Linux: the
   proxy also listens on `run/<hash("external\0"+dir)>/proxy.sock` with the forwarder, like a runtime's bridge.
2. `oc-sandbox` (`cli.ts` through the shell function) reads fresh heartbeats (`readExternal`), picks the deepest project
   around the cwd (`pickProject`), builds the same `Spec` as the shell hook (`invocation`) with a **clean env** (allowlist
   in `config.ts` + `NAME=value` words; `HOME`, `PWD`, `OPENCODE_SANDBOX` and the proxy variables win), and spawns
   `/bin/sh -c <backend.wrap(spec)>` with `exec <argv>`. No live OpenCode for the project = refuses (fail closed); inside
   a sandbox = refuses.
3. The proxy calls `latest().decideExternal(dir, target)`: the project's session used last (`projectSession`, shared
   with `mcpOwner`) goes through `decide(..., quiet = true)`, so a timeout never interrupts the agent, and answers
   and the popup are the session's. No session = lists only.

### webfetch

`webfetch` runs inside OpenCode, not in the shell, so it bypasses the
sandbox. `permission.hook("evaluate")` for `action === "webfetch"` parses the
URL from `resources`, runs `decide(root, host:port, "webfetch <url>")`, and on
a refusal sets `effect = "deny"` with a message starting `sandbox-mode`
(auto-mode leaves those denies alone). `websearch` is not covered. MCP servers
only through `sandboxMcp` (see MCP in the Backends section); remote ones can't
be wrapped and podman-based ones can't be contained.

### When the sandbox can't start

`probe()` (Seatbelt: run `/usr/bin/true` with an allow-all profile; bwrap: run
`true` with `--unshare-net --unshare-pid`) runs on the first tool call of
every **new** root session in an enabled project. On failure: add the root to
`shared.failed`, emit `failed` (TUI: error toast + attention notify), and
**sleep `failDelaySeconds` (4) inside `execute.before`** so the user can press
escape. After that commands run unsandboxed and the cube is red for that
session. A new session probes again.

### Releasing runtimes

- TUI: a `createRoot` effect diffs `context.ui.tabs.list()`; a session that
  left the list -> `release({ sessionID })`. No tabs enabled -> nothing.
- Server sweep (every 10 min, one interval on `shared.sweeper`): runtimes
  without shell activity or network use for 2 h are released; stale
  `running` entries are dropped.
- `release`: rejects the session's open asks, closes the proxy (TCP and unix
  socket), removes `run/<hash>` on Linux, emits `changed`.

## Project-tracked settings and `.opencode-sandbox`

- **Where settings live** is the `storage` setting (`local` | `project`), always stored in `projects/<hash>.json`
  (the pointer must not come from the repository). The local file is a full copy of the settings and lists at all
  times, so switching back to local needs no extra step. In project mode `saveProject` also writes
  `.opencode-sandbox/sandbox.settings.json`; `loadProject` and `refreshShared` overlay it (keeping `enabled`, `storage`,
  `lockConfig` from the local state). `project()` in `index.ts` calls `refreshShared` on every access: one `stat`, a
  reload and a `changed` event when the mtime moved. A broken file keeps the last good settings (`sharedError`).
- `setStorage` (state.ts): to project creates the file only when it doesn't exist (a teammate's is used as it is, and
  not rewritten); back to local saves the current settings locally. `setSetting` with key `storage` calls it.
- **Read-only:** `Spec.readOnlyDir` = `.opencode-sandbox`: a Seatbelt deny after the project allow (also stops creating
  or renaming things in it), a bwrap `--ro-bind` when the folder exists (on Linux it can't be protected before that),
  and the permission hook denies file tools there while the sandbox is on. All independent of the config lock. The
  plugin writes it itself (it isn't sandboxed). `oc-sandbox` gets it too.
- **Trap:** it is a separate folder from `.opencode` on purpose: that one is read-only for other reasons and is watched
  by OpenCode (writes there can reload plugins). Check with `tail -f sandbox.log | rg mcp.transform` when changing
  where the plugin writes in a project: every plugin reload logs it.
- **Env lists** (`state.env`, `{ allow, deny }`, scope `env` in `listOf`) are saved like the host lists, in either place.
  The TUI opens them with `e` on the "Forward ENV variables" row (the list of the active mode; nothing when off).
- **PATH lists** (`state.path`, `{ prepend, append, drop }`, scope `path` in `listOf`, rows `list:path:<kind>`) are saved
  the same way and merged with the global options by `mergePathRules` (project entries outermost). What a project may
  hold is limited by `isValidPathEntry` (prepend/append: `~/` and `./` only, no `..`, no `:`; drop: any pattern) and
  applied when the lists are read from either file (`sanitizePathLists`) and when they are edited, because a tracked
  file is not trusted. `./` resolves against the project in `filterPath`.

## Backends

### macOS: Seatbelt (`seatbeltProfile`)

`(allow default)` then denies, then allows; **later rules win** in SBPL, so
order matters:

- Project-only writes: `(deny file-write*)`, then allow the project,
  `/private/tmp`, `/private/var/folders`, the sandbox HOME,
  `/dev/*`.
- Protect hooks: deny writes to `.git/hooks`, `.git/config`, `.opencode`, `.envrc`.
- Config lock: `(deny file-write*)` on `lockedPaths` (config folders, state folder,
  project config files, `homeLinks` targets) after the project allow, then
  re-allow the sandbox HOME, which sits inside the state folder. Never stored:
  `lockConfig` is forced on at load and by `toggle`, and left out by `saveProject`.
  File tools are denied in a `permission` `evaluate` hook (`FILE_WRITE_ACTIONS`).
- MCP: `sandboxMcp` names go through `ctx.mcp.transform` (`src/mcp.ts`): `wrapArgv` puts the backend
  around the server's argv, HOME is `state/mcp/<name>/<project hash>`; cwd is the project with `mcpProjectWrite`. OpenCode runs MCP servers per location and the plugin
  has one copy per location, so each copy's transform wraps iff the sandbox is on for **its own** project
  (`project(fallbackDir())`); `toggle` calls `reloadMcp`, which reloads every live copy, so servers get the wrapped or
  original command. Fails closed: if the sandbox can't start, the server gets `disabled: true`. Remote servers and
  servers without a command are skipped.
  Network: one proxy per project (`shared.mcpProxies`, started in `setup`, stable port), `decideMcp(directory, target)`
  picks the owner session from `shared.calls` (tool calls in flight), else the project's latest runtime/session
  (`quiet`: no interrupt on timeout), then goes through `decide` like a shell command.
- Credentials: deny read and write on `credentialPaths`.
- Network out not open: deny outbound, allow unix sockets (DNS via
  mDNSResponder), `localhost:*` when the Localhost setting is on, and
  `localhost:<proxyPort>` in ask mode.
- Network in closed: deny `network-bind` and `network-inbound` on `*:*`.
- Paths go through `real()`: the profile must name `/private/var/...`.
- The profile is passed inline (`-p`), shell-quoted; no profile files.

### Linux: bubblewrap (`bwrapArgs`)

- Project-only writes: `--ro-bind / /`, `--tmpfs /tmp`, `--bind` project, HOME;
  otherwise `--bind / /`. Then `--dev`, `--proc`.
- Protected paths `--ro-bind` over themselves; credential dirs get `--tmpfs`,
  files `--ro-bind /dev/null`.
- Network out not open: `--unshare-net` (own empty namespace). That is why
  **network in and out are linked** (`linkedNetwork`, `linkNetwork`, `adjust(…, linked)`):
  open out = open in, ask/closed out = closed in. Localhost inside is the
  sandbox's own, so the Localhost setting shows "n/a on Linux".
- Ask mode (`spec.bridge`): the runtime's proxy also listens on
  `run/<hash>/proxy.sock`; that folder (with the forwarder script) is bound to
  `/tmp/.opencode-sandbox`, `--unshare-pid` makes the forwarder die with the
  command, and the wrapped command is
  `bwrap … /bin/sh -c <prelude> <shell> <command>`. The forwarder listens on
  the sandbox's `127.0.0.1:<same port as the host proxy>`. No python3/node ->
  `supportsAsk` is false and ask acts as closed (the modal says so).

## State and where it lives

| State | Scope | Storage |
|---|---|---|
| `ProjectSettings` + project lists | project | `~/.local/state/opencode-sandbox-mode/projects/<sha256(dir)[:16]>.json` |
| Global lists | all projects | `…/global.json` (+ `allow`/`deny` options, read-only) |
| Sandbox HOME | project | `…/homes/<hash>/` |
| Linux bridge (socket + forwarder) | runtime | `…/run/<hash(sessionID)>/`, removed on release |
| Log (ask, answer, timeout, runtime start/release, errors) | disk | `…/sandbox.log`, rotated once a day into `sandbox.YYYY-MM-DD.log` by the first line of a new day; rotated files older than `logRetentionDays` (7, counting today; 0 keeps all) are deleted (`src/logs.ts`, also for `tui.log`, which the server writes for the windows through the `log` RPC) |
| Runtimes, asks, session map, running shell calls, tool calls in flight (`calls`), MCP proxies (`mcpProxies`, per project, stable port), failed/checked sessions, live copies | process memory | `globalThis.__opencodeSandboxMode` |
| Per-MCP-server `HOME` | server and project | `…/mcp/<name>/<hash>/` (wiped with the project) |
| Heartbeat of each OpenCode process | process | `…/live/<pid>.json` (pid, time, projects with the sandbox on, and the `external` entries `oc-sandbox` reads), refreshed every 20 s (`shared.heartbeat`), removed on exit; ignored when older than 90 s or the pid is dead |

Never write inside the config dir or a project at runtime: OpenCode watches
them and reloads plugins in a loop. Everything goes under `stateDir()`.

## Shared state and hot reloads (the biggest trap)

The server runs one copy of the plugin per location (home, each project) and a
new copy on every hot reload (editing any plugin file reloads it in the
running server). Hooks, RPC calls and proxy callbacks can each land in a
different copy, and old copies stay alive until disposed.

- **All mutable state lives on `globalThis.__opencodeSandboxMode`**, created
  field by field with `??=` so an older shared object gains new fields.
- **Long-lived things never use their creator's closures.** Proxies and ask
  timers call `latest()` = the newest entry in `shared.copies` (`{ emit,
  interrupt, decide, decideMcp, reloadMcp }`), registered at setup and removed on dispose. A stale
  closure once made "allow" in the popup do nothing.
- Read options through `shared.options ?? options` in long-lived paths.
- Restart OpenCode after larger changes; a running server keeps old shared
  objects (and old `asks`) across reloads.
- Every setup resets `lockConfig` to on for the projects already cached on `shared` (a hot reload keeps them), so the
  lock is back on after any plugin reload, also when the user just turned it off. A stale cached state once had no
  `lockConfig` at all (read as off). The same setup also runs `fillSettings`, and `project()` does it for any cached
  state with fewer keys than the defaults, so a setting added in a later version is its default, never `undefined`
  (the modal printed "undefined" and `adjust` treated it as an enum once).
- A copy only reloads the MCP servers of its own location: reloading after a toggle has to go through every entry in
  `shared.copies` (`reloadMcp`).

## TUI <-> server

- `state({ sessionID?, directory? })` returns everything the TUI renders:
  directory, `rootID`, settings, rows, lists (`project`, `global`, `config`),
  keybind, `failed`, `problem`, `backend`, `askSupported`, `linkedNetwork`,
  `files` (this project's home and whether anything is left on disk), `sandboxCount`, and the session's open asks.
- **RPC replies and event payloads must be plain JSON.** A field set to
  `undefined` fails the whole call with `rpc.invalid_output` (HTTP 500), and the
  TUI then silently does nothing (this broke the power button once). Every
  reply and emit goes through `json()`; keep it that way.
- Mutations return a fresh `state`; the server also emits `changed` and the TUI
  re-fetches every session state it holds.
- Popups follow the server. Every `ask` event only makes each window refresh
  the session on screen; `state.asks` (the server's filter: asks of that
  session's **root**, so a subagent view shows them too) drives `syncAsks`,
  which queues new asks (with an attention notify) and drops answered or
  timed-out ones, closing their popup. `showNextAsk` only shows asks whose
  session is on screen (`onScreen`: same ID or the cached `rootID`); others
  wait until you switch there. A window that has the ask's session in a tab
  (or, without tabs, the same project directory) but shows another session
  gets a toast with `sessionID`, which OpenCode turns into "open that
  session"; the route change refreshes and the popup follows. Several
  OpenCode windows share one server, so events reach all of them. `syncAsks`
  decisions go to `tui.log`.
- RPC events arrive as `{ type, data, … }` (`@opencode/client` `RpcEventPayload`);
  `listen()` unwraps `data`. Reading the envelope directly once broke every
  event-based check silently.
- `answer` closes the popup first, then calls the RPC with a 5 s timeout and
  toasts any failure or `ok: false`.
- Debugging RPC by hand: the server listens on a random 127.0.0.1 port (see
  `lsof -iTCP -sTCP:LISTEN | rg opencode`), basic auth `opencode:<password from
  ~/.config/opencode/service.json>`, `POST /api/rpc/sandbox-mode/<method>` with
  body `{"input": {...}}`. The other listening port of the process may be a
  runtime proxy.

## UI

- **Icon** in `prompt.footer.status` (home and sessions): `nf-md-cube_outline`
  `\u{F01A7}` foam when on, `nf-md-cube_off_outline` `\u{F141D}` muted when off,
  love when on but failed. Codepoints come from the Nerd Fonts
  `glyphnames.json`; a wrong guess once rendered a pencil.
- **Colours** from the terminal palette via `RGBA.fromIndex` (1 love, 2 pine,
  3 gold, 4 foam, 5 iris, 8 muted) with Rosé Pine hex fallbacks.
- **Modal** (`<leader>o`, the `keybind` option; `/sandbox`; click): settings
  view and list view in one component. Keys: `j k` move, `gg G`, `h l`
  change (in lists `h` = back), `space`/`enter` change or open a list, `e`
  edit, `a` add, `dd` delete, `p` promote a project entry to global, `-`
  power, `?` long help. Arrow keys, `Home`, `End` work too but are **not
  shown in the legend** (the user's wish). No number shortcuts (more than 9 rows).
- The modal's dialog size follows the terminal: `xlarge` from `WIDE_MODAL_MIN_COLUMNS` (124) columns, else `large`,
  set in an effect on `useTerminalDimensions` inside `Modal` (so also on resize). `open()` doesn't set a size.
- Last rows: `removeFiles` (grey, "disabled", while the sandbox is on; `dialog.confirm`, then the modal is reopened) and
  `sandboxes` ("N entries ›"; opens a third view in the same component: `sbx` signal, `loadSandboxes`, keys `dd` wipe
  via confirm and `r` refresh, `h` back). The yellow legend lives in that view, not in the row description. After a
  confirm the modal reopens through `open(sessionID, undefined, row, sandboxEntry)`.
- Add/edit uses `context.ui.dialog.prompt`, which replaces the modal; the
  modal is reopened afterwards in the same list and position.
- `openState` row asks the server (`openFolder` RPC, `which: "state"`) to open the state folder in Finder (`open`) / `xdg-open`, like
  auto-mode's log row.
- Double-key sequences (`dd`, `gg`) are timestamps (600 ms), not keymap chords.

## Relation to auto-mode

The plugins never import each other; they meet on `globalThis`:

- sandbox-mode publishes `isSandboxed(directory)`; auto-mode asks the user for
  file tools reaching outside the project, and tells its reviewer about the
  sandbox for `shell`/`external_directory` reviews.
- sandbox-mode `webfetch` denies carry a `sandbox-mode` message prefix;
  auto-mode keeps them.
- Without auto-mode, OpenCode's own `external_directory` rules apply unchanged
  (the user explicitly did not want sandbox-mode to force asks itself).

## Patterns to keep

- **Fail closed** for commands we meant to sandbox but couldn't wrap; **fail
  visible** (notification, delay, red icon) when the sandbox can't start at all.
- **Pure modules + thin glue**: logic in `src/*` without OpenCode imports,
  tested in `src/sandbox.test.ts`.
- **Survive hot reloads**: see above; give new state fields `??=` defaults.
- **Never shadow Solid imports** (`on` is imported as `track`).
- **No `find`** in any tooling or docs examples (user rule); use `fd`/`rg`.

## Testing

```sh
bun test                                  # in the plugin folder, on the host (the Seatbelt test needs macOS)
bun build --no-bundle index.ts >/dev/null # syntax check only; same for tui.tsx
sh scripts/typecheck.sh                   # the type check (also: bun run typecheck)
```

**Type check.** OpenCode loads the TypeScript directly and Bun doesn't check types, so `scripts/typecheck.sh` is the only
type check. It runs `tsc -p tsconfig.json` in a throwaway podman container (`docker.io/library/node:24`; nothing is
installed on the host or in the plugin folder): it copies the plugin without `.git` and `node_modules`, installs
`@opencode/plugin@2.3.2` (override with `OPENCODE_PLUGIN`), `@opentui/core`, `@opentui/solid`, `solid-js@1.9` (**1.9**, not
2.x, as in auto-mode's OUTLINE), `typescript`, `@types/node` and `@types/bun` (for `bun:test`), and checks `index.ts`,
`tui.tsx` and `src/**` (tests included) with `strict`, `jsxImportSource: "@opentui/solid"` and
`allowImportingTsExtensions`. It takes about 25 seconds and prints `typecheck: ok`. Run it after changing types or the
RPC payloads: the TUI reads server payloads through its own `Payload` type, which nothing else keeps in step.

Linux: run in a throwaway privileged container (unprivileged nested
namespaces fail with `RTM_NEWADDR`), install bubblewrap, mount the plugin
read-only and drive `bwrap.wrap(...)` / `startProxy(...)` with Node 24 (it
strips TypeScript; use `.mjs` test scripts without type syntax). The user's
`localhost/opc-image` image has python3 and node; don't change or remove it.
Its podman VM clock is skewed: apt needs
`-o Acquire::Check-Valid-Until=false -o Acquire::Check-Date=false`.

## Known gaps and ideas

- Old flat `mcp/<name>/` folders (from before they were per project) aren't in the list; delete them by hand.
- Wiping a sandbox another OpenCode only has cached (off, not live) can be undone: that process writes its cached
  settings back on its next change. Only live sandboxes are refused.

- `websearch`, remote MCP servers and container-based (podman) MCP servers aren't covered.
- MCP network on Linux: no bridge for the per-project proxy yet, so wrapped servers get no network. Per-server
  allow lists (the popup doesn't name the server; the proxy can't tell them apart) are a possible next step via
  proxy credentials.
- MCP attribution to a session is a heuristic (`mcpOwner`: latest tool call in flight, else the project's latest
  runtime); two sessions calling servers at the same moment can swap.
- `shellOwner` matches by time and cwd; two sessions in the same project
  starting shell calls at the same moment could swap runtimes (same project
  settings, only the one-off answers and popup target differ).
- macOS: unix sockets stay reachable (DNS, but also the podman/docker socket).
