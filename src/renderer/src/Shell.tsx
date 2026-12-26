import type { ReactNode } from 'react';

/** The window: the sidebar at the left, and one screen beside it. */
export function Shell({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div className="shell">
      {side}
      <main>
        <div>{children}</div>
      </main>
    </div>
  );
}
