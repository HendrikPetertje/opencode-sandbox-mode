import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { constants, homedir } from 'node:os';
import { sandboxDirOf } from '../server/repositories/project-tracked.ts';
import { freshHeartbeats } from '../server/repositories/sandboxes.ts';
import { homeDir } from '../server/repositories/state.ts';
import { type Backend, backendFor, quote, type Spec } from '../server/sandbox/backend.ts';
import { findForwarder } from '../server/sandbox/bridge.ts';
import { syncProjectHome } from '../server/sandbox/home-sync.ts';
import { proxyEnv } from '../server/sandbox/mcp.ts';
import { forwardedEnv, type PathRules } from '../shared/env.ts';
import { linkNetwork, type ProjectSettings } from '../shared/options.ts';
import { field } from '../shared/values.ts';
import { filterPath } from '../utils/path-filter.ts';
import { isInside, linkIntoHome, lockedPaths, real } from '../utils/paths.ts';
import { USAGE } from './config.ts';

/**
 * `oc-sandbox`: runs a command from your own terminal in the sandbox of the project you are in. Settings, lists and
 * the network popup are the ones of the OpenCode that has the project's sandbox on.
 */

/** What an OpenCode publishes (in its heartbeat) for each project it has the sandbox on for. */
export interface ExternalProject {
  directory: string;
  settings: ProjectSettings;
  /** The project's whitelist and blacklist of environment variable names. */
  env: { allow: string[]; deny: string[] };
  /** The global `forwardEnv` option. */
  forwardEnv: string[];
  /** The global `pathDrop`, `pathPrepend` and `pathAppend` options plus the project's own lists, merged. */
  path?: PathRules;
  credentialPaths: string[];
  homeLinks: string[];
  /** Ask mode: the project's proxy for these commands. `dir` (Linux) holds its unix socket for the bridge. */
  proxy?: { port: number; dir?: string };
}

/** The projects running OpenCodes offer, the most recent heartbeat first. */
export function readExternal(now = Date.now()): ExternalProject[] {
  return freshHeartbeats(now)
    .sort((a, b) => Number(b.at) - Number(a.at))
    .flatMap((data): unknown[] => (Array.isArray(data.external) ? data.external : []))
    .filter(
      (item): item is ExternalProject =>
        typeof field(item, 'directory') === 'string' &&
        typeof field(item, 'settings') === 'object' &&
        typeof field(item, 'env') === 'object' &&
        Array.isArray(field(item, 'forwardEnv')) &&
        Array.isArray(field(item, 'credentialPaths')) &&
        Array.isArray(field(item, 'homeLinks')),
    );
}

export interface Parsed {
  /** `NAME=value` words in front of the command. */
  env: Record<string, string>;
  /** The program and its arguments; empty means an interactive shell. */
  argv: string[];
}

export function parseArgs(args: string[]): Parsed {
  const rest = args[0] === '--' ? args.slice(1) : [...args];
  const env: Record<string, string> = {};
  while (rest.length > 0) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(rest[0]);
    if (!match) break;
    env[match[1]] = match[2];
    rest.shift();
  }
  return { env, argv: rest };
}

/** The deepest project around `cwd` that an OpenCode offers. The home folder only counts when you are in it. */
export function pickProject(cwd: string, projects: ExternalProject[], home = homedir()): ExternalProject | undefined {
  const here = real(cwd);
  return projects
    .filter(
      (entry) => isInside(here, real(entry.directory)) && (real(entry.directory) !== real(home) || here === real(home)),
    )
    .sort((a, b) => real(b.directory).length - real(a.directory).length)[0];
}

export interface Invocation {
  /** For `sh -c`. */
  command: string;
  env: Record<string, string>;
}

/** The sandboxed command line and the whole environment it starts with. */
export function invocation(input: {
  parsed: Parsed;
  cwd: string;
  processEnv: Record<string, string | undefined>;
  backend: Backend;
  entry: ExternalProject;
}): Invocation {
  const { parsed, cwd, processEnv, backend, entry } = input;
  const settings = backend.linkedNetwork ? linkNetwork(entry.settings) : entry.settings;
  const home = settings.syntheticHome ? homeDir(entry.directory) : undefined;
  if (home) {
    mkdirSync(home, { recursive: true });
    linkIntoHome(home, entry.homeLinks, entry.credentialPaths);
    if (settings.storage === 'project') syncProjectHome(entry.directory, home);
  }
  const shell = processEnv.SHELL || '/bin/sh';
  const spec: Spec = {
    project: entry.directory,
    cwd,
    shell: '/bin/sh',
    command: parsed.argv.length > 0 ? `exec ${parsed.argv.map(quote).join(' ')}` : `exec ${quote(shell)} -i`,
    settings,
    home,
    credentialPaths: entry.credentialPaths,
    lockedPaths: lockedPaths(entry.directory, entry.homeLinks),
    readOnlyDir: sandboxDirOf(entry.directory),
  };

  const env = forwardedEnv(processEnv, {
    mode: settings.forwardEnvMode,
    allow: entry.env.allow,
    deny: entry.env.deny,
    always: entry.forwardEnv,
  });
  const sandboxHome = home ?? processEnv.HOME ?? homedir();
  env.PATH = filterPath(env.PATH, entry.path ?? { drop: [], prepend: [], append: [] }, {
    sandbox: sandboxHome,
    real: homedir(),
    project: entry.directory,
  });
  // A PATH given on the command line is yours and is used as it is.
  Object.assign(env, parsed.env);
  // What follows can't be overridden from the command line.
  env.HOME = sandboxHome;
  env.PWD = cwd;
  env.OPENCODE_SANDBOX = backend.name;

  if (settings.networkOut === 'ask' && backend.supportsAsk && entry.proxy) {
    spec.proxyPort = entry.proxy.port;
    const forwarder = backend.linkedNetwork ? findForwarder() : undefined;
    if (forwarder && entry.proxy.dir) spec.bridge = { dir: entry.proxy.dir, port: entry.proxy.port, forwarder };
    Object.assign(env, proxyEnv(entry.proxy.port, settings.localhost));
  }
  return { command: backend.wrap(spec), env };
}

const fail = (message: string, code = 126): number => {
  process.stderr.write(`oc-sandbox: ${message}\n`);
  return code;
};

/** The command itself: returns its exit code. */
export async function run(args: string[]): Promise<number> {
  if (args[0] === '-h' || args[0] === '--help') {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (process.env.OPENCODE_SANDBOX) return fail('already inside a sandbox');
  const backend = backendFor(process.platform);
  if (!backend) return fail(`no sandbox for ${process.platform}`);
  const cwd = process.cwd();
  const entry = pickProject(cwd, readExternal());
  if (!entry) {
    return fail(
      `no running OpenCode has the sandbox on for ${cwd}. Turn it on in OpenCode (the cube in the prompt footer) first.`,
    );
  }
  const problem = backend.probe();
  if (problem) return fail(`the sandbox can't start: ${problem}`);

  const { command, env } = invocation({ parsed: parseArgs(args), cwd, processEnv: process.env, backend, entry });
  const child = spawn('/bin/sh', ['-c', command], { stdio: 'inherit', env, cwd });
  // Ctrl-C reaches the command through the terminal; this process has to outlive it to report its exit code.
  process.on('SIGINT', () => {});
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) process.on(signal, () => child.kill(signal));
  return new Promise<number>((done) => {
    child.on('error', (error) => done(fail(error.message)));
    child.on('close', (code, signal) => done(code ?? 128 + (signal ? (constants.signals[signal] ?? 0) : 0)));
  });
}
