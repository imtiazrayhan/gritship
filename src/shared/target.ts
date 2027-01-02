/** What a link names. */
export type Target =
  | { kind: 'repo'; owner: string; repo: string; ssh: boolean }
  | { kind: 'site'; url: string; host: string; name: string }
  | { kind: 'none'; why: 'link' | 'account' | 'host' };

/** Hosts whose links are repos that GritShip cannot work with yet. */
const OTHER_HOSTS = ['gitlab.com', 'bitbucket.org'];

const none = (why: 'link' | 'account' | 'host'): Target => ({ kind: 'none', why });

/** These names become a folder and part of a command, so only GitHub's own letters pass. */
function repoTarget(owner: string, name: string, ssh: boolean): Target {
  const repo = name.replace(/\.git$/i, '');
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(owner)) return none('link');
  if (!/^[\w.-]{1,100}$/.test(repo) || repo === '.' || repo === '..') return none('link');
  return { kind: 'repo', owner, repo, ssh };
}

const MAX_LINK_LENGTH = 2000;

/** Reads what the user typed or pasted. Nothing is fetched. */
export function target(link: unknown): Target {
  if (typeof link !== 'string') return none('link');
  const text = link.trim();
  if (!text || text.length > MAX_LINK_LENGTH || /\s/.test(text)) return none('link');

  const ssh = text.match(
    /^(?:git@github\.com[:/]|ssh:\/\/git@github\.com(?::22)?\/)([^/]+)\/([^/]+?)\/?$/i,
  );
  if (ssh?.[1] && ssh[2]) return repoTarget(ssh[1], ssh[2], true);

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return none('link');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return none('link');
  // A sign-in in a link would be written to a file and shown on the screen.
  if (url.username || url.password) return none('link');

  const host = url.hostname.replace(/^www\./, '');
  if (host === 'github.com') {
    const [owner, repo] = url.pathname.split('/').filter(Boolean);
    return owner && repo ? repoTarget(owner, repo, false) : none('account');
  }
  if (OTHER_HOSTS.includes(host)) return none('host');
  // A website on the internet has a name with a dot in it. A number or a bare word is a
  // machine on the user's own network.
  if (
    /^(\d+\.){3}\d+$/.test(host) ||
    host.startsWith('[') ||
    !/^[a-z\d-]+(\.[a-z\d-]+)+$/.test(host)
  ) {
    return none('link');
  }
  const address = `${url.protocol}//${url.host}${url.pathname}`;
  if (address.length > MAX_LINK_LENGTH) return none('link');
  return {
    kind: 'site',
    url: address,
    host,
    // A colon in a folder's name shows as a slash in the Finder.
    name: url.port ? `${host}-${url.port}` : host,
  };
}
