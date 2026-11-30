/**
 * Everything about `oc-sandbox` that is a name, a text or a knob lives here, so the TUI, the CLI and the tests read
 * it from one place. (The shell function in oc-sandbox.sh has to carry the same command name.)
 */
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const COMMAND = "oc-sandbox";
/** What the settings row shows, and what Enter copies (without the placeholder). */
export const PREFIX = `${COMMAND} -- `;
export const PREFIX_PLACEHOLDER = `${PREFIX}<cmd>`;
/** The label the network popup shows for connections of your own commands (`oc-sandbox`, and `!` in OpenCode). */
export const ASK_LABEL = `your own command`;

export const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "oc-sandbox.sh");

export const USAGE = `usage: ${COMMAND} [--] [NAME=value ...] [command [args...]]

Runs a command in this project's OpenCode sandbox. Without a command you get a shell.
Of your environment only a baseline (PATH, TERM, LANG and similar) is passed on, plus what the project's "Forward ENV variables" setting and the global forwardEnv option allow. Give anything else as NAME=value in front of the command.`;

/** The line that installs the command in ~/.zshrc or ~/.bashrc. */
export function sourceLine(script = SCRIPT, home = homedir()): string {
  const shown = script.startsWith(`${home}/`) ? `~/${script.slice(home.length + 1)}` : script;
  return /\s/.test(script) ? `source "${script}"` : `source ${shown}`;
}

/** Shown under the settings row while it is selected. */
export const guide = (): string =>
  [
    `Enter copies "${PREFIX}". Run your own commands in this project's sandbox from any terminal, with the same network settings: new hosts ask here.`,
    "",
    "Install once: add this line to ~/.zshrc or ~/.bashrc, then open a new terminal:",
    `  ${sourceLine()}`,
    "",
    "Your environment is passed on as the project's \"Forward ENV variables\" setting says (off: a baseline only). Pass variables on the command line:",
    `  ${PREFIX}MY_VAR=foo pnpm test`,
    "Without a command you get a shell in the sandbox. Needs bun or node 24+.",
  ].join("\n");
