import { isValidEnvPattern, isValidPathEntry, PATH_KINDS, type PathKind } from '../../shared/env.ts';
import { isValid } from '../../shared/patterns.ts';
import { logError } from '../../utils/logs.ts';
import type { Server } from '../context.ts';
import { saveGlobal, saveProject } from '../repositories/state.ts';
import type { ListInput } from '../types.ts';
import { statePayload } from './state-payload.ts';

async function listOf(s: Server, input: ListInput) {
  const directory = await s.sessions.dirOf(input);
  const kind = (input.kind === 'deny' ? 'deny' : 'allow') as 'allow' | 'deny';
  const isGlobal = input.scope === 'global';
  const isEnv = input.scope === 'env';
  const isPath = input.scope === 'path';
  const pathKind: PathKind = PATH_KINDS.includes(input.kind as PathKind) ? (input.kind as PathKind) : 'prepend';
  const state = s.projects.project(directory);
  const lists = (isGlobal
    ? s.projects.globalLists()
    : isEnv
      ? state.env
      : isPath
        ? state.path
        : state.lists) as unknown as Record<string, string[]>;
  const persist = () => {
    try {
      if (isGlobal) saveGlobal(s.projects.globalLists());
      else saveProject(state);
    } catch (error) {
      logError('saving lists', error);
    }
    s.emit('changed', {});
  };
  // Host regexes, environment variable names and PATH entries are checked differently.
  const valid = (pattern: string) =>
    isEnv ? isValidEnvPattern(pattern) : isPath ? isValidPathEntry(pathKind, pattern) : isValid(pattern);
  return { list: lists[isPath ? pathKind : kind], kind, state, persist, valid };
}

export async function listAdd(s: Server, input: ListInput | undefined) {
  const pattern = String(input?.pattern ?? '').trim();
  const { list, persist, valid } = await listOf(s, input ?? {});
  if (valid(pattern) && !list.includes(pattern)) {
    list.push(pattern);
    persist();
  }
  return statePayload(s, input ?? {});
}

export async function listEdit(s: Server, input: ListInput | undefined) {
  const pattern = String(input?.pattern ?? '').trim();
  const { list, persist, valid } = await listOf(s, input ?? {});
  const index = Number(input?.index);
  if (valid(pattern) && index >= 0 && index < list.length) {
    list[index] = pattern;
    persist();
  }
  return statePayload(s, input ?? {});
}

export async function listRemove(s: Server, input: ListInput | undefined) {
  const { list, persist } = await listOf(s, input ?? {});
  const index = Number(input?.index);
  if (index >= 0 && index < list.length) {
    list.splice(index, 1);
    persist();
  }
  return statePayload(s, input ?? {});
}

/** Moves a project's entry to the global list. */
export async function listPromote(s: Server, input: ListInput | undefined) {
  const { list, kind, state } = await listOf(s, { ...(input ?? {}), scope: 'project' });
  const index = Number(input?.index);
  if (index >= 0 && index < list.length) {
    const [pattern] = list.splice(index, 1);
    const global = s.projects.globalLists();
    if (pattern !== undefined && !global[kind].includes(pattern)) global[kind].push(pattern);
    try {
      saveProject(state);
      saveGlobal(global);
    } catch (error) {
      logError('promoting entry', error);
    }
    s.emit('changed', {});
  }
  return statePayload(s, input ?? {});
}
