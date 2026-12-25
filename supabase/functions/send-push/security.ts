const PROVIDERS: Record<string, RegExp> = {
  'fcm.googleapis.com': /^\/fcm\/send\/[A-Za-z0-9:_-]+$/,
  'updates.push.services.mozilla.com': /^\/wpush\/v2\/[A-Za-z0-9_-]+$/,
  'web.push.apple.com': /^\/Q[A-Za-z0-9_-]+$/,
};

/** Only known browser push services may receive a request from this function. */
export function validPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      !url.port && !url.hash && !url.search &&
      Object.hasOwn(PROVIDERS, url.hostname) && PROVIDERS[url.hostname].test(url.pathname);
  } catch {
    return false;
  }
}

export function deliveryState(status: number | null): 'aceito' | 'falhou' | 'expirado' {
  if (status === 404 || status === 410) return 'expirado';
  return status !== null && status >= 200 && status < 300 ? 'aceito' : 'falhou';
}
