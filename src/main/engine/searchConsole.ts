import { createPrivateKey, sign } from 'node:crypto';
import fs from 'node:fs';
import { isRecord } from './ask';

const TOKEN = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const API = 'https://www.googleapis.com/webmasters/v3/sites/';
const LIMIT = 64 * 1024;

export function validProperty(site: unknown): site is string {
  if (typeof site !== 'string' || site.length > 1024 || /[\s?#\\]/.test(site)) return false;
  if (site.startsWith('sc-domain:'))
    return /^sc-domain:(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(site);
  try {
    const url = new URL(site);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password && url.href === site;
  } catch {
    return false;
  }
}

// Only the native picker supplies this path. Never accept an endpoint from the key file.
export function credential(file: string): string {
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  );
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error();
    const bytes = Buffer.alloc(LIMIT + 1);
    const count = fs.readSync(fd, bytes);
    if (count > LIMIT) throw new Error();
    const input: unknown = JSON.parse(bytes.toString('utf8', 0, count));
    if (!isRecord(input) || input.type !== 'service_account') throw new Error();
    return JSON.stringify({ email: input.client_email, pem: input.private_key });
  } finally {
    fs.closeSync(fd);
  }
}

function assertion(secret: string, now: Date) {
  const key: unknown = JSON.parse(secret);
  if (
    !isRecord(key) ||
    typeof key.email !== 'string' ||
    !/^[a-z0-9.-]+@[a-z0-9.-]+\.gserviceaccount\.com$/.test(key.email) ||
    typeof key.pem !== 'string' ||
    !key.pem.startsWith('-----BEGIN PRIVATE KEY-----')
  )
    throw new Error();
  const signing = createPrivateKey(key.pem);
  if (signing.asymmetricKeyType !== 'rsa') throw new Error();
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
  const iat = Math.floor(now.getTime() / 1000);
  const body =
    encode({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    encode({ iss: key.email, scope: SCOPE, aud: TOKEN, iat, exp: iat + 600 });
  return body + '.' + sign('RSA-SHA256', Buffer.from(body), signing).toString('base64url');
}

async function post(url: string, headers: Record<string, string>, body: string): Promise<unknown> {
  if (process.env['NODE_TLS_REJECT_UNAUTHORIZED'] === '0') throw new Error();
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error();
  }
  const reader = response.body.getReader();
  const bytes = Buffer.alloc(LIMIT);
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    if (size + part.value.length > LIMIT) {
      await reader.cancel();
      throw new Error();
    }
    bytes.set(part.value, size);
    size += part.value.length;
  }
  return JSON.parse(bytes.toString('utf8', 0, size));
}

export interface Day {
  date: string;
  clicks: number;
  impressions: number;
  position: number;
}

export const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
export const pacific = (now: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' }).format(now);

export function daysOf(rows: unknown, start: string, end: string): Day[] {
  if (!Array.isArray(rows) || rows.length > 28) throw new Error();
  const seen = new Set<string>();
  return rows
    .map((row: unknown) => {
      if (!isRecord(row) || !Array.isArray(row.keys) || row.keys.length !== 1) throw new Error();
      const date: unknown = row.keys[0];
      const { clicks, impressions, position } = row;
      if (
        typeof date !== 'string' ||
        date < start ||
        date > end ||
        shift(date, 0) !== date ||
        seen.has(date) ||
        typeof clicks !== 'number' ||
        !Number.isSafeInteger(clicks) ||
        clicks < 0 ||
        typeof impressions !== 'number' ||
        !Number.isSafeInteger(impressions) ||
        impressions < clicks ||
        impressions > Number.MAX_SAFE_INTEGER / 28 ||
        typeof position !== 'number' ||
        !Number.isFinite(position) ||
        position < 0 ||
        position > 1e9
      )
        throw new Error();
      seen.add(date);
      return { date, clicks, impressions, position };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export type Query = (
  startDate: string,
  endDate: string,
  dimensions: string[],
  filters?: { dimension: string; expression: string }[],
) => Promise<unknown[]>;
export async function search(property: string, secret: string, now: Date) {
  if (!validProperty(property)) throw new Error();
  const auth = await post(
    TOKEN,
    { 'Content-Type': 'application/x-www-form-urlencoded' },
    new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: assertion(secret, now),
    }).toString(),
  );
  if (!isRecord(auth) || typeof auth.access_token !== 'string' || !auth.access_token)
    throw new Error();
  const endDate = shift(pacific(now), -1);
  const startDate = shift(endDate, -27);
  const query: Query = async (startDate, endDate, dimensions, filters = []) => {
    const limit = dimensions[0] === 'date' ? 28 : 50;
    const data = await post(
      API + encodeURIComponent(property) + '/searchAnalytics/query',
      { Authorization: 'Bearer ' + auth.access_token, 'Content-Type': 'application/json' },
      JSON.stringify({
        startDate,
        endDate,
        type: 'web',
        dataState: 'final',
        dimensions,
        rowLimit: limit,
        ...(filters.length
          ? {
              dimensionFilterGroups: [
                { filters: filters.map((filter) => ({ ...filter, operator: 'equals' })) },
              ],
            }
          : {}),
      }),
    );
    if (!isRecord(data)) throw new Error();
    if (
      data.rows === undefined &&
      (data.responseAggregationType === 'byProperty' || data.responseAggregationType === 'byPage')
    )
      return [];
    if (!Array.isArray(data.rows) || data.rows.length > limit) throw new Error();
    return data.rows;
  };
  const days = daysOf(await query(startDate, endDate, ['date']), startDate, endDate);
  return { days, query };
}
