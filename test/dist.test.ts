// What `npm run dist` makes, and how a release of it is made, as the settings of both say it. The
// app itself is not made here: that takes a minute and a download. These tests fail when a
// setting on which the docs rely has changed.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import config from '../electron.vite.config';
import { agentFile, agentFor, APP_ID } from '../src/main/login';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string) => fs.readFileSync(root + file, 'utf8');

const settings = read('electron-builder.yml');
const { dependencies, license, productName, scripts, version } = JSON.parse(
  read('package.json'),
) as {
  dependencies: Record<string, string>;
  license: string;
  productName?: string;
  scripts: Record<string, string>;
  version: string;
};

/** The values of a setting, wherever it stands in the file. A comment is none. */
const valuesOf = (name: string) =>
  [...settings.matchAll(new RegExp(`^[ -]*${name}: *(.+)$`, 'gm'))].map((found) => found[1]);

describe('the app for download', () => {
  it('ships the same GPLv3 license as the source', () => {
    const lock = JSON.parse(read('package-lock.json')) as { packages: { '': { license: string } } };
    expect(license).toBe('GPL-3.0-only');
    expect(lock.packages[''].license).toBe(license);
    expect(settings).toContain('\n  - LICENSE\n');
    expect(read('LICENSE')).toMatch(/GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/);
    expect(read('LICENSE')).toContain('END OF TERMS AND CONDITIONS');
  });

  it('has one id that stays', () => {
    // macOS keeps the settings of an app under its id. With another id it is another app.
    expect(valuesOf('appId')).toEqual(['com.gritship.app']);
    // The app names itself by it to macOS, in the file that starts it at login.
    expect(APP_ID).toBe('com.gritship.app');
  });

  it('is named GritShip, also in its menu', () => {
    // Electron reads this field too. Without it the menu says "About gritship".
    expect(productName).toBe('GritShip');
    expect(valuesOf('productName')).toEqual([]);
  });

  it('is one .dmg, for a Mac with Apple silicon', () => {
    expect(valuesOf('target')).toEqual(['dmg']);
    expect(valuesOf('arch')).toEqual(['arm64']);
  });

  it('uses ad hoc signing for local builds, also on a Mac that has an identity', () => {
    expect(valuesOf('identity')).toEqual(["'-'"]);
    expect(valuesOf('hardenedRuntime')).toEqual(['false']);
    expect(valuesOf('notarize')).toEqual(['false']);
  });

  it('requires the selected Developer ID team and hardened runtime for a release', () => {
    expect(scripts['dist:release']).toBe(
      'electron-builder --mac --publish never --config build/release.mjs',
    );
    const load = (team: string) =>
      spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          "import config from './build/release.mjs'; console.log(JSON.stringify(config))",
        ],
        { cwd: root, env: { APPLE_TEAM_ID: team }, encoding: 'utf8' },
      );
    for (const team of ['', '-', 'A123456789 extra']) expect(load(team).status).toBe(1);
    const signed = load('A123456789');
    expect(signed.status, signed.stderr).toBe(0);
    expect(JSON.parse(signed.stdout)).toMatchObject({
      extends: './electron-builder.yml',
      forceCodeSigning: true,
      mac: {
        type: 'distribution',
        identity: '(A123456789)',
        hardenedRuntime: true,
        entitlements: 'build/release.plist',
        entitlementsInherit: 'build/release.plist',
      },
      dmg: { sign: true },
    });
    const rights = read('build/release.plist');
    expect(rights.match(/<key>.*?<\/key>/g)).toEqual([
      '<key>com.apple.security.cs.allow-jit</key>',
    ]);
    expect(rights).toMatch(/allow-jit<\/key>\s*<true\s*\/>/);
  });

  it('does not run as a plain Node.js, and takes no inspector of Node.js', () => {
    expect(valuesOf('runAsNode')).toEqual(['false']);
    expect(valuesOf('enableNodeOptionsEnvironmentVariable')).toEqual(['false']);
    expect(valuesOf('enableNodeCliInspectArguments')).toEqual(['false']);
    expect(valuesOf('onlyLoadAppFromAsar')).toEqual(['true']);
    expect(valuesOf('enableEmbeddedAsarIntegrityValidation')).toEqual(['true']);
  });

  it('is made from a new build, and is published nowhere', () => {
    expect(scripts['dist']).toBe('npm run build && electron-builder --mac --publish never');
    expect(valuesOf('publish')).toEqual(['null']);
  });

  // electron-vite leaves the packages of the app out of the main process and has it ask for them
  // in node_modules. The app for download has no such folder, so it would not start.
  it('has in its own code every package that it needs', () => {
    const { main } = config as { main: { build?: { externalizeDeps?: { exclude?: string[] } } } };
    const page = ['react', 'react-dom'];

    expect(settings).toMatch(/^ +- '!node_modules'$/m);
    expect(main.build?.externalizeDeps?.exclude).toEqual(
      Object.keys(dependencies).filter((name) => !page.includes(name)),
    );
  });

  // MIT and ISC ask that their text goes with the code. A new version of a package can need another
  // package, which nobody chose by name.
  it('holds the license of every package in its code that asks for that', () => {
    const { packages } = JSON.parse(read('package-lock.json')) as {
      packages: Record<string, { license?: string; dependencies?: Record<string, string> }>;
    };
    const inside = new Set<string>();
    const add = (name: string, by: string) => {
      // As Node.js finds a package: first in the folder of the one that needs it, then further up.
      let from = by;
      while (from && !packages[`${from}/node_modules/${name}`]) {
        from = from.replace(/\/?node_modules\/(?:@[^/]+\/)?[^/]+$/, '');
      }
      const at = `${from ? `${from}/` : ''}node_modules/${name}`;
      if (inside.has(at)) return;
      inside.add(at);
      for (const next of Object.keys(packages[at]?.dependencies ?? {})) add(next, at);
    };
    for (const name of Object.keys(dependencies)) add(name, '');
    const files = new Map(
      [...settings.matchAll(/^ +- '?(\S+)\/(LICENSE[.\w]*)'?$/gm)].map(([, name, file]) => [
        name,
        file,
      ]),
    );
    const asking = [...inside].filter((at) => packages[at]?.license !== 'MIT-0');
    const nameOf = (at: string) =>
      at.slice(at.lastIndexOf('node_modules/') + 'node_modules/'.length);

    expect(inside.size).toBeGreaterThan(20);
    expect([...files.keys()].sort()).toEqual([...new Set(asking.map(nameOf))].sort());
    // Two versions of one package can be in the app. electron-builder copies nothing out of a
    // node_modules folder that is inside a package, so one text has to be right for both.
    for (const at of asking) {
      const file = files.get(nameOf(at));
      expect(read(`${at}/${file}`), at).toBe(read(`node_modules/${nameOf(at)}/${file}`));
    }
  });

  it('has an icon', () => {
    // electron-builder takes the icon of Electron when this file is not there, and says so only
    // in its output.
    expect(fs.existsSync(root + 'build/icon.icns')).toBe(true);
  });

  it('holds the icon of the menu bar, for a plain and for a sharp screen', () => {
    // Without the files the app shows an empty place in the menu bar, and says so nowhere.
    const wide = (file: string) => fs.readFileSync(root + file).readUInt32BE(16);
    for (const [file, points] of [
      ['build/menuTemplate.png', 18],
      ['build/menuTemplate@2x.png', 36],
    ] as const) {
      expect(settings, file).toContain(`\n  - ${file}\n`);
      expect(wide(file), file).toBe(points);
    }
  });
});

