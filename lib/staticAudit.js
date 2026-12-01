// Quick audit based only on a page's HTML. Used when Lighthouse cannot run
// (no PageSpeed key and no local browser, or both failed).
//
// Accessibility, SEO and best-practice scores come from real checks of the
// markup. Performance cannot be measured without loading the page in a
// browser, so it is estimated from page structure (size, blocking scripts,
// image hints) and the UI labels it as such.

const { getAttr, hasAttr } = require('./htmlPatcher');

const NON_DESCRIPTIVE_LINK_TEXT = new Set([
  'click here', 'click', 'here', 'read more', 'more', 'learn more', 'link', 'this', 'go', 'start', 'right here',
]);
const DEPRECATED_TAGS = ['font', 'center', 'marquee', 'blink', 'frame', 'frameset', 'big', 'strike', 'tt'];

// Remove comments and the contents of script/style/template so their text
// cannot be mistaken for markup. The opening tags are kept for counting.
function stripNonMarkup(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|template|noscript)\b([^>]*)>[\s\S]*?<\/\1\s*>/gi, (m, tag, attrs) => `<${tag}${attrs}></${tag}>`);
}

const textOf = fragment =>
  fragment
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const tagsNamed = (html, name) => [...html.matchAll(new RegExp(`<${name}(\\s[^>]*)?\\/?>`, 'gi'))].map(m => m[1] || '');
const elementsNamed = (html, name) =>
  [...html.matchAll(new RegExp(`<${name}(\\s[^>]*)?>([\\s\\S]*?)<\\/${name}\\s*>`, 'gi'))].map(m => ({
    attrs: m[1] || '',
    inner: m[2] || '',
  }));

const hasOwnName = attrs =>
  ['aria-label', 'aria-labelledby', 'title'].some(a => (getAttr(attrs, a) || '').trim() !== '');

