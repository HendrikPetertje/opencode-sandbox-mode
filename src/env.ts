/**
 * Which environment variables reach a sandboxed command. Off by default: only a small baseline gets through, plus the
 * global `forwardEnv` option. A project can add a whitelist ("allow": the baseline plus matches) or a blacklist
 * ("deny": everything except matches). Names are matched case-sensitively; `*` is allowed before and after.
 * `PATH` itself can be reshaped with the global `pathDrop`, `pathPrepend` and `pathAppend` options (filterPath).
 */
import { join } from "node:path";

export const ENV_MODES = ["off", "allow", "deny"] as const;
export type EnvMode = (typeof ENV_MODES)[number];

/** Always passed on, in every mode. */
export const BASE_ENV = /^(PATH|TERM|COLORTERM|NO_COLOR|FORCE_COLOR|LANG|LC_[A-Z_]+|TZ|USER|LOGNAME|SHELL|TMPDIR)$/;

/** Never passed on: OpenCode's own variables (they can carry its server password). The sandbox sets OPENCODE_SANDBOX itself. */
const NEVER_ENV = /^OPENCODE_/;

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** `NAME`, `PREFIX_*`, `*_SUFFIX`, `*PART*` or `*`. */
export const isValidEnvPattern = (pattern: string): boolean => pattern === "*" || /^\*?[A-Za-z_][A-Za-z0-9_]*\*?$/.test(pattern);

export function envMatches(name: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => {
    if (pattern === "*") return true;
    const head = pattern.startsWith("*");
    const tail = pattern.endsWith("*") && pattern.length > 1;
    const core = pattern.slice(head ? 1 : 0, tail ? -1 : undefined);
    if (head && tail) return name.includes(core);
    if (head) return name.endsWith(core);
    if (tail) return name.startsWith(core);
    return name === core;
  });
}

export interface EnvRules {
  mode: EnvMode;
  /** The project's whitelist and blacklist. Both are kept; only the one of the mode counts. */
  allow: readonly string[];
  deny: readonly string[];
  /** The global `forwardEnv` option: passed on in every mode, except what a project blacklist names. */
  always: readonly string[];
}

/** The part of `source` that a sandboxed command gets. */
export function forwardedEnv(source: Record<string, string | undefined>, rules: EnvRules): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined || !NAME.test(name) || NEVER_ENV.test(name)) continue;
    const base = BASE_ENV.test(name);
    const keep =
      rules.mode === "deny"
        ? base || !envMatches(name, rules.deny)
        : base || envMatches(name, rules.always) || (rules.mode === "allow" && envMatches(name, rules.allow));
    if (keep) out[name] = value;
  }
  return out;
}

export interface PathRules {
  /** Patterns for `PATH` entries of your own environment to remove. `*` matches anything; `~` is your real home. */
  drop: readonly string[];
  /** Entries put in front of what is left of `PATH`. `~` is the sandbox home (your real home when there is none); `./` is the project. */
  prepend: readonly string[];
  /** Entries put behind it. Same `~` and `./`. */
  append: readonly string[];
}

export type PathKind = keyof PathRules;
export const PATH_KINDS = ["prepend", "append", "drop"] as const;

/**
 * What a project may put in its own `PATH` lists (they can come from a repository): `~/...` (the sandbox home) and
 * `./...` (inside the project) for prepend and append, never an absolute host path and never `..`; any non-empty pattern
 * for drop, which can only remove entries. No `:` anywhere: it would split the entry. The global options aren't limited.
 */
export function isValidPathEntry(kind: PathKind, entry: string): boolean {
  if (entry.trim() === "" || entry.includes(":") || entry.includes("\0")) return false;
  if (kind === "drop") return true;
  if (entry.split("/").includes("..")) return false;
  return entry === "~" || entry === "." || entry.startsWith("~/") || entry.startsWith("./");
}

/** A project's own lists. */
export type PathLists = { [K in PathKind]: string[] };
export const emptyPathLists = (): PathLists => ({ prepend: [], append: [], drop: [] });

/** The entries of `raw` that a project may have, for each kind. */
export function sanitizePathLists(raw: any): PathLists {
  const out = emptyPathLists();
  for (const kind of PATH_KINDS) {
    const list: unknown[] = Array.isArray(raw?.[kind]) ? raw[kind] : [];
    out[kind] = list.filter((entry): entry is string => typeof entry === "string" && isValidPathEntry(kind, entry.trim())).map((entry) => entry.trim());
  }
  return out;
}

/** The global options and a project's own lists as one set: the project's entries are outermost, both ways. */
export const mergePathRules = (global: PathRules, project: PathRules): PathRules => ({
  drop: [...global.drop, ...project.drop],
  prepend: [...project.prepend, ...global.prepend],
  append: [...global.append, ...project.append],
});

const trimSlash = (entry: string) => (entry.length > 1 ? entry.replace(/\/+$/, "") : entry);

function pathPattern(pattern: string, realHome: string): RegExp {
  const expanded = pattern === "~" ? realHome : pattern.startsWith("~/") ? join(realHome, pattern.slice(2)) : pattern;
  const source = trimSlash(expanded)
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}$`);
}

/** `PATH` for a sandboxed command: entries matching `drop` removed, `prepend` in front, `append` behind, no duplicates. */
export function filterPath(path: string | undefined, rules: PathRules, homes: { sandbox: string; real: string; project?: string }): string {
  const drop = rules.drop.map((pattern) => pathPattern(pattern, homes.real));
  const expand = (entry: string) => {
    if (entry === "~") return homes.sandbox;
    if (entry.startsWith("~/")) return join(homes.sandbox, entry.slice(2));
    if (homes.project && (entry === "." || entry.startsWith("./"))) return join(homes.project, entry);
    return entry;
  };
  const front = rules.prepend.map(expand);
  const back = rules.append.map(expand);
  const kept = (path ?? "")
    .split(":")
    .filter((entry) => entry !== "")
    .map(trimSlash)
    .filter((entry) => !drop.some((pattern) => pattern.test(entry)));
  return [...new Set([...front, ...kept, ...back])].join(":");
}
