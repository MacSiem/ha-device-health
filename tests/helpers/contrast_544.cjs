'use strict';
// 5.4.4: readable text colours (see the contrast test). Each CSS spot is checked, then
// turned back into the older rule, so everything else is still compared with the golden file.
const SPOTS = [
  ["  --bento-info-border: rgba(6, 182, 212, 0.25);\n  /* Text needs 4.5:1 on the light tints; the fills and borders keep the bright colours. */\n  --primary-text: #1d4ed8;\n  --success-text: #047857;\n  --warning-text: #92400e;\n  --error-text: #b91c1c;",
    "  --bento-info-border: rgba(6, 182, 212, 0.25);"],
  ["    --bento-info-border:    rgba(34, 211, 238, 0.30);\n    --primary-text: var(--bento-primary);\n    --success-text: var(--bento-success);\n    --warning-text: var(--bento-warning);\n    --error-text: var(--bento-error);",
    "    --bento-info-border:    rgba(34, 211, 238, 0.30);"],
  ["        color: var(--primary-text) !important;\n",
    "        color: var(--pc) !important;\n"],
  ["      button.active {\n        background: var(--bento-primary-hover);\n        color: white;\n        border-color: var(--bento-primary-hover);",
    "      button.active {\n        background: var(--pc);\n        color: white;\n        border-color: var(--pc);"],
  ["      .device-table th:hover {\n        background: var(--dc);\n        color: var(--tc);\n",
    "      .device-table th:hover {\n        background: var(--dc);\n"],
  ["      :host(:not(.bento-dark)) .ht-result-state--success { color: #1e6b35; }\n      :host(:not(.bento-dark)) .ht-result-state--unconfirmed { color: #9a4900; }\n      :host(:not(.bento-dark)) .ht-result-state--partial { color: #895b00; }\n",
    "      :host(:not(.bento-dark)) .ht-result-state--partial { color: #895b00; }\n"],
  ["      .automation-dialog-actions .primary {\n        background: var(--bento-primary-hover);\n        border-color: var(--bento-primary-hover);",
    "      .automation-dialog-actions .primary {\n        background: var(--pc);\n        border-color: var(--pc);"],
  ["      .pagination-btn:hover:not(:disabled) {\n        background: var(--bento-primary-hover);\n        color: white;\n        border-color: var(--bento-primary-hover);",
    "      .pagination-btn:hover:not(:disabled) {\n        background: var(--pc);\n        color: white;\n        border-color: var(--pc);"],
  ["letter-spacing: -0.02em;  background: linear-gradient(135deg, #4f46e5, #be185d);  -webkit-background-clip: text; background-clip: text; color: transparent;  display: flex;",
    "letter-spacing: -0.02em;  background: linear-gradient(135deg, #6366f1, #ec4899);  -webkit-background-clip: text; background-clip: text; color: transparent;  display: flex;"],
  // Names without spaces break instead of widening the page.
  ["\n      /* A name without spaces breaks instead of widening the page. */\n      .network-item, .alert-history-item, .area-breakdown, .area-breakdown > div { min-width: 0; overflow-wrap: anywhere; }\n      :host .area-control select { flex: 0 1 auto; }", ""],
  // Space between the buttons of the access settings and below the battery counts.
  [" .access-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }\n.battery-distribution { margin-bottom:14px; }", ""],
  // The YAML preview has a height of its own; the 44 px rule for touch targets won over its min-height.
  ["        height: clamp(180px, 40vh, 320px);\n        resize: vertical;", "        min-height: 320px;\n        resize: vertical;"]
];
function contrastBack(html, name) {
  for (const [now, before] of SPOTS) {
    if (html.split(now).length !== 2) throw new Error(`${name}: one contrast rule expected: ${now}`);
    html = html.replace(now, () => before);
  }
  html = html.replaceAll('<div class="network-item" style="', '<div style="').replaceAll('<div class="alert-history-item" style="', '<div style="')
    .replaceAll('align-items:center;gap:8px;margin-bottom:4px;', 'align-items:center;margin-bottom:4px;')
    .replaceAll('font-weight:600;color:var(--tc);min-width:0;', 'font-weight:600;color:var(--tc);').replaceAll('font-weight:500;white-space:nowrap;">', 'font-weight:500;">');
  // 5.4.4 texts: the threshold count and the label of the button that hides the support link.
  html = html.replace(/<div>(?:Na poziomie progu lub poniżej|(At or below threshold)) \(([^()<]*)\): /g, (match, english, value) => `<div>${english || 'Poniżej lub równo progowi'} ${value}: `)
    .replace('Ukryj link do wsparcia', 'Ukryj link wsparcia');
  return html
    .replace(/(class="battery-percent" style="color: |<span style="font-size:12px;color:)var\(--(success|primary|warning|error)-text\)/g, (match, start, kind) =>
      start + { success: '#10B981', primary: '#3B82F6', warning: '#F59E0B', error: '#EF4444' }[kind]);
}

module.exports = { contrastBack };
