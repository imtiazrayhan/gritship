// The one function of the website. The form at /invite posts to it, and it mails the request to
// the address that the site names, through Resend. The form has no script, so the answer is always
// the page that the browser shows next. Vercel builds this file with no package installed, so it
// loads none.

/** Where a request goes. The site names the same address. */
const TO = 'hello@gritship.com';

/** The sender, when the variable INVITE_FROM names no other. Resend sends only from a domain that
 *  it has verified. */
const FROM = 'GritShip <invitations@gritship.com>';

/** The pages of site/invite that an answer leads to. test/invite.test.ts fails when one is gone. */
const SENT = '/invite/sent';
const CHECK = '/invite#check';
const FAILED = '/invite#failed';

/** The form of a person holds two short fields. Nothing longer came from the page. */
const MOST = 2000;

const go = (to: string): Response => new Response(null, { status: 303, headers: { Location: to } });

// One address, as the field of a browser takes it, and with a dot in its domain. It becomes the
// reply address of the mail. A line break or a second address in it would put the words of a
// stranger into the head of that mail.
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

function emailOf(typed: string): string | null {
  const email = typed.trim();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

/** The link of a product on the web. A person may leave out the https:// in front. */
function linkOf(typed: string): string | null {
  const text = typed.trim();
  if (!text || text.length > 300 || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const web = url.protocol === 'https:' || url.protocol === 'http:';
  // A name and a password before the host can make a link look like that of another site.
  if (!web || url.username || url.password || !url.hostname.includes('.')) return null;
  return url.href;
}

export async function POST(request: Request): Promise<Response> {
  // What the form of a browser sends. Anything else did not come from the page.
  const kind = request.headers.get('content-type') ?? '';
  if (!kind.startsWith('application/x-www-form-urlencoded')) return go(CHECK);
  const body = await request.text();
  if (body.length > MOST) return go(CHECK);
  const fields = new URLSearchParams(body);

  // No person sees the field `subject`. A program that filled it in is told that all went well,
  // and nothing is sent.
  if (fields.get('subject')) return go(SENT);

  const email = emailOf(fields.get('email') ?? '');
  const product = linkOf(fields.get('product') ?? '');
  if (!email || !product) return go(CHECK);

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.error('invite: the variable RESEND_API_KEY is not set, so no request can be sent');
    return go(FAILED);
  }

  // The mail goes to the owner only, and never to the address that was typed. So the form cannot
  // be used to send mail to a stranger.
  let answer: Response;
  try {
    answer = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        // Resend refuses a request that names no client.
        'User-Agent': 'gritship-website',
      },
      body: JSON.stringify({
        from: process.env.INVITE_FROM?.trim() || FROM,
        to: [TO],
        reply_to: email,
        subject: `Invitation request from ${email}`,
        text: `Someone asks for an invitation to GritShip.\n\nEmail: ${email}\nProduct: ${product}\n\nAnswer this mail to write to them.\n`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const why = error instanceof Error ? error.name : 'an error';
    console.error(`invite: Resend did not answer (${why})`);
    return go(FAILED);
  }
  if (!answer.ok) {
    // For the owner, in the logs of Vercel: Resend says here what to put right, such as a key
    // that it does not know or a sender whose domain it has not verified.
    const said = (await answer.text().catch(() => '')).slice(0, 300);
    console.error(`invite: Resend refused the mail with ${answer.status}: ${said}`);
    return go(FAILED);
  }
  return go(SENT);
}