describe('the page "Download the app"', () => {
  const page = read('site/docs/download/index.html');

  // Only the Electron of a Mac names it. On Linux, where the checks on GitHub run, npm installs
  // the Electron of Linux.
  const plist = 'node_modules/electron/dist/Electron.app/Contents/Info.plist';

  it.skipIf(!fs.existsSync(root + plist))(
    'names the oldest macOS on which this Electron starts',
    () => {
      const electron = read(plist);
      const oldest = /<key>LSMinimumSystemVersion<\/key>\s*<string>(\d+)/.exec(electron)?.[1];

      expect(oldest).toBeTruthy();
      expect(page).toContain(`macOS ${oldest} or newer`);
      expect(read('README.md')).toContain(`macOS ${oldest} or newer`);
    },
  );

  it('names the file and the id as they are, and the README the command', () => {
    // electron-builder names the file after the product, the version and the kind of Mac.
    expect(page).toContain(`${productName}-1.2.0-${valuesOf('arch')[0]}.dmg`);
    expect(read('README.md')).toContain('npm run dist');
    expect(page).toContain(`~/Library/Preferences/${valuesOf('appId')[0]}.plist`);
    expect(page).toContain(`~/Library/Application Support/${productName}`);
  });

  it('names the file for the start at login, and the page about files shows all of it', () => {
    const files = read('site/docs/files-on-your-mac/index.html');
    const file = agentFile('~');
    const text = agentFor(`/Applications/${productName}.app/Contents/MacOS/${productName}`);

    expect(page).toContain(file);
    expect(files).toContain(file);
    expect(files.replaceAll('&lt;', '<').replaceAll('&gt;', '>')).toContain(text.trim());
  });
});

