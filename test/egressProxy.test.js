const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const { createEgressProxy } = require('../lib/egressProxy');

// Send a CONNECT through the proxy and return the status line.
function connectVia(proxyPort, target) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(proxyPort, '127.0.0.1', () => {
      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
    });
    socket.once('data', chunk => {
      resolve(chunk.toString().split('\r\n')[0]);
      socket.destroy();
    });
    socket.on('error', reject);
  });
}

// Plain-HTTP proxy request; returns { status, body }.
function getVia(proxyPort, url) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: proxyPort, method: 'GET', path: url }, res => {
      let body = '';
      res.on('data', d => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('blocks loopback, private and metadata addresses', async () => {
  const blocked = [];
  const proxy = createEgressProxy({ onBlocked: host => blocked.push(host) });
  const port = await proxy.listen();
  try {
    assert.equal(await connectVia(port, '127.0.0.1:443'), 'HTTP/1.1 403 Forbidden');
    assert.equal(await connectVia(port, 'localhost:8000'), 'HTTP/1.1 403 Forbidden');
    assert.equal(await connectVia(port, '[::1]:443'), 'HTTP/1.1 403 Forbidden');
    assert.equal((await getVia(port, 'http://169.254.169.254/latest/meta-data/')).status, 403);
    assert.equal((await getVia(port, 'http://10.0.0.5/')).status, 403);
    assert.equal(blocked.length, 5);
  } finally {
    await proxy.close();
  }
});

test('forwards allowed traffic (HTTP and CONNECT tunnels)', async () => {
  // A local "website"; the injected lookup treats its hostname as allowed.
  const site = http.createServer((req, res) => res.end(`hello ${req.headers.host}${req.url}`));
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const sitePort = site.address().port;
  const proxy = createEgressProxy({ lookup: (host, opts, cb) => cb(null, '127.0.0.1', 4) });
  const port = await proxy.listen();
  try {
    const res = await getVia(port, `http://public.example:${sitePort}/page?x=1`);
    assert.equal(res.status, 200);
    assert.equal(res.body, `hello public.example:${sitePort}/page?x=1`);

    assert.equal(await connectVia(port, `public.example:${sitePort}`), 'HTTP/1.1 200 Connection Established');
  } finally {
    await proxy.close();
    await new Promise(r => site.close(r));
  }
});
