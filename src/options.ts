import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ENV_MODES, isValidEnvPattern, type EnvMode } from "./env.ts";
import { DEFAULT_RETENTION_DAYS } from "./logs.ts";
import { configDir, expandHome } from "./paths.ts";

export const NETWORK_OUT = ["open", "ask", "closed"] as const;
export const NETWORK_IN = ["open", "closed"] as const;
/** Where a project's settings and lists live: in the plugin's state folder, or in the project (`.opencode-sandbox/`). */
export const STORAGE = ["local", "project"] as const;
export type NetworkOut = (typeof NETWORK_OUT)[number];
export type NetworkIn = (typeof NETWORK_IN)[number];
export type Storage = (typeof STORAGE)[number];

/** What a project can change in the modal. New projects start from the plugin options. */
export interface ProjectSettings {
  enabled: boolean;
  networkOut: NetworkOut;
  networkIn: NetworkIn;
  localhost: boolean;
  projectOnlyWrites: boolean;
  syntheticHome: boolean;
  protectHooks: boolean;
  blockCredentials: boolean;
  /** Which of your environment variables the sandboxed commands get: off (a baseline), a whitelist or a blacklist. */
  forwardEnvMode: EnvMode;
  /** Keeps the OpenCode config read-only. Never stored: it is on again every time the sandbox is turned on. */
  lockConfig: boolean;
  /** Sandboxed MCP servers of the project may write to the project folder (reading is always allowed). */
  mcpProjectWrite: boolean;
  /** Always kept in the plugin's state folder: it says where the rest of the settings are read from. */
  storage: Storage;
}

export interface Options {
  defaults: ProjectSettings;
  keybind: string;
  askTimeoutSeconds: number;
  failDelaySeconds: number;
  credentialPaths: string[];
  /** Paths in your real home that are symlinked into the sandbox home (same relative path), e.g. `~/.config/containers`. */
  homeLinks: string[];
  /** Environment variable names (`*` at the start or end matches) passed on to every sandboxed command, in every project. */
  forwardEnv: string[];
  /** Days of logs to keep, counting today: older rotated files (`sandbox.YYYY-MM-DD.log`, `tui.…`) are deleted. 0 keeps everything. */
  logRetentionDays: number;
  /** Entries of your own `PATH` to remove (`*` matches anything, `~` is your home), put in front, and put behind. See env.ts. */
  pathDrop: string[];
  pathPrepend: string[];
  pathAppend: string[];
  /** Local MCP servers (`*` matches anything in the name) that only start inside the sandbox, with extra arguments for the sandboxed command. */
  sandboxMcp: { name: string; args: string[] }[];
  allow: string[];
  deny: string[];
}

export const DEFAULT_CREDENTIALS = [
  "~/.ssh",
  "~/.aws",
  "~/.azure",
  "~/.config/gcloud",
  "~/.config/gh",
  "~/.gnupg",
  "~/.docker/config.json",
  "~/.kube",
  "~/.netrc",
  "~/.npmrc",
  "~/.git-credentials",
  "~/.local/share/opencode/auth.json",
];

const strings = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim()) : undefined;
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;
const seconds = (value: unknown, fallback: number) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
};

/** Strips comments and trailing commas, so a `.jsonc` file can go through JSON.parse. Strings are left alone. */
export function stripJsonc(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
      out += text.slice(i, end + 1);
      i = end;
    } else if (char === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (char === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 1;
    } else {
      out += char;
    }
  }
  return out.replace(/,(\s*[\]}])/g, "$1");
}

/**
 * Options from opencode.jsonc, extended by the file named in `extends` (jsonc). Keys in that file win over the
 * inline ones. A missing file is fine (it's meant to be git-ignored); an unreadable one is reported in `warning`.
 */
