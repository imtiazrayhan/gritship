import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { Write } from './Chat';
import type { Screen } from './desk';

// Keep the rendered form and field as in typed.test.tsx.
const { parts, keep } = vi.hoisted(() => {
  const parts: { form?: ComponentProps<'form'>; textarea?: ComponentProps<'textarea'> } = {};
  type Make = (type: unknown, props: object, ...rest: unknown[]) => unknown;
  const keep =
    (make: Make): Make =>
    (type, props, ...rest) => {
      if (type === 'form' || type === 'textarea') parts[type] = { ...props };
      return make(type, props, ...rest);
    };
  return { parts, keep };
});
type Make = Parameters<typeof keep>[0];
vi.mock('react/jsx-dev-runtime', async (real) => {
  const runtime = await real<{ jsxDEV: Make }>();
  return { ...runtime, jsxDEV: keep(runtime.jsxDEV) };
});
vi.mock('react/jsx-runtime', async (real) => {
  const runtime = await real<{ jsx: Make; jsxs: Make }>();
  return { ...runtime, jsx: keep(runtime.jsx), jsxs: keep(runtime.jsxs) };
});

it('shows the follow-up typed during the first send in the assigned chat', async () => {
  vi.stubGlobal('location', { hash: '#/p/thing' });
  try {
    let accept!: (chat: number) => void;
    const pending = new Promise<number>((resolve) => {
      accept = resolve;
    });
    const screen = {
      desk: { project: { name: 'thing' }, acts: { tell: () => pending } },
      state: {
        facts: { chats: { readable: true, chats: [], limits: { message: 2000, messages: 100 } } },
        doing: {},
        said: {},
      },
    } as unknown as Screen;
    const first = createElement(Write, {
      ...screen,
      goes: { who: 'helm' },
      name: 'Helm',
      sent: vi.fn(),
    });
    renderToStaticMarkup(first);
    parts.textarea?.onChange?.({ target: { value: 'First question' } } as never);
    renderToStaticMarkup(first);
    parts.form?.onSubmit?.({ preventDefault() {} } as never);
    parts.textarea?.onChange?.({ target: { value: 'And another' } } as never);
    accept(4);
    await pending;

    const chat = createElement(Write, { ...screen, goes: { chat: 4 }, name: 'Helm' });
    expect(renderToStaticMarkup(chat)).toContain('>And another</textarea>');
  } finally {
    vi.unstubAllGlobals();
  }
});
