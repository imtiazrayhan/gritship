// The mail connections on the screen, drawn as text without a window: which fields and buttons
// there are, and what a press gives to the app. What the sentences say is tested in
// mailing.test.ts.
import type { FormEvent, ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Connection, Form } from '../../shared/mail';
import { Account, typed } from './Mail';
import { KINDS } from './mailing';

const connection: Connection = {
  service: 'gmail',
  address: 'owner@example.com',
  name: 'Sam Example',
  added: '2026-12-25T10:02:00.000Z',
};
const drawn = (more: Partial<Parameters<typeof Account>[0]> = {}) =>
  renderToStaticMarkup(
    <Account
      service="gmail"
      connection={null}
      busy={null}
      said={null}
      connect={() => {}}
      remove={() => {}}
      {...more}
    />,
  );
const inputs = (html: string) => html.match(/<input[^>]*>/g) ?? [];
const buttons = (html: string) =>
  [...html.matchAll(/<button([^>]*)>([^<]*)</g)].map(
    ([, more, text]) => `${text}${more?.includes('disabled') ? ' (off)' : ''}`,
  );

describe('Account', () => {
  it('offers new or saved keys and keeps a reused sender editable without a password', () => {
    const sender = {
      project: 'Alpha',
      name: 'Sam',
      address: 'sam@example.org',
      added: connection.added,
    };
    const picker = {
      project: 'Beta',
      sources: [sender, { ...sender, project: null }],
      choose: () => {},
      selected: undefined,
    };
    const html = drawn({ service: 'resend', picker });
    expect(html).toContain('Not connected');
    expect(html).toContain('Enter a new API key');
    expect(html).toContain('Alpha · sam@example.org');
    expect(html).toContain('App Preferences · sam@example.org');
    expect(html).toContain('type="password"');
    const reused = drawn({ service: 'resend', picker: { ...picker, selected: sender } });
    expect(reused).not.toContain('type="password"');
    expect(reused).toContain('value="sam@example.org"');
    expect(reused).toContain('Connect to this project');
    const fields = {
      elements: {
        namedItem: (key: string) => ({ value: key === 'name' ? 'Taylor' : 'beta@example.org' }),
      },
    };
    expect(typed(fields as unknown as HTMLFormElement, 'resend', sender)).toEqual({
      service: 'resend',
      secret: '',
      reuse: sender,
      address: 'beta@example.org',
      name: 'Taylor',
    });
  });

  it('asks for an address, a secret that nobody can read on the screen, and a name', () => {
    for (const service of ['gmail', 'resend'] as const) {
      const html = drawn({ service });
      const { address, secret, how, test } = KINDS[service];

      const [first, second, third, ...more] = inputs(html);
      expect(more).toEqual([]);
      expect(first).toContain('name="address"');
      expect(second).toContain('type="password"');
      expect(second).toContain('name="secret"');
      expect(third).toContain('name="name"');
      for (const words of [address, secret, 'Your name, as the reader sees it (optional)']) {
        expect(html).toContain(`>${words}</label>`);
      }
      expect(html).toContain(how);
      expect(html).toContain(test);
      expect(html).toContain('Not connected');
      // The connection is optional, so its form is closed until the user opens it.
      expect(html).toContain(
        `<details class="shut"><summary>Connect ${KINDS[service].name}</summary>`,
      );
      expect(buttons(html)).toEqual(['Connect']);
    }
  });

  it('shows what is known of a connection, a way to remove it, and a way to connect again', () => {
    const html = drawn({ connection });

    expect(html).toContain('<span class="pill yes">Connected</span>');
    expect(html).toContain('<dd>owner@example.com</dd>');
    expect(html).toContain('<dd>Sam Example</dd>');
    expect(html).toContain('<summary>Connect again</summary>');
    // The address and the name are there again. The secret is not: the page does not have it.
    const [address, secret, name] = inputs(html);
    expect(address).toContain('value="owner@example.com"');
    expect(secret).not.toContain('value');
    expect(name).toContain('value="Sam Example"');
    expect(buttons(html)).toEqual(['Connect', 'Remove']);
  });

  it('says of a connected key of Resend that nobody tested it, and of no app password', () => {
    const untested =
      'GritShip did not test this key when you connected it. The first email that you send shows whether it works.';

    expect(
      drawn({ service: 'resend', connection: { ...connection, service: 'resend' } }),
    ).toContain(untested);
    expect(drawn({ service: 'resend' })).not.toContain(untested);
    expect(drawn({ connection })).not.toContain('did not test');
  });

  it('says which DNS record the sender lacks, and nothing when none is known to be missing', () => {
    const resend: Connection = { ...connection, service: 'resend' };
    const html = drawn({ service: 'resend', connection: { ...resend, lacks: ['dkim', 'dmarc'] } });

    expect(html).toMatch(/<p class="note problem">The domain example\.com has no DKIM record/);
    expect(html).toMatch(/<p class="note">The domain example\.com has no DMARC record/);
    expect(drawn({ service: 'resend', connection: resend })).not.toContain('The domain');
  });

  it('takes no second press while the app is asked, for this connection or the other', () => {
    for (const busy of ['gmail', 'resend'] as const) {
      const html = drawn({ connection, busy });

      expect(buttons(html)).toEqual(['Connect (off)', 'Remove (off)']);
      for (const input of inputs(html)) expect(input).toContain('disabled');
      // Only the one that is asked for says so.
      expect(html.includes(KINDS.gmail.wait)).toBe(busy === 'gmail');
    }
  });

  it('says why nothing was connected', () => {
    expect(drawn({ said: 'A reason.' })).toContain('<p class="note problem">A reason.</p>');
  });

  it('shows the default signature form for a connected account when signature handler is given', () => {
    const html = drawn({
      connection: { ...connection, signature: 'Best,\nSam' },
      signature: () => {},
    });
    expect(html).toContain('Default email signature (optional)');
    // Two lines, and not the letters that stand for a new line in code.
    expect(html).toContain('placeholder="Best,\nYour Name"');
    expect(html).toContain('Best,\nSam');
    expect(buttons(html)).toContain('Save signature (off)');
  });
});

