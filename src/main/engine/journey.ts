import fs from 'node:fs';
import path from 'node:path';
import {
  routes,
  type BrowserChecks,
  type Journey,
  type Visit,
  type Run,
} from '../../shared/journey';
import type { Project } from '../../shared/project';
import { isRecord } from './ask';
import { innerName } from './outer';
import { probeOf } from './probe';
import { target } from './project';
import { livePage } from './release';

export function publicPage(value: unknown): value is string {
  const site = target(value);
  if (site.kind !== 'site' || site.url !== value) return false;
  const url = new URL(site.url);
  return (
    url.protocol === 'https:' &&
    !url.port &&
    !innerName(url.hostname) &&
    /^\/[a-z0-9._~/-]*$/i.test(url.pathname) &&
    !/(?:^|\/)(?:logout|signout|sign-out|unsubscribe|delete|confirm|activate|reset|verify)(?:\/|$)/i.test(
      url.pathname,
    )
  );
}

export function allowedRequest(
  start: string,
  { url, method, resourceType }: { url: string; method: string; resourceType: string },
): boolean {
  if (method !== 'GET' || !URL.canParse(url)) return false;
  const to = new URL(url);
  if (to.origin !== new URL(start).origin || to.protocol !== 'https:' || to.username || to.password)
    return false;
  if (resourceType === 'mainFrame') return url.replace(/\/$/, '') === start.replace(/\/$/, '');
  return ['image', 'font', 'stylesheet', 'script'].includes(resourceType);
}

export const fileOf = (folder: string) => path.join(folder, 'journey.json');

function visitOf(value: unknown): Visit | null {
  if (!isRecord(value)) return null;
  if (value.ok === true) {
    const desktop = probeOf({ page: value.desktop })?.page;
    const mobile = probeOf({ page: value.mobile })?.page;
    return desktop && mobile ? { ok: true, desktop, mobile } : null;
  }
  if (value.ok !== false) return null;
  const { why, status } = value;
  if (
    why === 'status' &&
    typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 400 &&
    status <= 599
  )
    return { ok: false, why, status };
  return why === 'blocked' || why === 'timeout' || why === 'network' || why === 'unavailable'
    ? { ok: false, why }
    : null;
}

function runOf(value: unknown): Run | undefined {
  if (!isRecord(value) || !isRecord(value.result)) return;
  const { at, afterRelease } = value;
  if (
    typeof at !== 'string' ||
    !Number.isFinite(Date.parse(at)) ||
    new Date(at).toISOString() !== at
  )
    return;
  const home = visitOf(value.result.home);
  if (!home) return;
  const result: Journey = { home };
  const next = value.result.next;
  if (next !== undefined) {
    if (!home.ok || !isRecord(next)) return;
    const route = routes.find((r) => r === next.route);
    const visit = visitOf(next.visit);
    if (!route || !visit) return;
    result.next = { route, visit };
  }
  const run: Run = { at, result };
  if (typeof afterRelease === 'number' && Number.isSafeInteger(afterRelease) && afterRelease > 0)
    run.afterRelease = afterRelease;
  return run;
}

export function historyOf(
  folder: string,
  url: string | null,
): Pick<BrowserChecks, 'enabled' | 'latest' | 'previous'> {
  const file = fileOf(folder);
  try {
    const info = fs.lstatSync(file);
    if (!info.isFile() || info.size > 8192) return { enabled: false };
    const raw: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isRecord(raw) || raw.enabled !== true) return { enabled: false };
    if (!url || raw.url !== url) return { enabled: true };
    const latest = runOf(raw.latest);
    const previous = runOf(raw.previous);
    return {
      enabled: true,
      ...(latest && { latest }),
      ...(latest && previous && previous.at <= latest.at && { previous }),
    };
  } catch (error) {
    return { enabled: (error as NodeJS.ErrnoException).code === 'ENOENT' };
  }
}

export function browserGuidance(project: Project, folder: string, now = Date.now()): string {
  const url = livePage(project, folder);
  if (!publicPage(url)) return '';
  const run = historyOf(folder, url).latest;
  if (!run || Date.parse(run.at) > now || now - Date.parse(run.at) > 36 * 3600000) return '';
  const { home, next } = run.result;
  const hints: string[] = [];
  function describe(path: string, visit: Visit) {
    if (!visit.ok) {
      if (visit.why === 'status') hints.push(path + ' HTTP ' + visit.status);
      return;
    }
    for (const size of ['desktop', 'mobile'] as const) {
      const { blank, overflow, unnamed, unreachable } = visit[size];
      if (blank || overflow || unnamed || unreachable)
        hints.push(
          path + ' ' + size + ' ' + JSON.stringify({ blank, overflow, unnamed, unreachable }),
        );
    }
  }
  describe('landing', home);
  if (next) describe('/' + next.route, next.visit);
  return hints.length
    ? 'Browser observations at 1280 and 390 CSS pixels. Requests were restricted. Unnamed and negative tab index (unreachable) counts are estimates. Verify in the repository before proposing a fix with a regression test. Never infer customer impact or completed signups. ' +
        hints.join(' | ')
    : '';
}
