// Generates a lightweight, patch-style set of improvements for an HTML document.
// Edits are made tag-by-tag so the rest of the document is left byte-for-byte
// intact, which keeps the diff shown in the UI small and readable.

const JS_SCRIPT_TYPES = new Set([
  '',
  'text/javascript',
  'application/javascript',
  'module',
]);

function getAttr(attrs, name) {
  const match = attrs.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? '';
}

function hasAttr(attrs, name) {
  return new RegExp(`\\s${name}(?=[\\s=/>]|$)`, 'i').test(attrs);
}

// Insert attribute text before the closing `>` / `/>` of a start tag.
function addAttrToTag(tag, attrText) {
  return tag.replace(/\s*(\/?)>$/, (m, slash) => ` ${attrText}${slash ? ' /' : ''}>`);
}

function applyPatchImprovements(html) {
  if (!html || typeof html !== 'string') {
    return { original: '', improved: '', improvements: [], count: 0 };
  }

  let improved = html;
  const improvements = new Set();

  // 1) lang attribute on <html>
  improved = improved.replace(/<html(\s[^>]*)?>/i, (tag, attrs = '') => {
    if (hasAttr(attrs, 'lang')) return tag;
    improvements.add('Add language attribute to <html> for accessibility');
    return addAttrToTag(tag, 'lang="en"');
  });

  // 2) charset, viewport and <title> inside <head>, inserted in that order
  const headMatch = improved.match(/<head(\s[^>]*)?>/i);
  if (headMatch) {
    const inserts = [];
    if (!/<meta\s[^>]*charset\s*=/i.test(improved)) {
      improvements.add('Add <meta charset="UTF-8"> for consistent encoding');
      inserts.push('<meta charset="UTF-8" />');
    }
    if (!/<meta\s[^>]*name\s*=\s*["']?viewport/i.test(improved)) {
      improvements.add('Add responsive viewport meta tag for mobile');
      inserts.push('<meta name="viewport" content="width=device-width, initial-scale=1.0" />');
    }
    if (!/<title(\s[^>]*)?>[\s\S]*?<\/title>/i.test(improved)) {
      improvements.add('Add <title> for SEO and accessibility');
      inserts.push('<title>Document</title>');
    }
    if (inserts.length) {
      const headTag = headMatch[0];
      const at = headMatch.index + headTag.length;
      improved = improved.slice(0, at) + inserts.map(t => `\n  ${t}`).join('') + improved.slice(at);
    }
  }

  // 3) alt text and lazy loading on <img>
  improved = improved.replace(/<img(\s[^>]*)?>/gi, (tag, attrs = '') => {
    let out = tag;
    if (!hasAttr(attrs, 'alt')) {
      improvements.add('Add alt text to images for accessibility');
      out = addAttrToTag(out, 'alt="Description"');
    }
    if (!hasAttr(attrs, 'loading')) {
      improvements.add('Add loading="lazy" to image tags for performance');
      out = out.replace(/^<img/i, '<img loading="lazy"');
    }
    return out;
  });

  // 4) defer on external classic scripts. `defer` has no effect on inline
  //    scripts, and module scripts are already deferred.
  improved = improved.replace(/<script(\s[^>]*)?>/gi, (tag, attrs = '') => {
    const src = getAttr(attrs, 'src');
    const type = (getAttr(attrs, 'type') || '').trim().toLowerCase();
    if (!src) return tag;
    if (type === 'module' || !JS_SCRIPT_TYPES.has(type)) return tag;
    if (hasAttr(attrs, 'defer') || hasAttr(attrs, 'async')) return tag;
    improvements.add('Add defer to <script> tags for better load performance');
    return addAttrToTag(tag, 'defer');
  });

  const list = [...improvements];
  return { original: html, improved, improvements: list, count: list.length };
}

module.exports = { applyPatchImprovements, getAttr, hasAttr };
