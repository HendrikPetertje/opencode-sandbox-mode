/**
 * Which environment variables reach a sandboxed command. Off by default: only a small baseline gets through, plus the
 * global `forwardEnv` option. A project can add a whitelist ("allow": the baseline plus matches) or a blacklist
 * ("deny": everything except matches). Names are matched case-sensitively; `*` is allowed before and after.
 */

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
