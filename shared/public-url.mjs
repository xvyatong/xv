const PUBLIC_DNS = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const LOCAL_SUFFIX = /(?:^|\.)(?:localhost|local|internal|onion|test|invalid|example|home\.arpa)$/;

export function isPublicHostname(hostname) {
  return PUBLIC_DNS.test(hostname) && !LOCAL_SUFFIX.test(hostname);
}

// Syntax only. The crawler separately checks DNS and pins the connection.
export function publicUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      isPublicHostname(url.hostname) ? url : null;
  } catch {
    return null;
  }
}
