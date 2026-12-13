function getSessionSecret(): string {
  return (
    process.env.NEXTAUTH_SECRET ||
    process.env.SESSION_SECRET ||
    'gapanchor-dev-session-secret'
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function hmacSha256Edge(data: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return toBase64Url(new Uint8Array(sig));
}

export async function signSessionCookieAsync(payloadJson: string): Promise<string> {
  const encoded = toBase64Url(new TextEncoder().encode(payloadJson));
  const sig = await hmacSha256Edge(encoded, getSessionSecret());
  return `${encoded}.${sig}`;
}

export async function verifySessionCookieAsync<T = any>(cookieValue?: string | null): Promise<T | null> {
  if (!cookieValue) return null;
  const dotIdx = cookieValue.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  try {
    const expectedSig = await hmacSha256Edge(encoded, getSessionSecret());
    if (sig.length !== expectedSig.length) return null;
    let diff = 0;
    for (let i = 0; i < sig.length; i++) {
      diff |= sig.charCodeAt(i) ^ expectedSig.charCodeAt(i);
    }
    if (diff !== 0) return null;
    const jsonStr = new TextDecoder().decode(fromBase64Url(encoded));
    return JSON.parse(jsonStr) as T;
  } catch {
    return null;
  }
}
