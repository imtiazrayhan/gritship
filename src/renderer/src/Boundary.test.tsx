// What stands in place of a screen that threw, as text without a window. React catches nothing
// while it draws text, so the fault is given to the part by hand.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Boundary } from './Boundary';

const drawn = (fault: unknown, whole = false) => {
  const part = new Boundary({ title: 'Tasks', whole, children: <p>The tasks</p> });
  if (fault !== undefined) part.state = Boundary.getDerivedStateFromError(fault) as never;
  return renderToStaticMarkup(part.render());
};

describe('Boundary', () => {
  it('shows the screen as long as it can be drawn', () => {
    expect(drawn(undefined)).toBe('<p>The tasks</p>');
  });

  it('keeps the title of a screen that threw, says so, and offers to draw it anew', () => {
    const html = drawn(new Error('No <b>day</b> here'));
    expect(html).toContain('<h1 tabindex="-1">Tasks</h1>');
    expect(html).toContain('role="alert">GritShip could not show this screen.</p>');
    expect(html).toContain('No &lt;b&gt;day&lt;/b&gt; here');
    expect(html).toMatch(/<button[^>]*>Show it again<\/button>/);
    expect(html).not.toContain('The tasks');
    // The sidebar of the project is still there beside it.
    expect(html).not.toContain('<nav');
  });

  it('draws the way to another screen when the whole app threw', () => {
    const html = drawn('It broke.', true);
    expect(html).toContain('It broke.');
    expect(html).toContain('href="#/projects"');
    expect(html).toContain('href="#/tools"');
  });
});
