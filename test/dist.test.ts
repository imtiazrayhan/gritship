// What `npm run dist` makes, as its settings say it. The app itself is not made here: that takes
// a minute and a download. These tests fail when a setting on which the docs rely has changed.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (file: string) =>
  fs.readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8');

const settings = read('electron-builder.yml');
const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;

/** The values of a setting, wherever it stands in the file. A comment is none. */
const valuesOf = (name: string) =>
  [...settings.matchAll(new RegExp(`^[ -]*${name}: *(.+)$`, 'gm'))].map((found) => found[1]);

describe('the app for download', () => {
  it('is GritShip, under one id that stays', () => {
    // macOS keeps the settings of an app under its id. With another id it is another app.
    expect(valuesOf('appId')).toEqual(['com.gritship.app']);
    expect(valuesOf('productName')).toEqual(['GritShip']);
  });

  it('is one .dmg, for a Mac with Apple silicon', () => {
    expect(valuesOf('target')).toEqual(['dmg']);
    expect(valuesOf('arch')).toEqual(['arm64']);
  });

  it('is signed with no identity, also on a Mac that has one', () => {
    expect(valuesOf('identity')).toEqual(["'-'"]);
    expect(valuesOf('notarize')).toEqual(['false']);
  });

  it('does not run as a plain Node.js, and takes no inspector of Node.js', () => {
    expect(valuesOf('runAsNode')).toEqual(['false']);
    expect(valuesOf('enableNodeOptionsEnvironmentVariable')).toEqual(['false']);
    expect(valuesOf('enableNodeCliInspectArguments')).toEqual(['false']);
    expect(valuesOf('onlyLoadAppFromAsar')).toEqual(['true']);
  });

  it('is made from a new build, and is published nowhere', () => {
    expect(scripts['dist']).toBe('npm run build && electron-builder --mac --publish never');
    expect(valuesOf('publish')).toEqual(['null']);
  });

  it('has an icon', () => {
    // electron-builder takes the icon of Electron when this file is not there, and says so only
    // in its output.
    expect(fs.existsSync(fileURLToPath(new URL('../build/icon.icns', import.meta.url)))).toBe(true);
  });
});
