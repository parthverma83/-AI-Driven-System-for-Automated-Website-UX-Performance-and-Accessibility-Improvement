// Helpers for validating user-supplied URLs and fetching them without
// letting the server be used to reach internal/private network addresses (SSRF).

const dns = require('node:dns').promises;
const net = require('node:net');

const MAX_REDIRECTS = 5;

// Parse and validate a user-supplied URL. Returns a URL object or throws.
function parsePublicHttpUrl(input) {
  if (typeof input !== 'string' || input.length > 2048) {
    throw new UserError('A valid http(s) URL is required');
  }
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw new UserError('A valid http(s) URL is required');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UserError('Only http and https URLs are supported');
  }
  if (url.username || url.password) {
    throw new UserError('URLs with credentials are not supported');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new UserError('Local and internal addresses are not allowed');
  }
  if (net.isIP(host) && isPrivateAddress(host)) {
    throw new UserError('Local and internal addresses are not allowed');
  }
  return url;
}

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 ||                          // "this" network
      a === 10 ||                         // private
      a === 127 ||                        // loopback
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) ||         // link-local / cloud metadata
      (a === 172 && b >= 16 && b <= 31) || // private
      (a === 192 && b === 168) ||         // private
      (a === 198 && (b === 18 || b === 19)) || // benchmarking
      a >= 224                            // multicast / reserved
    );
  }
  if (net.isIPv6(ip)) {
    const v6 = ip.toLowerCase();
    if (v6 === '::' || v6 === '::1') return true;
    // IPv4-mapped addresses, in dotted (::ffff:127.0.0.1) or hex (::ffff:7f00:1) form
    const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    const mappedHex = v6.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      return isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return (
      v6.startsWith('::') ||                       // other reserved / IPv4-compatible forms
      v6.startsWith('64:ff9b:') ||                 // NAT64 (can reach IPv4 internals)
      v6.startsWith('fc') || v6.startsWith('fd') || // unique local
      /^fe[89ab]/.test(v6) ||                      // link-local
      v6.startsWith('ff')                          // multicast
    );
  }
  return true; // not an IP we understand: treat as unsafe
}

async function assertPublicHost(url) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(host)
    ? [{ address: host }]
    : await dns.lookup(host, { all: true }).catch(() => {
        throw new UserError(`Could not resolve host "${host}"`);
      });
  if (addresses.length === 0 || addresses.some(a => isPrivateAddress(a.address))) {
    throw new UserError('Local and internal addresses are not allowed');
  }
}

// Fetch a public URL as text, re-checking every redirect hop, with a timeout
// and a cap on how many bytes are read.
async function fetchPublicText(input, { maxBytes = 1024 * 1024, timeoutMs = 10000, headers = {} } = {}) {
  let url = parsePublicHttpUrl(input);
  const signal = AbortSignal.timeout(timeoutMs);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicHost(url);
    const response = await fetch(url, { redirect: 'manual', signal, headers });

    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      await response.body?.cancel();
      url = parsePublicHttpUrl(new URL(response.headers.get('location'), url).href);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new UserError(`Failed to fetch page (HTTP ${response.status})`);
    }

    const declared = Number(response.headers.get('content-length'));
    if (declared > maxBytes) {
      await response.body?.cancel();
      throw new UserError(`Page too large (max ${Math.round(maxBytes / 1024)} KB)`);
    }

    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new UserError(`Page too large (max ${Math.round(maxBytes / 1024)} KB)`);
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  throw new UserError('Too many redirects');
}

// An error whose message is safe to show to the client (HTTP 400).
class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
    this.status = 400;
  }
}

module.exports = { parsePublicHttpUrl, isPrivateAddress, fetchPublicText, UserError };
