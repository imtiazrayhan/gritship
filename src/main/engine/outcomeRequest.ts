// Keep credentials on the provider's API host. A redirect or provider error may echo a token.
const hosts = new Set([
  'us.posthog.com',
  'eu.posthog.com',
  'api.stripe.com',
  'sentry.io',
  'us.sentry.io',
  'de.sentry.io',
]);

export async function request(
  url: string,
  options: { headers: Record<string, string>; body?: string; method?: 'PATCH' },
): Promise<unknown> {
  const target = new URL(url);
  if (
    target.protocol !== 'https:' ||
    target.username ||
    target.password ||
    target.port ||
    !hosts.has(target.hostname) ||
    process.env['NODE_TLS_REJECT_UNAUTHORIZED'] === '0'
  )
    throw new Error('Cannot contact this service.');
  const response = await fetch(target.href, {
    ...options,
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error('The service refused the request.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > 2 * 1024 * 1024) {
      await reader.cancel();
      throw new Error('Response too large.');
    }
    chunks.push(Buffer.from(part.value));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
