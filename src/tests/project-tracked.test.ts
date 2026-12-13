import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { homeSourceOf, readShared, sandboxDirOf, settingsFileOf } from '../server/repositories/project-tracked.ts';
import { loadProject, refreshShared, saveProject, setStorage } from '../server/repositories/state.ts';
import { bwrapArgs, type Spec, seatbelt, seatbeltProfile } from '../server/sandbox/backend.ts';
import { syncHomeDir } from '../server/sandbox/home-sync.ts';
import { parseOptions } from '../shared/options.ts';

const options = parseOptions({ enabled: true });

const withState = <T>(run: (project: string) => T): T => {
  const saved = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'sbx-track-state-'));
  try {
    return run(realpathSync(mkdtempSync(join(tmpdir(), 'sbx-track-project-'))));
  } finally {
    if (saved === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = saved;
  }
};

describe('project-tracked settings', () => {
  test('switching to the project copies the settings and lists into a new shared file, and makes homeDir', () =>
    withState((project) => {
      const state = loadProject(project, options);
      state.settings = { ...state.settings, networkOut: 'closed', forwardEnvMode: 'allow' };
      state.lists.allow.push('^registry\\.npmjs\\.org:443$');
      state.env.allow.push('AWS_*');
      saveProject(state);
      expect(existsSync(settingsFileOf(project))).toBe(false);

      expect(setStorage(state, 'project')).toEqual({ created: true });
      const file = JSON.parse(readFileSync(settingsFileOf(project), 'utf8'));
      expect(file.settings).toMatchObject({ networkOut: 'closed', forwardEnvMode: 'allow' });
      expect(file.lists.allow).toEqual(['^registry\\.npmjs\\.org:443$']);
      expect(file.env.allow).toEqual(['AWS_*']);
      // What is about this machine stays out of the shared file.
      for (const key of ['enabled', 'lockConfig', 'storage']) expect(file.settings[key]).toBeUndefined();
      expect(existsSync(homeSourceOf(project))).toBe(true);
    }));

  test('an existing shared file is used as it is, not overwritten', () =>
    withState((project) => {
      mkdirSync(sandboxDirOf(project), { recursive: true });
      const theirs = JSON.stringify({
        settings: { networkOut: 'open', bogus: 1, forwardEnvMode: 'nope' },
        lists: { allow: ['a'], deny: [] },
        env: { allow: ['BAD*NAME', 'OK_*'] },
      });
      writeFileSync(settingsFileOf(project), theirs);
      const state = loadProject(project, options);
      expect(setStorage(state, 'project')).toEqual({ created: false });
      expect(readFileSync(settingsFileOf(project), 'utf8')).toBe(theirs);
      expect(state.settings.networkOut).toBe('open');
      expect(state.settings.forwardEnvMode).toBe('off');
      expect(state.lists.allow).toEqual(['a']);
      expect(state.env.allow).toEqual(['OK_*']);
      expect(state.settings.storage).toBe('project');
    }));

  test('the pointer and the on/off flag stay local, the rest follows the file after a restart', () =>
    withState((project) => {
      const state = loadProject(project, options);
      setStorage(state, 'project');
      state.settings = { ...state.settings, enabled: true, networkOut: 'closed' };
      saveProject(state);
      writeFileSync(
        settingsFileOf(project),
        JSON.stringify({
          settings: { networkOut: 'open' },
          lists: { allow: [], deny: [] },
          env: { allow: [], deny: [] },
        }),
      );
      const again = loadProject(project, options);
      expect(again.settings).toMatchObject({ storage: 'project', enabled: true, networkOut: 'open' });
    }));

  test('a changed or broken file is picked up; a broken one keeps the last good settings', () =>
    withState((project) => {
      const state = loadProject(project, options);
      setStorage(state, 'project');
      expect(refreshShared(state)).toBe(false);
      const path = settingsFileOf(project);
      writeFileSync(path, JSON.stringify({ settings: { networkOut: 'closed' } }));
      utimesSync(path, new Date(Date.now() + 5000), new Date(Date.now() + 5000));
      expect(refreshShared(state)).toBe(true);
      expect(state.settings.networkOut).toBe('closed');
      writeFileSync(path, '{ not json');
      utimesSync(path, new Date(Date.now() + 10000), new Date(Date.now() + 10000));
      expect(refreshShared(state)).toBe(false);
      expect(state.sharedError).toContain('sandbox.settings.json');
      expect(state.settings.networkOut).toBe('closed');
      expect(readShared(project).error).toBeDefined();
    }));

  test("a shared file's path block is read and written, and entries a project may not have are dropped", () =>
    withState((project) => {
      mkdirSync(sandboxDirOf(project), { recursive: true });
      writeFileSync(
        settingsFileOf(project),
        JSON.stringify({
          path: { prepend: ['~/.asdf/shims', '/opt/evil/bin', '../up'], append: ['./tools'], drop: ['~/.asdf/*'] },
        }),
      );
      const state = loadProject(project, options);
      setStorage(state, 'project');
      expect(state.path).toEqual({ prepend: ['~/.asdf/shims'], append: ['./tools'], drop: ['~/.asdf/*'] });

      state.path.prepend.push('./node_modules/.bin');
      saveProject(state);
      expect(JSON.parse(readFileSync(settingsFileOf(project), 'utf8')).path.prepend).toEqual([
        '~/.asdf/shims',
        './node_modules/.bin',
      ]);
      // Local mode keeps them too.
      setStorage(state, 'local');
      expect(loadProject(project, options).path.prepend).toEqual(['~/.asdf/shims', './node_modules/.bin']);
    }));

  test('back to local keeps the current settings in the state folder', () =>
    withState((project) => {
      const state = loadProject(project, options);
      setStorage(state, 'project');
      state.settings = { ...state.settings, networkOut: 'closed' };
      saveProject(state);
      setStorage(state, 'local');
      expect(loadProject(project, options).settings).toMatchObject({ storage: 'local', networkOut: 'closed' });
    }));
});

