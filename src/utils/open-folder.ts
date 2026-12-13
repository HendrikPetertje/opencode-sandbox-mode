import { spawn } from 'node:child_process';

/** Opens a folder in the OS file manager (Finder on macOS). */
export function openFolder(dir: string): void {
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  spawn(opener, [dir], { detached: true, stdio: 'ignore' })
    .on('error', () => {})
    .unref();
}
