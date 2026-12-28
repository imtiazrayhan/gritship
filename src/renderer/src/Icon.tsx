import type { ReactNode } from 'react';

/** The shapes of the icons, as lines in a square of 24. They were drawn for this app. */
const SHAPES = {
  orbit: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <ellipse cx="12" cy="12" rx="11" ry="3.4" transform="rotate(-32 12 12)" />
    </>
  ),
  studio: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M10 4v16M10 10h11" />
    </>
  ),
  search: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="m15 15 6 6" />
    </>
  ),
  team: (
    <>
      <circle cx="9" cy="8" r="3.4" />
      <path d="M2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1M16 4.6c4 .7 4 6 0 6.8M18 14.5q4 1 4 5.5" />
    </>
  ),
  list: <path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1" />,
  pause: <path d="M8 5v14M16 5v14" />,
  play: <path d="M6 4l13 8-13 8z" />,
  right: <path d="M4 12h16m-7-7 7 7-7 7" />,
  left: <path d="M4 12h16M11 5l-7 7 7 7" />,
  up: <path d="M12 20V4M5 11l7-7 7 7" />,
  eye: (
    <>
      <path d="M2 12Q12-5 22 12 12 29 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  code: <path d="m7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16" />,
  overview: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="2" />
      <rect x="14" y="3" width="7" height="7" rx="2" />
      <rect x="3" y="14" width="7" height="7" rx="2" />
      <rect x="14" y="14" width="7" height="7" rx="2" />
    </>
  ),
  tasks: (
    <path d="M10 6h11m-11 6h11m-11 6h11M3 6l1.5 1.5L7 4m-4 8 1.5 1.5L7 10m-4 8 1.5 1.5L7 16" />
  ),
  changes: (
    <>
      <circle cx="5" cy="5" r="2.5" />
      <circle cx="5" cy="19" r="2.5" />
      <circle cx="19" cy="5" r="2.5" />
      <path d="M5 7.5v9m0 0C6 9 19 16 19 7.5" />
    </>
  ),
  pulls: (
    <>
      <circle cx="5" cy="5" r="2.4" />
      <circle cx="5" cy="19" r="2.4" />
      <circle cx="19" cy="19" r="2.4" />
      <path d="M5 7.5v9m14 0V10a5 5 0 0 0-5-5h-2.5m3.2-3.2L11.5 5l3.2 3.2" />
    </>
  ),
  drafts: (
    <>
      <rect x="2.5" y="4.5" width="19" height="15" rx="3" />
      <path d="m3 6.5 9 6 9-6" />
    </>
  ),
  mailbox: <path d="M2 14l3-9h14l3 9v4q0 2-2 2H4q-2 0-2-2zM2 14h6l1.5 2h5l1.5-2h6" />,
  activity: <path d="M2 12h5l3-9 4 18 3-9h5" />,
  chats: (
    <path d="M21 11.6c0 5-4 8.8-9 8.8a10 10 0 0 1-4.3-1L3 21l1.3-4.8A8.5 8.5 0 0 1 3 11.6C3 6.8 7 3 12 3s9 3.8 9 8.6Z" />
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="m9 5 1-2h4l1 2 2 1 2-.3 2 3.5-1.3 1.6v2.4l1.3 1.6-2 3.5-2-.3-2 1-1 2h-4l-1-2-2-1-2 .3-2-3.5 1.3-1.6v-2.4L3 9.2l2-3.5 2 .3Z" />
    </>
  ),
  projects: (
    <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
  ),
  tools: <path d="M9 3.5v5M15 3.5v5M6.5 8.5h11v3a5.5 5.5 0 0 1-11 0zM12 17v3.5" />,
  add: <path d="M12 5v14M5 12h14" />,
  warn: <path d="M12 4.5 21 19.5H3zM12 10.5v4M12 17h.01" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
} satisfies Record<string, ReactNode>;

/** An icon beside words that say the same, so a screen reader passes over it. */
export function Icon({ name, size = 16 }: { name: keyof typeof SHAPES; size?: number }) {
  return (
    <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24">
      {SHAPES[name]}
    </svg>
  );
}
