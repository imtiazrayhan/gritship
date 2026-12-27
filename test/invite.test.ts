// The form for an invitation: the page at /invite, and the function of the website that it posts
// to. Nothing is sent here. In the place of Resend stands a function that keeps what it was asked.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../api/invite';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string) => fs.readFileSync(root + file, 'utf8');

const KEY = 'a-key-for-the-test';
const good = { email: 'ada@example.com', product: 'https://example.com/app', subject: '' };

/** What the form of a browser sends. */
const form = (fields: Record<string, string>) =>
  new Request('https://www.gritship.com/api/invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });

/** Where the answer sends the browser. The form has no script, so every answer is a page. */
const next = async (request: Request) => {
  const answer = await POST(request);
  expect(answer.status).toBe(303);
  return answer.headers.get('Location');
};

let resend = vi.fn<typeof fetch>();
let logged = vi.spyOn(console, 'error');

/** The mail that Resend was asked to send. */
const mail = () =>
  JSON.parse(resend.mock.calls[0]?.[1]?.body as string) as Record<string, string | string[]>;

beforeEach(() => {
  resend = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ id: 'an-id' })));
  vi.stubGlobal('fetch', resend);
  vi.stubEnv('RESEND_API_KEY', KEY);
  vi.stubEnv('INVITE_FROM', '');
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  logged.mockRestore();
});

