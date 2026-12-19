import { isPayload, type Payload } from '../shared/payload.ts';
import { field } from '../shared/values.ts';
import { errorText } from '../shared/view.ts';
import { recentProjects } from './projects.ts';

/** The id of the server half's RPC (src/rpc.ts) and the names of its methods. */
export const RPC_ID = 'sandbox-mode';
export type RpcMethod =
  | 'state'
  | 'toggle'
  | 'setSetting'
  | 'listAdd'
  | 'listEdit'
  | 'listRemove'
  | 'listPromote'
  | 'answer'
  | 'release'
  | 'removeFiles'
  | 'sandboxes'
  | 'removeSandbox';

/**
 * What an RPC call is about: a session (the server looks up its project) or, outside a session, a project folder the
 * user picked. Without either the server falls back to the folder it runs in, which is rarely the project you mean.
 */
export interface Target {
  sessionID?: string;
  directory?: string;
}
/** A session as far as the state needs it: the routed one has a directory, the others in a list only an ID. */
export interface SessionRef {
  id: string;
  directory?: string;
}

/** A target's key in the state map. */
export const keyOf = (target: Target) => target.sessionID ?? `dir:${target.directory ?? ''}`;

/** The first of the places an RPC reply may sit in that is a state payload: the reply itself or a wrapper around it. */
const payloadIn = (reply: unknown): Payload | undefined =>
  [reply, field(reply, 'output'), field(reply, 'data'), field(reply, 'result')].find(isPayload);

/** The RPC wraps an event's payload; the payload may also be the event's data itself. */
export const eventPayload = (event: unknown): unknown => {
  const data = field(event, 'data');
  return typeof field(data, 'data') === 'undefined' ? data : field(data, 'data');
};

/** The state, the RPC glue and the server's `changed` events. */
export function createState(ctx: WindowContext) {
  const Server = ctx.GetService('Server');
  const Sessions = ctx.GetService('Sessions');
  const Toast = ctx.GetService('Toast');
  const Store = ctx.GetService('Store');
  const changed = ctx.CreateSignal();
  const picked = Store.Value('project', '');
  const states: Record<string, Payload> = {};
  const targets: Record<string, Target> = {};
  const requested = new Set<string>();
  /** Called with every payload applied for what is on screen. */
  let applied: ((payload: Payload) => void) | undefined;

  const routed = (): SessionRef | undefined => {
    const session = Sessions.Routed();
    return session ? { id: session.id, directory: session.directory } : undefined;
  };
  const recent = () => recentProjects(Sessions.List());
  /** The last active project (the newest recent one), unless the user picked another while it was the last active. */
  const project = (): string | undefined => {
    const list = recent();
    const latest = list[0]?.directory;
    try {
      const saved: unknown = JSON.parse(picked.Get() || 'null');
      const choice = field(saved, 'choice');
      if (field(saved, 'latest') === latest && typeof choice === 'string' && list.some((p) => p.directory === choice))
        return choice;
    } catch {
      // An old or broken value: fall back to the last active project.
    }
    return latest;
  };
  const current = (): Target => {
    const session = routed();
    return session ? { sessionID: session.id, directory: session.directory } : { directory: project() };
  };

  const toast = (description: string, variant: 'default' | 'success' | 'error' = 'default') =>
    void Toast.Show({ title: 'Sandbox', description, variant });

  const rpc = async (method: RpcMethod, target: Target, input: Record<string, unknown>) => {
    const reply = await Server.RpcAsync(RPC_ID, method, {
      sessionID: target.sessionID,
      directory: target.directory,
      ...input,
    });
    if (!reply.ok) throw new Error(reply.error ?? `HTTP ${reply.status}`);
    // The host wraps a method's result as `{ output }`.
    const output = field(reply.json, 'output');
    return output === undefined ? reply.json : output;
  };
  const apply = (target: Target, reply: unknown) => {
    const payload = payloadIn(reply);
    if (!payload) return;
    states[keyOf(target)] = payload;
    targets[keyOf(target)] = target;
    changed.Fire();
    if (keyOf(target) === keyOf(current())) applied?.(payload);
  };
  const refresh = async (target: Target) => {
    try {
      apply(target, await rpc('state', target, {}));
    } catch {
      // The server registers its RPC a moment after start; the next `changed` event retries.
    }
  };
  const call = async (method: RpcMethod, target: Target, input: Record<string, unknown> = {}) => {
    try {
      const reply = await rpc(method, target, input);
      apply(target, reply);
      const failed = field(reply, 'failed');
      if (typeof failed === 'string') toast(failed, 'error');
      return reply;
    } catch (error) {
      toast(`${method} failed: ${errorText(error)}`, 'error');
      return undefined;
    }
  };
  /** Fetches what is on screen once, from a render. */
  const ensure = (target: Target) => {
    if (requested.has(keyOf(target))) return;
    requested.add(keyOf(target));
    task.spawn(() => refresh(target));
  };

  const onScreen = (sessionID: string | undefined) => {
    const session = routed();
    return (
      !!sessionID &&
      !!session &&
      (session.id === sessionID || states[keyOf({ sessionID: session.id })]?.rootID === sessionID)
    );
  };

  /** Listens to one of the server's RPC events; the handler gets the event's payload. */
  const on = (name: 'changed' | 'ask' | 'failed' | 'halted', handler: (payload: unknown) => void) => {
    Server.OnEvent(`rpc.${RPC_ID}.${name}`).Connect((event) => handler(eventPayload(event)));
  };
  on('changed', () => {
    void refresh(current());
    for (const [key, target] of Object.entries(targets)) if (key !== keyOf(current())) void refresh(target);
  });
  on('ask', () => void refresh(current()));
  Sessions.RoutedChanged.Connect(() => ensure(current()));

  return {
    ctx,
    changed,
    state: (target: Target) => states[keyOf(target)],
    version: () => changed.Version(),
    redraw: () => changed.Fire(),
    refresh,
    call,
    toast,
    routed,
    current,
    recent,
    project,
    setProject: (directory: string) => {
      picked.Set(JSON.stringify({ choice: directory, latest: recent()[0]?.directory }));
      changed.Fire();
    },
    onScreen,
    ensure,
    on,
    onApplied: (handler: (payload: Payload) => void) => {
      applied = handler;
    },
  };
}

/** Everything the views share: the window context, the payloads per target, and the actions on them. */
export type App = ReturnType<typeof createState>;
