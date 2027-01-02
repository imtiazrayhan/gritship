import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { approvedPackages, catalog, provide, type ResourceIo } from './resources';
import { pinnedPackages } from './resourcePackages';
import type { Shut } from './check';
import { lookup } from './outer';

let folder: string, work: string;
const join = (file: string) => path.join(work, file);
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const logo = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
const notice = Buffer.from(
  'MIT License\nCopyright (c) Example\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.',
);
const asset = {
  file: 'logo.png',
  url: 'https://cdn.example.com/logo.png',
  sha256: sha(logo),
  license: 'MIT',
  noticeUrl: 'https://cdn.example.com/LICENSE',
  noticeSha256: sha(notice),
};
const pkg = {
  name: 'sample',
  version: '1.2.3',
  license: 'MIT',
  integrity: 'sha512-' + Buffer.alloc(64, 7).toString('base64'),
};
const config = (value: unknown) =>
  fs.writeFileSync(path.join(folder, 'resources.json'), JSON.stringify(value));
const read = vi.fn<ResourceIo['read']>(async (url) => (url === asset.noticeUrl ? notice : logo));
const ask = [{ id: 'logo.png', directory: 'apps/web/public/images' }];
beforeEach(() => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-resources-')));
  work = path.join(folder, 'work', 'task-1');
  fs.mkdirSync(work, { recursive: true });
  read.mockClear();
  config({ assets: [asset] });
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('Forge resources', () => {
  it.each(['redirect', 'oversized body', 'truncated response'])(
    'requires public HTTPS and rejects a %s without writing files',
    async (why) => {
      const call = vi.spyOn(https, 'get').mockImplementation((...args: unknown[]) => {
        const answer = args[2] as (response: IncomingMessage) => void;
        const response = Object.assign(new EventEmitter(), {
          statusCode: why === 'redirect' ? 302 : 200,
          complete: why !== 'truncated response',
          headers: { location: 'https://other.example.com/file' },
          destroy: vi.fn(),
        });
        answer(response as unknown as IncomingMessage);
        response.emit('data', why === 'oversized body' ? Buffer.alloc(128_001) : notice);
        response.emit('end');
        return new EventEmitter() as ClientRequest;
      });
      try {
        await expect(provide(folder, work, ask)).rejects.toThrow(/download/);
        expect(call).toHaveBeenCalledOnce();
        expect(call).toHaveBeenCalledWith(
          asset.noticeUrl,
          expect.objectContaining({
            lookup,
            agent: false,
            rejectUnauthorized: true,
            signal: expect.any(AbortSignal),
          }),
          expect.any(Function),
        );
        expect(fs.readdirSync(work)).toHaveLength(0);
      } finally {
        call.mockRestore();
      }
    },
  );
  it('shows only the catalog, requests verified bytes and a matching notice, and can repeat an exact request', async () => {
    const list = catalog(folder);
    expect(list).toContain('jetbrains-mono');
    expect(list).toContain('jetbrains-mono.css');
    expect(list).toContain('logo.png');
    expect(list).not.toContain('cdn.example.com');
    await provide(folder, work, ask, { read });
    expect(fs.readFileSync(join('apps/web/public/images/logo.png'))).toEqual(logo);
    expect(fs.readFileSync(join('apps/web/public/images/logo.png-LICENSE.txt'))).toEqual(notice);
    await provide(folder, work, ask, { read });
    expect(read.mock.calls.every(([url]) => url === asset.url || url === asset.noticeUrl)).toBe(
      true,
    );
  });
  it('can ship the notice separately for a bundled asset without writing outside the checkout', async () => {
    const withNotice = { ...ask[0], noticeDirectory: 'apps/web/public' };
    await provide(folder, work, [withNotice], { read });
    expect(fs.readFileSync(join('apps/web/public/logo.png-LICENSE.txt'))).toEqual(notice);
    await expect(
      provide(folder, work, [{ ...withNotice, noticeDirectory: '../public' }], { read }),
    ).rejects.toThrow();
  });
  it('checks the type of approved JSON data even when its hash matches', async () => {
    for (const text of ['{"languages":["en"]}', '<script>bad()</script>']) {
      const bytes = Buffer.from(text);
      config({ assets: [{ ...asset, file: 'languages.data.json', sha256: sha(bytes) }] });
      const task = provide(
        folder,
        work,
        [{ id: 'languages.data.json', directory: 'public/data' }],
        { read: async (url) => (url === asset.url ? bytes : notice) },
      );
      if (text.startsWith('{'))
        expect((await task).files).toContain('public/data/languages.data.json');
      else await expect(task).rejects.toThrow(/did not match/);
    }
  });
  it('rejects a wrong digest, a mismatched format or a wrong license before installing anything', async () => {
    for (const value of [
      { sha256: '0'.repeat(64) },
      { sha256: sha(notice) },
      { license: 'OFL-1.1' },
      { noticeSha256: '1'.repeat(64) },
    ]) {
      config({ assets: [{ ...asset, ...value }] });
      await expect(
        provide(folder, work, ask, {
          read: value.sha256 === sha(notice) ? async () => notice : read,
        }),
      ).rejects.toThrow();
      expect(fs.readdirSync(work)).toEqual([]);
    }
  });
  it('never accepts a source or authority from the model or work folder', async () => {
    fs.writeFileSync(join('resources.json'), JSON.stringify({ assets: [asset] }));
    config({});
    await expect(provide(folder, work, ask, { read })).rejects.toThrow();
    config({ assets: [asset] });
    for (const invalid of [
      { id: asset.url, directory: 'public' },
      { ...ask[0], url: 'https://elsewhere.example/file' },
      ...[
        '../public',
        '/public',
        'a/../public',
        'src',
        'node_modules/fonts',
        '.git/fonts',
        '.github/images',
        'public/../images',
        'public\\images',
      ].map((directory) => ({ id: 'logo.png', directory })),
    ])
      await expect(provide(folder, work, [invalid], { read })).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
  });
  it('refuses unsafe URLs, unknown licenses, executable types, unpinned bytes and oversized catalogs', () => {
    for (const url of [
      'http://example.com/a',
      'https://localhost/a',
      'https://[::1]/a',
      'https://10.0.0.1/',
      'https://127.1/a',
      'https://user:password@example.com/a',
      'https://example.com:9000/x',
      'https://example.com/a?token=abc',
      'https://example.com/a#fragment',
      'https://router.local/a',
    ]) {
      config({ assets: [{ ...asset, url }] });
      expect(catalog(folder)).not.toContain('logo.png');
    }
    for (const bad of [
      { license: 'custom' },
      { file: 'logo.svg' },
      { file: '../logo.png' },
      { noticeUrl: 'http://invalid.test' },
      { sha256: '' },
    ]) {
      config({ assets: [{ ...asset, ...bad }] });
      expect(catalog(folder)).not.toContain('logo.');
    }
    config({ assets: [asset], padding: 'x'.repeat(100_000) });
    expect(catalog(folder)).not.toContain('logo.png');
  });
  it('rejects links, changed approvals, interrupted jobs and existing different content', async () => {
    const file = join('public');
    fs.symlinkSync(folder, file);
    await expect(
      provide(folder, work, [{ ...ask[0], directory: 'public' }], { read }),
    ).rejects.toThrow();
    expect(fs.existsSync(path.join(folder, 'logo.png'))).toBe(false);
    fs.unlinkSync(file);
    await expect(
      provide(folder, work, ask, {
        read: async (url) => {
          config({});
          return read(url, 1000);
        },
      }),
    ).rejects.toThrow();
    config({ assets: [asset] });
    await expect(provide(folder, work, ask, { read }, () => false)).rejects.toThrow();
    fs.mkdirSync(file, { recursive: true });
    fs.writeFileSync(join('public/logo.png'), 'mine');
    await expect(
      provide(folder, work, [{ ...ask[0], directory: 'public' }], { read }),
    ).rejects.toThrow();
    expect(fs.readFileSync(join('public/logo.png'), 'utf8')).toBe('mine');
    expect(fs.existsSync(join('public/logo.png-LICENSE.txt'))).toBe(false);
  });
});

describe('approved npm requests', () => {
  const request = [{ id: 'npm:sample@1.2.3', directory: '' }];
  const gate = { pass: 'test', port: 53210, close: vi.fn() };
  const json = (file: string) => JSON.parse(fs.readFileSync(join(file), 'utf8')) as unknown;
  const run = (bad: object = {}, code = 0, installed: object = {}, extra: object = {}) => {
    const shut = vi.fn(async (step: Shut) => {
      const dir = path.join(step.base, 'box', 'repo');
      expect(fs.readdirSync(dir).sort()).toEqual(['package-lock.json', 'package.json']);
      if (step.cmd.includes('ci')) {
        const location = path.join(dir, 'node_modules', 'sample');
        fs.mkdirSync(location, { recursive: true });
        fs.writeFileSync(
          path.join(location, 'package.json'),
          JSON.stringify({ ...pkg, ...installed }),
        );
        return { code: 0, out: '', err: '' };
      }
      const dep = { dependencies: { sample: '1.2.3' } };
      const added = {
        version: '1.2.3',
        license: 'MIT',
        integrity: pkg.integrity,
        resolved: 'https://registry.npmjs.org/sample/-/sample-1.2.3.tgz',
        ...bad,
      };
      fs.writeFileSync(
        path.join(dir, 'package-lock.json'),
        JSON.stringify({
          lockfileVersion: 3,
          packages: { '': dep, 'node_modules/sample': added, ...extra },
        }),
      );
      return { code, out: '', err: '' };
    });
    return {
      tools: () => ({ node: '/bin/node', npm: '/bin/npm.js', bin: '/bin' }),
      shut,
      gate: async () => gate,
    };
  };
  beforeEach(() => {
    gate.close.mockClear();
    config({ packages: [pkg] });
    fs.writeFileSync(join('package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
    fs.writeFileSync(
      join('package-lock.json'),
      JSON.stringify({ lockfileVersion: 3, packages: { '': {} } }),
    );
    fs.writeFileSync(join('.npmrc'), 'registry=https://bad.example');
  });
  it('isolates npm, uses a fixed registry, pins the authorized version and stages only the two manifests', async () => {
    const io = run();
    await provide(folder, work, request, io);
    const step = io.shut.mock.calls[0]![0];
    expect(step).toMatchObject({ phase: 'install', port: gate.port, pass: gate.pass });
    expect(step.cmd).toEqual(
      expect.arrayContaining([
        '--ignore-scripts',
        '--package-lock-only',
        '--registry=https://registry.npmjs.org',
      ]),
    );
    expect(fs.existsSync(step.base)).toBe(false);
    expect(io.shut.mock.calls[1]?.[0].cmd).toEqual(
      expect.arrayContaining(['ci', '--ignore-scripts']),
    );
    expect(gate.close).toHaveBeenCalledOnce();
    expect(json('package.json')).toEqual({
      scripts: { test: 'node --test' },
      dependencies: { sample: '1.2.3' },
    });
    expect(json('package-lock.json')).toMatchObject({
      packages: { 'node_modules/sample': { integrity: pkg.integrity } },
    });
  });
  it('writes a lockfile that proves the package to be the approved one', async () => {
    const was = fs.readFileSync(join('package-lock.json'), 'utf8');
    await provide(folder, work, request, run());
    const is = fs.readFileSync(join('package-lock.json'), 'utf8');
    const approved = approvedPackages(folder);
    expect(pinnedPackages(approved, fs.readdirSync(work), was, is)).toEqual(approved);
  });
  it('leaves the originals when the package, source, integrity, license or resolver fails validation', async () => {
    for (const bad of [
      { integrity: 'sha512-wrong' },
      { license: 'unlicensed' },
      { resolved: 'https://elsewhere.example/a' },
      { version: '1.2.2' },
      { hasInstallScript: true },
      { link: true },
      {},
    ]) {
      await expect(
        provide(folder, work, request, run(bad, Object.keys(bad).length ? 0 : 1)),
      ).rejects.toThrow();
      expect(json('package.json')).not.toHaveProperty('dependencies');
      expect(json('package-lock.json')).toEqual({ lockfileVersion: 3, packages: { '': {} } });
    }
  });
  it('rejects an unrequested transitive dependency before installing the archive', async () => {
    const io = run({}, 0, {}, { 'node_modules/other': { version: '1.0.0' } });
    await expect(provide(folder, work, request, io)).rejects.toThrow(/additional dependencies/);
    expect(io.shut).toHaveBeenCalledOnce();
    expect(json('package.json')).not.toHaveProperty('dependencies');
  });
  it('verifies the installed manifest as well as the registry metadata', async () => {
    for (const bad of [
      { name: 'other' },
      { version: '1.2.2' },
      { license: 'Unknown' },
      { scripts: { postinstall: 'bad' } },
    ]) {
      await expect(provide(folder, work, request, run({}, 0, bad))).rejects.toThrow();
      expect(json('package.json')).not.toHaveProperty('dependencies');
    }
  });
  it('keeps invalid manifest contents out of the error shown on a task', async () => {
    fs.writeFileSync(join('package.json'), '{"name": private-text }');
    const io = run();
    await expect(provide(folder, work, request, io)).rejects.toThrow('Invalid npm JSON');
    expect(io.shut).not.toHaveBeenCalled();
  });
  it('lists the packages that the owner approved, and none from a file that it cannot read', () => {
    const tool = { ...pkg, name: 'tool', dev: true };
    config({ packages: [pkg, tool, { ...pkg, name: 'loose', version: '^1.2.3' }] });
    expect(approvedPackages(folder)).toEqual([{ ...pkg, dev: false }, tool]);
    fs.writeFileSync(path.join(folder, 'resources.json'), '{ "packages": [');
    expect(approvedPackages(folder)).toEqual([]);
    fs.rmSync(path.join(folder, 'resources.json'));
    expect(approvedPackages(folder)).toEqual([]);
  });
  it('requires explicit local approval for a specific package and version', async () => {
    const io = run();
    for (const id of [
      'npm:sample@latest',
      'npm:other@1.2.3',
      'npm:sample@1.2.4',
      'npm:git+https://example.com/repo',
    ]) {
      await expect(provide(folder, work, [{ id, directory: '' }], io)).rejects.toThrow();
    }
    config({});
    await expect(provide(folder, work, request, io)).rejects.toThrow();
    expect(io.shut).not.toHaveBeenCalled();
  });
});
