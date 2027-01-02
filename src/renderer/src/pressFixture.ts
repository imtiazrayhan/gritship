// Presses buttons without a window. A screen is drawn as text, and its buttons and forms are kept as
// they are drawn. What a press puts into a state is there at the next drawing. Only tests import
// it. Each one says itself that it wants these two in place of the ones of React:
//
//   vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
//   vi.mock('react/jsx-dev-runtime', async (real) =>
//     (await import('./pressFixture')).keeping(await real()),
//   );
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

type Props = Record<string, unknown>;
type Make = (type: unknown, props: Props, ...rest: unknown[]) => unknown;

const states = new Map<string, unknown>();
const parts: { type: string; props: Props }[] = [];
let drawing = false;

/** React's server IDs keep each state in its place when a sibling appears before it. */
export const holding = (react: Pick<typeof import('react'), 'useId' | 'useState'>) => ({
  ...react,
  useState: (first: unknown) => {
    if (!drawing) return react.useState(first);
    const id = react.useId();
    if (!states.has(id)) states.set(id, typeof first === 'function' ? first() : first);
    const put = (next: unknown) => {
      states.set(id, typeof next === 'function' ? next(states.get(id)) : next);
    };
    return [states.get(id), put];
  },
});

/** What makes the elements, and keeps the props of each one of the page. */
export const keeping = (runtime: Record<string, unknown>) => {
  const keep =
    (make: Make): Make =>
    (type, props, ...rest) => {
      if (typeof type === 'string') parts.push({ type, props });
      return make(type, props, ...rest);
    };
  return Object.fromEntries(
    Object.entries(runtime).map(([name, make]) => [
      name,
      /^jsx/.test(name) ? keep(make as Make) : make,
    ]),
  );
};

export const drawn = (what: ReactNode): string => {
  parts.length = 0;
  drawing = true;
  try {
    return renderToStaticMarkup(what).replaceAll('&quot;', '"').replaceAll('&#x27;', "'");
  } finally {
    drawing = false;
  }
};
/** Forgets the states of the test before. Called before each test. */
export const reset = () => {
  states.clear();
};

/** The props of one part of the last drawing. */
export const part = (type: string, is: (props: Props) => boolean = () => true): Props => {
  const found = parts.find((one) => one.type === type && is(one.props));
  if (!found) throw new Error(`No such ${type} is drawn.`);
  return found.props;
};
/** Calls what a part of the last drawing does, and waits for the answer of the app. */
export const does = async (props: Props, what: `on${string}`, value?: string) => {
  if (props['disabled']) throw new Error('It is off.');
  (props[what] as (event: object) => void)({ target: { value }, preventDefault() {} });
  await new Promise((done) => setTimeout(done));
};
export const press = (text: string) =>
  does(
    part('button', ({ children }) => children === text),
    'onClick',
  );
