// Helpers for validating user-supplied URLs and fetching them without
// letting the server be used to reach internal/private network addresses (SSRF).

const dns = require('node:dns').promises;
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const zlib = require('node:zlib');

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

// DNS lookup used for the actual connection. Checking the resolved address
// here (rather than in a separate lookup beforehand) means a hostname cannot
// resolve to a public IP for the check and a private one for the connection
// (DNS rebinding).
function safeLookup(hostname, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  dns.lookup(hostname, { ...options, all: true }).then(
    addresses => {
      if (addresses.length === 0 || addresses.some(a => isPrivateAddress(a.address))) {
        return callback(new UserError('Local and internal addresses are not allowed'));
      }
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    },
    () => callback(new UserError(`Could not resolve host "${hostname}"`))
  );
}

function tooLarge(maxBytes) {
  return new UserError(`Page too large (max ${Math.round(maxBytes / 1024)} KB)`);
}

// One HTTP(S) request through safeLookup. Resolves with
// { status, location } for redirects or { status, body } otherwise.
function requestOnce(url, { maxBytes, headers, deadline }) {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(timeoutError());

    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(url, {
      method: 'GET',
      lookup: safeLookup,
      headers: { 'Accept-Encoding': 'gzip, deflate, br', ...headers },
    });
    const timer = setTimeout(() => req.destroy(timeoutError()), remaining);
    const fail = err => {
      clearTimeout(timer);
      req.destroy();
      reject(err);
    };

    req.on('error', fail);
    req.on('response', res => {
      const { statusCode: status, headers: resHeaders } = res;

      if (status >= 300 && status < 400 && resHeaders.location) {
        res.resume();
        clearTimeout(timer);
        return resolve({ status, location: resHeaders.location });
      }
      if (status < 200 || status >= 300) {
        res.resume();
        return fail(new UserError(`Failed to fetch page (HTTP ${status})`));
      }
      if (Number(resHeaders['content-length']) > maxBytes && !resHeaders['content-encoding']) {
        return fail(tooLarge(maxBytes));
      }

      const encoding = String(resHeaders['content-encoding'] || '').toLowerCase();
      let stream = res;
      if (encoding === 'gzip' || encoding === 'x-gzip') stream = res.pipe(zlib.createGunzip());
      else if (encoding === 'deflate') stream = res.pipe(zlib.createInflate());
      else if (encoding === 'br') stream = res.pipe(zlib.createBrotliDecompress());

      // The cap applies to the decompressed size, so compressed "bombs" are stopped too.
      const chunks = [];
      let total = 0;
      stream.on('data', chunk => {
        total += chunk.length;
        if (total > maxBytes) {
          stream.destroy();
          return fail(tooLarge(maxBytes));
        }
        chunks.push(chunk);
      });
      stream.on('error', () => fail(new UserError('Failed to read page content')));
      stream.on('end', () => {
        clearTimeout(timer);
        const buf = Buffer.concat(chunks);
        resolve({ status, body: buf.toString('utf8'), bytes: buf.length, contentType: String(resHeaders['content-type'] || '') });
      });
    });
    req.end();
  });
}

function timeoutError() {
  const err = new Error('Timed out fetching the page');
  err.name = 'TimeoutError';
  return err;
}

// Fetch a public URL as text. Every redirect hop is re-validated, every
// connection goes through safeLookup, and there is an overall timeout and a
// cap on how many (decompressed) bytes are read.
async function fetchPublicPage(input, { maxBytes = 1024 * 1024, timeoutMs = 10000, headers = {} } = {}) {
  let url = parsePublicHttpUrl(input);
  const deadline = Date.now() + timeoutMs;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const result = await requestOnce(url, { maxBytes, headers, deadline });
    if (result.location === undefined) {
      return { html: result.body, finalUrl: url.href, bytes: result.bytes, contentType: result.contentType };
    }
    url = parsePublicHttpUrl(new URL(result.location, url).href);
  }
  throw new UserError('Too many redirects');
}

async function fetchPublicText(input, options) {
  return (await fetchPublicPage(input, options)).html;
}

// Resolve a hostname and throw unless every address is public. Used before
// handing a URL to a browser (local Lighthouse), which does its own lookups.
function assertPublicHostname(hostname) {
  const host = hostname.replace(/^[|]$/g, '');
  if (net.isIP(host)) {
    return isPrivateAddress(host)
      ? Promise.reject(new UserError('Local and internal addresses are not allowed'))
      : Promise.resolve();
  }
  return new Promise((resolve, reject) => safeLookup(host, { all: true }, err => (err ? reject(err) : resolve())));
}

// An error whose message is safe to show to the client (HTTP 400).
class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
    this.status = 400;
  }
}

module.exports = {
  parsePublicHttpUrl,
  isPrivateAddress,
  safeLookup,
  assertPublicHostname,
  fetchPublicPage,
  fetchPublicText,
  UserError,
};
