import type { Plugin } from '@opencode/plugin';
import type { Options } from '../shared/options.ts';
import type { Lists } from '../shared/payload.ts';
import type { ProjectState } from './repositories/state.ts';
import type { Backend } from './sandbox/backend.ts';
import type { SandboxProxy } from './sandbox/proxy.ts';

export type Ctx = Plugin.Context;

declare const toolHook: Ctx['tool']['hook'];
declare const permissionHook: Ctx['permission']['hook'];
declare const shellHook: Ctx['shell']['hook'];
type CallbackInput<F extends (...args: never[]) => unknown> = Parameters<F>[1] extends (input: infer I) => unknown
  ? I
  : never;
/** What the hooks and transforms of OpenCode hand us (the plugin API doesn't export these names). */
export type ToolBefore = CallbackInput<typeof toolHook<'execute.before'>>;
export type ToolAfter = CallbackInput<typeof toolHook<'execute.after'>>;
export type PermissionEvent = CallbackInput<typeof permissionHook<'evaluate'>>;
export type ShellEvent = CallbackInput<typeof shellHook<'create.before'>>;
/** OpenCode's session ID (a branded string). */
export type SessionID = Parameters<Ctx['session']['get']>[0]['sessionID'];
export type McpEditor = Parameters<Parameters<Ctx['mcp']['transform']>[0]>[0];
export type SkillEditor = Parameters<Parameters<Ctx['skill']['transform']>[0]>[0];

/** The events of the RPC (src/rpc.ts). */
export type EventName = 'changed' | 'ask' | 'failed' | 'halted';

/** What the windows send. The RPC schemas are loose objects, so every field is checked where it is used. */
export interface WindowInput {
  sessionID?: string;
  directory?: string;
}
export interface SettingInput extends WindowInput {
  key?: string;
  value?: string;
  step?: number;
}
export interface ListInput extends WindowInput {
  scope?: string;
  kind?: string;
  index?: number;
  pattern?: string;
}
export interface AnswerInput {
  id?: string;
  choice?: string;
}
export interface FolderInput extends WindowInput {
  which?: string;
}
export interface SandboxInput extends WindowInput {
  hash?: string;
}
export interface LogInput {
  event?: string;
  pid?: number;
  data?: unknown;
}

export interface Ask {
  id: string;
  /** Root session the sandbox runtime belongs to. */
  sessionID: string;
  directory: string;
  target: string;
  command?: string;
  deadline: number;
  /** Nothing of the agent is known to be behind this connection: a timeout refuses it but doesn't stop the agent. */
  quiet?: boolean;
  settled: boolean;
  resolve: (allowed: boolean) => void;
  promise: Promise<boolean>;
}

/** One per root session: its proxy and its (a)llow / (r)eject answers. */
export interface Runtime {
  sessionID: string;
  directory: string;
  proxy?: Promise<SandboxProxy>;
  once: Map<string, boolean>;
  lastUsed: number;
}

export interface SessionInfo {
  directory: string;
  rootID: string;
}

/** A shell call in flight. */
export interface RunningCall {
  sessionID: string;
  directory?: string;
  command?: string;
  at: number;
  matched: boolean;
}

/** A tool call in flight (not shell). MCP traffic is attributed to these. */
export interface ToolCall {
  sessionID: string;
  directory: string;
  at: number;
}

/** What a live copy of the plugin offers to long-lived pieces (proxies, timers) that outlive the copy that made them. */
export interface Copy {
  emit: (event: EventName, payload: Record<string, unknown>) => void;
  interrupt: (sessionID: string) => Promise<unknown>;
  decide: (sessionID: string, target: string, command?: string, quiet?: boolean) => Promise<boolean>;
  /** Network decision for the MCP servers of one project: like a shell command of the session that is calling them. */
  decideMcp: (directory: string, target: string) => Promise<boolean>;
  /** Network decision for commands you start yourself with `oc-sandbox` in a project. */
  decideExternal: (directory: string, target: string) => Promise<boolean>;
  /** Restarts this copy's MCP servers (each location has its own set). */
  reloadMcp: () => Promise<unknown>;
  /** Runs this copy's skill transform again (each location has its own skill list). */
  reloadSkills: () => Promise<unknown>;
}

/** All mutable state lives on `globalThis` (see `GLOBAL_KEY`): hooks, the TUI's RPC calls and the proxies can each land in a different copy. */
export interface Shared {
  options?: Options;
  backend?: Backend;
  /** Why the sandbox can't start on this machine; undefined when it works. Re-checked for every new session. */
  problem?: string;
  probed?: boolean;
  projects: Map<string, ProjectState>;
  global?: Lists;
  runtimes: Map<string, Runtime>;
  asks: Map<string, Ask>;
  /** Session -> its directory and root session. */
  sessions: Map<string, SessionInfo>;
  /** Shell calls in flight: call ID -> root session, project and command. */
  running: Map<string, RunningCall>;
  /** One proxy per project for its sandboxed MCP servers; it keeps its port across plugin reloads. */
  mcpProxies: Map<string, Promise<SandboxProxy>>;
  /** One proxy per project (in ask mode) for commands started with `oc-sandbox`; also keeps its port across reloads. */
  externalProxies: Map<string, Promise<SandboxProxy>>;
  calls: Map<string, ToolCall>;
  checked: Set<string>;
  failed: Set<string>;
  /** Live copies, newest last. The server runs one copy per location and a new one on every hot reload. */
  copies: Copy[];
  sweeper?: ReturnType<typeof setInterval>;
  /** Writes this process's heartbeat: the projects it has the sandbox on for. */
  heartbeat?: ReturnType<typeof setInterval>;
  exitHook?: boolean;
  /** Read by the auto-mode plugin. */
  isSandboxed: (directory: string | undefined) => boolean;
}

/** What every repository needs; the rest of the `Server` is built on it. */
export interface Core {
  ctx: Ctx;
  /** This copy's options. */
  options: Options;
  shared: Shared;
  /** The newest copy's options (a hot reload replaces them), falling back to this copy's. */
  config: () => Options;
  fallbackDir: () => string;
  latest: () => Copy | undefined;
  /** Sends an RPC event through the newest live copy. */
  emit: (event: EventName, payload: Record<string, unknown>) => void;
}
