import { Plugin } from '@opencode/plugin/gui';
import cube from './icons/cube.svg?raw';
import cubeOff from './icons/cube-off.svg?raw';

/** The plugin's declarations, apart from the setup, so the files in src/gui can type `ctx` from them. */
export const declarations = Plugin.define({ icons: { cube, cubeOff } });
export type Ctx = Parameters<Plugin.Setup<typeof declarations>>[0];
