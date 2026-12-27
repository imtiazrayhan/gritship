import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { download, latest } from './download';

const name = 'GritShip-0.10.0-arm64.dmg';
const image = Buffer.from('disk image');
const digest = 'sha256:' + createHash('sha256').update(image).digest('hex');
const release = {
  draft: false,
  prerelease: false,
  tag_name: 'v0.10.0',
  assets: [{ name, size: image.length, digest, state: 'uploaded' }],
};
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const folders: string[] = [];
function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-download-'));
  folders.push(dir);
  return dir;
}
afterEach(() => {
  vi.unstubAllGlobals();
  for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function github(metadata: unknown = release, signature = Buffer.alloc(64), data = image) {
  const get = vi.fn(async (url: string) => {
    if (url.endsWith('/latest')) return Response.json(metadata);
    if (url.endsWith('.sig')) return new Response(signature);
    if (url.endsWith('.dmg'))
      return Response.redirect('https://release-assets.githubusercontent.com/file');
    return new Response(data);
  });
  vi.stubGlobal('fetch', get);
  return get;
}

// Run the exact signing step against a throwaway key. Neither the private key of a release nor
// an actual copy of the app is needed to catch a change in the format on either side.
function sign() {
  const dir = folder();
  fs.writeFileSync(path.join(dir, name), image);
  const workflow = fs.readFileSync('.github/workflows/release.yml', 'utf8');
  const script = workflow.split("<<'NODE'\n")[1]!.split('\n          NODE')[0]!;
  execFileSync(process.execPath, ['--input-type=module'], {
    cwd: dir,
    env: {
      SIGNING_KEY: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
      GITHUB_REF_NAME: release.tag_name,
    },
    input: script,
  });
  expect(workflow).toContain('./*.dmg ./*.dmg.sig');
  return fs.readFileSync(path.join(dir, name + '.sig'));
}

describe('a GritShip update from GitHub Releases', () => {
  it('uses numeric version order and only a newer stable release for this Mac', async () => {
    const get = github();
    expect(await latest('0.9.9')).toEqual({ version: '0.10.0', name, digest, size: image.length });
    expect(await latest('0.10.0')).toBeNull();
    expect(await latest('1.0.0')).toBeNull();
    expect(get).toHaveBeenCalledWith(
      'https://api.github.com/repos/imtiazrayhan/gritship/releases/latest',
      expect.objectContaining({ redirect: 'manual' }),
    );
    for (const change of [
      { draft: true },
      { prerelease: true },
      { tag_name: 'v0.10.0-rc.1' },
      { tag_name: 'v0.10.0/../bad' },
      { assets: [] },
      { assets: [{ ...release.assets[0], digest: null }] },
      { assets: [{ ...release.assets[0], size: 2 ** 31 }] },
    ]) {
      github({ ...release, ...change });
      await expect(latest('0.9.9')).rejects.toThrow();
    }
  });

  it('accepts the release workflow signature, then streams only the exact file it covers', async () => {
    const get = github(release, sign());
    const next = (await latest('0.9.9'))!;
    const to = path.join(folder(), 'file');
    await download(next, to, publicKey);
    expect(fs.readFileSync(to)).toEqual(image);
    const url = 'https://github.com/imtiazrayhan/gritship/releases/download/v0.10.0/' + name;
    expect(get.mock.calls.map(([url]) => url).slice(1)).toEqual([
      url + '.sig',
      url,
      'https://release-assets.githubusercontent.com/file',
    ]);
    await expect(download(next, to, publicKey)).rejects.toThrow();
    expect(fs.readFileSync(to)).toEqual(image);
  });

  it('rejects a different publisher, a renamed release, and damaged or oversized downloads', async () => {
    const signature = sign();
    const get = github(release, signature);
    const next = (await latest('0.9.9'))!;
    const to = path.join(folder(), 'file');
    await expect(download(next, to)).rejects.toThrow();
    await expect(
      download({ ...next, name: 'GritShip-1.0.0-arm64.dmg' }, to, publicKey),
    ).rejects.toThrow();
    expect(get).toHaveBeenCalledTimes(3);
    for (const data of [
      Buffer.from('disk imagE'),
      Buffer.from('short'),
      Buffer.from('disk image!'),
    ]) {
      github(release, signature, data);
      await expect(download(next, to, publicKey)).rejects.toThrow();
      expect(fs.existsSync(to)).toBe(false);
    }
  });

  it('rejects HTTP errors and redirects outside the release hosts', async () => {
    for (const url of [
      'http://release-assets.githubusercontent.com/',
      'https://github.com@localhost/',
      'https://release-assets.githubusercontent.com.evil.test/',
    ]) {
      const get = github();
      const next = (await latest('0.9.9'))!;
      get.mockResolvedValueOnce(Response.redirect(url));
      await expect(download(next, path.join(folder(), 'file'))).rejects.toThrow();
      expect(get).toHaveBeenCalledTimes(2);
    }
    github().mockResolvedValueOnce(new Response('no', { status: 404 }));
    await expect(latest('0.9.9')).rejects.toThrow();
  });
});
