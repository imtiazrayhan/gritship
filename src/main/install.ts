import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { download, type Update } from './download';
import { exec } from './engine/exec';
import { APP_ID } from './login';

const program = 'Contents/MacOS/GritShip';
const helper = program + 'Swap';

/** Only replace our own installed bundle. A download, mounted disk or source checkout stays put. */
export function installed(executable: string, home = os.homedir()) {
  return ['/Applications', path.join(home, 'Applications')]
    .map((dir) => path.join(dir, 'GritShip.app'))
    .find((bundle) => path.join(bundle, program) === executable);
}

/** Mount only a verified image and leave nothing mounted while waiting for agents. */
export async function unpack(image: string, target: string, version: string, run = exec) {
  const volume = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'gritship-image-'));
  try {
    await run('/usr/bin/hdiutil', [
      'attach',
      image,
      '-readonly',
      '-nobrowse',
      '-noautoopen',
      '-mountpoint',
      volume,
    ]);
    try {
      const source = path.join(volume, 'GritShip.app');
      if (!(await fs.promises.lstat(source)).isDirectory()) throw Error('Missing app.');
      await run('/usr/bin/ditto', [source, target]);
    } finally {
      await run('/usr/bin/hdiutil', ['detach', volume]);
    }
  } finally {
    // Never remove recursively in case the disk could not be detached.
    await fs.promises.rmdir(volume).catch(() => {});
  }

  const info = path.join(target, 'Contents/Info.plist');
  const field = async (key: string) =>
    (await run('/usr/bin/plutil', ['-extract', key, 'raw', info])).out.trim();
  if (
    (await field('CFBundleIdentifier')) !== APP_ID ||
    (await field('CFBundleShortVersionString')) !== version ||
    (await field('CFBundleExecutable')) !== 'GritShip'
  )
    throw Error('Unexpected Mac app.');
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', target]);
  await fs.promises.access(path.join(target, program), fs.constants.X_OK);
}

/** Swap back if Electron cannot schedule the restart. Keep the old bundle until the next launch. */
export async function replace(bundle: string, staged: string, restart: () => void) {
  await exec(path.join(bundle, helper), [bundle, staged]);
  try {
    restart();
  } catch (error) {
    await exec(path.join(staged, helper), [bundle, staged]);
    throw error;
  }
}

export function installer(bundle: string, data: string, restart: () => void) {
  const folder = path.join(data, 'GritShip Update');
  const image = path.join(folder, 'update.dmg');
  const staged = path.join(folder, 'GritShip.app');
  const original = fs.statSync(bundle, { bigint: true });
  const clean = async () => {
    // Electron's regular fs opens the old app.asar as a directory and leaves the archive behind.
    const disk = (process.getBuiltinModule('original-fs') as typeof fs | undefined) ?? fs;
    await disk.promises.rm(folder, { recursive: true, force: true });
  };
  return {
    clean,
    async prepare(update: Update) {
      await clean();
      await fs.promises.mkdir(folder, { mode: 0o700 });
      await download(update, image);
    },
    async install(update: Update, idle: () => boolean) {
      // The owner may have waited hours or days after the download. Check the bytes on disk
      // again against the signed digest kept in memory before giving them to macOS.
      const hash = createHash('sha256');
      for await (const chunk of fs.createReadStream(image)) hash.update(chunk);
      if ('sha256:' + hash.digest('hex') !== update.digest) throw Error('The download changed.');
      await unpack(image, staged, update.version);
      const current = fs.lstatSync(bundle, { bigint: true });
      if (original.ino !== current.ino || original.dev !== current.dev || !idle())
        throw Error('The installation or work in progress changed.');
      await replace(bundle, staged, restart);
    },
  };
}
