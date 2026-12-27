import type { KeyboardEvent } from 'react';
import { marked, type Marked } from './forging';

/** The number of each line in the file as it is now. Null for what git says, and for a removed line. */
export function numbers(lines: readonly Marked[]): (number | null)[] {
  let at = 0;
  return lines.map(({ text, kind }) => {
    if (kind === 'head') {
      at = Number(/^@@ -\S+ \+(\d+)/.exec(text)?.[1] ?? at);
      return null;
    }
    return kind === 'removed' ? null : at++;
  });
}

/** The letters that a note to Forge or Beacon can have. */
export const NOTE = 1200;

/**
 * A note with the place of a line at its end. Only the place: the code is not the user's words.
 * A note without room for it stays as it is: the app would take none that is longer.
 */
export function quoted(note: string | null, path: string, line: number): string {
  const before = note?.trimEnd();
  const longer = `${before ? `${before}\n` : ''}${path}:${line}: `;
  return note && longer.length > NOTE ? note : longer;
}

/** The arrow keys go from number to number. As stops of Tab, a long change would hold the user in it. */
const step = (event: KeyboardEvent<HTMLPreElement>) => {
  const way = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!way) return;
  const box = event.currentTarget;
  const all = [...box.querySelectorAll('button')];
  const now = all.findIndex((one) => one === document.activeElement);
  const next = now < 0 ? all.find((one) => one.offsetTop >= box.scrollTop) : all[now + way];
  // Without a number to go to, the box scrolls.
  if (!next) return;
  event.preventDefault();
  next.focus();
};

/** The text of a change to one file. It is shown as text: nothing in it is run or read as a page. */
export function Lines({
  text,
  quote,
}: {
  text: string;
  /** Puts the place of a line in the note for the agent. Not there while no note can be sent. */
  quote: ((line: number) => void) | undefined;
}) {
  const lines = marked(text);
  const at = numbers(lines);
  return (
    <pre tabIndex={0} onKeyDown={step}>
      <code>
        {lines.map(({ text, kind }, n) => {
          const line = at[n] ?? null;
          return (
            <span key={n} className={kind}>
              {line !== null && quote ? (
                <button
                  type="button"
                  className="at"
                  tabIndex={-1}
                  aria-label={`Quote line ${line}`}
                  title={`Quote line ${line}`}
                  onClick={() => quote(line)}
                >
                  {line}
                </button>
              ) : (
                <span className="at">{line}</span>
              )}
              {text || ' '}
            </span>
          );
        })}
      </code>
    </pre>
  );
}
