import type { ReactNode } from 'react';

/** The shapes of the icons, as lines in a square of 24. They were drawn for this app. */
const SHAPES = {
  overview: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
  tasks: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  changes: (
    <>
      <circle cx="6" cy="6" r="2.4" />
      <circle cx="6" cy="18" r="2.4" />
      <circle cx="18" cy="18" r="2.4" />
      <path d="M6 8.4v7.2M8.4 6h2.1a7.5 7.5 0 0 1 7.5 7.5v2.1" />
    </>
  ),
  pulls: (
    <>
      <circle cx="6" cy="6" r="2.4" />
      <circle cx="6" cy="18" r="2.4" />
      <circle cx="18" cy="18" r="2.4" />
      <path d="M6 8.4v7.2M18 15.6V10a4 4 0 0 0-4-4h-3m3-3-3 3 3 3" />
    </>
  ),
  drafts: (
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="m4 7.5 8 5.5 8-5.5" />
    </>
  ),
  mailbox: <path d="M3.5 13.5 6.5 5.5h11l3 8v5h-17zM3.5 13.5h5l1.2 2.5h4.6l1.2-2.5h5" />,
  activity: <path d="M3.5 12h4l2.5-7 4 14 2.5-7h4" />,
  chats: (
    <path d="M5.5 5h13a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H12l-4.5 3.5v-3.5h-2a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />
  ),
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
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
