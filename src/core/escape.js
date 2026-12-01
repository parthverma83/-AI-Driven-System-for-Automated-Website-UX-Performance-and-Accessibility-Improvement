/* =========================================
   core/escape.js
   Escapes untrusted text before it is placed
   inside an HTML template string. Safe for both
   element content and quoted attribute values.
   ========================================= */

const ENTITIES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ENTITIES[ch]);
}
