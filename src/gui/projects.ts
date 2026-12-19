/** A project the user has worked in lately: the folder and when one of its sessions last changed. */
export interface Project {
  directory: string;
  updated: number;
}

/** How many projects the picker lists. */
export const RECENT_PROJECTS = 20;

/** The project folders of the known sessions, most recently used first, each once. */
export function recentProjects(sessions: Session[]): Project[] {
  const latest = new Map<string, number>();
  for (const session of sessions) {
    if (!session.directory) continue;
    const at = session.updated ?? session.created ?? 0;
    if (at >= (latest.get(session.directory) ?? -1)) latest.set(session.directory, at);
  }
  return [...latest]
    .map(([directory, updated]) => ({ directory, updated }))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, RECENT_PROJECTS);
}

/** The folder with the home folder as `~`. */
export const shortPath = (directory: string, home: string | undefined) =>
  home && (directory === home || directory.startsWith(`${home}/`)) ? `~${directory.slice(home.length)}` : directory;

/** The last part of a folder's path, for a row title. */
export const baseName = (directory: string) => directory.split('/').filter(Boolean).pop() ?? directory;
