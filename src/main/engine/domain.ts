// The DNS records of the domain that the owner sends from through Resend. Resend sends from no
// domain without its DKIM record, an answer finds its way back only with an MX record, and a DMARC
// record is what Resend advises beside its own. GritShip asks for the names of these records and for
// nothing else, and says only what is surely not there: a look that fails or takes long says nothing.
//
// The SPF record is not looked at. Resend has it below the domain at a name that the owner can
// choose, `send` where they chose none, and domains made since August 2026 have a CNAME record there
// in place of the TXT and the MX record. So nobody can tell from outside that it is missing:
// https://resend.com/docs/knowledge-base/what-if-my-domain-is-not-verifying, read on 26 December 2026.
import dns from 'node:dns';
import type { Lack } from '../../shared/mail';

/** How long all of a look may take, in milliseconds. The owner waits for it. */
const WAIT = 3_000;
/** The parts of a name at most. A longer one is not looked at. */
const PARTS = 8;

/** What asks for records: the ones that there are, or an error of Node.js. */
export interface Ask {
  txt: (name: string) => Promise<string[][]>;
  mx: (name: string) => Promise<{ exchange: string }[]>;
  soa: (name: string) => Promise<unknown>;
}

const asking = (resolver: dns.promises.Resolver): Ask => ({
  txt: (name) => resolver.resolveTxt(name),
  mx: (name) => resolver.resolveMx(name),
  soa: (name) => resolver.resolveSoa(name),
});

/** The codes with which a server says that a name, or a record of this kind at it, is not there. */
const ABSENT = ['ENODATA', 'ENOTFOUND'];

/** The records of an answer, an empty list where there are surely none, and null when nobody can tell. */
const told = <T>(answer: Promise<T[]>): Promise<T[] | null> =>
  answer.catch((error: NodeJS.ErrnoException) => (ABSENT.includes(error.code ?? '') ? [] : null));

/**
 * The records that a domain surely lacks. Before a missing one counts, the servers have to know the
 * domain, or one above it: a network that has its own answer to every name says that nothing is there.
 */
export async function lacking(domain: string, ask?: Ask, wait = WAIT): Promise<Lack[]> {
  const parts = domain.split('.');
  // The domain of Resend itself, for a first try. Nobody but Resend can change its records.
  if (domain === 'resend.dev' || parts.length > PARTS) return [];
  const resolver = new dns.promises.Resolver({ timeout: 1_000, tries: 3 });
  const { txt, mx, soa } = ask ?? asking(resolver);
  // The domain and each one above it, without the last part alone. A DMARC record holds for all below.
  const above = parts.slice(0, -1).map((_, n) => parts.slice(n).join('.'));

  let clock: NodeJS.Timeout | undefined;
  const late = new Promise<null>((end) => (clock = setTimeout(end, wait, null)));
  const soon = <T>(answer: Promise<T>) => Promise.race([answer, late]);
  try {
    const [known, dkim, servers, dmarc] = await Promise.all([
      soon(Promise.any(above.map(soa)).then(Boolean, () => false)),
      soon(told(txt(`resend._domainkey.${domain}`))),
      soon(told(mx(domain))),
      Promise.all(above.map((name) => soon(told(txt(`_dmarc.${name}`))))),
    ]);
    if (!known) return [];
    const ruled = (records: string[][]) =>
      records.some((record) => /^\s*v\s*=\s*DMARC1\b/i.test(record.join('')));
    return [
      ...(dkim?.length === 0 ? ['dkim' as const] : []),
      // One without a name says that the domain takes no mail: RFC 7505.
      ...(servers?.every(({ exchange }) => !exchange || exchange === '.') ? ['mx' as const] : []),
      ...(dmarc.every((records) => records && !ruled(records)) ? ['dmarc' as const] : []),
    ];
  } finally {
    clearTimeout(clock);
    resolver.cancel();
  }
}
