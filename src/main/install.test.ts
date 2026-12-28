import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installed, installer, replace, unpack } from './install';

const folders: string[] = [];
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-install-')));
  folders.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('installing an update', () => {
  it('only targets the installed app in either Applications folder', () => {
    const program = '/GritShip.app/Contents/MacOS/GritShip';
    for (const dir of ['/Applications', '/Users/test/Applications']) {
      expect(installed(dir + program, '/Users/test')).toBe(dir + '/GritShip.app');
    }
    for (const dir of ['/Volumes/GritShip', '/private/tmp', '/Users/test/Downloads'])
      expect(installed(dir + program, '/Users/test')).toBeUndefined();
    expect(installed('/Applications/Electron.app/Contents/MacOS/Electron')).toBeUndefined();
  });

  it.each(['success', 'copy failed', 'wrong version', 'wrong app', 'broken signature'])(
    'copies from a read-only image, detaches it and verifies the copy (%s)',
    async (what) => {
      const target = path.join(folder(), 'Staged.app');
      const run = vi.fn(async (bin: string, args: readonly string[]) => {
        let out = '';
        if (args[0] === 'attach') fs.mkdirSync(path.join(args.at(-1)!, 'GritShip.app'));
        if (args[0] === 'detach') fs.rmdirSync(path.join(args[1]!, 'GritShip.app'));
        if (bin === '/usr/bin/ditto') {
          if (what === 'copy failed') throw Error(what);
          fs.mkdirSync(path.join(target, 'Contents/MacOS'), { recursive: true });
          fs.writeFileSync(path.join(target, 'Contents/MacOS/GritShip'), 'app', { mode: 0o700 });
        }
        if (args[1] === 'CFBundleIdentifier')
          out = what === 'wrong app' ? 'other' : 'com.gritship.app';
        if (args[1] === 'CFBundleExecutable') out = 'GritShip';
        if (args[1] === 'CFBundleShortVersionString')
          out = what === 'wrong version' ? '0.5.0' : '1.0.0';
        if (bin === '/usr/bin/codesign' && what === 'broken signature') throw Error(what);
        return { out, err: '', code: 0 };
      });
      const result = unpack('image.dmg', target, '1.0.0', run);
      if (what === 'success') {
        await result;
        expect(run).toHaveBeenCalledWith('/usr/bin/codesign', [
          '--verify',
          '--deep',
          '--strict',
          target,
        ]);
      } else await expect(result).rejects.toThrow();
      const mount = run.mock.calls[0]![1];
      expect(mount).toContain('-readonly');
      expect(run).toHaveBeenCalledWith('/usr/bin/hdiutil', ['detach', mount.at(-1)]);
      expect(fs.existsSync(mount.at(-1)!)).toBe(false);
    },
  );

  it('rejects an image changed while waiting before mounting it', async () => {
    const data = folder();
    const dir = path.join(data, 'GritShip Update');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'update.dmg'), 'tampered');
    const restart = vi.fn();
    const files = installer(folder(), data, restart);
    await expect(
      files.install({ version: '1.2.0', name: 'image', digest: 'unmatched', size: 8 }, () => true),
    ).rejects.toThrow('download changed');
    expect(restart).not.toHaveBeenCalled();
    await files.clean();
    expect(fs.existsSync(dir)).toBe(false);
  });

  it.skipIf(process.platform !== 'darwin')(
    'clears the previous app archive in Electron so a second update can start',
    async () => {
      // Plain Node treats app.asar as a file even when Electron would open it as a directory.
      const home = folder();
      const electron: string = createRequire(import.meta.url)('electron');
      const archive = path.resolve(path.dirname(electron), '../Resources/default_app.asar');
      const dir = path.join(home, 'GritShip Update');
      const resources = path.join(dir, 'GritShip.app/Contents/Resources');
      fs.mkdirSync(resources, { recursive: true });
      fs.copyFileSync(archive, path.join(resources, 'app.asar'));
      const { build } = await import('vite');
      await build({
        configFile: false,
        logLevel: 'silent',
        build: {
          ssr: 'src/main/install.ts',
          outDir: path.join(home, 'code'),
          rolldownOptions: { output: { format: 'cjs', entryFileNames: 'install.cjs' } },
        },
      });
      const script = path.join(home, 'check.cjs');
      fs.writeFileSync(
        script,
        `const { app } = require('electron');
         const { installer } = require('./code/install.cjs');
         const files = installer(__dirname, __dirname, () => {});
         files.clean().then(() => app.exit(0), err => { console.error(err); app.exit(1); });`,
      );
      execFileSync(electron, [script], {
        env: { HOME: home, CFFIXED_USER_HOME: home, PATH: '/usr/bin:/bin' },
        timeout: 15_000,
      });
      expect(fs.existsSync(dir)).toBe(false);
    },
    30_000,
  );

  it.skipIf(process.platform !== 'darwin' || process.arch !== 'arm64')(
    'exchanges two complete app bundles on a Mac and swaps back if restart fails',
    async () => {
      const root = folder();
      const bundle = path.join(root, 'GritShip.app');
      const staged = path.join(root, 'next version.app');
      fs.mkdirSync(path.join(bundle, 'Contents/MacOS'), { recursive: true });
      execFileSync(process.execPath, [
        '--input-type=module',
        '-e',
        "import pack from './build/afterPack.mjs'; pack({ appOutDir: process.argv[1] })",
        root,
      ]);
      fs.mkdirSync(staged);
      fs.writeFileSync(path.join(staged, 'new'), 'next');
      const newApp = () => fs.existsSync(path.join(bundle, 'new'));
      const restart = vi.fn(() => {
        expect(newApp()).toBe(true);
        throw Error('could not relaunch');
      });
      await expect(replace(bundle, staged, restart)).rejects.toThrow('could not relaunch');
      expect(newApp()).toBe(false);
      await expect(replace(bundle, path.join(root, 'missing'), restart)).rejects.toThrow();
      expect(restart).toHaveBeenCalledTimes(1);
      expect(newApp()).toBe(false);
      await replace(bundle, staged, () => {});
      expect(newApp()).toBe(true);
      expect(fs.existsSync(path.join(staged, 'Contents/MacOS/GritShipSwap'))).toBe(true);
    },
    30_000,
  );
});
