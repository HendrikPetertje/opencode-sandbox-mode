import type { Server } from '../context.ts';

/** Checks that the sandbox starts on this machine; the reason it doesn't is kept in `shared.problem`. */
export function probe({ shared }: Server): string | undefined {
  shared.probed = true;
  shared.problem = shared.backend ? shared.backend.probe() : `no sandbox for ${process.platform}`;
  return shared.problem;
}
