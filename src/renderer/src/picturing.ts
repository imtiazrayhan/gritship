// What the task screen says of the pictures of a change.
import type { Pictures } from '../../shared/board';

/** Said while the pictures are taken. */
export const TAKING =
  'GritShip takes pictures of your website without this change and with it now. This can take a few minutes. You can leave this screen.';

/** What the pictures show, or why there are none. */
export function caption(pictures: Pictures): string {
  if (pictures.ok) {
    const { pages, more, away } = pictures;
    return [
      pages.length === 1
        ? 'This page looks different with the change.'
        : 'These pages look different with the change.',
      more === 1 && 'The change touches 1 more page.',
      more > 1 && `The change touches ${more} more pages.`,
      away &&
        'GritShip took the pictures without the internet, so pictures, fonts and styles from other hosts are missing in them.',
    ]
      .filter(Boolean)
      .join(' ');
  }
  switch (pictures.why) {
    case 'same':
      return 'No page of your website looks different with this change.';
    case 'before':
      return 'There are no pictures: your website could not be built without this change, so there is nothing to compare.';
    case 'pages':
      return 'There are no pictures: the build of your website left no pages that GritShip can show. It needs a build that writes HTML files.';
    case 'failed':
      return `GritShip could not take pictures of this change${pictures.detail ? `: "${pictures.detail}"` : ''}.`;
  }
}
