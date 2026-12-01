// A small forward proxy that the Lighthouse browser is forced to use.
// Every connection the browser makes (the audited page, its redirects, and
// all of its subresources) goes through here, and each destination is
// resolved with safeLookup, so a page cannot make the server's browser reach
// localhost, private networks or cloud metadata addresses.
//
// Listens on 127.0.0.1 only. Supports CONNECT (HTTPS, WSS) and plain HTTP.

const http = require('node:http');
const net = require('node:net');
const { safeLookup, isPrivateAddress } = require('./urlSafety');

const CONNECT_TIMEOUT_MS = 15000;

function createEgressProxy({ lookup = safeLookup, onBlocked = () => {} } = {}) {
  // Resolve host:port to a public address, or reject.
  const resolve = host =>
    new Promise((ok, fail) => {
      const bare = host.replace(/^\[|\]$/g, '');
      if (net.isIP(bare)) {
        if (lookup === safeLookup && isPrivateAddress(bare)) return fail(new Error('blocked address'));
        return ok(bare);
      }
      lookup(bare, {}, (err, address) => (err ? fail(err) : ok(address)));
    });

  const server = http.createServer(async (req, res) => {
    // Plain HTTP proxy request: the request line carries an absolute URL.
    let target;
    try {
      target = new URL(req.url);
      if (target.protocol !== 'http:') throw new Error('unsupported protocol');
    } catch {
      res.writeHead(400).end('Bad proxy request');
      return;
    }

    let address;
    try {
      address = await resolve(target.hostname);
    } catch (err) {
      onBlocked(target.host, err);
      res.writeHead(403).end('Blocked by egress proxy');
      return;
    }

    const headers = { ...req.headers, host: target.host };
    delete headers['proxy-connection'];
    delete headers['proxy-authorization'];

    const upstream = http.request(
      {
        host: address,
        port: target.port || 80,
        method: req.method,
        path: target.pathname + target.search,
        headers,
        timeout: CONNECT_TIMEOUT_MS,
      },
      upstreamRes => {
        res.writeHead(upstreamRes.statusCode, upstreamRes.rawHeaders);
        upstreamRes.pipe(res);
      }
    );
    upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });

  // HTTPS / WebSocket tunnels
  server.on('connect', async (req, clientSocket, head) => {
    clientSocket.on('error', () => {});
    const match = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(req.url || '');
    if (!match) {
      clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    const [, host, port] = match;

    let address;
    try {
      address = await resolve(host);
    } catch (err) {
      onBlocked(req.url, err);
      clientSocket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }

    const upstream = net.connect({ host: address, port: Number(port), timeout: CONNECT_TIMEOUT_MS }, () => {
      upstream.setTimeout(0);
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head?.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    upstream.on('timeout', () => upstream.destroy());
    upstream.on('error', () => clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'));
    clientSocket.on('close', () => upstream.destroy());
  });

  return {
    // Resolves with the port the proxy is listening on.
    listen: () =>
      new Promise((ok, fail) => {
        server.once('error', fail);
        server.listen(0, '127.0.0.1', () => ok(server.address().port));
      }),
    close: () =>
      new Promise(ok => {
        server.close(() => ok());
        server.closeAllConnections();
      }),
  };
}

module.exports = { createEgressProxy };
