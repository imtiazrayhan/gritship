// The shared pieces, drawn as text without a window. They hold the markup that the tests of the
// parts read: how a switch is written, which class a line has, and what is a link.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  Badge,
  By,
  Columns,
  Elapsed,
  focusRow,
  formatElapsed,
  Head,
  More,
  Panel,
  Rows,
  Said,
  Stats,
  Switch,
  Tabs,
  Two,
} from './Parts';

const count = (html: string, what: string) => html.split(what).length - 1;

describe('Head', () => {
  it('has one title that can take the focus, and what is beside it', () => {
    const html = renderToStaticMarkup(
      <Head
        title="Forge"
        sub="Changes the code."
        dot="forge"
        back={{ href: '#/p/thing/tasks', text: 'Tasks' }}
      >
        <button type="button" className="button primary">
          Add task
        </button>
      </Head>,
    );

    expect(count(html, '<h1')).toBe(1);
    // A new screen gives its title the focus, and no key stops at it.
    expect(html).toContain('<h1 tabindex="-1">');
    expect(html).toContain('<span class="dot forge" aria-hidden="true"></span>Forge</h1>');
    expect(html).toContain('Changes the code.');
    expect(html).toMatch(
      /<a class="back" href="#\/p\/thing\/tasks"><span aria-hidden="true">←<\/span> Tasks<\/a>/,
    );
    expect(html.indexOf('</h1>')).toBeLessThan(html.indexOf('Add task'));
  });

  it('leaves out what it was not given', () => {
    expect(renderToStaticMarkup(<Head title="Tasks" />)).toBe(
      '<header class="head"><div class="top"><div><h1 tabindex="-1">Tasks</h1></div></div></header>',
    );
  });
});

describe('Panel', () => {
  it('is named by its title, and writes the title once', () => {
    const html = renderToStaticMarkup(
      <Panel title="Draft for <Mara>" right="12 to 25 December">
        Text
      </Panel>,
    );

    // The words of a stranger can stand here. A second copy in a label is one more to look after.
    expect(count(html, 'Draft for &lt;Mara&gt;')).toBe(1);
    const id = /<section class="panel" aria-labelledby="([^"]+)">/.exec(html)?.[1];
    expect(html).toContain(`<h2 id="${id}">Draft for &lt;Mara&gt;</h2>`);
    expect(html).toContain('12 to 25 December');
  });

  it('takes a name that nobody sees when it has no title', () => {
    expect(renderToStaticMarkup(<Panel label="Tasks">Text</Panel>)).toBe(
      '<section class="panel" aria-label="Tasks">Text</section>',
    );
  });
});

describe('Stats', () => {
  it('shows a name, a number, what it is out of, and what it means', () => {
    const html = renderToStaticMarkup(
      <Stats
        items={[
          { name: 'Open tasks', value: 12, of: 40, words: '2 added today' },
          { name: 'Working on', value: 'Task 14', words: 'The checks are running' },
        ]}
      />,
    );

    expect(html).toContain('<dt>Open tasks</dt><dd class="number">12<span> of 40</span></dd>');
    expect(html).toContain('<dd class="number">Task 14</dd><dd>The checks are running</dd>');
    expect(html).toContain('aria-label="Numbers"');
  });
});

