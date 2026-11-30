import { appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { stateDir } from "./paths.ts";

/**
 * The plugin's logs (`sandbox.log` for the server, `tui.log` for the windows) are written to one current file and
 * rotated once a day: when the first line of a new day is written, the old file becomes `<name>.YYYY-MM-DD.log`
 * (named after the day of its last write). Rotated files older than the retention (default 7 days, counting today) are
 * deleted. Retention is about how many days of logs are kept in total, not about how long one file lives.
 */

export const DEFAULT_RETENTION_DAYS = 7;
export type LogName = "sandbox" | "tui";

const DAY_MS = 24 * 60 * 60 * 1000;

const two = (value: number) => String(value).padStart(2, "0");
/** Local calendar day, `YYYY-MM-DD`. */
export const dayOf = (date: Date): string => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
/** Midnight (local) of a `YYYY-MM-DD` day. */
const startOf = (day: string): number => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year!, month! - 1, date!).getTime();
};

const ROTATED = /^(sandbox|tui)\.(\d{4}-\d{2}-\d{2})\.log$/;

export const logFile = (name: LogName) => join(stateDir(), `${name}.log`);

/** Deletes rotated logs that are `retentionDays` or more days old. 0 (or less) keeps everything. */
export function cleanLogs(now: Date, retentionDays: number): string[] {
  if (!(retentionDays > 0)) return [];
  const today = startOf(dayOf(now));
  const removed: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(stateDir());
  } catch {
    return removed;
  }
  for (const file of names) {
    const match = ROTATED.exec(file);
    if (!match) continue;
    const age = Math.round((today - startOf(match[2]!)) / DAY_MS);
    if (age < retentionDays) continue;
    try {
      rmSync(join(stateDir(), file), { force: true });
      removed.push(file);
    } catch {}
  }
  return removed;
}

/** The current file of an earlier day becomes a dated file; then old dated files go. */
export function rotateLog(name: LogName, now: Date, retentionDays: number): void {
  const current = logFile(name);
  try {
    const last = dayOf(statSync(current).mtime);
    if (last < dayOf(now)) {
      const target = join(stateDir(), `${name}.${last}.log`);
      // A dated file for that day already exists (an unlikely second rotation): leave the lines where they are rather
      // than overwrite it; the file rotates the next day.
      if (!existsSync(target)) renameSync(current, target);
    }
  } catch {}
  cleanLogs(now, retentionDays);
}

/** The day each file was last checked, so rotating costs one comparison per line. */
const checked = new Map<string, string>();

export function appendLog(name: LogName, line: string, options: { now?: Date; retentionDays?: number } = {}): void {
  const now = options.now ?? new Date();
  mkdirSync(stateDir(), { recursive: true });
  const key = logFile(name);
  const day = dayOf(now);
  if (checked.get(key) !== day) {
    checked.set(key, day);
    rotateLog(name, now, options.retentionDays ?? DEFAULT_RETENTION_DAYS);
  }
  appendFileSync(key, line);
}

/** For tests: forget which files were checked. */
export const forgetChecked = () => checked.clear();
