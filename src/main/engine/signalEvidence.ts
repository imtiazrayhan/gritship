import { performanceOf, type Outreach } from '../../shared/outreach';
import type { Draft, Evidence } from '../../shared/signal';
import { publisherHtml } from './backlinks';
import { halted } from './exec';
import { pieces } from './html';
import { publicPage } from './journey';
import type { Get } from './seo';

const fold = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const blocks = new Set(
  'address article aside blockquote br div footer h1 h2 h3 h4 h5 h6 header hr li main nav p section td th tr'.split(
    ' ',
  ),
);

// Keep inline words together. Splitting at every tag could turn part of a longer address into
// a match, and joining across paragraphs could manufacture a quotation.
function inspect(html: string, email: string, quote: string) {
  const text: string[] = [];
  let address = false;
  let hidden = '';
  let depth = 0;
  for (const part of pieces(html)) {
    if (part.kind === 'words') {
      if (!depth && !part.of) text.push(part.words);
      continue;
    }
    if (depth) {
      if (part.name === hidden) depth += part.kind === 'open' ? 1 : -1;
      continue;
    }
    if (blocks.has(part.name)) text.push('\0');
    if (part.kind !== 'open') continue;
    const { at, name } = part;
    if (
      ['template', 'noscript', 'svg', 'xmp'].includes(name) ||
      Object.hasOwn(at, 'hidden') ||
      at['aria-hidden']?.toLowerCase() === 'true' ||
      /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(at.style ?? '')
    ) {
      if (!['br', 'hr', 'img', 'input', 'link', 'meta', 'source'].includes(name)) {
        hidden = name;
        depth = 1;
      }
      continue;
    }
    if (name === 'a' && at.href?.toLowerCase() === 'mailto:' + email) address = true;
  }
  const words = fold(text.join(''));
  // Require a whole address and whole words, even when the mail quotes a shorter phrase.
  const escape = (s: string) => s.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&');
  const mail = new RegExp(
    "(?<![\\p{L}\\p{N}_.!#$%&'*+/=?^\\x60{|}~@-])" +
      escape(email) +
      '(?![\\p{L}\\p{N}_@-]|\\.[\\w-])',
    'u',
  );
  const passage = new RegExp('(?<![\\p{L}\\p{N}])' + escape(quote) + '(?![\\p{L}\\p{N}])', 'u');
  return { address: address || mail.test(words), quoted: passage.test(words) };
}

export function hasPassage(html: string, quote: string): boolean {
  return inspect(html, '', fold(quote)).quoted;
}

export function publisherPage(page: unknown, site: string): page is string {
  return (
    typeof page === 'string' &&
    page.length <= 300 &&
    publicPage(page) &&
    new URL(page).hostname.replace(/^www\./, '') === site
  );
}

/** Check only the cited pages. Never put their contents or a network error in the record. */
export async function checkEvidence(
  draft: Pick<Draft, 'site' | 'email' | 'page' | 'subject' | 'body'>,
  citation: { source: unknown; quote: string },
  get: Get,
): Promise<Evidence> {
  const { site, email, page, body, subject } = draft;
  const { source } = citation;
  if (!publisherPage(page, site) || !publisherPage(source, site)) return { status: 'unavailable' };
  const result = (status: Evidence['status']): Evidence =>
    source === page ? { status } : { status, source };
  const quote = fold(citation.quote.replace(/^["“]|["”]$/g, ''));
  const match = /^[^"“”]*(?:"([^"“”]+)"|“([^"“”]+)”)[^"“”]*$/.exec(body);
  if (!quote || /["“”]/.test(subject) || fold(match?.[1] ?? match?.[2] ?? '') !== quote)
    return result('missing-quote');
  const timeout = AbortSignal.timeout(6000);
  const read = async (url: string) => {
    if (halted() || timeout.aborted) return null;
    const html = publisherHtml(await get(new URL(url), 'GET', timeout));
    return !html || halted() || timeout.aborted ? null : inspect(html, email, quote);
  };
  try {
    const contact = await read(page);
    if (!contact) return result('unavailable');
    if (!contact.address) return result('missing-address');
    const cited = source === page ? contact : await read(source);
    if (!cited) return result('unavailable');
    return result(cited.quoted ? 'verified' : 'missing-quote');
  } catch {
    return result('unavailable');
  }
}

/** Only fixed guidance leaves the Mac. No addresses, draft text or private resource metrics. */
export function outreachFeedback(drafts: readonly Draft[], now: Date, outreach?: Outreach): string {
  const recent = drafts.filter(
    ({ closed }) => closed && now.getTime() - Date.parse(closed.at) <= 90 * 86400000,
  );
  const guidance: string[] = [];
  for (const kind of ['partner', 'link'] as const) {
    const same = recent.filter((d) => d.kind === kind);
    const dismissed = same.filter((d) => d.closed?.as === 'dismissed').length;
    const avoid = dismissed >= 2 && dismissed > same.length / 2;
    if (avoid)
      guidance.push(
        'The owner dismissed several ' +
          kind +
          ' drafts recently. Prefer other opportunities unless the fit is especially clear.',
      );
    const group = same.filter((d) => d.closed?.as === 'sent');
    const { positive, partnerships, backlinks, bounces } = performanceOf(group, outreach);
    const declines = group.filter((d) => {
      const record = outreach?.contacts[d.id];
      return record?.optedOut || record?.outcome === 'declined';
    }).length;
    if (declines >= 2 && declines * 2 >= group.length) {
      guidance.push(
        `Recent ${kind} pitches received several declines. Be more selective. Only pitch a specific unmet need and keep the request easy to decline.`,
      );
    } else if (!avoid && Math.max(positive, partnerships, backlinks) >= 2) {
      guidance.push(
        `Recent ${kind} pitches have had positive outcomes. Prefer this kind when the fit is equally good and make one concrete request.`,
      );
    }
    if (bounces >= 2)
      guidance.push(
        `Recheck that each ${kind} contact page is current. Several recent messages bounced.`,
      );
  }
  const tracked = recent.filter(
    (d) => d.closed?.as === 'sent' && d.backlink?.before.result === 'absent',
  );
  if (tracked.some(({ backlink }) => (backlink?.month ?? backlink?.week)?.result === 'present'))
    guidance.push(
      'A new link appeared after an earlier pitch. Look for a specific gap in an article that a useful resource fills. Do not assume the pitch caused the link.',
    );
  else if (tracked.filter((d) => d.backlink?.month?.result === 'absent').length >= 2)
    guidance.push(
      'Several articles still lacked the link after four weeks. Prioritize existing mentions or explicit requests for examples.',
    );
  return guidance.join('\n');
}
