// The pieces that more than one screen draws. None of them asks the app for anything. How they
// look is in app.css, and for the Picker in overview.css.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { Entry } from '../../shared/activity';
import type { Line } from './beaconing';
import { Icon } from './Icon';
import type { ActivityWho, Who } from './route';

const NAMES = {
  helm: 'Helm',
  radar: 'Radar',
  forge: 'Forge',
  beacon: 'Beacon',
  signal: 'Signal',
  sentinel: 'Sentinel',
  team: 'Team Chat',
  you: 'You',
};

export const ROLES: Record<'helm' | 'radar' | 'forge' | 'beacon' | 'signal', string> = {
  helm: 'Team lead',
  radar: 'QA & security',
  forge: 'Code & PRs',
  beacon: 'SEO & content',
  signal: 'Outreach',
};

/** What a field has that takes no prose: an address, a name or a key. */
export const PLAIN = { spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off' };

/** The name of an agent as a row says it. */
export const nameOf = (who: Entry['who'] | 'you' | 'team'): string =>
  typeof who === 'object' ? who.name : NAMES[who];

export const roleOf = (who: Who): string | undefined =>
  typeof who === 'number' ? undefined : ROLES[who];

/** The dot in the color of an agent. The agents of the user's own share one color. */
export function Dot({ who }: { who: ActivityWho | 'you' | 'team' }) {
  if (who === 'team')
    return (
      <span className="chat-team">
        <Icon name="team" size={18} />
      </span>
    );
  return <span className={`dot ${typeof who === 'number' ? 'own' : who}`} aria-hidden="true" />;
}

/** Who did something: the dot and the name. */
export function By({ who }: { who: Entry['who'] | 'you' | 'team' }) {
  return (
    <span className="who">
      <Dot who={typeof who === 'object' ? who.id : who} />
      {nameOf(who)}
    </span>
  );
}

/** The head of a screen: its title, one line under it, and at the right what the user can do. */
export function Head({
  title,
  sub,
  dot,
  back,
  children,
}: {
  title: string;
  sub?: string;
  /** The agent whose screen it is. */
  dot?: Who | 'team';
  /** The list from which a screen of one thing was opened. */
  back?: { href: string; text: string };
  /** The buttons. One of them at most is the filled one. */
  children?: ReactNode;
}) {
  return (
    <header className="head">
      {back && (
        <a className="back" href={back.href}>
          <span aria-hidden="true">←</span> {back.text}
        </a>
      )}
      <div className="top">
        <div>
          {/* App.tsx gives the title of a new screen the focus. */}
          <h1 tabIndex={-1}>
            {dot && <Dot who={dot} />}
            {title}
          </h1>
          {sub && <p>{sub}</p>}
        </div>
        {children && <div className="does">{children}</div>}
      </div>
    </header>
  );
}

/** The same setup path follows the owner from choosing a tool to adding the first project. */
export const PROJECT_STEPS = ['1. Choose project', '2. Connect AI', '3. First scan'] as const;

export function Steps({
  current,
  name = 'Setup steps',
  labels = ['1. Connect AI', '2. Add project', '3. First scan'],
}: {
  current: number;
  name?: string;
  labels?: readonly string[];
}) {
  return (
    <ol className="stepper" aria-label={name}>
      {labels.map((label, index) => (
        <li
          key={label}
          className={index + 1 < current ? 'done' : undefined}
          aria-current={index + 1 === current ? 'step' : undefined}
        >
          {label}
        </li>
      ))}
    </ol>
  );
}

/** A white part of a screen. `label` names one that shows no title. */
export function Panel({
  title,
  right,
  label,
  children,
}: {
  title?: string;
  /** What stands beside the title: a few words, or buttons for this part alone. */
  right?: ReactNode;
  label?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      className="panel"
      // A label would write the title a second time, and a stranger can have written it.
      {...(title ? { 'aria-labelledby': id } : { 'aria-label': label })}
    >
      {title && (
        <header>
          <h2 id={id}>{title}</h2>
          {right && <div>{right}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** One number of a screen. `of` is the most that it can be. */
export interface Stat {
  name: string;
  value: string | number;
  of?: number;
  /** What the number means, in a few words. */
  words?: string;
}

/** The one row of numbers of a screen. */
export function Stats({ items }: { items: readonly Stat[] }) {
  return (
    <section className="panel" aria-label="Numbers">
      <dl className="stats">
        {items.map(({ name, value, of, words }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd className="number">
              {value}
              {of !== undefined && <span> {`of ${of}`}</span>}
            </dd>
            {words && <dd>{words}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}

/** A row of a list. With `href` the whole row is a link. Without it, the row opens nothing. */
export interface Row {
  key: string | number;
  cells: readonly ReactNode[];
  href?: string;
  /** True for the row whose thing is open beside the list. */
  on?: boolean;
  /** A button at the end of the row, beside its link. */
  act?: ReactNode;
}

/** Gives the focus to the first link of a list from a row on. A row can have none. */
export const focusRow = (list: HTMLElement | null, first: number) =>
  [...(list?.children ?? [])]
    .slice(first)
    .map((row) => row.querySelector('a'))
    .find((link) => link !== null)
    ?.focus();

/** A list in columns. It shows the first rows, and the rest after a press. */
export function Rows({
  cols,
  narrow,
  head,
  items,
  first = 8,
  acts = '',
}: {
  /** The widths of the columns, as `grid-template-columns` takes them. The arrow has its own. */
  cols: string;
  /** The widths in a narrow window, and the columns that are left out there, counted from 0. */
  narrow?: { cols: string; hide: readonly number[]; acts?: string };
  /** The names of the columns. */
  head?: readonly string[];
  items: readonly Row[];
  /** How many rows show before the user asks for more. */
  first?: number;
  /** The width of the button of a row. While one row has a button, each keeps that room. */
  acts?: string;
}) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const left = all ? 0 : items.length - first;
  const acted = items.some(({ act }) => act);
  const style = {
    '--cols': cols,
    ...(narrow && { '--narrow': narrow.cols }),
    ...(acted && { '--acts': acts, '--narrow-acts': narrow?.acts }),
  } as CSSProperties;
  const line = (cells: readonly ReactNode[]) =>
    cells.map((cell, n) => (
      <span key={n} className={narrow?.hide.includes(n) ? 'wide' : undefined}>
        {cell}
      </span>
    ));

  const more = () => {
    flushSync(() => setAll(true));
    // The button is gone now. Without this the next Tab would begin at the top of the page.
    focusRow(list.current, first);
  };

  return (
    <div className={acted ? 'list acted' : 'list'} style={style}>
      {head && <div className="names">{line(head)}</div>}
      <ul ref={list}>
        {(all ? items : items.slice(0, first)).map(({ key, cells, href, on, act }) => (
          <li key={key}>
            {href ? (
              <a className="line" href={href} aria-current={on ? 'true' : undefined}>
                {line(cells)}
                <span className="go" aria-hidden="true">
                  ›
                </span>
              </a>
            ) : (
              <div className="line">{line(cells)}</div>
            )}
            {act}
          </li>
        ))}
      </ul>
      {left > 0 && (
        <button type="button" className="foot" onClick={more}>
          {`Show ${left} more`}
        </button>
      )}
    </div>
  );
}

/** The views of a screen. Each one is an address, so it is a link and no switch. */
export function Tabs({
  items,
}: {
  items: readonly { text: string; href: string; on: boolean; count?: number }[];
}) {
  return (
    <nav className="tabs" aria-label="View">
      {items.map(({ text, href, on, count }) => (
        <a key={href} data-count={count} href={href} aria-current={on ? 'page' : undefined}>
          {text}
        </a>
      ))}
    </nav>
  );
}

/** blue: it waits for the user. violet: an agent works on it. amber: it failed. grey: anything else. */
export type Tone = 'blue' | 'violet' | 'amber' | 'grey';

/** A state that is not the usual one. The usual one has no badge. */
export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`badge ${tone}`}>
      {tone === 'amber' && <Icon name="warn" size={13} />}
      {children}
    </span>
  );
}

/** The main cell of a row: what it is, and one line about it, which is cut where the cell ends. */
export function Two({ title, sub }: { title: ReactNode; sub?: ReactNode }) {
  return (
    <span className="two">
      <span>{title}</span>
      {sub && <span className="sub">{sub}</span>}
    </span>
  );
}

/**
 * A switch with its title and one short line. What follows from it is put in `children`: a warning
 * in the open, and the long sentences in a `More`.
 */
export function Switch({
  label,
  title,
  words,
  on,
  locked = false,
  turn,
  children,
}: {
  /** What the switch does, for a reader who does not see the screen. */
  label: string;
  title: string;
  words: string;
  on: boolean;
  /** True while it cannot be turned. */
  locked?: boolean;
  turn: (on: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div className="choice">
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={on}
        aria-label={label}
        disabled={locked}
        onClick={() => turn(!on)}
      />
      <div>
        <h3>{title}</h3>
        <p className="hint">{words}</p>
        {children}
      </div>
    </div>
  );
}

export function formatElapsed(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

/**
 * Says that a job goes on, and for how long. `since` is when it began, as an ISO date. Without it
 * no time is said: the screen can have been opened long after that.
 */
export function Elapsed({ since }: { since?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="elapsed" aria-live="off">
      {since ? `Running · ${formatElapsed(now - Date.parse(since))}` : 'Running'}
    </span>
  );
}

/** Ends the work that goes on in a project. It ends all of it, also what another screen shows. */
export function Stop({ stop }: { stop: () => void }) {
  return (
    <button type="button" className="button" onClick={stop}>
      Stop jobs in this project
    </button>
  );
}

/** Breaks a multi-sentence disclosure paragraph into scannable bullet points while keeping every word. */
export function Bullets({ text }: { text: string }) {
  const sentences = text
    .split(/(?<=\.)\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length <= 1) return <p className="about">{text}</p>;
  return (
    <ul className="bullets">
      {sentences.map((sentence, n) => (
        <li key={n}>{sentence}</li>
      ))}
    </ul>
  );
}

/** Words that the user can open. They are on the page while it is closed too. */
export function More({
  title = 'What this switch does',
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <details className="shut">
      <summary>{title}</summary>
      {children}
    </details>
  );
}

/** Texts that explain something, each one as a paragraph. */
export function Paragraphs({ texts }: { texts: readonly string[] }) {
  return texts.map((text) => (
    <p className="about" key={text}>
      {text}
    </p>
  ));
}

/** What the page says of what goes on, or of what the user asked for. It is drawn also while there is nothing to say. */
export function Said({ line }: { line: Line | readonly Line[] | null | undefined }) {
  return (
    <div className="told" aria-live="polite">
      {[line ?? []].flat().map(({ text, problem }, n) => (
        <p key={n} className={problem ? 'note problem' : 'note'}>
          {text}
        </p>
      ))}
    </div>
  );
}

/** One choice of a `Picker`. Each one is an address, so it is a link. */
export interface Choice {
  key: string | number;
  text: ReactNode;
  href: string;
  /** True for the one that is chosen now. */
  on: boolean;
  /** The agent whose dot stands before the text. */
  dot?: ActivityWho | 'team';
}

/** A button that names what is chosen, and opens a short list of the choices under it. */
export function Picker({
  monogram,
  label,
  chosen,
  dot,
  items,
}: {
  monogram?: boolean;
  /** What the choice is about. A screen reader says it before what is chosen. */
  label: string;
  /** What is chosen now, as the button says it. It can be something that the list has no more. */
  chosen: string;
  /** The agent whose dot the button shows. */
  dot?: Who | 'team';
  items: readonly Choice[];
}) {
  const box = useRef<HTMLDetailsElement>(null);
  const shut = (focus: boolean) => {
    if (!box.current?.open) return;
    box.current.open = false;
    // What had the focus is hidden now.
    if (focus) box.current.querySelector('summary')?.focus();
  };

  return (
    <details
      className="pick"
      ref={box}
      onKeyDown={(event) => event.key === 'Escape' && shut(true)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && shut(false)}
    >
      <summary className="button" aria-label={`${label}: ${chosen}`}>
        {monogram && (
          <span className="monogram" aria-hidden="true">
            {Array.from(chosen)[0]?.toUpperCase()}
          </span>
        )}
        {dot !== undefined && <Dot who={dot} />}
        <span className="name">{chosen}</span> <span aria-hidden="true">▾</span>
      </summary>
      <div>
        {items.map((one) => (
          <a
            key={one.key}
            href={one.href}
            aria-current={one.on ? 'true' : undefined}
            onClick={() => shut(true)}
          >
            {one.dot !== undefined && <Dot who={one.dot} />}
            {one.text}
          </a>
        ))}
      </div>
    </details>
  );
}

/** Two columns that stand under each other in a narrow window. `ratio` is that of their widths. */
export function Columns({
  wide,
  side,
  ratio = [3, 2],
}: {
  wide: ReactNode;
  side: ReactNode;
  ratio?: readonly [number, number];
}) {
  return (
    <div className="columns">
      <div style={{ flexGrow: ratio[0] }}>{wide}</div>
      <div style={{ flexGrow: ratio[1] }}>{side}</div>
    </div>
  );
}