export function resolveOptions(raw: Record<string, unknown> | undefined): { options: Options; warning?: string } {
  const inline = raw ?? {};
  const source = typeof inline.extends === "string" ? inline.extends.trim() : "";
  if (!source) return { options: parseOptions(inline) };
  const path = source.startsWith("~") ? expandHome(source) : resolve(configDir(), source);
  if (!existsSync(path)) return { options: parseOptions(inline) };
  try {
    const extra = JSON.parse(stripJsonc(readFileSync(path, "utf8")));
    if (!extra || typeof extra !== "object" || Array.isArray(extra)) throw new Error("expected an object");
    const { extends: _ignored, ...rest } = extra as Record<string, unknown>;
    return { options: parseOptions({ ...inline, ...rest }) };
  } catch (error) {
    return { options: parseOptions(inline), warning: `${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** `"name"` or `{ "name": "...", "args": ["..."] }`. */
const mcpEntries = (value: unknown): { name: string; args: string[] }[] =>
  (Array.isArray(value) ? value : []).flatMap((item) => {
    if (typeof item === "string" && item.trim()) return [{ name: item.trim(), args: [] }];
    if (item && typeof item === "object" && typeof (item as any).name === "string" && (item as any).name.trim()) {
      return [{ name: (item as any).name.trim(), args: strings((item as any).args) ?? [] }];
    }
    return [];
  });

export function parseOptions(raw: Record<string, unknown> | undefined): Options {
  const options = raw ?? {};
  return {
    defaults: {
      enabled: bool(options.enabled, false),
      networkOut: pick(options.networkOut, NETWORK_OUT, "ask"),
      networkIn: pick(options.networkIn, NETWORK_IN, "closed"),
      localhost: bool(options.localhost, true),
      projectOnlyWrites: bool(options.projectOnlyWrites, true),
      syntheticHome: bool(options.syntheticHome, true),
      protectHooks: bool(options.protectHooks, true),
      blockCredentials: bool(options.blockCredentials, true),
      forwardEnvMode: pick(options.forwardEnvMode, ENV_MODES, "off"),
      lockConfig: true,
      mcpProjectWrite: bool(options.mcpProjectWrite, false),
      storage: "local",
    },
    keybind: typeof options.keybind === "string" && options.keybind.trim() ? options.keybind.trim() : "<leader>o",
    askTimeoutSeconds: seconds(options.askTimeoutSeconds, 20),
    failDelaySeconds: seconds(options.failDelaySeconds, 4),
    credentialPaths: strings(options.credentialPaths) ?? DEFAULT_CREDENTIALS,
    homeLinks: strings(options.homeLinks) ?? [],
    forwardEnv: (strings(options.forwardEnv) ?? []).filter(isValidEnvPattern),
    logRetentionDays: Math.floor(seconds(options.logRetentionDays, DEFAULT_RETENTION_DAYS)),
    pathDrop: strings(options.pathDrop) ?? [],
    pathPrepend: strings(options.pathPrepend) ?? [],
    pathAppend: strings(options.pathAppend) ?? [],
    sandboxMcp: mcpEntries(options.sandboxMcp),
    allow: strings(options.allow) ?? [],
    deny: strings(options.deny) ?? [],
  };
}

/**
 * Settings from an older copy of the plugin (cached in memory across a hot reload) lack the keys added since;
 * those take their default instead of `undefined`.
 */
export const fillSettings = (settings: Partial<ProjectSettings>, defaults: ProjectSettings): ProjectSettings => ({ ...defaults, ...settings });

export type SettingKey = Exclude<keyof ProjectSettings, "enabled">;

export interface SettingRow {
  key:
    | SettingKey
    | "list:project:allow"
    | "list:project:deny"
    | "list:global:allow"
    | "list:global:deny"
    | "list:path:prepend"
    | "list:path:append"
    | "list:path:drop"
    | "copyCommand"
    | "openState"
    | "removeFiles"
    | "sandboxes";
  label: string;
  description: string;
}

export const SETTING_ROWS: SettingRow[] = [
  { key: "networkOut", label: "Network out", description: "open: everything · ask: a popup for each new host · closed: nothing, lists ignored" },
  { key: "networkIn", label: "Network in", description: "open: commands may listen on ports · closed: listening is blocked" },
  { key: "localhost", label: "Localhost", description: "With network out on ask or closed: still allow connections to this machine (dev servers, databases)" },
  { key: "projectOnlyWrites", label: "Project-only writes", description: "Writes only inside the project and temp folders and the sandbox home" },
  { key: "syntheticHome", label: "Sandbox home", description: "HOME points at an empty per-project folder, so tools don't read or write your real dotfiles" },
  { key: "protectHooks", label: "Protect hooks", description: ".git/hooks, .git/config, .opencode and .envrc are read-only" },
  { key: "blockCredentials", label: "Block credentials", description: "credentialPaths (from opencode.jsonc) can't be read or written" },
  {
    key: "forwardEnvMode",
    label: "Forward ENV variables",
    description:
      "Which of your environment variables the sandboxed commands get. off: only a baseline (PATH, TERM, LANG…) and the global forwardEnv option · whitelist: those plus the names on the list · blacklist: everything except the names on the list. Press e to edit the list of the current mode. Wildcards: AWS_* or *_TOKEN",
  },
  {
    key: "lockConfig",
    label: "Lock opencode config edits",
    description:
      "OpenCode config, this plugin's state and homeLinks targets can't be changed: file tools are denied and shell writes blocked. Switches back on every time the sandbox is turned on",
  },
  {
    key: "mcpProjectWrite",
    label: "MCP writes to project",
    description:
      "Sandboxed MCP servers (sandboxMcp) of this project may write to the project folder and start in it. They can always read it. Git hooks, git config and the OpenCode config stay read-only. Servers restart when you change this.",
  },
  {
    key: "storage",
    label: "Settings location",
    description:
      "local: settings and lists live in this plugin's state folder · project-tracked: they live in .opencode-sandbox/sandbox.settings.json in the project, so a team can share them in source control (files in .opencode-sandbox/homeDir are copied into the sandbox home). The folder is read-only for the agent while the sandbox is on. Press o to open it. Someone who pulls changes to that file changes the sandbox of everyone who has it on.",
  },
  { key: "list:project:allow", label: "Project allowlist", description: "Regexes on host:port this project may connect to" },
  { key: "list:project:deny", label: "Project blocklist", description: "Regexes on host:port this project may never connect to" },
  { key: "list:global:allow", label: "Global allowlist", description: "Allowed in every project" },
  { key: "list:global:deny", label: "Global blocklist", description: "Blocked in every project" },
  {
    key: "list:path:prepend",
    label: "PATH prepend",
    description:
      "Entries put in front of PATH in this project, in front of the global pathPrepend option. ~/… is the sandbox home (~/.asdf/shims) and ./… is the project (./node_modules/.bin). Absolute paths and .. aren't allowed here: they belong in the global options",
  },
  { key: "list:path:append", label: "PATH append", description: "Entries put behind PATH in this project. Same ~/… and ./… forms as PATH prepend" },
  {
    key: "list:path:drop",
    label: "PATH drop",
    description:
      "Patterns for entries of your own PATH to remove in this project, on top of the global pathDrop option. * matches anything and ~ is your real home: ~/.asdf/* removes your host asdf",
  },
  {
    key: "copyCommand",
    label: "Run your own commands",
    description: "Enter copies the command prefix. Runs a command of yours in this project's sandbox, from any terminal.",
  },
  { key: "openState", label: "Open state folder", description: "Settings, lists, sandbox homes and sandbox.log; opens in your file manager" },
  {
    key: "removeFiles",
    label: "Remove sandbox files for this project",
    description:
      "Deletes this project's sandbox home folder and its saved settings and allow/block lists, after you confirm. The project itself is not touched.",
  },
  {
    key: "sandboxes",
    label: "List all sandboxes",
    description:
      "Every sandbox on this machine, also those of projects you are not in. Shows which are in use, and wipes the inactive ones, for example when a project folder was removed.",
  },
];

/**
 * `linked` (Linux): one network namespace decides both directions, so open out means open in, and ask/closed out
 * means closed in. Changing either moves the other.
 */
export function adjust(settings: ProjectSettings, key: SettingKey, step: -1 | 1, linked = false): ProjectSettings {
  const value = settings[key];
  if (typeof value === "boolean") return { ...settings, [key]: !value };
  const values: readonly string[] =
    key === "networkOut" ? NETWORK_OUT : key === "networkIn" ? NETWORK_IN : key === "forwardEnvMode" ? ENV_MODES : STORAGE;
  const index = values.indexOf(value);
  const next = { ...settings, [key]: values[(index + step + values.length) % values.length] };
  if (!linked || (key !== "networkOut" && key !== "networkIn")) return next;
  if (key === "networkOut") return linkNetwork(next);
  return { ...next, networkOut: next.networkIn === "open" ? "open" : settings.networkOut === "open" ? "ask" : settings.networkOut };
}

/** Makes network in follow network out, for platforms where they can't differ. */
export const linkNetwork = (settings: ProjectSettings): ProjectSettings => ({
  ...settings,
  networkIn: settings.networkOut === "open" ? "open" : "closed",
});
