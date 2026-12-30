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

/** One owner decision, even if several post-release observations need attention. */
export function releaseProblem(out: Release) {
  if (
    out.test === 'broke' ||
    (out.trial?.end?.ran && out.trial.end.steps.some((step) => !step.ok && !step.alone))
  )
    return 'Release failed';
  if (out.test === null && out.seen?.up === false) return 'Site unavailable';
  if (out.test === 'held') {
    if (out.trial?.end?.ran === false) return 'Live check did not run';
    if ((out.deployment?.revision && !confirmed(out)) || (out.expectsTrial && !out.trial?.end))
      return 'Check deployment';
  }
  if (out.test === null && out.expectsTrial && out.seen) return 'Check deployment';
  return null;
}
