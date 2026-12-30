import type { Draft, LinkCheck } from '../../shared/signal';
import { pieces } from './html';
import type { Answer, Get } from './seo';

export function publisherHtml(response: Answer): string | null {
  return response.status === 200 &&
    response.whole &&
    response.body.trim() &&
    /^text\/html(?:;|$)/i.test(response.headers['content-type'] ?? '')
    ? response.body
    : null;
}

export async function inspectLink(
  article: string,
  resource: string,
  get: Get,
  now: () => Date,
): Promise<LinkCheck> {
  const result = (value: LinkCheck['result']): LinkCheck => ({
    at: now().toISOString(),
    result: value,
  });
  try {
    const html = publisherHtml(await get(new URL(article), 'GET', AbortSignal.timeout(6000)));
    return result(html ? linkIn(html, article, resource) : 'unknown');
  } catch {
    return result('unknown');
  }
}

export function linkIn(html: string, article: string, resource: string): LinkCheck['result'] {
  let inert = 0;
  let base: string | undefined;
  for (const part of pieces(html)) {
    if (part.kind === 'words') continue;
    if (['template', 'noscript', 'xmp'].includes(part.name)) {
      inert = Math.max(0, inert + (part.kind === 'open' ? 1 : -1));
      continue;
    }
    if (inert || part.kind !== 'open' || !part.at.href) continue;
    if (part.name === 'base' && !base) {
      if (part.at.href.length > 2048) return 'unknown';
      base = URL.parse(part.at.href, article)?.href;
    }
    if (part.name !== 'a' || Object.hasOwn(part.at, 'hidden')) continue;
    const link = URL.parse(part.at.href, base ?? article);
    if (!link) continue;
    link.hash = '';
    if (link.href === resource) return 'present';
  }
  return 'absent';
}

const day = 86400000;
export function dueLink(draft: Draft, now: Date) {
  const { closed, resource, backlink } = draft;
  if (
    !backlink ||
    !resource ||
    closed?.as !== 'sent' ||
    backlink.month ||
    !draft.body.split('\n').includes(resource)
  )
    return;
  const age = now.getTime() - Date.parse(closed.at);
  if (age >= 28 * day) return 'month';
  if (age >= 7 * day && !backlink.week) return 'week';
}

// Give other resources a turn after two recent pitches without a visible link.
// An unreadable page or an unknown baseline is never a negative result.
export function restResources(drafts: readonly Draft[], now: Date) {
  const misses = new Map<string, number>();
  const linked = new Set<string>();
  for (const { resource, backlink, closed } of drafts) {
    if (
      !resource ||
      closed?.as !== 'sent' ||
      !backlink ||
      now.getTime() - Date.parse(closed.at) > 90 * day
    )
      continue;
    if (backlink.week?.result === 'present' || backlink.month?.result === 'present')
      linked.add(resource);
    else if (backlink.before.result === 'absent' && backlink.month?.result === 'absent')
      misses.set(resource, (misses.get(resource) ?? 0) + 1);
  }
  return [...misses].filter(([page, n]) => n >= 2 && !linked.has(page)).map(([page]) => page);
}

export function skippedResources(drafts: readonly Draft[], now: Date) {
  const skip = new Set(restResources(drafts, now));
  for (const d of drafts) {
    if (d.resource && (!d.closed || now.getTime() - Date.parse(d.added) < 28 * day))
      skip.add(d.resource);
  }
  return skip;
}