describe('a request for an invitation', () => {
  it('is mailed to the address of the site, and an answer to it goes to the person', async () => {
    expect(await next(form(good))).toBe('/invite/sent');

    expect(resend).toHaveBeenCalledTimes(1);
    const [address, asked] = resend.mock.calls[0] ?? [];
    const head = new Headers(asked?.headers);
    expect(address).toBe('https://api.resend.com/emails');
    expect(asked?.method).toBe('POST');
    expect(head.get('Authorization')).toBe(`Bearer ${KEY}`);
    expect(head.get('Content-Type')).toBe('application/json');
    // Resend refuses a request that names no client.
    expect(head.get('User-Agent')).toBeTruthy();
    expect(mail()).toEqual({
      from: 'GritShip <invitations@gritship.com>',
      to: ['hello@gritship.com'],
      reply_to: 'ada@example.com',
      subject: 'Invitation request from ada@example.com',
      text: expect.stringContaining('Email: ada@example.com\nProduct: https://example.com/app\n'),
    });
  });

  it('names the sender that the variable INVITE_FROM holds', async () => {
    vi.stubEnv('INVITE_FROM', ' GritShip <ask@mail.example.com> ');
    await next(form(good));
    expect(mail().from).toBe('GritShip <ask@mail.example.com>');
  });

  it.each([
    ['example.com', 'https://example.com/'],
    ['github.com/ada/app', 'https://github.com/ada/app'],
    ['  http://example.com/app  ', 'http://example.com/app'],
    ['example.com:8080/app', 'https://example.com:8080/app'],
  ])('takes the link %j, with https:// in front when it has none', async (typed, link) => {
    expect(await next(form({ ...good, product: typed }))).toBe('/invite/sent');
    expect(mail().text).toContain(`Product: ${link}\n`);
  });

  // The address becomes the reply address of the mail. A line break or a second address in it
  // would put the words of a stranger into the head of that mail.
  it.each([
    'ada@example.com\r\nBcc: eve@example.com',
    'ada@example.com, eve@example.com',
    'Ada <ada@example.com>',
    'ada@example.com>',
    'ada@example',
    'ada',
    '',
    `${'a'.repeat(250)}@example.com`,
  ])('sends nothing for the address %j', async (email) => {
    expect(await next(form({ ...good, email }))).toBe('/invite#check');
    expect(resend).not.toHaveBeenCalled();
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,hi',
    'mailto:ada@example.com',
    'ftp://example.com/file',
    'https://ada:secret@example.com',
    'https://example.com/ app',
    'localhost:3000',
    'example',
    '',
    `https://example.com/${'a'.repeat(300)}`,
  ])('sends nothing for the link %j', async (product) => {
    expect(await next(form({ ...good, product }))).toBe('/invite#check');
    expect(resend).not.toHaveBeenCalled();
  });

  it('sends nothing when a field is missing', async () => {
    expect(await next(form({ email: good.email }))).toBe('/invite#check');
    expect(await next(form({ product: good.product }))).toBe('/invite#check');
    expect(resend).not.toHaveBeenCalled();
  });

  // No person sees the field `subject`. A program that fills in every field gives itself away,
  // and it is not told so.
  it('sends nothing for a form that a program filled in, and says that all went well', async () => {
    expect(await next(form({ ...good, subject: 'Buy now' }))).toBe('/invite/sent');
    expect(resend).not.toHaveBeenCalled();
  });

  it('sends nothing for what is not the form of a browser, or is longer than one', async () => {
    const json = new Request('https://www.gritship.com/api/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(good),
    });
    expect(await next(json)).toBe('/invite#check');
    expect(await next(form({ ...good, more: 'a'.repeat(2000) }))).toBe('/invite#check');
    expect(resend).not.toHaveBeenCalled();
  });

  it('says that the request could not be sent when the key of Resend is not there', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    expect(await next(form(good))).toBe('/invite#failed');
    expect(resend).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('says the same when Resend refuses the mail, and logs what Resend said', async () => {
    const said = '{"name":"validation_error","message":"The example.com domain is not verified."}';
    resend.mockResolvedValueOnce(new Response(said, { status: 403 }));
    expect(await next(form(good))).toBe('/invite#failed');
    expect(logged.mock.calls.join()).toContain('403');
    expect(logged.mock.calls.join()).toContain('is not verified');
  });

  it('says the same when the words of a refusal break off', async () => {
    const body = new ReadableStream({ start: (stream) => stream.error(new Error('cut off')) });
    resend.mockResolvedValueOnce(new Response(body, { status: 500 }));
    expect(await next(form(good))).toBe('/invite#failed');
    expect(logged.mock.calls.join()).toContain('500');
  });

  it('says the same when Resend does not answer', async () => {
    resend.mockRejectedValueOnce(new DOMException('The operation timed out.', 'TimeoutError'));
    expect(await next(form(good))).toBe('/invite#failed');
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('writes into the log nothing that the person typed, unless Resend says it', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    await next(form(good));
    vi.stubEnv('RESEND_API_KEY', KEY);
    resend.mockRejectedValueOnce(new Error('no network'));
    await next(form(good));

    const lines = logged.mock.calls.join();
    expect(logged).toHaveBeenCalledTimes(2);
    expect(lines).not.toContain('ada@example.com');
    expect(lines).not.toContain('example.com/app');
    expect(lines).not.toContain(KEY);
  });
});

describe('the page of the form', () => {
  const page = read('site/invite/index.html');

  it('posts to the function, with the fields that the function reads', () => {
    expect(page).toContain('<form method="post" action="/api/invite">');
    expect([...page.matchAll(/<input[^>]* name="([^"]+)"/g)].map((found) => found[1])).toEqual([
      'email',
      'product',
      'subject',
    ]);
  });

  it('keeps away from a person the field that only a program fills in', () => {
    const trap = /<p class="trap" aria-hidden="true">.*?<\/p>/.exec(page)?.[0] ?? '';
    expect(trap).toContain('name="subject"');
    expect(trap).toContain('tabindex="-1"');
    // A browser that fills in a form for a person must not fill in this field.
    expect(trap).toContain('autocomplete="off"');
    expect(page).toMatch(/\.trap \{[^}]*position: absolute; left: -9999px;/);
  });

  // The function sends the browser to one of three places. A place that is not there shows a
  // person who asked for an invitation a page that is not found, or no word of what went wrong.
  it('is there at each place that the function leads to', async () => {
    const sent = await next(form(good));
    const check = await next(form({ ...good, email: '' }));
    vi.stubEnv('RESEND_API_KEY', '');
    const failed = await next(form(good));

    expect([sent, check, failed]).toEqual(['/invite/sent', '/invite#check', '/invite#failed']);
    expect(fs.existsSync(root + 'site/invite/sent/index.html')).toBe(true);
    for (const id of ['check', 'failed']) {
      expect(page).toContain(`<p class="note alert" id="${id}" tabindex="-1">`);
    }
    // Each of the two shows only when the address of the page names it.
    expect(page).toMatch(/\.alert \{[^}]*display: none;/);
    expect(page).toMatch(/\.alert:target \{ display: block; \}/);
  });
});

describe('the deployment of the website', () => {
  // Vercel builds the function into a file that keeps its `export`. Without this mark Node.js
  // reads that file as a module of the old kind, and every request fails. No test here can run
  // the build of Vercel, so this one holds the mark in place.
  it('says that the function is an ES module', () => {
    expect((JSON.parse(read('api/package.json')) as { type?: string }).type).toBe('module');
  });

  it('starts when the function changes, as when a page does', () => {
    const { ignoreCommand } = JSON.parse(read('vercel.json')) as { ignoreCommand: string };
    expect(ignoreCommand).toContain('HEAD -- site api vercel.json;');
  });
});
