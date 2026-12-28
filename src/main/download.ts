import { createHash, createPublicKey, verify } from 'node:crypto';
import fs from 'node:fs';

const REPO = 'imtiazrayhan/gritship';
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const ASSETS = 'https://release-assets.githubusercontent.com';
// GitHub Actions signs the name (including the version and architecture) and the SHA-256 of
// the finished disk image. This update key stays independent of the Apple signing certificate.
const publisher = createPublicKey(`-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAT3n+SFZJe1Gr2z7rqdomyhzj482fHpxpV4A8EfJDnVk=
-----END PUBLIC KEY-----`);

export interface Update {
  version: string;
  name: string;
  size: number;
  digest: string;
}

/** The API may not redirect. An asset can lead once to GitHub's download host. */
async function read(url: string, limit: number, take: (chunk: Uint8Array) => Promise<void>) {
  const signal = AbortSignal.timeout(limit > 1024 * 1024 ? 15 * 60_000 : 30_000);
  const get = (address: string) =>
    fetch(address, { redirect: 'manual', signal, headers: { 'User-Agent': 'GritShip' } });
  let response = await get(url);
  if (url !== LATEST && response.status === 302) {
    await response.body?.cancel();
    const to = new URL(response.headers.get('location') ?? '');
    if (to.origin !== ASSETS || to.username || to.password)
      throw Error('Unexpected download host.');
    response = await get(to.href);
  }
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw Error('Could not get the release from GitHub.');
  }
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) throw Error('The download was too large.');
    await take(chunk);
  }
  return size;
}

async function small(url: string, limit: number) {
  const chunks: Uint8Array[] = [];
  await read(url, limit, async (chunk) => {
    chunks.push(chunk);
  });
  return Buffer.concat(chunks);
}

function parts(version: string) {
  if (!/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version))
    throw Error('Unexpected release version.');
  return version.split('.').map(Number);
}

/** Only the filename defined by the release build. No URL supplied by a release or the page. */
export async function latest(current: string): Promise<Update | null> {
  const release = JSON.parse((await small(LATEST, 1024 * 1024)).toString()) as {
    tag_name?: unknown;
    draft?: unknown;
    prerelease?: unknown;
    assets?: Partial<Update & { state: string }>[];
  };
  const tag = release?.tag_name;
  if (
    release?.draft !== false ||
    release.prerelease !== false ||
    typeof tag !== 'string' ||
    !tag.startsWith('v')
  )
    throw Error('Expected a published release.');
  const version = tag.slice(1);
  const before = parts(current);
  const change = parts(version)
    .map((value, i) => value - before[i]!)
    .find((n) => n !== 0);
  if (!change || change < 0) return null;
  const name = `GritShip-${version}-arm64.dmg`;
  const asset = release.assets?.find((a) => a?.name === name && a.state === 'uploaded');
  const { size, digest } = asset ?? {};
  if (
    typeof size !== 'number' ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 512 * 1024 * 1024 ||
    typeof digest !== 'string' ||
    !/^sha256:[0-9a-f]{64}$/.test(digest)
  )
    throw Error('Missing disk image or checksum.');
  return { version, name, size, digest };
}

export async function download(
  { version, name, size, digest }: Update,
  file: string,
  key = publisher,
) {
  const url = `https://github.com/${REPO}/releases/download/v${version}/${name}`;
  const signature = await small(url + '.sig', 64);
  if (!verify(null, Buffer.from(`${name}\n${digest}`), key, signature))
    throw Error('Invalid GritShip update signature.');

  const hash = createHash('sha256');
  const out = await fs.promises.open(file, 'wx', 0o600);
  try {
    const received = await read(url, size, async (chunk) => {
      hash.update(chunk);
      await out.writeFile(chunk);
    });
    if (received !== size || digest !== 'sha256:' + hash.digest('hex'))
      throw Error('The disk image failed verification.');
  } catch (error) {
    await fs.promises.unlink(file);
    throw error;
  } finally {
    await out.close();
  }
}
