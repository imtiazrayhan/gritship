import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

// Build before electron-builder signs the bundle. Only the build Mac needs the command line tools.
export default function afterPack({ appOutDir }) {
  execFileSync('/usr/bin/clang', [
    '-arch',
    'arm64',
    '-mmacosx-version-min=13.0',
    'build/swap.c',
    '-o',
    join(appOutDir, 'GritShip.app/Contents/MacOS/GritShipSwap'),
  ]);
}