const spec = (project: string, overrides: Partial<Spec> = {}): Spec => ({
  project,
  cwd: project,
  shell: '/bin/sh',
  command: 'true',
  settings: options.defaults,
  credentialPaths: [],
  lockedPaths: [],
  readOnlyDir: sandboxDirOf(project),
  ...overrides,
});

describe('.opencode-sandbox is read-only for the sandbox', () => {
  test('seatbelt denies writes after the project is allowed', () => {
    const profile = seatbeltProfile(spec('/work/app'));
    const allow = profile.indexOf('(allow file-write* (subpath "/work/app")');
    const deny = profile.indexOf('(deny file-write* (subpath "/work/app/.opencode-sandbox"))');
    expect(allow).toBeGreaterThan(-1);
    expect(deny).toBeGreaterThan(allow);
  });

  test('bwrap mounts it read-only when it exists', () => {
    const project = mkdtempSync(join(tmpdir(), 'sbx-ro-'));
    expect(bwrapArgs(spec(project)).join(' ')).not.toContain('.opencode-sandbox');
    mkdirSync(sandboxDirOf(project));
    expect(bwrapArgs(spec(project)).join(' ')).toContain(`--ro-bind ${sandboxDirOf(project)} ${sandboxDirOf(project)}`);
  });

  test("live: the shell can't create, change or replace anything in it, but can write the rest of the project", () => {
    if (process.platform !== 'darwin' || process.env.OPENCODE_SANDBOX) return;
    withState((project) => {
      mkdirSync(homeSourceOf(project), { recursive: true });
      writeFileSync(settingsFileOf(project), '{}');
      const dir = sandboxDirOf(project);
      const command = [
        `echo x > ${project}/ok && echo project=ok`,
        `echo x > ${dir}/sandbox.settings.json 2>/dev/null && echo settings=changed`,
        `echo x > ${dir}/homeDir/.zshrc 2>/dev/null && echo homedir=changed`,
        `mv ${dir} ${dir}.old 2>/dev/null && echo moved=yes`,
        `rm ${dir}/sandbox.settings.json 2>/dev/null && echo removed=yes`,
        'true',
      ].join('; ');
      const result = spawnSync('/bin/sh', ['-c', seatbelt.wrap(spec(project, { command }))], { encoding: 'utf8' });
      expect(result.stdout).toContain('project=ok');
      for (const bad of ['settings=changed', 'homedir=changed', 'moved=yes', 'removed=yes'])
        expect(result.stdout).not.toContain(bad);
      expect(readFileSync(settingsFileOf(project), 'utf8')).toBe('{}');
    });
  });
});

