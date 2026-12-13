/**
 * Sandbox mode desktop part: a cube button in the session header (and in the
 * titlebar on the start screen) and the settings dialog with the allow/block
 * lists and the all-sandboxes view. Talks to the server only through the RPC in
 * src/rpc.ts. Sub-dialogs (prompt, confirm, model-free pickers) open on top.
 */
import { createEffect, createSignal, For, on as track, onCleanup, Show } from "solid-js";
import { Command, Plugin, Slot, TitlebarItem, type MountedSession } from "@opencode/plugin/gui";
import type { ProjectSettings, SettingRow } from "./src/options.ts";
import { isValid } from "./src/patterns.ts";
import { isValidEnvPattern, isValidPathEntry, type PathKind } from "./src/env.ts";
import type { SandboxInfo } from "./src/sandboxes.ts";
import { SandboxMode } from "./src/rpc.ts";
import { installLeader } from "./gui/leader.ts";
import cube from "./gui/icons/cube.svg?raw";
import cubeOff from "./gui/icons/cube-off.svg?raw";

interface Lists {
  allow: string[];
  deny: string[];
}

interface Payload {
  directory: string;
  rootID: string | null;
  enabled: boolean;
  settings: ProjectSettings;
  rows: SettingRow[];
  lists: { project: Lists; global: Lists; config: Lists; env: Lists; envConfig: string[]; path: Record<string, string[]>; pathConfig: Record<string, string[]> };
  tracked?: { dir: string; exists: boolean; error: string | null };
  failed: boolean;
  problem: string | null;
  backend: string | null;
  askSupported: boolean;
  linkedNetwork: boolean;
  files?: { home: string; exists: boolean };
  sandboxCount?: number;
  stateDir?: string;
  command?: { name: string; prefix: string; placeholder: string; guide: string };
  asks?: AskInfo[];
}

interface AskInfo {
  id: string;
  sessionID?: string;
  directory: string;
  target: string;
  command?: string;
  deadline: number;
  quiet?: boolean;
}

const ASK_CHOICES = [
  { choice: "allow", key: "a", label: "Allow once", variant: "contrast" },
  { choice: "reject", key: "r", label: "Reject once", variant: "neutral" },
  { choice: "whitelist", key: "w", label: "Always allow", variant: "ghost" },
  { choice: "blacklist", key: "b", label: "Always block", variant: "danger" },
] as const;

type ListView = { scope: "project" | "global" | "env" | "path"; kind: "allow" | "deny" | "prepend" | "append" | "drop" };

const COLOR = {
  love: "var(--icon-critical-base, #eb6f92)",
  gold: "var(--icon-warning-base, #f6c177)",
  foam: "var(--icon-success-base, #9ccfd8)",
  iris: "var(--icon-info-base, #c4a7e7)",
  muted: "var(--text-weak, #6e6a86)",
};
const SELECTED = "var(--surface-raised-base-hover, rgba(128,128,128,.2))";
const VALUE_COLOR: Record<string, string> = {
  open: COLOR.gold,
  ask: COLOR.iris,
  closed: COLOR.foam,
  off: COLOR.muted,
  allow: COLOR.foam,
  deny: COLOR.gold,
  local: COLOR.gold,
  project: COLOR.iris,
};
const CHOICES: Record<string, { value: string; label: string }[]> = {
  networkOut: [{ value: "open", label: "open" }, { value: "ask", label: "ask" }, { value: "closed", label: "closed" }],
  networkIn: [{ value: "open", label: "open" }, { value: "closed", label: "closed" }],
  forwardEnvMode: [{ value: "off", label: "off" }, { value: "allow", label: "on: whitelist" }, { value: "deny", label: "on: blacklist" }],
  storage: [{ value: "local", label: "local" }, { value: "project", label: "project-tracked" }],
};

const HEIGHT = "clamp(220px, calc(100vh - 620px), 520px)";
const DOUBLE_TAP_MS = 600;

const listKey = (row: SettingRow["key"]): ListView | undefined => {
  const match = /^list:(project|global):(allow|deny)$/.exec(row);
  if (match) return { scope: match[1] as ListView["scope"], kind: match[2] as ListView["kind"] };
  const path = /^list:path:(prepend|append|drop)$/.exec(row);
  return path ? { scope: "path", kind: path[1] as ListView["kind"] } : undefined;
};
const listTitle = (view: ListView) =>
  view.scope === "env"
    ? `Environment ${view.kind === "allow" ? "whitelist" : "blacklist"}`
    : view.scope === "path"
      ? `PATH ${view.kind}`
      : `${view.scope === "project" ? "Project" : "Global"} ${view.kind === "allow" ? "allowlist" : "blocklist"}`;
const list0 = (view: ListView) => (view.scope === "project" || view.scope === "global" ? "^" : "");
const errorText = (error: unknown) => String((error as Error)?.message ?? error);

