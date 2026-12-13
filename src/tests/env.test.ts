import { describe, expect, test } from 'bun:test';
import {
  envMatches,
  forwardedEnv,
  isValidEnvPattern,
  isValidPathEntry,
  mergePathRules,
  sanitizePathLists,
} from '../shared/env.ts';
import { filterPath } from '../utils/path-filter.ts';

const source = {
  PATH: '/usr/bin',
  LANG: 'en_US.UTF-8',
  AWS_SECRET_ACCESS_KEY: 'secret',
  AWS_REGION: 'eu-west-1',
  GITHUB_TOKEN: 't',
  NODE_EXTRA_CA_CERTS: '/ca.crt',
  OPENCODE_SERVER_PASSWORD: 'pw',
  'BAD-NAME': 'x',
  EMPTY: undefined,
};

describe('env forwarding', () => {
  test('patterns: exact, prefix, suffix, contains, everything; case-sensitive', () => {
    expect(envMatches('AWS_REGION', ['AWS_*'])).toBe(true);
    expect(envMatches('MY_TOKEN', ['*_TOKEN'])).toBe(true);
    expect(envMatches('MY_TOKEN', ['*TOKE*'])).toBe(true);
    expect(envMatches('MY_TOKEN', ['MY_TOKEN'])).toBe(true);
    expect(envMatches('MY_TOKEN', ['my_token'])).toBe(false);
    expect(envMatches('MY_TOKEN_2', ['MY_TOKEN'])).toBe(false);
    expect(envMatches('ANYTHING', ['*'])).toBe(true);
  });

  test('valid patterns only have * at the start or end', () => {
    for (const ok of ['A', 'AWS_*', '*_TOKEN', '*MID*', '*']) expect(isValidEnvPattern(ok)).toBe(true);
    for (const bad of ['', 'A*B', 'A-B', '1A', 'A B', '**']) expect(isValidEnvPattern(bad)).toBe(false);
  });

  test('off passes the baseline and the global list only', () => {
    const env = forwardedEnv(source, { mode: 'off', allow: ['AWS_*'], deny: [], always: ['NODE_EXTRA_CA_CERTS'] });
    expect(Object.keys(env).sort()).toEqual(['LANG', 'NODE_EXTRA_CA_CERTS', 'PATH']);
  });

  test('allow adds its matches', () => {
    const env = forwardedEnv(source, { mode: 'allow', allow: ['AWS_REGION'], deny: ['AWS_*'], always: [] });
    expect(Object.keys(env).sort()).toEqual(['AWS_REGION', 'LANG', 'PATH']);
  });

  test("deny passes everything but its matches; the baseline stays, and OpenCode's own variables never go", () => {
    const env = forwardedEnv(source, { mode: 'deny', allow: [], deny: ['AWS_*', '*_TOKEN', 'PATH'], always: [] });
    expect(Object.keys(env).sort()).toEqual(['LANG', 'NODE_EXTRA_CA_CERTS', 'PATH']);
  });

  test('a project blacklist wins over the global list', () => {
    const env = forwardedEnv(source, {
      mode: 'deny',
      allow: [],
      deny: ['NODE_EXTRA_CA_CERTS'],
      always: ['NODE_EXTRA_CA_CERTS'],
    });
    expect(env.NODE_EXTRA_CA_CERTS).toBeUndefined();
  });
});

describe('PATH filtering', () => {
  const homes = { sandbox: '/state/homes/abc', real: '/Users/me' };
  const path =
    '/Users/me/.asdf/shims:/Users/me/.asdf/installs/nodejs/24/bin:/opt/homebrew/bin:/usr/bin:/bin:/Users/me/.asdf/shims/';

  test('without rules PATH stays as it is, minus duplicates and empty entries', () => {
    expect(filterPath('/usr/bin::/bin:/usr/bin', { drop: [], prepend: [], append: [] }, homes)).toBe('/usr/bin:/bin');
  });

  test("drop patterns: ~ is your real home, * matches anything, a trailing slash doesn't matter", () => {
    expect(filterPath(path, { drop: ['~/.asdf/*'], prepend: [], append: [] }, homes)).toBe(
      '/opt/homebrew/bin:/usr/bin:/bin',
    );
    expect(filterPath(path, { drop: ['/opt/homebrew/bin', '~/.asdf/shims'], prepend: [], append: [] }, homes)).toBe(
      '/Users/me/.asdf/installs/nodejs/24/bin:/usr/bin:/bin',
    );
    expect(filterPath(path, { drop: ['*/bin'], prepend: [], append: [] }, homes)).toBe('/Users/me/.asdf/shims');
  });

  test('prepend and append: ~ is the sandbox home; an entry that is already there moves', () => {
    expect(filterPath('/usr/bin:/bin', { drop: [], prepend: ['~/.asdf/shims'], append: ['/extra/bin'] }, homes)).toBe(
      '/state/homes/abc/.asdf/shims:/usr/bin:/bin:/extra/bin',
    );
    expect(filterPath('/usr/bin:/bin', { drop: [], prepend: ['/bin'], append: [] }, homes)).toBe('/bin:/usr/bin');
  });

  test('the sandbox-native asdf recipe', () => {
    expect(filterPath(path, { drop: ['~/.asdf/*'], prepend: ['~/.asdf/shims'], append: [] }, homes)).toBe(
      '/state/homes/abc/.asdf/shims:/opt/homebrew/bin:/usr/bin:/bin',
    );
  });

  test('no PATH at all gives just the added entries', () => {
    expect(filterPath(undefined, { drop: [], prepend: ['~/bin'], append: [] }, homes)).toBe('/state/homes/abc/bin');
  });

  test('./ entries are inside the project', () => {
    expect(
      filterPath(
        '/usr/bin',
        { drop: [], prepend: ['./node_modules/.bin'], append: [] },
        { ...homes, project: '/work/app' },
      ),
    ).toBe('/work/app/node_modules/.bin:/usr/bin');
  });

  test('a project may only add ~/ and ./ entries, and no .. or colons; drop takes any pattern', () => {
    for (const kind of ['prepend', 'append'] as const) {
      for (const ok of ['~', '~/.asdf/shims', '.', './node_modules/.bin'])
        expect(isValidPathEntry(kind, ok)).toBe(true);
      for (const bad of ['', '/opt/tools/bin', 'bin', '~/../x', './a/../../b', '~/a:b', '../x'])
        expect(isValidPathEntry(kind, bad)).toBe(false);
    }
    for (const ok of ['~/.asdf/*', '/opt/homebrew/bin', '*/bin']) expect(isValidPathEntry('drop', ok)).toBe(true);
    expect(isValidPathEntry('drop', '')).toBe(false);
    expect(isValidPathEntry('drop', 'a:b')).toBe(false);
  });

  test('sanitizing keeps the valid entries, and a missing block gives empty lists', () => {
    expect(sanitizePathLists({ prepend: ['~/a', '/abs', 3, ' ./b '], append: 'nope', drop: ['x', ''] })).toEqual({
      prepend: ['~/a', './b'],
      append: [],
      drop: ['x'],
    });
    expect(sanitizePathLists(undefined)).toEqual({ prepend: [], append: [], drop: [] });
  });

  test("merging: the project's entries are outermost, both ways, and drops add up", () => {
    expect(
      mergePathRules(
        { drop: ['g'], prepend: ['~/global-front'], append: ['/global/back'] },
        { drop: ['p'], prepend: ['~/project-front'], append: ['./project-back'] },
      ),
    ).toEqual({
      drop: ['g', 'p'],
      prepend: ['~/project-front', '~/global-front'],
      append: ['/global/back', './project-back'],
    });
  });
});
