import type { MountedSession } from '@opencode/plugin/gui';
import { type RpcMethod, SandboxMode } from '../rpc.ts';
import { isPayload, type Payload } from '../shared/payload.ts';
import { field } from '../shared/values.ts';
import { errorText } from '../shared/view.ts';
import type { Ctx } from './declarations.ts';

/** A session as far as the state needs it: a mounted one has a directory, the others in the list only an ID. */
export type Session = (Pick<MountedSession, 'id'> & Partial<Pick<MountedSession, 'directory'>>) | undefined;
export type State = ReturnType<typeof createState>;

/** The store, the RPC glue and the server's events. `dispose` stops the subscriptions. */
export function createState(ctx: Ctx) {
  const [store, update] = ctx.storage.memory('sandbox-mode', { initial: { states: {} as Record<string, Payload> } });
  const rpc = () => ctx.client.rpc(SandboxMode);
  const key = (session: Session) => session?.id ?? 'home';
  let applied: ((payload: Payload) => void) | undefined;

  const apply = (session: Session, payload: unknown) => {
    if (!isPayload(payload)) return;
    update((d) => void (d.states[key(session)] = payload));
    if (session && session.id === ctx.sessions.current()?.id) applied?.(payload);
  };
  const refresh = async (session: Session) => {
    try {
      apply(session, await rpc().state({ sessionID: session?.id, directory: session?.directory }));
    } catch {
      // The server registers its RPC a moment after start; the next `changed` event retries.
    }
  };
  const toast = (title: string, variant: 'default' | 'success' | 'error' = 'default') =>
    ctx.toast.show({ variant, title: 'Sandbox', description: title });
  const call = async (method: RpcMethod, session: Session, input: Record<string, unknown>) => {
    try {
      const reply = await rpc()[method]({ sessionID: session?.id, directory: session?.directory, ...input });
      apply(session, reply);
      const failed = field(reply, 'failed');
      if (typeof failed === 'string') ctx.toast.show({ variant: 'error', title: 'Sandbox', description: failed });
      return reply;
    } catch (error) {
      ctx.toast.show({ variant: 'error', title: 'Sandbox', description: `${method} failed: ${errorText(error)}` });
    }
  };

  const onScreen = (sessionID: string | undefined) => {
    const current = ctx.sessions.current();
    return !!sessionID && !!current && (current.id === sessionID || store.states[key(current)]?.rootID === sessionID);
  };

  let stop: (() => void) | undefined;
  try {
    stop = rpc().events.on('changed', () => {
      const current = ctx.sessions.current();
      void refresh(current);
      for (const id of Object.keys(store.states)) {
        if (id === 'home' || id === current?.id) continue;
        const other = ctx.sessions.list().find((s) => s.id === id);
        if (other) void refresh(other);
      }
    });
  } catch {}
  const offEvents: (() => void)[] = [];
  const listen = (name: 'ask' | 'failed' | 'halted', handler: (data: unknown) => void) => {
    try {
      offEvents.push(rpc().events.on(name, (event) => handler(event.data)));
    } catch {}
  };
  listen('ask', () => void refresh(ctx.sessions.current()));
  listen('failed', (payload) => {
    const sessionID = field(payload, 'sessionID');
    if (typeof sessionID === 'string' && !onScreen(sessionID)) return void refresh(ctx.sessions.current());
    const message = `The sandbox can't start (${field(payload, 'reason')}). Commands run WITHOUT it in ${field(payload, 'delaySeconds')}s; press esc to stop.`;
    ctx.toast.show({ variant: 'error', title: 'Sandbox', description: message, duration: 10_000 });
    void ctx.attention.notify({ title: 'Sandbox', message, variant: 'error', id: `failed-${sessionID}` });
    void refresh(ctx.sessions.current());
  });
  listen('halted', (payload) => {
    const sessionID = field(payload, 'sessionID');
    const target = field(payload, 'target');
    if (typeof sessionID !== 'string' || !onScreen(sessionID)) return;
    const message = `No answer for ${target}: the connection was refused and the agent stopped. Prompt again to retry.`;
    ctx.toast.show({ variant: 'default', title: 'Sandbox', description: message, duration: 10_000 });
    void ctx.attention.notify({
      title: 'Sandbox',
      message,
      variant: 'error',
      id: `halted-${sessionID}-${target}`,
    });
  });
  void refresh(ctx.sessions.current());

  return {
    ctx,
    store,
    rpc,
    key,
    refresh,
    call,
    toast,
    onScreen,
    /** Called with every payload applied for the session on screen. */
    onApplied: (handler: (payload: Payload) => void) => {
      applied = handler;
    },
    dispose: () => {
      stop?.();
      for (const off of offEvents) off();
    },
  };
}
