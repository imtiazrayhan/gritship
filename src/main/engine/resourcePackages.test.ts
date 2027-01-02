import { describe, expect, it } from 'vitest';
import { pinnedPackages, type ApprovedPackage } from './resourcePackages';

describe('pinnedPackages', () => {
  const left: ApprovedPackage = {
    name: 'left',
    version: '1.0.0',
    license: 'MIT',
    integrity: 'sha512-' + 'A'.repeat(86) + '==',
    dev: false,
  };
  const tool: ApprovedPackage = { ...left, name: '@some/tool', dev: true };
  const entry = {
    version: '1.0.0',
    resolved: 'https://registry.npmjs.org/left/-/left-1.0.0.tgz',
    integrity: left.integrity,
    license: 'MIT',
  };
  const other = { ...entry, version: '0.9.0' };
  const root = { dependencies: { left: '1.0.0' } };
  const lock = (packages: object = {}, more: object = {}) =>
    JSON.stringify({
      lockfileVersion: 3,
      packages: { '': root, 'node_modules/left': entry, ...packages },
      ...more,
    });
  const files = ['package.json', 'package-lock.json', 'site/yarn.lock', 'poetry.lock', ''];
  const empty = JSON.stringify({ lockfileVersion: 3, packages: { '': {} } });
  const pinned = (is: string | null, was: string | null = empty, all = files) =>
    pinnedPackages([left], all, was, is).map(({ name }) => name);

  it('gives the approved packages that the lockfile has in exactly that form', () => {
    expect(pinned(lock())).toEqual(['left']);
    const both = lock({
      '': { ...root, devDependencies: { '@some/tool': '1.0.0' } },
      'node_modules/@some/tool': {
        ...entry,
        resolved: 'https://registry.npmjs.org/@some/tool/-/tool-1.0.0.tgz',
        dev: true,
      },
      // Another package, whose name only ends like this one.
      'node_modules/@some/left': other,
    });
    expect(pinnedPackages([left, tool], files, empty, both)).toEqual([left, tool]);
    // One that is wrong says nothing about the other.
    expect(pinnedPackages([left, tool], files, empty, lock())).toEqual([left]);
  });

  it.each([
    ['another integrity', { 'node_modules/left': { ...entry, integrity: 'sha512-B' } }],
    [
      'the archive of another package',
      {
        'node_modules/left': {
          ...entry,
          resolved: 'https://registry.npmjs.org/right/-/right-1.0.0.tgz',
        },
      },
    ],
    ['another version', { 'node_modules/left': { ...entry, version: '1.0.1' } }],
    ['another license', { 'node_modules/left': { ...entry, license: 'GPL-3.0' } }],
    ['a script at its install', { 'node_modules/left': { ...entry, hasInstallScript: true } }],
    ['a link', { 'node_modules/left': { ...entry, link: true } }],
    ['a copy inside another package', { 'node_modules/left': { ...entry, inBundle: true } }],
    ['no entry', { 'node_modules/left': undefined }],
    ['no list of what the project asks for', { '': undefined }],
    ['another version asked for', { '': { dependencies: { left: '^1.0.0' } } }],
    ['another group', { '': { devDependencies: { left: '1.0.0' } } }],
  ])('leaves out a package with %s', (_, packages) => {
    expect(pinned(lock(packages))).toEqual([]);
  });

  // npm reads each of these keys as a place of that package. Most of them replace the right entry.
  it.each([
    'node_modules/a/node_modules/left',
    'packages/b/node_modules/left',
    './node_modules/left',
    'node_modules//left',
    'node_modules/left/',
    'node_modules/a/../left',
    'node_modules/LEFT',
    'node_modules/\uff4ceft',
  ])('leaves out a package with a second copy at %s, unless the project had that copy', (at) => {
    expect(pinned(lock({ [at]: other }))).toEqual([]);
    expect(pinned(lock({ [at]: entry }), lock({ [at]: other }))).toEqual([]);
    expect(pinned(lock({ [at]: other }), lock({ [at]: other }))).toEqual(['left']);
  });

  it('gives none without one lockfile that npm alone decides by and that can be read', () => {
    for (const is of [
      null,
      '',
      '[]',
      lock().slice(0, -1),
      lock({}, { lockfileVersion: 2 }),
      lock({}, { packages: [] }),
      lock() + ' '.repeat(8_000_000),
    ])
      expect(pinned(is), is?.slice(0, 40)).toEqual([]);
    for (const name of [
      'npm-shrinkwrap.json',
      'yarn.lock',
      'pnpm-lock.yaml',
      'bun.lock',
      'bun.lockb',
      // A Mac does not tell these from the names in small letters.
      'NPM-Shrinkwrap.json',
      'Package-Lock.json',
    ])
      expect(pinned(lock(), empty, [...files, name]), name).toEqual([]);
    // A copy counts as new when nobody can read what was there.
    const copy = lock({ 'node_modules/a/node_modules/left': other });
    for (const was of [null, 'broken', JSON.stringify({ lockfileVersion: 1 })])
      expect(pinned(copy, was)).toEqual([]);
    expect(pinned(lock(), null)).toEqual(['left']);
  });
});