describe('Rows', () => {
  const items = Array.from({ length: 10 }, (_, n) => ({
    key: n,
    cells: [String(n), `Row ${n}`],
    href: `#/p/thing/tasks/${n}`,
  }));
  const cols = '28px minmax(0, 1fr)';

  it('makes a row that opens something one link, with an arrow that is not read out', () => {
    const html = renderToStaticMarkup(
      <Rows
        cols={cols}
        head={['', 'Task']}
        items={[
          { key: 1, cells: ['1', 'One'], href: '#/p/thing/tasks/1', on: true },
          { key: 2, cells: ['2', 'Two'] },
        ]}
      />,
    );

    expect(html).toContain(
      '<li><a class="line" href="#/p/thing/tasks/1" aria-current="true"><span>1</span><span>One</span><span class="go" aria-hidden="true">›</span></a></li>',
    );
    // What opens nothing is no link and has no arrow.
    expect(html).toContain('<li><div class="line"><span>2</span><span>Two</span></div></li>');
    expect(count(html, '<a ')).toBe(1);
    expect(html).toContain('<div class="names"><span></span><span>Task</span></div>');
  });

  it('shows the first ones, and says how many more there are', () => {
    const html = renderToStaticMarkup(<Rows cols={cols} items={items} />);

    expect(count(html, 'class="line"')).toBe(8);
    expect(html).toContain('<button type="button" class="foot">Show 2 more</button>');
    expect(renderToStaticMarkup(<Rows cols={cols} items={items.slice(0, 8)} />)).not.toContain(
      'Show',
    );
    expect(
      count(renderToStaticMarkup(<Rows cols={cols} items={items} first={3} />), 'class="line"'),
    ).toBe(3);
  });

  it('gives the focus to the first link among the rows that were not there', () => {
    const pressed: string[] = [];
    const row = (name: string, link = true) => ({
      querySelector: () => (link ? { focus: () => pressed.push(name) } : null),
    });
    const list = (...children: object[]) => ({ children }) as unknown as HTMLElement;

    focusRow(list(row('1'), row('2'), row('3'), row('4')), 2);
    // A row without a link, such as a run that failed.
    focusRow(list(row('1'), row('2'), row('3', false), row('4')), 2);
    focusRow(list(row('1'), row('2', false)), 1);
    focusRow(null, 1);
    expect(pressed).toEqual(['3', '4']);
  });

  it('marks the columns that a narrow window leaves out, in the rows and above them', () => {
    const html = renderToStaticMarkup(
      <Rows
        cols="28px 1fr 90px"
        narrow={{ cols: '28px 1fr', hide: [2] }}
        head={['', 'Task', 'When']}
        items={[{ key: 1, cells: ['1', 'One', '13:41'] }]}
      />,
    );

    expect(html).toContain('style="--cols:28px 1fr 90px;--narrow:28px 1fr"');
    expect(html).toContain('<span class="wide">When</span>');
    expect(html).toContain('<span class="wide">13:41</span>');
    expect(count(html, 'class="wide"')).toBe(2);
  });
});

describe('Tabs', () => {
  it('are links, and the one that is open is no switch', () => {
    const html = renderToStaticMarkup(
      <Tabs
        items={[
          { text: 'Open', href: '#/p/thing/tasks', on: true },
          { text: 'Closed', href: '#/p/thing/tasks?tab=closed', on: false },
        ]}
      />,
    );

    expect(html).toBe(
      '<nav class="tabs" aria-label="View"><a href="#/p/thing/tasks" aria-current="page">Open</a><a href="#/p/thing/tasks?tab=closed">Closed</a></nav>',
    );
  });
});

