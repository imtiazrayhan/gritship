import type { Released } from './board';

type Release = Extract<Released, { ok: true }>;

export function confirmed(release: Release): boolean {
  const observed = release.deployment;
  return (
    release.test === 'held' &&
    !release.undo &&
    release.url.startsWith('https://') &&
    observed?.revision === release.commit &&
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(release.commit) &&
    Date.parse(observed.at) >= Date.parse(release.at)
  );
}
