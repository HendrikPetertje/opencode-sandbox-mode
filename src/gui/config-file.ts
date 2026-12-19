/** Where the "Open opencode.jsonc" row of the settings sends the file. */
interface Target {
  id?: string;
  directory?: string;
}

/**
 * "Open opencode.jsonc": the server half says where the file is. It opens in a tab of the session's side region when
 * it lies inside the session's folder, else in an editor, which is picked once from the installed apps and
 * remembered. `over` brings a dialog back that a host dialog (the app picker) closed.
 */
export function createConfigFile(
  ctx: WindowContext,
  rpcId: string,
  over: <T>(work: () => Promise<T>) => Promise<T> = (work) => work(),
) {
  const Server = ctx.GetService('Server');
  const Workspace = ctx.GetService('Workspace');
  const Dialog = ctx.GetService('Dialog');
  const System = ctx.GetService('System');
  const Toast = ctx.GetService('Toast');
  const favourite = ctx.GetService('Store').Value<string>('editorApp', '');

  const locate = async (): Promise<string | undefined> => {
    const reply = await Server.RpcAsync(rpcId, 'configFile', {});
    if (!reply.ok) throw new Error(reply.error ?? `HTTP ${reply.status}`);
    const json = reply.json as { output?: { path?: unknown }; path?: unknown } | undefined;
    const path = json?.output?.path ?? json?.path;
    return typeof path === 'string' ? path : undefined;
  };

  const pickEditor = async (): Promise<string | undefined> => {
    const apps = Workspace.OpenInApps();
    const saved = favourite.Get();
    if (saved && apps.some((app) => app.id === saved)) return saved;
    if (apps.length === 0) return undefined;
    const id = await over(() =>
      Dialog.SelectAsync({
        title: 'Open with',
        placeholder: 'Search apps',
        options: apps.map((app) => ({ value: app.id, label: app.name })),
      }),
    );
    if (id) favourite.Set(id);
    return id ?? undefined;
  };

  const open = async (target?: Target) => {
    try {
      const path = await locate();
      if (!path) return void Toast.Show({ title: "Couldn't find opencode.jsonc", variant: 'error' });
      if (target?.id && target.directory && Workspace.Relative(path, target.directory) !== null) {
        Dialog.Close();
        return Workspace.OpenFile(target.id, path);
      }
      const editor = await pickEditor();
      if (editor) Workspace.OpenIn(editor, path);
      else System.Reveal(path);
    } catch (error) {
      Toast.Show({ title: "Couldn't open opencode.jsonc", description: String(error), variant: 'error' });
    }
  };

  return { open };
}
