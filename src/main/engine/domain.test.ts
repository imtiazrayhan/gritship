import { describe, expect, it } from 'vitest';
import { lacking, type Ask } from './domain';

const no = (code: string) => Promise.reject(Object.assign(new Error(code), { code }));

/** Stands in for the servers of DNS. Each record stands under its kind and its name. */
function servers(records: Record<string, unknown[]>, otherwise = 'ENOTFOUND') {
  const asked: string[] = [];
  const of =
    <T>(kind: string) =>
    (name: string): Promise<T> => {
      asked.push(`${kind} ${name}`);
      const found = records[`${kind} ${name}`];
      return found ? Promise.resolve(found as T) : no(otherwise);
    };
  const ask: Ask = { txt: of('txt'), mx: of('mx'), soa: of('soa') };
  return { ask, asked };
}

const whole = {
  'soa example.com': [{}],
  'txt resend._domainkey.example.com': [['p=MIGfMA0G']],
  'mx example.com': [{ exchange: 'mx.example.net', priority: 10 }],
  'txt _dmarc.example.com': [['v=DMARC1; ', 'p=none;']],
};
const without = (...names: (keyof typeof whole)[]) =>
  Object.fromEntries(Object.entries(whole).filter(([name]) => !names.some((one) => one === name)));

describe('lacking', () => {
  it('finds nothing wrong with a domain that has its records', async () => {
    const { ask, asked } = servers(whole);

    expect(await lacking('example.com', ask)).toEqual([]);
    // The name of the SPF record is the choice of the owner, so it is not asked for.
    expect(asked.sort()).toEqual([
      'mx example.com',
      'soa example.com',
      'txt _dmarc.example.com',
      'txt resend._domainkey.example.com',
    ]);
  });

  it('names each record that is surely not there', async () => {
    for (const code of ['ENOTFOUND', 'ENODATA']) {
      const look = (...names: (keyof typeof whole)[]) =>
        lacking('example.com', servers(without(...names), code).ask);
      expect(await look('txt resend._domainkey.example.com')).toEqual(['dkim']);
      expect(await look('mx example.com')).toEqual(['mx']);
      expect(await look('txt _dmarc.example.com')).toEqual(['dmarc']);
      expect(
        await look('txt resend._domainkey.example.com', 'mx example.com', 'txt _dmarc.example.com'),
      ).toEqual(['dkim', 'mx', 'dmarc']);
    }
    const none = { ...whole, 'mx example.com': [{ exchange: '', priority: 0 }] };
    expect(await lacking('example.com', servers(none).ask)).toEqual(['mx']);
    const other = { ...whole, 'txt _dmarc.example.com': [['google-site-verification=x']] };
    expect(await lacking('example.com', servers(other).ask)).toEqual(['dmarc']);
  });

  it('takes the DMARC record of a domain above, and no other record of it', async () => {
    const below = { ...whole, 'txt resend._domainkey.mail.example.com': [['p=MIGfMA0G']] };
    expect(await lacking('mail.example.com', servers(below).ask)).toEqual(['mx']);
    expect(await lacking('mail.example.com', servers(whole).ask)).toEqual(['dkim', 'mx']);
  });

  it('says nothing when a server fails, refuses or stays silent', async () => {
    for (const code of ['ESERVFAIL', 'ETIMEOUT', 'ECONNREFUSED', 'EREFUSED', 'ECANCELLED']) {
      expect(await lacking('example.com', servers({ 'soa example.com': [{}] }, code).ask)).toEqual(
        [],
      );
    }
    const { ask } = servers(without('mx example.com'));
    const never = () => new Promise<never>(() => {});
    expect(await lacking('example.com', { ...ask, soa: never }, 20)).toEqual([]);
    // What came in time still counts.
    expect(await lacking('example.com', { ...ask, txt: never }, 20)).toEqual(['mx']);
  });

  it('believes no network that knows no name at all', async () => {
    expect(await lacking('example.com', servers({}).ask)).toEqual([]);
  });

  it('asks nothing about the domain of Resend itself', async () => {
    const { ask, asked } = servers({});
    expect(await lacking('resend.dev', ask)).toEqual([]);
    expect(await lacking('a.b.c.d.e.f.g.example.com', ask)).toEqual([]);
    expect(asked).toEqual([]);
  });
});
