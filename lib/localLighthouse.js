// Runs Lighthouse locally in a headless Chrome/Edge, so audits work without a
// PageSpeed Insights API key. The result (lhr) has the same shape as
// PageSpeed's `lighthouseResult`, so the same extraction code handles both.
//
// Only one audit runs at a time: each one starts a browser and its
// performance numbers are skewed if several run in parallel.

const { createEgressProxy } = require('./egressProxy');

const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];
const MAX_QUEUED = 3;
const DEFAULT_TIMEOUT_MS = 90 * 1000;

// All browser traffic goes through the egress proxy, which refuses private
// and internal addresses (started once, on first use).
let proxyPortPromise = null;
function getProxyPort() {
  if (!proxyPortPromise) {
    const proxy = createEgressProxy({
      onBlocked: (host, err) => console.warn(`🛑 Lighthouse browser blocked from ${host} (${err.message})`),
    });
    proxyPortPromise = proxy.listen().catch(err => {
      proxyPortPromise = null;
      throw err;
    });
  }
  return proxyPortPromise;
}

let queue = Promise.resolve();
let queued = 0;

class LighthouseUnavailableError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'LighthouseUnavailableError';
    this.cause = cause;
  }
}

async function loadModules() {
  try {
    const [{ default: lighthouse }, chromeLauncher, { default: desktopConfig }] = await Promise.all([
      import('lighthouse'),
      import('chrome-launcher'),
      import('lighthouse/core/config/desktop-config.js'),
    ]);
    return { lighthouse, chromeLauncher, desktopConfig };
  } catch (err) {
    throw new LighthouseUnavailableError('Lighthouse is not installed', err);
  }
}

async function runOnce(url, strategy, timeoutMs) {
  const { lighthouse, chromeLauncher, desktopConfig } = await loadModules();

  const chromeFlags = ['--headless=new', '--no-first-run', '--disable-gpu', '--disable-dev-shm-usage'];
  // Containers usually lack the kernel features Chrome's sandbox needs.
  if (process.env.LIGHTHOUSE_NO_SANDBOX === '1') chromeFlags.push('--no-sandbox');

  // Force every request through the egress proxy. "<-loopback>" removes
  // Chrome's built-in bypass for localhost, so that is proxied (and blocked)
  // too; WebRTC is kept from sending UDP around the proxy.
  const proxyPort = await getProxyPort();
  chromeFlags.push(
    `--proxy-server=http://127.0.0.1:${proxyPort}`,
    '--proxy-bypass-list=<-loopback>',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'
  );

  let chrome;
  try {
    // chrome-launcher finds Chrome or Edge itself; CHROME_PATH overrides it.
    chrome = await chromeLauncher.launch({ chromeFlags, logLevel: 'silent' });
  } catch (err) {
    throw new LighthouseUnavailableError('No Chrome or Edge browser found to run Lighthouse', err);
  }

  let timer;
  try {
    const run = lighthouse(
      url,
      { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: CATEGORIES },
      strategy === 'desktop' ? desktopConfig : undefined
    );
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error('Local Lighthouse audit timed out');
        err.name = 'TimeoutError';
        reject(err);
      }, timeoutMs);
    });

    const result = await Promise.race([run, timeout]);
    const lhr = result?.lhr;
    if (!lhr) throw new Error('Lighthouse returned no result');

    // e.g. the page could not be loaded at all (DNS failure, HTTP error page)
    if (lhr.runtimeError) {
      const err = new Error(`Lighthouse could not load the page: ${lhr.runtimeError.message || lhr.runtimeError.code}`);
      err.code = lhr.runtimeError.code;
      throw err;
    }
    return lhr;
  } finally {
    clearTimeout(timer);
    try {
      await chrome.kill();
    } catch {
      // Windows sometimes fails to remove the temp profile; harmless.
    }
  }
}

// Queue an audit. Resolves with Lighthouse's lhr object.
function runLocalLighthouse(url, strategy = 'mobile', { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (queued >= MAX_QUEUED) {
    const err = new Error('The local audit queue is full. Please try again in a minute.');
    err.name = 'BusyError';
    return Promise.reject(err);
  }
  queued++;
  const job = queue.then(() => runOnce(url, strategy, timeoutMs));
  queue = job.catch(() => {}).finally(() => { queued--; });
  return job;
}

module.exports = { runLocalLighthouse, LighthouseUnavailableError };