export default Plugin.define({
  icons: { cube, cubeOff },
  setup(ctx) {
    const [store, update] = ctx.storage.memory("sandbox-mode", { initial: { states: {} as Record<string, Payload> } });
    const rpc = () => ctx.client.rpc(SandboxMode) as any;
    const key = (session: MountedSession | undefined) => session?.id ?? "home";

    const apply = (session: MountedSession | undefined, payload: any) => {
      if (!payload || typeof payload !== "object" || !payload.settings) return;
      update((d) => void (d.states[key(session)] = payload as Payload));
      if (session && session.id === ctx.sessions.current()?.id) syncAsks(payload as Payload);
    };

    // ------------------------------------------------------------- ask dialog

    // Popups follow the server: `state.asks` lists the open asks of the session's root. New ones are queued and
    // announced, answered or timed-out ones go away (and close their dialog), also when another window answered.
    const [asks, setAsks] = createSignal<AskInfo[]>([]);
    const [now, setNow] = createSignal(Date.now());
    const dismissed = new Set<string>();
    let askOpen: { id: string; handle: { close(): void } } | undefined;

    const onScreen = (sessionID: string | undefined) => {
      const current = ctx.sessions.current();
      return !!sessionID && !!current && (current.id === sessionID || store.states[key(current)]?.rootID === sessionID);
    };
    const closeAsk = (id: string) => {
      if (askOpen?.id !== id) return;
      const open = askOpen;
      askOpen = undefined;
      open.handle.close();
    };
    const answer = async (ask: AskInfo, choice: string) => {
      setAsks((list) => list.filter((entry) => entry.id !== ask.id));
      closeAsk(ask.id);
      try {
        const reply: any = await Promise.race([
          rpc().answer({ id: ask.id, choice }),
          new Promise((_, reject) => setTimeout(() => reject(new Error("no reply from the server")), 5000)),
        ]);
        if (reply?.ok === false) toast(`The request for ${ask.target} was already answered or expired.`);
      } catch (error) {
        toast(`Couldn't send your answer for ${ask.target}: ${errorText(error)}`, "error");
      }
    };
    const AskDialog = (props: { ask: AskInfo }) => {
      const ui = ctx.ui;
      const left = () => Math.max(0, Math.ceil((props.ask.deadline - now()) / 1000));
      const onKey = (event: KeyboardEvent) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const hit = ASK_CHOICES.find((entry) => entry.key === event.key.toLowerCase());
        if (!hit) return;
        event.preventDefault();
        void answer(props.ask, hit.choice);
      };
      document.addEventListener("keydown", onKey, true);
      onCleanup(() => {
        document.removeEventListener("keydown", onKey, true);
        // Closed without an answer (escape): don't pop it up again; the server refuses it when the time is up.
        if (askOpen?.id === props.ask.id) {
          askOpen = undefined;
          dismissed.add(props.ask.id);
        }
      });
      return (
        <ui.Dialog
          size="fit"
          title={`Allow a connection to ${props.ask.target}?`}
          description={`${props.ask.directory} · refused in ${left()}s without an answer`}
          footer={
            <div style={{ display: "flex", "flex-wrap": "wrap", "justify-content": "center", gap: "8px", width: "100%" }}>
              <For each={ASK_CHOICES}>
                {(entry) => (
                  <ui.Button variant={entry.variant} size="normal" onClick={() => void answer(props.ask, entry.choice)}>
                    {`${entry.label} (${entry.key})`}
                  </ui.Button>
                )}
              </For>
            </div>
          }
        >
          <div style={{ width: "min(520px, 70vw)", "max-width": "100%", "box-sizing": "border-box", overflow: "hidden" }}>
            <Show when={props.ask.command}>
              <code style={{ display: "block", "white-space": "pre-wrap", "overflow-wrap": "anywhere", color: COLOR.muted }}>{props.ask.command}</code>
            </Show>
            <div style={{ color: COLOR.muted, "margin-top": "8px" }}>
              Always allow / block saves this exact host and port in the project list.
            </div>
          </div>
        </ui.Dialog>
      );
    };
    const showNextAsk = () => {
      if (askOpen) return;
      const next = asks().find((ask) => !dismissed.has(ask.id) && onScreen(ask.sessionID));
      if (!next) return;
      const handle = ctx.dialogs.open(() => <AskDialog ask={next} />);
      askOpen = { id: next.id, handle };
    };
    const syncAsks = (payload: Payload) => {
      const open = payload.asks ?? [];
      const known = asks();
      const fresh = open.filter((ask) => !known.some((entry) => entry.id === ask.id));
      const gone = known.filter((entry) => entry.sessionID === payload.rootID && !open.some((ask) => ask.id === entry.id));
      if (fresh.length > 0 || gone.length > 0) {
        setAsks((list) => [...list.filter((entry) => !gone.some((ask) => ask.id === entry.id)), ...fresh]);
        for (const ask of gone) {
          dismissed.delete(ask.id);
          closeAsk(ask.id);
        }
        for (const ask of fresh) {
          const target = ctx.sessions.list().find((s) => s.id === ask.sessionID);
          void ctx.attention.notify({
            title: "Sandbox",
            message: `Allow a connection to ${ask.target}?`,
            id: ask.id,
            ...(target ? { session: { server: target.server.id, id: target.id } } : {}),
          });
        }
      }
      showNextAsk();
    };
    const ticker = setInterval(() => {
      if (asks().length === 0) return;
      setNow(Date.now());
      showNextAsk();
    }, 500);
    const refresh = async (session: MountedSession | undefined) => {
      try {
        apply(session, await rpc().state({ sessionID: session?.id, directory: session?.directory }));
      } catch {
        // The server registers its RPC a moment after start; the next `changed` event retries.
      }
    };
    const call = async (method: string, session: MountedSession | undefined, input: Record<string, unknown>) => {
      try {
        const reply = await rpc()[method]({ sessionID: session?.id, directory: session?.directory, ...input });
        apply(session, reply);
        if (typeof reply?.failed === "string") ctx.toast.show({ variant: "error", title: "Sandbox", description: reply.failed });
        return reply;
      } catch (error) {
        ctx.toast.show({ variant: "error", title: "Sandbox", description: `${method} failed: ${errorText(error)}` });
      }
    };
    const toast = (title: string, variant: "default" | "success" | "error" = "default") => ctx.toast.show({ variant, title: "Sandbox", description: title });

    let stop: (() => void) | undefined;
    try {
      stop = rpc().events.on("changed", () => {
        const current = ctx.sessions.current();
        void refresh(current);
        for (const id of Object.keys(store.states)) {
          if (id === "home" || id === current?.id) continue;
          const other = ctx.sessions.list().find((s) => s.id === id) as any;
          if (other) void refresh(other);
        }
      });
    } catch {}
    const offEvents: (() => void)[] = [];
    const listen = (name: string, handler: (data: any) => void) => {
      try {
        offEvents.push(rpc().events.on(name, (event: any) => handler(event?.data ?? event)));
      } catch {}
    };
    listen("ask", () => void refresh(ctx.sessions.current()));
    listen("failed", (payload) => {
      if (payload?.sessionID && !onScreen(payload.sessionID)) return void refresh(ctx.sessions.current());
      const message = `The sandbox can't start (${payload?.reason}). Commands run WITHOUT it in ${payload?.delaySeconds}s; press esc to stop.`;
      ctx.toast.show({ variant: "error", title: "Sandbox", description: message, duration: 10_000 });
      void ctx.attention.notify({ title: "Sandbox", message, variant: "error", id: `failed-${payload?.sessionID}` });
      void refresh(ctx.sessions.current());
    });
    listen("halted", (payload) => {
      if (!onScreen(payload?.sessionID)) return;
      const message = `No answer for ${payload?.target}: the connection was refused and the agent stopped. Prompt again to retry.`;
      ctx.toast.show({ variant: "default", title: "Sandbox", description: message, duration: 10_000 });
      void ctx.attention.notify({ title: "Sandbox", message, variant: "error", id: `halted-${payload?.sessionID}-${payload?.target}` });
    });
    void refresh(ctx.sessions.current());

    // ----------------------------------------------------------------- dialog

    const Modal = (props: { session: MountedSession | undefined; close: () => void }) => {
      const ui = ctx.ui;
      const state = () => store.states[key(props.session)];
      const [view, setView] = createSignal<ListView | undefined>();
      const [sbx, setSbx] = createSignal<SandboxInfo[] | undefined>();
      const [row, setRow] = createSignal(0);
      const [entry, setEntry] = createSignal(0);
      const inSandboxes = () => sbx() !== undefined;
      const on = () => state()?.enabled ?? false;
      const linked = () => state()?.linkedNetwork ?? false;
      let body: HTMLDivElement | undefined;
      let pendingD = 0;
      let pendingG = 0;
      // Keys are ignored while a sub-dialog (prompt, confirm) is open on top of this one.
      let subOpen = 0;
      const sub = async <T,>(work: () => Promise<T>): Promise<T> => {
        subOpen++;
        try {
          return await work();
        } finally {
          subOpen--;
        }
      };

      const entries = (): string[] => {
        const v = view();
        const s = state();
        return v && s ? (s.lists as any)[v.scope][v.kind] : [];
      };
      const configEntries = (): string[] => {
        const v = view();
        if (v?.scope === "env") return state()?.lists.envConfig ?? [];
        if (v?.scope === "path") return state()?.lists.pathConfig[v.kind] ?? [];
        return v?.scope === "global" ? state()?.lists.config[v.kind as "allow" | "deny"] ?? [] : [];
      };
      const length = () => (inSandboxes() ? sbx()!.length : view() ? entries().length : state()?.rows.length ?? 0);
      const selection = () => (view() || inSandboxes() ? entry() : row());

      createEffect(
        track(selection, () =>
          queueMicrotask(() => body?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: "nearest" })),
        ),
      );

      const move = (delta: number) => {
        const next = Math.max(0, Math.min(Math.max(0, length() - 1), selection() + delta));
        if (view() || inSandboxes()) setEntry(next);
        else setRow(next);
      };
      const loadSandboxes = async () => {
        try {
          const reply = await rpc().sandboxes({ sessionID: props.session?.id, directory: props.session?.directory });
          setSbx(Array.isArray(reply?.sandboxes) ? reply.sandboxes : []);
          setEntry((now) => Math.max(0, Math.min(now, (reply?.sandboxes?.length ?? 1) - 1)));
        } catch (error) {
          toast(`Couldn't list the sandboxes: ${errorText(error)}`, "error");
        }
      };
      const openList = (list: ListView) => {
        setView(list);
        setEntry(0);
      };
      const back = () => {
        setSbx(undefined);
        setView(undefined);
      };
      const toggle = () => void call("toggle", props.session, {});

      const reveal = async (path: string | undefined) => {
        if (!path) return;
        if (ctx.desktop && (await ctx.desktop.reveal(path))) return;
        await ctx.system.copy(path);
        toast(`Copied the path: ${path}`);
      };
      const copyCommand = async () => {
        if (!on()) return toast(`Turn the sandbox on first: ${state()?.command?.name ?? "oc-sandbox"} only works while it is on for this project.`);
        const prefix = state()?.command?.prefix;
        if (!prefix) return;
        await ctx.system.copy(prefix);
        toast(`Copied: ${prefix.trim()}`, "success");
      };

      const change = (step: -1 | 1) => {
        const setting = state()?.rows[row()];
        if (!setting) return;
        if (setting.key === "openState") return step === 1 ? void reveal(state()?.stateDir) : undefined;
        if (setting.key === "copyCommand") return step === 1 ? void copyCommand() : undefined;
        if (setting.key === "removeFiles") return step === 1 ? void removeFiles() : undefined;
        if (setting.key === "sandboxes") {
          if (step !== 1) return;
          setSbx([]);
          setEntry(0);
          return void loadSandboxes();
        }
        const list = listKey(setting.key);
        if (list) return step === 1 ? openList(list) : undefined;
        void call("setSetting", props.session, { key: setting.key, step });
      };

      const editEnvList = () => {
        const setting = state()?.rows[row()];
        const mode = state()?.settings.forwardEnvMode;
        if (setting?.key !== "forwardEnvMode" || (mode !== "allow" && mode !== "deny")) return false;
        openList({ scope: "env", kind: mode });
      };
      const openTracked = () => {
        if (state()?.rows[row()]?.key !== "storage") return false;
        const tracked = state()?.tracked;
        if (!tracked?.exists) return toast("There is no .opencode-sandbox folder yet: switch to project-tracked to make it.");
        void reveal(tracked.dir);
      };

      const wipe = async () => {
        const item = sbx()?.[entry()];
        if (!item) return;
        if (item.live) return toast(item.here ? "The sandbox is on for this project. Turn it off first." : "The sandbox is on in another OpenCode. Turn it off there first.");
        const target = item.directory ?? `(unknown project) ${item.hash}`;
        const confirmed = await sub(() =>
          ctx.dialogs.confirm({
            title: "Wipe this sandbox?",
            description: [
              target + ".",
              item.directory && !item.exists ? "The project folder no longer exists." : "",
              `This deletes its sandbox home folder and its saved settings and allow/block lists (${item.allow} allow, ${item.deny} block).`,
              item.exists
                ? "Cancel first if you want to keep white-listed or black-listed hosts: open that project and move them to the global lists (press p in its list)."
                : "The white-listed and black-listed hosts of this project are lost with it.",
              "The project itself is not touched. This can't be undone.",
            ]
              .filter(Boolean)
              .join(" "),
            confirm: "Wipe",
            cancel: "Cancel",
            danger: true,
          }),
        );
        if (!confirmed) return;
        try {
          const reply = await rpc().removeSandbox({ sessionID: props.session?.id, directory: props.session?.directory, hash: item.hash });
          if (Array.isArray(reply?.sandboxes)) setSbx(reply.sandboxes);
          setEntry((now) => Math.min(now, Math.max(0, (reply?.sandboxes?.length ?? 1) - 1)));
          reply?.removed ? toast("Wiped the sandbox.", "success") : toast(String(reply?.reason ?? "Nothing was removed."));
        } catch (error) {
          toast(`Couldn't wipe it: ${errorText(error)}`, "error");
        }
      };

      const removeFiles = async () => {
        const current = state();
        if (!current || current.enabled) return;
        if (!current.files?.exists) return toast("The sandbox left no files for this project.");
        const confirmed = await sub(() =>
          ctx.dialogs.confirm({
            title: "Remove sandbox files for this project?",
            description: `${current.directory}. This deletes the sandbox home folder (${current.files!.home}) and this project's saved settings and allow/block lists (${current.lists.project.allow.length} allow, ${current.lists.project.deny.length} block). Cancel first if you want to keep any white-listed or black-listed hosts: move them to the global lists (open the project list and press p). The project itself is not touched. This can't be undone.`,
            confirm: "Remove",
            cancel: "Cancel",
            danger: true,
          }),
        );
        if (!confirmed) return;
        const reply = await call("removeFiles", props.session, {});
        reply?.removed ? toast("Removed the sandbox files for this project.", "success") : toast(String(reply?.reason ?? "Nothing was removed."));
      };

      const promptPattern = async (title: string, value: string) => {
        const list = view()!;
        const env = list.scope === "env";
        const path = list.scope === "path";
        const result = await sub(() =>
          ctx.dialogs.prompt({
            title,
            description: path
              ? list.kind === "drop"
                ? "A pattern for entries of your own PATH to remove; * matches anything and ~ is your real home, for example ~/.asdf/*"
                : "An entry for PATH: ~/… is the sandbox home (~/.asdf/shims) and ./… is the project (./node_modules/.bin). No absolute paths, no .."
              : env
                ? "An environment variable name; * is allowed at the start or the end, for example AWS_* or *_TOKEN"
                : "A regex tested against host:port, for example ^registry\\.npmjs\\.org:443$ or \\.example\\.com:443$",
            placeholder: path ? (list.kind === "drop" ? "~/.asdf/*" : "~/.asdf/shims") : env ? "AWS_*" : "^www\\.example\\.com:443$",
            value,
          }),
        );
        const pattern = result?.trim();
        const valid = (text: string) => (path ? isValidPathEntry(list.kind as PathKind, text) : env ? isValidEnvPattern(text) : isValid(text));
        if (pattern && !valid(pattern)) {
          toast(path ? `Not a valid PATH entry: ${pattern}` : env ? `Not a valid variable name: ${pattern}` : `Not a valid regex: ${pattern}`, "error");
        }
        return { list, index: entry(), pattern: pattern && valid(pattern) ? pattern : undefined };
      };
      const add = async () => {
        const { list, pattern } = await promptPattern(`Add to ${listTitle(view()!).toLowerCase()}`, list0(view()!));
        if (pattern) {
          await call("listAdd", props.session, { ...list, pattern });
          setEntry(Math.max(0, entries().length - 1));
        }
      };
      const edit = async () => {
        const current = entries()[entry()];
        if (current === undefined) return;
        const { list, index, pattern } = await promptPattern("Edit entry", current);
        if (pattern) await call("listEdit", props.session, { ...list, index, pattern });
      };
      const remove = () => {
        if (inSandboxes()) return void wipe();
        const list = view();
        if (!list || entries()[entry()] === undefined) return;
        void call("listRemove", props.session, { ...list, index: entry() }).then(() => move(0));
      };
      const promote = () => {
        const list = view();
        if (list?.scope !== "project" || entries()[entry()] === undefined) return false;
        void call("listPromote", props.session, { kind: list.kind, index: entry() }).then(() => move(0));
      };

      const onKey = (e: KeyboardEvent) => {
        if (e.metaKey || e.altKey) return;
        const k = e.key;
        const sublist = !!view() || inSandboxes();
        if (e.ctrlKey) {
          if (k === "d") move(10);
          else if (k === "u") move(-10);
          else return;
          return e.preventDefault();
        }
        if (k === "j" || k === "ArrowDown") move(1);
        else if (k === "k" || k === "ArrowUp") move(-1);
        else if (k === "g") {
          const now = Date.now();
          if (now - pendingG < DOUBLE_TAP_MS) move(-100000);
          pendingG = now;
        } else if (k === "G" || k === "End") move(100000);
        else if (k === "Home") move(-100000);
        else if (k === "h" || k === "ArrowLeft" || k === "Backspace") sublist ? back() : k === "Backspace" ? undefined : change(-1);
        else if (k === "l" || k === "ArrowRight" || k === " ") {
          if (sublist) return;
          change(1);
        } else if (k === "Enter") {
          if (view()) void edit();
          else if (inSandboxes()) return;
          else change(1);
        } else if (k === "e") {
          if (view()) void edit();
          else if (editEnvList() === false) return;
        } else if (k === "o") {
          if (sublist || openTracked() === false) return;
        } else if (k === "r") {
          if (!inSandboxes()) return;
          void loadSandboxes();
        } else if (k === "a") {
          if (!view()) return;
          void add();
        } else if (k === "p") {
          if (!view() || promote() === false) return;
        } else if (k === "d") {
          if (!sublist) return;
          const now = Date.now();
          if (now - pendingD < DOUBLE_TAP_MS) {
            pendingD = 0;
            remove();
          } else pendingD = now;
        } else if (k === "-") toggle();
        else return;
        e.preventDefault();
      };
      // On the document, so keys keep working after a click on a footer button or the menu moved focus away.
      const onDocKey = (e: KeyboardEvent) => {
        if (subOpen > 0) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest?.('input, textarea, select, [role="menu"], [role="listbox"], [contenteditable="true"]')) return;
        if ((e.key === "Enter" || e.key === " ") && target?.closest?.("button")) return;
        onKey(e);
      };
      document.addEventListener("keydown", onDocKey);
      onCleanup(() => document.removeEventListener("keydown", onDocKey));

      const valueText = (setting: SettingRow) => {
        if (setting.key === "openState") return state()?.stateDir ?? "";
        if (setting.key === "copyCommand") return state()?.command?.placeholder ?? "";
        if (setting.key === "removeFiles") return on() ? "disabled" : state()?.files?.exists ? "›" : "nothing to remove";
        if (setting.key === "sandboxes") {
          const count = state()?.sandboxCount ?? 0;
          return `${count} ${count === 1 ? "entry" : "entries"} ›`;
        }
        const list = listKey(setting.key);
        if (list) {
          const count = (state()?.lists[list.scope] as any)?.[list.kind]?.length ?? 0;
          const extra = list.scope === "global" ? state()?.lists.config[list.kind as "allow" | "deny"].length ?? 0 : list.scope === "path" ? state()?.lists.pathConfig[list.kind]?.length ?? 0 : 0;
          return `${count} ${count === 1 ? "entry" : "entries"}${extra ? ` + ${extra} from config` : ""} ›`;
        }
        const value = state()?.settings[setting.key as keyof ProjectSettings];
        if (setting.key === "forwardEnvMode") {
          const names = state()?.lists.env[value === "deny" ? "deny" : "allow"].length ?? 0;
          return value === "allow" ? `on: whitelist (${names})` : value === "deny" ? `on: blacklist (${names})` : "off";
        }
        if (setting.key === "storage") return value === "project" ? "project-tracked" : "local";
        if (setting.key === "networkOut" && value === "ask" && state() && !state()!.askSupported) return "ask (needs python3 or node; acts as closed)";
        if (setting.key === "localhost" && linked()) return "n/a on Linux";
        return typeof value === "boolean" ? (value ? "on" : "off") : String(value);
      };
      const valueColor = (setting: SettingRow) => {
        if (setting.key === "removeFiles") return !on() && state()?.files?.exists ? COLOR.love : COLOR.muted;
        if (setting.key === "openState" || setting.key === "sandboxes" || setting.key === "copyCommand" || listKey(setting.key)) return COLOR.iris;
        if (setting.key === "localhost" && linked()) return COLOR.muted;
        const value = state()?.settings[setting.key as keyof ProjectSettings];
        if (typeof value === "boolean") return value ? COLOR.foam : COLOR.muted;
        return VALUE_COLOR[String(value)] ?? COLOR.gold;
      };
      const labelColor = (setting: SettingRow) =>
        setting.key === "removeFiles" ? (on() ? COLOR.muted : COLOR.love) : listKey(setting.key) || setting.key === "openState" || setting.key === "sandboxes" || setting.key === "copyCommand" ? COLOR.iris : undefined;
      const description = () => {
        const setting = state()?.rows[row()];
        if (setting?.key === "removeFiles" && on()) return "This option is disabled while the sandbox is enabled";
        if (setting?.key === "copyCommand") return state()?.command?.guide ?? setting.description;
        if (setting?.key === "storage" && state()?.tracked?.error) {
          return `${setting.description}\n\nThe settings file can't be used, so the last good settings stay in force: ${state()!.tracked!.error}`;
        }
        if (setting?.key === "forwardEnvMode" && state()?.settings.forwardEnvMode === "off") return `${setting.description}\n\nThere is nothing to edit while this is off.`;
        return setting?.description ?? "";
      };

      const muted = { color: COLOR.muted } as const;
      const scroller = { flex: 1, "min-height": "0", "overflow-y": "auto" } as const;
      const rowStyle = (selected: boolean) => ({ display: "flex", gap: "12px", padding: "4px", cursor: "pointer", background: selected ? SELECTED : "none" });

      /** Booleans are switches, the few multi-value settings are dropdowns, everything else is text that acts on click. */
      const Control = (p: { setting: SettingRow; index: number }) => {
        const setting = p.setting;
        const value = () => state()?.settings[setting.key as keyof ProjectSettings];
        const stop = (e: Event) => {
          e.stopPropagation();
          setRow(p.index);
        };
        if (typeof value() === "boolean" && !listKey(setting.key) && !(setting.key === "localhost" && linked())) {
          return (
            <span onClick={stop}>
              <ui.Switch
                label={setting.label}
                hideLabel
                checked={value() as boolean}
                onChange={() => void call("setSetting", props.session, { key: setting.key, step: 1 })}
              />
            </span>
          );
        }
        const choices = CHOICES[setting.key];
        if (choices && !(setting.key === "networkIn" && linked())) {
          return (
            <span onClick={stop}>
              <ui.Select
                label={setting.label}
                options={choices}
                value={String(value())}
                onChange={(next) => void call("setSetting", props.session, { key: setting.key, value: next })}
              />
            </span>
          );
        }
        return (
          <span style={{ "font-weight": 600, color: on() || setting.key === "removeFiles" || setting.key === "sandboxes" ? valueColor(setting) : COLOR.muted }}>
            {valueText(setting)}
          </span>
        );
      };

      const Settings = () => (
        <>
          <div style={scroller}>
            <For each={state()?.rows ?? []}>
              {(setting, index) => (
                <div
                  data-selected={index() === row()}
                  style={rowStyle(index() === row())}
                  onClick={() => {
                    setRow(index());
                    change(1);
                  }}
                >
                  <span style={{ width: "260px", "flex-shrink": 0, color: labelColor(setting) }}>{setting.label}</span>
                  <Control setting={setting} index={index()} />
                </div>
              )}
            </For>
          </div>
          <div style={{ "flex-shrink": 0, "max-height": "35%", "overflow-y": "auto", "border-top": "1px solid var(--border-weak-base, rgba(128,128,128,.25))", "padding-top": "8px", "margin-top": "8px" }}>
            <div style={{ ...muted, "white-space": "pre-wrap" }}>{description()}</div>
            <Show when={linked()}>
              <div style={{ ...muted, "margin-top": "8px" }}>
                On Linux, network in and out change together: the sandbox gets its own network, which either lets traffic through both ways (open) or not at all (ask, closed). Localhost is the sandbox's own, not this machine's.
              </div>
            </Show>
            <Show when={state()?.problem && on()}>
              <div style={{ color: COLOR.love, "margin-top": "8px" }}>{`Sandbox can't start: ${state()!.problem}`}</div>
            </Show>
            <div style={{ ...muted, "margin-top": "8px" }}>Settings are remembered for this project.</div>
          </div>
        </>
      );

      const List = () => (
        <div style={scroller}>
          <For each={entries()}>
            {(pattern, index) => (
              <div data-selected={index() === entry()} style={rowStyle(index() === entry())} onClick={() => setEntry(index())} onDblClick={() => void edit()}>
                <span style={{ color: view()!.kind === "allow" ? COLOR.foam : view()!.kind === "deny" ? COLOR.love : COLOR.iris }}>
                  {view()!.kind === "allow" ? "✓" : view()!.kind === "deny" ? "✗" : "›"}
                </span>
                <span style={{ "font-family": "var(--font-mono, monospace)", "word-break": "break-all" }}>{pattern}</span>
              </div>
            )}
          </For>
          <Show when={entries().length === 0}>
            <div style={muted}>No entries. Press a to add one.</div>
          </Show>
          <Show when={configEntries().length > 0}>
            <div style={{ ...muted, "margin-top": "12px" }}>From opencode.jsonc (edit them there):</div>
            <For each={configEntries()}>{(pattern) => <div style={{ ...muted, "padding-left": "16px", "font-family": "var(--font-mono, monospace)" }}>{pattern}</div>}</For>
          </Show>
        </div>
      );

      const statusOf = (item: SandboxInfo) => {
        const parts = [item.here ? "on in this OpenCode" : item.elsewhere ? "on in another OpenCode" : item.enabled ? "on, but no OpenCode is running it" : "off"];
        if (item.directory && !item.exists) parts.push("project folder is gone");
        if (!item.directory) parts.push("only a leftover home folder");
        if (item.current) parts.push("this project");
        parts.push(`${item.allow} allow, ${item.deny} block`);
        return parts.join(" · ");
      };
      const Sandboxes = () => (
        <>
          <div style={scroller}>
            <For each={sbx() ?? []}>
              {(item, index) => (
                <div data-selected={index() === entry()} style={{ ...rowStyle(index() === entry()), "flex-direction": "column", gap: "0" }} onClick={() => setEntry(index())}>
                  <div style={{ display: "flex", gap: "8px", color: !item.directory || !item.exists ? COLOR.gold : undefined }}>
                    <span style={{ color: item.here ? COLOR.foam : item.elsewhere ? COLOR.iris : COLOR.muted }}>●</span>
                    <span>{item.directory ?? `(unknown project) ${item.hash}`}</span>
                  </div>
                  <div style={{ ...muted, "padding-left": "20px" }}>{statusOf(item)}</div>
                </div>
              )}
            </For>
            <Show when={(sbx() ?? []).length === 0}>
              <div style={muted}>No sandboxes yet.</div>
            </Show>
          </div>
          <div style={{ "flex-shrink": 0, "border-top": "1px solid var(--border-weak-base, rgba(128,128,128,.25))", "padding-top": "8px", "margin-top": "8px", ...muted }}>
            <div>
              {sbx()?.[entry()]?.live
                ? "In use. Turn its sandbox off (in that OpenCode) before wiping it."
                : sbx()?.[entry()]
                  ? "Press dd to wipe it: deletes its sandbox home folder and its saved settings and allow/block lists. The project itself is not touched."
                  : ""}
            </div>
            <div>Yellow: the project folder no longer exists.</div>
          </div>
        </>
      );

      const title = () => `Sandbox${view() ? ` · ${listTitle(view()!)}` : inSandboxes() ? " · All sandboxes" : ""}`;
      const sublist = () => !!view() || inSandboxes();
      const items = (): any[] => [
        { label: "Close", keys: ["esc"], onSelect: () => props.close() },
        { label: "Back", keys: ["backspace"], disabled: !sublist(), onSelect: back },
        { label: "Add entry", keys: ["a"], disabled: !view(), onSelect: () => void add() },
        { label: "Edit entry", keys: ["e"], disabled: !view(), onSelect: () => void edit() },
        { label: "Remove / wipe", keys: ["d", "d"], disabled: !sublist(), onSelect: remove },
        { label: "Promote to global list", keys: ["p"], disabled: view()?.scope !== "project", onSelect: () => void promote() },
        { label: "Refresh sandboxes", keys: ["r"], disabled: !inSandboxes(), onSelect: () => void loadSandboxes() },
        { label: "Edit ENV list", keys: ["e"], disabled: sublist(), onSelect: () => void editEnvList() },
        { label: "Open .opencode-sandbox", keys: ["o"], disabled: sublist(), onSelect: () => void openTracked() },
        { label: "Sandbox on/off", keys: ["-"], onSelect: toggle },
        { type: "separator" },
        { label: "Move down / up", keys: ["j", "k"], disabled: true, onSelect: () => {} },
        { label: "Top / bottom", keys: ["g", "g", "G"], disabled: true, onSelect: () => {} },
        { label: "Change value / open", keys: ["h", "l", "space", "enter"], disabled: true, onSelect: () => {} },
      ];

      return (
        <ui.Dialog
          size="x-large"
          title={title()}
          description={`${state()?.directory ?? ""}${state()?.backend ? ` · ${state()!.backend}` : ""}${state()?.failed ? " · failed to start" : ""}`}
          footer={
            <div style={{ display: "flex", gap: "8px", "justify-content": "flex-end", "align-items": "center", width: "100%" }}>
              <Show when={view()}>
                <ui.Button variant="ghost" size="normal" onClick={() => void add()}>add (a)</ui.Button>
              </Show>
              <ui.Menu label="more" trigger="button" icon="menu" placement="top-end" items={items()} />
              <ui.Button variant={on() ? "contrast" : "ghost"} size="normal" onClick={toggle}>{`${on() ? "ON" : "OFF"} (-)`}</ui.Button>
            </div>
          }
        >
          <div ref={(el) => (body = el)} style={{ display: "flex", "flex-direction": "column", height: HEIGHT, overflow: "hidden", outline: "none" }}>
            <Show when={sublist()}>
              <div style={{ display: "flex", "align-items": "center", gap: "8px", "flex-shrink": 0, "margin-bottom": "8px" }}>
                <ui.Tooltip value="Back" keys={["backspace"]}>
                  <ui.IconButton icon="arrow-left" label="Back" variant="ghost" size="small" onClick={back} />
                </ui.Tooltip>
                <b>{view() ? listTitle(view()!) : "All sandboxes"}</b>
              </div>
            </Show>
            {view() ? <List /> : inSandboxes() ? <Sandboxes /> : <Settings />}
          </div>
        </ui.Dialog>
      );
    };

    const openModal = (session: MountedSession | undefined) => {
      void refresh(session);
      ctx.dialogs.open((dialog) => <Modal session={session} close={dialog.close} />);
    };

    // ------------------------------------------------------------- entry points

    // In a session: next to the context and details buttons in the header.
    ctx.add(Slot, {
      at: "session.header",
      order: -9,
      render: (input) => {
        createEffect(track(() => input.session.id, () => void refresh(input.session)));
        const state = () => store.states[key(input.session)];
        return (
          <ctx.ui.Tooltip value={state()?.failed ? "Sandbox: can't start" : state()?.enabled ? "Sandbox: on" : "Sandbox: off"}>
            <ctx.ui.IconButton
              icon={state()?.enabled ? ctx.icons.cube : ctx.icons.cubeOff}
              label="Sandbox"
              variant="ghost"
              pressed={state()?.enabled}
              onClick={() => openModal(input.session)}
            />
          </ctx.ui.Tooltip>
        );
      },
    });

    // On the start screen, where there is no session.
    ctx.add(TitlebarItem, (): TitlebarItem | undefined => {
      if (ctx.sessions.current()) return undefined;
      const state = store.states.home;
      return {
        id: "sandbox-mode",
        label: state?.enabled ? "Sandbox on" : "Sandbox off",
        icon: state?.enabled ? ctx.icons.cube : ctx.icons.cubeOff,
        pressed: state?.enabled,
        run: () => openModal(undefined),
      };
    });

    ctx.add(Command, () => ({
      id: "open",
      title: "Sandbox settings",
      group: "Sandbox",
      slash: { name: "sandbox" },
      run: () => openModal(ctx.sessions.current()),
    }));

    // The TUI's `<leader>o` (the `keybind` option, `leader` for the leader chord; default ctrl+o).
    const offKeys = installLeader(ctx.options.leader as string | undefined, [
      { bind: typeof ctx.options.keybind === "string" ? ctx.options.keybind : "<leader>o", run: () => openModal(ctx.sessions.current()) },
    ]);

    return () => {
      stop?.();
      for (const off of offEvents) off();
      clearInterval(ticker);
      askOpen?.handle.close();
      offKeys();
    };
  },
});
