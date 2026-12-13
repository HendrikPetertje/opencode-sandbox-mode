import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { FRESH_MS, removeLive, writeLive } from '../server/repositories/sandboxes.ts';
import { homeDir } from '../server/repositories/state.ts';
import { quote, seatbelt } from '../server/sandbox/backend.ts';
import { parseOptions } from '../shared/options.ts';
import { guide, PREFIX, PREFIX_PLACEHOLDER, sourceLine } from './config.ts';
import { type ExternalProject, invocation, parseArgs, pickProject, readExternal } from './index.ts';

const settings = parseOptions({ enabled: true }).defaults;

const entry = (directory: string, overrides: Partial<ExternalProject> = {}): ExternalProject => ({
  directory,
  settings: { ...settings, networkOut: 'closed', networkIn: 'open' },
  env: { allow: [], deny: [] },
  forwardEnv: [],
  credentialPaths: [],
  homeLinks: [],
  ...overrides,
});

const withState = <T>(run: () => T): T => {
  const saved = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'sbx-ext-'));
  try {
    return run();
  } finally {
    if (saved === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = saved;
  }
};

describe('oc-sandbox-shell-exec', () => {
  test('the prefix is the command, --, and a space; the install line points at the shell script', () => {
    expect(PREFIX).toBe('oc-sandbox -- ');
    expect(PREFIX_PLACEHOLDER).toBe('oc-sandbox -- <cmd>');
    expect(sourceLine('/home/me/p/oc-sandbox.sh', '/home/me')).toBe('source ~/p/oc-sandbox.sh');
    expect(sourceLine('/my dir/oc-sandbox.sh', '/home/me')).toBe('source "/my dir/oc-sandbox.sh"');
    expect(guide()).toContain('oc-sandbox.sh');
  });

  test('parses the command: optional --, NAME=value words, then the program', () => {
    expect(parseArgs(['--', 'MY_VAR=foo', 'A=b=c', 'pnpm', 'test', 'X=1'])).toEqual({
      env: { MY_VAR: 'foo', A: 'b=c' },
      argv: ['pnpm', 'test', 'X=1'],
    });
    expect(parseArgs(['pnpm', 'start'])).toEqual({ env: {}, argv: ['pnpm', 'start'] });
    expect(parseArgs(['--'])).toEqual({ env: {}, argv: [] });
  });

  test('picks the deepest project around the cwd, and the home folder only from itself', () => {
    const list = [entry('/work'), entry('/work/app'), entry('/home/me')];
    expect(pickProject('/work/app/src', list, '/home/me')?.directory).toBe('/work/app');
    expect(pickProject('/work/other', list, '/home/me')?.directory).toBe('/work');
    expect(pickProject('/elsewhere', list, '/home/me')).toBeUndefined();
    expect(pickProject('/home/me/code', list, '/home/me')).toBeUndefined();
    expect(pickProject('/home/me', list, '/home/me')?.directory).toBe('/home/me');
  });

  test('the heartbeat hands projects over, newest first, and drops stale ones', () =>
    withState(() => {
      writeLive(process.pid, ['/work/a'], Date.now(), [entry('/work/a', { proxy: { port: 1234 } })]);
      writeLive(process.ppid, ['/work/a'], Date.now() - 1000, [entry('/work/a')]);
      expect(readExternal().map((item) => item.proxy?.port)).toEqual([1234, undefined]);
      writeLive(process.ppid, ['/work/a'], Date.now() - FRESH_MS - 1000, [entry('/work/a')]);
      expect(readExternal()).toHaveLength(1);
      removeLive(process.pid);
    }));

  test("passes on nothing of your environment but a few basics, and the sandbox's own variables win", () =>
    withState(() => {
      const project = realpathSync(mkdtempSync(join(tmpdir(), 'sbx-ext-project-')));
      const { env, command } = invocation({
        parsed: parseArgs(['--', 'MY_VAR=foo', 'OPENCODE_SANDBOX=nope', 'echo', "it's"]),
        cwd: project,
        processEnv: {
          PATH: '/usr/bin:/bin',
          TERM: 'xterm',
          AWS_SECRET_ACCESS_KEY: 'secret',
          GITHUB_TOKEN: 't',
          HOME: '/Users/me',
        },
        backend: seatbelt,
        entry: entry(project),
      });
      expect(env).toMatchObject({
        PATH: '/usr/bin:/bin',
        TERM: 'xterm',
        MY_VAR: 'foo',
        OPENCODE_SANDBOX: 'seatbelt',
        HOME: homeDir(project),
      });
      expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
      expect(env.GITHUB_TOKEN).toBeUndefined();
      expect(command).toContain(quote(`exec 'echo' 'it'\\''s'`));
    }));

  test("ask mode points the command at the project's proxy", () =>
    withState(() => {
      const project = realpathSync(mkdtempSync(join(tmpdir(), 'sbx-ext-ask-')));
      const { env, command } = invocation({
        parsed: parseArgs(['true']),
        cwd: project,
        processEnv: { PATH: '/usr/bin' },
        backend: seatbelt,
        entry: entry(project, { settings: { ...settings, networkOut: 'ask' }, proxy: { port: 4321 } }),
      });
      expect(env.HTTPS_PROXY).toBe('http://127.0.0.1:4321');
      expect(command).toContain('(remote ip "localhost:4321")');
    }));

  test("the project's forward ENV mode and the global list decide what else is passed on", () =>
    withState(() => {
      const project = realpathSync(mkdtempSync(join(tmpdir(), 'sbx-ext-env-')));
      const processEnv = { PATH: '/usr/bin', AWS_REGION: 'eu', GITHUB_TOKEN: 't', NODE_EXTRA_CA_CERTS: '/ca' };
      const run = (overrides: Partial<ExternalProject>) =>
        invocation({
          parsed: parseArgs(['true']),
          cwd: project,
          processEnv,
          backend: seatbelt,
          entry: entry(project, overrides),
        }).env;
      expect(Object.keys(run({ forwardEnv: ['NODE_EXTRA_CA_CERTS'] })).sort()).toEqual([
        'HOME',
        'NODE_EXTRA_CA_CERTS',
        'OPENCODE_SANDBOX',
        'PATH',
        'PWD',
      ]);
      const allow = run({
        settings: { ...settings, forwardEnvMode: 'allow' },
        env: { allow: ['AWS_*'], deny: ['AWS_REGION'] },
      });
      expect(allow.AWS_REGION).toBe('eu');
      expect(allow.GITHUB_TOKEN).toBeUndefined();
      const deny = run({
        settings: { ...settings, forwardEnvMode: 'deny' },
        env: { allow: ['AWS_*'], deny: ['*_TOKEN'] },
      });
      expect(deny.AWS_REGION).toBe('eu');
      expect(deny.GITHUB_TOKEN).toBeUndefined();
    }));

  test('the global PATH rules apply, but a PATH given on the command line is used as it is', () =>
    withState(() => {
      const project = realpathSync(mkdtempSync(join(tmpdir(), 'sbx-ext-path-')));
      const processEnv = { PATH: `${homedir()}/.asdf/shims:/opt/homebrew/bin:/usr/bin` };
      const path: ExternalProject['path'] = { drop: ['~/.asdf/*'], prepend: ['~/.asdf/shims'], append: ['/extra/bin'] };
      const run = (args: string[]) =>
        invocation({
          parsed: parseArgs(args),
          cwd: project,
          processEnv,
          backend: seatbelt,
          entry: entry(project, { path }),
        }).env;
      expect(run(['true']).PATH).toBe(`${homeDir(project)}/.asdf/shims:/opt/homebrew/bin:/usr/bin:/extra/bin`);
      expect(run(['PATH=/mine', 'true']).PATH).toBe('/mine');
      // Project entries: ./ is the project.
      const withProject = invocation({
        parsed: parseArgs(['true']),
        cwd: project,
        processEnv: { PATH: '/usr/bin' },
        backend: seatbelt,
        entry: entry(project, { path: { drop: [], prepend: ['./node_modules/.bin'], append: [] } }),
      });
      expect(withProject.env.PATH).toBe(`${project}/node_modules/.bin:/usr/bin`);
    }));

  test('live: runs inside the sandbox with a clean environment', () =>
    withState(() => {
      if (process.platform !== 'darwin' || process.env.OPENCODE_SANDBOX) return;
      const project = realpathSync(mkdtempSync(join(tmpdir(), 'sbx-ext-live-')));
      const { env, command } = invocation({
        parsed: parseArgs([
          '--',
          'MY_VAR=foo',
          '/bin/sh',
          '-c',
          // biome-ignore lint/suspicious/noTemplateCurlyInString: shell syntax inside a plain string
          'echo "mine=$MY_VAR secret=${AWS_SECRET_ACCESS_KEY:-none} sandbox=$OPENCODE_SANDBOX"; touch /etc/nope 2>/dev/null || echo write=blocked',
        ]),
        cwd: project,
        processEnv: { PATH: '/usr/bin:/bin', AWS_SECRET_ACCESS_KEY: 'secret' },
        backend: seatbelt,
        entry: entry(project),
      });
      const result = spawnSync('/bin/sh', ['-c', command], { encoding: 'utf8', env, cwd: project });
      expect(result.stdout).toContain('mine=foo secret=none sandbox=seatbelt');
      expect(result.stdout).toContain('write=blocked');
    }));
});