describe('homeDir sync', () => {
  const setup = () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'sbx-sync-')));
    const source = join(root, 'source');
    const home = join(root, 'home');
    mkdirSync(join(source, '.config', 'tool'), { recursive: true });
    return { root, source, home, manifest: join(root, 'manifest.json') };
  };

  test('copies files, keeps tool changes until the source changes, and never goes back', () => {
    const { source, home, manifest } = setup();
    writeFileSync(join(source, '.zshrc'), 'export A=1\n');
    writeFileSync(join(source, '.config', 'tool', 'rc'), 'one');
    expect(syncHomeDir(source, home, manifest).copied.sort()).toEqual(['.config/tool/rc', '.zshrc']);
    expect(readFileSync(join(home, '.config', 'tool', 'rc'), 'utf8')).toBe('one');

    // A tool changes its copy, and writes a new file: neither goes back, and the copy stays while the source is unchanged.
    writeFileSync(join(home, '.zshrc'), 'tool wrote this');
    writeFileSync(join(home, '.cache'), 'cache');
    expect(syncHomeDir(source, home, manifest).copied).toEqual([]);
    expect(readFileSync(join(home, '.zshrc'), 'utf8')).toBe('tool wrote this');
    expect(existsSync(join(source, '.cache'))).toBe(false);

    // The source changes: the copy follows.
    writeFileSync(join(source, '.zshrc'), 'export A=2, longer\n');
    expect(syncHomeDir(source, home, manifest).copied).toEqual(['.zshrc']);
    expect(readFileSync(join(home, '.zshrc'), 'utf8')).toBe('export A=2, longer\n');
  });

  test("never writes through a symlink in the home, and replaces a link at a file's place", () => {
    const { root, source, home, manifest } = setup();
    const real = join(root, 'real-npmrc');
    const realDir = join(root, 'real-config');
    writeFileSync(real, 'my token');
    mkdirSync(realDir);
    mkdirSync(home);
    symlinkSync(real, join(home, '.npmrc'));
    symlinkSync(realDir, join(home, '.config'));
    writeFileSync(join(source, '.npmrc'), 'from the project');
    writeFileSync(join(source, '.config', 'tool', 'rc'), 'x');
    const result = syncHomeDir(source, home, manifest);
    expect(readFileSync(real, 'utf8')).toBe('my token');
    expect(existsSync(join(realDir, 'tool'))).toBe(false);
    expect(lstatSync(join(home, '.npmrc')).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(home, '.npmrc'), 'utf8')).toBe('from the project');
    expect(result.skipped).toContain(join('.config', 'tool', 'rc'));
  });

  test('symlinks in the source are not followed', () => {
    const { root, source, home, manifest } = setup();
    const secret = join(root, 'secret');
    writeFileSync(secret, 'credential');
    symlinkSync(secret, join(source, '.leak'));
    const result = syncHomeDir(source, home, manifest);
    expect(existsSync(join(home, '.leak'))).toBe(false);
    expect(result.skipped).toContain('.leak');
    expect(readlinkSync(join(source, '.leak'))).toBe(secret);
  });
});
