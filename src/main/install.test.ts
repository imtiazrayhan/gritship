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

  const load = createRequire(import.meta.url);
  const hasElectron = () => {
    try {
      const dir = path.dirname(load.resolve('electron/package.json'));
      const ready =
        Boolean(process.env['ELECTRON_OVERRIDE_DIST_PATH']) ||
        fs.existsSync(path.join(dir, 'path.txt')) ||
        fs.existsSync(path.join(dir, 'dist', 'Electron.app'));
      if (!ready) return false;
      const bin: unknown = load('electron');
      return typeof bin === 'string' && fs.existsSync(bin);
    } catch {
      return false;
    }
  };
  // Isolated checks disable install scripts, so Electron's binary is not downloaded there.
  // Keep the real Electron check mandatory everywhere else and whenever the binary is present.
  const isolatedWithoutElectron = process.env['GRITSHIP_ISOLATED_CHECK'] === '1' && !hasElectron();

  async function buildInstaller(outDir: string) {
    const { build } = await import('vite');
    await build({
      configFile: false,
      logLevel: 'silent',
      build: {
        ssr: 'src/main/install.ts',
        outDir,
        rolldownOptions: { output: { format: 'cjs', entryFileNames: 'install.cjs' } },
      },
    });
  }

  it('clears the previous app archive via original-fs so a second update can start', async () => {
    const home = folder();
    const dir = path.join(home, 'GritShip Update');
    const resources = path.join(dir, 'GritShip.app/Contents/Resources');
    const archive = path.join(resources, 'app.asar');
    const code = path.join(home, 'code');
    await buildInstaller(code);

    // Plain Node treats app.asar as a regular file, so intercept fs module loads with blocked
    // wrappers instead of mutating node:fs in place (which Node's internal rimraf calls).
    const script = path.join(home, 'check.cjs');
    const check = `
      const assert = require('node:assert/strict');
      const realFs = require('node:fs');
      const realFsp = require('node:fs/promises');
      const Module = require('node:module');
      const path = require('node:path');
      assert.equal(Boolean(process.versions.electron), false);
      const dir = path.join(__dirname, 'GritShip Update');
      const removed = [];
      const track = (fn) => (...args) => {
        removed.push([path.resolve(String(args[0])), args[1]]);
        return fn(...args);
      };
      const disk = { ...realFs, promises: { ...realFsp } };
      const blockedFsp = { ...realFsp };
      const blockedFs = { ...realFs, promises: blockedFsp };
      for (const key of ['rm', 'rmSync', 'rmdir', 'rmdirSync', 'unlink', 'unlinkSync']) {
        disk[key] = track(realFs[key]);
        blockedFs[key] = () => {
          throw Error('Regular fs cannot remove app.asar');
        };
      }
      for (const key of ['rm', 'rmdir', 'unlink']) {
        disk.promises[key] = track(realFsp[key]);
        blockedFsp[key] = () => Promise.reject(Error('Regular fs cannot remove app.asar'));
      }
      const loadModule = Module._load;
      Module._load = function (request) {
        if (request === 'original-fs') return disk;
        if (request === 'fs' || request === 'node:fs') return blockedFs;
        if (request === 'fs/promises' || request === 'node:fs/promises') return blockedFsp;
        return loadModule.apply(this, arguments);
      };
      const builtin = process.getBuiltinModule;
      process.getBuiltinModule = (name) => {
        if (name === 'original-fs') return disk;
        if (name === 'fs' || name === 'node:fs') return blockedFs;
        if (name === 'fs/promises' || name === 'node:fs/promises') return blockedFsp;
        return builtin.call(process, name);
      };
      const { installer } = require('./code/install.cjs');
      const files = installer(__dirname, __dirname, () => {});
      files.clean().then(
        () => {
          assert.ok(
            removed.some(
              ([target, opts]) =>
                target === dir && opts?.recursive === true && opts?.force === true,
            ),
            'Expected original-fs to remove the update folder recursively with force',
          );
          process.exit(0);
        },
        (err) => {
          console.error(err);
          process.exit(1);
        },
      );
    `;
    fs.writeFileSync(script, check);
    fs.mkdirSync(resources, { recursive: true });
    const { createPackage, statFile } = await import('@electron/asar');
    await createPackage(code, archive);
    expect(statFile(archive, 'install.cjs')).toBeDefined();
    const stat = fs.statSync(archive);
    expect(stat.isFile()).toBe(true);
    expect(stat.size).toBeGreaterThan(0);
    execFileSync(process.execPath, [script], {
      env: { HOME: home, CFFIXED_USER_HOME: home, PATH: '/usr/bin:/bin' },
      timeout: 15_000,
    });
    expect(fs.existsSync(dir)).toBe(false);
  }, 30_000);

  it.skipIf(process.platform !== 'darwin' || isolatedWithoutElectron)(
    'clears the previous app archive in Electron so a second update can start',
    async () => {
      const electron: string = load('electron');
      const home = folder();
      const dir = path.join(home, 'GritShip Update');
      const resources = path.join(dir, 'GritShip.app/Contents/Resources');
      const archive = path.join(resources, 'app.asar');
      const code = path.join(home, 'code');
      await buildInstaller(code);

      const script = path.join(home, 'check.cjs');
      const check = `
        const assert = require('node:assert/strict');
        assert.equal(Boolean(process.versions.electron), true);
        const { app } = require('electron');
        const { installer } = require('./code/install.cjs');
        const files = installer(__dirname, __dirname, () => {});
        files.clean().then(
          () => app.exit(0),
          (err) => {
            console.error(err);
            app.exit(1);
          },
        );
      `;
      fs.writeFileSync(script, check);
      fs.mkdirSync(resources, { recursive: true });
      const source = path.resolve(path.dirname(electron), '../Resources/default_app.asar');
      fs.copyFileSync(source, archive);
      const stat = fs.statSync(archive);
      expect(stat.isFile()).toBe(true);
      expect(stat.size).toBeGreaterThan(0);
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