describe('the release on GitHub', () => {
  const release = read('.github/workflows/release.yml');

  it('starts from a version tag and from nothing else', () => {
    expect(release).toMatch(/^on:\n {2}push:\n {4}tags: \['v\*'\]\n\n/m);
  });

  it('points each Mac download to the source at its own tag', () => {
    expect(release).toContain('https://github.com/$GH_REPO/tree/$GITHUB_REF_NAME');
  });

  it('goes on only when the tag is the version of package.json', () => {
    const step = /Compare the tag [^\n]*\n +run: \|\n([\s\S]*?)\n {6}- /.exec(release)?.[1] ?? '';
    const ends = (tag: string) =>
      spawnSync('bash', ['-ec', step], {
        cwd: root,
        env: { ...process.env, GITHUB_REF_NAME: tag },
      }).status;

    expect(step).not.toBe('');
    expect(ends(`v${version}`)).toBe(0);
    expect(ends(`v${version}1`)).toBe(1);
    expect(ends(version)).toBe(1);
  });

  // A step that fails ends the job, unless it says otherwise.
  it('checks the signature of the app and starts it before it uploads the app', () => {
    const steps = release.split(/\n {6}- /);
    const at = (words: string) => steps.findIndex((step) => step.includes(words));
    const check = steps[at('test/smoke.mts')] ?? '';

    expect(at('npm run dist')).toBeGreaterThan(0);
    expect(at('test/smoke.mts')).toBeGreaterThan(at('npm run dist'));
    expect(at('upload-artifact')).toBeGreaterThan(at('test/smoke.mts'));
    expect(check).toMatch(/hdiutil attach dist\/\*\.dmg -readonly/);
    expect(check).toContain('codesign --verify --deep --strict');
    expect(release).not.toMatch(/continue-on-error|\|\| *true/);
    expect(fs.existsSync(root + 'test/smoke.mts')).toBe(true);
  });

  it('keeps Apple credentials out of the build, smoke test and update signing job', () => {
    const steps = release.split(/\n {6}- /);
    const at = (words: string) => steps.findIndex((step) => step.includes(words));
    expect(release).toContain('environment: mac-release');
    expect(at('npm run build')).toBeGreaterThan(at('npm test'));
    expect(at('npm run dist:release')).toBeGreaterThan(at('npm run build'));
    for (const secret of [
      'CSC_LINK',
      'CSC_KEY_PASSWORD',
      'APPLE_ID',
      'APPLE_APP_SPECIFIC_PASSWORD',
    ]) {
      const uses = steps.filter((step) => step.includes('secrets.' + secret));
      expect(uses).toHaveLength(1);
      expect(uses[0]).toContain(
        secret.startsWith('CSC_') ? 'npm run dist:release' : 'notarytool submit',
      );
    }
    expect(release.split('\n  release:\n')[1]).not.toMatch(/APPLE_|CSC_|mac-release/);
  });

  it('requires the signed disk image to pass notarization and Gatekeeper before upload', () => {
    const order = [
      'npm run dist:release',
      'codesign --verify',
      'xcrun notarytool submit dist/*.dmg',
      '--wait',
      'Accepted',
      'xcrun stapler staple dist/*.dmg',
      'xcrun stapler validate dist/*.dmg',
      'spctl --assess --type open',
      'hdiutil attach',
      'codesign --verify --deep --strict',
      'GritShipSwap',
      'spctl --assess --type execute',
      'node test/smoke.mts',
      'upload-artifact',
      'Sign the disk image for in-app updates',
    ];
    let previous = -1;
    for (const action of order) {
      const next = release.indexOf(action);
      expect(next, action).toBeGreaterThan(previous);
      previous = next;
    }
    expect(release).toContain('certificate leaf[subject.OU]');
    expect(release).toContain('1.2.840.113635.100.6.1.13');
    expect(release).not.toContain('has no Apple Developer ID');
  });

  it('runs no package where it can write to the repo', () => {
    const [before = '', job = ''] = release.split('\n  release:\n');
    expect(before).not.toContain('write');
    expect(job).toContain('contents: write');
    expect(job).not.toMatch(/\bnpm\b/);
  });

  // A tag of an action can be moved to other code. A commit cannot.
  it('pins each action to a commit, as every workflow does', () => {
    for (const file of fs.readdirSync(root + '.github/workflows')) {
      const used = [...read(`.github/workflows/${file}`).matchAll(/uses: *(\S+)/g)].map(
        (m) => m[1],
      );
      expect(used.length, file).toBeGreaterThan(0);
      for (const action of used) expect(action, file).toMatch(/@[\da-f]{40}$/);
    }
  });
});
