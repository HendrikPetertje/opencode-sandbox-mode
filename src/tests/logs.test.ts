import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseOptions } from '../shared/options.ts';
import { appendLog, cleanLogs, dayOf, forgetChecked, logFile } from '../utils/logs.ts';
import { stateDir } from '../utils/paths.ts';

const DAY = 24 * 60 * 60 * 1000;
/** Noon, so a day is the same day in any timezone offset used by the test. */
const now = new Date(2026, 10, 30, 12, 0, 0);
const daysAgo = (days: number) => new Date(now.getTime() - days * DAY);

let saved: string | undefined;
beforeEach(() => {
  saved = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'sbx-logs-'));
  mkdirSync(stateDir(), { recursive: true });
  forgetChecked();
});
afterEach(() => {
  if (saved === undefined) delete process.env.XDG_STATE_HOME;
  else process.env.XDG_STATE_HOME = saved;
});

const files = () => readdirSync(stateDir()).sort();
const write = (name: string, text: string, modified: Date) => {
  writeFileSync(join(stateDir(), name), text);
  utimesSync(join(stateDir(), name), modified, modified);
};

describe('log rotation', () => {
  test('lines of the same day stay in one file', () => {
    appendLog('sandbox', 'a\n', { now });
    appendLog('sandbox', 'b\n', { now });
    expect(files()).toEqual(['sandbox.log']);
    expect(readFileSync(logFile('sandbox'), 'utf8')).toBe('a\nb\n');
  });

  test('the first line of a new day moves the old file to a dated name', () => {
    write('sandbox.log', 'old\n', daysAgo(1));
    appendLog('sandbox', 'new\n', { now });
    expect(files()).toEqual([`sandbox.${dayOf(daysAgo(1))}.log`, 'sandbox.log']);
    expect(readFileSync(join(stateDir(), `sandbox.${dayOf(daysAgo(1))}.log`), 'utf8')).toBe('old\n');
    expect(readFileSync(logFile('sandbox'), 'utf8')).toBe('new\n');
  });

  test('a process that runs past midnight rotates on its next line', () => {
    appendLog('sandbox', 'before\n', { now: daysAgo(1) });
    utimesSync(logFile('sandbox'), daysAgo(1), daysAgo(1));
    appendLog('sandbox', 'after\n', { now });
    expect(readFileSync(logFile('sandbox'), 'utf8')).toBe('after\n');
    expect(existsSync(join(stateDir(), `sandbox.${dayOf(daysAgo(1))}.log`))).toBe(true);
  });

  test('a week of logs is kept: files of the last 7 days, today included, and older ones go', () => {
    for (const age of [1, 3, 5, 6, 7, 8, 30]) write(`sandbox.${dayOf(daysAgo(age))}.log`, 'x\n', daysAgo(age));
    write(`tui.${dayOf(daysAgo(9))}.log`, 'x\n', daysAgo(9));
    write(`tui.${dayOf(daysAgo(2))}.log`, 'x\n', daysAgo(2));
    write('sandbox.log', 'today\n', now);
    appendLog('sandbox', 'more\n', { now });
    expect(files()).toEqual(
      [1, 3, 5, 6]
        .map((age) => `sandbox.${dayOf(daysAgo(age))}.log`)
        .concat('sandbox.log', `tui.${dayOf(daysAgo(2))}.log`)
        .sort(),
    );
  });

  test('the retention is configurable, and 0 keeps everything', () => {
    for (const age of [1, 2, 3]) write(`sandbox.${dayOf(daysAgo(age))}.log`, 'x\n', daysAgo(age));
    expect(cleanLogs(now, 2).sort()).toEqual(
      [`sandbox.${dayOf(daysAgo(2))}.log`, `sandbox.${dayOf(daysAgo(3))}.log`].sort(),
    );
    expect(files()).toEqual([`sandbox.${dayOf(daysAgo(1))}.log`]);
    write(`sandbox.${dayOf(daysAgo(400))}.log`, 'x\n', daysAgo(400));
    expect(cleanLogs(now, 0)).toEqual([]);
    expect(files()).toHaveLength(2);
  });

  test("only the plugin's own dated logs are touched", () => {
    write('notes.2020-01-01.log', 'mine\n', daysAgo(2000));
    write('global.json', '{}', daysAgo(2000));
    write('sandbox.2020-01-01.log.bak', 'mine\n', daysAgo(2000));
    cleanLogs(now, 7);
    expect(files()).toEqual(['global.json', 'notes.2020-01-01.log', 'sandbox.2020-01-01.log.bak']);
  });

  test('the option: a week by default, whole days, 0 to keep everything', () => {
    expect(parseOptions({}).logRetentionDays).toBe(7);
    expect(parseOptions({ logRetentionDays: 14 }).logRetentionDays).toBe(14);
    expect(parseOptions({ logRetentionDays: 0 }).logRetentionDays).toBe(0);
    expect(parseOptions({ logRetentionDays: 2.9 }).logRetentionDays).toBe(2);
    expect(parseOptions({ logRetentionDays: 'x' }).logRetentionDays).toBe(7);
    expect(parseOptions({ logRetentionDays: -3 }).logRetentionDays).toBe(7);
  });
});