describe('typed', () => {
  it('gives the app what stands in the fields, and leaves nothing in the field of the secret', () => {
    const fields: Record<string, { value: string }> = {
      address: { value: 'owner@example.com' },
      secret: { value: 'abcd efgh ijkl mnop' },
      name: { value: 'Sam Example' },
    };
    const form = { elements: { namedItem: (name: string) => fields[name] ?? null } };

    const given: Form = typed(form as unknown as HTMLFormElement, 'gmail');

    expect(given).toEqual({
      service: 'gmail',
      address: 'owner@example.com',
      name: 'Sam Example',
      secret: 'abcd efgh ijkl mnop',
    });
    expect(fields['secret']?.value).toBe('');
    // A refused sign-in is tried again with the same address.
    expect(fields['address']?.value).toBe('owner@example.com');
  });

  it('empties the field at the press, before the app has answered', () => {
    const field = { value: 'abcd efgh ijkl mnop' };
    const seen: string[] = [];
    const element = Account({
      service: 'gmail',
      connection: null,
      busy: null,
      said: null,
      connect: () => seen.push(field.value),
      remove: () => {},
    });
    const form = { elements: { namedItem: () => field } };

    submitOf(element)({ preventDefault: () => {}, currentTarget: form } as unknown as FormEvent);

    expect(seen).toEqual(['']);
  });
});

/** What the form of a drawn part does when it is sent. */
function submitOf(part: ReactElement): (event: FormEvent) => void {
  const look = (node: unknown): ((event: FormEvent) => void) | null => {
    if (Array.isArray(node)) return node.map(look).find(Boolean) ?? null;
    if (typeof node !== 'object' || node === null || !('props' in node)) return null;
    const { onSubmit, children } = node.props as {
      onSubmit?: (event: FormEvent) => void;
      children?: unknown;
    };
    return onSubmit ?? look(children);
  };
  const found = look(part);
  if (!found) throw new Error('no form');
  return found;
}