// Accessible name from content: visible text, or alt text of images inside.
const contentName = inner =>
  textOf(inner) !== '' ||
  tagsNamed(inner, 'img').some(a => (getAttr(a, 'alt') || '').trim() !== '') ||
  /<svg[\s\S]*?<title>[^<]*\S[^<]*<\/title>/i.test(inner);

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function staticAudit({ html, finalUrl, bytes, contentType = '' }) {
  if (typeof html !== 'string') throw new TypeError('html must be a string');
  const doc = stripNonMarkup(html);
  const head = (doc.match(/<head(?:\s[^>]*)?>([\s\S]*?)<\/head\s*>/i) || [])[1] || '';
  const isHttps = typeof finalUrl === 'string' && finalUrl.startsWith('https:');

  const checks = [];
  // weight = points deducted from the category when the check fails
  const check = (category, failed, weight, issue) => {
    checks.push({ category, passed: !failed, weight: failed ? weight : 0, issue });
  };

  // ── Accessibility ─────────────────────────────────
  const htmlAttrs = (doc.match(/<html(\s[^>]*)?>/i) || [])[1] || '';
  check('accessibility', !(getAttr(htmlAttrs, 'lang') || '').trim(), 10, 'Missing language attribute on <html>');

  const imgs = tagsNamed(doc, 'img');
  const imgsNoAlt = imgs.filter(a => !hasAttr(a, 'alt') && getAttr(a, 'role') !== 'presentation').length;
  check('accessibility', imgsNoAlt > 0, Math.min(25, 5 * imgsNoAlt),
    `Missing Image Alt Text (${plural(imgsNoAlt, 'image')})`);

  // Form controls: labelled by <label for>, by being wrapped in <label>, or by ARIA/title
  const labelFor = new Set(tagsNamed(doc, 'label').map(a => getAttr(a, 'for')).filter(Boolean));
  const outsideLabels = doc.replace(/<label\b[^>]*>[\s\S]*?<\/label\s*>/gi, '');
  const unlabeled = [
    ...tagsNamed(outsideLabels, 'input').filter(a => {
      const type = (getAttr(a, 'type') || 'text').toLowerCase();
      return !['hidden', 'submit', 'button', 'reset', 'image'].includes(type);
    }),
    ...tagsNamed(outsideLabels, 'select'),
    ...tagsNamed(outsideLabels, 'textarea'),
  ].filter(a => !hasOwnName(a) && !labelFor.has(getAttr(a, 'id'))).length;
  check('accessibility', unlabeled > 0, Math.min(20, 5 * unlabeled),
    `Form fields without labels (${plural(unlabeled, 'field')}; add <label> or ARIA labels)`);

  const unnamedButtons = elementsNamed(doc, 'button').filter(b => !hasOwnName(b.attrs) && !contentName(b.inner)).length;
  check('accessibility', unnamedButtons > 0, Math.min(15, 5 * unnamedButtons),
    `Buttons without accessible names (${plural(unnamedButtons, 'button')}; add text or ARIA labels)`);

  const links = elementsNamed(doc, 'a').filter(a => hasAttr(a.attrs, 'href'));
  const unnamedLinks = links.filter(a => !hasOwnName(a.attrs) && !contentName(a.inner)).length;
  check('accessibility', unnamedLinks > 0, Math.min(15, 3 * unnamedLinks),
    `Links without accessible text (${plural(unnamedLinks, 'link')}; add text or ARIA labels)`);

  const levels = [...doc.matchAll(/<h([1-6])(\s[^>]*)?>/gi)].map(m => Number(m[1]));
  const skips = levels.filter((lvl, i) => i > 0 && lvl > levels[i - 1] + 1).length;
  check('accessibility', skips > 0, 5, 'Heading levels skip (e.g. <h1> followed by <h3>)');

  const viewportAttrs = tagsNamed(head, 'meta').find(a => (getAttr(a, 'name') || '').toLowerCase() === 'viewport');
  const viewportContent = (viewportAttrs && getAttr(viewportAttrs, 'content') || '').toLowerCase().replace(/\s/g, '');
  const maxScale = Number((viewportContent.match(/maximum-scale=([\d.]+)/) || [])[1]);
  const zoomDisabled = /user-scalable=(no|0)/.test(viewportContent) || (maxScale > 0 && maxScale < 2);
  check('accessibility', zoomDisabled, 10, 'Viewport disables zooming (user-scalable=no or low maximum-scale)');

  // ── SEO ───────────────────────────────────────────
  const titleRe = /<title(?:\s[^>]*)?>([\s\S]*?)<\/title\s*>/i;
  const title = textOf((head.match(titleRe) || doc.match(titleRe) || [])[1] || '');
  check('seo', title === '', 20, 'Missing <title>');

  const metas = tagsNamed(head, 'meta');
  const metaNamed = name => metas.find(a => (getAttr(a, 'name') || '').toLowerCase() === name);
  const description = (metaNamed('description') && getAttr(metaNamed('description'), 'content') || '').trim();
  check('seo', description === '', 15, 'Missing meta description');
  check('seo', !viewportAttrs, 15, 'Missing Viewport Meta Tag');
  const robots = (metaNamed('robots') && getAttr(metaNamed('robots'), 'content') || '').toLowerCase();
  check('seo', robots.includes('noindex'), 30, 'Page is blocked from search indexing (robots noindex)');

  const vagueLinks = links.filter(a => NON_DESCRIPTIVE_LINK_TEXT.has(textOf(a.inner).toLowerCase())).length;
  check('seo', vagueLinks > 0, 5, `Links with non-descriptive text like "click here" (${plural(vagueLinks, 'link')})`);

  // ── Best practices ────────────────────────────────
  check('bestPractices', !isHttps, 25, 'Not Using HTTPS');
  check('bestPractices', !/^\s*<!doctype html/i.test(html.replace(/^﻿/, '').replace(/^\s*<!--[\s\S]*?-->/g, '')),
    10, 'Missing <!DOCTYPE html> (page renders in quirks mode)');
  // A charset in the Content-Type response header counts too.
  check('bestPractices',
    !/charset=/i.test(contentType) && !metas.some(a => hasAttr(a, 'charset') || /charset=/i.test(getAttr(a, 'content') || '')),
    10, 'Missing charset declaration');

  const insecureRefs = isHttps
    ? [
        ...['script', 'img', 'iframe', 'source', 'video', 'audio'].flatMap(t => tagsNamed(doc, t).map(a => getAttr(a, 'src'))),
        ...tagsNamed(doc, 'link').filter(a => /stylesheet/i.test(getAttr(a, 'rel') || '')).map(a => getAttr(a, 'href')),
      ].filter(src => /^http:\/\//i.test(src || '')).length
    : 0;
  check('bestPractices', insecureRefs > 0, 15, `Mixed content: ${plural(insecureRefs, 'resource')} loaded over http://`);

  const deprecated = DEPRECATED_TAGS.filter(t => new RegExp(`<${t}[\\s>/]`, 'i').test(doc));
  check('bestPractices', deprecated.length > 0, 5, `Deprecated HTML elements: ${deprecated.map(t => `<${t}>`).join(', ')}`);

  // ── Performance (estimated from structure) ────────
  const size = Number.isFinite(bytes) ? bytes : Buffer.byteLength(html);
  const sizeKb = Math.round(size / 1024);
  const sizePenalty = size > 1024 * 1024 ? 20 : size > 500 * 1024 ? 12 : size > 250 * 1024 ? 6 : 0;
  check('performance', sizePenalty > 0, sizePenalty, `Large HTML document (${sizeKb} KB)`);

  const blocking = tagsNamed(head, 'script').filter(a => {
    const type = (getAttr(a, 'type') || '').toLowerCase();
    return hasAttr(a, 'src') && !hasAttr(a, 'async') && !hasAttr(a, 'defer') && type !== 'module';
  }).length;
  check('performance', blocking > 0, Math.min(30, 8 * blocking),
    `Blocking scripts in <head> delay rendering (${plural(blocking, 'script')} without defer/async)`);

  const stylesheets = tagsNamed(doc, 'link').filter(a => /stylesheet/i.test(getAttr(a, 'rel') || '')).length;
  check('performance', stylesheets > 5, stylesheets > 10 ? 10 : 5, `Many stylesheets (${stylesheets}); consider bundling`);

  const externalScripts = tagsNamed(doc, 'script').filter(a => hasAttr(a, 'src')).length;
  check('performance', externalScripts > 15, externalScripts > 30 ? 20 : 10, `Many external scripts (${externalScripts})`);

  const noDims = imgs.filter(a => !hasAttr(a, 'width') || !hasAttr(a, 'height')).length;
  check('performance', noDims > 0, Math.min(15, 3 * noDims),
    `Layout Shift risk: ${plural(noDims, 'image')} without width/height`);

  const notLazy = imgs.slice(3).filter(a => (getAttr(a, 'loading') || '').toLowerCase() !== 'lazy').length;
  check('performance', notLazy > 2, 8, `Offscreen images not lazy-loaded (${plural(notLazy, 'image')})`);

  // ── Scores ────────────────────────────────────────
  const score = category =>
    Math.max(0, 100 - checks.filter(c => c.category === category).reduce((sum, c) => sum + c.weight, 0));

  const metrics = {
    performance: score('performance'),
    accessibility: score('accessibility'),
    seo: score('seo'),
    bestPractices: score('bestPractices'),
    overall: 0,
  };

  const failed = checks.filter(c => !c.passed).sort((a, b) => b.weight - a.weight);
  return {
    metrics,
    issues: failed.map(c => c.issue),
    checks: { total: checks.length, failed: failed.length },
  };
}

module.exports = { staticAudit };
