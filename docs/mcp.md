# MCP servers

MCP servers run outside the sandbox. This is opt-in: list local servers in `sandboxMcp` and the plugin rewrites their
`command` so they start inside it.

```jsonc
"sandboxMcp": [
  "my-server",
  "tools-*",
  { "name": "other", "args": ["--some-flag"] }
]
```

A name matches the server's name in your `mcp` config (case-insensitive, `*` matches anything). An object can also
carry `args`, which are added to the command only while it is sandboxed.

- **When:** per project. A project's servers are wrapped while the sandbox is on for that project. Turning it off puts
  the original command back, and the servers restart either way.
- **Files:** each server gets its own folder per project,
  `~/.local/state/opencode-sandbox-mode/mcp/<name>/<project hash>`, as `HOME` and working folder. It can write there and
  to the temp folders. It can read everything except your `credentialPaths`, the project included, by absolute path.
  `homeLinks`, `credentialPaths` and the config lock apply as for shell commands.
- **Project access:** the project's **MCP writes to project** setting (a row in the settings modal, off by default, per
  project) lets the servers of that project write to the project folder, and makes it their working folder, so relative
  paths work. This is meant for servers that belong to one project, for example ones declared in the project's own
  `opencode.json`. The project's `.git/hooks`, `.git/config`, `.envrc`, `.opencode`, `.opencode-sandbox` and
  `opencode.json(c)` stay read-only. Changing the setting restarts the project's servers.
- **Network:** the servers of a project go through that project's own proxy (`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`,
  and `NODE_USE_ENV_PROXY=1` so Node's own `fetch` uses it too). Direct connections, localhost included, and listening
  on ports are blocked, so a tool that ignores the proxy settings has no network. The network setting and the lists are
  the project's (plus the global ones) and work like for shell commands: the ask popup, the toast, the one-off allow
  and reject answers, and white-listing and black-listing into the project's lists.
- **Which session is asked:** a server is shared by all sessions of its project, so a connection is attributed to the
  session whose tool call is in flight (the latest one). The popup and the stop-the-agent timeout then work as for that
  session's shell commands. With no call in flight (a server starting up) the project's most recently used session
  gets the popup, but the agent is not stopped when you don't answer. With no session at all, only the lists decide.
  If two sessions of one project call servers at the same moment, the latest call gets the popup. Decisions are logged
  as `mcp.network` in `sandbox.log`.
- **Fails closed:** if the sandbox can't start, the server is disabled rather than run without it.
- **Not covered:** remote servers (nothing runs locally), servers started through a container runtime such as
  `podman run` (the container isn't inside the wrapper), and single tools: they run inside their server's process, so
  the sandbox is per server. On Linux there is no network bridge for this yet: servers get no network.
- **Programs with their own sandbox** (browsers) can't start it inside this one. Pass whatever disables it, and
  anything the empty `HOME` lacks, through `args`.

## Pre-white-list package registries

A server started with `npx`, `uvx` or similar downloads its package on every start, and that goes through the proxy. In
ask mode the first start would open a popup (and with no session in use it is refused), so allow the registry up
front, in the project or global allow list or in the `allow` option: `^registry\.npmjs\.org:443$` for npm (the
registry host, not `api.npmjs.org`, which only serves download statistics), or your company's registry if you use one.
Python tools need `^pypi\.org:443$` and `^files\.pythonhosted\.org:443$`. The servers' own hosts (an API, a website)
are best allowed on first use through the popup.