describe('Switch', () => {
  const drawn = (on: boolean, locked = false) =>
    renderToStaticMarkup(
      <Switch
        label="Helm works by itself for this project"
        title="Work by itself"
        words="Helm looks at the project every 10 minutes."
        on={on}
        locked={locked}
        turn={() => {}}
      >
        <More>Long words</More>
      </Switch>,
    );

  it('is written the way that the tests of the parts read it', () => {
    expect(drawn(true)).toContain(
      '<button type="button" role="switch" class="switch" aria-checked="true" aria-label="Helm works by itself for this project"></button>',
    );
    expect(drawn(false, true)).toContain(
      'aria-checked="false" aria-label="Helm works by itself for this project" disabled=""></button>',
    );
  });

  it('has its short line in the open, in a class that no test takes for a note', () => {
    const html = drawn(true);

    expect(html).toContain('<p class="hint">Helm looks at the project every 10 minutes.</p>');
    expect(html).not.toMatch(/<p class="(?:note|about)/);
    expect(html.indexOf('class="hint"')).toBeLessThan(html.indexOf('<details'));
  });
});

describe('More', () => {
  it('is closed, and says what is in it', () => {
    expect(renderToStaticMarkup(<More>Long words</More>)).toBe(
      '<details class="shut"><summary>What this switch does</summary>Long words</details>',
    );
    expect(renderToStaticMarkup(<More title="Earlier rounds">Rounds</More>)).toContain(
      '<summary>Earlier rounds</summary>',
    );
  });
});

describe('Said', () => {
  it('is there before it says something, so that a screen reader hears the words', () => {
    expect(renderToStaticMarkup(<Said line={null} />)).toBe(
      '<div class="told" aria-live="polite"></div>',
    );
    expect(renderToStaticMarkup(<Said line={undefined} />)).toBe(
      '<div class="told" aria-live="polite"></div>',
    );
  });

  it('tells a fault from any other line, and takes several', () => {
    const lines = [
      { text: 'Beacon is at work.', problem: false },
      { text: 'It broke.', problem: true },
    ];
    expect(renderToStaticMarkup(<Said line={lines} />)).toBe(
      '<div class="told" aria-live="polite"><p class="note">Beacon is at work.</p><p class="note problem">It broke.</p></div>',
    );
    expect(renderToStaticMarkup(<Said line={lines[1]} />)).toContain(
      '<p class="note problem">It broke.</p>',
    );
  });
});

describe('the small pieces', () => {
  it('name an agent beside its dot, one of the user by the name that it had then', () => {
    expect(renderToStaticMarkup(<By who="radar" />)).toBe(
      '<span class="who"><span class="dot radar" aria-hidden="true"></span>Radar</span>',
    );
    expect(renderToStaticMarkup(<By who={{ id: 2, name: 'Issue <reader>' }} />)).toBe(
      '<span class="who"><span class="dot own" aria-hidden="true"></span>Issue &lt;reader&gt;</span>',
    );
    expect(renderToStaticMarkup(<By who="you" />)).toContain('</span>You</span>');
  });

  it('warn beside the words of a badge for what failed, and for nothing else', () => {
    expect(renderToStaticMarkup(<Badge tone="amber">Check failed</Badge>)).toMatch(
      /^<span class="badge amber"><svg [^>]*aria-hidden="true".*<\/svg>Check failed<\/span>$/,
    );
    expect(renderToStaticMarkup(<Badge tone="blue">Change to review</Badge>)).toBe(
      '<span class="badge blue">Change to review</span>',
    );
  });

  it('put a second line under what a row is, when there is one', () => {
    expect(renderToStaticMarkup(<Two title="Fix the login" sub="Task 9" />)).toBe(
      '<span class="two"><span>Fix the login</span><span class="sub">Task 9</span></span>',
    );
    expect(renderToStaticMarkup(<Two title="Fix the login" />)).toBe(
      '<span class="two"><span>Fix the login</span></span>',
    );
  });

  it('stand in two columns, the wide one first', () => {
    expect(renderToStaticMarkup(<Columns wide="One" side="Two" ratio={[2, 1]} />)).toBe(
      '<div class="columns"><div style="flex-grow:2">One</div><div style="flex-grow:1">Two</div></div>',
    );
  });

  it('write a time in a short form', () => {
    expect(formatElapsed(0)).toBe('0s');
    expect(formatElapsed(45_000)).toBe('45s');
    expect(formatElapsed(135_000)).toBe('2m 15s');
  });

  // The screen can be opened long after the job began, and then the clock does not start at 0.
  it('say how long a job goes on, and no time while nobody knows when it began', () => {
    vi.useFakeTimers({ now: new Date('2026-12-25T13:41:00.000Z') });
    const clock = (since?: string) => renderToStaticMarkup(<Elapsed since={since} />);
    try {
      expect(clock('2026-12-25T13:30:00.000Z')).toContain('>Running · 11m 0s<');
      expect(clock('2026-12-25T13:41:00.000Z')).toContain('>Running · 0s<');
      expect(clock()).toContain('>Running<');
    } finally {
      vi.useRealTimers();
    }
  });
});
