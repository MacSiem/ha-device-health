/* HA Tools split — ha-device-health v5.4.4 (2026-12-24) — single-tool standalone repo */
(function() {
'use strict';

// HA Tools v3: vendored inside each consumer's own closure, never a window API.
function createUiV3({ language = 'en' } = {}) {
  const pl = String(language).startsWith('pl');
  const states = {
    success: ['Success', 'Sukces', '✓'],
    partial: ['Partial', 'Częściowo', '½'],
    unconfirmed: ['Unconfirmed', 'Niepotwierdzony', '?'],
    error: ['Error', 'Błąd', '✕'],
    not_checked: ['Not checked', 'Nie sprawdzono', '–'],
    no_data: ['No data', 'Brak danych', '∅'],
  };
  const status = (value) => {
    const code = typeof value === 'string' && Object.hasOwn(states, value) ? value : 'not_checked';
    const row = states[code];
    return { code, label: row[pl ? 1 : 0], icon: row[2], countsAsSuccess: code === 'success' };
  };
  const statusHtml = (value) => {
    const result = status(value);
    return `<span class="ht-result-state ht-result-state--${result.code}" data-result-state="${result.code}"><span aria-hidden="true">${result.icon}</span> ${result.label}</span>`;
  };
  const css = `
.ht-result-state { display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border:1px solid currentColor;border-radius:6px;font-size:12px;line-height:1.4;white-space:normal; }
.ht-result-state--success { color:#237b3d;background:rgba(35,123,61,.10); }
.ht-result-state--partial { color:#966400;background:rgba(150,100,0,.10); }
.ht-result-state--unconfirmed { color:#ad5200;background:rgba(173,82,0,.10); }
.ht-result-state--error { color:#c32b2b;background:rgba(195,43,43,.10); }
.ht-result-state--not_checked,.ht-result-state--no_data { color:var(--secondary-text-color,#666);background:transparent; }
.ht-result-state--no_data { border-style:dashed; }
:host(.bento-dark) .ht-result-state--success { color:#81cf99; }
:host(.bento-dark) .ht-result-state--partial { color:#efd080; }
:host(.bento-dark) .ht-result-state--unconfirmed { color:#ffb97b; }
:host(.bento-dark) .ht-result-state--error { color:#ff9999; }
`;
  return { status, statusHtml, css };
}


// Component-local XSS protection: never reads from or publishes a global helper.
const _esc = (s) => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');

// Cards on one HA connection share capability reads and a single refresh timer.
const _accessConnections = new WeakMap();

// Component-local persistence retains this card's existing localStorage keys.
const haToolsPersistence = { _cache: {}, _hass: null, setHass(h) { this._hass = h; }, async save(k, d) { try { localStorage.setItem('ha-device-health-' + k, JSON.stringify(d)); } catch(e) { console.debug('[ha-device-health] caught:', e); } }, async load(k) { try { const r = localStorage.getItem('ha-device-health-' + k); return r ? JSON.parse(r) : null; } catch(e) { return null; } }, loadSync(k) { try { const r = localStorage.getItem('ha-device-health-' + k); return r ? JSON.parse(r) : null; } catch(e) { return null; } } };

/* ===== HA Tools split — inline shared infrastructure ===== */
// Bento Design System CSS (inline copy — keeps tool standalone)
const HA_DEVICE_HEALTH_BENTO_CSS = `
/* ═══════════════════════════════════════════════
   HA Tools — Bento Design System v2.0 (Premium)
   ═══════════════════════════════════════════════ */

/* keyboard a11y */
:focus-visible { outline: 2px solid var(--bento-primary, #6366f1); outline-offset: 2px; border-radius: 3px; }

:host {
  /* Brand palette — diamond top, gradient-friendly */
  --bento-primary: #6366f1;
  --bento-primary-2: #8b5cf6;
  --bento-primary-3: #ec4899;
  --bento-primary-hover: #4f46e5;
  --bento-primary-light: rgba(99, 102, 241, 0.08);
  --bento-primary-glow: rgba(99, 102, 241, 0.35);
  --bento-success: #10B981;
  --bento-success-light: rgba(16, 185, 129, 0.10);
  --bento-success-border: rgba(16, 185, 129, 0.25);
  --bento-error: #EF4444;
  --bento-error-light: rgba(239, 68, 68, 0.10);
  --bento-error-border: rgba(239, 68, 68, 0.25);
  --bento-warning: #F59E0B;
  --bento-warning-light: rgba(245, 158, 11, 0.10);
  --bento-warning-border: rgba(245, 158, 11, 0.25);
  --bento-info: #06b6d4;
  --bento-info-light: rgba(6, 182, 212, 0.10);
  --bento-info-border: rgba(6, 182, 212, 0.25);
  /* Text needs 4.5:1 on the light tints; the fills and borders keep the bright colours. */
  --primary-text: #1d4ed8;
  --success-text: #047857;
  --warning-text: #92400e;
  --error-text: #b91c1c;

  /* Theme */
  --bento-bg:     var(--primary-background-color, #fafaf9);
  --bento-bg-2:   var(--card-background-color, #f5f5f4);
  --bento-card:   var(--card-background-color, #ffffff);
  --bento-glass:  rgba(255, 255, 255, 0.7);
  --bento-border: var(--divider-color, #e7e5e4);
  --bento-border-strong: rgba(0, 0, 0, 0.08);
  --bento-text:           var(--primary-text-color,   #0c0a09);
  --bento-text-secondary: var(--secondary-text-color, #57534e);
  --bento-text-muted:     var(--disabled-text-color,  #a8a29e);

  /* Radii */
  --bento-radius-xs: 8px;
  --bento-radius-sm: 12px;
  --bento-radius-md: 18px;
  --bento-radius-lg: 24px;
  --bento-radius-pill: 999px;

  /* Shadows — modern, layered */
  --bento-shadow-sm: 0 1px 2px rgba(0,0,0,0.04), 0 1px 3px rgba(0,0,0,0.02);
  --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.05), 0 2px 6px rgba(0,0,0,0.03);
  --bento-shadow-lg: 0 24px 48px -12px rgba(0,0,0,0.10), 0 12px 24px -8px rgba(0,0,0,0.05);
  --bento-shadow-glow: 0 0 0 1px rgba(99,102,241,0.15), 0 8px 32px -8px rgba(99,102,241,0.25);

  /* Gradients */
  --bento-grad-primary: linear-gradient(135deg, #6366f1, #8b5cf6);
  --bento-grad-rainbow: linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #ec4899 100%);
  --bento-grad-success: linear-gradient(135deg, #10b981, #34d399);
  --bento-grad-error:   linear-gradient(135deg, #ef4444, #f87171);
  --bento-grad-warning: linear-gradient(135deg, #f59e0b, #fbbf24);

  /* Motion */
  --bento-trans-fast: 0.15s cubic-bezier(0.4, 0, 0.2, 1);
  --bento-trans:      0.25s cubic-bezier(0.4, 0, 0.2, 1);
  --bento-trans-slow: 0.4s cubic-bezier(0.4, 0, 0.2, 1);

  /* Typography */
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, sans-serif;
  font-feature-settings: "cv11" 1, "ss01" 1;
  letter-spacing: -0.01em;
  display: block;
  color: var(--bento-text);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* ── Dark mode ───────────────────────────────── */
:host(.bento-dark) {
    --bento-bg:     var(--primary-background-color, #0a0a0f);
    --bento-bg-2:   var(--card-background-color,    #111119);
    --bento-card:   var(--card-background-color,    #16161f);
    --bento-glass:  rgba(22, 22, 31, 0.7);
    --bento-border: var(--divider-color,            #27272f);
    --bento-border-strong: rgba(255, 255, 255, 0.08);
    --bento-text:           var(--primary-text-color,   #fafaf9);
    --bento-text-secondary: var(--secondary-text-color, #d6d3d1);
    --bento-text-muted:     var(--disabled-text-color,  #78716c);
    --bento-primary:        #818cf8;
    --bento-primary-2:      #a78bfa;
    --bento-primary-3:      #f472b6;
    --bento-primary-light:  rgba(129, 140, 248, 0.12);
    --bento-primary-glow:   rgba(129, 140, 248, 0.45);
    --bento-success: #34d399;
    --bento-success-light:  rgba(52, 211, 153, 0.12);
    --bento-success-border: rgba(52, 211, 153, 0.30);
    --bento-error:   #f87171;
    --bento-error-light:    rgba(248, 113, 113, 0.12);
    --bento-error-border:   rgba(248, 113, 113, 0.30);
    --bento-warning: #fbbf24;
    --bento-warning-light:  rgba(251, 191, 36, 0.12);
    --bento-warning-border: rgba(251, 191, 36, 0.30);
    --bento-info:    #22d3ee;
    --bento-info-light:     rgba(34, 211, 238, 0.12);
    --bento-info-border:    rgba(34, 211, 238, 0.30);
    --primary-text: var(--bento-primary);
    --success-text: var(--bento-success);
    --warning-text: var(--bento-warning);
    --error-text: var(--bento-error);
    --bento-shadow-sm: 0 1px 2px rgba(0,0,0,0.4);
    --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.4), 0 2px 6px rgba(0,0,0,0.2);
    --bento-shadow-lg: 0 24px 48px -12px rgba(0,0,0,0.6), 0 12px 24px -8px rgba(0,0,0,0.3);
    --bento-shadow-glow: 0 0 0 1px rgba(129,140,248,0.2), 0 8px 32px -8px rgba(129,140,248,0.5);
    --bento-grad-primary: linear-gradient(135deg, #818cf8, #a78bfa);
    --bento-grad-rainbow: linear-gradient(135deg, #818cf8, #a78bfa 50%, #f472b6);
    color-scheme: dark !important;
  }
:host(.bento-dark) .card, :host(.bento-dark) .card-container, :host(.bento-dark) .main-card, :host(.bento-dark) .panel-card {
    background: var(--bento-card) !important; color: var(--bento-text) !important; border-color: var(--bento-border) !important;
  }
:host(.bento-dark) input, :host(.bento-dark) select, :host(.bento-dark) textarea { background: var(--bento-bg-2); color: var(--bento-text); border-color: var(--bento-border); }
:host(.bento-dark) table th { background: var(--bento-bg-2); color: var(--bento-text-secondary); border-color: var(--bento-border); }
:host(.bento-dark) table td { color: var(--bento-text); border-color: var(--bento-border); }
:host(.bento-dark) pre, :host(.bento-dark) code { background: #1e1e2e !important; color: #e2e8f0 !important; }

/* ── Reset & motion preferences ──────────────── */
* { box-sizing: border-box; }
@media (prefers-reduced-motion: reduce) { * { animation-duration: 0s !important; transition-duration: 0s !important; } }

/* ── Main Card Wrapper ───────────────────────── */
.card {
  background: var(--bento-card);
  border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-md);
  box-shadow: var(--bento-shadow-md);
  color: var(--bento-text);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif;
  position: relative;
  transition: box-shadow var(--bento-trans), border-color var(--bento-trans);
}

/* ── Header ──────────────────────────────────── */
.header {
  padding: 20px 24px 0;
  display: flex; align-items: center; gap: 12px;
}
.header-icon { font-size: 24px; }
.header-title {
  font-size: 18px; font-weight: 700; letter-spacing: -0.02em;
  color: var(--bento-text);
}
.header-badge {
  margin-left: auto;
  background: var(--bento-grad-primary); color: #fff;
  font-size: 11px; padding: 4px 10px; border-radius: var(--bento-radius-pill);
  font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
  box-shadow: 0 4px 14px -2px var(--bento-primary-glow);
}
.content { padding: 20px 24px 24px; }

/* ── Tabs (modern pill style) ────────────────── */
.tabs, .tab-bar, .tab-nav, .tab-header {
  display: flex !important; gap: 4px !important;
  padding: 4px !important;
  background: var(--bento-bg-2) !important;
  border-radius: var(--bento-radius-pill) !important;
  margin-bottom: 20px !important;
  overflow: visible !important;
  -webkit-overflow-scrolling: touch !important;
  flex-wrap: wrap !important; border-bottom: 0 !important;
  width: 100%; max-width: 100%; box-sizing: border-box;
}
.tab, .tab-btn, .tab-button, .dtab {
  padding: 8px 16px !important;
  border: none !important; background: transparent !important; cursor: pointer !important;
  font-size: 13px !important; font-weight: 600 !important;
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif !important;
  color: var(--bento-text-secondary) !important;
  border-radius: var(--bento-radius-pill) !important;
  margin-bottom: 0 !important;
  transition: all var(--bento-trans) !important;
  white-space: nowrap !important; flex: 1 1 auto !important; text-align: center !important; min-height: 40px !important;
  letter-spacing: -0.005em !important;
}
.tab:hover, .tab-btn:hover, .tab-button:hover, .dtab:hover {
  color: var(--bento-text) !important;
  background: var(--bento-card) !important;
}
.tab.active, .tab-btn.active, .tab-button.active, .dtab.active {
  background: var(--bento-card) !important;
  color: var(--bento-primary) !important;
  box-shadow: var(--bento-shadow-sm) !important;
  font-weight: 700 !important;
}
.tab-content { display: block; }
.tab-content.active { animation: bentoFadeIn 0.35s cubic-bezier(0.4, 0, 0.2, 1); }
@keyframes bentoFadeIn {
  from { opacity: 0; transform: translateY(8px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* ── Stat / KPI cards (premium) ──────────────── */
.stat-card, .stat-item, .metric-card, .kpi-card {
  background: var(--bento-bg-2) !important;
  border: 1px solid var(--bento-border) !important;
  border-radius: var(--bento-radius-sm) !important;
  padding: 18px !important;
  text-align: left !important;
  transition: transform var(--bento-trans), box-shadow var(--bento-trans), border-color var(--bento-trans);
  position: relative; overflow: hidden;
}
.stat-card::before, .metric-card::before, .kpi-card::before {
  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
  background: var(--bento-grad-primary);
  opacity: 0; transition: opacity var(--bento-trans);
}
.stat-card:hover, .stat-item:hover, .metric-card:hover, .kpi-card:hover {
  transform: translateY(-2px); box-shadow: var(--bento-shadow-lg); border-color: var(--bento-primary-light);
}
.stat-card:hover::before, .metric-card:hover::before, .kpi-card:hover::before { opacity: 1; }
.stat-icon { font-size: 22px; margin-bottom: 6px; opacity: 0.85; }
.stat-value, .stat-val, .metric-value, .kpi-val {
  font-size: 26px; font-weight: 800; line-height: 1.1;
  letter-spacing: -0.02em; color: var(--bento-text);
  font-feature-settings: "tnum" 1;
}
.stat-label, .stat-lbl, .metric-label, .kpi-lbl {
  font-size: 11px; color: var(--bento-text-secondary);
  margin-top: 4px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600;
}
.stat-num {
  font-size: 24px; font-weight: 800; color: var(--bento-primary);
  font-feature-settings: "tnum" 1; letter-spacing: -0.02em;
}
.stat-sub { font-size: 12px; color: var(--bento-text-muted); font-weight: 500; }

/* ── Overview grid ───────────────────────────── */
.overview-grid, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 12px; margin-bottom: 20px;
}

/* ── Section headers ─────────────────────────── */
.section-header, .section-title {
  display: flex; align-items: center; justify-content: space-between;
  position: relative; padding-left: 12px;
  font-size: 12px; font-weight: 700; color: var(--bento-text-secondary);
  text-transform: uppercase; letter-spacing: 0.08em;
  margin: 16px 0 10px;
}
.section-header::before, .section-title::before {
  content: ""; width: 4px; height: 4px; border-radius: 50%; background: var(--bento-primary);
  position: absolute; left: 0; top: 50%; transform: translateY(-50%); flex-shrink: 0;
}

/* ── Loading / Empty / Info ──────────────────── */
.loading-bar {
  height: 3px; border-radius: var(--bento-radius-pill);
  background: linear-gradient(90deg, var(--bento-primary), var(--bento-primary-2), transparent);
  background-size: 200% 100%;
  animation: bentoLoad 1.5s linear infinite; margin-bottom: 12px;
}
@keyframes bentoLoad { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

.empty-state, .no-data, .no-results {
  text-align: center; color: var(--bento-text-secondary);
  padding: 40px 20px; font-size: 14px;
  background: var(--bento-bg-2); border-radius: var(--bento-radius-md);
  border: 1px dashed var(--bento-border);
}
.info-note, .tip-box {
  font-size: 13px; color: var(--bento-text-secondary);
  background: var(--bento-primary-light);
  border-radius: var(--bento-radius-sm); padding: 12px 14px;
  border-left: 3px solid var(--bento-primary); margin-top: 12px;
  line-height: 1.55;
}
.last-updated {
  font-size: 11px; color: var(--bento-text-muted);
  text-align: right; margin-top: 12px; font-feature-settings: "tnum" 1;
}

/* ── Buttons (premium) ───────────────────────── */
.refresh-btn {
  background: var(--bento-bg-2); border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-pill); padding: 6px 14px;
  font-size: 12px; color: var(--bento-text-secondary);
  cursor: pointer; font-weight: 600; transition: all var(--bento-trans);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
}
.refresh-btn:hover {
  background: var(--bento-card); color: var(--bento-primary);
  border-color: var(--bento-primary); transform: translateY(-1px);
  box-shadow: var(--bento-shadow-sm);
}
.toggle-btn, .action-btn {
  background: var(--bento-grad-primary); border: none;
  border-radius: var(--bento-radius-xs); padding: 8px 16px;
  font-size: 13px; color: #fff; cursor: pointer; font-weight: 600;
  transition: all var(--bento-trans); font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
  letter-spacing: -0.005em;
  box-shadow: 0 4px 12px -2px var(--bento-primary-glow);
}
.toggle-btn:hover, .action-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 8px 20px -4px var(--bento-primary-glow);
}
.send-btn, .btn-primary {
  width: 100%;
  background: var(--bento-grad-primary); color: #fff;
  border: none; border-radius: var(--bento-radius-sm);
  padding: 12px 20px; font-size: 14px; font-weight: 700;
  cursor: pointer; font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
  letter-spacing: -0.01em;
  transition: all var(--bento-trans);
  box-shadow: 0 4px 14px -2px var(--bento-primary-glow);
}
.send-btn:hover, .btn-primary:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 28px -6px var(--bento-primary-glow);
}
.send-btn:active, .btn-primary:active { transform: translateY(0); }
.send-btn:disabled, .btn-primary:disabled {
  opacity: 0.5; cursor: not-allowed; transform: none; box-shadow: none;
}

/* ── Badges / Status (modern pill) ───────────── */
.badge, .status-badge, .tag, .chip {
  padding: 4px 12px; border-radius: var(--bento-radius-pill);
  font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; gap: 5px;
  letter-spacing: 0.04em; text-transform: uppercase;
  border: 1px solid;
}
.badge-ok, .badge-success { background: var(--bento-success-light); color: var(--bento-success); border-color: var(--bento-success-border); }
.badge-er, .badge-error   { background: var(--bento-error-light);   color: var(--bento-error);   border-color: var(--bento-error-border); }
.badge-warn, .badge-warning { background: var(--bento-warning-light); color: var(--bento-warning); border-color: var(--bento-warning-border); }
.badge-info { background: var(--bento-info-light); color: var(--bento-info); border-color: var(--bento-info-border); }

.count-badge {
  font-size: 11px; font-weight: 700; padding: 3px 10px;
  border-radius: var(--bento-radius-pill); display: inline-flex; align-items: center;
  font-feature-settings: "tnum" 1;
}
.error-badge { background: var(--bento-error-light); color: var(--bento-error); border: 1px solid var(--bento-error-border); }
.warn-badge  { background: var(--bento-warning-light); color: var(--bento-warning); border: 1px solid var(--bento-warning-border); }
.info-badge  { background: var(--bento-primary-light); color: var(--bento-primary); border: 1px solid var(--bento-border); }
.ok-badge    { background: var(--bento-success-light); color: var(--bento-success); border: 1px solid var(--bento-success-border); }

/* ── Tables (modern) ─────────────────────────── */
table { width: 100%; border-collapse: separate; border-spacing: 0; }
th {
  background: var(--bento-bg-2); color: var(--bento-text-secondary);
  font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
  padding: 12px 16px; text-align: left;
  border-bottom: 1px solid var(--bento-border);
}
th:first-child { border-top-left-radius: var(--bento-radius-sm); }
th:last-child  { border-top-right-radius: var(--bento-radius-sm); }
td {
  padding: 14px 16px; border-bottom: 1px solid var(--bento-border);
  color: var(--bento-text); font-size: 13px;
}
tr { transition: background var(--bento-trans-fast); }
tr:hover td { background: var(--bento-primary-light); }
tr:last-child td { border-bottom: 0; }

/* ── Forms / Inputs ──────────────────────────── */
input, select, textarea {
  padding: 10px 14px; border: 1.5px solid var(--bento-border);
  border-radius: var(--bento-radius-xs);
  background: var(--bento-card); color: var(--bento-text);
  font-size: 14px; font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
  transition: all var(--bento-trans); outline: none;
  letter-spacing: -0.005em;
}
input:focus, select:focus, textarea:focus {
  border-color: var(--bento-primary);
  box-shadow: 0 0 0 4px var(--bento-primary-light);
}
input::placeholder, textarea::placeholder { color: var(--bento-text-muted); }

/* ── Code blocks ─────────────────────────────── */
code {
  background: var(--bento-bg-2); padding: 2px 6px;
  border-radius: 4px; font-size: 12px;
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
  border: 1px solid var(--bento-border);
}
pre {
  background: #1e1e2e; color: #e2e8f0;
  padding: 16px; border-radius: var(--bento-radius-sm);
  font-size: 12.5px; overflow-x: auto; line-height: 1.65;
  white-space: pre-wrap; word-break: break-word;
  font-family: "JetBrains Mono", ui-monospace, monospace;
  box-shadow: var(--bento-shadow-md);
}

/* ── Grid layouts ────────────────────────────── */
.schedule-grid, .send-grid {
  display: grid; grid-template-columns: 1fr 1fr; gap: 12px;
}
.schedule-card, .send-card, .info-card {
  background: var(--bento-bg-2); border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-sm); padding: 16px;
  transition: all var(--bento-trans);
}
.schedule-card:hover, .send-card:hover, .info-card:hover {
  border-color: var(--bento-primary-light); transform: translateY(-1px);
  box-shadow: var(--bento-shadow-md);
}

/* ── Log entries ─────────────────────────────── */
.log-entry {
  display: flex; flex-wrap: wrap; align-items: flex-start;
  gap: 4px 8px; padding: 10px 12px;
  border-radius: var(--bento-radius-sm); margin-bottom: 6px;
  font-size: 12.5px; min-width: 0; overflow: hidden;
  border: 1px solid transparent; transition: all var(--bento-trans-fast);
}
.error-entry { background: var(--bento-error-light); border-color: var(--bento-error-border); }
.warn-entry  { background: var(--bento-warning-light); border-color: var(--bento-warning-border); }
.log-time { color: var(--bento-text-muted); font-feature-settings: "tnum" 1; flex-shrink: 0; font-family: "JetBrains Mono", monospace; }
.log-domain {
  font-weight: 700; flex-shrink: 1; min-width: 0; max-width: 100%;
  overflow: hidden; text-overflow: ellipsis; word-break: break-all;
}
.error-domain { color: var(--bento-error); }
.warn-domain  { color: var(--bento-warning); }
.log-msg {
  color: var(--bento-text-secondary); flex-basis: 100%;
  word-break: break-word; overflow-wrap: anywhere;
  white-space: pre-wrap; min-width: 0; line-height: 1.55;
}

/* ── Send status ─────────────────────────────── */
.send-status {
  padding: 12px 16px; border-radius: var(--bento-radius-sm);
  margin-top: 14px; font-size: 13px; font-weight: 600;
  text-align: center; letter-spacing: -0.005em;
  border: 1px solid;
}
.send-status.sending { background: var(--bento-primary-light); color: var(--bento-primary); border-color: var(--bento-border); }
.send-status.success { background: var(--bento-success-light); color: var(--bento-success); border-color: var(--bento-success-border); }
.send-status.error   { background: var(--bento-error-light);   color: var(--bento-error);   border-color: var(--bento-error-border); }

/* ── Scrollbar ───────────────────────────────── */
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--bento-border); border-radius: var(--bento-radius-pill); border: 2px solid transparent; background-clip: content-box; }
::-webkit-scrollbar-thumb:hover { background: var(--bento-text-muted); background-clip: content-box; }

/* ── Animations ──────────────────────────────── */
@keyframes bentoSpin  { to { transform: rotate(360deg); } }
@keyframes bentoPulse { 0%,100% { opacity: 1; } 50% { opacity: .5; } }
@keyframes bentoSlideIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
@keyframes bentoStaggerIn { from { opacity: 0; transform: translateY(12px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }

/* Apply stagger to grids of stat-cards */
.stats-grid > *, .overview-grid > *, .summary-grid > * {
  animation: bentoStaggerIn 0.35s cubic-bezier(0.4, 0, 0.2, 1) both;
}
.stats-grid > *:nth-child(1)  { animation-delay: 0.02s; }
.stats-grid > *:nth-child(2)  { animation-delay: 0.06s; }
.stats-grid > *:nth-child(3)  { animation-delay: 0.10s; }
.stats-grid > *:nth-child(4)  { animation-delay: 0.14s; }
.stats-grid > *:nth-child(5)  { animation-delay: 0.18s; }
.stats-grid > *:nth-child(6)  { animation-delay: 0.22s; }

/* ── Mobile — 768 px ─────────────────────────── */
@media (max-width: 768px) {
  .content { padding: 16px; }
  .header { padding: 16px 16px 0; }
  .tabs { gap: 2px !important; padding: 3px !important; }
  .tab, .tab-button, .tab-btn { padding: 6px 12px !important; font-size: 12px !important; }
  .overview-grid, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid {
    grid-template-columns: repeat(2, 1fr); gap: 10px;
  }
  .stat-value, .stat-val, .kpi-val, .metric-val { font-size: 22px; }
  .stat-label, .stat-lbl, .kpi-lbl, .metric-lbl { font-size: 10px; }
  .send-grid, .schedule-grid { grid-template-columns: 1fr; }
  .log-entry { flex-wrap: wrap; gap: 2px 6px; padding: 8px 10px; }
  .log-domain { max-width: 60%; font-size: 11.5px; }
  .log-msg { flex-basis: 100%; max-width: 100%; font-size: 11.5px; }
  pre { padding: 12px; font-size: 11.5px; }
  h2 { font-size: 18px; }
  h3 { font-size: 15px; }
  table { font-size: 12.5px; }
  th, td { padding: 10px 12px; }
}
@media (max-width: 480px) {
  .tabs { gap: 1px !important; padding: 2px !important; }
  .tab, .tab-button, .tab-btn { padding: 5px 10px !important; font-size: 11px !important; }
  .overview-grid, .stats-grid, .summary-grid { grid-template-columns: 1fr 1fr; }
  .stat-value, .stat-val, .kpi-val { font-size: 18px; }
}
`;
// Card-owned support footer. Never mutates document or foreign cards.
const _LOCAL_INTRO_KEY = 'ha-intro-dismissed-ha-device-health';
// A sidebar panel has no card around it, so there the row keeps its own distance from the edge.
function _renderLocalSupport(t, panel = false) { return ''
  + '<div class="donate-section" data-source="own-card" style="margin:8px 0 0;padding:4px ' + (panel ? '16px' : '0') + ';background:none;border:0;box-shadow:none;min-height:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap;flex-direction:row;justify-content:flex-start;text-align:left;">'
  + '  <a href="https://buymeacoffee.com/macsiem" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--secondary-text-color,#64748b);font-weight:400;text-decoration:underline;">' + _esc(t('optionalSupport')) + '</a><button type="button" class="support-dismiss" aria-label="' + _esc(t('dismissSupport')) + '" style="margin-left:auto;padding:2px 6px;min-height:0;line-height:1;border:0;background:none;color:var(--secondary-text-color,#64748b);cursor:pointer">×</button>'
  + '</div>'; }
const _LOCAL_SUPPORT_KEY = 'ha-device-health-support-dismissed';
function _localSupportDismissed() { try { return localStorage.getItem(_LOCAL_SUPPORT_KEY) === '1'; } catch (_) { return false; } }
function _bindLocalSupportDismiss(root) { root.querySelector('.support-dismiss')?.addEventListener('click', event => { try { localStorage.setItem(_LOCAL_SUPPORT_KEY, '1'); } catch (_) {} _dhDismiss(root, root.querySelector('.donate-section[data-source="own-card"]'), event.currentTarget); }); }
function _localIntroDismissed() {
  try { return localStorage.getItem(_LOCAL_INTRO_KEY) === '1'; } catch(e) { return false; }
}
function _renderLocalIntro(t) {
  if (_localIntroDismissed()) return '';
  const steps = ['introStep1', 'introStep2', 'introStep3'].map(key => '<li>' + _esc(t(key)) + '</li>').join('');
  return '<div class="intro-banner" data-intro="ha-device-health">'
    + '<button class="intro-dismiss" type="button" title="' + _esc(t('dismissIntro')) + '" aria-label="' + _esc(t('dismissIntro')) + '">✕</button>'
    + '<div class="intro-headline">💡 ' + _esc(t('introHeadline')) + '</div>'
    + '<ol class="intro-steps">' + steps + '</ol>'
    + '</div>';
}
function _bindLocalIntroDismiss(root) {
  const button = root && root.querySelector('.intro-banner[data-intro="ha-device-health"] .intro-dismiss');
  if (!button) return;
  button.addEventListener('click', event => {
    event.stopPropagation();
    try { localStorage.setItem(_LOCAL_INTRO_KEY, '1'); } catch(e) {}
    _dhDismiss(root, button.closest('.intro-banner'), button);
  });
}
// 5.4.4: a control that goes away hands keyboard focus to the next one in the card.
function _dhDismiss(root, node, button) {
  const focused = root.activeElement === button;
  const controls = [...root.querySelectorAll('button,select,input,summary')].filter(item => item === button || (!item.disabled && !item.closest('[hidden],[inert]') && !node?.contains(item)));
  const at = controls.indexOf(button), next = controls[at + 1] || controls[at - 1];
  node?.remove();
  if (focused) next?.focus({preventScroll:true});
}
// 5.4.4: one press does one thing. A held Enter key or space bar presses a button once, and a
// second tap on the same spot right after an action reaches neither that button
// again nor what has appeared under the finger. Shared by all cards on the page:
// a tap on a small card goes on in the window it opens.
const DH_ONCE_MS = 600, DH_ONCE_PX = 24;
const DH_ONCE = '[data-hat-open],[data-close],[data-add],[data-undo],[data-reconcile],[data-cancel],[data-device-dashboard-footer] button,'
  + '.access-manage,.access-save,.access-cancel,.access-retry,.dh-notify-open,.dh-notify-save,.dh-notify-test,.dh-notify-close,'
  + '.background-alerts-generate,.automation-dialog-cancel,.automation-dialog-create,.alert-dismiss,.alert-undo,.intro-dismiss,.support-dismiss,.registry-retry';
let dhLastPress = null, dhSpaceDown = null;
function dhPressOnce(target) {
  target.addEventListener('keydown', event => {
    const node = event.composedPath()[0];
    if (event.key === ' ' && !event.repeat) dhSpaceDown = node;
    if (event.repeat && (event.key === 'Enter' || (event.key === ' ' && node !== dhSpaceDown)) && node?.closest?.('button,summary,a[href]')) event.preventDefault();
  }, true);
  // The space bar presses a button when it is released. A press that began on a small
  // card must not press the button that has the focus in the window it opened.
  target.addEventListener('keyup', event => {
    const node = event.composedPath()[0];
    // The window and the card in it both check this, so it is kept until the next press.
    if (event.key === ' ' && dhSpaceDown !== node && node?.closest?.('button,summary')) event.preventDefault();
  }, true);
  const second = event => {
    const last = dhLastPress;
    // detail is 0 for a click made with the keyboard or by a program.
    return Boolean(last && event.detail > 0 && last.event !== event && event.timeStamp - last.event.timeStamp < DH_ONCE_MS
      && Math.abs(event.clientX - last.x) <= DH_ONCE_PX && Math.abs(event.clientY - last.y) <= DH_ONCE_PX
      // A small card may have its own double tap.
      && !(last.open && event.composedPath()[0]?.closest?.('[data-hat-open]')));
  };
  // A list opens on mousedown already.
  target.addEventListener('mousedown', event => { if (second(event)) event.preventDefault(); }, true);
  target.addEventListener('click', event => {
    if (second(event)) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    const node = event.detail > 0 && event.composedPath()[0]?.closest?.(DH_ONCE);
    if (node) dhLastPress = {event, x:event.clientX, y:event.clientY, open:node.matches('[data-hat-open]')};
  }, true);
}
/* ============================================================ */

const FAMILY_NAV='.tabs',FAMILY_ATTR='data-tab',FAMILY_ACTIVE='active';

// Adapted from Config/YAML family15: options come only from current native buttons.
// Observe the actual navigation parent's content box, not the global viewport.
function _rememberFamilyFocus(card) {
  const active = card.shadowRoot?.activeElement;
  const nav = card.shadowRoot?.querySelector(FAMILY_NAV);
  if (active?.id === 'ha-tools-tab-picker') return { picker:true };
  if (nav?.contains(active)) return { tab:active.getAttribute(FAMILY_ATTR) };
  return null;
}
function _disconnectFamilyNavigation(card) {
  card._familyNavObserver?.disconnect();card._familyNavObserver=null;card._familyNavTarget=null;
}
function _bindFamilyNavigation(card, restoreFocus=null) {
  const root=card.shadowRoot, nav=root?.querySelector(FAMILY_NAV);
  if (!nav) { _disconnectFamilyNavigation(card);return; }
  let label=root.querySelector('.ht-tab-picker');
  if (!label) {
    label=card.ownerDocument.createElement('div');label.className='ht-tab-picker';
    const text=card.ownerDocument.createElement('label');text.htmlFor='ha-tools-tab-picker';label.append(text);
    const select=card.ownerDocument.createElement('select');select.id='ha-tools-tab-picker';label.append(select);nav.before(label);
    select.addEventListener('change',()=>{
      const button=Array.from(root.querySelectorAll(FAMILY_NAV+' button['+FAMILY_ATTR+']')).find(item=>item.getAttribute(FAMILY_ATTR)===select.value&&!item.disabled&&!item.hidden);
      if(button)button.click(); // The original handler owns navigation, history and guards.
      _bindFamilyNavigation(card);
    });
  }
  label.firstElementChild.textContent=card._lang==='pl'?'Zakładka':'Tab';
  const select=label.querySelector('select');
  const buttons=Array.from(nav.querySelectorAll('button['+FAMILY_ATTR+']')).filter(button=>!button.hidden&&!button.disabled);
  const options=Array.from(select.options);
  if(options.length!==buttons.length||buttons.some((button,index)=>options[index]?.value!==button.getAttribute(FAMILY_ATTR))) {
    select.replaceChildren(...buttons.map(button=>{const option=card.ownerDocument.createElement('option');option.value=button.getAttribute(FAMILY_ATTR);return option;}));
  }
  buttons.forEach((button,index)=>{select.options[index].textContent=button.getAttribute('aria-label')||button.textContent.trim();});
  const selected=buttons.find(button=>button.classList.contains(FAMILY_ACTIVE));select.value=selected?.getAttribute(FAMILY_ATTR)||'';
  const target=nav.parentElement;
  const applyWidth=width=>{
    const currentNav=root.querySelector(FAMILY_NAV),currentLabel=root.querySelector('.ht-tab-picker');if(!currentNav||!currentLabel)return;
    const input=currentLabel.querySelector('select'),active=root.activeElement;
    const style=getComputedStyle(currentNav);
    const available=width-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)-(parseFloat(style.borderLeftWidth)||0)-(parseFloat(style.borderRightWidth)||0);
    const narrow=available>0&&available<280,fromTab=currentNav.contains(active),fromPicker=active===input;
    currentNav.hidden=narrow;currentLabel.hidden=!narrow;
    if(narrow&&fromTab)input.focus({preventScroll:true});
    else if(!narrow&&fromPicker)currentNav.querySelector('button.'+FAMILY_ACTIVE)?.focus({preventScroll:true});
  };
  if(card._familyNavTarget!==target) {
    _disconnectFamilyNavigation(card);
    const style=getComputedStyle(target);
    const measured=target.getBoundingClientRect().width-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)-(parseFloat(style.borderLeftWidth)||0)-(parseFloat(style.borderRightWidth)||0);
    if(measured>0)card._familyNavWidth=measured;
    if(typeof ResizeObserver==='function'&&card.isConnected) {
      card._familyNavTarget=target;
      const observer=new ResizeObserver(entries=>{
        if(!card.isConnected||card._familyNavObserver!==observer||card._familyNavTarget!==target)return;
        const entry=entries.find(item=>item.target===target);if(!entry)return;
        card._familyNavWidth=entry.contentRect.width;applyWidth(card._familyNavWidth);
      });
      card._familyNavObserver=observer;
      observer.observe(target);
    }
  }
  // Without ResizeObserver neither control is hidden, so do not transfer its focus.
  if(typeof ResizeObserver!=='function') { nav.hidden=false;label.hidden=false; }
  else applyWidth(card._familyNavWidth||900);
  if(restoreFocus) {
    const button=buttons.find(item=>item.getAttribute(FAMILY_ATTR)===restoreFocus.tab)||selected;
    if(nav.hidden||(restoreFocus.picker&&!label.hidden))select.focus({preventScroll:true});else button?.focus({preventScroll:true});
  }
}

// W3: Data Exporter's container-local name/state and labelled record-fields pattern.
// Unlike a CSS-only switch, move the original cells/actions so focus and handlers
// survive a breakpoint. Neither observer nor disclosure reads or rebuilds data.
function _rememberFamilyRecords(card) {
  const root = card.shadowRoot, active = root?.activeElement;
  card._familyRecordOpen ||= new Set();
  root?.querySelectorAll('.ht-device-records > details').forEach(detail => {
    if (detail.open) card._familyRecordOpen.add(detail.dataset.recordKey);
    else card._familyRecordOpen.delete(detail.dataset.recordKey);
  });
  if (active?.dataset.recordSort) return { sort: active.dataset.recordSort };
  const record = active?.closest('[data-record-key]');
  return record ? { key: record.dataset.recordKey, id: active.id || null } : null;
}
function _disconnectFamilyRecords(card) {
  card._familyRecordObserver?.disconnect();
  card._familyRecordObserver = null;
}
function _focusFamilyRecord(card, key, id = null) {
  const mount = card._familyRecordMount;
  const item = mount?.items.find(item => item.key === key);
  if (!item) return false;
  const action = id && card.shadowRoot.getElementById(id);
  if (mount.narrow) {
    if (action && item.detail.contains(action)) {
      item.detail.open = true; card._familyRecordOpen.add(key);
      action.focus({ preventScroll: true });
    } else item.summary.focus({ preventScroll: true });
  } else {
    const target = action || item.row.querySelector('button,a[href],input,select');
    if (target) target.focus({ preventScroll: true });
    else { item.row.tabIndex = -1; item.row.focus({ preventScroll: true }); }
  }
  return true;
}
function _bindFamilyRecords(card, restoreFocus = null) {
  const root = card.shadowRoot, table = root?.querySelector('table[data-device-records]');
  if (!table) { _disconnectFamilyRecords(card); card._familyRecordMount = null; return; }
  let mount = card._familyRecordMount;
  if (mount?.table !== table) {
    _disconnectFamilyRecords(card);
    card._familyRecordOpen ||= new Set();
    const doc = card.ownerDocument, wide = table.parentElement;
    const layout = doc.createElement('div'); layout.className = 'ht-device-layout';
    const sorts = doc.createElement('div'); sorts.className = 'ht-record-sorts'; sorts.hidden = true;
    sorts.setAttribute('role', 'group'); sorts.setAttribute('aria-label', card._lang === 'pl' ? 'Sortowanie urządzeń' : 'Device order');
    const list = doc.createElement('div'); list.className = 'ht-device-records'; list.hidden = true;
    wide.before(layout); layout.append(wide, sorts, list);
    const headers = Array.from(table.tHead.rows[0].cells);
    const sortItems = headers.flatMap((header, index) => Array.from(header.querySelectorAll('button'), button => {
      button.dataset.recordSort = String(index);
      // Sorting is still owned by the existing header handler in both tools.
      button.addEventListener('click', () => { if (!header.contains(button)) header.click(); });
      return { header, button, label: button.getAttribute('aria-label') };
    }));
    const items = Array.from(table.tBodies[0].rows, row => {
      const key = row.dataset.recordKey;
      const detail = doc.createElement('details'); detail.dataset.recordKey = key;
      const summary = doc.createElement('summary');
      const name = doc.createElement('strong'); name.textContent = row.dataset.recordName;
      const state = doc.createElement('span'); state.textContent = row.dataset.recordState;
      summary.append(name, state); detail.append(summary);
      const fields = doc.createElement('dl'); fields.className = 'record-fields'; detail.append(fields);
      const cells = Array.from(row.cells, (cell, index) => {
        const label = doc.createElement('dt'); label.textContent = headers[index].textContent.trim();
        const value = doc.createElement('dd'); fields.append(label, value);
        return { cell, value, nodes: Array.from(cell.childNodes) };
      });
      // Network's existing row selection handler remains the sole action owner.
      row.querySelectorAll('.device-detail-button').forEach(button => {
        button.addEventListener('click', () => { if (!row.contains(button)) row.click(); });
      });
      detail.open = card._familyRecordOpen.has(key);
      detail.addEventListener('toggle', () => {
        if (!detail.isConnected) return;
        if (detail.open) card._familyRecordOpen.add(key); else card._familyRecordOpen.delete(key);
      });
      list.append(detail);
      return { key, row, detail, summary, cells };
    });
    mount = { table, layout, wide, sorts, list, sortItems, items, narrow: false };
    card._familyRecordMount = mount;
  }
  const applyWidth = width => {
    if (!Number.isFinite(width) || width <= 0) return;
    const narrow = width < 500;
    if (mount.narrow === narrow) return;
    const active = root.activeElement;
    const focusedItem = mount.items.find(item => item.row.contains(active) || item.detail.contains(active));
    const wasSummary = focusedItem?.summary === active || focusedItem?.row === active;
    // Reveal the destination before moving any focused node into it.
    if (narrow) { mount.list.hidden = false; mount.sorts.hidden = false; }
    else mount.wide.hidden = false;
    mount.sortItems.forEach(({ header, button, label }) => {
      (narrow ? mount.sorts : header).append(button);
      const order = header.getAttribute('aria-sort');
      if (narrow && ['ascending', 'descending'].includes(order)) {
        const spokenOrder = card._lang === 'pl' ? (order === 'ascending' ? 'rosnąco' : 'malejąco') : order;
        button.setAttribute('aria-label', (label || button.textContent.trim()) + ': ' + spokenOrder);
      } else if (label === null) button.removeAttribute('aria-label');
      else button.setAttribute('aria-label', label);
    });
    mount.items.forEach(item => item.cells.forEach(({ cell, value, nodes }) => (narrow ? value : cell).append(...nodes)));
    mount.narrow = narrow;
    if (focusedItem) {
      if (wasSummary) _focusFamilyRecord(card, focusedItem.key);
      else if (active) {
        if (narrow) { focusedItem.detail.open = true; card._familyRecordOpen.add(focusedItem.key); }
        active.focus({ preventScroll: true });
      }
    } else if (mount.sortItems.some(item => item.button === active)) active.focus({ preventScroll: true });
    mount.wide.hidden = narrow; mount.list.hidden = !narrow; mount.sorts.hidden = !narrow;
  };
  if (!card._familyRecordObserver && typeof ResizeObserver === 'function' && card.isConnected) {
    const style = getComputedStyle(mount.layout);
    const measured = mount.layout.getBoundingClientRect().width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0) - (parseFloat(style.borderLeftWidth) || 0) - (parseFloat(style.borderRightWidth) || 0);
    if (measured > 0) card._familyRecordWidth = measured;
    const observer = new ResizeObserver(entries => {
      if (!card.isConnected || card._familyRecordObserver !== observer || card._familyRecordMount !== mount) return;
      const entry = entries.find(item => item.target === mount.layout);
      if (!entry) return;
      card._familyRecordWidth = entry.contentRect.width;
      applyWidth(card._familyRecordWidth);
    });
    card._familyRecordObserver = observer; observer.observe(mount.layout);
  }
  applyWidth(typeof ResizeObserver === 'function' ? card._familyRecordWidth || 900 : 900);
  if (restoreFocus?.sort) mount.sortItems.find(item => item.button.dataset.recordSort === restoreFocus.sort)?.button.focus({ preventScroll: true });
  else if (restoreFocus?.key && !_focusFamilyRecord(card, restoreFocus.key, restoreFocus.id)) {
    root.querySelector('#sI,.search-box')?.focus({ preventScroll: true });
  }
}

// Entity attributes read by the Devices, Batteries, Network and Alerts views.
const _HASH_ATTRIBUTES = ['friendly_name', 'device_name', 'device_class', 'unit_of_measurement', 'source_type',
  'tracking_type', 'connection_type', 'essid', 'ssid', 'wifi_name', 'ip', 'ip_address', 'local_ip', 'is_wired',
  'rssi', 'signal_strength', 'last_triggered'];

const _FAMILY_RECORD_CSS = `
/* Container content width controls only presentation. Wide table cells stay intact. */
.ht-device-layout {min-width:0;max-width:100%;}
.ht-device-layout [hidden] {display:none !important;}
.ht-record-sorts {display:flex;flex-wrap:wrap;gap:8px;margin-block:8px;}
.ht-record-sorts button {white-space:normal;overflow-wrap:anywhere;padding:8px !important;}
.ht-device-records > details {min-width:0;padding:8px 0;border-bottom:1px solid var(--bento-border);}
.ht-device-records summary {cursor:pointer;min-height:44px;padding:8px;overflow-wrap:anywhere;white-space:normal;}
.ht-device-records summary strong,.ht-device-records summary > span {display:block;min-width:0;overflow-wrap:anywhere;}
.ht-device-records summary > span {margin-top:4px;}
.ht-device-records .record-fields {display:grid;grid-template-columns:minmax(0,1fr);gap:4px;margin:8px;}
.ht-device-records dt {font-size:12px;color:var(--bento-text-secondary);margin-top:8px;}
.ht-device-records dd {margin:0;min-width:0;white-space:normal;overflow-wrap:anywhere;}
.ht-device-records .device-detail-button {white-space:normal;text-align:start;max-width:100%;}
.ht-device-records .dn {white-space:normal;overflow-wrap:anywhere;}
`;

const _FAMILY_CONTROL_CSS = `
/* Family15: native touch targets; checkbox indicators remain small inside labels. */
:host button,:host summary,:host a[href],:host [role=button],
:host input:not([type=checkbox]):not([type=radio]),:host select,:host textarea {
  box-sizing:border-box;min-height:44px !important;min-width:44px !important;max-width:100%;flex-shrink:0;
}
:host button,:host summary,:host a[href] { white-space:normal;overflow-wrap:break-word; }
:host a[href] { display:inline-flex;align-items:center; }
:host label:has(input[type=checkbox]) { min-height:44px !important;min-width:44px;display:flex;align-items:center;gap:8px;cursor:pointer; }
:host input[type=checkbox] { width:18px !important;height:18px !important;min-width:18px !important;min-height:18px !important;flex:none; }
:host button:focus-visible,:host summary:focus-visible,:host a:focus-visible,:host input:focus-visible,:host select:focus-visible,:host textarea:focus-visible,:host [role=button]:focus-visible {
  outline:3px solid var(--primary-color,#1769aa) !important;outline-offset:2px;
}
.intro-banner { padding-right:64px !important; }
.ht-tab-picker { min-width:0;display:flex;flex-direction:column;gap:6px;padding:8px;margin:0 0 8px; }
.ht-tab-picker select { width:100%;font:inherit;color:var(--primary-text-color,inherit);background:var(--card-background-color,transparent);padding:8px;border:1px solid var(--divider-color,#aaa);border-radius:8px; }
.ht-tab-picker[hidden],.tabs[hidden],.det-tabs[hidden] { display:none !important; }
.tabs,.det-tabs { display:flex;box-sizing:border-box;flex-wrap:wrap !important;overflow:visible !important;min-width:0;max-width:100%; }
/* !important here only overrides the Bento tab rule's own !important nowrap/min-height. */
:host .tabs button,:host .det-tabs button { min-height:44px !important;min-width:44px !important;white-space:normal !important;overflow-wrap:break-word;flex:1 1 auto; }
.pagination { flex-wrap:wrap; gap:8px; min-width:0; }
`;

function createTariffGuardV3({ getHass, getContext = () => null, browser = typeof window === 'object' ? window : null, timeoutMs = 15000 }) {
  const canonical = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  let epoch = 0, association, connection, connectionOffline = false, browserOffline = browser?.navigator?.onLine === false;
  let raw = null, suspended = false;
  const listeners = new Set(), wireListeners = new Set();
  const notify = () => { epoch++; for (const listener of [...listeners]) listener(); };
  const connectionEvent = event => {
    if (event.type === 'disconnected' || event.type === 'reconnect-error') connectionOffline = true;
    else if (event.type === 'ready') connectionOffline = false;
    notify();
  };
  const types = ['disconnected', 'ready', 'reconnect-error'];
  const bind = next => {
    if (connection === next) return;
    for (const type of types) connection?.removeEventListener?.(type, connectionEvent);
    connection = next; connectionOffline = next?.connected === false;
    if (!suspended) for (const type of types) connection?.addEventListener?.(type, connectionEvent);
  };
  const browserEvent = event => { browserOffline = event.type === 'offline'; notify(); };
  browser?.addEventListener?.('offline', browserEvent);
  browser?.addEventListener?.('online', browserEvent);
  const read = h => {
    bind(h?.connection);
    return { user: h?.user?.id, admin: h?.user?.is_admin === true, owner: h?.user?.is_owner === true,
      active: h?.user?.is_active !== false, groups: canonical(h?.user?.groups || []), groupIds: canonical(h?.user?.group_ids || []),
      connection: h?.connection, callWS: h?.callWS,
      connected: h?.connection?.connected !== false && !connectionOffline,
      online: !suspended && !browserOffline && browser?.navigator?.onLine !== false,
      haConfig: canonical(h?.config || {}), context: canonical(getContext()) };
  };
  const equal = (a, b) => a && b && Object.keys(b).every(k => a[k] === b[k]);
  const observe = (...prospectiveHass) => {
    const now = read(prospectiveHass.length ? prospectiveHass[0] : getHass()), changed = association && !equal(association, now);
    association = now;
    if (changed) notify();
    return { ...now, epoch };
  };
  const available = a => !!a?.user && a.active && !!a.connection && a.connected && a.online && typeof a.callWS === 'function';
  const snapshot = () => observe();
  const current = (token, admin = false) => {
    const now = observe();
    return token?.epoch === now.epoch && equal(token, Object.fromEntries(Object.entries(now).filter(([k]) => k !== 'epoch'))) && available(now) && (!admin || now.admin);
  };
  const call = (token, payload, admin = false) => {
    if (!current(token, admin)) return Promise.reject({ code: 'authority_changed' });
    if (raw) return Promise.reject({ code: 'wire_occupied' });
    let resolvePublic, rejectPublic, finished = false;
    const result = new Promise((resolve, reject) => { resolvePublic = resolve; rejectPublic = reject; });
    const slot = {}; raw = slot;
    const timer = setTimeout(() => { finished = true; rejectPublic({ code: 'timeout' }); }, timeoutMs);
    let request;
    try { request = Promise.resolve(token.callWS.call(getHass(), payload)); }
    catch (error) { request = Promise.reject(error); }
    // Both branches handle late settlement; no floating rejected finally promise.
    const settled = () => {
      clearTimeout(timer); if (raw === slot) raw = null;
      for (const listener of [...wireListeners]) listener();
    };
    request.then(value => {
      settled();
      if (!finished) { finished = true; current(token, admin) ? resolvePublic(value) : rejectPublic({ code: 'authority_changed' }); }
    }, error => { settled(); if (!finished) { finished = true; rejectPublic(error); } });
    return result;
  };
  const suspend = () => {
    if (suspended) return;
    suspended = true;
    for (const type of types) connection?.removeEventListener?.(type, connectionEvent);
    browser?.removeEventListener?.('offline', browserEvent); browser?.removeEventListener?.('online', browserEvent);
    notify();
  };
  const resume = () => {
    if (!suspended) return;
    suspended = false; browserOffline = browser?.navigator?.onLine === false;
    for (const type of types) connection?.addEventListener?.(type, connectionEvent);
    browser?.addEventListener?.('offline', browserEvent); browser?.addEventListener?.('online', browserEvent);
    notify(); observe();
  };
  const dispose = () => {
    for (const type of types) connection?.removeEventListener?.(type, connectionEvent);
    browser?.removeEventListener?.('offline', browserEvent); browser?.removeEventListener?.('online', browserEvent);
    notify(); listeners.clear(); wireListeners.clear(); // Raw occupancy intentionally survives disposal.
  };
  observe(); // Observe typed edges before the card/editor is ever mounted.
  return { snapshot, observe, current, available, call, occupied: () => raw !== null,
    subscribeWire: listener => { wireListeners.add(listener); return () => wireListeners.delete(listener); },
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); }, invalidate: notify, suspend, resume, dispose };
}

// Provenance: ha-tools-shared shared/ha-tools-card-layout.js 1.0.4 SHA256 d20f816edec8c73720bcc5c4726f1997be417d1387d1d00f165248f4156010bd
// HA_CARD_LAYOUT_START
// HA Tools card layout DB1 1.0.4 (ha-tools-shared shared/ha-tools-card-layout.js):
// variants, sections grid, appearance, tap/hold/double actions, small-card
// summary rendering, full-card dialog, ha-form editor schema and guarded
// registration. Vendored inside each consumer's closure, never a window API.
//
// Contract for consumers (one card):
//   const L = createCardLayoutV1();
//   setConfig(raw)      { this._raw = raw; this._layout = L.normalizeCardLayoutConfig(raw, SPEC); }
//   getGridOptions()    { return L.cardGridOptions(this._layout, SPEC); }
//   getCardSize()       { return L.cardSize(this._layout, SPEC); }
//   render small        root.innerHTML = `<style>${L.layoutCss}</style>` +
//                         L.renderSummary(this._layout, SPEC.summary(hass, this._layout), esc);
//                       L.bindCardActions(root.querySelector('[data-hat-open]'), {
//                         tap: () => L.fireTapAction(this, L.tapAction(this._layout), {tagName, config: L.fullConfigFor(this._raw), hass}),
//                         hold: ..., doubleTap: ... });
//   full card         reads showTitle(config): false inside the full-card dialog, where
//                       only the card's own title text is hidden (actions, status stay).
//   `variant` absent (normalized.variant === null) means the tool's own legacy
//   rendering and SPEC.fullGrid: existing YAML must render exactly as before.
//   Persist the raw config; the normalized object is runtime-only.
//
// State colours (1.0.4, one rule for the portfolio): ok and idle colour only
// the icon. warn and error also tint the card background with the theme's
// --warning-color / --error-color at STATE_TINT % over the card background
// (a translucent layer, so `flat` tints whatever is behind it the same way);
// text on a tinted card keeps >= 4.5:1 in HA's light and dark themes.
// accent: theme opts out (theme colour instead of state colour). Themes and
// card-mod override the layer with --ha-tools-warn-tint / --ha-tools-error-tint.
// Tools must not add their own state background on top of it.
// Compact (1.0.4): its height does not depend on width or the user's role.
// Every line is one line with an ellipsis and its full text in `title`;
// action buttons never wrap; when quick actions are configured but none is
// offered to this user (e.g. administrator-only actions for a household
// member) the empty action row keeps its height. The one exception is a
// notice (summary.notice, e.g. a missing entity): it wraps below the lines,
// because a warning cut by an ellipsis hides what to do.
// Missing entities (1.0.4): entityRefs / missingEntities / missingEntityNotice
// name an entity of the card's own YAML that no longer exists, with the
// editor's label of its field (never the raw key such as `tap_entity`).
function createCardLayoutV1() {
  // Not named VERSION: frontend publish checks take a plugin's own version from
  // a version constant of that name in the asset, and this module is vendored into plugins.
  const LAYOUT_VERSION = '1.0.4';
  const VARIANTS = ['button', 'tile', 'compact', 'full'];
  const TAP_KINDS = ['full', 'more-info', 'navigate'];
  const GESTURE_KINDS = ['none', 'full', 'more-info', 'navigate'];
  const APPEARANCES = ['card', 'flat', 'pill'];
  const ACCENTS = ['state', 'theme'];
  const STATES = ['ok', 'warn', 'error', 'idle'];
  const BOOLEANS = ['show_header', 'show_help', 'show_support', 'show_icon', 'show_name', 'show_state'];
  const MAX_QUICK_ACTIONS = 3;
  const BASE_DEFAULTS = {show_header:true, show_help:true, show_support:true, show_icon:true, show_name:true,
    show_state:true, appearance:'card', accent:'state', tap_target:'full', hold_action:'none', double_tap_action:'none'};
  const GRID = {
    button: {columns:6, rows:1, min_columns:3, min_rows:1, max_rows:1},
    tile: {columns:6, rows:1, min_columns:3, min_rows:1, max_rows:2},
    compact: {columns:12, rows:'auto', min_rows:2, min_columns:6},
  };
  const DEFAULT_FULL_GRID = {columns:12, min_rows:3, min_columns:6};
  // Shared by layoutCss and estimateRows: every text line is nowrap+ellipsis
  // and actions never wrap, so heights do not depend on the card width.
  const METRICS = {row:56, gap:8, pad:8, icon:36, line:20, small:16, action:36, lineGap:4};
  // Button and tile wider than 140 px follow Bubble Card's button (measured on
  // a live dashboard): 42 px icon circle, 24 px glyph, 10 px to the text, 13/18
  // name, 12/18 state at 70 % opacity, 16 px after the text.
  const BUTTON = {icon:42, glyph:24, textGap:10, name:13, state:12, line:18, end:16, stateOpacity:0.7};
  // Background tint of warn and error cards, in % of the state colour.
  const STATE_TINT = 16;
  const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;
  const ICON = /^[a-z0-9-]+:[a-z0-9-]+$/;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const copy = value => Array.isArray(value) ? value.map(copy) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)])) : value;
  const label = (value, language) => {
    if (value && typeof value === 'object') return String(String(language).startsWith('pl') ? value.pl ?? value.en ?? '' : value.en ?? value.pl ?? '');
    return value == null ? '' : String(value);
  };
  const validPath = value => typeof value === 'string' && value.length <= 512 && /^\/(?!\/)[^\s\\\u0000-\u001f\u007f]*$/.test(value);

  // ---- spec ---------------------------------------------------------------
  function checkSpec(spec = {}) {
    if (!spec || typeof spec !== 'object') throw new TypeError('card layout spec must be an object');
    const tabs = spec.tabs || [];
    if (!Array.isArray(tabs) || new Set(tabs).size !== tabs.length || tabs.some(id => typeof id !== 'string' || !id)) throw new TypeError('spec.tabs must be unique tab ids');
    if (spec.defaultTab !== undefined && !tabs.includes(spec.defaultTab)) throw new TypeError('spec.defaultTab must be one of spec.tabs');
    const variants = spec.variants || VARIANTS;
    if (!Array.isArray(variants) || !variants.length || variants.some(v => !VARIANTS.includes(v))) throw new TypeError('spec.variants must be a subset of ' + VARIANTS.join(', '));
    const quick = spec.quickActions || [];
    if (!Array.isArray(quick) || new Set(quick.map(a => a?.id)).size !== quick.length || quick.some(a => typeof a?.id !== 'string' || !a.id)) throw new TypeError('spec.quickActions must have unique ids');
    for (const [key, scope] of Object.entries(spec.scope || {})) {
      if (!['entity', 'area', 'select', 'text'].includes(scope?.selector)) throw new TypeError(`spec.scope.${key}.selector must be entity / area / select / text`);
      if (scope.selector === 'select' && !Array.isArray(scope.options)) throw new TypeError(`spec.scope.${key}.options must be a list`);
    }
    return {tabs, variants, quick, defaults:{...BASE_DEFAULTS, ...(spec.defaults || {})}, lenient:new Set(spec.lenientKeys || [])};
  }
  const defaultQuickActions = s => s.quick.filter(a => a.default === true).map(a => a.id).slice(0, MAX_QUICK_ACTIONS);
  const defaultTabFor = (spec, visible) => spec.defaultTab !== undefined && visible.includes(spec.defaultTab) ? spec.defaultTab : visible[0];

  // ---- normalization ------------------------------------------------------
  // Throws only for keys this module introduces. Keys listed in
  // spec.lenientKeys existed in the tool before DB1: an invalid value falls
  // back to the default exactly as the tool tolerated it. `title` never throws.
  function normalizeCardLayoutConfig(config, spec = {}) {
    if (config === undefined) config = {};
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Invalid configuration: expected an object');
    const s = checkSpec(spec);
    const out = {...config};
    const fail = (key, message) => { if (!s.lenient.has(key)) throw new Error(`${key}: ${message}`); return undefined; };
    const given = key => own(config, key) && config[key] !== undefined;

    // Variant. compact:true is the legacy flag; spec.legacyCompact keeps the
    // tool's old compact rendering (variant stays null, config.compact passes through).
    let variant = null;
    if (given('variant')) {
      variant = s.variants.includes(config.variant) ? config.variant : fail('variant', `expected one of ${s.variants.join(' / ')}`) ?? null;
    } else if (config.compact === true && !spec.legacyCompact && s.variants.includes('compact')) variant = 'compact';
    out.variant = variant;

    for (const key of BOOLEANS) out[key] = given(key) ? (typeof config[key] === 'boolean' ? config[key] : fail(key, 'expected true or false') ?? s.defaults[key]) : s.defaults[key];
    out.appearance = given('appearance') ? (APPEARANCES.includes(config.appearance) ? config.appearance : fail('appearance', 'expected card / flat / pill') ?? s.defaults.appearance) : s.defaults.appearance;
    out.accent = given('accent') ? (ACCENTS.includes(config.accent) ? config.accent : fail('accent', 'expected state / theme') ?? s.defaults.accent) : s.defaults.accent;
    if (given('icon') && !(typeof config.icon === 'string' && ICON.test(config.icon))) { fail('icon', 'expected an icon such as mdi:shield'); delete out.icon; }
    if (given('name') && typeof config.name !== 'string') { fail('name', 'expected text'); delete out.name; }
    if (given('title') && typeof config.title !== 'string' && typeof config.title !== 'number') delete out.title;

    // Entity and path used by tap/hold/double. spec.entityKey names a legacy
    // key (EO: `entity`) read when tap_entity is absent.
    const entity = given('tap_entity') ? config.tap_entity : spec.entityKey && given(spec.entityKey) ? config[spec.entityKey] : undefined;
    out.tap_entity = null;
    if (entity !== undefined) {
      if (typeof entity === 'string' && ENTITY_ID.test(entity)) out.tap_entity = entity;
      else if (given('tap_entity')) fail('tap_entity', 'expected an entity id such as sensor.example');
    }
    out.navigation_path = null;
    if (given('navigation_path')) {
      if (validPath(config.navigation_path)) out.navigation_path = config.navigation_path;
      else fail('navigation_path', 'expected a Home Assistant path starting with a single /');
    }
    const gesture = (key, kinds) => {
      if (!given(key)) return s.defaults[key];
      let value = config[key];
      if (typeof value === 'string' && value.startsWith('/') && kinds === TAP_KINDS) {
        // DH/Baby shipped `tap_target: /panel` before DB1.
        return validPath(value) ? {action:'navigate', navigation_path:value} : fail(key, 'path must start with a single /') ?? s.defaults[key];
      }
      if (typeof value === 'string' && spec.tapAliases && own(spec.tapAliases, value)) value = spec.tapAliases[value];
      if (typeof value === 'string') return kinds.includes(value) ? value : fail(key, `expected one of ${kinds.join(' / ')}`) ?? s.defaults[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && kinds.includes(value.action)) {
        if (value.entity !== undefined && !(typeof value.entity === 'string' && ENTITY_ID.test(value.entity))) return fail(key, 'entity must be an entity id') ?? s.defaults[key];
        if (value.navigation_path !== undefined && !validPath(value.navigation_path)) return fail(key, 'navigation_path must start with a single /') ?? s.defaults[key];
        return {...value};
      }
      return fail(key, `expected one of ${kinds.join(' / ')}`) ?? s.defaults[key];
    };
    out.tap_target = gesture('tap_target', TAP_KINDS);
    out.hold_action = gesture('hold_action', GESTURE_KINDS);
    out.double_tap_action = gesture('double_tap_action', GESTURE_KINDS);
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) {
      const kind = typeof out[key] === 'string' ? out[key] : out[key].action;
      if (kind === 'more-info' && !(out[key].entity || out.tap_entity)) fail(key, 'more-info needs tap_entity');
      if (kind === 'navigate' && !(out[key].navigation_path || out.navigation_path)) fail(key, 'navigate needs navigation_path');
    }

    // Tabs exist only for tools that declare them; otherwise the keys pass through.
    if (s.tabs.length) {
      let visible = s.tabs;
      if (given('tabs')) {
        const tabs = config.tabs;
        if (Array.isArray(tabs) && tabs.length && new Set(tabs).size === tabs.length && tabs.every(id => s.tabs.includes(id))) visible = [...tabs];
        else fail('tabs', `expected a non-empty list of unique tabs from ${s.tabs.join(', ')}`);
      }
      out.tabs = visible;
      out.default_tab = defaultTabFor(spec, visible);
      if (given('default_tab')) {
        if (visible.includes(config.default_tab)) out.default_tab = config.default_tab;
        else fail('default_tab', `must be one of the visible tabs (${visible.join(', ')})`);
      }
    }

    if (s.quick.length) {
      out.quick_actions = defaultQuickActions(s);
      if (given('quick_actions')) {
        const ids = config.quick_actions, known = s.quick.map(a => a.id);
        if (Array.isArray(ids) && ids.length <= MAX_QUICK_ACTIONS && new Set(ids).size === ids.length && ids.every(id => known.includes(id))) out.quick_actions = [...ids];
        else fail('quick_actions', `expected up to ${MAX_QUICK_ACTIONS} unique actions from ${known.join(', ')}`);
      }
    }

    for (const [key, scope] of Object.entries(spec.scope || {})) {
      if (!given(key)) continue;
      const value = config[key], list = Array.isArray(value) ? value : [value];
      const ok = (scope.multiple ? Array.isArray(value) : !Array.isArray(value)) && list.every(item =>
        scope.selector === 'entity' ? typeof item === 'string' && ENTITY_ID.test(item) && (!scope.domain || item.startsWith(scope.domain + '.'))
          : scope.selector === 'select' ? scope.options.some(option => (option?.value ?? option) === item)
            : typeof item === 'string' && item.length > 0);
      // A lenient (pre-DB1) scope key keeps the tool's own handling of its value.
      if (!ok) fail(key, `invalid ${scope.selector}${scope.multiple ? ' list' : ''}`);
    }
    return out;
  }

  // ---- grid ---------------------------------------------------------------
  function cardGridOptions(normalized, spec = {}, state = {}) {
    const variant = normalized?.variant ?? null;
    if (state.expanded !== true && GRID[variant]) return {...GRID[variant]};
    if (variant === null && normalized?.compact === true && spec.legacyCompact?.grid) return {...spec.legacyCompact.grid};
    return {...(spec.fullGrid || DEFAULT_FULL_GRID)};
  }
  function cardSize(normalized, spec = {}, state = {}) {
    const variant = normalized?.variant ?? null;
    if (state.expanded !== true && (variant === 'button' || variant === 'tile')) return 1;
    if (state.expanded !== true && variant === 'compact') return spec.compactCardSize ?? 3;
    if (variant === null && normalized?.compact === true && spec.legacyCompact?.cardSize) return spec.legacyCompact.cardSize;
    return spec.fullCardSize ?? 6;
  }
  // Rows the small variant needs in a sections grid (56 px rows, 8 px gaps).
  function estimateRows(variant, shape = {}) {
    const m = METRICS;
    let height;
    if (variant === 'button' || variant === 'tile') height = m.row;
    else if (variant === 'compact') {
      height = m.pad * 2 + m.icon;
      if (shape.secondary) height += m.lineGap + m.line;
      if (Math.min(shape.actions || 0, MAX_QUICK_ACTIONS) > 0) height += m.lineGap + m.action;
    } else return null;
    return Math.max(1, Math.ceil((height + m.gap) / (m.row + m.gap)));
  }

  // ---- actions ------------------------------------------------------------
  // Descriptor: {kind:'open-full'|'more-info'|'navigate'|'none', entityId?, path?}
  function tapAction(normalized, which = 'tap') {
    const key = which === 'hold' ? 'hold_action' : which === 'double_tap' ? 'double_tap_action' : 'tap_target';
    const value = normalized?.[key] ?? (key === 'tap_target' ? 'full' : 'none');
    const kind = typeof value === 'string' ? value : value?.action;
    if (kind === 'more-info') {
      const entityId = value?.entity || normalized.tap_entity;
      return entityId ? {kind:'more-info', entityId} : {kind:'none'};
    }
    if (kind === 'navigate') {
      const path = value?.navigation_path || normalized.navigation_path;
      return validPath(path) ? {kind:'navigate', path} : {kind:'none'};
    }
    if (kind === 'full') return {kind:'open-full'};
    return {kind:'none'};
  }
  // Dispatches HA's own frontend events; never calls services. Returns true
  // when handled. 'open-full' needs fullCard = {tagName, config, hass?, title?, language?};
  // the dialog title is the small card's name, title or tool name (displayNameFor).
  function fireTapAction(host, descriptor, fullCard) {
    const win = host?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!win || !descriptor) return false;
    const Custom = win.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
    if (descriptor.kind === 'more-info' && typeof descriptor.entityId === 'string' && ENTITY_ID.test(descriptor.entityId)) {
      host.dispatchEvent(new Custom('hass-more-info', {detail:{entityId:descriptor.entityId}, bubbles:true, composed:true}));
      return true;
    }
    if (descriptor.kind === 'navigate' && validPath(descriptor.path)) {
      win.history.pushState(null, '', descriptor.path);
      win.dispatchEvent(new Custom('location-changed', {detail:{replace:false}}));
      return true;
    }
    if (descriptor.kind === 'open-full' && fullCard?.tagName) return !!openFullCardDialog(host, fullCard.tagName, fullCard.config, fullCard);
    return false;
  }
  // Pointer, click and keyboard (Enter/Space) on the [data-hat-open] element.
  // Without a doubleTap handler a tap fires immediately.
  function bindCardActions(element, handlers = {}, options = {}) {
    const holdMs = options.holdMs ?? 500, doubleMs = options.doubleMs ?? 250;
    let holdTimer = null, tapTimer = null, held = false;
    const clearHold = () => { if (holdTimer !== null) clearTimeout(holdTimer); holdTimer = null; };
    const tap = () => {
      if (!handlers.doubleTap) { handlers.tap?.(); return; }
      if (tapTimer !== null) { clearTimeout(tapTimer); tapTimer = null; handlers.doubleTap(); return; }
      tapTimer = setTimeout(() => { tapTimer = null; handlers.tap?.(); }, doubleMs);
    };
    const down = event => {
      if (!handlers.hold || (event.button !== undefined && event.button !== 0)) return;
      held = false; clearHold();
      holdTimer = setTimeout(() => { holdTimer = null; held = true; handlers.hold(); }, holdMs);
    };
    const click = event => { clearHold(); if (held) { held = false; event.preventDefault?.(); return; } tap(); };
    const key = event => {
      if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault?.(); handlers.tap?.();
    };
    const menu = event => { if (handlers.hold) event.preventDefault?.(); };
    const listeners = [['pointerdown', down], ['pointerup', clearHold], ['pointercancel', clearHold], ['pointerleave', clearHold], ['click', click], ['keydown', key], ['contextmenu', menu]];
    for (const [type, fn] of listeners) element.addEventListener(type, fn);
    return () => { clearHold(); if (tapTimer !== null) clearTimeout(tapTimer); tapTimer = null; for (const [type, fn] of listeners) element.removeEventListener(type, fn); };
  }
  // The config given to the full card inside the dialog: same tool settings,
  // full layout, no small-card keys (prevents a dialog opening a dialog).
  // The dialog header already shows the title, so show_title: false asks the
  // card to hide only its own title text; its header actions and status stay.
  // show_header is never set here: an explicit value in the YAML passes through.
  // A card that ignores show_title shows the title twice, which is harmless.
  function fullConfigFor(config = {}) {
    const out = copy(config);
    for (const key of ['compact', 'tap_target', 'tap_entity', 'navigation_path', 'hold_action', 'double_tap_action', 'appearance', 'accent', 'show_icon', 'show_name', 'show_state', 'icon', 'name', 'quick_actions']) delete out[key];
    out.variant = 'full';
    out.show_title = config?.show_title === true;
    return out;
  }
  // Whether a card shows its own title text (false only for show_title: false).
  const showTitle = config => config?.show_title !== false;
  // The full-card dialog title of a small card: its `name`, then its `title`,
  // then the tool's name, as renderSummary writes it on the [data-hat-open]
  // element; '' when absent.
  function displayNameFor(host) {
    const el = host?.shadowRoot?.querySelector?.('[data-hat-open][data-hat-name]');
    return el ? el.getAttribute('data-hat-name') || '' : '';
  }

  // ---- full card dialog ---------------------------------------------------
  const DIALOG_TAG = 'ha-tools-full-card-dialog-v1';
  // Behaviour revision of the dialog element. A window defines the element
  // once; when an older bundle defined it first, this copy uses its own tag
  // (DIALOG_TAG-r<revision>) instead of the older behaviour.
  const DIALOG_REVISION = 2;
  const DIALOG_CSS = `:host{position:fixed;inset:0;z-index:8;pointer-events:none}
dialog{pointer-events:auto;box-sizing:border-box;inline-size:min(calc(100vw - 32px),960px);max-inline-size:none;max-block-size:calc(100dvh - 32px);padding:0;border:var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--divider-color,#e0e0e0));border-radius:var(--ha-dialog-border-radius,var(--ha-card-border-radius,12px));background:var(--ha-dialog-surface-background,var(--card-background-color,#fff));color:var(--primary-text-color,#212121);overflow:hidden;display:flex;flex-direction:column}
dialog:not([open]){display:none}
dialog::backdrop{background:var(--ha-dialog-scrim-color,var(--dialog-backdrop-color,rgba(0,0,0,.32)))}
header{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;border-block-end:1px solid var(--divider-color,#e0e0e0)}
h2{flex:1;min-inline-size:0;margin:0;font-size:18px;line-height:24px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button{display:grid;place-items:center;inline-size:44px;block-size:44px;padding:0;border:0;border-radius:50%;background:transparent;color:inherit;font:inherit;cursor:pointer}
button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:2px}
.body{overflow:auto;overscroll-behavior:contain;padding:8px;min-block-size:0}
[data-hat-guard]{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;opacity:0}
@media (max-width:599px){dialog{inline-size:100vw;block-size:100dvh;max-block-size:100dvh;margin:0;border:0;border-radius:0}}`;
  // Sequential focus order of a subtree, across open shadow roots and slots
  // (flat tree order). Hidden, disabled and inert elements are skipped.
  function tabbableElements(root) {
    const out = [];
    const visible = el => typeof el.checkVisibility === 'function' ? el.checkVisibility({visibilityProperty:true, checkVisibilityCSS:true}) : el.getClientRects?.().length > 0;
    const tabbable = el => el.tabIndex >= 0 && el.disabled !== true && !el.matches?.(':disabled') && !el.inert && !el.hasAttribute?.('data-hat-guard') && visible(el);
    const children = node => {
      if (node.shadowRoot) return [...node.shadowRoot.children];
      if (node.localName === 'slot' && typeof node.assignedElements === 'function') {
        const assigned = node.assignedElements({flatten:true});
        if (assigned.length) return assigned;
      }
      return [...(node.children || [])];
    };
    const visit = node => { for (const el of children(node)) { if (el.inert) continue; if (tabbable(el)) out.push(el); visit(el); } };
    visit(root);
    return out;
  }
  // Where Tab / Shift+Tab must move focus so it never leaves the modal dialog;
  // null lets the browser move it. `inside` = focus is in the dialog,
  // `active` = the deepest focused element, `list` = tabbableElements(dialog).
  function tabTrapTarget({shift = false, inside = true, active = null, list = []} = {}) {
    if (!list.length) return null;
    const first = list[0], last = list[list.length - 1];
    if (!inside) return shift ? last : first;
    if (!shift && active === last) return first;
    if (shift && active === first) return last;
    return null;
  }
  // Where focus goes when the dialog closes: the opener while it is still in
  // the page; after the small card re-rendered (opener replaced), the
  // [data-hat-open] element of the same card, then the card itself.
  function returnTarget(opener, host) {
    if (opener?.isConnected) return opener;
    if (!host?.isConnected) return null;
    const open = host.shadowRoot?.querySelector?.('[data-hat-open]');
    return open?.isConnected ? open : host;
  }
  // Focused elements from the document down through open shadow roots.
  function activeChain(doc) {
    const chain = [];
    for (let a = doc.activeElement; a; a = a.shadowRoot?.activeElement) chain.push(a);
    return chain;
  }
  // True when `el` sits inside an open modal <dialog> other than `own`.
  function inOtherModal(el, own) {
    for (let n = el; n; n = n.parentNode || n.host) if (n !== own && n.localName === 'dialog' && n.matches?.(':modal')) return true;
    return false;
  }
  // Defined once per window, whichever bundle loads first.
  function defineFullCardDialog(win) {
    const existing = win.customElements.get(DIALOG_TAG);
    if (existing && (existing.haToolsRevision || 0) >= DIALOG_REVISION) return DIALOG_TAG;
    const tag = existing ? `${DIALOG_TAG}-r${DIALOG_REVISION}` : DIALOG_TAG;
    if (win.customElements.get(tag)) return tag;
    win.customElements.define(tag, class extends win.HTMLElement {
      static get haToolsRevision() { return DIALOG_REVISION; }
      open({tagName, config, hass, title, language, opener, host}) {
        const doc = this.ownerDocument, view = doc.defaultView, pl = String(language || '').startsWith('pl');
        const root = this.shadowRoot || this.attachShadow({mode:'open'});
        root.innerHTML = `<style>${DIALOG_CSS}</style><dialog aria-labelledby="t" aria-modal="true"><header><h2 id="t"></h2><button type="button" data-close autofocus><ha-icon icon="mdi:close" aria-hidden="true"></ha-icon></button></header><div class="body"></div><span data-hat-guard tabindex="0" aria-hidden="true"></span></dialog>`;
        root.querySelector('h2').textContent = title ? String(title) : '';
        const close = root.querySelector('[data-close]');
        close.setAttribute('aria-label', pl ? 'Zamknij' : 'Close');
        const card = doc.createElement(tagName);
        card.setConfig(copy(config || {}));
        if (hass) card.hass = hass;
        root.querySelector('.body').append(card);
        this._card = card; this._opener = opener || null; this._host = host || null;
        this._id = Math.random().toString(36).slice(2);
        this._popstate = () => { if (view.history.state?.haToolsFullCard !== this._id) this.close(true); };
        const dialog = root.querySelector('dialog');
        dialog.addEventListener('cancel', event => { event.preventDefault(); this.close(); });
        close.addEventListener('click', () => this.close());
        // Focus trap: Tab after the last control and Shift+Tab before the close
        // button wrap around, so focus never reaches the page or browser chrome.
        // A dialog Home Assistant opens on top (more-info from a row in the
        // full card) keeps its own focus; ours resumes when it closes.
        this._keydown = event => {
          if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
          const chain = activeChain(doc), active = chain[chain.length - 1] || null, inside = chain.includes(this);
          if (!inside && inOtherModal(active, dialog)) return;
          const target = tabTrapTarget({shift:event.shiftKey, inside, active, list:tabbableElements(dialog)});
          if (target) { event.preventDefault(); target.focus(); }
        };
        this._lastFocus = null;
        dialog.addEventListener('focusin', event => { this._lastFocus = event.composedPath()[0] || null; });
        this._dialogClosed = () => setTimeout(() => {
          if (!this._id) return;
          const chain = activeChain(doc), active = chain[chain.length - 1] || null;
          if (chain.includes(this) || inOtherModal(active, dialog)) return;
          (this._lastFocus?.isConnected ? this._lastFocus : close).focus({preventScroll:true});
        }, 0);
        // Navigation from inside the full card leaves the dialog behind.
        this._href = view.location.href;
        this._location = () => { if (view.location.href !== this._href) this.close(true); };
        root.querySelector('[data-hat-guard]').addEventListener('focus', () => close.focus());
        doc.addEventListener('keydown', this._keydown, true);
        view.history.pushState({...(view.history.state || {}), haToolsFullCard:this._id}, '', view.location.href);
        view.addEventListener('popstate', this._popstate);
        view.addEventListener('location-changed', this._location);
        view.addEventListener('dialog-closed', this._dialogClosed);
        dialog.showModal();
        this._setBackground(true);
        if (root.activeElement !== close) close.focus();
        return this;
      }
      // The page behind the modal is inert and hidden from assistive technology
      // while it is open; only what this dialog changed is restored. Mounted in
      // Home Assistant's root, that is the branch holding the page and the
      // opener plus the other body children; HA's own dialogs mounted beside
      // it stay usable, so more-info opened from the full card works.
      _backgroundTargets() {
        const doc = this.ownerDocument, mount = this.parentNode;
        const skip = el => el === this || el.inert || ['script', 'style', 'link', 'template', 'meta'].includes(el.localName);
        if (!mount || mount === doc.body) return [...doc.body.children].filter(el => !skip(el));
        let branch = null;
        for (let n = this._opener; n; n = n.parentNode || n.host) if (n.parentNode === mount) { branch = n; break; }
        return [...[...mount.children].filter(el => !skip(el) && (el === branch || el.localName === 'home-assistant-main')),
          ...[...doc.body.children].filter(el => el !== mount.host && !skip(el))];
      }
      _setBackground(hidden) {
        if (hidden) {
          this._background = [];
          for (const el of this._backgroundTargets()) {
            this._background.push([el, el.getAttribute('aria-hidden')]);
            el.inert = true; el.setAttribute('aria-hidden', 'true');
          }
          return;
        }
        for (const [el, aria] of this._background || []) {
          el.inert = false;
          if (aria === null) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', aria);
        }
        this._background = [];
      }
      set hass(value) { if (this._card) this._card.hass = value; }
      get card() { return this._card || null; }
      disconnectedCallback() { if (this._id) this.close(true); }
      close(fromHistory = false) {
        if (!this._id) return;
        const doc = this.ownerDocument, view = doc.defaultView, id = this._id;
        this._id = null;
        view.removeEventListener('popstate', this._popstate);
        view.removeEventListener('location-changed', this._location);
        view.removeEventListener('dialog-closed', this._dialogClosed);
        doc.removeEventListener('keydown', this._keydown, true);
        this._setBackground(false);
        this.shadowRoot?.querySelector('dialog')?.close();
        if (!fromHistory && view.history.state?.haToolsFullCard === id) view.history.back();
        this.remove();
        returnTarget(this._opener, this._host)?.focus({preventScroll:true});
        this.dispatchEvent(new view.CustomEvent('closed'));
      }
    });
    return tag;
  }
  const openDialogs = new WeakMap();
  // Native <dialog>.showModal() plus a focus trap and an inert page behind it:
  // Tab wraps inside, Esc and browser back close it, focus returns to the
  // opener, full-screen sheet below 600 px. Forward hass with handle.hass = hass.
  // Mounted where Home Assistant mounts its own dialogs (the home-assistant
  // shadow root; document.body elsewhere), so the frontend events of the full
  // card (hass-more-info, hass-action, show-dialog, hass-notification,
  // context-request ...) reach HA's root listeners on their normal path.
  // The title is the small card's name, then its title, then the tool's name
  // (displayNameFor), then options.title, then the config's title.
  function openFullCardDialog(host, tagName, fullConfig, options = {}) {
    const doc = host.ownerDocument, win = doc.defaultView;
    const current = openDialogs.get(host);
    if (current?.isConnected) return current;
    const element = doc.createElement(defineFullCardDialog(win));
    const ha = doc.querySelector('home-assistant');
    (ha?.shadowRoot || doc.body).append(element);
    const opener = options.opener || host.shadowRoot?.activeElement || host;
    try {
      element.open({tagName, config:fullConfig, hass:options.hass ?? host.hass ?? host._hass,
        title:displayNameFor(host) || options.title || fullConfig?.title, language:options.language ?? (host.hass ?? host._hass)?.language, opener, host});
    } catch (error) { element.remove(); throw error; }
    openDialogs.set(host, element);
    element.addEventListener('closed', () => { if (openDialogs.get(host) === element) openDialogs.delete(host); });
    return element;
  }

  // ---- appearance and small-card rendering --------------------------------
  // Inline custom properties for the .hat-l root. Theme and card-mod users
  // override --ha-tools-* on the card host; defaults produce no overrides.
  function appearanceVars(normalized = {}) {
    const vars = {};
    if (normalized.appearance === 'pill') vars['--hat-l-radius'] = 'var(--ha-tools-card-radius,999px)';
    if (normalized.appearance === 'flat') {
      vars['--hat-l-bg'] = 'var(--ha-tools-card-background,transparent)';
      vars['--hat-l-border'] = 'var(--ha-tools-card-border,none)';
      vars['--hat-l-shadow'] = 'var(--ha-tools-card-box-shadow,none)';
    }
    if (normalized.accent === 'theme') {
      vars['--hat-l-accent'] = 'var(--ha-tools-accent,var(--primary-color,#03a9f4))';
      vars['--hat-l-glyph'] = 'var(--hat-l-accent)';
      vars['--hat-l-tint'] = 'transparent';
    }
    return vars;
  }
  const styleAttr = vars => Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';');
  const m = METRICS, b = BUTTON;
  const layoutCss = `.hat-l{container-type:inline-size;box-sizing:border-box;min-inline-size:0;block-size:100%;overflow:hidden;font:inherit;color:var(--primary-text-color,#212121);
--hat-l-state:var(--secondary-text-color,#727272);
--hat-l-bg:var(--ha-tools-card-background,var(--ha-card-background,var(--card-background-color,#fff)));
--hat-l-border:var(--ha-tools-card-border,var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--divider-color,#e0e0e0)));
--hat-l-radius:var(--ha-tools-card-radius,var(--ha-card-border-radius,12px));
--hat-l-shadow:var(--ha-tools-card-box-shadow,var(--bubble-button-box-shadow,var(--bubble-box-shadow,var(--ha-card-box-shadow,none))));
--hat-l-pill-h:var(--ha-tools-pill-height,${m.row}px);
--hat-l-accent:var(--ha-tools-accent,var(--hat-l-state));
--hat-l-icon-bg:var(--ha-tools-icon-background,var(--bubble-button-icon-background-color,var(--bubble-icon-background-color,var(--secondary-background-color,#e5e5e5))));
--hat-l-glyph:var(--ha-tools-icon-color,var(--bubble-icon-color,var(--primary-text-color,#212121)));
background:var(--hat-l-bg);border:var(--hat-l-border);border-radius:var(--hat-l-radius);box-shadow:var(--hat-l-shadow);display:flex;align-items:center;gap:8px;padding:0 ${m.pad}px}
.hat-l[data-state=ok]{--hat-l-state:var(--success-color,#43a047)}
.hat-l[data-state=warn]{--hat-l-state:var(--warning-color,#ffa600)}
.hat-l[data-state=error]{--hat-l-state:var(--error-color,#db4437)}
.hat-l[data-state=idle]{--hat-l-state:var(--disabled-text-color,var(--secondary-text-color,#727272))}
.hat-l[data-state=warn],.hat-l[data-state=error]{--hat-l-glyph:var(--hat-l-accent)}
.hat-l[data-state=warn]{--hat-l-tint:var(--ha-tools-warn-tint,color-mix(in srgb,var(--hat-l-state) ${STATE_TINT}%,transparent))}
.hat-l[data-state=error]{--hat-l-tint:var(--ha-tools-error-tint,color-mix(in srgb,var(--hat-l-state) ${STATE_TINT}%,transparent))}
.hat-l[data-state=warn],.hat-l[data-state=error]{background:linear-gradient(var(--hat-l-tint),var(--hat-l-tint)),var(--hat-l-bg)}
.hat-l[data-variant=compact][data-state=warn] .hat-l-line,.hat-l[data-variant=compact][data-state=error] .hat-l-line,.hat-l[data-state=warn] .hat-l-summary,.hat-l[data-state=error] .hat-l-summary{color:color-mix(in srgb,var(--primary-text-color,#212121) 80%,transparent)}
.hat-l[data-variant=button]{block-size:var(--hat-l-pill-h)}
.hat-l-main{flex:1 1 auto;min-inline-size:0;display:flex;align-items:center;gap:${b.textGap}px;align-self:stretch;cursor:pointer;border-radius:inherit;outline:none;-webkit-tap-highlight-color:transparent;user-select:none}
.hat-l-main:focus-visible,.hat-l button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:-2px}
.hat-l-icon{flex:none;display:grid;place-items:center;inline-size:${m.icon}px;block-size:${m.icon}px;border-radius:50%;color:var(--hat-l-accent);background:color-mix(in srgb,var(--hat-l-accent) 18%,transparent);--mdc-icon-size:22px}
.hat-l-text{flex:1 1 auto;min-inline-size:0;display:grid}
.hat-l-name,.hat-l-line,.hat-l-secondary{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-inline-size:0}
.hat-l-name{font-size:14px;line-height:${m.line}px;font-weight:500}
.hat-l-line{font-size:12px;line-height:${m.small}px;color:var(--secondary-text-color,#727272)}
.hat-l-value{font-weight:600;color:var(--primary-text-color,#212121)}
.hat-l[data-variant=button] .hat-l-icon,.hat-l[data-variant=tile] .hat-l-icon{inline-size:${b.icon}px;block-size:${b.icon}px;--mdc-icon-size:${b.glyph}px;color:var(--hat-l-glyph);background:var(--hat-l-icon-bg)}
.hat-l[data-variant=button] .hat-l-text,.hat-l[data-variant=tile] .hat-l-text{padding-inline-end:${b.end - m.pad}px}
.hat-l[data-variant=button] .hat-l-name,.hat-l[data-variant=tile] .hat-l-name{font-size:${b.name}px;line-height:${b.line}px;font-weight:600}
.hat-l[data-variant=button] .hat-l-line,.hat-l[data-variant=tile] .hat-l-line{font-size:${b.state}px;line-height:${b.line}px;color:var(--primary-text-color,#212121);opacity:${b.stateOpacity}}
.hat-l[data-variant=button] .hat-l-value,.hat-l[data-variant=tile] .hat-l-value{font-weight:400;color:inherit}
.hat-l-line .hat-l-secondary::before{content:" · "}
.hat-l-actions{flex:none;display:flex;flex-wrap:nowrap;gap:4px;min-inline-size:0}
.hat-l-actions button{display:inline-flex;align-items:center;justify-content:center;gap:6px;block-size:${m.action}px;min-inline-size:${m.action}px;padding:0 8px;border:0;border-radius:var(--ha-tools-action-radius,999px);background:color-mix(in srgb,var(--hat-l-accent) 14%,transparent);color:var(--primary-text-color,#212121);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;--mdc-icon-size:20px}
.hat-l-actions button:disabled{opacity:.5;cursor:default}
.hat-l[data-variant=button] .hat-l-actions button{padding:0;inline-size:${m.action}px;border-radius:50%}
.hat-l[data-variant=button] .hat-l-action-label{display:none}
.hat-l[data-variant=compact]{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:${m.lineGap}px;padding:${m.pad}px}
.hat-l[data-variant=compact] .hat-l-main{align-self:auto;block-size:${m.icon}px}
.hat-l[data-variant=compact] .hat-l-text{grid-template-columns:minmax(0,1fr) auto;column-gap:8px;align-items:baseline}
.hat-l[data-variant=compact] .hat-l-line{font-size:14px;line-height:${m.line}px;text-align:end}
.hat-l-summary{font-size:13px;line-height:${m.line}px;color:var(--secondary-text-color,#727272);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hat-l-notice{margin:0;font-size:13px;line-height:${m.line}px;color:var(--primary-text-color,#212121);white-space:normal;overflow-wrap:anywhere;min-inline-size:0}
.hat-l[data-variant=compact] .hat-l-actions button{flex:1 1 0;min-inline-size:0}
.hat-l[data-variant=compact] .hat-l-actions[data-hat-reserved]{block-size:${m.action}px}
@container (max-width:239px){.hat-l[data-variant=button] .hat-l-actions,.hat-l[data-variant=tile] .hat-l-actions,.hat-l[data-variant=button] .hat-l-line .hat-l-secondary,.hat-l[data-variant=tile] .hat-l-line .hat-l-secondary{display:none}.hat-l-action-label{display:none}}
@container (max-width:140px){.hat-l-name,.hat-l-line .hat-l-secondary,.hat-l[data-variant=button] .hat-l-actions,.hat-l[data-variant=tile] .hat-l-actions{display:none}.hat-l-main{gap:6px}.hat-l[data-variant=button] .hat-l-icon,.hat-l[data-variant=tile] .hat-l-icon{inline-size:${m.icon}px;block-size:${m.icon}px;--mdc-icon-size:22px}.hat-l[data-variant=button] .hat-l-text,.hat-l[data-variant=tile] .hat-l-text{padding-inline-end:0}.hat-l[data-variant=button] .hat-l-line,.hat-l[data-variant=tile] .hat-l-line{line-height:${m.small}px}}
@container (max-width:90px){.hat-l-icon{display:none}}`;

  function sanitizeSummary(summary = {}) {
    const text = value => value == null ? '' : typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
    return {
      icon: typeof summary.icon === 'string' && ICON.test(summary.icon) ? summary.icon : 'mdi:information-outline',
      name: text(summary.name), value: text(summary.value), secondary: text(summary.secondary), notice: text(summary.notice),
      state: STATES.includes(summary.state) ? summary.state : 'idle',
      actions: (Array.isArray(summary.actions) ? summary.actions : []).filter(a => a && typeof a.id === 'string' && a.id)
        .map(a => ({id:a.id, label:text(a.label) || a.id, icon:typeof a.icon === 'string' && ICON.test(a.icon) ? a.icon : '', disabled:a.disabled === true})),
    };
  }
  // Renders the button / tile / compact surface from one tool summary.
  // `esc` must escape & < > " ' (the tool's own HTML escaper). The
  // [data-hat-open] element is role=button tabindex=0: the consumer binds
  // bindCardActions() (click, hold, double tap, Enter and Space) to it, and
  // delegated clicks on [data-hat-action] buttons run quick actions.
  function renderSummary(normalized, summary, esc) {
    if (typeof esc !== 'function') throw new TypeError('renderSummary needs an HTML escape function');
    const n = normalized || {}, s = sanitizeSummary(summary);
    const variant = ['button', 'tile', 'compact'].includes(n.variant) ? n.variant : 'tile';
    const icon = typeof n.icon === 'string' && ICON.test(n.icon) ? n.icon : s.icon;
    const name = typeof n.name === 'string' && n.name ? n.name : s.name;
    // Dialog title: the card's name, then its title, then the tool's name.
    const title = (typeof n.title === 'string' || typeof n.title === 'number') ? String(n.title) : '';
    const dialogName = typeof n.name === 'string' && n.name ? n.name : title || s.name;
    const showIcon = n.show_icon !== false, showName = n.show_name !== false, showState = n.show_state !== false;
    const limit = variant === 'tile' ? 1 : MAX_QUICK_ACTIONS;
    const allowed = Array.isArray(n.quick_actions) ? n.quick_actions : null;
    const actions = (allowed ? allowed.map(id => s.actions.find(a => a.id === id)).filter(Boolean) : s.actions).slice(0, limit);
    const spoken = [name, s.value, s.secondary].filter(Boolean).join(', ');
    const style = styleAttr(appearanceVars(n));
    const compact = variant === 'compact', tip = text => compact && text ? ` title="${esc(text)}"` : '';
    const line = showState && (s.value || s.secondary) ? `<span class="hat-l-line"${tip(s.value)}>${s.value ? `<span class="hat-l-value">${esc(s.value)}</span>` : ''}${s.secondary && variant !== 'compact' ? `<span class="hat-l-secondary">${esc(s.secondary)}</span>` : ''}</span>` : '';
    const main = `<div class="hat-l-main" role="button" tabindex="0" data-hat-open data-hat-name="${esc(dialogName)}" aria-label="${esc(spoken || name || icon)}">`
      + (showIcon ? `<span class="hat-l-icon" aria-hidden="true"><ha-icon icon="${esc(icon)}"></ha-icon></span>` : '')
      + `<span class="hat-l-text">${showName && name ? `<span class="hat-l-name" title="${esc(name)}">${esc(name)}</span>` : ''}${line}</span></div>`;
    const summaryRow = variant === 'compact' && showState && s.secondary ? `<div class="hat-l-summary"${tip(s.secondary)}>${esc(s.secondary)}</div>` : '';
    // Compact only: the notice wraps (whole text visible); button and tile keep it in the tool's tooltip.
    const noticeRow = compact && s.notice ? `<p class="hat-l-notice" role="status">${esc(s.notice)}</p>` : '';
    const buttons = actions.length ? `<div class="hat-l-actions">${actions.map(a => `<button type="button" data-hat-action="${esc(a.id)}" aria-label="${esc(a.label)}"${variant === 'button' || compact ? ` title="${esc(a.label)}"` : ''}${a.disabled ? ' disabled' : ''}>${a.icon ? `<ha-icon icon="${esc(a.icon)}" aria-hidden="true"></ha-icon>` : ''}<span class="hat-l-action-label">${esc(a.label)}</span></button>`).join('')}</div>`
      : compact && Array.isArray(n.quick_actions) && n.quick_actions.length ? '<div class="hat-l-actions" data-hat-reserved aria-hidden="true"></div>' : '';
    return `<div class="hat-l" data-variant="${variant}" data-appearance="${esc(APPEARANCES.includes(n.appearance) ? n.appearance : 'card')}" data-state="${s.state}"${style ? ` style="${esc(style)}"` : ''}>${main}${summaryRow}${noticeRow}${buttons}</div>`;
  }
  // The original DB1 tile API: one value, one secondary line, one action.
  function tileMarkup({icon, name, value, secondary, state, actionLabel} = {}, esc) {
    return renderSummary({variant:'tile'}, {icon, name, value, secondary, state, actions:actionLabel ? [{id:'primary', label:actionLabel}] : []}, esc);
  }
  // Calls spec.summary(hass, normalized) and renders it; a throwing summary
  // renders an idle surface instead of breaking the dashboard.
  function renderCardSummary(spec, hass, normalized, esc) {
    let summary;
    try { summary = typeof spec?.summary === 'function' ? spec.summary(hass, normalized) : null; } catch (_) { summary = null; }
    return renderSummary(normalized, summary || {state:'idle'}, esc);
  }

  // ---- editor ---------------------------------------------------------------
  const LABELS = {
    title:['Title', 'Tytuł'], variant:['Card size', 'Rozmiar karty'], appearance_group:['Appearance', 'Wygląd'],
    interactions_group:['Interactions', 'Interakcje'], content_group:['Content', 'Zawartość'],
    appearance:['Style', 'Styl'], accent:['Colour', 'Kolor'], icon:['Icon', 'Ikona'], name:['Name', 'Nazwa'],
    show_icon:['Show icon', 'Pokaż ikonę'], show_name:['Show name', 'Pokaż nazwę'], show_state:['Show state', 'Pokaż stan'],
    show_header:['Show header', 'Pokaż nagłówek'], show_help:['Show help', 'Pokaż pomoc'], show_support:['Show support (administrator)', 'Pokaż wsparcie (administrator)'],
    tap_target:['Tap action', 'Akcja dotknięcia'], hold_action:['Hold action', 'Akcja przytrzymania'], double_tap_action:['Double tap action', 'Akcja podwójnego dotknięcia'],
    tap_entity:['Entity for details', 'Encja do szczegółów'], navigation_path:['Navigation path', 'Ścieżka widoku'],
    tabs:['Visible tabs', 'Widoczne zakładki'], default_tab:['First tab', 'Pierwsza zakładka'], quick_actions:['Quick actions (max 3)', 'Szybkie akcje (maks. 3)'],
  };
  const OPTION_LABELS = {
    button:['Button', 'Przycisk'], tile:['Tile', 'Kafelek'], compact:['Compact', 'Kompaktowa'], full:['Full', 'Pełna'],
    card:['Card', 'Karta'], flat:['Flat (no background)', 'Płaska (bez tła)'], pill:['Pill', 'Pigułka'],
    state:['By state', 'Według stanu'], theme:['Theme colour', 'Kolor motywu'],
    none:['Nothing', 'Nic'], 'more-info':['Entity details', 'Szczegóły encji'], navigate:['Open view', 'Otwórz widok'],
  };
  const OPTION_LABEL_FULL_ACTION = ['Open full card', 'Otwórz pełną kartę'];
  function editorLabels(language = 'en') {
    const i = String(language).startsWith('pl') ? 1 : 0;
    return Object.fromEntries(Object.entries(LABELS).map(([k, v]) => [k, v[i]]));
  }
  // ha-form schema. Pass {config} to hide fields that do not apply (entity
  // only for more-info, path only for navigate); omit it for the full list.
  function editorSchema(spec = {}, options = {}) {
    const s = checkSpec(spec), language = options.language || 'en', i = String(language).startsWith('pl') ? 1 : 0;
    const config = options.config, opt = id => ({value:id, label:OPTION_LABELS[id][i]});
    const action = id => id === 'full' ? {value:'full', label:OPTION_LABEL_FULL_ACTION[i]} : opt(id);
    const select = (ids, make = opt, extra = {}) => ({select:{mode:'dropdown', options:ids.map(make), ...extra}});
    const kinds = config ? ['tap_target', 'hold_action', 'double_tap_action'].map(k => typeof config[k] === 'string' ? config[k] : config[k]?.action) : null;
    const content = [{name:'title', selector:{text:{}}}];
    if (s.tabs.length) {
      const tabOptions = s.tabs.map(id => ({value:id, label:label(spec.tabLabels?.[id] ?? id, language)}));
      const visible = config && Array.isArray(config.tabs) && config.tabs.length ? tabOptions.filter(o => config.tabs.includes(o.value)) : tabOptions;
      content.push({name:'tabs', selector:{select:{multiple:true, mode:'list', options:tabOptions}}}, {name:'default_tab', selector:{select:{mode:'dropdown', options:visible}}});
    }
    for (const [key, scope] of Object.entries(spec.scope || {})) {
      const selector = scope.selector === 'entity' ? {entity:{multiple:!!scope.multiple, ...(scope.domain ? {filter:{domain:scope.domain}} : {})}}
        : scope.selector === 'area' ? {area:{multiple:!!scope.multiple}}
          : scope.selector === 'select' ? {select:{multiple:!!scope.multiple, mode:'dropdown', options:scope.options.map(o => typeof o === 'object' ? {value:o.value, label:label(o.label ?? o.value, language)} : {value:o, label:String(o)})}}
            : {text:{}};
      content.push({name:key, selector});
    }
    if (s.quick.length) content.push({name:'quick_actions', selector:{select:{multiple:true, mode:'list', options:s.quick.map(a => ({value:a.id, label:label(a.label ?? a.id, language)}))}}});
    content.push({name:'show_header', selector:{boolean:{}}}, {name:'show_help', selector:{boolean:{}}}, {name:'show_support', selector:{boolean:{}}});
    const appearance = [
      {name:'appearance', selector:select(APPEARANCES)}, {name:'accent', selector:select(ACCENTS)},
      {name:'icon', selector:{icon:{}}}, {name:'name', selector:{text:{}}},
      {name:'show_icon', selector:{boolean:{}}}, {name:'show_name', selector:{boolean:{}}}, {name:'show_state', selector:{boolean:{}}},
    ];
    const interactions = [
      {name:'tap_target', selector:select(TAP_KINDS, action)},
      {name:'hold_action', selector:select(GESTURE_KINDS, action)},
      {name:'double_tap_action', selector:select(GESTURE_KINDS, action)},
    ];
    if (!kinds || kinds.includes('more-info')) interactions.push({name:'tap_entity', selector:{entity:{}}});
    if (!kinds || kinds.includes('navigate')) interactions.push({name:'navigation_path', selector:{navigation:{}}});
    return [
      {name:'variant', selector:select(s.variants)},
      {name:'content_group', type:'expandable', flatten:true, schema:content},
      {name:'appearance_group', type:'expandable', flatten:true, schema:appearance},
      {name:'interactions_group', type:'expandable', flatten:true, schema:interactions},
    ];
  }
  const fieldNames = schema => schema.flatMap(item => item.type === 'expandable' ? fieldNames(item.schema) : [item.name]);
  // HA getConfigForm() result (HA 2025.2+): {schema, computeLabel, assertConfig}.
  function configForm(spec = {}, options = {}) {
    const labels = editorLabels(options.language);
    return {schema:editorSchema(spec, options), computeLabel:item => labels[item.name] ?? item.name,
      assertConfig:config => { normalizeCardLayoutConfig(config, spec); }};
  }
  // Applies an ha-form value-changed value to the stored config and removes
  // every DB1 key that equals its default, so YAML stays minimal. Keys the
  // form does not own (type, tool options, unknown legacy keys) are kept.
  function mergeEditorValue(config = {}, value = {}, spec = {}) {
    const s = checkSpec(spec), out = {...config}, owned = fieldNames(editorSchema(spec));
    for (const key of owned) {
      if (own(value, key) && value[key] !== undefined && value[key] !== null && value[key] !== '') out[key] = copy(value[key]);
      else delete out[key];
    }
    for (const [key, item] of Object.entries(value)) if (!owned.includes(key) && item !== undefined) out[key] = copy(item);
    // A chosen size wins over legacy compact:true at render time, so compact is kept:
    // clearing the size brings the card back to its earlier layout. Only a pure
    // alias (variant compact on a tool without legacy compact rendering) is dropped.
    if (out.variant === 'compact' && !spec.legacyCompact) delete out.compact;
    for (const key of [...BOOLEANS, 'appearance', 'accent', 'tap_target', 'hold_action', 'double_tap_action']) if (own(out, key) && out[key] === s.defaults[key]) delete out[key];
    const kinds = ['tap_target', 'hold_action', 'double_tap_action'].map(k => typeof out[k] === 'string' ? out[k] : out[k]?.action ?? (k === 'tap_target' ? 'full' : 'none'));
    if (!kinds.includes('more-info')) delete out.tap_entity;
    if (!kinds.includes('navigate')) delete out.navigation_path;
    if (s.tabs.length) {
      const visible = Array.isArray(out.tabs) && out.tabs.length ? out.tabs : s.tabs;
      if (Array.isArray(out.tabs) && (!out.tabs.length || (out.tabs.length === s.tabs.length && out.tabs.every((id, n) => id === s.tabs[n])))) delete out.tabs;
      if (own(out, 'default_tab') && (out.default_tab === defaultTabFor(spec, visible) || !visible.includes(out.default_tab))) delete out.default_tab;
    }
    if (Array.isArray(out.quick_actions)) {
      const fallback = defaultQuickActions(s);
      if (out.quick_actions.length === fallback.length && out.quick_actions.every((id, n) => id === fallback[n])) delete out.quick_actions;
    }
    for (const key of Object.keys(spec.scope || {})) if (Array.isArray(out[key]) && !out[key].length) delete out[key];
    return out;
  }

  // ---- missing entities -----------------------------------------------------
  // Entities named in the card's own YAML: tap_entity and the entity of a
  // more-info tap, hold or double tap. Statistic ids and tool options are the
  // tool's business. Keys are config paths ('tap_entity', 'hold_action.entity').
  const ENTITY_REF_LABEL = {tap_entity:'tap_entity', 'tap_target.entity':'tap_target', 'hold_action.entity':'hold_action', 'double_tap_action.entity':'double_tap_action'};
  function entityRefs(raw) {
    const out = [], c = raw && typeof raw === 'object' ? raw : {};
    const add = (key, id) => { id = typeof id === 'string' ? id.trim() : ''; if (ENTITY_ID.test(id) && !out.some(ref => ref.id === id)) out.push({key, id}); };
    add('tap_entity', c.tap_entity);
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) if (c[key] && typeof c[key] === 'object' && !Array.isArray(c[key])) add(`${key}.entity`, c[key].entity);
    return out;
  }
  // Nothing is reported before Home Assistant has sent its states.
  function missingEntities(raw, hass) {
    const states = hass?.states;
    if (!states || typeof states !== 'object') return [];
    let loaded = false; for (const _ in states) { loaded = true; break; }
    return loaded ? entityRefs(raw).filter(ref => !own(states, ref.id)) : [];
  }
  // {short, line, long}: short heading, line for a button or tile, long text for
  // the tooltip, the spoken label, Compact's notice and the full card. Each id is
  // followed by the editor's label of its field in the user's language.
  function missingEntityNotice(missing, options = {}) {
    const list = Array.isArray(missing) ? missing.filter(ref => ref && typeof ref.id === 'string') : [];
    const i = String(options.language || 'en').startsWith('pl') ? 1 : 0, t = (en, pl) => i ? pl : en;
    const many = list.length > 1;
    const short = many ? t('Entities not found', 'Nie znaleziono encji') : t('Entity not found', 'Nie znaleziono encji');
    const line = many ? t('Missing entities', 'Brak encji') : t('Missing entity', 'Brak encji');
    const field = key => { const text = LABELS[ENTITY_REF_LABEL[key]]?.[i]; return text ? text.charAt(0).toLocaleLowerCase(i ? 'pl' : 'en') + text.slice(1) : ''; };
    const names = list.map(ref => field(ref.key) ? `${ref.id} (${field(ref.key)})` : ref.id).join(', ');
    const help = options.admin === true
      ? t('Edit this card and choose an existing entity in the visual editor, or correct the entity id in YAML.', 'Edytuj tę kartę i wybierz istniejącą encję w edytorze wizualnym albo popraw identyfikator encji w YAML.')
      : t('Ask an administrator to update this card.', 'Poproś administratora o aktualizację tej karty.');
    return {short, line, long:`${short}: ${names}. ${many ? t('They may have been renamed or removed.', 'Mogły zostać przemianowane lub usunięte.') : t('It may have been renamed or removed.', 'Mogła zostać przemianowana lub usunięta.')} ${help}`};
  }

  // ---- registration -------------------------------------------------------
  // A resource loaded twice (HACS + manual, two dashboards) must not throw.
  function registerCardOnce(win, tag, ctor, customCardEntry) {
    let defined = false, listed = false;
    if (!win.customElements.get(tag)) { win.customElements.define(tag, ctor); defined = true; }
    if (customCardEntry) {
      if (!Array.isArray(win.customCards)) win.customCards = [];
      if (!win.customCards.some(card => card && card.type === customCardEntry.type)) { win.customCards.push({...customCardEntry}); listed = true; }
    }
    return {defined, listed};
  }

  return {
    VERSION:LAYOUT_VERSION, VARIANTS, METRICS, BUTTON_METRICS:copy(BUTTON), GRID:copy(GRID), DIALOG_TAG, DIALOG_REVISION, layoutCss, tileCss:layoutCss,
    normalizeCardLayoutConfig, cardGridOptions, cardSize, estimateRows,
    tapAction, fireTapAction, bindCardActions, fullConfigFor, showTitle, displayNameFor, defineFullCardDialog, openFullCardDialog, tabbableElements, tabTrapTarget, returnTarget,
    appearanceVars, renderSummary, renderCardSummary, tileMarkup,
    editorSchema, editorLabels, configForm, mergeEditorValue, registerCardOnce,
    entityRefs, missingEntities, missingEntityNotice,
  };
}
// HA_CARD_LAYOUT_END

// BEGIN Device Health dashboard placement helper
// Smart adaptation: Energy a1d333dc3fef54e8a1fb430202d275699b65b016. Distinct tag and Device Health-only allowlists.
// Native HA dialog-manager (frontend 20260826.7) owns this transient session.
// Its provideHass subscription supplies current identity after Lovelace replaces
// the initiating card. Neither an old card nor a cached hass authorizes Undo.
function createNativeDashboardPlacementV53(options) {
  const {host, getHass, getCardConfig, getSourceKey, createGuard, guardPress} = options;
  let ancestor = host;
  while (ancestor && ancestor.localName !== 'home-assistant')
    ancestor = ancestor.parentElement || ancestor.getRootNode?.().host;
  if (!ancestor || typeof ancestor.provideHass !== 'function') return null;
  const doc = host.ownerDocument, win = doc.defaultView;
  const tag = 'ha-tools-device-dashboard-placement-dialog-v53';
  const copy = value => JSON.parse(JSON.stringify(value));
  const route = () => win.location.pathname + win.location.search + win.location.hash;
  if (!win.customElements.get(tag)) {
    win.customElements.define(tag, class extends win.HTMLElement {
      set hass(value) {
        this._hass = value;
        this._guard?.observe(value);
        if (this._request && !this._sourceCurrent()) this.closeDialog();
        this._controller?.update();
      }
      get hass() { return this._hass; }
      _sourceCurrent() {
        const request = this._request;
        if (!request || request.cancelled || route() !== request.route) return false;
        return request.transferred || request.sourceCurrent();
      }
      showDialog(request) {
        this.closeDialog();
        if (request.cancelled) return;
        this._request = request; request.owner = this;
        // HA calls showDialog before appending the native element.
        win.queueMicrotask(() => this._start());
      }
      connectedCallback() { this._start(); }
      disconnectedCallback() { this.closeDialog(); }
      _start() {
        const request = this._request;
        if (!request || this._guard || !this.isConnected) return;
        if (!this._sourceCurrent() || this._hass?.connection !== request.connection ||
            this._hass?.user?.id !== request.user) { this.closeDialog(); return; }
        const guard = createGuard({getHass:() => this._hass,
          getContext:() => ({card:request.card,route:route()}),browser:win});
        this._guard = guard; this._token = guard.snapshot();
        if (!guard.current(this._token,true)) { this.closeDialog(); return; }
        this._unsubscribe = guard.subscribe(() => this.closeDialog());
        this._routeChanged = () => { if (!this._sourceCurrent()) this.closeDialog(); };
        for (const event of ['location-changed','popstate','hashchange']) win.addEventListener(event,this._routeChanged);
        this._controller ||= createDashboardPlacementV53({host:this,nativeOwned:true,guardPress,
          getHass:() => this._sourceCurrent() && this._guard?.current(this._token,true) ? this._hass : null,
          getCardConfig:() => this._request?.card,
          getSourceKey:() => this._token?.epoch,
          onClose:() => { if (this._request) this.closeDialog(); }});
        if (!this._controller.open()) this.closeDialog();
      }
      transfer(request) {
        // Only a transaction already sent by the user's Add/Undo may outlive
        // a real source disconnect. A preview or unrelated teardown closes.
        if (this._request !== request || request.cancelled || route() !== request.route ||
            !this.isConnected || !this._guard?.current(this._token,true)) return false;
        // The source is already disconnected when its lifecycle callback runs.
        // Validate the sent transaction using the live native owner, rather
        // than requiring that detached source to remain connected.
        request.transferred = true;
        if (!this._controller?.acceptsOwnRemount()) { request.transferred = false; return false; }
        request.sourceCurrent = null; // Release all references to the old source.
        return true;
      }
      closeDialog() {
        const request = this._request;
        if (!request) return true;
        this._request = null; request.cancelled = true; request.owner = null;
        request.sourceCurrent = null; request.card = null; request.connection = null; request.user = null;
        this._unsubscribe?.(); this._unsubscribe = null;
        for (const event of ['location-changed','popstate','hashchange']) win.removeEventListener(event,this._routeChanged);
        this._routeChanged = null;
        const guard = this._guard; this._guard = null; this._token = null;
        this._controller?.close(); // Retain the raw lane until actual settlement.
        guard?.dispose();
        this.dispatchEvent(new win.CustomEvent('dialog-closed',{detail:{dialog:tag},bubbles:true,composed:true}));
        return true;
      }
    });
  }
  let request = null;
  function close() {
    if (!request) return;
    request.cancelled = true;
    if (request.owner?._request === request) request.owner.closeDialog();
    request.sourceCurrent = null; request.card = null; request = null;
  }
  return {
    open() {
      if (request && !request.cancelled) return true;
      const hass = getHass();
      if (!hass || !host.isConnected) return false;
      const card = copy(getCardConfig());
      const known = ['custom:ha-device-health'];
      if (!known.includes(card?.type) || !options.cardTypes.includes(card.type)) return false;
      const source = JSON.stringify(getSourceKey()), signature = JSON.stringify(card);
      const next = {card,route:route(),connection:hass.connection,user:hass.user.id,cancelled:false,transferred:false,owner:null,
        sourceCurrent:() => {
          const live = getHass();
          return host.isConnected && live?.connection === next.connection && live?.user?.id === next.user &&
            JSON.stringify(getCardConfig()) === signature && JSON.stringify(getSourceKey()) === source;
        }};
      request = next;
      host.dispatchEvent(new win.CustomEvent('show-dialog',{bubbles:true,composed:true,detail:{
        dialogTag:tag,dialogImport:() => Promise.resolve(),dialogParams:next,addHistory:false}}));
      return true;
    },
    close,destroy:close,
    update() {
      if (!request || request.cancelled) return;
      if (!request.transferred && !request.sourceCurrent()) close();
      else request.owner?._controller?.update();
    },
    sourceDisconnected() {
      if (request?.owner?.transfer(request)) return true;
      close(); return false;
    }
  };
}
// Lovelace save has no CAS: compare-before-save reduces, but cannot eliminate,
// the race with another editor between the final read and the native save.
function createDashboardPlacementV53({host, getHass, getCardConfig,
  cardTypes = ['custom:ha-device-health'],
  getSourceKey = () => null, createGuard, nativeOwned = false, onClose = () => {}, guardPress = () => {}}) {
  if (!nativeOwned) {
    const native = createNativeDashboardPlacementV53({host,getHass,getCardConfig,getSourceKey,cardTypes,createGuard,guardPress});
    if (native) return native;
  }
  const known = ['custom:ha-device-health'];
  const allowed = known.filter(type => cardTypes.includes(type));
  const clone = value => JSON.parse(JSON.stringify(value));
  const key = value => JSON.stringify(value);
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const pathOK = path => path === null || typeof path === 'string' && /^[a-z0-9][a-z0-9_-]*$/.test(path);
  const titleId = 'ha-tools-placement-' + Math.random().toString(36).slice(2);
  let session = null, dialog = null, destroyed = false, running = false, queued = null, returnFocus = null;
  let cancelledWrite = false;
  const text = (en, pl) => String(getHass()?.locale?.language || getHass()?.language || 'en').startsWith('pl') ? pl : en;
  function identity() {
    const hass = getHass();
    if (!host.isConnected || hass?.connected === false || !hass?.connection || hass.connection.connected === false ||
        typeof hass.callWS !== 'function' || typeof hass.user?.id !== 'string' || !hass.user.id ||
        hass.user.is_admin !== true || hass.user.is_active === false) return null;
    const card = clone(getCardConfig());
    if (!object(card) || !allowed.includes(card.type)) return null;
    return {connection:hass.connection, user:hass.user.id, card, signature:key(card), source:key(getSourceKey())};
  }
  function current(s, intent = s?.intent) {
    if (!s || session !== s || destroyed || s.intent !== intent) return false;
    if (!dialog?.isConnected) { close(); return false; }
    let live;
    try { live = identity(); } catch (_) { live = null; }
    if (!live || live.connection !== s.connection || live.user !== s.user || live.signature !== s.signature || live.source !== s.source) {
      close(); // Purge private snapshots and detached previews on identity/source revocation.
      return false;
    }
    return true;
  }
  // Single raw operation lane, including reads. Replacement intent never starts
  // another operation while a previous promise is unsettled, even after close().
  function enqueue(task) { queued = task; pump(); }
  async function pump() {
    if (running || !queued || destroyed) return;
    const task = queued; queued = null; running = true; paint();
    try { await task(); } catch (_) { /* Tasks expose localized states, never raw backend/private errors. */ }
    finally { running = false; paint(); pump(); }
  }
  async function call(s, intent, type, extra = {}) {
    if (!current(s, intent)) throw Error('cancelled');
    const message = {type, ...extra};
    if (type !== 'lovelace/dashboards/list' && s.target !== null) message.url_path = s.target;
    // Native HA performs fresh require_admin authorization independently.
    let value;
    try { value = await getHass().callWS(message); }
    catch (error) {
      if (['unauthorized','not_allowed','forbidden'].includes(error?.code) && session === s) close();
      throw error;
    }
    if (!current(s, intent)) throw Error('cancelled');
    return value;
  }
  async function authorizeWrite(s, intent) {
    if (!current(s, intent)) return false;
    const hass = getHass();
    if (hass?.user?.is_admin !== true || hass.user.is_active === false) return false;
    if (!Array.isArray(hass.config?.components) || !hass.config.components.includes('ha_device_health')) return true;
    let timer;
    try {
      const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('access_timeout')), 5000); });
      const access = await Promise.race([hass.callWS({type:'ha_device_health/access'}), deadline]);
      if (!current(s, intent)) return false;
      if (access?.status === 'absent') return true;
      const diagnostics = access?.features?.diagnostics, actions = access?.features?.actions;
      return access?.status === 'active' && diagnostics?.visible === true && diagnostics?.read === true &&
        actions?.visible === true && actions?.read === true && actions?.execute === true;
    } catch (_) { return false; }
    finally { clearTimeout(timer); }
  }
  function read(s, intent) { return call(s, intent, 'lovelace/config', {force:true}); }
  function validateConfig(config) {
    if (!object(config) || !Array.isArray(config.views) && !object(config.strategy)) throw Error('invalid_config');
    return clone(config);
  }
  function destination(s) {
    const config = s.baseline, view = config?.views?.[s.view];
    if (!object(config) || config.strategy || !object(view) || view.strategy) return null;
    const type = view.type || (view.panel === true ? 'panel' : 'masonry');
    if (type === 'sections') {
      const section = view.sections?.[s.section];
      return object(section) && !section.strategy && section.type === 'grid' &&
        (section.cards === undefined || Array.isArray(section.cards)) ? ['views',s.view,'sections',s.section,'cards'] : null;
    }
    if (type !== 'masonry' && type !== 'panel' || view.cards !== undefined && !Array.isArray(view.cards)) return null;
    if (type === 'panel' && view.cards?.length) return null;
    return ['views',s.view,'cards'];
  }
  function candidate(s) {
    const path = destination(s);
    if (!path) throw Error('readonly');
    const result = clone(s.baseline);
    let parent = result;
    for (const segment of path.slice(0,-1)) parent = parent[segment];
    parent.cards = [...(parent.cards || []), clone(s.card)];
    return result;
  }
  function clearTarget(s) {
    s.baseline = null; s.tx = null; s.previewReady = false; s.blocked = false;
    s.view = 0; s.section = 0; s.status = 'select';
    dialog?.querySelector('[data-preview]')?.replaceChildren();
  }
  function selectDashboard(value) {
    const s = session;
    if (!current(s) || s.writing) return;
    s.intent++; clearTarget(s);
    const choice = s.dashboards[Number(value)];
    if (value === '' || !choice) { s.target = undefined; paint(); return; }
    s.target = choice.url_path;
    if (choice.mode !== 'storage') { s.status = 'readonly'; paint(); return; }
    const intent = s.intent; s.status = 'loading'; paint();
    enqueue(async () => {
      if (!current(s, intent)) return;
      try {
        const config = validateConfig(await read(s, intent));
        if (!current(s, intent)) return;
        s.baseline = config; s.status = 'ready'; chooseView(0);
      } catch (_) { if (current(s, intent)) { s.status = 'error'; paint(); } }
    });
  }
  function chooseView(value) {
    const s = session;
    if (!current(s) || s.writing || !s.baseline) return;
    s.intent++; s.view = Number(value); s.tx = null; s.blocked = false; s.status = 'ready';
    const sections = s.baseline.views?.[s.view]?.sections;
    s.section = Array.isArray(sections) ? sections.findIndex(section => section?.type === 'grid' && !section.strategy) : -1;
    preview(); paint();
  }
  function chooseSection(value) {
    const s = session;
    if (!current(s) || s.writing) return;
    s.intent++; s.section = Number(value); s.tx = null; s.blocked = false; s.status = 'ready'; preview(); paint();
  }
  function preview() {
    const s = session, area = dialog?.querySelector('[data-preview]');
    if (!current(s) || !area) return;
    area.replaceChildren(); s.previewReady = false;
    if (!destination(s)) { s.status = 'readonly'; return; }
    // The allowlist is intersected with the concrete Smart type. No user HTML,
    // YAML forms, guessed dialog imports, or arbitrary custom-element names.
    const name = s.card.type.slice(7);
    if (!host.ownerDocument.defaultView.customElements.get(name)) { s.status = 'previewerror'; return; }
    try {
      const card = host.ownerDocument.createElement(name);
      // Prevent interactions in the visual preview from invoking card actions.
      card.preview = true; card.inert = true; card.setAttribute('inert',''); card.setConfig(clone(s.card)); card.hass = getHass();
      area.append(card); s.previewReady = true;
    } catch (_) { area.replaceChildren(); s.status = 'previewerror'; }
  }
  async function confirm(s, intent) {
    const value = validateConfig(await read(s, intent));
    if (!current(s, intent)) return;
    const tx = s.tx;
    if (key(value) === key(tx.expected)) {
      s.baseline = clone(value); s.blocked = true;
      if (tx.undoing) { s.tx = null; s.status = 'undone'; }
      else { tx.confirmed = clone(value); s.status = 'confirmed'; }
    } else { s.status = 'unconfirmed'; s.blocked = true; }
  }
  function write(undoing) {
    const s = session;
    if (!current(s) || running || s.writing || !s.baseline || s.target === undefined) return;
    if (undoing ? !s.tx?.confirmed : s.blocked || !s.previewReady || !destination(s)) return;
    const intent = s.intent, expectedCurrent = clone(undoing ? s.tx.confirmed : s.baseline);
    const expected = clone(undoing ? s.tx.before : candidate(s));
    const before = clone(undoing ? s.tx.before : s.baseline);
    s.writing = true; s.status = 'saving'; paint();
    enqueue(async () => {
      try {
        const latest = validateConfig(await read(s, intent));
        if (!current(s, intent)) return;
        if (key(latest) !== key(expectedCurrent)) { s.blocked = true; s.tx = null; s.status = 'conflict'; return; }
        if (!await authorizeWrite(s, intent)) { if (current(s, intent)) close(); return; }
        if (!current(s, intent)) return;
        // Private backup is detached and bound to this session's user,
        // connection and target. No persistent storage or exports.
        s.tx = {before, expected, confirmed:null, undoing}; s.blocked = true;
        // Deliberate compare-before-save, NOT atomic compare-and-swap.
        // Call exactly once, even if the response is lost or rejected.
        try { await call(s, intent, 'lovelace/config/save', {config:clone(expected)}); }
        catch (_) { if (!current(s, intent)) return; }
        if (!current(s, intent)) return;
        s.status = 'unconfirmed';
        await confirm(s, intent); // Reconcile an uncertain ACK using a read only.
      } catch (_) { if (current(s, intent)) { s.blocked = true; s.status = s.tx ? 'unconfirmed' : 'error'; } }
      finally { if (current(s, intent)) { s.writing = false; paint(); } }
    });
  }
  function reconcile() {
    const s = session;
    if (!current(s) || running || s.writing || !s.tx || s.tx.confirmed) return;
    const intent = s.intent; s.status = 'loading';
    enqueue(async () => {
      try { await confirm(s, intent); }
      catch (_) { if (current(s, intent)) s.status = 'unconfirmed'; }
    });
  }
  const messages = {
    select: ['Choose an existing dashboard.', 'Wybierz istniejący pulpit.'],
    loading: ['Loading…', 'Wczytywanie…'],
    ready: ['Preview only. Add saves this card to the selected place.', 'To podgląd. Dodaj zapisze kartę w wybranym miejscu.'],
    saving: ['Saving once and checking the result…', 'Jednorazowy zapis i sprawdzanie wyniku…'],
    confirmed: ['Save confirmed. Undo is available while nobody changes this dashboard.', 'Zapis potwierdzony. Cofnij jest dostępne, dopóki nikt nie zmieni tego pulpitu.'],
    undone: ['Original configuration restored and confirmed.', 'Przywrócenie pierwotnej konfiguracji potwierdzone.'],
    conflict: ['Dashboard changed. Nothing was overwritten. Reopen to review the current version.', 'Pulpit zmienił się. Niczego nie nadpisano. Otwórz ponownie, aby sprawdzić bieżącą wersję.'],
    unconfirmed: ['Save unconfirmed. Do not repeat Add. Check the result using read only.', 'Zapis niepotwierdzony. Nie powtarzaj Dodaj. Sprawdź wynik przez sam odczyt.'],
    error: ['Cannot load or compare the dashboard. Reopen to review it.', 'Nie można wczytać lub porównać pulpitu. Otwórz ponownie, aby go sprawdzić.'],
    readonly: ['Read-only here: YAML, strategy, occupied Panel or unsupported layout. Use the native HA editor.', 'Tutaj tylko odczyt: YAML, strategia, zajęty Panel lub nieobsługiwany układ. Użyj natywnego edytora HA.'],
    previewerror: ['Card preview unavailable. Add is disabled.', 'Podgląd karty jest niedostępny. Dodaj jest wyłączone.']
  };
  function options(select, choices, value) {
    // Preserve focused native select nodes and avoid rebuilding their options on busy changes.
    const signature = key(choices);
    if (select._choices !== signature) {
      select.replaceChildren();
      for (const [id, label] of choices) {
        const option = host.ownerDocument.createElement('option'); option.value = id; option.textContent = label; select.append(option);
      }
      select._choices = signature;
    }
    select.value = String(value);
  }
  function paint() {
    const s = session;
    if (!s || !dialog || !current(s)) return;
    const q = selector => dialog.querySelector(selector);
    q('h2').textContent = text('Add to dashboard', 'Dodaj do pulpitu');
    q('[data-label-dashboard]').textContent = text('Dashboard', 'Pulpit');
    q('[data-label-view]').textContent = text('View', 'Widok'); q('[data-label-section]').textContent = text('Section', 'Sekcja');
    q('[data-preview-label]').textContent = text('Card preview (destination layout may resize it)', 'Podgląd karty (układ miejsca docelowego może zmienić rozmiar)');
    q('[data-limit]').textContent = (cancelledWrite ? text('A previous save was cancelled while pending and may have completed. Inspect the dashboard in HA before another Add. ', 'Poprzedni zapis anulowano w trakcie i mógł się zakończyć. Przed kolejnym Dodaj sprawdź pulpit w HA. ') : '') + text('You can undo this addition until this window closes.', 'Możesz cofnąć dodanie karty do zamknięcia tego okna.');
    q('[role=status]').textContent = text(...messages[s.status]);
    const selected = s.dashboards.findIndex(d => d.url_path === s.target);
    options(q('[data-dashboard]'), [['',text('Choose…','Wybierz…')],...s.dashboards.map((d,i)=>[String(i),d.title])], selected < 0 ? '' : selected);
    options(q('[data-view]'), (s.baseline?.views || []).map((v,i)=>[String(i),v.title || v.path || text(`View ${i+1}`,`Widok ${i+1}`)]), s.view);
    const sections = s.baseline?.views?.[s.view]?.sections;
    options(q('[data-section]'), Array.isArray(sections) ? sections.flatMap((v,i)=>v?.type === 'grid' && !v.strategy ? [[String(i),v.title || text(`Section ${i+1}`,`Sekcja ${i+1}`)]] : []) : [], s.section);
    q('[data-section-label]').hidden = !Array.isArray(sections);
    q('[data-dashboard]').disabled = s.writing || !s.dashboards.length;
    q('[data-view]').disabled = s.writing || !s.baseline;
    q('[data-section]').disabled = s.writing || !s.baseline;
    q('[data-add]').textContent = text('Add','Dodaj');
    q('[data-add]').disabled = running || s.writing || s.blocked || !s.previewReady || !destination(s);
    q('[data-undo]').textContent = text('Undo','Cofnij'); q('[data-undo]').disabled = running || s.writing || !s.tx?.confirmed;
    q('[data-reconcile]').textContent = text('Check result (read only)','Sprawdź wynik (tylko odczyt)');
    q('[data-reconcile]').hidden = !s.tx || !!s.tx.confirmed; q('[data-reconcile]').disabled = running || s.writing;
    q('[data-cancel]').textContent = text('Cancel','Anuluj');
    const native = q('[data-native]'); native.textContent = text('Open dashboard in Home Assistant','Otwórz pulpit w Home Assistant');
    native.hidden = s.target === undefined;
    native.setAttribute('href', s.target === undefined ? '/lovelace' : `/${s.target || 'lovelace'}`);
  }
  function mount() {
    dialog = host.ownerDocument.createElement('dialog');
    dialog.setAttribute('data-ha-tools-placement','');
    dialog.setAttribute('aria-labelledby',titleId);
    dialog.setAttribute('aria-describedby',titleId+'-limit');
    dialog.innerHTML = `<style>
dialog[data-ha-tools-placement]{box-sizing:border-box;width:min(640px,calc(100vw - 24px));max-height:calc(100dvh - 32px);overflow:auto;padding:20px;border:1px solid var(--divider-color,#888);border-radius:var(--ha-card-border-radius,12px);background:var(--card-background-color,#fff);color:var(--primary-text-color,#202124);font:14px/1.5 var(--paper-font-body1_-_font-family,system-ui)}dialog[data-ha-tools-placement]::backdrop{background:rgba(0,0,0,.45)}dialog[data-ha-tools-placement] h2{font-size:20px;margin:0 0 16px}dialog[data-ha-tools-placement] label{display:block;margin:12px 0}dialog[data-ha-tools-placement] select,dialog[data-ha-tools-placement] button,dialog[data-ha-tools-placement] a{box-sizing:border-box;min-height:44px;font:inherit}dialog[data-ha-tools-placement] select{width:100%;padding:8px;background:var(--secondary-background-color,#eee);color:inherit;border:1px solid var(--divider-color,#888);border-radius:8px}dialog[data-ha-tools-placement] button{padding:10px 16px;background:var(--secondary-background-color,#eee);color:inherit;border:1px solid var(--divider-color,#888);border-radius:8px;cursor:pointer}dialog[data-ha-tools-placement] button:disabled{opacity:.55;cursor:default}dialog[data-ha-tools-placement] [data-add]{background:color-mix(in srgb,var(--primary-color,#1565c0) 60%,var(--primary-text-color,#202124));color:var(--card-background-color,#fff)}dialog[data-ha-tools-placement] button:focus-visible,dialog[data-ha-tools-placement] select:focus-visible,dialog[data-ha-tools-placement] a:focus-visible{outline:3px solid var(--primary-color,#1565c0);outline-offset:2px}dialog[data-ha-tools-placement] [data-actions]{display:flex;gap:8px;flex-wrap:wrap}dialog[data-ha-tools-placement] [data-preview]{max-width:100%;overflow:hidden}dialog[data-ha-tools-placement] [data-meta]{font-size:12px;color:var(--secondary-text-color,#555)}dialog[data-ha-tools-placement] a{display:inline-flex;align-items:center;color:color-mix(in srgb,var(--primary-color,#1565c0) 60%,var(--primary-text-color,#202124))}dialog[data-ha-tools-placement] [hidden]{display:none!important}
      </style><h2 id="${titleId}"></h2>
      <label><span data-label-dashboard></span><select data-dashboard></select></label>
      <label><span data-label-view></span><select data-view></select></label>
      <label data-section-label hidden><span data-label-section></span><select data-section></select></label>
      <p data-preview-label></p><div data-preview></div><p role="status" aria-live="polite"></p>
      <p data-meta data-limit id="${titleId}-limit"></p><a data-native hidden></a>
      <div data-actions><button type="button" data-add></button><button type="button" data-undo></button><button type="button" data-reconcile hidden></button><button type="button" data-cancel></button></div>`;
    dialog.querySelector('[data-dashboard]').addEventListener('change', e => selectDashboard(e.target.value));
    dialog.querySelector('[data-view]').addEventListener('change', e => chooseView(e.target.value));
    dialog.querySelector('[data-section]').addEventListener('change', e => chooseSection(e.target.value));
    dialog.querySelector('[data-add]').addEventListener('click', () => write(false));
    dialog.querySelector('[data-undo]').addEventListener('click', () => write(true));
    dialog.querySelector('[data-reconcile]').addEventListener('click', reconcile);
    dialog.querySelector('[data-cancel]').addEventListener('click', close);
    dialog.addEventListener('cancel', e => {e.preventDefault(); close();});
    dialog.addEventListener('close', () => { if (dialog && !dialog.open) close(); });
    // Home Assistant shows this window outside the card, where the card's own guard does not reach.
    guardPress(dialog);
    host.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.open = true;
  }
  function open() {
    if (destroyed) return false;
    if (session && current(session)) { dialog.querySelector('[data-dashboard]').focus(); return true; }
    let token;
    try { token = identity(); } catch (_) { return false; }
    if (!token) return false;
    returnFocus = host.ownerDocument.activeElement;
    while (returnFocus?.shadowRoot?.activeElement) returnFocus = returnFocus.shadowRoot.activeElement;
    const s = {...token,intent:0,dashboards:[],target:undefined,baseline:null,tx:null,view:0,section:0,writing:false,blocked:false,previewReady:false,status:'loading'};
    session = s; mount(); paint();
    dialog.querySelector('[data-cancel]').focus();
    enqueue(async () => {
      if (!current(s)) return;
      const intent = s.intent;
      try {
        const result = await call(s, intent, 'lovelace/dashboards/list');
        if (!current(s, intent)) return;
        if (!Array.isArray(result)) throw Error('invalid_dashboards');
        const mode = getHass()?.panels?.lovelace?.config?.mode;
        const list = mode === 'storage' || mode === 'yaml' ? [{url_path:null,title:text('Default dashboard','Domyślny pulpit'),mode}] : [];
        for (const d of result) if (object(d) && typeof d.url_path === 'string' && pathOK(d.url_path) && !list.some(v=>v.url_path===d.url_path)) {
          list.push({url_path:d.url_path,title:typeof d.title === 'string' ? d.title : d.url_path,mode:d.mode});
        }
        s.dashboards = list; s.status = list.length ? 'select' : 'readonly';
      } catch (_) { if (current(s, intent)) s.status = 'error'; }
    });
    return true;
  }
  function close() {
    const old = session; session = null; queued = null;
    // In-flight promise cannot be cancelled at HA. The lane remains occupied
    // until it settles; its continuation cannot render, read or write again.
    if (old) { if (old.writing && old.tx) cancelledWrite = true; old.intent++; old.baseline = null; old.tx = null; old.card = null; old.dashboards = []; }
    const node = dialog; dialog = null; node?.remove();
    if (returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
    returnFocus = null;
    if (old) onClose();
  }
  function update() {
    if (!session || !current(session)) return;
    const card = dialog.querySelector('[data-preview]')?.firstElementChild;
    if (card) card.hass = getHass();
    paint();
  }
  function destroy() { close(); destroyed = true; }
  return {open,close,destroy,update,acceptsOwnRemount:() => !!session?.tx && current(session)};
}

// END Device Health dashboard placement helper

// Card sizes (button / tile / compact / full) from the shared layout module.
// No `variant` keeps the full card exactly as before; tile, compact and the
// legacy `compact: true` use the shared small layout and open the full card in a dialog.
const LAYOUT = createCardLayoutV1();
const DH_TAG = 'ha-device-health';
const DH_DOMAIN = 'ha_device_health';
const DH_LAYOUT = {
  tabs: ['devices','batteries','network','alerts'], defaultTab: 'devices',
  tabLabels: {devices:{en:'Devices',pl:'Urządzenia'}, batteries:{en:'Batteries',pl:'Baterie'}, network:{en:'Network',pl:'Sieć'}, alerts:{en:'Alerts',pl:'Alerty'}},
  // Keys read before 5.4 never start throwing; the card keeps its own handling of them.
  lenientKeys: ['title','variant','compact','tabs','default_tab','tap_target','area_id','show_help','show_support','battery_warning','battery_critical','offline_alert_minutes'],
  // 5.3 editor value for "open the full card in place".
  tapAliases: {inline:'full'},
  fullGrid: {columns:12, min_rows:3, min_columns:6}, fullCardSize:6, compactCardSize:3,
  summary: (hass, config) => dhSummary(hass, config, null),
};
// 5.4.3: one low battery threshold. The default is the integration's (20); with
// the integration the card counts with its option instead (_lowBattery).
const DH_NUMBER_DEFAULTS = {battery_warning:20, battery_critical:10, offline_alert_minutes:60};
// An unknown `variant` fell back to the 5.3 layout (full, or compact for compact: true).
const dhLayoutInput = config => config && typeof config === 'object' && config.variant !== undefined && !LAYOUT.VARIANTS.includes(config.variant) ? Object.fromEntries(Object.entries(config).filter(([key]) => key !== 'variant')) : config;
// Texts of the automations created from the card (en, pl), and those of 5.4.3 and older.
const dhAutomationTexts = (pl, battery = '', minutes = '') => {
  const name = "{{ state_attr(trigger.entity_id, 'friendly_name') or trigger.entity_id }} ({{ trigger.entity_id }})";
  return pl ? {
    description: 'Utworzona przez kartę Device Health. Uruchom ponownie z karty, aby zaktualizować listę encji.',
    title: {battery:'Device Health: niska bateria', offline:'Device Health: urządzenie niedostępne'},
    message: {battery:`${name}: poziom {{ trigger.to_state.state }}%, ${battery}% lub mniej.`, offline:`${name}: niedostępne od ${minutes} min.`},
  } : {
    description: 'Generated by the Device Health card. Re-run from the card to update the entity list.',
    title: {battery:'Device Health battery alert', offline:'Device Health offline alert'},
    message: {battery:`${name} is at {{ trigger.to_state.state }}%, at or below ${battery}%.`, offline:`${name} has been unavailable for ${minutes} minutes.`},
  };
};
const DH_AUTOMATION_TEXTS = [dhAutomationTexts(true, 1, 1), dhAutomationTexts(false, 1, 1)];
DH_AUTOMATION_TEXTS.push({...DH_AUTOMATION_TEXTS[1], message:{...DH_AUTOMATION_TEXTS[1].message, battery:DH_AUTOMATION_TEXTS[1].message.battery.replace('at or below', 'below')}});
// 5.4.4: Intl objects are costly to make and the card needs the same few for every
// row, so they are kept by language and options. Nothing here depends on the device's
// own time zone: callers pass the zone.
const _dhIntl = new Map(), _dhSanitized = new Map();
function dhIntl(type, locale, options) {
  const key = `${type}|${locale}|${JSON.stringify(options)}`;
  let made = _dhIntl.get(key);
  if (!made) { made = new Intl[type](locale, options); _dhIntl.set(key, made); }
  return made;
}
const dhPl = hass => String(hass?.language || hass?.locale?.language || '').startsWith('pl');
// 5.4.1: decimals and percentages follow the Home Assistant number format
// (profile setting hass.locale.number_format), like Home Assistant's own
// formatNumber; languages that put a space before % get a no-break space.
const DH_NUMBER_LOCALES = {comma_decimal:'en-US', decimal_comma:'de', space_comma:'fr', none:'en-US'};
function dhNumber(hass, value, maxDigits = 2, minDigits = 0) {
  const number = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(number)) return String(value ?? '');
  // Out-of-range readings stay in JavaScript's exponent form (1e+308), not 300 grouped digits.
  if (Math.abs(number) >= 1e15) return String(number);
  const format = hass?.locale?.number_format;
  const locale = format === 'system' ? undefined : DH_NUMBER_LOCALES[format] || hass?.locale?.language || hass?.language || 'en';
  try {
    return dhIntl('NumberFormat', locale, {maximumFractionDigits:maxDigits, minimumFractionDigits:minDigits, ...(format === 'none' ? {useGrouping:false} : {})}).format(number);
  } catch (_) { return String(number); }
}
const DH_DEFAULT_PANEL_TITLES = ['device health', 'ha device health', 'stan urządzeń', 'zdrowie urządzeń'];
const DH_PERCENT_SPACE = ['pl', 'cs', 'de', 'fi', 'fr', 'sk', 'sv'];
function dhPercent(hass, value, maxDigits = 1, minDigits = 0) {
  const language = String(hass?.locale?.language || hass?.language || 'en').split('-')[0];
  return `${dhNumber(hass, value, maxDigits, minDigits)}${DH_PERCENT_SPACE.includes(language) ? '\u00a0' : ''}%`;
}
// A measured value with its unit: % follows dhPercent, other units get a space.
function dhMeasure(hass, value, unit) {
  if (unit === '%') return dhPercent(hass, value, 2);
  return `${dhNumber(hass, value, 2)}${unit ? ' ' + unit : ''}`;
}
function dhCount(count, pl, forms) {
  let rule = 'other';
  try { rule = dhIntl('PluralRules', pl ? 'pl' : 'en').select(count); } catch (_) { rule = count === 1 ? 'one' : 'other'; }
  return `${count} ${forms[rule] ?? forms.other}`;
}

// Published aggregate entities (integration option "global aggregates").
// The entity IDs are the same in every language; the registry finds renamed ones.
const DH_ENTITY_KEYS = {offline:'sensor', low_battery:'sensor', problem_devices:'sensor', problem:'binary_sensor'};
// 5.4.1: the registry pass runs once per hass.entities object (Home Assistant
// replaces it only when the entity registry changes), not on every update.
const _dhRegistryIds = new WeakMap();
function dhEntityIds(hass) {
  const entities = hass?.entities && typeof hass.entities === 'object' ? hass.entities : null;
  let found = entities ? _dhRegistryIds.get(entities) : null;
  if (!found) {
    found = {};
    for (const item of Object.values(entities || {})) {
      const domain = DH_ENTITY_KEYS[item?.translation_key];
      if (item?.platform === DH_DOMAIN && domain && typeof item.entity_id === 'string' && item.entity_id.startsWith(domain + '.')) found[item.translation_key] = item.entity_id;
    }
    if (entities) _dhRegistryIds.set(entities, found);
  }
  const ids = { ...found };
  for (const [key, domain] of Object.entries(DH_ENTITY_KEYS)) if (!ids[key] && hass?.states?.[`${domain}.device_health_${key}`]) ids[key] = `${domain}.device_health_${key}`;
  return ids;
}
const dhIsAggregateEntity = (hass, entityId) => typeof entityId === 'string' && Object.values(dhEntityIds(hass)).includes(entityId);
// Totals from the entities only: no registry or administrator reads.
function dhEntitySnapshot(hass) {
  const ids = dhEntityIds(hass), states = hass?.states || {};
  const count = key => {
    const value = states[ids[key]]?.state;
    if (typeof value !== 'string' || !value.trim()) return null;
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 ? number : null;
  };
  const offline = count('offline'), low = count('low_battery'), problem = states[ids.problem]?.state;
  let problems = count('problem_devices');
  if (problems === null && problem === 'off') problems = 0;
  // 5.3 published no device count; offline plus low batteries is the closest total.
  if (problems === null && offline !== null && low !== null) problems = offline + low;
  if (problems === null && offline === null && low === null) return {available:false};
  return {available:true, source:'entities', problems, offline, low, critical:false, uncertain:false, devices:null};
}
// One summary for the button, tile and compact sizes. `data` is the card's own
// device model; without it the published entities are used.
function dhSummary(hass, config = {}, data = null) {
  const pl = dhPl(hass);
  const title = typeof config?.title === 'number' ? String(config.title) : typeof config?.title === 'string' ? config.title.trim() : '';
  const name = title || (pl ? 'Stan urządzeń' : 'Device Health');
  const model = data || dhEntitySnapshot(hass);
  const admin = hass?.user?.is_admin === true;
  // 5.4.4: added but not running; nothing the card could show or do.
  if (model?.notLoaded) return {icon:'mdi:lan-disconnect', name, value:pl ? 'Niedostępna' : 'Unavailable',
    secondary:pl ? 'Device Health nie jest załadowana' : 'Device Health is not loaded', state:'error', actions:[]};
  if (!model?.available && model?.totalsOff) {
    // Read-only explanation; only an administrator can change the option.
    return {icon:'mdi:counter', name, value:pl ? 'Sumy wyłączone' : 'Totals off',
      secondary:admin ? (pl ? 'Włącz w opcjach Device Health' : 'Enable in Device Health options')
        : (pl ? 'Poproś administratora o włączenie' : 'Ask an administrator to turn them on'), state:'idle', actions:[]};
  }
  // 5.4.4: a failed read is not "no access" and does not load forever; the card tries again by itself.
  if (!model?.available && model?.failed) return {icon:'mdi:cloud-alert-outline', name, value:pl ? 'Brak odczytu' : 'Could not read',
    secondary:model.failed === 'damaged' ? (pl ? 'Ustawienia dostępu są uszkodzone' : 'Access settings are damaged')
      : model.failed === 'devices' ? (pl ? 'Lista urządzeń nie odpowiada, ponawiam' : 'Device list did not load, trying again')
      : (pl ? 'Nie sprawdzono dostępu, ponawiam' : 'Access was not checked, trying again'), state:'warn', actions:[]};
  // 5.4.3: every unknown value says why and what to do.
  if (!model?.available) {
    const value = model?.pending ? (pl ? 'Wczytywanie…' : 'Loading…') : model?.denied ? (pl ? 'Brak dostępu do diagnostyki' : 'No diagnostics access') : (pl ? 'Dane niedostępne' : 'Data unavailable');
    const secondary = model?.pending ? (pl ? 'Czytam listę urządzeń' : 'Reading the device list')
      : model?.denied ? (pl ? 'Poproś administratora o dostęp' : 'Ask an administrator for access')
      : admin ? (pl ? 'Device Health nie działa: sprawdź Urządzenia oraz usługi' : 'Device Health is not running: check Devices & services')
      : (pl ? 'Poproś administratora o sprawdzenie' : 'Ask an administrator to check');
    return {icon:'mdi:devices', name, value, secondary, state:'idle', actions:[]};
  }
  const {problems, offline, low} = model;
  if (problems === null || problems === undefined) {
    const missing = offline == null && low == null ? (pl ? 'Brak czujników połączenia i baterii' : 'No connection or battery sensors')
      : low == null ? (pl ? 'Brak czujników baterii w %' : 'No battery sensors in %') : (pl ? 'Brak czujników połączenia' : 'No connection sensors');
    return {icon:'mdi:devices', name, value:pl ? 'Stan nieznany' : 'State unknown', secondary:missing, state:'idle', actions:[]};
  }
  if (problems > 0) {
    const parts = [];
    if (offline > 0) parts.push(`${offline} offline`);
    if (low > 0) parts.push(dhCount(low, pl, pl ? {one:'niska bateria', few:'niskie baterie', many:'niskich baterii', other:'niskiej baterii'} : {one:'low battery', other:'low batteries'}));
    const error = offline > 0 || model.critical === true;
    return {icon:error ? 'mdi:alert-circle-outline' : 'mdi:battery-alert-variant-outline', name,
      value:dhCount(problems, pl, pl ? {one:'problem', few:'problemy', many:'problemów', other:'problemu'} : {one:'problem', other:'problems'}),
      secondary:parts.join(' · '), state:error ? 'error' : 'warn', actions:[]};
  }
  if (model.uncertain) return {icon:'mdi:devices', name, value:pl ? 'Brak wykrytych problemów' : 'No problems found', secondary:pl ? 'Część stanów nieznana' : 'Some states unknown', state:'idle', actions:[]};
  const devices = Number.isInteger(model.devices) && model.devices > 0 ? dhCount(model.devices, pl, pl ? {one:'urządzenie', few:'urządzenia', many:'urządzeń', other:'urządzenia'} : {one:'device', other:'devices'}) : '';
  return {icon:'mdi:devices', name, value:pl ? 'Brak problemów' : 'No problems', secondary:devices, state:'ok', actions:[]};
}
// 5.4.4: Home Assistant's latest update time. One pass per states object for all
// cards, and only entities that changed since the last pass are parsed again.
const _dhLatest = new WeakMap(), _dhTimes = new WeakMap();
function dhLatestUpdate(states) {
  if (!states || typeof states !== 'object') return null;
  if (_dhLatest.has(states)) return _dhLatest.get(states);
  let latest = 0;
  for (const id in states) {
    const state = states[id];
    if (!state || typeof state !== 'object') continue;
    let time = _dhTimes.get(state);
    if (time === undefined) { time = Date.parse(state.last_updated || state.last_changed) || 0; _dhTimes.set(state, time); }
    if (time > latest) latest = time;
  }
  _dhLatest.set(states, latest || null);
  return latest || null;
}
// Consumer styles for the small sizes. The shared layout tints warning and
// error backgrounds itself.
// 5.4.1: the small surface uses the dashboard font, like Bubble Card's button.
const DH_SMALL_CSS = `:host{display:block;block-size:100%;font-family:inherit}
[data-dh-small]{block-size:100%}
/* Half-width button and tile: a longer value takes a second line instead of being cut. */
@container (max-width:239px){.hat-l[data-variant=button] .hat-l-line,.hat-l[data-variant=tile] .hat-l-line{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;line-height:16px}}`;

// HA_PANEL_TOOLBAR_START
// HA Tools panel toolbar 1.0.0: self-contained, no dependencies; copy as is.
// A sidebar panel registered with panel_custom (embed_iframe: false) receives
// hass, narrow and panel from Home Assistant but no header of its own. On a
// phone (narrow) or with the sidebar hidden, Home Assistant's own panels show
// a toolbar with ha-menu-button and the title; this adds the same toolbar and
// leaves the wide layout untouched. Usage in the panel element:
//   this._toolbar = createPanelToolbar();
//   set panel(v) / set narrow(v) / set hass(v): store the value, then sync;
//   after every render that replaces the shadow root's content: sync again.
//   sync: this._toolbar.sync(this.shadowRoot, { hass, narrow, panel, title })
// Cards (no panel property) never get a toolbar.
const createPanelToolbar = () => {
  const CSS = '.hat-panel-toolbar{display:flex;align-items:center;box-sizing:border-box;' +
    'height:calc(var(--header-height,56px) + var(--safe-area-inset-top,0px));padding:var(--safe-area-inset-top,0px) 12px 0;' +
    'position:sticky;top:0;z-index:4;font-size:20px;font-weight:400;' +
    'background:var(--app-header-background-color,var(--primary-color));color:var(--app-header-text-color,var(--text-primary-color,#fff));' +
    'border-bottom:var(--app-header-border-bottom,none)}' +
    '.hat-panel-toolbar .hat-panel-title{margin-inline-start:24px;flex:1;min-width:0;line-height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}';
  let bar = null, menu = null, heading = null;
  return {
    sync(root, { hass, narrow, panel, title } = {}) {
      const wanted = !!root && !!panel && !!hass && (narrow === true || hass.dockedSidebar === 'always_hidden');
      if (!wanted) { if (bar?.parentNode) bar.remove(); return false; }
      if (!bar) {
        const doc = root.ownerDocument || document;
        bar = doc.createElement('div');
        bar.className = 'hat-panel-toolbar';
        const style = doc.createElement('style');
        style.textContent = CSS;
        menu = doc.createElement('ha-menu-button');
        heading = doc.createElement('div');
        heading.className = 'hat-panel-title';
        bar.append(style, menu, heading);
      }
      menu.hass = hass;
      menu.narrow = narrow === true;
      const text = String(title || panel.title || '');
      if (heading.textContent !== text) heading.textContent = text;
      if (root.firstChild !== bar) root.prepend(bar);
      return true;
    },
  };
};
// HA_PANEL_TOOLBAR_END

// Answers of the integration, not failed reads.
const DH_ACCESS_ANSWERS = ['unauthorized', 'invalid_policy', 'not_loaded'];
const DH_ACCESS_RETRY_MS = 15000, DH_REGISTRY_RETRY_MS = 30000;
// One element across redraws: tag, id, classes and data-*, never its state.
const _dhNodeKey = node => [node.localName, node.id, ...[...node.classList].filter(name => name !== 'active').sort(),
  ...[...node.attributes].filter(attr => attr.name.startsWith('data-') && attr.name !== 'data-record-state')
    .map(attr => attr.name + '=' + attr.value)].join(' ');
// Where keyboard focus goes when its control is gone or no longer usable.
const _dhUsable = node => Boolean(node && !node.disabled && !node.closest('[inert],[hidden]'));
const DH_FOCUS_NEXT = {
  'pagination-prev':['.pagination-next'], 'pagination-next':['.pagination-prev'], 'bat-prev':['.bat-next'], 'bat-next':['.bat-prev'],
  'net-prev':['.net-next'], 'net-next':['.net-prev'], 'alert-prev':['.alert-next', '.page-size-selector'], 'alert-next':['.alert-prev', '.page-size-selector'],
  'alert-dismiss':['.alert-undo'], 'alert-undo':['.alert-dismiss'],
  'dh-notify-open':['.dh-notify input'], 'dh-notify-close':['.dh-notify-open'],
  'access-manage':['.access-policy select'], 'access-save':['.access-manage'], 'access-cancel':['.access-manage'],
  'registry-retry':['.area-filter', '.tabs .active'], 'access-retry':['.access-manage', '.tabs .active'],
};
class HADeviceHealth extends HTMLElement {
  constructor() {
    super();
    this._lang = (navigator.language || '').startsWith('pl') ? 'pl' : 'en';
    this.attachShadow({ mode: "open" });
    dhPressOnce(this);
    this._toolId = this.tagName.toLowerCase().replace('ha-', '');
    this._config = { ...HADeviceHealth.getStubConfig(), variant: "full" };
    this._hass = null;
    this._accessMode = 'legacy';
    this._access = null;
    this._accessEpoch = 0;
    this._accessSession = null;
    this._accessUnsubscribe = null;
    this._accessPolicy = null;
    this._accessPolicyError = '';
    this._entityRegistry = new Map();
    this._deviceRegistry = new Map();
    this._registryLoading = null;
    this._registryLoadedAt = 0;
    this._registryRetryAt = 0;
    this._registryStatus = 'idle';
    this._registryEpoch = 0;
    this._registrySession = null;
    this._registryConnection = null;
    this._registryUnsubs = [];
    this._registrySubscriptionEpoch = 0;
    this._registryDirty = false;
    this._activeTab = "devices";
    // Direct HA panels do not call Lovelace setConfig.
    try {
      const saved = JSON.parse(localStorage.getItem('ha-tools-device-health-settings'));
      if (['devices', 'batteries', 'network', 'alerts'].includes(saved?._activeTab)) {
        this._activeTab = saved._activeTab;
      }
    } catch (_) { /* Invalid saved state keeps the default Devices view. */ }
    this._deviceFilter = "all";
    this._areaFilter = null;
    this._searchQuery = "";
    this._groupByDomain = false;
    this._sortBy = "name";
    this._batterySortBy = "level";
    this._alerts = [];
    this._alertHistory = [];
    this._historyDevice = '';
    this._historyDays = 7;
    this._historyView = 'chart';
    this._historyState = 'idle';
    this._historyResult = null;
    this._historyAttempt = null;
    this._historySelected = null;
    this._historyPage = 0;
    this._historyEpisodePage = 0;
    this._historyEpisodesOpen = false;
    this._historyStale = false;
    this._historyEpoch = 0;
    this._historyWire = null;
    this._historyTimer = null;
    this._historyDeadlineMs = 15000;
    this._historyConnection = null;
    this._historyListenersBound = false;
    this._historyConnectionReady = false;
    this._historyBrowserBound = false;
    this._historyBrowserOnline = navigator.onLine !== false;
    this._historyReadyHandler = () => {
      // Registry events sent while the connection was down are lost: read again.
      this._registryLoadedAt = 0;
      this._historyConnectionReady = this._hass?.connection?.connected === true;
      this._cancelDeviceHistory('not_checked');
      this._historyConnected = this._hass?.connection?.connected === true;
      if (this._accessMode !== 'legacy') {
        this._invalidateAccess('pending');
        this._subscribeAccess();
      }
      if (this.isConnected) this._render();
    };
    this._historyDisconnectHandler = () => {
      this._historyConnectionReady = false;
      this._cancelDeviceHistory('offline');
      if (this._accessMode !== 'legacy') this._invalidateAccess('error');
      if (this.isConnected) this._render();
    };
    this._historyOnlineHandler = () => {
      this._historyBrowserOnline = true;
      this._cancelDeviceHistory('not_checked');
      if (this.isConnected) this._render();
    };
    this._historyOfflineHandler = () => {
      this._historyBrowserOnline = false;
      this._cancelDeviceHistory('offline');
      if (this.isConnected) this._render();
    };
    this._alertEpisodes = new Map();
    this._acknowledgedAlerts = new Set();
    this._lastUpdate = Date.now();
    this._currentPage = 1;
    this._pageSize = 15;
    // Separate pagination for each tab
    this._batteryPage = 1;
    this._batteryPageSize = 15;
    this._networkPage = 1;
    this._networkPageSize = 15;
    this._alertsPage = 1;
    this._alertsPageSize = 15;
    // Throttle control
    this._renderScheduled = false;
    this._renderTimer = null;
    this._offlineTimer = null;
    this._firstRender = true;
    this._throttleMs = 5000;
    this._lastRenderTime = 0;
    this._cachedStateHash = null;
    this._backgroundAlertDialog = null;
    this._backgroundAlertResult = null;
    this._backgroundAutomationOperation = null;
    this._backgroundAutomationUserId = undefined;
    // DOM optimization
    this._domBuilt = false;
    this._tabsScroll = 0;
  }

  static get _translations() {
    return {
      en: {
        editorTitle: "Title",
        editorBatteryWarning: "Battery warning %",
        editorBatteryCritical: "Battery critical %",
        genericDevice: "Device",
        registryLoading: "Loading device registry…",
        registryFailed: "Could not load the device registry. Existing readings may be out of date.",
        registryNotReady: "Device registry is not available yet.",
        retryRegistry: "Retry",
        networkOther: "Other",
        networkGroup: "{protocol} Network",
        previewDialog: "Generate Device Health background automations",
        previewNote: "Creating again, for example after adding devices, updates the entity list in the same two automations. What you changed in them stays, also a different threshold or time.",
        previewExact: "The preview shows exactly what will be saved, with your changes in automations that already exist.",
        previewUnknown: "The preview shows new automations. One that already exists keeps your changes, and only its entity list is updated.",
        keptTrigger: "The trigger keeps its own threshold or time; only its entity list is updated. Number of entities:",
        doubleTrigger: "This automation has other triggers for the same entities, so it may send a notification twice.",
        offlineEach: "Each listed entity sends its own notification ({count} entities), so a device with several entities sends several.",
        automation: "automation",
        batteryTriggerBefore: "Trigger: battery level at or below, in %:",
        triggerOver: "over",
        batterySensorEntities: "battery sensor entities.",
        batteryAction: "Action: persistent_notification.create with entity name and current value, one notification per entity.",
        offlineTriggerBefore: "Trigger: state to",
        triggerFor: "for",
        monitoredDeviceEntities: "monitored device entities.",
        offlineAction: "Action: persistent_notification.create with entity name, one notification per entity.",
        offlineDifference: "The list has the trackers, binary sensors (also connection sensors), switches, lights, climate devices and sensors of the devices in this card, without batteries, signal, the sun and Device Health itself. This automation counts differently from the card: it watches every listed entity for “unavailable”. It does not report a connection sensor that says disconnected or a tracker that is away; the problem notifications do.",
        yamlPreview: "YAML preview",
        cancel: "Cancel",
        create: "Create",
        creating: "Creating...",
        reload: "Reload",
        batteryAlert: "Battery alert",
        offlineAlert: "Offline alert",
        noBatteryEntities: "No numeric battery sensor entities were detected, so the battery automation cannot be generated.",
        noMonitoredEntities: "No monitored device entities were detected, so the offline automation cannot be generated.",
        haStateNotReady: "Home Assistant state is not available yet. Open the card after Home Assistant finishes loading and try again.",
        batteryLimit: "Detected {count} battery sensors. The automation will use the first 150.",
        automationCreated: "Created automation {id}.",
        automationUpdated: "Updated existing automation {id}.",
        automationCreateFailed: "Failed to create automation {id}: {detail}",
        automationUpdateFailed: "Failed to update automation {id}: {detail}",
        automationReadFailed: "Could not check whether automation {id} already exists, so nothing was saved in it: {detail}",
        generationFailed: "Automation generation failed: {detail}",
        reloadCalled: "automation.reload service called.",
        reloadFailed: "automation.reload failed: {detail}",
        haRequestFailed: "Home Assistant request failed.",
        haHttpError: "Home Assistant request failed (HTTP {status}).",
        haPermissionDenied: "Home Assistant denied this request. Check administrator permissions.",
        haRequestRejected: "Home Assistant rejected this request. Check the configuration and available services.",
        haOutcomeUnknown: "The request outcome is unknown. Check the automation configuration before trying again.",
        automationWriteUnconfirmed: "Write of automation {id} is unconfirmed: {detail}",
        reloadUnconfirmed: "Reload is unconfirmed: {detail}",
        automationResultScope: "Result covers configuration writes and reload, not future alert delivery.",
        alert_type_battery_critical: "battery critical",
        alert_type_battery_warning: "battery warning",
        alert_type_signal_weak: "signal weak",
        alert_type_offline: "offline",
        alert_type_unavailable: "unavailable",
        introHeadline: "Device battery / signal / last-seen health.",
        introStep1: "Search devices by name and filter by connection status.",
        introStep2: "Use the Batteries and Network tabs to review battery levels and signal readings.",
        introStep3: "Read each device’s model and last state change in the Devices table.",
        dismissIntro: "Dismiss",
        optionalSupport: "Optional support for HA Tools",
        dismissSupport: "Dismiss support link",
        show: "Show",
        elapsedDays: "days",
        elapsedHours: "hours",
        elapsedMinutes: "minutes",
        backgroundAlerts: "Background alerts (24/7)",
        backgroundNote: "Creates native Home Assistant automations so alerts keep working with this panel closed.",
        generateAutomations: "Generate automations…",
        battery: "Battery",
        notCreated: "not created",
        automationActive: "active",
        automationDisabled: "disabled",
        automationUnknown: "unknown",
        lastTriggered: "last triggered",
        never: "never",
        deviceHealth: "Device Health",
        devices: "Devices",
        batteries: "Batteries",
        network: "Network",
        alerts: "Alerts",
        searchDevices: "Search devices...",
        all: "All",
        online: "Online",
        offline: "Offline",
        unavailable: "Unavailable",
        unknown: "No entity state",
        toggleGrouping: "Group by area",
        totalDevices: "Total Devices",
        unlinkedEntities: "Entities without a registered device",
        availability: "Availability",
        name: "Name",
        type: "Type",
        status: "Status",
        lastSeen: "Last state change",
        uptime: "Since change",
        noNetworkEvidence: "No connection evidence in the device registry.",
        levelWorstFirst: "Lowest first",
        batteryHealthSummary: "Battery Health Summary",
        lastChanged: "Last changed",
        networkDevices: "{protocol} Devices",
        networkOtherDevices: "Other Devices",
        signalStrengthDist: "Signal Strength Distribution",
        activeAlerts: "Active Alerts",
        noActiveAlerts: "No active alerts",
        alertHistory: "Alert History (Last 20)",
        dismiss: "Hide",
        page: "Page",
        of: "of",
        itemsPerPage: "Items per page",
        previous: "Previous",
        next: "Next",
      },
      pl: {
        editorTitle: "Tytuł",
        editorBatteryWarning: "Ostrzeżenie baterii (%)",
        editorBatteryCritical: "Krytyczny poziom baterii (%)",
        genericDevice: "Urządzenie",
        registryLoading: "Ładowanie rejestru urządzeń…",
        registryFailed: "Nie udało się pobrać rejestru urządzeń. Dotychczasowe odczyty mogą być nieaktualne.",
        registryNotReady: "Rejestr urządzeń nie jest jeszcze dostępny.",
        retryRegistry: "Spróbuj ponownie",
        networkOther: "Inne",
        networkGroup: "Sieć: {protocol}",
        previewDialog: "Podgląd automatyzacji Device Health",
        previewNote: "Ponowne utworzenie, na przykład po dodaniu urządzeń, aktualizuje listę encji w tych samych dwóch automatyzacjach. To, co w nich zmieniono, zostaje, także inny próg lub czas.",
        previewExact: "Podgląd pokazuje dokładnie to, co zostanie zapisane, razem z Twoimi zmianami w istniejących automatyzacjach.",
        previewUnknown: "Podgląd pokazuje nowe automatyzacje. Ta, która już istnieje, zachowa Twoje zmiany; zaktualizowana zostanie tylko jej lista encji.",
        keptTrigger: "Wyzwalacz zachowuje własny próg lub czas; zmienia się tylko lista encji. Liczba encji:",
        doubleTrigger: "Ta automatyzacja ma inne wyzwalacze dla tych samych encji, więc może wysłać powiadomienie dwa razy.",
        offlineEach: "Każda encja z listy wysyła osobne powiadomienie (liczba encji: {count}), więc urządzenie z kilkoma encjami wyśle ich kilka.",
        automation: "automatyzacja",
        batteryTriggerBefore: "Wyzwalacz: poziom baterii równy lub niższy, w %:",
        triggerOver: "dla",
        batterySensorEntities: "encji czujników baterii.",
        batteryAction: "Akcja: persistent_notification.create z nazwą encji i bieżącą wartością, jedno powiadomienie na encję.",
        offlineTriggerBefore: "Wyzwalacz: zmiana stanu na",
        triggerFor: "przez",
        monitoredDeviceEntities: "monitorowanych encji urządzeń.",
        offlineAction: "Akcja: persistent_notification.create z nazwą encji, jedno powiadomienie na encję.",
        offlineDifference: "Lista zawiera trackery, czujniki binarne (także połączenia), przełączniki, światła, klimatyzację i czujniki urządzeń z tej karty, bez baterii, sygnału, słońca i samego Device Health. Ta automatyzacja liczy inaczej niż karta: pilnuje stanu „niedostępne” każdej encji z listy. Nie zgłasza czujnika połączenia ze stanem „rozłączono” ani urządzenia śledzonego poza domem; zgłaszają je powiadomienia o problemach.",
        yamlPreview: "Podgląd YAML",
        cancel: "Anuluj",
        create: "Utwórz",
        creating: "Tworzenie...",
        reload: "Wczytanie ponownie",
        batteryAlert: "Alert baterii",
        offlineAlert: "Alert niedostępności",
        noBatteryEntities: "Nie wykryto liczbowych encji czujników baterii, więc nie można wygenerować automatyzacji baterii.",
        noMonitoredEntities: "Nie wykryto monitorowanych encji urządzeń, więc nie można wygenerować automatyzacji niedostępności.",
        haStateNotReady: "Stany Home Assistant nie są jeszcze dostępne. Otwórz kartę po zakończeniu ładowania i spróbuj ponownie.",
        batteryLimit: "Wykryto {count} czujników baterii. Automatyzacja użyje pierwszych 150.",
        automationCreated: "Utworzono automatyzację {id}.",
        automationUpdated: "Zaktualizowano istniejącą automatyzację {id}.",
        automationCreateFailed: "Nie udało się utworzyć automatyzacji {id}: {detail}",
        automationUpdateFailed: "Nie udało się zaktualizować automatyzacji {id}: {detail}",
        automationReadFailed: "Nie udało się sprawdzić, czy automatyzacja {id} już istnieje, więc nic w niej nie zapisano: {detail}",
        generationFailed: "Generowanie automatyzacji nie powiodło się: {detail}",
        reloadCalled: "Wywołano usługę automation.reload.",
        reloadFailed: "Ponowne wczytanie automatyzacji (automation.reload) nie powiodło się: {detail}",
        haRequestFailed: "Żądanie Home Assistant nie powiodło się.",
        haHttpError: "Żądanie Home Assistant nie powiodło się (HTTP {status}).",
        haPermissionDenied: "Home Assistant odrzucił żądanie. Sprawdź uprawnienia administratora.",
        haRequestRejected: "Home Assistant odrzucił żądanie. Sprawdź konfigurację i dostępne usługi.",
        haOutcomeUnknown: "Wynik żądania jest nieznany. Sprawdź konfigurację automatyzacji przed ponowieniem.",
        automationWriteUnconfirmed: "Zapis automatyzacji {id} jest niepotwierdzony: {detail}",
        reloadUnconfirmed: "Ponowne wczytanie jest niepotwierdzone: {detail}",
        automationResultScope: "Wynik dotyczy zapisu konfiguracji i ponownego wczytania, nie przyszłego doręczenia alertów.",
        alert_type_battery_critical: "krytyczny poziom baterii",
        alert_type_battery_warning: "niski poziom baterii",
        alert_type_signal_weak: "słaby sygnał",
        alert_type_offline: "offline",
        alert_type_unavailable: "niedostępne",
        introHeadline: "Stan baterii, sygnału i ostatniej aktywności urządzeń.",
        introStep1: "Wyszukuj urządzenia po nazwie i filtruj je według stanu połączenia.",
        introStep2: "W zakładkach Baterie i Sieć sprawdzaj poziomy baterii oraz odczyty sygnału.",
        introStep3: "W tabeli Urządzenia odczytuj model i ostatnią zmianę stanu każdego urządzenia.",
        dismissIntro: "Zamknij instrukcję",
        optionalSupport: "Dobrowolne wsparcie HA Tools",
        dismissSupport: "Ukryj link do wsparcia",
        show: "Pokaż",
        elapsedDays: "dni",
        elapsedHours: "godz.",
        elapsedMinutes: "min",
        backgroundAlerts: "Alerty w tle (24/7)",
        backgroundNote: "Tworzy automatyzacje Home Assistant, aby alerty działały także przy zamkniętym panelu.",
        generateAutomations: "Generuj automatyzacje…",
        battery: "Bateria",
        notCreated: "nie utworzono",
        automationActive: "aktywna",
        automationDisabled: "wyłączona",
        automationUnknown: "stan nieznany",
        lastTriggered: "ostatnio uruchomiona",
        never: "nigdy",
        deviceHealth: "Stan urządzeń",
        devices: "Urządzenia",
        batteries: "Baterie",
        network: "Sieć",
        alerts: "Alerty",
        searchDevices: "Szukaj urządzeń…",
        all: "Wszystkie",
        online: "Online",
        offline: "Offline",
        unavailable: "Niedostępne",
        unknown: "Brak stanu encji",
        toggleGrouping: "Grupuj według obszaru",
        totalDevices: "Wszystkie urządzenia",
        unlinkedEntities: "Encje bez zarejestrowanego urządzenia",
        availability: "Dostępność",
        name: "Nazwa",
        type: "Typ",
        status: "Status",
        lastSeen: "Ostatnia zmiana stanu",
        uptime: "Od zmiany",
        noNetworkEvidence: "Brak danych o połączeniu w rejestrze urządzeń.",
        levelWorstFirst: "Najsłabsze najpierw",
        batteryHealthSummary: "Podsumowanie stanu baterii",
        lastChanged: "Ostatnio zmienione",
        networkDevices: "Urządzenia {protocol}",
        networkOtherDevices: "Inne urządzenia",
        signalStrengthDist: "Rozkład siły sygnału (dBm)",
        activeAlerts: "Aktywne alerty",
        noActiveAlerts: "Brak aktywnych alertów",
        alertHistory: "Historia alertów (ostatnie 20)",
        dismiss: "Ukryj",
        page: "Strona",
        of: "z",
        itemsPerPage: "Elementów na stronie",
        previous: "Poprzednia",
        next: "Następna",
      },
    };
  }

  _t(key) {
    const lang = this._hass?.language?.startsWith('pl') ? 'pl' : 'en';
    const T = HADeviceHealth._translations;
    return (T[lang] || T['en'])[key] || T['en'][key] || key;
  }

  setConfig(config) {
    // New 5.4 keys are validated first, so an invalid one leaves the card unchanged.
    const layout = LAYOUT.normalizeCardLayoutConfig(dhLayoutInput(config), DH_LAYOUT);
    this._raw = config;
    this._layout = layout;
    this._lovelaceConfigured = true;
    this._config = {
      ...HADeviceHealth.getStubConfig(),
      variant: "full",
      ...config,
    };
    for (const [key, fallback] of Object.entries(HADeviceHealth.getStubConfig())) {
      if (typeof fallback === 'number') this._config[key] = this._getConfigNumber(key, fallback);
    }
    this._config.variant = layout.variant || 'full';
    this._areaFilter = typeof config.area_id === 'string' ? config.area_id : '';
    if (this._historyDevice && (this._historyDevice === '@area' ? !this._areaFilter : !this._inArea(this._deviceArea(this._historyDevice)))) { this._historyDevice=''; this._cancelDeviceHistory('not_checked',true); }
    const availableTabs = this._visibleTabs();
    if (availableTabs.includes(config.default_tab)) this._activeTab = config.default_tab;
    else if (!availableTabs.includes(this._activeTab)) this._activeTab = availableTabs[0];
    for (const result of [this._historyResult, this._historyProgress]) {
      if (result) result.episodes = this._historyEpisodes(result.rows);
    }
    if (this._hass) this._update();
  }

  // A sidebar panel (panel_custom) never receives Lovelace setConfig.
  _isPanelMode() {
    return this._lovelaceConfigured !== true;
  }

  // What the card renders from hass.states, without serializing anything.
  // The relevant id list is cached and rebuilt only when the entity count or
  // the entity registry changes. Home Assistant replaces a state object when
  // that entity changes, so the snapshot keeps the objects themselves; a new
  // object counts as a change only when its state, last_changed or one of the
  // attributes the views display differs (_sameStateSnapshot).
  _computeStateHash() {
    const states = this._hass?.states;
    if (!states) return null;
    const previous = this._cachedStateHash;
    // The same states object (a hass update for another reason) changes nothing.
    if (previous && previous.states === states && previous.registry === this._entityRegistry && previous.registrySize === this._entityRegistry.size) return previous;
    const count = Object.keys(states).length;
    if (!this._hashEntityIds || this._hashEntityCount !== count || this._hashRegistry !== this._entityRegistry ||
      this._hashRegistrySize !== this._entityRegistry.size) {
      this._hashEntityCount = count;
      this._hashRegistry = this._entityRegistry;
      this._hashRegistrySize = this._entityRegistry.size;
      this._hashEntityIds = Object.keys(states).filter(entityId => this._isHashRelevant(entityId, states[entityId])).sort();
    }
    const ids = this._hashEntityIds;
    const refs = new Array(ids.length);
    for (let i = 0; i < ids.length; i++) refs[i] = states[ids[i]];
    return { states, count, ids, refs, registry: this._entityRegistry, registrySize: this._entityRegistry.size };
  }

  _sameStateSnapshot(next, previous) {
    if (!next || !previous) return next === previous;
    if (next === previous) return true;
    if (next.count !== previous.count || next.ids !== previous.ids) return false;
    for (let i = 0; i < next.refs.length; i++) {
      const a = previous.refs[i], b = next.refs[i];
      if (a === b) continue;
      if (!a || !b || a.state !== b.state || a.last_changed !== b.last_changed) return false;
      const aa = a.attributes || {}, ba = b.attributes || {};
      for (const key of _HASH_ATTRIBUTES) if (aa[key] !== ba[key]) return false;
    }
    return true;
  }

  _isHashRelevant(entityId, state) {
    if (this._entityRegistry.has(entityId) || entityId.startsWith('device_tracker.') ||
      entityId === 'automation.ha_device_health_battery_alert' ||
      entityId === 'automation.ha_device_health_offline_alert') return true;
    // A battery sensor can start unavailable and become numeric later; keep
    // candidates in the list so that transition is not missed.
    const attrs = state?.attributes || {};
    return attrs.device_class === 'battery' || entityId.includes('_battery') || entityId.includes('battery_level') ||
      this._isBatteryLevelEntity(entityId, state);
  }

  // Theme luminance reads computed CSS. Only a new HA themes object or theme
  // selection (or a first connection, see connectedCallback) can change it;
  // ordinary state pushes reuse the same references and skip style reads.
  _applyTheme(hass) {
    this._themeApplied = this.isConnected;
    this._themeRef = hass?.themes;
    this._selectedThemeRef = hass?.selectedTheme;
    try {
      const style = this.isConnected ? getComputedStyle(this) : null;
      var _bg = style ? (style.getPropertyValue('--card-background-color') || style.getPropertyValue('--primary-background-color') || '').trim() : '';
      var _d = false;
      if (_bg) {
        var _h, _r, _g, _b, _m;
        if (_bg.charAt(0) === '#') { _h = _bg.slice(1); if (_h.length === 3) _h = _h.replace(/(.)/g, '$1$1'); _r = parseInt(_h.slice(0,2),16); _g = parseInt(_h.slice(2,4),16); _b = parseInt(_h.slice(4,6),16); }
        else { _m = _bg.match(/[\d.]+/g); if (_m) { _r = +_m[0]; _g = +_m[1]; _b = +_m[2]; } }
        if (_r != null) _d = (0.2126*_r + 0.7152*_g + 0.0722*_b) / 255 < 0.5;
      } else if (hass && hass.themes) { _d = !!hass.themes.darkMode; }
      this.classList.toggle('bento-dark', _d);
    } catch (e) {}
  }

  set hass(hass) {
    if (!this._themeApplied || this._themeRef !== hass?.themes || this._selectedThemeRef !== hass?.selectedTheme) this._applyTheme(hass);
    if (hass?.language) this._lang = hass.language.startsWith('pl') ? 'pl' : 'en';
    // 5.4.1: plain string keys, nothing is serialized on a hass update.
    const displayProfile = [hass?.language, hass?.locale?.language, hass?.locale?.time_zone, hass?.locale?.time_format, hass?.locale?.date_format, hass?.config?.time_zone].map(String).join('\u001f');
    const displayProfileChanged = this._displayProfile !== displayProfile;
    this._displayProfile = displayProfile;
    const registrySession = this._readSession(hass);
    const registrySessionChanged = this._registrySession && !this._sameReadSession(this._registrySession, registrySession);
    const backgroundIdentityChanged = this._backgroundAutomationUserId !== hass?.user?.id;
    if (registrySessionChanged || backgroundIdentityChanged || hass?.user?.is_admin !== true) {
      if (this._backgroundAutomationOperation) this._backgroundAutomationOperation.cancelled = true;
      this._backgroundAlertDialog = null;
      this._backgroundAlertResult = null;
    }
    this._backgroundAutomationUserId = hass?.user?.id;
    if (registrySessionChanged) {
      this._clearOfflineTimer();
      this._stopRegistryUpdates();
      this._registryEpoch++;
      this._registryLoading = null;
      this._registryLoadedAt = 0;
      this._registryRetryAt = 0;
      this._registryFailed = false;
      this._registryStatus = 'idle';
      this._entityRegistry.clear();
      this._deviceRegistry.clear();
      this._alerts = [];
      this._alertHistory = [];
      this._alertEpisodes.clear();
      this._acknowledgedAlerts.clear();
      this._cachedStateHash = null;
    }
    this._registrySession = registrySession;
    this._hass = hass;
    // When this device received these states; the latest update in them is looked up only when needed.
    if (this._seenStates !== hass?.states) { this._seenStates = hass?.states; this._seenStatesAt = Date.now(); }
    this._syncPanelToolbarV541();
    if (this._fullDialog?.isConnected) this._fullDialog.hass = hass; else this._fullDialog = null;
    this._placementGuardV53?.observe(hass);
    this._dashboardPlacementV53?.update();
    if (hass?.user?.is_admin !== true) this.shadowRoot.querySelector('[data-device-dashboard-footer]')?.remove();
    this._syncAccess(registrySession);
    const historyContextChanged = this._syncHistoryContext();
    if (!this._canAccess('diagnostics', 'visible') || !this._canAccess('diagnostics', 'read')) {
      this._render();
      return;
    }
    this._loadRegistries();
    this._subscribeRegistryUpdates();
    if (haToolsPersistence) haToolsPersistence.setHass(hass);
    if (this._firstRender) {
      this._firstRender = false;
      this._cachedStateHash = this._computeStateHash();
      this._run(() => { this._generateAlerts(); this._render(); });
      return;
    }
    // Locale and administrator controls can change without any sensor change.
    // Rendered scalars also detect an in-place update of HA's user object.
    if (displayProfileChanged || historyContextChanged || registrySessionChanged || backgroundIdentityChanged || this._renderedLang !== this._lang || this._renderedIsAdmin !== (hass?.user?.is_admin === true) || this._renderedAreas !== hass?.areas) {
      this._render();
    }
    // Small sizes may show the published entities, which the hash below can miss.
    if (this._isSmall()) {
      const signature = this._smallEntitySignature();
      if (signature !== this._smallSignature) { this._smallSignature = signature; this._render(); }
    }
    // A refresh is already on its way and reads the states of that moment.
    if (this._renderScheduled) return;
    // Check if relevant state actually changed
    const newHash = this._computeStateHash();
    if (this._sameStateSnapshot(newHash, this._cachedStateHash)) { this._cachedStateHash = newHash; return; }
    this._cachedStateHash = newHash;
    // Throttle: only re-render every _throttleMs
    const now = Date.now();
    if (now - this._lastRenderTime < this._throttleMs) {
      this._renderScheduled = true;
      this._renderTimer = setTimeout(() => {
        this._renderTimer = null;
        this._renderScheduled = false;
        if (!this.isConnected) { this._cachedStateHash = null; return; }
        this._cachedStateHash = this._computeStateHash();
        this._refresh();
      }, this._throttleMs - (now - this._lastRenderTime));
      return;
    }
    this._refresh();
  }

  // Repairs UTF-8 text that was read as Latin-1. Plain ASCII and text with any other
  // letter cannot be that; the rest is tried once per text (a failed try is slow).
  _sanitize(s) {
    if (typeof s === 'string' && (/^[\x00-\x7f]*$/.test(s) || /[^\x00-\xff]/.test(s))) return s;
    let text = _dhSanitized.get(s);
    if (text === undefined) {
      try { text = decodeURIComponent(escape(s)); } catch(e) { text = s; }
      if (_dhSanitized.size > 5000) _dhSanitized.clear();
      _dhSanitized.set(s, text);
    }
    return text;
  }

  // Alerts and drawing need the same lists; within one synchronous run they are made once.
  _run(work) {
    if (this._made) return work();
    this._made = new Map();
    try { return work(); } finally { this._made = null; }
  }

  _once(key, make) {
    if (!this._made) return make();
    if (!this._made.has(key)) this._made.set(key, make());
    return this._made.get(key);
  }

  // New states or time: the alerts, then the screen.
  _refresh() {
    this._run(() => {
      this._generateAlerts();
      if (this._domBuilt) this._updateContent(); else this._render();
    });
  }

  // Same session/epoch pattern as Network Map; this plugin reads native HA
  // registries rather than the integration's list_devices endpoint.
  _readSession(hass = this._hass) {
    return { connection: hass?.connection, userId: hass?.user?.id, admin: hass?.user?.is_admin, active: hass?.user?.is_active, groups: (Array.isArray(hass?.user?.group_ids) ? hass.user.group_ids : []).map(String).join('\u001f'), instance: hass?.config?.instance_id };
  }

  _sameReadSession(a, b) {
    return a.connection === b.connection && a.userId === b.userId && a.admin === b.admin && a.active === b.active && a.groups === b.groups && a.instance === b.instance;
  }

  _syncAccess(session) {
    const components = this._hass?.config?.components;
    const active = Array.isArray(components) ? components.includes('ha_device_health') : this._accessMode !== 'legacy';
    const changed = !this._accessSession || !this._sameReadSession(this._accessSession, session);
    const previous = this._accessSession;
    this._accessSession = session;
    // Unsaved notification settings stay with the administrator who chose them.
    if (previous && (previous.userId !== session.userId || previous.admin !== session.admin || previous.instance !== session.instance)) this._forgetNotifyDraft();
    if (!active) {
      if (this._accessMode === 'legacy' && !Array.isArray(components)) return;
      if (this._withoutBackend && !changed) return;
      this._withoutBackend = true;
      // Without a connection there is nobody to ask.
      if (this._hass.connection && typeof this._hass.callWS === 'function') { this._invalidateAccess('pending'); this._readEntry(); }
      else if (this._accessMode !== 'legacy') this._invalidateAccess('legacy');
      return;
    }
    if (changed || this._withoutBackend || this._accessMode === 'legacy') {
      this._withoutBackend = false;
      this._invalidateAccess('pending');
      this._subscribeAccess();
    }
  }

  // 5.4.4: Home Assistant names only loaded integrations in config.components. One
  // that is disabled is missing there after a restart, exactly like one that was
  // never installed, so its entry is asked for. Every user may read that list.
  async _readEntry() {
    const hass = this._hass, session = this._readSession(hass), epoch = this._accessEpoch;
    const current = () => this.isConnected && epoch === this._accessEpoch && this._sameReadSession(session, this._readSession());
    let timer, entries;
    try {
      const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('access_timeout')), 5000); });
      entries = await Promise.race([Promise.resolve().then(() => hass.callWS({type:'config_entries/get', domain:DH_DOMAIN})), deadline]);
    } catch (error) {
      if (error?.code !== 'unknown_command') { if (current()) this._accessFailed(error); return; }
    } finally { clearTimeout(timer); }
    if (!current()) return;
    if (Array.isArray(entries) && entries.some(entry => entry?.domain === DH_DOMAIN && entry.source !== 'ignore')) {
      if (this._accessMode !== 'not_loaded') { this._invalidateAccess('not_loaded'); this._render(); }
      // Removed later: the card on its own opens again.
      clearTimeout(this._accessRetryTimer);
      this._accessRetryTimer = setTimeout(() => { this._accessRetryTimer = null; if (this.isConnected) this._readEntry(); }, DH_ACCESS_RETRY_MS);
      return;
    }
    this._invalidateAccess('legacy');
    this._loadRegistries();
    this._subscribeRegistryUpdates();
    this._render();
  }

  async _subscribeAccess() {
    if (this._withoutBackend) return this._readEntry();
    const connection = this._hass?.connection, session = this._readSession(), epoch = this._accessEpoch;
    try {
      if (!this.isConnected || connection?.connected !== true || typeof connection.subscribeMessage !== 'function') throw new Error('offline');
      const unsubscribe = await connection.subscribeMessage(() => {
        if (!this.isConnected || !this._sameReadSession(session, this._readSession())) return;
        _accessConnections.get(connection)?.pending.clear();
        this._invalidateAccess('pending', false);
        this._render();
        this._refreshAccess();
      }, {type:'ha_device_health/access/subscribe'});
      if (!this.isConnected || epoch !== this._accessEpoch || !this._sameReadSession(session, this._readSession())) { unsubscribe(); return; }
      this._accessUnsubscribe = unsubscribe;
      this._startAccessPolling(connection);
      await this._refreshAccess();
    } catch (error) {
      if (epoch === this._accessEpoch && this._sameReadSession(session, this._readSession())) this._accessFailed(error);
    }
  }

  // 5.4.4: why access could not be read, in the backend's words, and another try
  // by itself. Access stays closed meanwhile.
  _accessFailed(error) {
    if (error?.code === 'not_loaded') { this._setNotLoaded(); return; }
    const reason = ['unauthorized', 'invalid_policy'].includes(error?.code) ? error.code : 'failed';
    if (this._accessMode === 'error' && this._accessError === reason) {
      // The same answer again: settings being repaired on screen stay.
      this._accessUnsubscribe?.(); this._accessUnsubscribe = null;
      this._stopAccessPolling();
      clearTimeout(this._accessRetryTimer);
    } else this._invalidateAccess('error');
    this._accessError = reason;
    if (this.isConnected) this._accessRetryTimer = setTimeout(() => {
      this._accessRetryTimer = null;
      if (this.isConnected && this._accessMode === 'error') this._subscribeAccess();
    }, DH_ACCESS_RETRY_MS);
    this._render();
  }

  // Added to Home Assistant but not running: the saved restrictions are unknown,
  // so nothing opens. The subscription and the polling notice when it is back.
  _setNotLoaded() {
    if (this._accessMode !== 'not_loaded') { this._invalidateAccess('not_loaded', false); this._render(); }
    if (!this._accessPollingConnection && this._hass?.connection) this._startAccessPolling(this._hass.connection);
  }

  _notLoadedMessage() {
    const pl = this._lang === 'pl', admin = this._hass?.user?.is_admin === true;
    if (pl) return admin
      ? 'Integracja Device Health nie jest załadowana. W menu Ustawienia → Urządzenia oraz usługi znajdź „Device Health” i włącz ją albo wybierz „Wczytaj ponownie”.'
      : 'Integracja Device Health nie jest załadowana. Poproś administratora o sprawdzenie integracji.';
    return admin
      ? 'Device Health is not loaded. In Settings → Devices & services, find “Device Health” and enable it or choose “Reload”.'
      : 'Device Health is not loaded. Ask an administrator to check the integration.';
  }

  _startAccessPolling(connection) {
    if (!this.isConnected) return; // An answer that came after the card was taken away.
    let shared = _accessConnections.get(connection);
    if (!shared) {
      shared = {cards:new Set(),pending:new Map(),timer:null};
      shared.timer = setInterval(() => {
        for (const card of shared.cards) card._refreshAccess();
      }, 10000);
      _accessConnections.set(connection, shared);
    }
    shared.cards.add(this);
    this._accessPollingConnection = connection;
  }

  _stopAccessPolling() {
    const connection = this._accessPollingConnection;
    if (!connection) return;
    const shared = _accessConnections.get(connection);
    shared?.cards.delete(this);
    if (shared && !shared.cards.size) {
      clearInterval(shared.timer);
      _accessConnections.delete(connection);
    }
    this._accessPollingConnection = null;
  }

  _readAccess(hass, session) {
    const shared = _accessConnections.get(hass.connection);
    const key = JSON.stringify([session.userId,session.admin,session.active,session.groups,session.instance]);
    if (shared?.pending.has(key)) return shared.pending.get(key);
    let timeout;
    const deadline = new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('access_timeout')), 5000); });
    const request = Promise.resolve().then(() => hass.callWS({type:'ha_device_health/access'}));
    const pending = Promise.race([request, deadline]).finally(() => {
      clearTimeout(timeout);
      if (shared?.pending.get(key) === pending) shared.pending.delete(key);
    });
    shared?.pending.set(key,pending);
    return pending;
  }

  _invalidateAccess(mode = 'pending', unsubscribe = true) {
    this._accessEpoch++;
    clearTimeout(this._accessRetryTimer); this._accessRetryTimer = null;
    clearTimeout(this._registryRetryTimer); this._registryRetryTimer = null;
    this._accessError = '';
    this._registryFailed = false;
    this._registryRetryAt = 0; // Its timer is gone: the next read must not wait for an update of Home Assistant.
    if (unsubscribe && this._accessUnsubscribe) this._accessUnsubscribe();
    if (unsubscribe) this._accessUnsubscribe = null;
    if (unsubscribe) this._stopAccessPolling();
    this._accessMode = mode;
    this._access = null;
    this._accessPolicy = null;
    this._cancelDeviceHistory('denied', true);
    if (this._backgroundAutomationOperation) this._backgroundAutomationOperation.cancelled = true;
    this._backgroundAlertDialog = null;
    this._backgroundAlertResult = null;
    this._dashboardPlacementV53?.close();
    this._registryEpoch++;
    this._registryLoading = null;
    this._registryLoadedAt = 0;
    this._entityRegistry.clear();
    this._deviceRegistry.clear();
    this._alerts = [];
    this._alertHistory = [];
    this._alertEpisodes.clear();
    this._acknowledgedAlerts.clear();
    this._notifyStatus = '';
    this._accessMissed = false;
  }

  _forgetNotifyDraft() {
    this._notifyDraft = null;
    this._notifyServices = null;
    this._notifyStatus = '';
  }

  _canAccess(feature, operation) {
    if (this._accessMode === 'legacy' || this._accessMode === 'absent') return true;
    return this._accessMode === 'ready' && this._access?.features?.[feature]?.[operation] === true;
  }

  // strict: before an action. Otherwise one failed read in a row does not close
  // the card; the next one, 10 seconds later, does.
  async _refreshAccess(strict = false) {
    if (this._accessMode === 'legacy' || this._accessMode === 'absent') return true;
    if (this._withoutBackend) return false;
    const hass = this._hass, session = this._readSession(hass), epoch = this._accessEpoch;
    try {
      const access = await this._readAccess(hass, session);
      if (!this.isConnected || epoch !== this._accessEpoch || !this._sameReadSession(session, this._readSession())) return false;
      if (access?.status === 'absent') {
        this._stopAccessPolling();
        this._access = null;
        this._accessMode = 'absent';
        this._loadRegistries();
        this._render();
        return true;
      }
      if (access?.status === 'not_loaded') { this._setNotLoaded(); return false; }
      if (access?.status !== 'active' || !access.features || !Number.isInteger(access.revision)) throw new Error('invalid_access');
      const oldAccess = this._access;
      const changed = !oldAccess || oldAccess.revision !== access.revision || oldAccess.can_manage !== access.can_manage || oldAccess.entry_id !== access.entry_id || JSON.stringify(oldAccess.features) !== JSON.stringify(access.features);
      if (oldAccess && changed) {
        this._invalidateAccess('pending', false);
      }
      if (access.can_manage !== true) this._forgetNotifyDraft();
      if (this._accessMode === 'error') this._accessPolicy = null; // Repaired elsewhere.
      this._accessMissed = false;
      this._access = access;
      this._accessMode = 'ready';
      if (!this._accessPollingConnection) this._startAccessPolling(hass.connection);
      if (changed) {
        if (this._canAccess('diagnostics', 'visible') && this._canAccess('diagnostics', 'read')) this._loadRegistries();
        this._render();
      } else if (oldAccess?.battery_threshold !== access.battery_threshold) {
        // The integration's low battery threshold changed: count again.
        this._generateAlerts(); this._render();
      } else if (oldAccess?.totals !== access.totals && this._isSmall()) this._render();
      return true;
    } catch (error) {
      if (epoch !== this._accessEpoch || !this._sameReadSession(session, this._readSession())) return false;
      if (!strict && this._accessMode === 'ready' && !this._accessMissed && !DH_ACCESS_ANSWERS.includes(error?.code)) this._accessMissed = true;
      else this._accessFailed(error);
      return false;
    }
  }

  // Damaged access settings: an administrator can save them anew.
  _repairsAccess() { return this._accessMode === 'error' && this._accessError === 'invalid_policy' && this._hass?.user?.is_admin === true; }

  _managesAccess() {
    return this._repairsAccess() || (this._accessMode === 'ready' && this._access?.can_manage === true && this._hass?.user?.is_admin === true && Boolean(this._access.entry_id));
  }

  _renderAccessManagement() {
    if (!this._managesAccess()) return '';
    const pl = this._lang === 'pl';
    if (!this._accessPolicy) return `<button type="button" class="access-manage"${this._accessOpening ? ' disabled' : ''}>${pl ? 'Dostęp do funkcji' : 'Feature access'}</button>${this._accessPolicyError ? `<p role="alert">${_esc(this._accessPolicyError)}</p>` : ''}`;
    const names = pl ? {diagnostics:'Diagnostyka',history:'Historia',actions:'Akcje',visible:'Widoczność',read:'Odczyt',execute:'Wykonanie',inherit:'Domyślne',household:'Domownicy',admin:'Administratorzy',selected_users:'Wybrani użytkownicy'} : {diagnostics:'Diagnostics',history:'History',actions:'Actions',visible:'Visibility',read:'Read',execute:'Execute',inherit:'Default',household:'Household',admin:'Administrators',selected_users:'Selected users'};
    const operations = {diagnostics:['visible','read'],history:['visible','read'],actions:['visible','read','execute']};
    const rows = Object.entries(operations).flatMap(([feature, types]) => types.map(operation => {
      const rule = (this._accessDraft || this._accessPolicy.policy.features)?.[feature]?.[operation] || {mode:'inherit'};
      const id = `${feature}-${operation}`;
      return `<div class="access-rule"><label>${names[feature]} · ${names[operation]} <select data-access-rule="${id}">${['inherit','household','admin','selected_users'].map(mode=>`<option value="${mode}" ${rule.mode === mode ? 'selected' : ''}>${names[mode]}</option>`).join('')}</select></label>${this._renderAccessUsers(id, rule.user_ids || [], rule.mode !== 'selected_users')}</div>`;
    })).join('');
    return `<section class="access-policy"><h3>${pl ? 'Dostęp do funkcji' : 'Feature access'}</h3><p>${pl ? 'Ograniczenia działają w ramach uprawnień Home Assistant.' : 'Restrictions apply within Home Assistant permissions.'}</p><div class="access-policy-rows">${rows}</div>${this._accessPolicyError ? `<p role="alert">${_esc(this._accessPolicyError)}</p>` : ''}<div class="access-actions"><button type="button" class="access-save"${this._accessSaving ? ' disabled' : ''}>${pl ? 'Zapisz' : 'Save'}</button><button type="button" class="access-cancel">${pl ? 'Anuluj' : 'Cancel'}</button></div></section>`;
  }

  // 5.4.3: "Selected users" are chosen by name from the Home Assistant users
  // (config/auth/list, administrators only). Without that list the IDs are
  // typed, with where Home Assistant shows them.
  _renderAccessUsers(id, chosen, hidden) {
    const pl = this._lang === 'pl';
    const users = this._accessUsers;
    if (!Array.isArray(users)) return `<label class="access-users" data-access-users-for="${id}"${hidden ? ' hidden' : ''}>${pl ? 'Wybrani użytkownicy: identyfikatory, po jednym w wierszu' : 'Selected users: user IDs, one per line'}<textarea data-access-users="${id}" rows="2">${_esc(chosen.join('\n'))}</textarea><small>${pl ? 'Nie udało się odczytać listy użytkowników Home Assistant. Identyfikator użytkownika: w menu Ustawienia → Osoby → zakładka Użytkownicy (widoczna w trybie zaawansowanym) → użytkownik.' : 'The list of Home Assistant users could not be read. A user ID: Settings → People → Users tab (shown in advanced mode) → the user.'}</small></label>`;
    const known = new Set(users.map(user => user.id));
    const rows = [...users.map(user => [user.id, user.name]), ...chosen.filter(userId => !known.has(userId)).map(userId => [userId, `${userId} (${pl ? 'nie ma już takiego użytkownika' : 'no longer a user'})`])];
    return `<fieldset class="access-users" data-access-user-list="${id}" data-access-users-for="${id}"${hidden ? ' hidden' : ''}><legend>${pl ? 'Wybrani użytkownicy' : 'Selected users'}</legend>${rows.length ? rows.map(([userId, name]) => `<label><input type="checkbox" value="${_esc(userId)}"${chosen.includes(userId) ? ' checked' : ''}> ${_esc(name)}</label>`).join('') : `<p>${pl ? 'Brak użytkowników.' : 'No users.'}</p>`}</fieldset>`;
  }

  _bindAccessManagement() {
    this.shadowRoot.querySelector('.access-manage')?.addEventListener('click', () => this._openAccessManagement());
    this.shadowRoot.querySelector('.access-cancel')?.addEventListener('click', () => { this._accessPolicy = null; this._accessPolicyError = ''; this._render(); });
    this.shadowRoot.querySelector('.access-save')?.addEventListener('click', () => this._saveAccessManagement());
    for (const select of this.shadowRoot.querySelectorAll('[data-access-rule]')) select.addEventListener('change', () => {
      const users = this.shadowRoot.querySelector(`[data-access-users-for="${select.dataset.accessRule}"]`);
      if (users) users.hidden = select.value !== 'selected_users';
    });
  }

  async _openAccessManagement() {
    const hass = this._hass, session = this._readSession(), epoch = this._accessEpoch;
    if (this._accessOpening || !this._managesAccess()) return;
    this._pendingFocus = this._focusSpot();
    this._accessOpening = true;
    this._render();
    try {
      const users = Promise.resolve().then(() => hass.callWS({type:'config/auth/list'})).then(list => Array.isArray(list)
        ? list.filter(user => user && typeof user.id === 'string' && !user.system_generated && user.is_active !== false)
          .map(user => ({id:user.id, name:String(user.name || user.username || user.id)})).sort((a, b) => a.name.localeCompare(b.name))
        : null, () => null);
      const entryId = this._access?.entry_id || (await hass.callWS({type:'config_entries/get', domain:DH_DOMAIN})).find(entry => entry.domain === DH_DOMAIN && entry.state === 'loaded').entry_id;
      this._accessEntryId = entryId;
      const result = await hass.callWS({type:'ha_device_health/policy/get', entry_id:entryId});
      this._accessUsers = await users;
      if (epoch !== this._accessEpoch || !this._sameReadSession(session, this._readSession())) return;
      if (!result?.policy?.features || !Number.isInteger(result.revision)) throw new Error('invalid_policy');
      this._accessPolicy = result;
      this._accessPolicyError = '';
    } catch (_) {
      if (epoch !== this._accessEpoch || !this._sameReadSession(session, this._readSession())) return;
      this._accessPolicyError = this._lang === 'pl' ? 'Nie udało się odczytać ustawień dostępu.' : 'Could not read access settings.';
    } finally {
      this._accessOpening = false;
      if (this.isConnected) this._render();
    }
  }

  async _saveAccessManagement() {
    const hass = this._hass, session = this._readSession(), epoch = this._accessEpoch, entryId = this._accessEntryId;
    // One save at a time: a second tap while it runs sends nothing.
    if (this._accessSaving || !this._managesAccess() || !entryId || !this._accessPolicy) return;
    this._pendingFocus = this._focusSpot();
    this._accessSaving = true;
    this._render();
    try { await this._saveAccessPolicy(hass, session, epoch, entryId); } finally {
      this._accessSaving = false;
      if (this.isConnected && this.shadowRoot.querySelector('.access-save:disabled')) this._render();
    }
  }

  // 5.4.4: what is chosen on screen survives a tab change and any other redraw,
  // until it is saved, cancelled or access changes.
  _captureAccessDraft() {
    if (!this._accessPolicy) { this._accessDraft = null; return; }
    const rules = this.shadowRoot.querySelectorAll('[data-access-rule]');
    if (!rules.length) return;
    const draft = {};
    for (const select of rules) {
      const [feature, operation] = select.dataset.accessRule.split('-');
      const list = this.shadowRoot.querySelector(`[data-access-user-list="${select.dataset.accessRule}"]`);
      (draft[feature] ||= {})[operation] = {mode:select.value, user_ids:list ? [...list.querySelectorAll('input:checked')].map(input => input.value)
        : this.shadowRoot.querySelector(`[data-access-users="${select.dataset.accessRule}"]`).value.split('\n')};
    }
    this._accessDraft = draft;
  }

  async _saveAccessPolicy(hass, session, epoch, entryId) {
    this._captureAccessDraft();
    const features = {};
    for (const [feature, operations] of Object.entries(this._accessDraft || {})) for (const [operation, rule] of Object.entries(operations)) {
      (features[feature] ||= {})[operation] = rule.mode === 'selected_users'
        ? {mode:rule.mode, user_ids:rule.user_ids.map(id => id.trim()).filter(Boolean)} : {mode:rule.mode};
    }
    try {
      await hass.callWS({type:'ha_device_health/policy/set',entry_id:entryId,revision:this._accessPolicy.revision,policy:{schema:1,features}}).finally(() => { this._accessSaving = false; });
      if (epoch !== this._accessEpoch || !this._sameReadSession(session, this._readSession())) return;
      const repaired = this._accessMode === 'error';
      this._accessPolicyError = '';
      this._invalidateAccess('pending', repaired);
      await (repaired ? this._subscribeAccess() : this._refreshAccess());
    } catch (error) {
      if (epoch !== this._accessEpoch || !this._sameReadSession(session, this._readSession())) return;
      if (error?.code === 'not_saved') {
        // Nothing changed on the server: the choices stay on screen, ready to save again.
        this._accessPolicyError = this._lang === 'pl' ? 'Nie zapisano ustawień. Sprawdź wolne miejsce na dysku i log Home Assistanta, a potem zapisz ponownie.' : 'Settings were not saved. Check the free disk space and the Home Assistant log, then save again.';
        this._render();
        return;
      }
      this._accessPolicyError = this._lang === 'pl' ? 'Nie zapisano ustawień. Sprawdź uprawnienia i odczytaj aktualne ustawienia ponownie.' : 'Settings were not saved. Check permissions and reload the current settings.';
      this._accessPolicy = null;
      this._render();
    }
  }

  _accessOnlyText() {
    const pl = this._lang === 'pl';
    if (this._accessMode === 'pending') return pl ? 'Sprawdzanie dostępu…' : 'Checking access…';
    if (this._accessMode === 'not_loaded') return this._notLoadedMessage();
    if (this._accessMode === 'error' && this._accessError === 'invalid_policy') return this._hass?.user?.is_admin === true
      ? (pl ? 'Zapisane ustawienia dostępu do funkcji są uszkodzone, dlatego dostęp jest zamknięty. Otwórz poniżej „Dostęp do funkcji”, sprawdź reguły i zapisz je ponownie.'
        : 'The saved feature access settings are damaged, so access is closed. Open “Feature access” below, check the rules and save them again.')
      : (pl ? 'Ustawienia dostępu są uszkodzone. Poproś administratora o ich naprawę.' : 'The access settings are damaged. Ask an administrator to repair them.');
    if (this._accessMode === 'error' && this._accessError !== 'unauthorized') return pl ? 'Nie udało się sprawdzić dostępu. Karta sama spróbuje ponownie.' : 'Access could not be checked. The card tries again by itself.';
    return pl ? 'Brak dostępu do diagnostyki.' : 'Diagnostics access is unavailable.';
  }

  _renderAccessOnly() {
    const pl = this._lang === 'pl';
    const focus = this._focusSpot();
    const markup = `<style>:host{display:block;color:var(--primary-text-color)}.access-container{padding:16px;background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:12px}button,select,textarea{font:inherit;min-height:44px}label{display:grid;gap:4px;margin:12px 0}textarea{width:100%;box-sizing:border-box}</style><div class="access-container" role="status">${_esc(this._accessOnlyText())} ${this._accessMode === 'error' ? `<button class="access-retry">${pl ? 'Ponów' : 'Retry'}</button>` : ''} ${this._renderAccessManagement()}</div>`;
    // A repeated try that ends the same way is not announced again.
    if (markup === this._lastAccessHtml && this.shadowRoot.querySelector('.access-container')) return;
    this.shadowRoot.innerHTML = markup;
    this._lastAccessHtml = markup;
    this._domBuilt = false;
    this.shadowRoot.querySelector('.access-retry')?.addEventListener('click', () => {
      this._invalidateAccess('pending');
      this._render();
      this._subscribeAccess();
    });
    this._bindAccessManagement();
    this._restoreFocus(focus);
  }

  // 5.4.4: a full redraw keeps keyboard focus. A control that is disabled while
  // it works gets it back afterwards; one that is gone hands it to its neighbour.
  // Focus on something outside this card. Not when only a container of the card has it.
  _focusElsewhere() {
    let active = this.ownerDocument.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    if (!active || active === this.ownerDocument.body || this.shadowRoot.activeElement) return false;
    for (let node = this; node; node = node.assignedSlot || node.parentNode || node.host) if (node === active) return false;
    return true;
  }

  _focusSpot() {
    const root = this.shadowRoot, active = root.activeElement;
    if (active) return {tag:active.localName, key:_dhNodeKey(active), index:[...root.querySelectorAll(active.localName)].filter(node => _dhNodeKey(node) === _dhNodeKey(active)).indexOf(active), names:[...active.classList],
      ...(active.localName === 'textarea' ? {caret:[active.selectionStart, active.selectionEnd, active.selectionDirection], scroll:active.scrollTop} : {})};
    return this._focusElsewhere() ? null : this._pendingFocus || null;
  }

  _focusNeighbour(names) {
    const name = Object.keys(DH_FOCUS_NEXT).find(item => names.includes(item));
    return name && DH_FOCUS_NEXT[name].map(selector => this.shadowRoot.querySelector(selector)).find(_dhUsable) || null;
  }

  _restoreFocus(spot) {
    const root = this.shadowRoot;
    this._pendingFocus = null;
    if (!spot || root.activeElement || this._focusElsewhere()) return;
    const node = [...root.querySelectorAll(spot.tag)].filter(item => _dhNodeKey(item) === spot.key)[spot.index];
    const target = _dhUsable(node) ? node : this._focusNeighbour(spot.names);
    if (target) {
      target.focus({preventScroll:true});
      if (target === node && spot.caret) { target.setSelectionRange(...spot.caret); target.scrollTop = spot.scroll; }
    }
    // Also while access is being checked: the controls come back after it.
    else if (node?.disabled || this._accessMode === 'pending') this._pendingFocus = spot;
  }

  _stopRegistryUpdates() {
    this._registrySubscriptionEpoch++;
    this._registryConnection = null;
    for (const unsubscribe of this._registryUnsubs) unsubscribe();
    this._registryUnsubs = [];
    this._registryDirty = false;
  }

  _subscribeRegistryUpdates() {
    const connection = this._hass?.connection;
    if (!this.isConnected || !connection?.subscribeEvents || this._registryConnection === connection) return;
    this._registryConnection = connection;
    const session = this._readSession();
    const epoch = this._registrySubscriptionEpoch;
    const current = () => this.isConnected && epoch === this._registrySubscriptionEpoch && this._sameReadSession(session, this._readSession());
    for (const type of ['device_registry_updated', 'entity_registry_updated']) {
      Promise.resolve(connection.subscribeEvents(() => {
        if (!current()) return;
        if (this._registryLoading) this._registryDirty = true;
        else this._loadRegistries(true);
      }, type)).then(unsubscribe => {
        if (current()) this._registryUnsubs.push(unsubscribe);
        else unsubscribe();
      }).catch(() => { /* Periodic reads and explicit retry remain available. */ });
    }
  }

  _registrySubscribed() {
    return this._registryConnection != null && this._registryConnection === this._hass?.connection && this._registryUnsubs.length >= 2;
  }

  _loadRegistries(explicitRetry = false) {
    if (!this._canAccess('diagnostics', 'visible') || !this._canAccess('diagnostics', 'read')) return;
    if (!this._hass?.callWS || this._registryLoading) return;
    if (!explicitRetry && (Date.now() < this._registryRetryAt || Date.now() - this._registryLoadedAt < 300000)) return;
    // 5.4.1: while both registry subscriptions are live they report every
    // change, so the 5-minute re-read runs only without them.
    if (!explicitRetry && this._registryLoadedAt && this._registryStatus === 'ready' && this._registrySubscribed()) return;
    const hass = this._hass;
    const session = this._readSession(hass);
    const epoch = ++this._registryEpoch;
    const current = () => this.isConnected && epoch === this._registryEpoch && this._sameReadSession(session, this._readSession());
    this._registryStatus = 'loading';
    this._registryDirty = false;
    const pending = Promise.resolve().then(() => Promise.all([
      hass.callWS({ type: 'config/entity_registry/list' }),
      hass.callWS({ type: 'config/device_registry/list' })
    ])).then(([entities, devices]) => {
      if (!current()) return;
      this._entityRegistry = new Map(entities.map(entry => [entry.entity_id, entry]));
      this._deviceRegistry = new Map(devices.map(entry => [entry.id, entry]));
      this._registryLoadedAt = Date.now();
      this._registryRetryAt = 0;
      this._registryFailed = false;
      this._registryStatus = 'ready';
      this._cachedStateHash = this._computeStateHash();
      this._generateAlerts();
      this._render(true);
    }).catch(() => {
      if (!current()) return;
      this._registryStatus = 'error';
      this._registryFailed = true;
      this._registryRetryAt = Date.now() + DH_REGISTRY_RETRY_MS;
      // Try again also when no Home Assistant update comes.
      clearTimeout(this._registryRetryTimer);
      this._registryRetryTimer = setTimeout(() => {
        this._registryRetryTimer = null;
        if (!this.isConnected || this._registryStatus !== 'error') return;
        this._registryRetryAt = this._registryLoadedAt = 0;
        this._loadRegistries();
      }, DH_REGISTRY_RETRY_MS);
      this._render(true);
    }).finally(() => {
      if (this._registryLoading !== pending) return;
      this._registryLoading = null;
      if (current() && this._registryDirty) this._loadRegistries(true);
    });
    this._registryLoading = pending;
    if (explicitRetry) this._render(true);
    return pending;
  }

  _update() {
    this._generateAlerts();
    this._render();
  }

  _ht(key) {
    const labels = {
      title: ['Recorded device history', 'Zapisana historia urządzenia'],
      device: ['Device', 'Urządzenie'], range: ['Range', 'Zakres'], days: ['days', 'dni'],
      load: ['Load / refresh', 'Pobierz / odśwież'], chart: ['Chart', 'Wykres'], data: ['Data', 'Dane'],
      idle: ['Select a device, then load its Recorder history.', 'Wybierz urządzenie i pobierz jego historię z Recorder.'],
      loading: ['Reading Recorder…', 'Odczyt Recorder…'], loaded: ['Recorder read finished.', 'Odczyt Recorder zakończony.'],
      partial: ['Partial result. Limits, missing sources or invalid records are listed below.', 'Wynik częściowy. Limity, brakujące źródła lub błędne rekordy opisano poniżej.'],
      no_data: ['No recorded samples returned. Quiet period, exclusions, retention and access filtering cannot be distinguished.', 'Nie zwrócono zapisanych próbek. Nie można rozróżnić ciszy, wykluczenia, retencji i filtrowania dostępu.'],
      unsupported: ['History is unsupported here. Requires History/Recorder and a supported Core version; household access requires Core 2026.5.0 or newer.', 'Historia nie jest tutaj obsługiwana. Wymaga History/Recorder i obsługiwanego Core; dostęp domownika wymaga Core 2026.5.0 lub nowszego.'],
      denied: ['History access denied.', 'Odmowa dostępu do historii.'], timeout: ['History deadline exceeded. Refresh explicitly when the pending read settles.', 'Przekroczono czas odczytu historii. Odśwież ręcznie po zakończeniu oczekującego odczytu.'],
      offline: ['Connection unavailable. Recovery requires an explicit refresh.', 'Połączenie niedostępne. Po przywróceniu odśwież ręcznie.'],
      error: ['History could not be read.', 'Nie udało się odczytać historii.'],
      not_checked: ['Selection changed. Load history for this selection.', 'Wybór zmieniony. Pobierz historię tego wyboru.'],
      stale: ['Previous read — stale', 'Poprzedni odczyt — nieaktualny'],
      caveat: ['Recorder state updates only. Retention and continuous coverage are unknown. Silence is not a gap or device downtime.', 'Tylko aktualizacje stanu z Recorder. Retencja i ciągłość pokrycia są nieznane. Cisza nie oznacza luki ani niedostępności urządzenia.'],
      source: ['Source / method', 'Źródło / metoda'], zone: ['Display time zone', 'Strefa wyświetlania'],
      first: ['First actual record', 'Pierwszy rzeczywisty rekord'], last: ['Last actual record', 'Ostatni rzeczywisty rekord'],
      samples: ['Projected rows', 'Wiersze projekcji'], limits: ['Limits', 'Limity'],
      cap: ['Result truncated at a client limit.', 'Wynik ucięty na limicie klienta.'],
      enabled: ['Enabled registered members', 'Włączone encje w rejestrze'], omitted: ['Members omitted because they are not currently readable or exceed the entity cap', 'Encje pominięte, bo nie są obecnie czytelne lub przekraczają limit'],
      unknown: ['Unknown', 'Nieznane'], missing: ['Requested entities without returned records', 'Żądane encje bez zwróconych rekordów'],
      invalid: ['Rejected records', 'Odrzucone rekordy'], entities: ['Requested sources', 'Żądane źródła'],
      battery: ['Battery sample', 'Próbka baterii'], reported_available: ['Entity reported a state', 'Encja zgłosiła stan'],
      reported_unknown: ['Entity reported unknown', 'Encja zgłosiła stan „nieznany”'], reported_unavailable: ['Entity reported unavailable', 'Encja zgłosiła stan „niedostępne”'],
      connection: ['Measured connection state', 'Zmierzony stan połączenia'],
      details: ['Selected record', 'Wybrany rekord'], select: ['Select a mark or a Data row to inspect its exact value.', 'Wybierz punkt lub wiersz danych, aby sprawdzić dokładną wartość.'],
      queriedUntil: ['Read through (UTC)', 'Odczytano do (UTC)'], queries: ['Completed daily queries', 'Ukończone zapytania dobowe'],
      time: ['Recorded at', 'Czas zapisu'], value: ['Value / state', 'Wartość / stan'], events: ['Entity availability and measured connection events', 'Zdarzenia dostępności encji i zmierzonego połączenia'],
      eventNote: ['Entity unknown/unavailable is not evidence that the physical device was offline.', 'Stan encji „nieznany” lub „niedostępne” nie dowodzi niedostępności fizycznego urządzenia.'],
      recordPrevious: ['Previous record', 'Poprzedni rekord'], recordNext: ['Next record', 'Następny rekord'],
      snapshot: ['Current state snapshot — separate from Recorder history.', 'Bieżący stan — osobno od historii Recorder.'],
      page: ['Page', 'Strona'], previous: ['Previous', 'Poprzednia'], next: ['Next', 'Następna'],
      session: ['Existing alert history below contains observations from this browser session.', 'Dotychczasowa historia alertów poniżej zawiera obserwacje z tej sesji przeglądarki.'],
      inspected: ['Inspected records', 'Sprawdzone rekordy'], subset: ['Visible member entities queried', 'Odpytywane widoczne encje urządzenia'],
      points: ['Recorded samples. Horizontal steps show the previous recorded value between marks; continuous coverage is unknown.', 'Zapisane próbki. Poziome schodki pokazują poprzednią zapisaną wartość między punktami; ciągłość pokrycia jest nieznana.'],
      episodes: ['Recorded episodes', 'Zapisane epizody'],
      entity_availability: ['Entity unknown / unavailable', 'Encja: stan nieznany lub niedostępny'],
      measured_connection: ['Measured connection off', 'Zmierzony brak połączenia'],
      battery_low: ['Low battery level', 'Niski poziom baterii'],
      batteryEpisodeThreshold: ['Battery episodes use the current warning threshold', 'Epizody baterii używają bieżącego progu ostrzeżenia'],
      recorded_transition: ['Start: recorded transition', 'Początek: zapisana zmiana stanu'],
      first_observation: ['First negative observation; actual onset unknown', 'Pierwsza negatywna obserwacja; rzeczywisty początek nieznany'],
      recovery_recorded: ['Recovery recorded', 'Powrót zapisany'],
      recovery_unconfirmed: ['Recovery unconfirmed', 'Powrót niepotwierdzony'],
      observedSpan: ['Observed span; not physical downtime', 'Zaobserwowany odstęp; nie czas awarii urządzenia'],
      episodeNote: ['One episode per recorded negative sequence. Missing recovery is unconfirmed; empty history does not prove there were no incidents.', 'Jeden epizod na zapisany ciąg negatywnych stanów. Brak powrotu jest niepotwierdzony; pusta historia nie dowodzi braku incydentów.'],

    };
    return labels[key]?.[this._lang === 'pl' ? 1 : 0] || key;
  }

  _historyMembers() {
    // No device chosen for history: nothing to read, and no pass over the registry on every update.
    if (!this._historyDevice) return { all: 0, visible: 0, ids: [] };
    const all = [...this._entityRegistry].filter(([id,entry]) => !entry.disabled_by && (this._historyDevice==='@area' ? Boolean(this._areaFilter) && this._deviceRegistry.has(entry.device_id) && this._inArea(this._entityArea(id)) : entry.device_id === this._historyDevice));
    const visible = all.filter(([id]) => Object.hasOwn(this._hass?.states || {}, id));
    return { all: all.length, visible: visible.length, ids: visible.map(([id]) => id).sort().slice(0, 16) };
  }

  _historyContextKey() {
    const hass = this._hass, user = hass?.user;
    const members = this._historyMembers();
    const attrs = id => { const a = this._hass.states[id]?.attributes || {}; return [id, a.device_class, a.unit_of_measurement, a.source_type, a.tracking_type].map(String).join('\u001e'); };
    return [this._historyDevice, this._areaFilter, this._historyDays, this._historyDevice==='@area' ? Boolean(this._areaFilter) : this._deviceRegistry.has(this._historyDevice), this._registryEpoch, user?.id, user?.is_admin === true,
      user?.is_owner === true, user?.is_active, (Array.isArray(user?.group_ids) ? user.group_ids : []).map(String).join(','), hass?.config?.version,
      members.all, members.visible, ...members.ids.map(attrs)].map(String).join('\u001f');
  }

  _cancelDeviceHistory(state = 'not_checked', clear = false) {
    this._historyEpoch++;
    if (this._historyTimer !== null) clearTimeout(this._historyTimer);
    this._historyTimer = null;
    this._historyState = state;
    if (clear) {
      this._historyStale = false;
      this._historyResult = null;
      this._historySelected = null;
      this._historyAttempt = null;
      this._historyProgress = null;
      this._historyPage = 0;
      this._historyEpisodePage = 0;
      this._historyEpisodesOpen = false;
    } else if (this._historyResult) this._historyStale = true;
  }

  _bindHistoryLifecycle() {
    const connection = this._hass?.connection;
    if (connection !== this._historyConnection) {
      if (this._historyConnection?.removeEventListener) {
        this._historyConnection.removeEventListener('ready', this._historyReadyHandler);
        this._historyConnection.removeEventListener('disconnected', this._historyDisconnectHandler);
      }
      this._historyListenersBound = false;
      if (this._historyConnection) this._cancelDeviceHistory('not_checked', true);
      this._historyConnectionReady = connection?.connected === true;
      this._historyConnection = connection;
    }
    if (this.isConnected && connection?.addEventListener && !this._historyListenersBound) {
      connection.addEventListener('ready', this._historyReadyHandler);
      connection.addEventListener('disconnected', this._historyDisconnectHandler);
      this._historyListenersBound = true;
    }
    if (this.isConnected && !this._historyBrowserBound) {
      window.addEventListener('online', this._historyOnlineHandler);
      window.addEventListener('offline', this._historyOfflineHandler);
      this._historyBrowserBound = true;
    }
  }

  _syncHistoryContext() {
    const previousEpoch = this._historyEpoch;
    this._bindHistoryLifecycle();
    const user = this._hass?.user;
    const identity = [user?.id, user?.is_admin === true, user?.is_owner === true, user?.is_active, ...(Array.isArray(user?.group_ids) ? user.group_ids : [])].map(String).join('\u001f');
    const key = this._historyContextKey();
    if (this._historyIdentity !== undefined && this._historyIdentity !== identity) this._cancelDeviceHistory('not_checked', true);
    else if (this._historyContext !== undefined && key !== this._historyContext) this._cancelDeviceHistory('not_checked', true);
    if (this._historyConnected !== undefined && this._historyConnected !== (this._hass?.connection?.connected === true)) this._cancelDeviceHistory(this._hass?.connection?.connected === true ? 'not_checked' : 'offline');
    this._historyIdentity = identity;
    this._historyContext = key;
    this._historyConnected = this._hass?.connection?.connected === true;
    if (!this._historyConnected) this._historyConnectionReady = false;
    return previousEpoch !== this._historyEpoch;
  }

  _historySupportState() {
    const hass = this._hass;
    if (!this._canAccess('history', 'visible') || !this._canAccess('history', 'read')) return 'denied';
    if (!hass?.user?.id || hass.user.is_active === false) return 'denied';
    if (!this.isConnected || !this._historyBrowserOnline || navigator.onLine === false || hass.connection?.connected !== true || this._historyConnectionReady !== true) return 'offline';
    if (typeof hass.callWS !== 'function' || this._registryStatus !== 'ready') return 'unsupported';
    if (Array.isArray(hass.config?.components) && !hass.config.components.includes('history')) return 'unsupported';
    const match = /^(\d{4})\.(\d{1,2})\.(\d+)(?:(a|b|rc)(\d+))?$/.exec(hass.config?.version || '');
    if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return 'unsupported';
    const version = Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]);
    if (version < 20240100 || (hass.user.is_admin !== true && (version < 20260500 || (version === 20260500 && match[4])))) return 'unsupported';
    if (this._historyDevice==='@area' ? !this._areaFilter : !this._deviceRegistry.has(this._historyDevice)) return 'not_checked';
    return null;
  }

  // Core history/history_during_period result, NOT REST/full-state objects.
  _historyProject(raw, { start, end, entityIds }) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid_history_shape');
    const rows = [], seen = new Set(), missing = [];
    let invalid = 0, inspected = 0, capped = false, firstRecord = null, lastRecord = null;
    const add = (entityId, time, kind, state, value = null, unit = '') => {
      const id = JSON.stringify([entityId, time, kind, state, unit]);
      if (seen.has(id)) return;
      seen.add(id);
      if (rows.length >= 2400) { capped = true; return; }
      rows.push({id,entityId,time,utc:new Date(time).toISOString(),kind,state,value,unit});
    };
    for (const entityId of entityIds) {
      if (!Object.hasOwn(raw, entityId) || !raw[entityId]?.length) {
        if (Object.hasOwn(raw, entityId) && !Array.isArray(raw[entityId])) throw new Error('invalid_history_shape');
        missing.push(entityId); continue;
      }
      const states = raw[entityId];
      if (!Array.isArray(states)) throw new Error('invalid_history_shape');
      // Do not sort an unbounded response. The endpoint has no server row cap.
      if (states.length > 12000 || inspected + states.length > 12000) { capped = true; break; }
      inspected += states.length;
      let previousAvailability = null;
      for (const record of [...states].sort((a, b) => (a?.lu || 0) - (b?.lu || 0))) {
        if (!record || typeof record.s !== 'string' || !record.s.trim() || typeof record.lu !== 'number' ||
            !Number.isFinite(record.lu) || !Number.isFinite(record.lu * 1000) ||
            record.lu * 1000 < start || record.lu * 1000 >= end || Math.abs(record.lu * 1000) > 8640000000000000) { invalid++; continue; }
        const time = Math.round(record.lu * 1000), attrs = record.a;
        firstRecord = firstRecord === null ? time : Math.min(firstRecord, time);
        lastRecord = lastRecord === null ? time : Math.max(lastRecord, time);
        const availability = record.s === 'unavailable' ? 'reported_unavailable' : record.s === 'unknown' ? 'reported_unknown' : 'reported_available';
        if (availability !== previousAvailability) add(entityId,time,availability,record.s);
        previousAvailability = availability;
        if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) { invalid++; continue; }
        const namedBattery = (entityId.includes('_battery') || entityId.includes('battery_level')) && !attrs.device_class && attrs.unit_of_measurement === '%';
        if (attrs.device_class === 'battery' || namedBattery) {
          const unit = attrs.unit_of_measurement;
          const number = Number(record.s);
          if (!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(record.s.trim()) || !['%', 'V', 'mV'].includes(unit) || !Number.isFinite(number) || number < 0 || (unit === '%' && number > 100)) {
            if (!['unknown', 'unavailable'].includes(record.s)) invalid++;
          } else add(entityId,time,'battery',record.s,number,unit);
        }
        const measuredBinary = entityId.startsWith('binary_sensor.') && attrs.device_class === 'connectivity' && ['on','off'].includes(record.s);
        const measuredTracker = entityId.startsWith('device_tracker.') && attrs.source_type !== 'gps' && attrs.tracking_type !== 'position' &&
          (attrs.source_type === 'router' || attrs.tracking_type === 'connection') && ['home','not_home'].includes(record.s);
        if (measuredBinary || measuredTracker) add(entityId,time,'connection',record.s);
      }
    }
    rows.sort((a,b)=>a.time-b.time||a.entityId.localeCompare(b.entityId)||a.kind.localeCompare(b.kind));
    return {rows,episodes:this._historyEpisodes(rows),start,end,entityIds:[...entityIds],missing,invalid,inspected,capped,coverage:'unknown',retention:'unknown',
      first:firstRecord === null ? null : new Date(firstRecord).toISOString(),
      last:lastRecord === null ? null : new Date(lastRecord).toISOString()};
  }

  _historyEpisodes(rows) {
    const episodes = [], lanes = new Map();
    for (const row of rows) {
      const kind = row.kind === 'battery' && row.unit === '%' ? 'battery_low' : row.kind === 'connection' ? 'measured_connection'
        : ['reported_available', 'reported_unknown', 'reported_unavailable'].includes(row.kind) ? 'entity_availability' : null;
      if (!kind) continue;
      const key = JSON.stringify([row.entityId, kind]);
      if (!lanes.has(key)) lanes.set(key, { previous: null, active: null });
      const lane = lanes.get(key);
      const negative = kind === 'battery_low' ? row.value <= this._lowBattery()
        : kind === 'measured_connection' ? ['off', 'not_home'].includes(row.state) : row.kind !== 'reported_available';
      if (negative && !lane.active) {
        const episode = { id: JSON.stringify([row.entityId, kind, row.utc]), entityId: row.entityId, kind,
          start: row.utc, startTime: row.time, startEvidence: lane.previous === false ? 'recorded_transition' : 'first_observation',
          end: null, endTime: null, observedSeconds: null, status: 'recovery_unconfirmed' };
        episodes.push(episode); lane.active = episode;
      } else if (!negative && lane.active) {
        lane.active.end = row.utc; lane.active.endTime = row.time;
        lane.active.observedSeconds = (row.time - lane.active.startTime) / 1000;
        lane.active.status = 'recovery_recorded'; lane.active = null;
      }
      lane.previous = negative;
    }
    return episodes.sort((a,b)=>a.startTime-b.startTime || a.entityId.localeCompare(b.entityId) || a.kind.localeCompare(b.kind));
  }

  _renderHistoryEpisodes(result) {
    if (!result) return '';
    const episodes = result.episodes || [], pages = Math.max(1, Math.ceil(episodes.length / 50));
    this._historyEpisodePage = Math.max(0, Math.min(this._historyEpisodePage, pages - 1));
    const visible = episodes.slice(this._historyEpisodePage * 50, (this._historyEpisodePage + 1) * 50);
    return `<details class="history-episodes" ${this._historyEpisodesOpen ? 'open' : ''}><summary>${this._ht('episodes')}: ${episodes.length}</summary>
      <p>${this._ht('episodeNote')}</p><p>${this._ht('batteryEpisodeThreshold')}: ≤ ${_esc(dhPercent(this._hass, this._lowBattery(), 1))}.</p><ol>${visible.map(episode=>`<li><strong>${_esc(this._ht(episode.kind))}</strong><span>${_esc(episode.entityId)}</span>
      <span>${_esc(this._ht(episode.startEvidence))}</span><time datetime="${_esc(episode.start)}">${_esc(this._historyDate(episode.startTime))} · ${_esc(episode.start)}</time>
      <strong>${_esc(this._ht(episode.status))}</strong>${episode.end ? `<time datetime="${_esc(episode.end)}">${_esc(this._historyDate(episode.endTime))} · ${_esc(episode.end)}</time><span>${this._ht('observedSpan')}: ${_esc(episode.observedSeconds)} s</span>` : ''}</li>`).join('')}</ol>
      ${pages > 1 ? `<div class="history-controls"><button type="button" class="history-episode-prev" ${this._historyEpisodePage === 0 ? 'disabled' : ''}>${this._ht('previous')}</button><span>${this._ht('page')} ${this._historyEpisodePage+1} / ${pages}</span><button type="button" class="history-episode-next" ${this._historyEpisodePage === pages-1 ? 'disabled' : ''}>${this._ht('next')}</button></div>` : ''}</details>`;
  }

  _loadDeviceHistory() {
    // The wire slot survives cancellation/deadline until the real call settles.
    if (this._historyWire) return this._historyWire;
    this._syncHistoryContext();
    const unsupported = this._historySupportState();
    if (unsupported) { this._historyState = unsupported; this._render(); return Promise.resolve(); }
    const members = this._historyMembers();
    if (!members.ids.length) { this._historyState = 'no_data'; this._historyResult = null; this._render(); return Promise.resolve(); }
    const hass = this._hass, connection = hass.connection, key = this._historyContextKey();
    const epoch = ++this._historyEpoch;
    const days = this._historyDays === 30 ? 30 : 7;
    const end = this._haClock(), start = end - days * 86400000;
    const scope = {start,end,entityIds:members.ids};
    this._historyAttempt = {...scope,visible:members.visible,all:members.all};
    this._historyState = 'loading'; this._historyStale = Boolean(this._historyResult); this._historyProgress = null;
    const current = () => this.isConnected && this._hass?.connection === connection && connection.connected === true &&
      this._historyBrowserOnline && this._historyConnectionReady === true && navigator.onLine !== false && epoch === this._historyEpoch && key === this._historyContextKey() &&
      this._canAccess('history', 'visible') && this._canAccess('history', 'read');
    this._historyTimer = setTimeout(() => {
      if (current()) {
        if (this._historyProgress?.rows.length) this._historyResult = {...this._historyProgress,capped:true,readFailure:'timeout'};
        this._cancelDeviceHistory('timeout'); this._render();
      }
    }, this._historyDeadlineMs);
    const pending = Promise.resolve().then(async () => {
      const merged = Object.fromEntries(members.ids.map(id => [id, []]));
      let count = 0, queries = 0, rejected = 0, result;
      for (let cursor = start; cursor < end; cursor += 86400000) {
        if (this._accessMode !== 'legacy' && !await this._refreshAccess(true)) return;
        if (!current()) return;
        const response = await hass.callWS({type:'history/history_during_period',start_time:new Date(cursor-1).toISOString(),
          end_time:new Date(Math.min(end,cursor+86400000)).toISOString(),entity_ids:members.ids,
          include_start_time_state:false,significant_changes_only:false,minimal_response:false,no_attributes:false});
        if (this._accessMode !== 'legacy' && !await this._refreshAccess(true)) return;
        if (!current()) return;
        if (!response || typeof response !== 'object' || Array.isArray(response)) throw new Error('invalid_history_shape');
        queries++;
        let scanCap = false;
        for (const id of members.ids) {
          if (!Object.hasOwn(response,id)) continue;
          if (!Array.isArray(response[id])) throw new Error('invalid_history_shape');
          if (response[id].length + count > 12000) { scanCap = true; break; }
          count += response[id].length;
          // Filter per-day boundaries before merging; no future/out-of-slice records.
          const accepted=response[id].filter(record => typeof record?.lu !== 'number' ||
            (record.lu * 1000 >= cursor && record.lu * 1000 < Math.min(end,cursor+86400000)));
          rejected += response[id].length-accepted.length;
          merged[id].push(...accepted);
        }
        result = this._historyProject(merged,scope);
        result.invalid += rejected;
        result.queries=queries; result.visible=members.visible; result.all=members.all;
        result.completedUntil=Math.min(end,cursor+86400000);
        if (scanCap) result.capped = true;
        this._historyProgress = result;
        if (result.capped || result.rows.length >= 2400) { result.capped = true; break; }
      }
      if (!current()) return;
      result ||= this._historyProject(merged,scope);
      result.capped ||= members.visible > members.ids.length;
      result.queries = queries; result.visible = members.visible; result.all = members.all; result.omitted = members.all-members.ids.length;
      this._historyResult = result; this._historySelected = null; this._historyPage = 0; this._historyEpisodePage = 0; this._historyStale = false;
      this._historyState = result.capped || result.invalid || result.omitted || (result.rows.length && result.missing.length) ? 'partial' : result.rows.length ? 'loaded' : 'no_data';
    }).catch(error => {
      if (!current()) return;
      this._historyState = ['unauthorized','unauthorized_entity','forbidden'].includes(error?.code) ? 'denied'
        : error?.code === 'unknown_command' ? 'unsupported' : 'error';
      if (this._historyState === 'denied') this._historyResult = null;
      else if (this._historyProgress?.rows.length) this._historyResult={...this._historyProgress,capped:true,readFailure:this._historyState};
      this._historyStale = Boolean(this._historyResult);
      // No raw server error, message, stack or response enters the UI/logs.
    }).finally(() => {
      if (this._historyWire !== pending) return;
      this._historyWire = null;
      if (this._historyTimer !== null) clearTimeout(this._historyTimer);
      this._historyTimer = null;
      if (this.isConnected) this._render();
    });
    this._historyWire = pending;
    this._render();
    return pending;
  }

  _historyZone() {
    const zone = this._hass?.config?.time_zone || 'UTC';
    try { dhIntl('DateTimeFormat', 'en', {timeZone:zone}); return zone; } catch (_) { return 'UTC'; }
  }

  // This device's own language and time zone, read again for every redraw.
  _systemFormat() {
    return this._once('system', () => new Intl.DateTimeFormat().resolvedOptions());
  }

  _displayZone() {
    return this._hass?.locale?.time_zone === 'server' ? this._historyZone() : (this._systemFormat().timeZone || this._historyZone());
  }

  _historyDate(time, dateOnly = false) {
    if (!dateOnly) return this._alertTime(time);
    const locale = this._hass?.locale || {};
    const system = this._systemFormat();
    const language = locale.language || this._hass?.language || system.locale || 'en';
    const dateLanguage = locale.date_format === 'system' ? system.locale : language;
    return dhIntl('DateTimeFormat', dateLanguage, {timeZone:this._displayZone(), year:'numeric', month:'2-digit', day:'2-digit'}).format(time);
  }

  // Times shown in the card (alerts, devices, Recorder history): HA language and
  // time zone, only the time for today, no "GMT+1". The offset is added only
  // for a time that occurs twice when the clocks go back, so both stay apart.
  _alertTime(timestamp) {
    const time = typeof timestamp === 'number' ? timestamp : Date.parse(timestamp);
    if (!Number.isFinite(time)) return '—';
    const locale = this._hass?.locale || {};
    const system = this._systemFormat();
    const language = locale.language || this._hass?.language || system.locale || 'en';
    const zone = this._displayZone();
    const day = value => dhIntl('DateTimeFormat', 'en-CA', {timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit'}).format(value);
    const hourCycle = locale.time_format === '12' ? 'h12' : locale.time_format === '24' ? 'h23' : undefined;
    const wall = value => dhIntl('DateTimeFormat', 'en-CA', {timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'}).format(value);
    const repeated = [-3600000, -1800000, 1800000, 3600000].some(shift => wall(time + shift) === wall(time));
    // Like Home Assistant's own times: "5:22:30 PM" on a 12-hour clock, "17:01:05" on 24 hours.
    const clockLanguage = locale.time_format === 'system' ? system.locale : language;
    const clockOptions = {timeZone:zone, hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle, ...(repeated ? {timeZoneName:'shortOffset'} : {})};
    const twelve = ['h11', 'h12'].includes(dhIntl('DateTimeFormat', clockLanguage, clockOptions).resolvedOptions().hourCycle);
    const clock = dhIntl('DateTimeFormat', clockLanguage, {...clockOptions, hour:twelve ? 'numeric' : '2-digit'}).format(time);
    // Only the time when HA's latest update and this device agree it is today.
    if (day(time) === day(this._haClock()) && day(time) === day(Date.now())) return clock;
    return `${dhIntl('DateTimeFormat', locale.date_format === 'system' ? system.locale : language, {timeZone:zone, year:'numeric', month:'numeric', day:'numeric'}).format(time)}, ${clock}`;
  }

  // A recorded state in the user's words (5.4.4): Home Assistant's formatting
  // when the entity exists, else ours. A value neither knows stays as recorded.
  _stateWord(row) {
    const {state, entityId, kind} = row, live = this._hass?.states?.[entityId];
    if (live && typeof this._hass.formatEntityState === 'function') {
      try {
        const text = this._hass.formatEntityState(live, state);
        if (typeof text === 'string' && text && text !== state) return text;
      } catch (_) { /* Our own words below. */ }
    }
    const pl = this._lang === 'pl';
    const link = kind === 'connection' || live?.attributes?.device_class === 'connectivity';
    const words = {
      unknown: pl ? 'nieznany' : 'unknown', unavailable: pl ? 'niedostępne' : 'unavailable',
      on: link ? (pl ? 'połączono' : 'connected') : (pl ? 'włączone' : 'on'),
      off: link ? (pl ? 'rozłączono' : 'disconnected') : (pl ? 'wyłączone' : 'off'),
      home: pl ? 'w domu' : 'home', not_home: pl ? 'poza domem' : 'away',
    };
    return Object.hasOwn(words, state) ? words[state] : state;
  }

  _historyRowText(row) {
    return `${this._historyDate(row.time)} · ${row.entityId} · ${this._ht(row.kind)} · ${row.value === null ? `${this._stateWord(row)}${row.unit ? ' '+row.unit : ''}` : dhMeasure(this._hass, row.value, row.unit)}`;
  }

  _renderDeviceHistory() {
    if (!this._canAccess('history', 'visible')) return '';
    if (!this._canAccess('history', 'read')) return `<section class="device-history" role="status">${this._ht('denied')}</section>`;
    const ui = createUiV3({language:this._lang});
    const result = this._historyResult, scope = result || this._historyAttempt;
    const code = this._historyState === 'loaded' ? 'success' : this._historyState === 'partial' ? 'partial'
      : this._historyState === 'no_data' ? 'no_data' : ['denied','error','timeout'].includes(this._historyState) ? 'error' : 'not_checked';
    const devices = [...this._deviceRegistry.values()].filter(device=>this._inArea(device.area_id || ''));
    const pageCount = Math.max(1,Math.ceil((result?.rows.length || 0)/50));
    this._historyPage = Math.min(this._historyPage,pageCount-1);
    // Both views use identical page/order; group batteries by source/unit, then events.
    const rows = (result?.rows.slice(this._historyPage*50,(this._historyPage+1)*50) || []).sort((a,b) => {
      if ((a.kind==='battery') !== (b.kind==='battery')) return a.kind==='battery' ? -1 : 1;
      if (a.kind==='battery') return a.entityId.localeCompare(b.entityId) || a.unit.localeCompare(b.unit) || a.time-b.time;
      return a.time-b.time || a.entityId.localeCompare(b.entityId) || a.kind.localeCompare(b.kind);
    });
    const selected = result?.rows.find(row=>row.id===this._historySelected);
    const selectedIndex = rows.findIndex(row=>row.id===this._historySelected);
    let visualization = '';
    if (rows.length && this._historyView === 'chart') {
      const batteryGroups = new Map();
      for (const row of rows.filter(row=>row.kind==='battery')) {
        const key = JSON.stringify([row.entityId,row.unit]);
        if (!batteryGroups.has(key)) batteryGroups.set(key,[]);
        batteryGroups.get(key).push(row);
      }
      const x = time => 10 + 80 * (time-result.start)/(result.end-result.start);
      const mark = (row,left,top) => `<button type="button" class="history-mark ${row.kind==='battery' ? 'history-battery-mark' : 'history-event-mark'}" style="left:${left}%;top:${top}%" data-history-row="${_esc(row.id)}" aria-label="${_esc(this._historyRowText(row))}" aria-pressed="${row.id===this._historySelected}"><span aria-hidden="true">${row.kind==='battery' ? '●' : row.kind==='reported_available' ? '◇' : row.kind==='connection' ? '◆' : '!'}</span></button>`;
      for (const group of batteryGroups.values()) {
        const unit=group[0].unit, values=group.map(row=>row.value);
        let min=unit==='%' ? 0 : Math.min(...values), max=unit==='%' ? 100 : Math.max(...values);
        if (min===max) { min=Math.max(0,min-0.5);max+=0.5; }
        const y=value=>max>min && Number.isFinite(max-min) ? 15+70*(1-(value-min)/(max-min)) : 50;
        const path = group.map((row,i) => {
          const prev=group[i-1];
          const gap=prev && rows.some(event=>event.entityId===row.entityId && event.kind!=="battery" && event.time>prev.time && event.time<=row.time);
          return !prev || gap ? `M${x(row.time)} ${y(row.value)}` : `H${x(row.time)} V${y(row.value)}`;
        }).join(' ');
        const threshold=unit==='%' ? `<path class="history-threshold" d="M10 ${y(this._lowBattery())}H90" stroke="var(--warning-color,#b45309)" stroke-dasharray="2 2" fill="none" vector-effect="non-scaling-stroke"/>` : '';
        visualization += `<figure class="history-figure"><figcaption>${_esc(group[0].entityId)} · ${_esc(unit)} <small>${this._ht('points')}</small></figcaption>
          <div class="history-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M10 15H90 M10 50H90 M10 85H90" stroke="var(--divider-color,#aaa)" fill="none" vector-effect="non-scaling-stroke"/>${threshold}<path class="history-step-line" d="${path}" stroke="var(--primary-color,#2563eb)" fill="none" vector-effect="non-scaling-stroke"/></svg>
          <span class="history-axis history-axis-top">${_esc(dhMeasure(this._hass, max, unit))}</span><span class="history-axis history-axis-bottom">${_esc(dhMeasure(this._hass, min, unit))}</span>
          ${group.map(row=>mark(row,x(row.time),y(row.value))).join('')}</div>
          <div class="history-dates"><span>${_esc(this._historyDate(result.start))}</span><span>${_esc(this._historyDate(result.end))}</span></div></figure>`;
      }
      const events=rows.filter(row=>row.kind!=='battery');
      if (events.length) visualization+=`<figure class="history-figure"><figcaption>${this._ht('events')}</figcaption><p>${this._ht('eventNote')}</p><div class="history-plot history-events">${events.map((row,i)=>mark(row,x(row.time),18+(i%4)*20)).join('')}</div><div class="history-dates"><span>${_esc(this._historyDate(result.start))}</span><span>${_esc(this._historyDate(result.end))}</span></div></figure>`;
    } else if (rows.length) {
      visualization=`<ol class="history-data">${rows.map(row=>`<li><button type="button" data-history-row="${_esc(row.id)}" aria-pressed="${row.id===this._historySelected}"><time datetime="${_esc(row.utc)}">${_esc(this._historyDate(row.time))}</time><strong>${_esc(this._ht(row.kind))}</strong><span>${_esc(row.entityId)}</span><span>${_esc(row.value===null ? `${this._stateWord(row)} ${row.unit || ''}`.trim() : dhMeasure(this._hass, row.value, row.unit))}</span></button></li>`).join('')}</ol>`;
    }
    return `<section class="device-history" aria-label="${this._ht('title')}">
      <h3>${this._ht('title')}</h3><p>${this._ht('caveat')}</p>${this._historyDevice==='@area' ? `<p class="history-area-scope">${this._lang==='pl'?'Trend encji należących obecnie do wybranego obszaru. Historia zmian przypisania obszarów nie jest dostępna: wcześniejsze przypisania są nieznane. Encje bez urządzenia oraz pominięte lub nieczytelne nie są wliczane.':'Trend for entities currently assigned to this area. Historical area assignments are unavailable: earlier assignments are unknown. Entities without a device, omitted or unreadable are excluded.'}</p>` : ''}
      <div class="history-controls"><label>${this._ht('device')}<select class="history-device"><option value="">—</option>${this._areaFilter ? `<option value="@area" ${this._historyDevice==='@area'?'selected':''}>${this._lang==='pl'?'Bieżący obszar:':'Current area:'} ${_esc(this._areaName(this._areaFilter==='__none__'?'':this._areaFilter))}</option>` : ''}${devices.map(device=>`<option value="${_esc(device.id)}" ${device.id===this._historyDevice?'selected':''}>${_esc(device.name_by_user||device.name||this._t('genericDevice'))}</option>`).join('')}</select></label>
      <label>${this._ht('range')}<select class="history-range">${[7,30].map(days=>`<option value="${days}" ${this._historyDays===days?'selected':''}>${days} ${this._ht('days')}</option>`).join('')}</select></label>
      <button type="button" class="history-load" ${this._historyWire?'disabled':''}>${this._ht('load')}</button></div>
      <p class="history-status" role="status">${ui.statusHtml(code)} ${_esc(this._ht(this._historyState==='idle'?'idle':this._historyState))} ${this._historyStale?`<strong>${this._ht('stale')}</strong>`:''}</p>
      ${scope?`<details class="history-provenance"><summary>${this._ht('source')}: HA Recorder</summary><dl>
        <dt>${this._ht('source')}</dt><dd>history/history_during_period · include_start_time_state=false</dd>
        <dt>${this._ht('range')}</dt><dd>${_esc(new Date(scope.start).toISOString())} → ${_esc(new Date(scope.end).toISOString())}</dd>
        <dt>${this._ht('queriedUntil')}</dt><dd>${_esc(result?.completedUntil ? new Date(result.completedUntil).toISOString() : '—')}</dd><dt>${this._ht('queries')}</dt><dd>${result?.queries||0}</dd>
        <dt>${this._ht('zone')}</dt><dd>${_esc(this._displayZone())}</dd>
        <dt>${this._ht('first')}</dt><dd>${_esc(result?.first||'—')}</dd><dt>${this._ht('last')}</dt><dd>${_esc(result?.last||'—')}</dd>
        <dt>${this._ht('samples')}</dt><dd>${result?.rows.length||0}</dd><dt>${this._ht('inspected')}</dt><dd>${result?.inspected||0}</dd>
        <dt>${this._ht('subset')}</dt><dd>${scope.entityIds.length} / ${scope.visible ?? scope.entityIds.length}</dd><dt>${this._ht('enabled')}</dt><dd>${scope.all ?? scope.entityIds.length}</dd><dt>${this._ht('omitted')}</dt><dd>${result?.omitted ?? (scope.all ?? scope.entityIds.length)-scope.entityIds.length}</dd>
        <dt>${this._ht('limits')}</dt><dd>16 ${this._ht('entities')} · 2400 ${this._ht('samples')} · 12000 ${this._ht('inspected')} · 30 × 24 h · 15 s</dd>
        <dt>${this._ht('invalid')}</dt><dd>${result?.invalid||0}</dd><dt>${this._ht('missing')}</dt><dd>${result?.missing.length||0}</dd>
        <dt>${this._ht('entities')}</dt><dd>${scope.entityIds.map(id=>_esc(id)).join('<br>')}</dd></dl></details>`:''}
      ${this._historyWeekComparison(result).length ? `<section class="history-comparison"><h4>${this._lang==='pl'?'Porównanie obserwacji połączenia':'Connection observation comparison'}</h4><p>${this._lang==='pl'?'Dwa ostatnie pełne tygodnie kalendarzowe (poniedziałek–poniedziałek) w strefie Home Assistant. Liczba zapisanych obserwacji rozłączenia, nie liczba awarii ani czas offline. Pokrycie ciągłe i retencja: nieznane; różnice mogą wynikać z braków danych.':'The last two complete calendar weeks (Monday to Monday) in the Home Assistant time zone. Counts are recorded disconnect observations, not outages or offline duration. Continuous coverage and retention are unknown; differences may reflect missing data.'}</p><ul>${this._historyWeekComparison(result).map(w=>`<li>${_esc(this._historyDate(w.start))} – ${_esc(this._historyDate(w.end))}: <strong>${w.sources ? w.observations : '—'}</strong> · ${this._lang==='pl'?'rozłączony między zapisami':'disconnected between observations'}: ${w.boundedSources ? (w.boundedOfflineSeconds / 3600).toFixed(2)+' '+(this._lang==='pl'?'encjo-godz.':'entity-hours') : '—'} · ${this._lang==='pl'?'źródła z wyświetlanymi rekordami':'sources with displayed records'} ${w.sources}/${w.requested}</li>`).join('')}</ul></section>` : ''}
      ${this._renderConnectionCoverage(result)}
      ${this._renderHistoryEpisodes(result)}
      ${result?.capped?`<p class="history-cap" role="status">${this._ht('cap')}</p>`:''}
      ${result?.rows.length?`<div class="history-controls history-view" role="group" aria-label="${this._ht('chart')} / ${this._ht('data')}"><button type="button" data-history-view="chart" aria-pressed="${this._historyView==='chart'}">${this._ht('chart')}</button><button type="button" data-history-view="data" aria-pressed="${this._historyView==='data'}">${this._ht('data')}</button></div>
      <div class="history-inspector" role="status">${selected?`<strong>${this._ht('details')}</strong><p>${_esc(this._historyRowText(selected))}</p>`:this._ht('select')}</div>
      <div class="history-controls history-step"><button type="button" class="history-record-prev" ${selectedIndex<=0?'disabled':''}>${this._ht('recordPrevious')}</button><button type="button" class="history-record-next" ${selectedIndex>=rows.length-1?'disabled':''}>${this._ht('recordNext')}</button></div>
      ${visualization}<div class="history-controls history-pages"><button type="button" class="history-prev" ${this._historyPage===0?'disabled':''}>${this._ht('previous')}</button><span>${this._ht('page')} ${this._historyPage+1} / ${pageCount}</span><button type="button" class="history-next" ${this._historyPage===pageCount-1?'disabled':''}>${this._ht('next')}</button></div>`:''}
      </section>`;
  }

  _attachHistoryEvents() {
    const root=this.shadowRoot;
    root.querySelector('.history-episodes')?.addEventListener('toggle',event=>{this._historyEpisodesOpen=event.target.open;});
    root.querySelector('.history-episode-prev')?.addEventListener('click',()=>{this._historyEpisodePage--;this._render();});
    root.querySelector('.history-episode-next')?.addEventListener('click',()=>{this._historyEpisodePage++;this._render();});
    root.querySelector('.history-load')?.addEventListener('click',()=>this._loadDeviceHistory());
    root.querySelector('.history-device')?.addEventListener('change',event=>{
      this._historyDevice=event.target.value; this._cancelDeviceHistory('not_checked',true);this._syncHistoryContext();this._render();
    });
    root.querySelector('.history-range')?.addEventListener('change',event=>{
      this._historyDays=event.target.value==='30'?30:7;this._cancelDeviceHistory('not_checked',true);this._syncHistoryContext();this._render();
    });
    root.querySelectorAll('[data-history-view]').forEach(button=>button.addEventListener('click',()=>{
      this._historyView=button.dataset.historyView;this._render();
    }));
    root.querySelectorAll('[data-history-row]').forEach(button=>button.addEventListener('click',()=>{
      this._historySelected=button.dataset.historyRow;this._render();
    }));
    const step = direction => {
      const marks=[...root.querySelectorAll('[data-history-row]')];
      const current=marks.findIndex(mark=>mark.dataset.historyRow===this._historySelected);
      const next=marks[Math.max(0,Math.min(marks.length-1,current+direction))];
      if (next) this._historySelected=next.dataset.historyRow;
      this._render();
    };
    root.querySelector('.history-record-prev')?.addEventListener('click',()=>step(-1));
    root.querySelector('.history-record-next')?.addEventListener('click',()=>step(1));
    root.querySelector('.history-prev')?.addEventListener('click',()=>{this._historyPage--;this._render();});
    root.querySelector('.history-next')?.addEventListener('click',()=>{this._historyPage++;this._render();});
  }

  _visibleTabs() {
    const all=['devices','batteries','network','alerts'];
    const visible=Array.isArray(this._config.tabs) ? all.filter(tab=>this._config.tabs.includes(tab)) : all;
    return visible.length ? visible : all;
  }

  _areas() {
    const entries=Object.values(this._hass?.areas || {});
    return entries.filter(area=>area && typeof area.area_id==='string').sort((a,b)=>String(a.name).localeCompare(String(b.name),this._lang));
  }

  _deviceArea(id) { return this._deviceRegistry.get(id)?.area_id || ''; }
  _entityArea(id) { const entry=this._entityRegistry.get(id); return entry?.area_id || this._deviceArea(entry?.device_id); }
  _inArea(area) { return !this._areaFilter || (this._areaFilter === '__none__' ? !area : this._areaFilter === area); }
  _areaName(id) { return this._hass?.areas?.[id]?.name || (id || (this._lang==='pl'?'Bez obszaru':'No area')); }

  _historyConnectionIntervals(result) {
    if (!result || result.capped || result.invalid || result.omitted || result.readFailure || result.completedUntil !== result.end) return [];
    const events=result.rows.filter(row=>['connection','reported_unknown','reported_unavailable'].includes(row.kind)).sort((a,b)=>a.time-b.time);
    const lanes=new Map(), intervals=[];
    for (const row of events) {
      if (row.kind !== 'connection') { lanes.delete(row.entityId); continue; }
      const prev=lanes.get(row.entityId);
      if (prev && row.time>prev.time) intervals.push({entityId:row.entityId,start:prev.time,end:row.time,state:['off','not_home'].includes(prev.state)?'off':'on'});
      lanes.set(row.entityId,row);
    }
    return intervals;
  }

  _renderConnectionCoverage(result) {
    if (!result) return '';
    const intervals=this._historyConnectionIntervals(result);
    const pl=this._lang==='pl';
    const span=result.end-result.start;
    const timeline=[...new Set(intervals.map(p=>p.entityId))].map(id=>`<div class="coverage-lane"><span>${_esc(id)}</span><div class="coverage-timeline" role="img" aria-label="${_esc(id)} · ${pl?'oś zapisanych przedziałów; szczegóły poniżej':'recorded intervals; details below'}">${intervals.filter(p=>p.entityId===id).map(p=>`<span class="coverage-interval ${p.state}" style="left:${100*(p.start-result.start)/span}%;width:${100*(p.end-p.start)/span}%" title="${_esc(p.entityId)} · ${_esc(this._historyDate(p.start))} – ${_esc(this._historyDate(p.end))}"></span>`).join('')}</div></div>`).join('');
    return `<section class="history-coverage"><h4>${pl?'Przedziały pomiędzy zapisami łączności':'Intervals between recorded connection states'}</h4><p>${pl?'Tylko od jednej zapisanej obserwacji łączności do następnej dla tej samej encji, po pełnym odczycie. Stan pomiędzy nimi wynika z ostatniego zapisu; nie dowodzi ciągłości Recorder ani fizycznej dostępności urządzenia. Przed pierwszą i po ostatniej obserwacji oraz po stanie „nieznany” lub „niedostępne”: nieznane. Pokrycie stanów i historia przypisań obszarów to osobne ograniczenia.':'Only between consecutive recorded connection observations of the same entity, after a complete read. The preceding recorded state is carried between observations; this does not prove continuous Recorder coverage or physical device availability. Before the first and after the last observation, and after unknown/unavailable: unknown. State coverage and historical area assignments are separate limitations.'}</p>${timeline}${intervals.length ? `<ol>${intervals.map(period=>`<li>${_esc(period.entityId)} · ${period.state==='off'?(pl?'rozłączony':'disconnected'):(pl?'połączony':'connected')} · ${_esc(this._historyDate(period.start))} – ${_esc(this._historyDate(period.end))}</li>`).join('')}</ol>` : `<p>${pl?'Brak potwierdzonych przedziałów; pokrycie nieznane.':'No bounded intervals; coverage unknown.'}</p>`}</section>`;
  }

  _historyWeekComparison(result) {
    if (!result) return [];
    const zone=this._historyZone();
    const parts=time=>Object.fromEntries(dhIntl('DateTimeFormat', 'en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(time).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
    const midnight=date=>{
      const wanted=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate());
      let guess=wanted;
      for(let i=0;i<4;i++){const p=parts(guess);const local=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);const delta=wanted-local;guess+=delta;if(!delta) break;}
      return guess;
    };
    const now=parts(result.end), today=new Date(Date.UTC(now.year,now.month-1,now.day));
    const weekday=(today.getUTCDay()+6)%7;
    const monday=new Date(today.getTime()-weekday*86400000);
    const boundaries=[0,7,14].map(days=>midnight(new Date(monday.getTime()-days*86400000)));
    if (result.start>boundaries[2]) return [];
    return [0,1].map(i=>{
      const end=boundaries[i],start=boundaries[i+1];
      const samples=result.rows.filter(row=>row.time>=start && row.time<end);
      const boundedOfflineSeconds=this._historyConnectionIntervals(result).filter(p=>p.state==='off').reduce((sum,p)=>sum+Math.max(0,Math.min(end,p.end)-Math.max(start,p.start))/1000,0);
      const boundedSources=new Set(this._historyConnectionIntervals(result).filter(p=>p.start<end && p.end>start).map(p=>p.entityId)).size;
      return {start,end,observations:samples.filter(row=>row.kind==='connection' && ['off','not_home'].includes(row.state)).length,
        boundedOfflineSeconds,boundedSources,sources:new Set(samples.map(row=>row.entityId)).size, requested:result.entityIds.length, coverage:'unknown'};
    });
  }

  _getDevices() { return this._once('Devices', () => this._readDevices()); }

  _readDevices() {
    if (!this._hass?.states) return [];
    const statesByDevice = new Map();
    for (const [entityId, entry] of this._entityRegistry) {
      if (!entry.device_id || !this._hass.states[entityId]) continue;
      if (!statesByDevice.has(entry.device_id)) statesByDevice.set(entry.device_id, []);
      statesByDevice.get(entry.device_id).push(this._hass.states[entityId]);
    }
    return [...this._deviceRegistry.values()].map(device => {
      const states = statesByDevice.get(device.id) || [];
      const available = states.filter(state => state.state !== 'unavailable' && state.state !== 'unknown');
      const connectionStates = available.filter(state => {
        const attrs = state.attributes || {};
        if (state.entity_id?.startsWith('binary_sensor.')) {
          return attrs.device_class === 'connectivity' && ['on', 'off'].includes(state.state);
        }
        // Location trackers can be away while fully connected. A scanner's
        // zone state instead reports a connection to its router/beacon.
        return state.entity_id?.startsWith('device_tracker.') &&
          attrs.source_type !== 'gps' && attrs.tracking_type !== 'position' &&
          (attrs.source_type === 'router' || attrs.tracking_type === 'connection') &&
          typeof state.state === 'string' && Boolean(state.state.trim());
      });
      const disconnectedStates = connectionStates.filter(state => ['off', 'not_home'].includes(state.state));
      // A live connection keeps the physical device online even if another
      // link is down. The offline interval begins when the final link drops.
      const offline = disconnectedStates.length > 0 && disconnectedStates.length === connectionStates.length;
      const offlineSince = offline ? disconnectedStates.map(state => state.last_changed)
        .filter(value => Number.isFinite(Date.parse(value)))
        .sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) : null;
      const latest = states.map(state => state.last_changed).filter(Boolean).sort().at(-1);
      return {
        id: device.id,
        name: this._sanitize(device.name_by_user || device.name || device.id),
        type: device.model || 'device',
        status: !states.length ? 'unknown' : !available.length ? 'unavailable' : offline ? 'offline' : 'online',
        lastSeen: latest || null,
        offlineSince: offlineSince || null,
        uptime: latest ? this._calculateUptime(latest) : '',
        domain: 'device',
      };
    });
  }

  _unlinkedEntityCount() {
    if (!this._hass?.states || (this._registryStatus !== 'ready' && !this._entityRegistry.size && !this._deviceRegistry.size)) return null;
    return Object.keys(this._hass.states).filter(entityId => {
      const deviceId = this._entityRegistry.get(entityId)?.device_id;
      return !deviceId || !this._deviceRegistry.has(deviceId);
    }).length;
  }

  _isBatteryLevelEntity(entityId, state) {
    if (!state || typeof state.state !== "string" || !state.state.trim()) return false;
    const attrs = state.attributes || {};
    // Percent thresholds cannot be applied to battery voltage or unknown units.
    // A name fallback is valid only when no conflicting device class is present.
    const batteryName = entityId.includes("_battery") || entityId.includes("battery_level");
    if (attrs.unit_of_measurement !== "%" ||
        (attrs.device_class !== "battery" && !(!attrs.device_class && batteryName))) return false;
    const level = Number(state.state);
    return Number.isFinite(level) && level >= 0 && level <= 100;
  }

  _getBatteryDevices() { return this._once('BatteryDevices', () => this._readBatteryDevices()); }

  _readBatteryDevices() {
    const batteries = [];

    if (!this._hass || !this._hass.states) {
      return [];
    }

    const states = this._hass.states;

    Object.keys(states).forEach((entityId) => {
      const state = states[entityId];
      if (!this._isBatteryLevelEntity(entityId, state)) return;
      const level = Number(state.state);
      batteries.push({
        id: entityId,
        name: this._sanitize(state.attributes.friendly_name || this._formatEntityName(entityId)),
        level: level,
        lastChanged: state.last_changed,
        device: this._sanitize(state.attributes.device_name || this._extractDeviceName(entityId)),
      });
    });

    return batteries;
  }

  _getNetworkDevices() { return this._once('NetworkDevices', () => this._readNetworkDevices()); }

  _readNetworkDevices() {
    const networks = {};
    if (!this._hass?.states) return networks;
    const signalValue = value => {
      if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
      const number = Number(value);
      return Number.isFinite(number) && number < 0 ? number : null;
    };
    const statesByDevice = new Map();
    for (const [entityId, entry] of this._entityRegistry) {
      const state = this._hass.states[entityId];
      if (!entry.device_id || !state) continue;
      if (!statesByDevice.has(entry.device_id)) statesByDevice.set(entry.device_id, []);
      statesByDevice.get(entry.device_id).push(state);
    }
    for (const device of this._deviceRegistry.values()) {
      const states = statesByDevice.get(device.id) || [];
      const connections = Array.isArray(device.connections) ? device.connections : [];
      const types = new Set(connections.map(connection => connection[0]));
      const attrs = states.map(state => state.attributes || {});
      const sourceTypes = new Set(attrs.map(a => a.source_type));
      const explicitType = attrs.map(a => String(a.connection_type || '').toLowerCase()).find(Boolean);
      const ssid = attrs.map(a => a.essid || a.ssid || a.wifi_name).find(Boolean) || '';
      const mac = connections.find(connection => connection[0] === 'mac')?.[1] || '';
      const ip = attrs.map(a => a.ip || a.ip_address || a.local_ip).find(Boolean) || '';
      let protocol = null;
      if (sourceTypes.has('bluetooth_le') || explicitType === 'ble') protocol = 'BLE';
      else if (types.has('bluetooth') || sourceTypes.has('bluetooth')) protocol = 'Bluetooth';
      else if (types.has('zigbee') || explicitType === 'zigbee') protocol = 'Zigbee';
      else if (explicitType === 'zwave' || explicitType === 'z-wave') protocol = 'Z-Wave';
      else if (explicitType === 'ethernet' || attrs.some(a => a.is_wired === true)) protocol = 'Ethernet';
      else if (explicitType === 'wifi' || ssid) protocol = 'WiFi';
      else if (mac || ip || sourceTypes.has('router')) protocol = 'Other';
      if (!protocol) continue;
      const source = states.find(state => /signal|rssi/i.test(state.entity_id || '') && signalValue(state.state) !== null) ||
        states.find(state => signalValue(state.attributes?.rssi) !== null || signalValue(state.attributes?.signal_strength) !== null);
      const value = !source ? null : /signal|rssi/i.test(source.entity_id || '') && signalValue(source.state) !== null ? signalValue(source.state) :
        signalValue(source.attributes.rssi) ?? signalValue(source.attributes.signal_strength);
      if (!networks[protocol]) networks[protocol] = [];
      networks[protocol].push({
        id: device.id,
        name: this._sanitize(device.name_by_user || device.name || device.id),
        device: this._sanitize(device.name_by_user || device.name || device.id),
        rssi: value, lastChanged: source?.last_changed || null,
        mac, ip, ssid, connectionType: protocol
      });
    }
    return networks;
  }

  _registryIdentityUnknown() {
    return Boolean(this._hass?.callWS && this._registryStatus !== 'ready' &&
      !this._entityRegistry.size && !this._deviceRegistry.size);
  }

  _clearOfflineTimer() {
    if (this._offlineTimer !== null) clearTimeout(this._offlineTimer);
    this._offlineTimer = null;
  }

  _generateAlerts() {
    this._clearOfflineTimer();
    // Initial registry failure/loading cannot establish whether two readings
    // belong to one device. Keep history untouched until identity is known.
    if (this._registryIdentityUnknown()) return;
    this._alerts = [];
    this._previousAlertEpisodes = this._alertEpisodes;
    this._alertEpisodes = new Map();
    const now = this._haClock();
    const offlineThreshold = this._config.offline_alert_minutes * 60 * 1000;
    const batteryWarning = this._lowBattery();
    const batteryCritical = this._criticalBattery();

    // Time passing is itself a producer: schedule only the nearest pending
    // offline deadline, instead of waiting for another sensor state change.
    let nextOfflineDeadline = Infinity;
    this._getDevices().forEach((device) => {
      if (device.status === "offline") {
        const deadline = Date.parse(device.offlineSince) + offlineThreshold + 1;
        if (now >= deadline) this._addAlert("offline", device.name, device.id, "critical", device.offlineSince);
        else if (Number.isFinite(deadline)) nextOfflineDeadline = Math.min(nextOfflineDeadline, deadline);
      } else if (device.status === "unavailable") {
        this._addAlert("unavailable", device.name, device.id, "warning", device.lastSeen);
      }
    });

    if (this.isConnected && Number.isFinite(nextOfflineDeadline)) {
      this._offlineTimer = setTimeout(() => {
        this._offlineTimer = null;
        if (this.isConnected && this._hass) this._run(() => { this._generateAlerts(); this._render(true); });
      }, Math.min(nextOfflineDeadline - now, 2147483647));
    }

    // Keep individual battery readings in the Batteries tab, but alert once
    // per registered physical device using its lowest percentage reading.
    const batteriesByDevice = new Map();
    this._getBatteryDevices().forEach(battery => {
      const device = this._deviceRegistry.get(this._entityRegistry.get(battery.id)?.device_id);
      const id = device?.id || battery.id;
      if (!batteriesByDevice.has(id) || battery.level < batteriesByDevice.get(id).level) {
        batteriesByDevice.set(id, { ...battery, id,
          name: device ? this._sanitize(device.name_by_user || device.name || device.id) : battery.name });
      }
    });
    batteriesByDevice.forEach(battery => {
      if (battery.level <= batteryCritical) {
        this._addAlert("battery_critical", battery.name, battery.id, "critical", battery.lastChanged);
      } else if (battery.level <= batteryWarning) {
        this._addAlert("battery_warning", battery.name, battery.id, "warning", battery.lastChanged);
      }
    });

    // Signal strength alerts
    const networks = this._getNetworkDevices();
    Object.keys(networks).forEach((protocol) => {
      networks[protocol].forEach((device) => {
        if (device.rssi < -85) {
          this._addAlert("signal_weak", device.name, device.id, "warning", device.lastChanged);
        }
      });
    });
    // Acknowledgement applies to the current continuous incident. Recovery
    // allows a later incident for the same device to notify again.
    for (const alertId of this._acknowledgedAlerts) {
      if (!this._alertEpisodes.has(alertId)) this._acknowledgedAlerts.delete(alertId);
    }
  }

  // Alert times come from Home Assistant (the state's last_changed), never from
  // the browser clock, which can be set wrong on a phone.
  _haNow() {
    const states = this._hass?.states;
    if (this._haNowFor !== states) {
      this._haNowFor = states;
      const latest = dhLatestUpdate(states);
      if (latest !== this._haNowValue) { this._haNowValue = latest; this._haSeenAt = this._seenStates === states ? this._seenStatesAt : Date.now(); }
    }
    return this._haNowValue;
  }

  // Current Home Assistant time: its latest update plus the time elapsed since
  // this device received it. Only a difference of this device's clock is used,
  // so a clock set hours ahead or behind cancels out, and a quiet system keeps
  // counting from its last update.
  _haClock() {
    const latest = this._haNow();
    return latest ? latest + Math.max(0, Date.now() - this._haSeenAt) : Date.now();
  }

  _addAlert(type, name, id, severity, since) {
    const alertId = `${type}_${id}`;
    const previous = this._previousAlertEpisodes?.get(alertId);
    const at = Date.parse(since) || this._haClock();
    const alert = { type, name, id, severity, timestamp: previous?.timestamp || new Date(at).toISOString() };
    this._alertEpisodes.set(alertId, alert);
    if (!this._acknowledgedAlerts.has(alertId)) {
      this._alerts.push(alert);
      if (!previous) {
        this._alertHistory.unshift(alert);
        if (this._alertHistory.length > 20) this._alertHistory.pop();
      }
    }
  }

  _calculateUptime(lastChanged) {
    const changedAt = Date.parse(lastChanged);
    if (!Number.isFinite(changedAt)) return '—';
    const diff = Math.max(0, this._haClock() - changedAt);
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    if (days > 0) return `${days} ${this._t('elapsedDays')}`;
    if (hours > 0) return `${hours} ${this._t('elapsedHours')}`;
    return `${Math.floor(diff / (1000 * 60))} ${this._t('elapsedMinutes')}`;
  }

  _formatEntityName(entityId) {
    return entityId.split(".")[1].split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  }

  _extractDeviceName(entityId) {
    const parts = entityId.split(".")[1].replace(/_battery|_signal|_battery_level|_rssi/g, "").split("_");
    return parts.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  }

  _getStatusColor(status) {
    const colors = { online: "#10B981", offline: "#EF4444", unavailable: "#94A3B8" };
    return colors[status] || "#94A3B8";
  }

  // One low battery threshold (5.4.3): the integration's option when it is
  // installed, so the card, its small sizes, the entities and the notifications
  // agree; the card's own battery_warning only for the card on its own.
  _lowBattery() {
    const threshold = this._access?.battery_threshold;
    return this._accessMode === 'ready' && Number.isFinite(threshold) && threshold >= 0 && threshold <= 100 ? threshold : this._config.battery_warning;
  }

  _criticalBattery() { return Math.min(this._config.battery_critical, this._lowBattery()); }

  _getBatteryColor(level) {
    if (level <= this._criticalBattery()) return "#EF4444";
    if (level <= this._lowBattery()) return "#F59E0B";
    return "#10B981";
  }

  // The bars keep the bright level colours; the numbers need readable ones.
  _levelTextColor(fill) {
    return { "#10B981": "var(--success-text)", "#3B82F6": "var(--primary-text)", "#F59E0B": "var(--warning-text)" }[fill] || "var(--error-text)";
  }

  _getSignalColor(rssi) {
    if (rssi > -50) return "#10B981";
    if (rssi > -70) return "#3B82F6";
    if (rssi > -80) return "#F59E0B";
    return "#EF4444";
  }

  _getConfigNumber(key, fallback) {
    const raw = this._config?.[key];
    if (raw == null || (typeof raw === 'string' && !raw.trim())) return fallback;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  }

  _getDetectedBatteryEntityIds() {
    if (!this._hass || !this._hass.states) return [];
    return Object.keys(this._hass.states).filter((entityId) => {
      return this._isBatteryLevelEntity(entityId, this._hass.states[entityId]);
    });
  }

  // 5.4.4: entities of the devices this card lists, so that the automation watches
  // what the card and the offline alerts count. Sun and Device Health itself have
  // no device that could drop out; batteries and signal have their own alerts.
  _getMonitoredDeviceEntityIds() {
    const states = this._hass?.states;
    if (!states) return [];
    const domains = ["device_tracker", "binary_sensor", "switch", "light", "climate", "sensor"];
    return Object.keys(states).map((entityId) => [entityId, domains.indexOf(entityId.split(".")[0])]).filter(([entityId, domain]) => {
      if (domain < 0 || (domain > 0 && (entityId.includes("_battery") || entityId.includes("_signal")))) return false;
      const entry = this._entityRegistry.get(entityId);
      return entry && this._deviceRegistry.has(entry.device_id) && !["sun", DH_DOMAIN].includes(entry.platform);
    }).sort((a, b) => a[1] - b[1]).map(([entityId]) => entityId);
  }

  // The trigger of a saved automation that this card wrote: the one with its ID. One saved
  // before 5.4.4 has none: then the only one that shares an entity and has a threshold or
  // time this card writes, or else the only one that shares an entity at all, whose values
  // somebody changed. Otherwise at is -1: ours is added, and with others for the same
  // entities double is true. same: the values are the ones this card would write now.
  _ownTrigger(saved, ours) {
    const list = value => value === undefined || value === null ? [] : Array.isArray(value) ? [...value] : [value];
    const key = "triggers" in saved ? "triggers" : "trigger", triggers = list(saved[key]), battery = ours.platform === "numeric_state";
    const minutes = value => typeof value === "object" && value ? (value.days || 0) * 1440 + (value.hours || 0) * 60 + Number(value.minutes || 0) + (value.seconds || 0) / 60
      : typeof value === "string" && /^\d+:\d+(:\d+)?$/.test(value) ? value.split(":").reduce((sum, part, index) => sum + part * [60, 1, 1 / 60][index], 0) : Number(value ?? NaN) / 60;
    const others = item => ["attribute", "from", "not_from", "not_to", "above", "value_template"].some(name => item[name] !== undefined);
    // Up to 5.4.3 the battery trigger had the threshold itself, now it is a little above it.
    const has = (item, value) => !others(item) && (battery ? [value, Number((value + 0.001).toFixed(3))].includes(Number(item.below ?? NaN))
      : list(item.to).join() === ours.to && minutes(item.for) === value);
    const now = battery ? Number(ours.below.toFixed(2)) : ours.for.minutes, standard = DH_NUMBER_DEFAULTS[battery ? "battery_warning" : "offline_alert_minutes"];
    const kind = triggers.filter(item => (item?.platform || item?.trigger) === ours.platform), fresh = new Set(ours.entity_id);
    // Somebody may have copied our trigger with its ID: then the values decide, or else the first one.
    const named = kind.filter(item => item.id === ours.id), exact = named.filter(item => has(item, now) || has(item, standard));
    let found = exact.length === 1 ? exact[0] : named[0], sharing = [];
    if (!found) {
      sharing = kind.filter(item => list(item.entity_id).some(id => fresh.has(id)));
      const written = sharing.filter(item => has(item, now) || has(item, standard));
      if (written.length === 1) [found] = written;
      else if (!written.length && sharing.length === 1) {
        // Clearly not ours: an ID, a single entity outside a list or a condition this card never writes.
        const [item] = sharing;
        if (item.id === undefined && Array.isArray(item.entity_id) && !others(item) && (battery ? item.below !== undefined : list(item.to).includes(ours.to))) found = item;
      }
    }
    return { key, triggers, at: triggers.indexOf(found), same: !found || has(found, now), double: !found && sharing.length > 0 };
  }

  // The saved automation with a fresh entity list. Everything an administrator changed in
  // it stays: threshold, time, name, texts, conditions, other triggers and actions.
  _updatedAutomation(saved, payload) {
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return payload;
    const list = value => value === undefined || value === null ? [] : Array.isArray(value) ? [...value] : [value];
    const [ours] = payload.trigger, [note] = payload.action;
    const result = { ...saved, id: payload.id };
    const { key: triggersKey, triggers, at, same } = this._ownTrigger(saved, ours);
    // Added last: without an ID the others are numbered by their place.
    if (at < 0) triggers.push(ours);
    else triggers[at] = { ...triggers[at], id: triggers[at].id ?? ours.id, entity_id: ours.entity_id, ...(same && ours.below !== undefined ? { below: ours.below } : {}) };
    result[triggersKey] = triggers;
    // Texts of any version of this card are brought up to date, own texts are not.
    const shape = text => String(text ?? "").replace(/\d+(\.\d+)?/g, "#");
    const known = key => [...DH_AUTOMATION_TEXTS.flatMap(texts => [texts[key].battery, texts[key].offline])].map(shape);
    const actionsKey = "actions" in saved ? "actions" : "action";
    let updated = false;
    result[actionsKey] = list(saved[actionsKey]).map(item => {
      // The texts name the threshold or time, so with other values they stay too.
      if (updated || !same || (item?.service || item?.action) !== note.service || !item.data) return item;
      const data = { ...item.data }, own = key => !known(key).includes(shape(data[key]));
      if (own("title") && own("message")) return item;
      updated = true;
      if (!own("title") && !own("message") && data.notification_id === undefined) data.notification_id = note.data.notification_id;
      for (const key of ["title", "message"]) if (!own(key)) data[key] = note.data[key];
      return { ...item, data };
    });
    if (saved.description === undefined || DH_AUTOMATION_TEXTS.some(texts => texts.description === saved.description)) result.description = payload.description;
    return result;
  }

  _buildBackgroundAutomationPayloads() {
    const batteryWarning = this._lowBattery();
    const offlineMinutes = this._getConfigNumber("offline_alert_minutes", 60);
    const detectedBatteryEntityIds = this._getDetectedBatteryEntityIds();
    const batteryEntityIds = detectedBatteryEntityIds.slice(0, 150);
    const deviceEntityIds = this._getMonitoredDeviceEntityIds();
    const warnings = [];
    const errors = [];

    if (detectedBatteryEntityIds.length > 150) {
      warnings.push(`Detected ${detectedBatteryEntityIds.length} battery sensors. The automation will use the first 150.`);
    }
    if (batteryEntityIds.length === 0) {
      errors.push("No numeric battery sensor entities were detected, so the battery automation cannot be generated.");
    }
    if (deviceEntityIds.length === 0) {
      errors.push("No monitored device entities were detected, so the offline automation cannot be generated.");
    }

    // These notifications are written by the server, so in its language (5.4.4).
    // The aliases stay: Home Assistant derives the automation entity IDs from them.
    const texts = dhAutomationTexts(String(this._hass?.config?.language || '').startsWith('pl'), batteryWarning, offlineMinutes);
    const batteryPayload = {
      id: "ha_device_health_battery_alert",
      alias: "HA Device Health Battery Alert",
      description: texts.description,
      mode: "queued",
      max: 20,
      trigger: [
        {
          id: "device_health_battery",
          platform: "numeric_state",
          entity_id: batteryEntityIds,
          // numeric_state has no "or equal"; the card, the entities and the
          // notifications count a battery at the threshold as low.
          below: Number((batteryWarning + 0.001).toFixed(3)),
        },
      ],
      condition: [],
      action: [
        {
          service: "persistent_notification.create",
          data: {
            // One notification per entity: a new one replaces the old one.
            notification_id: "ha_device_health_battery_{{ trigger.entity_id | replace('.', '_') }}",
            title: texts.title.battery,
            message: texts.message.battery,
          },
        },
      ],
    };

    const offlinePayload = {
      id: "ha_device_health_offline_alert",
      alias: "HA Device Health Offline Alert",
      description: texts.description,
      mode: "queued",
      max: 20,
      trigger: [
        {
          id: "device_health_offline",
          platform: "state",
          entity_id: deviceEntityIds,
          to: "unavailable",
          for: {
            minutes: offlineMinutes,
          },
        },
      ],
      condition: [],
      action: [
        {
          service: "persistent_notification.create",
          data: {
            notification_id: "ha_device_health_offline_{{ trigger.entity_id | replace('.', '_') }}",
            title: texts.title.offline,
            message: texts.message.offline,
          },
        },
      ],
    };

    const automations = [
      {
        id: batteryPayload.id,
        entityId: "automation.ha_device_health_battery_alert",
        label: "Battery alert",
        payload: batteryPayload,
      },
      {
        id: offlinePayload.id,
        entityId: "automation.ha_device_health_offline_alert",
        label: "Offline alert",
        payload: offlinePayload,
      },
    ];

    return {
      automations,
      yaml: this._toYaml(automations.map((automation) => automation.payload)),
      warnings,
      errors,
      batteryEntityCount: batteryEntityIds.length,
      detectedBatteryEntityCount: detectedBatteryEntityIds.length,
      deviceEntityCount: deviceEntityIds.length,
      batteryWarning,
      offlineMinutes,
    };
  }

  _yamlScalar(value) {
    if (value === null) return "null";
    if (value === undefined) return "null";
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    return JSON.stringify(String(value));
  }

  _toYaml(value, indent = 0) {
    const pad = " ".repeat(indent);

    if (Array.isArray(value)) {
      if (value.length === 0) return `${pad}[]`;
      return value.map((item) => {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          const itemYaml = this._toYaml(item, indent + 2).split("\n");
          const first = itemYaml[0].slice(indent + 2);
          const rest = itemYaml.slice(1).join("\n");
          return `${pad}- ${first}${rest ? `\n${rest}` : ""}`;
        }
        if (Array.isArray(item)) {
          return `${pad}-\n${this._toYaml(item, indent + 2)}`;
        }
        return `${pad}- ${this._yamlScalar(item)}`;
      }).join("\n");
    }

    if (value && typeof value === "object") {
      const entries = Object.entries(value);
      if (entries.length === 0) return `${pad}{}`;
      return entries.map(([key, item]) => {
        if (item && typeof item === "object") {
          return `${pad}${key}:\n${this._toYaml(item, indent + 2)}`;
        }
        return `${pad}${key}: ${this._yamlScalar(item)}`;
      }).join("\n");
    }

    return `${pad}${this._yamlScalar(value)}`;
  }

  _backgroundAlertError(error) {
    const status = error?.status_code ?? error?.status;
    if (Number.isInteger(status) && status >= 400 && status <= 599) return `Home Assistant request failed (HTTP ${status}).`;
    if (['unauthorized', 'forbidden', 'unauthorized_entity'].includes(error?.code)) return 'Home Assistant denied this request. Check administrator permissions.';
    if (status === 0) return 'Home Assistant request failed.';
    if (['invalid_format', 'unknown_command'].includes(error?.code)) return 'Home Assistant rejected this request. Check the configuration and available services.';
    return 'The request outcome is unknown. Check the automation configuration before trying again.';
  }

  _backgroundFailureCode(error) {
    const status = error?.status_code ?? error?.status;
    // A transport/server failure can arrive after the write happened. Only an
    // explicit validation/permission rejection proves that it was rejected.
    return ['unauthorized', 'forbidden', 'unauthorized_entity', 'invalid_format', 'unknown_command'].includes(error?.code)
      || [400, 401, 403, 404, 405, 422].includes(status) ? 'error' : 'unconfirmed';
  }

  _backgroundResultCode(result) {
    if (result.creating) return 'not_checked';
    const codes = [...(result.results || []), ...(result.reload ? [result.reload] : [])]
      .map(row => row.code || (row.ok === true ? 'success' : 'unconfirmed'));
    if (!codes.length) return 'no_data';
    if (codes.includes('unconfirmed')) return 'unconfirmed';
    if (codes.every(code => code === 'success')) return 'success';
    return codes.includes('success') ? 'partial' : 'error';
  }

  _renderBackgroundResults(result) {
    const ui = createUiV3({language:this._lang});
    const code = ui.status(result.code || this._backgroundResultCode(result)).code;
    const rows = [...(result.results || []), ...(result.reload ? [{...result.reload,label:'Reload'}] : [])];
    return `<div role="status" aria-live="polite" data-background-result="${code}">${ui.statusHtml(code)}</div>
      <p>${_esc(this._t('automationResultScope'))}</p>
      ${rows.map(row => {
        const state=ui.status(row.code || (row.ok === true ? 'success' : 'unconfirmed')).code;
        return `<div class="automation-result automation-result-${state}">${ui.statusHtml(state)}
          <strong>${_esc(this._backgroundAlertMessage(row.label))}:</strong> ${_esc(this._backgroundAlertMessage(row.message))}${row.double ? ` ${this._t('doubleTrigger')}` : ''}</div>`;
      }).join('')}`;
  }

  _backgroundAlertMessage(message) {
    const value = String(message ?? '');
    const exact = {
      'Battery alert': 'batteryAlert',
      'Offline alert': 'offlineAlert',
      'No numeric battery sensor entities were detected, so the battery automation cannot be generated.': 'noBatteryEntities',
      'No monitored device entities were detected, so the offline automation cannot be generated.': 'noMonitoredEntities',
      'Home Assistant state is not available yet. Open the card after Home Assistant finishes loading and try again.': 'haStateNotReady',
      'automation.reload service called.': 'reloadCalled',
      'Home Assistant request failed.': 'haRequestFailed',
      'Home Assistant denied this request. Check administrator permissions.': 'haPermissionDenied',
      'Home Assistant rejected this request. Check the configuration and available services.': 'haRequestRejected',
      'The request outcome is unknown. Check the automation configuration before trying again.': 'haOutcomeUnknown',
      'Reload': 'reload',
      'Battery': 'batteryAlert',
      'Offline': 'offlineAlert',
    };
    if (Object.prototype.hasOwnProperty.call(exact, value)) return this._t(exact[value]);
    const patterns = [
      [/^Home Assistant request failed \(HTTP (\d{3})\)\.$/, 'haHttpError', ['status']],
      [/^Detected (\d+) battery sensors\. The automation will use the first 150\.$/, 'batteryLimit', ['count']],
      [/^Created automation (.+)\.$/, 'automationCreated', ['id']],
      [/^Updated existing automation (.+)\.$/, 'automationUpdated', ['id']],
      [/^Failed to create automation ([^:]+): ([\s\S]*)$/, 'automationCreateFailed', ['id', 'detail']],
      [/^Failed to update automation ([^:]+): ([\s\S]*)$/, 'automationUpdateFailed', ['id', 'detail']],
      [/^Could not read automation ([^:]+): ([\s\S]*)$/, 'automationReadFailed', ['id', 'detail']],
      [/^Automation generation failed: ([\s\S]*)$/, 'generationFailed', ['detail']],
      [/^automation\.reload failed: ([\s\S]*)$/, 'reloadFailed', ['detail']],
      [/^Write of automation ([^:]+) is unconfirmed: ([\s\S]*)$/, 'automationWriteUnconfirmed', ['id', 'detail']],
      [/^Reload is unconfirmed: ([\s\S]*)$/, 'reloadUnconfirmed', ['detail']],
    ];
    for (const [pattern, key, fields] of patterns) {
      const match = value.match(pattern);
      if (!match) continue;
      const values = Object.fromEntries(fields.map((field, index) => [field, field === 'detail' ? this._backgroundAlertMessage(match[index + 1]) : match[index + 1]]));
      return this._t(key).replace(/\{(\w+)\}/g, (token, field) => values[field] ?? token);
    }
    return this._t('haRequestFailed');
  }

  _alertTypeLabel(type) {
    const key = 'alert_type_' + type;
    const label = this._t(key);
    return label === key ? String(type).replace(/_/g, ' ') : label;
  }

  _getBackgroundAutomationStatus(entityId) {
    const state = this._hass?.states?.[entityId];
    if (!state) return this._t('notCreated');
    const lastTriggered = state.attributes?.last_triggered;
    const triggeredDate = lastTriggered && Number.isFinite(Date.parse(lastTriggered))
      ? this._historyDate(Date.parse(lastTriggered)) : lastTriggered ? '—' : this._t('never');
    const triggeredText = `, ${this._t('lastTriggered')}: ${triggeredDate}`;
    const statusKey = state.state === 'on' ? 'automationActive' : state.state === 'off'
      ? 'automationDisabled' : state.state === 'unavailable' ? 'unavailable' : 'automationUnknown';
    return `${this._t(statusKey)}${triggeredText}`;
  }

  _renderBackgroundAlertsSection() {
    if (!this._canAccess('actions', 'visible')) return '';
    if (!this._canAccess('actions', 'read')) return `<div role="status">${this._ht('denied')}</div>`;
    const batteryStatus = this._getBackgroundAutomationStatus("automation.ha_device_health_battery_alert");
    const offlineStatus = this._getBackgroundAutomationStatus("automation.ha_device_health_offline_alert");
    const resultHtml = this._hass?.user?.is_admin === true && this._backgroundAlertResult ? `
      <div class="automation-result-summary">
        ${this._renderBackgroundResults(this._backgroundAlertResult)}
      </div>
    ` : "";

    return `
      <div class="background-alerts-section">
        <div class="background-alerts-header">
          <div>
            <div class="background-alerts-title">${this._t('backgroundAlerts')}</div>
            <div class="background-alerts-note">${this._t('backgroundNote')}</div>
          </div>
          ${this._hass?.user?.is_admin === true && this._canAccess('actions', 'execute') ? `<button class="background-alerts-generate">${this._t('generateAutomations')}</button>`
            : this._hass?.user?.is_admin !== true ? `<span class="dh-admin-locked"><button type="button" class="background-alerts-locked" disabled aria-describedby="dh-generate-reason">${this._t('generateAutomations')}</button><span class="dh-admin-reason" id="dh-generate-reason">${this._lang === 'pl' ? 'Tylko administrator może tworzyć automatyzacje.' : 'Only an administrator can create automations.'}</span></span>` : ""}
        </div>
        <div class="background-alerts-status">
          <div><strong>${this._t('battery')}:</strong> ${_esc(batteryStatus)}</div>
          <div><strong>${this._t('offline')}:</strong> ${_esc(offlineStatus)}</div>
        </div>
        ${resultHtml}
      </div>
    `;
  }

  // 5.4.3: device problem notifications run in the integration. Administrators
  // change them here; household members see the controls greyed with the reason.
  _nt(key) {
    const text = this._lang === 'pl' ? {
      title:'Powiadomienia o problemach', intro:'Device Health wysyła jedno powiadomienie w Home Assistant, gdy urządzenie jest offline dłużej niż 60 minut lub ma niską baterię (próg z opcji integracji). Powiadomienie znika, gdy wszystko wróci do normy.',
      open:'Ustawienia powiadomień', adminOnly:'Tylko administrator może zmieniać powiadomienia.', noIntegration:'Powiadomienia wymagają integracji Device Health (w menu Ustawienia → Urządzenia oraz usługi).',
      offline:'Urządzenie offline dłużej niż 60 minut', low_battery:'Niska bateria', persistent:'Powiadomienie w Home Assistant', phones:'Telefony i inne usługi notify', noPhones:'Brak usług notify. Zainstaluj aplikację Home Assistant na telefonie, aby wysyłać na telefon.',
      missing:'nie znaleziono, będzie pominięta', save:'Zapisz', test:'Zapisz i wyślij test', testNote:'Test najpierw zapisuje ustawienia powyżej, potem wysyła na wybrane kanały.', close:'Zamknij', saved:'Zapisano.', loadFailed:'Nie udało się odczytać ustawień powiadomień. Spróbuj ponownie.', saveFailed:'Nie zapisano ustawień. Sprawdź uprawnienia i spróbuj ponownie.', notSaved:'Nie zapisano ustawień, nadal działają poprzednie. Sprawdź wolne miejsce na dysku i log Home Assistanta, a potem zapisz ponownie.', notConfirmed:'Nie potwierdzono zapisu. Jeśli dysk dokończy zapis, nowe ustawienia zaczną działać po następnej kontroli.',
      persistentSent:'powiadomienie w Home Assistant', testSent:'Wysłano: {delivered}.', testSkipped:'Pominięto (brak usługi): {skipped}.', testFailed:'Nie udało się wysłać: {failed}.', testNone:'Nic nie wysłano: włącz co najmniej jeden kanał.', testError:'Zapisano, ale nie udało się wysłać testu. Spróbuj ponownie.',
      everyone:'Powiadomienie w Home Assistant z nazwami urządzeń widzi każdy użytkownik Home Assistant, także ten bez dostępu do diagnostyki w tej karcie.', busy:'Trwa…'
    } : {
      title:'Problem notifications', intro:'Device Health sends one Home Assistant notification when a device is offline for more than 60 minutes or has a low battery (threshold from the integration options). The notification is removed when everything is fine again.',
      open:'Notification settings', adminOnly:'Only an administrator can change notifications.', noIntegration:'Notifications need the Device Health integration (Settings → Devices & services).',
      offline:'Device offline for more than 60 minutes', low_battery:'Low battery', persistent:'Notification in Home Assistant', phones:'Phones and other notify services', noPhones:'No notify services. Install the Home Assistant app on a phone to send notifications to it.',
      missing:'not found, will be skipped', save:'Save', test:'Save and send a test', testNote:'The test saves the settings above first, then sends to the chosen channels.', close:'Close', saved:'Saved.', loadFailed:'Could not read the notification settings. Try again.', saveFailed:'Settings were not saved. Check permissions and try again.', notSaved:'Settings were not saved, the previous ones still apply. Check the free disk space and the Home Assistant log, then save again.', notConfirmed:'The save is not confirmed. If the disk still finishes it, the new settings apply after the next check.',
      persistentSent:'notification in Home Assistant', testSent:'Sent: {delivered}.', testSkipped:'Skipped (service missing): {skipped}.', testFailed:'Could not send: {failed}.', testNone:'Nothing was sent: turn on at least one channel.', testError:'Saved, but the test could not be sent. Try again.',
      everyone:'Every Home Assistant user can see the notification in Home Assistant with the device names, also without diagnostics access in this card.', busy:'Working…'
    };
    return text[key];
  }

  _renderNotificationSettings() {
    // Without the integration (card only, or not set up) the administrator learns where notifications come from.
    if (this._accessMode === 'absent' || this._accessMode === 'legacy') return this._hass?.user?.is_admin !== true ? '' : `<section class="dh-notify"><h4>${this._nt('title')}</h4><p>${this._nt('noIntegration')}</p></section>`;
    if (this._accessMode !== 'ready') return '';
    const admin = this._hass?.user?.is_admin === true && this._access?.can_manage === true;
    const head = `<h4>${this._nt('title')}</h4><p>${this._nt('intro')}</p>`;
    if (!admin) return `<section class="dh-notify">${head}<button type="button" class="dh-notify-open" disabled aria-describedby="dh-notify-reason">${this._nt('open')}</button><p class="dh-admin-reason" id="dh-notify-reason">${this._nt('adminOnly')}</p></section>`;
    const busy = Boolean(this._notifyBusy);
    const status = this._notifyStatus ? `<p class="dh-notify-status" role="status">${_esc(this._notifyStatus)}</p>` : '';
    const draft = this._notifyDraft;
    if (!draft) return `<section class="dh-notify">${head}<button type="button" class="dh-notify-open"${busy ? ' disabled' : ''}>${busy ? this._nt('busy') : this._nt('open')}</button>${status}</section>`;
    const box = (attr, checked, label) => `<label class="dh-notify-row"><input type="checkbox" ${attr}${checked ? ' checked' : ''}${busy ? ' disabled' : ''}> <span>${label}</span></label>`;
    const available = this._notifyServices || [];
    const services = [...new Set([...available, ...draft.notify_services])].sort();
    const phones = services.length ? services.map(name => box(`data-notify-service="${_esc(name)}"`, draft.notify_services.includes(name),
      `notify.${_esc(name)}${available.includes(name) ? '' : ` <em>(${this._nt('missing')})</em>`}`)).join('') : `<p>${this._nt('noPhones')}</p>`;
    return `<section class="dh-notify">${head}<fieldset${busy ? ' aria-busy="true"' : ''}>
      ${box('data-notify-event="offline"', draft.events.offline, this._nt('offline'))}
      ${box('data-notify-event="low_battery"', draft.events.low_battery, this._nt('low_battery'))}
      ${box('data-notify-persistent', draft.persistent, this._nt('persistent'))}
      <p class="dh-notify-everyone">${this._nt('everyone')}</p>
      <p class="dh-notify-label">${this._nt('phones')}</p>${phones}</fieldset>
      <div class="dh-notify-actions"><button type="button" class="dh-notify-save"${busy ? ' disabled' : ''}>${this._nt('save')}</button><button type="button" class="dh-notify-test"${busy ? ' disabled' : ''}>${this._nt('test')}</button><button type="button" class="dh-notify-close"${busy ? ' disabled' : ''}>${this._nt('close')}</button></div><p class="dh-notify-note">${this._nt('testNote')}</p>${status}</section>`;
  }

  _bindNotificationSettings() {
    const root = this.shadowRoot;
    root.querySelector('.dh-notify-open:not([disabled])')?.addEventListener('click', () => this._notifyRun('get'));
    root.querySelector('.dh-notify-save')?.addEventListener('click', () => this._notifyRun('set'));
    root.querySelector('.dh-notify-test')?.addEventListener('click', () => this._notifyRun('test'));
    root.querySelector('.dh-notify-close')?.addEventListener('click', () => { if (this._notifyBusy) return; this._notifyDraft = null; this._notifyStatus = ''; this._render(); });
    for (const input of root.querySelectorAll('.dh-notify input[type=checkbox]')) input.addEventListener('change', () => {
      const draft = this._notifyDraft; if (!draft) return;
      if (input.dataset.notifyEvent) draft.events[input.dataset.notifyEvent] = input.checked;
      else if (input.hasAttribute('data-notify-persistent')) draft.persistent = input.checked;
      else if (input.dataset.notifyService) {
        const name = input.dataset.notifyService;
        draft.notify_services = input.checked ? [...new Set([...draft.notify_services, name])].sort() : draft.notify_services.filter(item => item !== name);
      }
    });
  }

  // One request at a time: a second tap while one runs is ignored.
  async _notifyRun(kind) {
    const hass = this._hass, epoch = this._accessEpoch;
    if (this._notifyBusy || hass?.user?.is_admin !== true || this._access?.can_manage !== true || typeof hass.callWS !== 'function') return;
    if (kind !== 'get' && !this._notifyDraft) return;
    let savedFirst = false;
    this._notifyBusy = kind; this._notifyStatus = ''; this._render();
    try {
      if (kind === 'get') {
        const result = await hass.callWS({type:'ha_device_health/notifications/get'});
        if (epoch !== this._accessEpoch) return;
        this._notifyServices = Array.isArray(result?.notify_services) ? result.notify_services : [];
        const settings = result?.settings || {};
        this._notifyDraft = {events:{offline:settings.events?.offline !== false, low_battery:settings.events?.low_battery !== false},
          persistent:settings.persistent !== false, notify_services:Array.isArray(settings.notify_services) ? [...settings.notify_services] : []};
      } else if (kind === 'set') {
        const result = await hass.callWS({type:'ha_device_health/notifications/set', settings:JSON.parse(JSON.stringify(this._notifyDraft))});
        if (epoch !== this._accessEpoch) return;
        if (result?.settings) this._notifyDraft = JSON.parse(JSON.stringify(result.settings));
        this._notifyStatus = this._nt('saved');
      } else {
        // 5.4.3: the test goes to the saved settings, so what is shown is saved first.
        const saved = await hass.callWS({type:'ha_device_health/notifications/set', settings:JSON.parse(JSON.stringify(this._notifyDraft))});
        if (epoch !== this._accessEpoch) return;
        if (saved?.settings) this._notifyDraft = JSON.parse(JSON.stringify(saved.settings));
        savedFirst = true;
        const result = await hass.callWS({type:'ha_device_health/notifications/test'});
        if (epoch !== this._accessEpoch) return;
        const parts = [this._nt('saved')];
        const labels = {delivered:'testSent', skipped:'testSkipped', failed:'testFailed'};
        for (const [key, label] of Object.entries(labels)) if (Array.isArray(result?.[key]) && result[key].length) parts.push(this._nt(label).replace('{' + key + '}', result[key].map(name => name === 'persistent_notification' ? this._nt('persistentSent') : name).join(', ')));
        this._notifyStatus = parts.length > 1 ? parts.join(' ') : `${parts[0]} ${this._nt('testNone')}`;
      }
    } catch (error) {
      if (epoch !== this._accessEpoch) return;
      this._notifyStatus = savedFirst ? this._nt('testError') : error?.code === 'not_loaded' ? this._notLoadedMessage() : this._nt(error?.code === 'not_saved' ? (error.translation_key === 'not_confirmed' ? 'notConfirmed' : 'notSaved') : kind === 'get' ? 'loadFailed' : 'saveFailed');
    } finally {
      // Also when access changed meanwhile: the view must not stay on "Working…".
      this._notifyBusy = null;
      this._render();
    }
  }

  _renderBackgroundAutomationDialog() {
    if (!this._backgroundAlertDialog || this._hass?.user?.is_admin !== true) return "";
    const dialog = this._backgroundAlertDialog;
    const battery = dialog.automations?.[0];
    const offline = dialog.automations?.[1];
    const createDisabled = dialog.creating || (dialog.errors && dialog.errors.length > 0);

    return `
      <div class="automation-dialog-backdrop">
        <div class="automation-dialog" role="dialog" aria-modal="true" aria-label="${this._t('previewDialog')}" tabindex="-1">
          <div class="automation-dialog-title">${this._t('backgroundAlerts')}</div>
          <div class="automation-dialog-note">
            ${this._t('previewNote')} <span class="automation-preview-state">${this._t(dialog.exact ? 'previewExact' : 'previewUnknown')}</span>
          </div>

          ${dialog.errors && dialog.errors.length ? `
            <div class="automation-dialog-errors">
              ${dialog.errors.map((error) => `<div>${_esc(this._backgroundAlertMessage(error))}</div>`).join("")}
            </div>
          ` : ""}

          ${dialog.warnings && dialog.warnings.length ? `
            <div class="automation-dialog-warnings">
              ${dialog.warnings.map((warning) => `<div>${_esc(this._backgroundAlertMessage(warning))}</div>`).join("")}
            </div>
          ` : ""}

          <div class="automation-preview-grid">
            <div class="automation-preview-card">
              <div class="automation-preview-title">${this._t('automation')} 1 <code>${_esc(battery?.id || "")}</code></div>
              <div>${dialog.kept?.[0] ? `${this._t('keptTrigger')} ${_esc(dialog.batteryEntityCount)}.` : `${this._t('batteryTriggerBefore')} ${_esc(dialog.batteryWarning)} ${this._t('triggerOver')} ${_esc(dialog.batteryEntityCount)} ${this._t('batterySensorEntities')}`}</div>
              <div>${this._t('batteryAction')}</div>
              ${dialog.double?.[0] ? `<div class="automation-double">${this._t('doubleTrigger')}</div>` : ''}
            </div>
            <div class="automation-preview-card">
              <div class="automation-preview-title">${this._t('automation')} 2 <code>${_esc(offline?.id || "")}</code></div>
              <div>${dialog.kept?.[1] ? `${this._t('keptTrigger')} ${_esc(dialog.deviceEntityCount)}.` : `${this._t('offlineTriggerBefore')} "unavailable" ${this._t('triggerFor')} ${_esc(dialog.offlineMinutes)} ${this._t('elapsedMinutes')} ${this._t('triggerOver')} ${_esc(dialog.deviceEntityCount)} ${this._t('monitoredDeviceEntities')}`}</div>
              <div>${this._t('offlineAction')}</div>
              ${dialog.double?.[1] ? `<div class="automation-double">${this._t('doubleTrigger')}</div>` : ''}
              <div>${this._t('offlineEach').replace('{count}', _esc(dialog.deviceEntityCount ?? 0))}</div>
              <div>${this._t('offlineDifference')}</div>
            </div>
          </div>

          <label class="automation-yaml-label" for="background-automation-yaml">${this._t('yamlPreview')}</label>
          <textarea id="background-automation-yaml" class="automation-yaml-preview" readonly spellcheck="false">${_esc(dialog.yaml || "")}</textarea>

          ${dialog.creating || dialog.results ? `
            <div class="automation-dialog-results">
              ${this._renderBackgroundResults(dialog)}
            </div>
          ` : ""}

          <div class="automation-dialog-actions">
            <button class="automation-dialog-cancel" ${dialog.creating ? "disabled" : ""}>${this._t('cancel')}</button>
            <button class="automation-dialog-create primary" ${createDisabled ? "disabled" : ""}>${dialog.creating ? this._t('creating') : this._t('create')}</button>
          </div>
        </div>
      </div>
    `;
  }

  _openBackgroundAutomationDialog() {
    if (this._hass?.user?.is_admin !== true || !this._canAccess('actions', 'visible') || !this._canAccess('actions', 'read') || !this._canAccess('actions', 'execute') || this._backgroundAutomationOperation) return;
    try {
      if (!this._hass || !this._hass.states) {
        this._backgroundAlertDialog = {
          automations: [],
          yaml: "",
          warnings: [],
          errors: ["Home Assistant state is not available yet. Open the card after Home Assistant finishes loading and try again."],
        };
      } else {
        this._backgroundAlertDialog = this._buildBackgroundAutomationPayloads();
      }
    } catch (error) {
      this._backgroundAlertDialog = {
        automations: [],
        yaml: "",
        warnings: [],
        errors: [`Automation generation failed: ${this._backgroundAlertError(error)}`],
      };
    }
    this._render();
    this._previewSavedAutomations(this._backgroundAlertDialog);
  }

  // What Home Assistant has saved under this ID; undefined when there is nothing.
  async _savedAutomation(automation) {
    try { return await this._hass.callApi('get', 'config/automation/config/' + automation.id); }
    catch (error) {
      if ((error?.status_code ?? error?.status) === 404) return undefined;
      throw error?.code || error?.status_code || error?.status ? error : {status:0, message:'read'};
    }
  }

  // The preview becomes what will really be saved as soon as existing automations are read.
  async _previewSavedAutomations(dialog) {
    if (dialog.errors?.length || typeof this._hass?.callApi !== 'function') return;
    const session = this._readSession();
    let saved;
    try { saved = await Promise.all(dialog.automations.map(automation => this._savedAutomation(automation))); }
    catch (error) { return; } // The dialog says that existing automations keep their changes.
    if (this._backgroundAlertDialog !== dialog || !this._sameReadSession(session, this._readSession())) return;
    const exists = item => item && typeof item === "object" && !Array.isArray(item);
    dialog.exact = true;
    const found = dialog.automations.map(({ payload }, index) => exists(saved[index]) ? this._ownTrigger(saved[index], payload.trigger[0]) : {same:true});
    dialog.kept = found.map(item => !item.same);
    dialog.double = found.map(item => item.double === true);
    dialog.yaml = this._toYaml(dialog.automations.map(({ payload }, index) => this._updatedAutomation(saved[index], payload)));
    this._render();
  }

  async _createBackgroundAlertAutomations() {
    if (this._backgroundAutomationOperation || this._hass?.user?.is_admin !== true || !this._canAccess('actions', 'execute') || !this._backgroundAlertDialog || this._backgroundAlertDialog.errors?.length) return;

    const dialog = {
      ...this._backgroundAlertDialog,
      creating: true,
      results: null,
      reload: null,
      code: 'not_checked',
    };
    const operation = { userId: this._hass.user.id, session: this._readSession(), cancelled: false };
    this._backgroundAutomationOperation = operation;
    this._backgroundAlertDialog = dialog;
    this._backgroundAlertResult = {code:'not_checked',results:[],reload:null};
    const isCurrent = () => this._backgroundAutomationOperation === operation
      && !operation.cancelled && this._backgroundAlertDialog === dialog
      && this._sameReadSession(operation.session, this._readSession())
      && this._canAccess('actions', 'visible') && this._canAccess('actions', 'read') && this._canAccess('actions', 'execute')
      && this._hass?.user?.is_admin === true && this._hass.user.id === operation.userId;
    this._render();

    try {
      const results = [];
      for (const automation of dialog.automations) {
        if (this._accessMode !== 'legacy' && !await this._refreshAccess(true)) return;
        if (!isCurrent()) return;
        let existed = false, read = false;
        try {
          // Always asked for: the states and the registry may not list one that is there.
          const saved = await this._savedAutomation(automation);
          if (!isCurrent()) return;
          existed = Boolean(saved);
          read = true;
          await this._hass.callApi('post', 'config/automation/config/' + automation.id, this._updatedAutomation(saved, automation.payload));
          results.push({
            ok: true,
            code: 'success',
            double: existed && this._ownTrigger(saved, automation.payload.trigger[0]).double,
            label: automation.label,
            id: automation.id,
            message: `${existed ? "Updated existing" : "Created"} automation ${automation.id}.`,
          });
        } catch (error) {
          // Not even read: nothing was sent, so what is there stays as it is.
          const code = read ? this._backgroundFailureCode(error) : 'error';
          results.push({
            ok: false,
            code,
            label: automation.label,
            id: automation.id,
            message: !read ? `Could not read automation ${automation.id}: ${this._backgroundAlertError(error)}` : code === 'unconfirmed'
              ? `Write of automation ${automation.id} is unconfirmed: ${this._backgroundAlertError(error)}`
              : `Failed to ${existed ? "update" : "create"} automation ${automation.id}: ${this._backgroundAlertError(error)}`,
          });
        }
        if (!isCurrent()) return;
      }

      let reload = null;
      if (results.some((result) => result.ok)) {
        if (this._accessMode !== 'legacy' && !await this._refreshAccess(true)) return;
        if (!isCurrent()) return;
        try {
          await this._hass.callService('automation', 'reload', {}, undefined, false);
          reload = { ok: true, code:'success', message: "automation.reload service called." };
        } catch (error) {
          const code = this._backgroundFailureCode(error);
          reload = { ok: false, code, message: code === 'unconfirmed'
            ? `Reload is unconfirmed: ${this._backgroundAlertError(error)}`
            : `automation.reload failed: ${this._backgroundAlertError(error)}` };
        }
        if (!isCurrent()) return;
      }

      const code = this._backgroundResultCode({results,reload});
      this._backgroundAlertResult = { code, results, reload };
      Object.assign(dialog, { creating: false, code, results, reload });
      this._render();
    } finally {
      const authorized = isCurrent();
      if (this._backgroundAutomationOperation === operation) {
        this._backgroundAutomationOperation = null;
        if (!authorized) {
          this._backgroundAlertDialog = null;
          this._backgroundAlertResult = null;
          this._render();
        }
      }
    }
  }

  _isSmall() { return ['button','tile','compact'].includes(this._layout?.variant); }

  // Card layout show_title: false (set by the full-card window, whose header
  // carries the title) leaves out the card's own title.
  _dhShowTitleV541() { return LAYOUT.showTitle(this._raw); }

  // Sidebar panel only (Home Assistant sets panel and narrow on a panel_custom
  // element; cards get neither): on a phone or with the sidebar hidden the
  // panel gets Home Assistant's toolbar with the menu button and the title,
  // and the card's own title is hidden under it.
  _syncPanelToolbarV541() {
    if (!this._panel && !this._panelToolbar) return;
    if (!this._panelToolbar) this._panelToolbar = createPanelToolbar();
    const shown = this._panelToolbar.sync(this.shadowRoot, { hass: this._hass, narrow: this._narrow, panel: this._panel,
      title: this._dhPanelTitleV541() });
    this._panelToolbarShown = shown;
    const bar = shown ? this.shadowRoot.firstElementChild : null;
    if (bar?.classList.contains('hat-panel-toolbar') && !bar.querySelector('style[data-dh-panel-title]')) {
      const style = this.ownerDocument.createElement('style');
      style.setAttribute('data-dh-panel-title', '');
      style.textContent = '.hat-panel-toolbar ~ * .card-header{display:none}';
      bar.append(style);
    }
  }
  // The toolbar shows the tool's name in the Home Assistant language, like the
  // full-card window; a sidebar title the user chose themselves is kept.
  _dhPanelTitleV541() {
    const own = String(this._panel?.title || '').trim();
    return own && !DH_DEFAULT_PANEL_TITLES.includes(own.toLowerCase()) ? own : this._t('deviceHealth');
  }
  set panel(panel) { this._panel = panel || null; this._syncPanelToolbarV541(); }
  get panel() { return this._panel || null; }
  set narrow(narrow) { this._narrow = narrow === true; this._syncPanelToolbarV541(); }
  get narrow() { return this._narrow === true; }

  // The card's own device model (registries, card thresholds and area), or null
  // while diagnostics are not readable or the registries are not loaded yet.
  _smallModel() {
    if (!this._canAccess('diagnostics', 'visible') || !this._canAccess('diagnostics', 'read')) return null;
    if (this._registryStatus !== 'ready' && !this._deviceRegistry.size) return null;
    const devices = this._getDevices().filter(d=>this._inArea(this._deviceArea(d.id)));
    const batteries = this._getBatteryDevices().filter(b=>this._inArea(this._entityArea(b.id)));
    const offline = devices.filter(device => device.status === 'offline');
    const lowByDevice = new Map();
    for (const battery of batteries.filter(b => b.level <= this._lowBattery())) {
      // Like the integration: one registered device, else the sensor itself.
      const deviceId=this._entityRegistry.get(battery.id)?.device_id;
      const id=this._deviceRegistry.has(deviceId) ? deviceId : battery.id;
      if (!lowByDevice.has(id) || lowByDevice.get(id).level > battery.level) lowByDevice.set(id,battery);
    }
    const problems = new Set([...offline.map(device => device.id), ...lowByDevice.keys()]).size;
    return {available:true, source:'card', problems, offline:offline.length, low:lowByDevice.size,
      critical:[...lowByDevice.values()].some(battery => battery.level <= this._criticalBattery()),
      uncertain:devices.some(device => ['unknown','unavailable'].includes(device.status)), devices:devices.length};
  }

  // A card bound to a Device Health entity shows that entity's totals, so the
  // tile and its more-info dialog agree; otherwise the card's own model wins.
  _smallData() {
    if (this._accessMode === 'not_loaded') return {available:false, notLoaded:true};
    const bound = dhIsAggregateEntity(this._hass, this._layout?.tap_entity);
    const model = bound ? null : this._smallModel();
    if (model) return model;
    const entities = dhEntitySnapshot(this._hass);
    if (entities.available) return entities;
    const fallback = bound ? this._smallModel() : null;
    if (fallback) return fallback;
    if (this._accessMode === 'error' && this._accessError !== 'unauthorized') return {available:false, failed:this._accessError === 'invalid_policy' ? 'damaged' : 'access'};
    const denied = ['error','ready'].includes(this._accessMode) && !(this._canAccess('diagnostics', 'visible') && this._canAccess('diagnostics', 'read'));
    // Without diagnostics access only the published totals remain; the
    // integration (5.4+) reports when they are turned off.
    const totalsOff = denied && this._accessMode === 'ready' && this._access?.totals === false;
    if (!denied && this._registryFailed && this._registryStatus !== 'ready') return {available:false, failed:'devices'};
    return {available:false, denied, totalsOff, pending:!denied && (this._accessMode === 'pending' || this._registryStatus !== 'ready')};
  }

  _smallEntitySignature() {
    const states = this._hass?.states || {};
    return Object.values(dhEntityIds(this._hass)).map(id => `${id}=${states[id]?.state}`).join('|');
  }

  // `tap_target: more-info` without tap_entity opens the Device Health problem entity.
  _smallLayout() {
    if (this._layout?.tap_entity) return this._layout;
    const ids = dhEntityIds(this._hass);
    return {...this._layout, tap_entity:ids.problem || ids.problem_devices || null};
  }

  _openFullDialog() {
    const title = dhSummary(this._hass, this._config, {available:false}).name;
    this._fullDialog = LAYOUT.openFullCardDialog(this, DH_TAG, LAYOUT.fullConfigFor(this._raw), {hass:this._hass, title, language:this._hass?.language});
    if (this._guardedDialog !== this._fullDialog) { this._guardedDialog = this._fullDialog; dhPressOnce(this._fullDialog); }
    return true;
  }

  _smallGesture(which) {
    const descriptor = LAYOUT.tapAction(this._smallLayout(), which);
    if (descriptor.kind === 'open-full') return this._openFullDialog();
    // As in 5.3, a path opens only a known panel or dashboard; otherwise the full card.
    if (descriptor.kind === 'navigate' && !this._hass?.panels?.[descriptor.path.slice(1).split(/[/?#]/)[0]]) return this._openFullDialog();
    return LAYOUT.fireTapAction(this, descriptor, null);
  }

  _renderSmall() {
    const root = this.shadowRoot;
    this._renderedLang = this._lang; this._renderedIsAdmin = this._hass?.user?.is_admin === true; this._renderedAreas = this._hass?.areas; this._lastRenderTime = Date.now();
    this._domBuilt = false;
    if (this._renderedMode !== 'small' || !root.querySelector('[data-dh-small]')) {
      this._unbindSmall?.(); this._unbindSmall = null;
      root.innerHTML = `<style>${LAYOUT.layoutCss}${DH_SMALL_CSS}</style><div data-dh-small></div>`;
      this._renderedMode = 'small'; this._lastSmallHtml = null;
    }
    const host = root.querySelector('[data-dh-small]');
    this._lastAccessHtml = null;
    const data = this._smallData();
    let summary = dhSummary(this._hass, this._config, data);
    // 5.4.4: an entity chosen for this card that no longer exists. Compact shows the
    // whole text; button and tile a short line with the text in the tooltip.
    // Not loaded explains more: the entities are gone because of it.
    // The area matters only when the numbers are the card's own, not those of an entity.
    const area = data?.source === 'card' ? this._missingArea() : null;
    const missing = this._accessMode === 'not_loaded' ? null : this._missing(area), compact = this._layout?.variant === 'compact';
    if (missing) summary = {...summary, ...(compact ? {notice:missing.long} : {secondary:missing.line}), ...area?.small, ...(area && compact ? {secondary:''} : {}), state:summary.state === 'error' ? 'error' : 'warn'};
    let html = LAYOUT.renderSummary(this._layout, summary, _esc);
    if (missing && !compact) html = html.replace('data-hat-open ', `data-hat-open title="${_esc(missing.long)}" aria-description="${_esc(missing.long)}" `);
    if (html === this._lastSmallHtml) return;
    const focused = root.activeElement?.hasAttribute?.('data-hat-open');
    this._unbindSmall?.();
    this._lastSmallHtml = html; host.innerHTML = html;
    const open = host.querySelector('[data-hat-open]');
    const gesture = which => LAYOUT.tapAction(this._smallLayout(), which).kind !== 'none' ? () => this._smallGesture(which) : undefined;
    this._unbindSmall = open ? LAYOUT.bindCardActions(open, {tap:() => this._smallGesture('tap'), hold:gesture('hold'), doubleTap:gesture('double_tap')}) : null;
    if (focused) open?.focus({preventScroll:true});
  }

  // inPlace (background refresh): when only the active tab's content changed,
  // replace just that region and skip the DOM write when nothing changed.
  _render(inPlace = false) {
    try { return this._run(() => this._renderCardV540(inPlace)); } finally { this._syncMissingEntity(); this._syncPanelToolbarV541(); }
  }

  // 5.4.4: an area that no longer exists. Home Assistant may not have sent the areas yet.
  _missingArea() {
    const id = this._areaFilter, areas = this._hass?.areas;
    if (!id || id === '__none__' || !areas || typeof areas !== 'object' || areas[id]) return null;
    const pl = this._lang === 'pl', small = this._isSmall();
    const help = this._hass?.user?.is_admin !== true
      ? (pl ? 'Poproś administratora o aktualizację tej karty.' : 'Ask an administrator to update this card.')
      : this._isPanelMode() ? '' : pl ? 'Aby zmienić go na stałe, edytuj tę kartę i ustaw pole „Obszar” (w YAML: area_id).' : 'To change it for good, edit this card and set the “Area” field (area_id in YAML).';
    return {line:pl ? 'Wybrany obszar nie istnieje' : 'The chosen area does not exist',
      // Small sizes: in place of "No problems", which would only be true of nothing.
      small:{value:pl ? 'Obszar nie istnieje' : 'Area not found', secondary:this._hass?.user?.is_admin === true
        ? (pl ? 'Zmień go w ustawieniach tej karty' : 'Change it in the settings of this card') : pl ? 'Poproś administratora o zmianę' : 'Ask an administrator to change it'},
      long:[pl ? `Wybrany obszar nie istnieje: ${id}. Mógł zostać usunięty, dlatego karta nie ma czego pokazać.` : `The chosen area does not exist: ${id}. It may have been removed, so the card has nothing to show.`,
        small ? '' : pl ? 'Wybierz inny obszar z listy „Obszar” poniżej.' : 'Choose another one in the “Area” list below.', help].filter(Boolean).join(' ')};
  }

  _missing(area = this._missingArea()) {
    const found = [this._missingEntity(), area].filter(Boolean);
    return found.length ? {line:found[0].line, long:found.map(item => item.long).join(' ')} : null;
  }

  _missingEntity() {
    const missing = LAYOUT.missingEntities(this._raw, this._hass);
    return missing.length ? LAYOUT.missingEntityNotice(missing, {language:this._lang, admin:this._hass?.user?.is_admin === true}) : null;
  }

  // The full size: one line above the card. The small sizes carry it themselves.
  _syncMissingEntity() {
    const root = this.shadowRoot, text = this._hass && !this._isSmall() && this._accessMode !== 'not_loaded' ? this._missing()?.long : '';
    let note = root.querySelector('[data-dh-missing-entity]');
    if (!text) { note?.remove(); return; }
    if (!note) {
      note = this.ownerDocument.createElement('p'); note.dataset.dhMissingEntity = ''; note.setAttribute('role', 'status');
      note.style.cssText = 'margin:0 0 8px;padding:8px 12px;border-inline-start:4px solid var(--warning-color,#b45309);border-radius:8px;background:var(--secondary-background-color,#f3f4f6);color:var(--primary-text-color,#111827);font-size:14px;line-height:20px;overflow-wrap:break-word';
      root.prepend(note);
    }
    if (note.textContent !== text) note.textContent = text;
  }

  _renderCardV540(inPlace = false) {
    if (!this._hass) return;
    this._captureAccessDraft();
    if (this._isSmall()) { this._dashboardPlacementV53?.close(); this._renderSmall(); return; }
    if (this._renderedMode === 'small') { this._unbindSmall?.(); this._unbindSmall = null; this._lastSmallHtml = null; this._domBuilt = false; }
    this._renderedMode = 'full';
    if (!this._canAccess('diagnostics', 'visible') || !this._canAccess('diagnostics', 'read')) {
      this._dashboardPlacementV53?.close();
      this._renderAccessOnly();
      return;
    }
    this._lastAccessHtml = null;
    const focusSpot = this._focusSpot();
    const familyFocus = _rememberFamilyFocus(this);
    const recordFocus = _rememberFamilyRecords(this);
    this._syncHistoryContext();
    this._renderedLang = this._lang;
    this._renderedIsAdmin = this._hass.user?.is_admin === true;
    this._renderedAreas = this._hass?.areas;
    const oldDialog = this.shadowRoot.querySelector('.automation-dialog');
    const activeElement = this.shadowRoot.activeElement, focusElsewhere = this._focusElsewhere();
    const historyFocus = activeElement?.closest('.device-history') ? {
      row: activeElement.dataset.historyRow, view: activeElement.dataset.historyView,
      className: [...activeElement.classList].find(name=>name.startsWith('history-'))
    } : null;
    const dialogFocusClass = oldDialog?.contains(activeElement)
      ? ['automation-yaml-preview', 'automation-dialog-cancel', 'automation-dialog-create']
        .find(className => activeElement.classList.contains(className)) : null;
    const dialogSelection = dialogFocusClass === 'automation-yaml-preview'
      ? [activeElement.selectionStart, activeElement.selectionEnd, activeElement.selectionDirection] : null;
    const focusedSearch = this.shadowRoot.activeElement?.matches('.search-box')
      ? this.shadowRoot.activeElement : null;
    const searchSelection = focusedSearch
      ? [focusedSearch.selectionStart, focusedSearch.selectionEnd, focusedSearch.selectionDirection] : null;
    this._lastRenderTime = Date.now();
    // Save the tab bar offset before rebuild
    const oldTabs = this.shadowRoot.querySelector('.tabs');
    if (oldTabs) {
      this._tabsScroll = oldTabs.scrollLeft || 0;
    }
    const style = `
      
/* ===== BENTO DESIGN SYSTEM (local fallback) ===== */

:host {
  --bento-primary: #3B82F6;
  --bento-primary-hover: #2563EB;
  --bento-primary-light: rgba(59, 130, 246, 0.08);
  --bento-success: #10B981;
  --bento-success-light: rgba(16, 185, 129, 0.08);
  --bento-error: #EF4444;
  --bento-error-light: rgba(239, 68, 68, 0.08);
  --bento-warning: #F59E0B;
  --bento-warning-light: rgba(245, 158, 11, 0.08);
  --bento-bg: var(--primary-background-color, #F8FAFC);
  --bento-card: var(--card-background-color, #FFFFFF);
  --bento-border: var(--divider-color, #E2E8F0);
  --bento-text: var(--primary-text-color, #1E293B);
  --bento-text-secondary: var(--secondary-text-color, #64748B);
  --bento-text-muted: var(--disabled-text-color, #94A3B8);
  --bento-radius-xs: 6px;
  --bento-radius-sm: 10px;
  --bento-radius-md: 16px;
  --bento-shadow-sm: 0 1px 3px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.06);
  --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.05), 0 2px 4px rgba(0,0,0,0.04);
  --bento-shadow-lg: 0 8px 25px rgba(0,0,0,0.06), 0 4px 10px rgba(0,0,0,0.04);
  --bento-transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

:host {
        --pc: var(--bento-primary);
        --ec: var(--bento-error);
        --wc: var(--bento-warning);
        --sc: var(--bento-success);
        --bg: var(--bento-bg);
        --cbg: var(--bento-card);
        --tc: var(--bento-text);
        --ts: var(--bento-text-secondary);
        --dc: var(--bento-border);
        --hov: rgba(59, 130, 246, 0.04);
        --sel: rgba(59, 130, 246, 0.08);
        --radius: var(--bento-radius-md);
        --radius-sm: var(--bento-radius-sm);
        --radius-xs: var(--bento-radius-xs);
        --shadow: var(--bento-shadow-sm);
        --shadow-md: var(--bento-shadow-md);
        --tr: var(--bento-transition);
        display: block;
        color-scheme: light dark;
      }

      * { box-sizing: border-box; }

      .card {
        background: var(--cbg);
        border-radius: var(--radius);
        box-shadow: var(--shadow);
        padding: 20px;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        min-height: 500px;
        color: var(--tc);
        overflow: visible;
        min-width: 0;
      }

      .card-header {
        font-size: 20px;
        font-weight: 600;
        margin-bottom: 16px;
        color: var(--tc);
      }

      .tabs {
        display: flex;
        gap: 4px;
        border-bottom: 2px solid var(--dc);
        margin-bottom: 16px;
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
      }

      .tab-btn {
        padding: 10px 16px;
        cursor: pointer;
        color: var(--ts);
        border: none;
        background: none;
        font-size: 13px;
        font-weight: 500;
        font-family: inherit;
        border-bottom: 2px solid transparent;
        margin-bottom: -2px;
        transition: var(--tr);
      }

      .tab-btn.active {
        color: var(--primary-text) !important;
        background: var(--cbg) !important;
        border-bottom-color: var(--pc);
      }

      .tab-btn:hover {
        color: var(--tc);
        background: var(--hov);
        border-radius: var(--radius-xs) var(--radius-xs) 0 0;
      }

      .tab-content {
        display: none;
      }

      .tab-content.active {
        display: block;
      }

      .controls {
        display: flex;
        gap: 10px;
        margin-bottom: 14px;
        flex-wrap: wrap;
        align-items: center;
      }

      .control-group {
        display: flex;
        gap: 8px;
        align-items: center;
        flex-wrap: wrap;
      }

      input[type="text"], select {
        padding: 7px 12px;
        border: 1.5px solid var(--dc);
        border-radius: var(--radius-xs);
        font-size: 13px;
        font-family: inherit;
        background: var(--cbg);
        color: var(--tc);
        transition: var(--tr);
        outline: none;
        box-sizing: border-box;
      }

      select {
        width: auto;
        max-width: 100%;
      }

      input[type="text"]:focus, select:focus {
        border-color: var(--pc);
        box-shadow: 0 0 0 3px rgba(59,130,246,0.1);
      }

      input[type="text"]::placeholder {
        color: var(--ts);
      }

      button {
        padding: 7px 14px;
        border: 1.5px solid var(--dc);
        background: var(--cbg);
        color: var(--tc);
        border-radius: var(--radius-xs);
        cursor: pointer;
        font-size: 13px;
        font-family: inherit;
        font-weight: 500;
        transition: var(--tr);
      }

      button:hover {
        background: var(--hov);
        border-color: var(--pc);
      }

      button.active {
        background: var(--bento-primary-hover);
        color: white;
        border-color: var(--bento-primary-hover);
      }

      .status-badge {
        display: inline-block;
        padding: 3px 10px;
        border-radius: 20px;
        font-size: 11px;
        font-weight: 600;
        color: white;
        letter-spacing: 0.3px;
      }

      .status-online { background: #047857; }
      .status-offline { background: #B91C1C; }
      .status-unavailable { background: #64748B; }
      .status-unknown { background: #475569; }

      .table-wrapper {
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        margin-bottom: 0;
      }

      .device-table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 0;
      }

      .device-table th {
        text-align: left;
        padding: 10px 12px;
        border-bottom: 2px solid var(--dc);
        font-weight: 600;
        font-size: 12px;
        color: var(--ts);
        text-transform: uppercase;
        letter-spacing: 0.5px;
        background: var(--bg);
        cursor: pointer;
        user-select: none;
      }

      .device-sort-name {
        background: none; border: 0; padding: 0; color: inherit; font: inherit;
        text-transform: inherit; letter-spacing: inherit; cursor: pointer;
      }
      .device-sort-name:focus-visible { outline: 2px solid currentColor; outline-offset: 4px; }

      .device-table th:hover {
        background: var(--dc);
        color: var(--tc);
      }

      .device-table td {
        padding: 10px 12px;
        border-bottom: 1px solid var(--dc);
        color: var(--tc);
        font-size: 13px;
      }

      .device-table tr:hover td {
        background: var(--hov);
      }

      /* Status distribution as a grid: label, count aligned right, bar from a common start. */
      .snapshot-distribution .dist-grid { display: grid; grid-template-columns: minmax(0, max-content) max-content minmax(48px, 1fr); column-gap: 12px; row-gap: 6px; align-items: center; max-width: 100%; }
      .snapshot-distribution .dist-row { display: contents; }
      .snapshot-distribution .dist-label { min-width: 0; overflow-wrap: anywhere; }
      .snapshot-distribution .dist-count { text-align: end; font-variant-numeric: tabular-nums; font-weight: 600; }
      .snapshot-distribution .dist-meter { inline-size: 100%; min-inline-size: 0; }

      .stats {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 12px;
        align-items: baseline;
        padding: 10px 14px;
        background: var(--bg);
        border: 1px solid var(--dc);
        border-radius: var(--radius-xs);
        margin-bottom: 14px;
        font-size: 13px;
        color: var(--ts);
        font-weight: 500;
      }

      .battery-grid {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-bottom: 0;
      }

      .battery-card {
        display: flex;
        align-items: center;
        gap: 12px;
        border: 1.5px solid var(--dc);
        border-radius: var(--radius-sm);
        padding: 8px 12px;
        transition: var(--tr);
        background: var(--cbg);
        min-height: 50px;
      }

      .battery-card:hover {
        box-shadow: var(--shadow-md);
        border-color: var(--pc);
      }

      .battery-icon {
        font-size: 20px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
      }

      .battery-info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .battery-name {
        font-size: 13px;
        font-weight: 500;
        color: var(--tc);
        overflow: hidden;
        overflow-wrap: anywhere;
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        line-clamp: 2;
      }

      .battery-label {
        font-size: 11px;
        color: var(--ts);
      }

      .battery-right {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }

      .battery-bar {
        width: 60px;
        height: 6px;
        background: var(--dc);
        border-radius: 3px;
        overflow: hidden;
        flex-shrink: 0;
      }

      .battery-fill {
        height: 100%;
        border-radius: 3px;
        transition: var(--tr);
      }

      .battery-percent {
        font-size: 13px;
        font-weight: 600;
        min-width: 35px;
        text-align: right;
      }

      .network-stats {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        gap: 12px;
        margin-bottom: 16px;
      }

      .network-stat {
        border: 1.5px solid var(--dc);
        border-radius: var(--radius-sm);
        padding: 14px;
        text-align: center;
        background: var(--cbg);
        transition: var(--tr);
      }

      .network-stat:hover {
        border-color: var(--pc);
        box-shadow: var(--shadow);
      }

      .network-stat-value {
        font-size: 24px;
        font-weight: 700;
        color: var(--pc);
      }

      .network-stat-label {
        font-size: 12px;
        color: var(--ts);
        margin-top: 4px;
      }

      .rssi-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 6px 0;
        padding: 8px 12px;
        background: var(--bg);
        border: 1px solid var(--dc);
        border-radius: var(--radius-xs);
      }

      .rssi-value {
        min-width: 60px;
        font-weight: 600;
        font-size: 13px;
      }

      .rssi-indicator {
        flex: 1;
        height: 6px;
        background: var(--dc);
        border-radius: 3px;
        overflow: hidden;
      }

      .rssi-fill {
        height: 100%;
        border-radius: 3px;
        transition: var(--tr);
      }

      .alert-item {
        padding: 12px 14px;
        border-left: 4px solid;
        border-radius: var(--radius-xs);
        margin-bottom: 8px;
        background: var(--bg);
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        justify-content: space-between;
        align-items: center;
      }

      .alert-critical { border-color: var(--ec); }
      .alert-warning { border-color: var(--wc); }
      .alert-info { border-color: var(--pc); }

      .alert-text { flex: 1 1 12rem; min-width: 0; overflow-wrap: break-word; }
      /* A name without spaces breaks instead of widening the page. */
      .network-item, .alert-history-item, .area-breakdown, .area-breakdown > div { min-width: 0; overflow-wrap: anywhere; }
      :host .area-control select { flex: 0 1 auto; }

      .alert-type {
        font-weight: 600;
        font-size: 11px;
        margin-bottom: 4px;
        text-transform: uppercase;
        letter-spacing: 0.3px;
      }

      .alert-time {
        font-size: 11px;
        color: var(--ts);
      }

      .alert-actions {
        display: flex;
        flex: 0 0 auto;
        gap: 8px;
      }

      .alert-dismiss {
        min-height: 44px;
        padding: 8px 12px;
        font-size: 14px;
        background: transparent;
        color: var(--primary-text-color);
        border: 1px solid var(--divider-color);
        border-radius: var(--radius-xs);
        cursor: pointer;
        font-family: inherit;
        font-weight: 500;
        transition: var(--tr);
      }

      .alert-dismiss:hover {
        opacity: 0.85;
      }

      .background-alerts-section {
        margin: 16px 0;
        padding: 16px;
        border: 1.5px solid var(--dc);
        border-radius: var(--radius-sm);
        background: var(--bg);
      }

      .background-alerts-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .background-alerts-title {
        font-size: 14px;
        font-weight: 700;
        color: var(--tc);
        margin-bottom: 4px;
      }

      .background-alerts-note {
        font-size: 12px;
        line-height: 1.45;
        color: var(--ts);
      }

      .background-alerts-status {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 8px;
        margin-top: 12px;
        font-size: 12px;
        color: var(--ts);
      }

      .automation-result-summary,
      .automation-dialog-results {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-top: 12px;
      }

      .automation-result {
        min-width: 0;
        overflow-wrap: anywhere;
        padding: 8px 10px;
        border-radius: var(--radius-xs);
        font-size: 12px;
        line-height: 1.45;
        border: 1px solid var(--dc);
      }

      .automation-result-success {
        color: var(--sc);
        background: var(--bento-success-light);
        border-color: rgba(16, 185, 129, 0.25);
      }

      .automation-result-error {
        color: var(--ec);
        background: var(--bento-error-light);
        border-color: rgba(239, 68, 68, 0.25);
      }

      :host(:not(.bento-dark)) .ht-result-state--success { color: #1e6b35; }
      :host(:not(.bento-dark)) .ht-result-state--unconfirmed { color: #9a4900; }
      :host(:not(.bento-dark)) .ht-result-state--partial { color: #895b00; }
      :host(:not(.bento-dark)) .automation-result-success { color: #237b3d; }
      :host(:not(.bento-dark)) .automation-result-error,
      :host(:not(.bento-dark)) .automation-dialog-errors { color: #c32b2b; }
      :host(:not(.bento-dark)) .automation-dialog-warnings { color: #895b00; }
      :host(.bento-dark) .automation-result-success { color: #81cf99; }
      :host(.bento-dark) .automation-result-error,
      :host(.bento-dark) .automation-dialog-errors { color: #ff9999; }
      :host(.bento-dark) .automation-dialog-warnings { color: #efd080; }
      .automation-result .ht-result-state { background: transparent; }

      .automation-dialog-backdrop {
        position: fixed;
        inset: 0;
        z-index: 10000;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(15, 23, 42, 0.45);
      }

      .automation-dialog {
        width: min(920px, 100%);
        max-height: calc(100vh - 32px);
        overflow: auto;
        padding: 20px;
        border: 1.5px solid var(--dc);
        border-radius: var(--radius-sm);
        background: var(--cbg);
        color: var(--tc);
        box-shadow: var(--shadow-md);
      }

      .automation-dialog-title {
        font-size: 18px;
        font-weight: 700;
        margin-bottom: 6px;
      }

      .automation-dialog-note {
        font-size: 13px;
        color: var(--ts);
        line-height: 1.45;
        margin-bottom: 14px;
      }

      .automation-dialog-errors,
      .automation-dialog-warnings {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-bottom: 14px;
        padding: 10px 12px;
        border-radius: var(--radius-xs);
        font-size: 12px;
        line-height: 1.45;
      }

      .automation-dialog-errors {
        color: var(--ec);
        background: var(--bento-error-light);
        border: 1px solid rgba(239, 68, 68, 0.25);
      }

      .automation-dialog-warnings {
        color: var(--wc);
        background: var(--bento-warning-light);
        border: 1px solid rgba(245, 158, 11, 0.25);
      }

      .automation-preview-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
        gap: 10px;
        margin-bottom: 14px;
      }

      .automation-preview-card {
        min-width: 0;
        overflow-wrap: anywhere;
        border: 1px solid var(--dc);
        border-radius: var(--radius-xs);
        padding: 12px;
        background: var(--bg);
        color: var(--ts);
        font-size: 12px;
        line-height: 1.5;
      }

      .automation-preview-title {
        color: var(--tc);
        font-weight: 700;
        margin-bottom: 6px;
      }

      .automation-preview-title code {
        font-size: 11px;
        white-space: normal;
        overflow-wrap: anywhere;
      }

      .automation-yaml-label {
        display: block;
        font-size: 12px;
        font-weight: 700;
        color: var(--tc);
        margin-bottom: 6px;
      }

      .automation-yaml-preview {
        width: 100%;
        height: clamp(180px, 40vh, 320px);
        resize: vertical;
        padding: 12px;
        border: 1px solid var(--dc);
        border-radius: var(--radius-xs);
        background: var(--bg);
        color: var(--tc);
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px;
        line-height: 1.45;
      }

      .automation-dialog-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 14px;
      }

      .automation-dialog-actions .primary {
        background: var(--bento-primary-hover);
        border-color: var(--bento-primary-hover);
        color: white;
      }

      .automation-dialog-actions button:disabled,
      .background-alerts-generate:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      canvas {
        width: 100%;
        height: 250px;
        max-height: 300px;
        border: 1px solid var(--dc);
        border-radius: var(--radius-xs);
        margin-bottom: 16px;
        display: block;
      }

      .empty-state {
        text-align: center;
        padding: 40px 16px;
        color: var(--ts);
        font-size: 14px;
      }

      .pagination {
        display: flex;
        justify-content: center;
        align-items: center;
        gap: 10px;
        margin-top: 16px;
        padding: 14px 0 0;
        border-top: 1px solid var(--dc);
      }

      .pagination-btn {
        padding: 6px 14px;
        border: 1.5px solid var(--dc);
        background: var(--cbg);
        color: var(--tc);
        border-radius: var(--radius-xs);
        cursor: pointer;
        font-size: 13px;
        font-family: inherit;
        font-weight: 500;
        transition: var(--tr);
      }

      .pagination-btn:hover:not(:disabled) {
        background: var(--bento-primary-hover);
        color: white;
        border-color: var(--bento-primary-hover);
      }

      .pagination-btn:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }

      .pagination-info {
        font-size: 13px;
        color: var(--ts);
        min-width: 100px;
        text-align: center;
        font-weight: 500;
      }

      .page-size-selector {
        padding: 7px 12px;
        border: 1.5px solid var(--dc);
        border-radius: var(--radius-xs);
        font-size: 13px;
        font-family: inherit;
        background: var(--cbg);
        color: var(--tc);
        cursor: pointer;
        transition: var(--tr);
        width: auto;
        max-width: 200px;
      }

      .page-size-selector:hover {
        border-color: var(--pc);
      }

      .section-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--tc);
        margin: 20px 0 10px;
      }

      
        .tabs, .tab-bar { scrollbar-width: thin; scrollbar-color: var(--bento-border, #E2E8F0) transparent; }
        .tabs::-webkit-scrollbar, .tab-bar::-webkit-scrollbar { height: 4px; }
        .tabs::-webkit-scrollbar-track, .tab-bar::-webkit-scrollbar-track { background: transparent; }
        .tabs::-webkit-scrollbar-thumb, .tab-bar::-webkit-scrollbar-thumb { background: var(--bento-border, #E2E8F0); border-radius: 4px; }
@media (max-width: 768px) {
        .device-grid { grid-template-columns: 1fr !important; }
        .battery-card { min-height: 55px; }
        .battery-right { flex-wrap: wrap; gap: 6px; }
        .device-table { font-size: 11px; }
        .device-table td, .device-table th { padding: 6px 4px; font-size: 11px; }
        .device-table th:nth-child(2), .device-table td:nth-child(2) { display: none; }
        .device-table th:nth-child(5), .device-table td:nth-child(5) { display: none; }
        .controls { flex-wrap: wrap; gap: 8px; }
        .control-group { min-width: 0; }
        h2 { font-size: 18px !important; }
      }
    `;

    const devices = this._getDevices().filter(d=>this._inArea(this._deviceArea(d.id))).sort((a,b) => {
      const field=this._sortBy.replace(/-desc$/, '');
      const order={offline:0,unavailable:1,unknown:2,online:3};
      const comparison=field==='status' ? order[a.status]-order[b.status] : field==='lastSeen' ? (Date.parse(a.lastSeen)||0)-(Date.parse(b.lastSeen)||0) : a.name.localeCompare(b.name,this._lang);
      const grouped=this._groupByDomain ? this._areaName(this._deviceArea(a.id)).localeCompare(this._areaName(this._deviceArea(b.id)),this._lang) : 0;
      return grouped || (comparison || a.name.localeCompare(b.name,this._lang)) * (this._sortBy.endsWith('-desc') ? -1 : 1);
    });
    const registryUnknown = this._registryStatus !== 'ready' && !this._deviceRegistry.size;
    const batteries = this._getBatteryDevices().filter(b=>this._inArea(this._entityArea(b.id)));
    const networks = Object.fromEntries(Object.entries(this._getNetworkDevices()).map(([key,rows])=>[key,rows.filter(d=>this._inArea(this._deviceArea(d.id)))]).filter(([,rows])=>rows.length));
    const online = devices.filter((d) => d.status === "online").length;
    const unlinkedEntities = this._unlinkedEntityCount();
    const observed = devices.filter(device => device.status !== 'unknown').length;
    // 5.4.3: an unknown availability says why instead of "N/A".
    const availability = observed ? dhPercent(this._hass, (online / observed) * 100, 1, 1)
      : `— <span class="dh-unknown-reason">(${this._lang === 'pl' ? 'żadne urządzenie nie zgłasza jeszcze stanu połączenia' : 'no device reports its connection yet'})</span>`;

    const batteryNeedingAttention = new Set(batteries
      .filter(battery => battery.level <= this._lowBattery())
      .map(battery => this._deviceRegistry.get(this._entityRegistry.get(battery.id)?.device_id)?.id || battery.id)).size;

    let html = `
      <div class="card">
        ${this._layout?.show_header === false || !this._dhShowTitleV541() ? '' : `<div class="card-header">${_esc(this._config.title ?? this._t('deviceHealth'))}</div>`}
        ${this._renderAccessManagement()}
        <div class="tabs" role="tablist" aria-label="${this._lang === 'pl' ? 'Zakładki Device Health' : 'Device Health tabs'}">
          ${this._visibleTabs().map(tab=>`<button class="tab-btn ${this._activeTab===tab?'active':''}" data-tab="${tab}" role="tab" aria-selected="${this._activeTab===tab}" tabindex="${this._activeTab===tab?0:-1}">${this._t(tab)}</button>`).join('')}
        
        </div>
        <label class="area-control">${this._lang==='pl'?'Obszar':'Area'} <select class="area-filter"><option value="">${this._lang==='pl'?'Wszystkie obszary':'All areas'}</option><option value="__none__" ${this._areaFilter==='__none__'?'selected':''}>${this._lang==='pl'?'Bez obszaru':'No area'}</option>${this._missingArea() ? `<option value="${_esc(this._areaFilter)}" selected>${_esc(this._areaFilter)} (${this._lang==='pl'?'nie istnieje':'does not exist'})</option>` : ''}${this._areas().map(area=>`<option value="${_esc(area.area_id)}" ${this._areaFilter===area.area_id?'selected':''}>${_esc(area.name)}</option>`).join('')}</select></label>
    `;
    const tabHead = html;

    if (this._registryStatus !== 'ready' && (registryUnknown || this._registryStatus === 'error')) {
      const messageKey = this._registryStatus === 'error' ? 'registryFailed'
        : this._registryStatus === 'loading' ? 'registryLoading' : 'registryNotReady';
      html += `<div class="registry-notice" role="status" style="margin:12px;padding:12px;border:1px solid var(--bento-border);border-radius:8px;">${this._t(messageKey)}${this._hass?.callWS && this._registryStatus !== 'loading' ? ` <button type="button" class="registry-retry">${this._t('retryRegistry')}</button>` : ''}</div>`;
    }

    if (this._activeTab === 'devices') html += `<p class="history-snapshot-note">${this._ht('snapshot')}</p>`;

    // Devices Tab
    if (this._activeTab === "devices") {
      const filteredDevices = devices.filter(
        (d) => (this._deviceFilter === "all" || d.status === this._deviceFilter) &&
                d.name.toLowerCase().includes(this._searchQuery.toLowerCase())
      );

      // Reset to page 1 when search/filter changes
      const totalPages = Math.ceil(filteredDevices.length / this._pageSize) || 1;
      if (this._currentPage > totalPages) {
        this._currentPage = 1;
      }

      const startIdx = (this._currentPage - 1) * this._pageSize;
      const endIdx = startIdx + this._pageSize;
      const paginatedDevices = filteredDevices.slice(startIdx, endIdx);
      const sortAria = field => this._sortBy.replace(/-desc$/, '') === field
        ? ` aria-sort="${this._sortBy.endsWith('-desc') ? 'descending' : 'ascending'}"`
        : '';

      html += `
        <div class="tab-content active">
          <div class="controls">
            <div class="control-group">
              <input type="text" class="search-box" aria-label="${_esc(this._t('searchDevices'))}" placeholder="${this._t('searchDevices')}" value="${_esc(this._searchQuery)}">
            </div>
            <div class="control-group">
              <select class="filter-status" aria-label="${this._lang === 'pl' ? 'Stan urządzenia' : 'Device status'}">
                <option value="all" ${this._deviceFilter === 'all' ? 'selected' : ''}>${this._t('all')}</option>
                <option value="online" ${this._deviceFilter === 'online' ? 'selected' : ''}>${this._t('online')}</option>
                <option value="offline" ${this._deviceFilter === 'offline' ? 'selected' : ''}>${this._t('offline')}</option>
                <option value="unavailable" ${this._deviceFilter === 'unavailable' ? 'selected' : ''}>${this._t('unavailable')}</option>
                <option value="unknown" ${this._deviceFilter === 'unknown' ? 'selected' : ''}>${this._t('unknown')}</option>
              </select>
            </div>
            <div class="control-group">
              <button class="toggle-grouping ${this._groupByDomain ? 'active' : ''}" aria-pressed="${this._groupByDomain}">${this._t('toggleGrouping')}</button>
            </div>
            <div class="control-group">
              <span style="font-size:12px;color:var(--ts);white-space:nowrap;">${this._t('show')}:</span>
              <select class="page-size-selector" aria-label="${this._lang === 'pl' ? 'Wiersze na stronę' : 'Rows per page'}" data-tab="devices">
                ${[15,30,50,100].map(n => `<option value="${n}" ${this._pageSize === n ? 'selected' : ''}>${n}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="stats">
            <span>${this._t('totalDevices')}: <strong>${registryUnknown ? '—' : devices.length}</strong></span><span>${this._t('online')}: <strong>${registryUnknown ? '—' : online}</strong></span><span>${this._t('availability')}: <strong>${availability}</strong></span>${unlinkedEntities === null || this._areaFilter ? '' : `<span>${this._t('unlinkedEntities')}: <strong>${unlinkedEntities}</strong></span>`}
          </div>
          ${this._groupByDomain ? `<div class="area-breakdown" aria-label="${this._lang==='pl'?'Podział według obszaru':'Area breakdown'}"><p>${this._lang==='pl'?'Według bieżącego przypisania urządzeń.':'Using current device assignments.'}</p>${[...new Set(filteredDevices.map(d=>this._deviceArea(d.id)))].map(area=>{const members=filteredDevices.filter(d=>this._deviceArea(d.id)===area);return `<div><strong>${_esc(this._areaName(area))}</strong>: ${members.length} · ${this._t('offline')}: ${members.filter(d=>d.status==='offline').length} · ${this._t('unavailable')}: ${members.filter(d=>d.status==='unavailable').length} · ${this._t('unknown')}: ${members.filter(d=>d.status==='unknown').length}</div>`;}).join('')}</div>` : ''}
          <section class="snapshot-distribution" aria-label="${this._lang==='pl'?'Rozkład stanów':'Status distribution'}"><h4>${this._lang==='pl'?'Rozkład stanów':'Status distribution'}</h4><div class="dist-grid">${['online','offline','unavailable','unknown'].map(status=>{ const n=devices.filter(d=>d.status===status).length; return `<div class="dist-row"><span class="dist-label">${_esc(this._t(status))}</span><span class="dist-count">${registryUnknown?'—':n}</span>${!registryUnknown && devices.length ? `<meter class="dist-meter" min="0" max="${devices.length}" value="${n}" aria-label="${_esc(this._t(status))}"></meter>` : '<span class="dist-meter"></span>'}</div>`; }).join('')}</div></section>
          <div class="table-wrapper">
          <table class="device-table" data-device-records>
            <thead>
              <tr>
                <th data-sort="name"${sortAria('name')}><button type="button" class="device-sort-name">${this._t('name')}</button></th>
                <th>${this._t('type')}</th>
                <th data-sort="status"${sortAria('status')}><button type="button">${this._t('status')}</button></th>
                <th data-sort="lastSeen"${sortAria('lastSeen')}><button type="button">${this._t('lastSeen')}</button></th>
                <th>${this._t('uptime')}</th>
              </tr>
            </thead>
            <tbody>
              ${paginatedDevices
                .map(
                  (device) =>
                    `<tr ${this._groupByDomain ? `data-area-group="${_esc(this._areaName(this._deviceArea(device.id)))}"` : ''} data-record-key="${_esc(device.id)}" data-record-name="${_esc(device.name)}" data-record-state="${_esc(this._t(device.status).toUpperCase())}">
                      <td>${_esc(device.name)}${this._groupByDomain ? `<small class="device-area">${_esc(this._areaName(this._deviceArea(device.id)))}</small>` : ''}</td>
                      <td>${_esc(this._deviceRegistry.get(device.id)?.model ? device.type : this._t('genericDevice'))}</td>
                      <td><span class="status-badge status-${_esc(device.status)}">${_esc(this._t(device.status).toUpperCase())}</span></td>
                      <td>${device.lastSeen && Number.isFinite(Date.parse(device.lastSeen)) ? this._historyDate(Date.parse(device.lastSeen)) : "—"}</td>
                      <td>${_esc(device.uptime)}</td>
                    </tr>`
                )
                .join("")}
            </tbody>
          </table>
          </div>
          <div class="pagination">
            <button class="pagination-btn pagination-prev" ${this._currentPage === 1 ? 'disabled' : ''}>${this._t('previous')}</button>
            <span class="pagination-info">${this._t('page')} ${this._currentPage} ${this._t('of')} ${totalPages}</span>
            <button class="pagination-btn pagination-next" ${this._currentPage === totalPages ? 'disabled' : ''}>${this._t('next')}</button>
          </div>
        </div>
      `;
    }

    if (this._activeTab === 'devices') html += this._renderDeviceHistory();

    // Batteries Tab
    if (this._activeTab === "batteries") {
      const batteryDevicesByHealth = [...batteries].sort((a, b) => {
        if (this._batterySortBy === "level") return a.level - b.level;
        if (this._batterySortBy === "name") return a.name.localeCompare(b.name);
        return 0;
      });

      const batteryTotalPages = Math.ceil(batteryDevicesByHealth.length / this._batteryPageSize) || 1;
      if (this._batteryPage > batteryTotalPages) this._batteryPage = 1;
      const batteryStart = (this._batteryPage - 1) * this._batteryPageSize;
      const paginatedBatteries = batteryDevicesByHealth.slice(batteryStart, batteryStart + this._batteryPageSize);

      html += `
        <div class="tab-content active">
          <div class="controls">
            <div class="control-group">
              <select class="battery-sort" aria-label="${this._lang === 'pl' ? 'Sortowanie baterii' : 'Battery order'}" style="width: auto; max-width: 200px; margin-right: 4px;">
                <option value="level" ${this._batterySortBy === 'level' ? 'selected' : ''}>${this._t('levelWorstFirst')}</option>
                <option value="name" ${this._batterySortBy === 'name' ? 'selected' : ''}>${this._t('name')}</option>
              </select>
            </div>
            <div class="control-group">
              <span style="font-size:12px;color:var(--ts);white-space:nowrap;">${this._t('show')}:</span>
              <select class="page-size-selector" aria-label="${this._lang === 'pl' ? 'Wiersze na stronę' : 'Rows per page'}" data-tab="batteries">
                ${[15,30,50,100].map(n => `<option value="${n}" ${this._batteryPageSize === n ? 'selected' : ''}>${n}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="stats">
            ${this._t('batteryHealthSummary')}: ${this._registryIdentityUnknown() ? '—' : dhCount(batteryNeedingAttention, this._lang === 'pl', this._lang === 'pl' ? {one:'urządzenie wymaga uwagi', few:'urządzenia wymagają uwagi', many:'urządzeń wymaga uwagi', other:'urządzenia wymaga uwagi'} : {one:'device needs attention', other:'devices need attention'})}
          </div>
          <section class="battery-distribution" aria-label="${this._lang==='pl'?'Rozkład zmierzonych baterii':'Measured battery distribution'}"><h4>${this._lang==='pl'?'Rozkład zmierzonych baterii':'Measured battery distribution'}</h4><p>${this._lang==='pl'?'Tylko prawidłowe pomiary procentowe; brak pomiaru nie jest zerem.':'Valid percentage readings only; missing measurements are not zero.'}</p>${batteries.length ? `<div>${this._lang==='pl'?'Na poziomie progu lub poniżej':'At or below threshold'} (${_esc(dhPercent(this._hass, this._lowBattery(), 1))}): ${batteries.filter(b=>b.level<=this._lowBattery()).length}</div><div>${this._lang==='pl'?'Powyżej progu':'Above threshold'}: ${batteries.filter(b=>b.level>this._lowBattery()).length}</div>` : `<p>${this._lang==='pl'?'Brak pomiarów.':'No measurements.'}</p>`}</section>
          <div class="battery-grid">
            ${paginatedBatteries
              .map(
                (battery) => {
                  const color = this._getBatteryColor(battery.level);
                  return `
                    <div class="battery-card">
                      <div class="battery-icon">🔋</div>
                      <div class="battery-info">
                        <div class="battery-name" title="${_esc(battery.name)}">${_esc(battery.name)}</div>
                        <div class="battery-label">${this._t('lastChanged')}: ${Number.isFinite(Date.parse(battery.lastChanged)) ? _esc(this._historyDate(Date.parse(battery.lastChanged), true)) : '—'}</div>
                      </div>
                      <div class="battery-right">
                        <div class="battery-bar">
                          <div class="battery-fill" style="width: 100%; background: ${color};"></div>
                        </div>
                        <div class="battery-percent" style="color: ${this._levelTextColor(color)};">${_esc(dhPercent(this._hass, battery.level, 1))}</div>
                      </div>
                    </div>
                  `;
                }
              )
              .join("")}
          </div>
          ${batteryDevicesByHealth.length > this._batteryPageSize ? `
          <div class="pagination">
            <button class="pagination-btn bat-prev" ${this._batteryPage === 1 ? 'disabled' : ''}>${this._t('previous')}</button>
            <span class="pagination-info">${this._t('page')} ${this._batteryPage} ${this._t('of')} ${batteryTotalPages}</span>
            <button class="pagination-btn bat-next" ${this._batteryPage === batteryTotalPages ? 'disabled' : ''}>${this._t('next')}</button>
          </div>` : ''}
        </div>
      `;
    }

    // Network Tab
    if (this._activeTab === "network") {
      const protocolLabel = protocol => protocol === 'Other' ? this._t('networkOther') : protocol;
      const protocolCounts = {};
      let totalNetDevices = 0;
      const allNetDevices = [];
      Object.keys(networks).forEach((protocol) => {
        protocolCounts[protocol] = networks[protocol].length;
        totalNetDevices += networks[protocol].length;
        networks[protocol].forEach(d => allNetDevices.push({ ...d, protocol }));
      });

      const netTotalPages = Math.ceil(allNetDevices.length / this._networkPageSize) || 1;
      if (this._networkPage > netTotalPages) this._networkPage = 1;
      const netStart = (this._networkPage - 1) * this._networkPageSize;
      const paginatedNet = allNetDevices.slice(netStart, netStart + this._networkPageSize);

      html += `
        <div class="tab-content active">
          <div class="controls">
            <div class="control-group">
              <span style="font-size:12px;color:var(--ts);white-space:nowrap;">${this._t('show')}:</span>
              <select class="page-size-selector" aria-label="${this._lang === 'pl' ? 'Wiersze na stronę' : 'Rows per page'}" data-tab="network">
                ${[15,30,50,100].map(n => `<option value="${n}" ${this._networkPageSize === n ? 'selected' : ''}>${n}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="network-stats">
      `;

      Object.keys(protocolCounts).forEach((protocol) => {
        html += `
          <div class="network-stat">
            <div class="network-stat-value">${protocolCounts[protocol]}</div>
            <div class="network-stat-label">${_esc(protocol === 'Other' ? this._t('networkOtherDevices') : this._t('networkDevices').replace('{protocol}', () => protocol))}</div>
          </div>
        `;
      });

      html += `
          </div>
          ${allNetDevices.some(d => typeof d.rssi === 'number' && Number.isFinite(d.rssi)) ? '<canvas id="signal-chart" width="400" height="250"></canvas>' : ''}
      `;
      if (!allNetDevices.length) html += `<div class="empty-state">${this._t('noNetworkEvidence')}</div>`;

      // Group paginated devices by protocol for display
      let lastProto = '';
      paginatedNet.forEach((device) => {
        if (device.protocol !== lastProto) {
          lastProto = device.protocol;
          html += `<div class="section-title">${_esc(this._t('networkGroup').replace('{protocol}', () => protocolLabel(device.protocol)))}</div>`;
        }
        const hasRssi = device.rssi !== null && device.rssi !== undefined && !isNaN(device.rssi);
        const color = hasRssi ? this._getSignalColor(device.rssi) : '#94a3b8';
        const strength = hasRssi ? Math.max(0, Math.min(100, ((device.rssi + 100) / 50) * 100)) : 0;

        // Build detail line with MAC/IP/SSID
        const details = [];
        if (device.mac) details.push('<code style="font-size:11px;background:var(--bg);padding:2px 6px;border-radius:3px;">' + _esc(device.mac) + '</code>');
        if (device.ip) details.push('IP: ' + _esc(device.ip));
        if (device.ssid) details.push('\u{1F4F6} ' + _esc(device.ssid));
        if (device.connectionType) details.push(_esc(protocolLabel(device.connectionType)));

        html += `
          <div class="network-item" style="margin-bottom: 10px; padding: 8px; border: 1px solid var(--dc); border-radius: 8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <span style="font-size:13px;font-weight:600;color:var(--tc);min-width:0;">${_esc(device.name)}</span>
              ${hasRssi ? '<span style="font-size:12px;color:' + this._levelTextColor(color) + ';font-weight:500;white-space:nowrap;">' + _esc(dhNumber(this._hass, device.rssi, 1)) + ' dBm</span>' : ''}
            </div>
            ${details.length > 0 ? '<div style="font-size:11px;color:var(--ts);display:flex;flex-wrap:wrap;gap:6px;margin-bottom:4px;">' + details.join(' &middot; ') + '</div>' : ''}
            ${hasRssi ? '<div class="rssi-bar"><div class="rssi-indicator"><div class="rssi-fill" style="width:' + strength + '%;background:' + color + ';"></div></div></div>' : ''}
          </div>
        `;
      });

      if (allNetDevices.length > this._networkPageSize) {
        html += `
          <div class="pagination">
            <button class="pagination-btn net-prev" ${this._networkPage === 1 ? 'disabled' : ''}>${this._t('previous')}</button>
            <span class="pagination-info">${this._t('page')} ${this._networkPage} ${this._t('of')} ${netTotalPages}</span>
            <button class="pagination-btn net-next" ${this._networkPage === netTotalPages ? 'disabled' : ''}>${this._t('next')}</button>
          </div>
        `;
      }

      html += `
        </div>
      `;
    }

    // Alerts Tab
    if (this._activeTab === "alerts") {
      const visibleAlerts=this._alerts.filter(alert=>this._inArea(this._deviceRegistry.has(alert.id) ? this._deviceArea(alert.id) : this._entityArea(alert.id)));
      const alertTotalPages = Math.ceil(visibleAlerts.length / this._alertsPageSize) || 1;
      // Alerts end by themselves: never stay on a page that no longer exists.
      this._alertsPage = Math.min(this._alertsPage, alertTotalPages);
      const alertStart = (this._alertsPage - 1) * this._alertsPageSize;
      const alertEnd = alertStart + this._alertsPageSize;
      const paginatedAlerts = visibleAlerts.slice(alertStart, alertEnd);

      html += `
        <div class="tab-content active">
          <div class="controls">
            <div class="control-group">
              <span style="font-size: 13px; color: var(--ts);">${this._t('itemsPerPage')}:</span>
              <select class="page-size-selector" aria-label="${this._lang === 'pl' ? 'Wiersze na stronę' : 'Rows per page'}" data-tab="alerts">
                <option value="10" ${this._alertsPageSize === 10 ? 'selected' : ''}>10</option>
                <option value="15" ${this._alertsPageSize === 15 ? 'selected' : ''}>15</option>
                <option value="20" ${this._alertsPageSize === 20 ? 'selected' : ''}>20</option>
                <option value="30" ${this._alertsPageSize === 30 ? 'selected' : ''}>30</option>
              </select>
            </div>
          </div>
          <div class="stats" aria-live="polite" aria-atomic="true">
            ${this._t('activeAlerts')}: ${this._registryIdentityUnknown() ? '—' : visibleAlerts.length}
          </div>
          ${this._lastHiddenAlert && this._canAccess('actions', 'visible') && this._canAccess('actions', 'read') && this._canAccess('actions', 'execute') ? `<div role="status">${this._lang === "pl" ? "Alert ukryty" : "Alert hidden"} <button type="button" class="alert-undo">${this._lang === "pl" ? "Cofnij" : "Undo"}</button></div>` : ""}
          ${this._renderBackgroundAlertsSection()}${this._renderNotificationSettings()}
      `;

      if (visibleAlerts.length === 0 && !this._registryIdentityUnknown()) {
        html += `<div class="empty-state">${this._t('noActiveAlerts')}</div>`;
      } else {
        paginatedAlerts.forEach((alert) => {
          const alertId = `${alert.type}_${alert.id}`;
          html += `
            <div class="alert-item alert-${_esc(alert.severity)}">
              <div class="alert-text">
                <div class="alert-type">${_esc(this._alertTypeLabel(alert.type).toUpperCase())}</div>
                <div>${_esc(alert.name)}</div>
                <div class="alert-time"><time datetime="${_esc(alert.timestamp)}">${_esc(this._alertTime(alert.timestamp))}</time></div>
              </div>
              <div class="alert-actions">
                ${this._canAccess('actions', 'visible') && this._canAccess('actions', 'read') && this._canAccess('actions', 'execute') ? `<button class="alert-dismiss" data-alert-id="${_esc(alertId)}">${this._t('dismiss')}</button>` : ''}
              </div>
            </div>
          `;
        });

        if (visibleAlerts.length > this._alertsPageSize) {
          html += `
            <div class="pagination">
              <button class="pagination-btn alert-prev" ${this._alertsPage === 1 ? 'disabled' : ''}>${this._t('previous')}</button>
              <span class="pagination-info">${this._t('page')} ${this._alertsPage} ${this._t('of')} ${alertTotalPages}</span>
              <button class="pagination-btn alert-next" ${this._alertsPage === alertTotalPages ? 'disabled' : ''}>${this._t('next')}</button>
            </div>
          `;
        }
      }

      html += `
        <div class="section-title">${this._t('alertHistory')}</div><p class="history-snapshot-note">${this._ht('session')}</p>
        ${this._alertHistory.filter(alert=>this._inArea(this._deviceRegistry.has(alert.id) ? this._deviceArea(alert.id) : this._entityArea(alert.id)))
          .slice(0, 20)
          .map(
            (alert) =>
              `<div class="alert-history-item" style="padding: 8px 12px; border-left: 3px solid; border-color: ${alert.severity === "critical" ? "var(--ec)" : alert.severity === "warning" ? "var(--wc)" : "var(--pc)"}; margin-bottom: 4px; border-radius: var(--radius-xs); background: var(--bg);">
                <div style="font-size: 12px; font-weight: 500; color: var(--tc);">${_esc(this._alertTypeLabel(alert.type))} — ${_esc(alert.name)}</div>
                <div class="alert-history-time" style="font-size: 11px; color: var(--ts); margin-top: 2px;"><time datetime="${_esc(alert.timestamp)}">${_esc(this._alertTime(alert.timestamp))}</time></div>
              </div>`
          )
          .join("")}
      </div>
      `;
    }

    // Everything below the tab bar belongs to the active tab and is the only
    // part a background refresh may replace. Alerts historically closed the
    // card before the dialog; keep that structure.
    const tabRegion = html.slice(tabHead.length);
    const dialogHtml = this._renderBackgroundAutomationDialog();
    if (inPlace && this._domBuilt && !oldDialog && !dialogHtml && tabHead === this._renderedTabHead) {
      const region = this.shadowRoot.querySelector('.dh-tab-region');
      if (region) {
        // 5.4.1: a list the user has open (a focused <select>, such as "Show")
        // is never replaced under the pointer; the refresh waits until it is
        // closed or left. Text-only cell updates do not touch it and go ahead.
        if (tabRegion !== this._renderedTabRegion) {
          const held = this.shadowRoot.activeElement;
          if (this._patchTabRegionCells(region, this._renderedTabRegion, tabRegion)) {
            this._renderedTabRegion = tabRegion;
            this._lastFullHtml = null;
          } else if (held?.localName === 'select' && region.contains(held)) {
            this._deferRegionRefreshV541(held);
          } else {
            this._patchTabRegion(region, tabRegion, recordFocus);
            this._renderedTabRegion = tabRegion;
            this._lastFullHtml = null;
          }
        }
        return;
      }
    }
    html = tabHead + '<div class="dh-tab-region">' + tabRegion + '</div>' + (this._activeTab === 'alerts' ? '</div>' : '');
    this._renderedTabHead = tabHead;
    this._renderedTabRegion = tabRegion;
    html += dialogHtml;

    const markup = `<style>${HA_DEVICE_HEALTH_BENTO_CSS}${createUiV3({language:this._lang}).css}
/* A background refresh must not replay the tab fade-in. */
.dh-tab-region[data-refreshed] .tab-content.active { animation: none; }
/* Recorder history owns one bounded projection; no external renderer. */
.device-history { margin:20px 0 0; padding:18px; border:1px solid var(--divider-color,#ddd); border-radius:var(--bento-radius-sm,12px); background:var(--card-background-color,#fff); color:var(--primary-text-color,#222); min-width:0; }
.access-policy { padding:16px; border:1px solid var(--divider-color,#ddd); border-radius:12px; }
/* dh-notify styles */
.dh-notify { margin:16px 0; padding:16px; border:1px solid var(--divider-color,#ddd); border-radius:12px; overflow-wrap:anywhere; }
.dh-notify h4 { margin:0 0 6px; font-size:15px; } .dh-notify p { margin:6px 0; font-size:13px; line-height:1.5; color:var(--secondary-text-color,#555); }
.dh-notify fieldset { border:0; margin:0; padding:0; min-width:0; } .dh-notify-row { display:flex; align-items:center; gap:8px; min-height:44px; font-size:14px; }
.dh-notify-row input { inline-size:20px; block-size:20px; margin:0; flex:none; } .dh-notify-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:8px; }
.dh-notify button,.dh-admin-locked button { min-height:44px; font:inherit; padding:8px 14px; border-radius:8px; border:1px solid var(--divider-color,#aaa); background:var(--card-background-color,#fff); color:var(--primary-text-color,#222); cursor:pointer; max-width:100%; }
.dh-notify button:disabled,.dh-admin-locked button:disabled { opacity:.55; cursor:not-allowed; }
.dh-admin-locked { display:inline-flex; flex-direction:column; align-items:flex-start; gap:4px; } .dh-admin-reason { font-size:12px; color:var(--secondary-text-color,#555); }
/* end dh-notify styles */
.access-policy-rows { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr)); gap:12px; }
.access-policy label { display:grid; gap:4px; } .access-policy button,.access-policy select,.access-policy textarea,.access-manage { min-height:44px; font:inherit; }
.access-policy textarea { width:100%; box-sizing:border-box; } .access-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
.battery-distribution { margin-bottom:14px; }
/* dh-access-users styles */
.access-rule { display:grid; gap:4px; align-content:start; }
.access-users { margin:0; padding:4px 8px; border:1px solid var(--divider-color,#ddd); border-radius:8px; }
.access-users[hidden] { display:none; }
.access-policy .access-users label { display:flex; align-items:center; gap:8px; min-height:44px; overflow-wrap:anywhere; }
.access-users small { color:var(--secondary-text-color); }
/* end dh-access-users styles */
.device-history h3 { margin:0 0 8px; font-size:18px; }
.device-history p,.history-snapshot-note { color:var(--secondary-text-color,#555); font-size:13px; line-height:1.55; overflow-wrap:anywhere; }
.history-controls { display:flex; flex-wrap:wrap; align-items:end; gap:8px; margin:14px 0; }
.history-controls label { display:flex; flex-direction:column; gap:5px; flex:1 1 140px; min-width:0; font-size:13px; }
.history-controls button,.history-controls select,.history-data button { min-height:44px; min-width:44px; border:1px solid var(--divider-color,#aaa); border-radius:8px; background:var(--card-background-color,#fff); color:var(--primary-text-color,#222); font:inherit; padding:10px 12px; max-width:100%; }
.history-controls select { width:100%; }
.device-history button { cursor:pointer; }
.device-history button:disabled { cursor:default; opacity:.6; }
.device-history button[aria-pressed="true"] { border-color:var(--primary-color,#4f46e5); background:var(--bento-primary-light,rgba(79,70,229,.08)); }
.device-history :focus-visible { outline:3px solid var(--primary-color,#4f46e5); outline-offset:3px; }
.history-status { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
.history-provenance { font-size:13px; overflow-wrap:anywhere; }
.history-provenance summary,.history-episodes summary { cursor:pointer; padding:12px 0; min-height:44px; box-sizing:border-box; }
.history-provenance dl { display:grid; grid-template-columns:minmax(100px,1fr) minmax(0,2fr); gap:8px 16px; }
.history-provenance dt { color:var(--secondary-text-color,#555); }
.history-provenance dd { margin:0; }
.history-inspector { border:1px solid var(--divider-color,#ddd); border-radius:8px; padding:12px; min-height:44px; font-size:13px; overflow-wrap:anywhere; }
.history-inspector p { margin:8px 0; }
.history-inspector time { font-variant-numeric:tabular-nums; }
.history-episodes { margin:12px 0; font-size:13px; overflow-wrap:anywhere; }
.history-episodes ol { list-style:none; padding:0; display:grid; gap:10px; }
.history-episodes li { display:grid; gap:6px; padding:12px; border:1px solid var(--divider-color,#ddd); border-radius:8px; }
.history-episodes time { font-variant-numeric:tabular-nums; }
.history-figure { margin:18px 0; border-top:1px solid var(--divider-color,#ddd); padding-top:12px; min-width:0; }
.history-figure figcaption { font-size:13px; font-weight:600; overflow-wrap:anywhere; }
.history-figure small { display:block; font-weight:400; color:var(--secondary-text-color,#555); margin-top:5px; }
.history-plot { position:relative; height:220px; margin:12px 22px 8px; }
.history-plot svg { width:100%; height:100%; }
.history-axis { position:absolute; left:0; font-size:12px; pointer-events:none; color:var(--secondary-text-color,#555); }
.history-axis-top { top:0; }.history-axis-bottom { bottom:0; }
.history-mark { position:absolute; transform:translate(-50%,-50%); width:44px; height:44px; min-width:44px; min-height:44px; padding:0; border:1px solid transparent; border-radius:50%; background:transparent; color:var(--primary-color,#4f46e5); font-size:18px; }
.history-mark:focus-visible,.history-mark[aria-pressed="true"] { z-index:2; }
.history-event-mark { color:var(--primary-text-color,#222); font-weight:700; }
.history-events { height:170px; background:repeating-linear-gradient(to bottom,transparent 0,transparent 39px,var(--divider-color,#ddd) 40px,transparent 41px); }
.history-dates { display:flex; justify-content:space-between; gap:16px; font-size:11px; font-variant-numeric:tabular-nums; color:var(--secondary-text-color,#555); }
.history-dates span { max-width:48%; overflow-wrap:anywhere; }
.history-data { list-style:none; padding:0; margin:12px 0; display:grid; gap:6px; }
.history-data button { display:grid; grid-template-columns:1fr 1fr; gap:6px; text-align:start; width:100%; font-size:13px; overflow-wrap:anywhere; }
.history-data time { font-variant-numeric:tabular-nums; }
.history-pages { justify-content:space-between; align-items:center; }
@media (max-width:500px) { .device-history { padding:12px; }.history-controls label { flex-basis:100%; }.history-provenance dl,.history-data button { grid-template-columns:1fr; }.history-provenance dt { margin-top:6px; }.history-plot { margin-inline:18px; } }

/* === HA Tools split — premium banners (donate / intro / prereq) === */

/* Donation footer — diamond top */
.donate-section {  margin: 24px 0 4px; padding: 20px 24px; position: relative; overflow: hidden;  background: linear-gradient(135deg, rgba(99,102,241,0.06), rgba(236,72,153,0.06));  border: 1px solid rgba(99,102,241,0.18); border-radius: var(--bento-radius-md, 18px);  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 18px;  font-family: 'Inter', -apple-system, sans-serif;}
.donate-section:not([data-source="own-card"])::before {  content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px;  background: linear-gradient(90deg, #6366f1, #8b5cf6, #ec4899);}
.donate-section .donate-text { flex: 1; min-width: 240px; }
.donate-section h3 {  margin: 0 0 6px; font-size: 16px; font-weight: 700; letter-spacing: -0.02em;  background: linear-gradient(135deg, #6366f1, #ec4899);  -webkit-background-clip: text; background-clip: text; color: transparent;}
.donate-section p { margin: 0; font-size: 13px; line-height: 1.55; color: var(--bento-text-secondary, #57534e); letter-spacing: -0.005em; }
.donate-buttons { display: flex; gap: 10px; flex-wrap: wrap; }
.donate-btn {  display: inline-flex; align-items: center; gap: 6px; padding: 10px 18px;  border-radius: 12px; font-weight: 700; font-size: 13px; letter-spacing: -0.005em;  text-decoration: none; transition: transform 0.2s cubic-bezier(0.4,0,0.2,1), box-shadow 0.2s, filter 0.2s;  border: 1px solid transparent;}
.donate-btn:hover { transform: translateY(-2px); filter: brightness(1.05); }
.donate-btn.coffee {  background: linear-gradient(135deg, #FFDD00, #FFC700); color: #000;  box-shadow: 0 4px 14px -2px rgba(255, 221, 0, 0.4);}
.donate-btn.coffee:hover { box-shadow: 0 8px 24px -4px rgba(255, 221, 0, 0.55); }
.donate-btn.paypal {  background: linear-gradient(135deg, #0070ba, #005ea6); color: #fff;  box-shadow: 0 4px 14px -2px rgba(0, 112, 186, 0.45);}
.donate-btn.paypal:hover { box-shadow: 0 8px 24px -4px rgba(0, 112, 186, 0.6); }
:host(.bento-dark) .donate-section { background: linear-gradient(135deg, rgba(129,140,248,0.10), rgba(244,114,182,0.10)); border-color: rgba(129,140,248,0.25); }
:host(.bento-dark) .donate-section h3 { background: linear-gradient(135deg, #a5b4fc, #f9a8d4); -webkit-background-clip: text; background-clip: text; color: transparent; }
:host(.bento-dark) .donate-section p { color: #d6d3d1; }
@media (max-width: 600px) {  .donate-section { flex-direction: column; text-align: center; padding: 18px; }  .donate-buttons { justify-content: center; width: 100%; } }

/* Prereq banner — premium */
.prereq-banner {  display: flex; align-items: flex-start; gap: 14px; padding: 16px 20px;  border-radius: var(--bento-radius-sm, 12px); margin: 0 0 16px;  font-size: 13px; line-height: 1.55; border: 1px solid;  font-family: 'Inter', sans-serif; letter-spacing: -0.005em;  position: relative; overflow: hidden;}
.prereq-banner::before {  content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;}
.prereq-banner.prereq-error { background: rgba(239,68,68,0.06); border-color: rgba(239,68,68,0.25); color: #991b1b; }
.prereq-banner.prereq-error::before { background: linear-gradient(180deg, #ef4444, #f87171); }
.prereq-banner.prereq-info  { background: rgba(99,102,241,0.06); border-color: rgba(99,102,241,0.25); color: #4338ca; }
.prereq-banner.prereq-info::before  { background: linear-gradient(180deg, #6366f1, #8b5cf6); }
.prereq-banner .prereq-icon { font-size: 22px; line-height: 1; padding-top: 2px; flex-shrink: 0; }
.prereq-banner .prereq-text { flex: 1; min-width: 0; }
.prereq-banner .prereq-text strong { font-weight: 700; letter-spacing: -0.01em; }
.prereq-banner code {  background: rgba(0,0,0,0.06); padding: 1px 7px; border-radius: 5px;  font-size: 12px; font-family: 'JetBrains Mono', ui-monospace, monospace;  border: 1px solid rgba(0,0,0,0.08);}
.prereq-banner .prereq-cta {  display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 10px;  background: linear-gradient(135deg, #6366f1, #8b5cf6); color: #fff !important;  text-decoration: none; font-weight: 700; font-size: 12.5px; flex-shrink: 0;  letter-spacing: -0.005em;  box-shadow: 0 4px 14px -2px rgba(99,102,241,0.45);  transition: all 0.2s cubic-bezier(0.4,0,0.2,1);}
.prereq-banner .prereq-cta:hover { transform: translateY(-1px); box-shadow: 0 8px 24px -4px rgba(99,102,241,0.6); }
:host(.bento-dark) .prereq-banner.prereq-error { background: rgba(248,113,113,0.10); border-color: rgba(248,113,113,0.30); color: #fca5a5; }
:host(.bento-dark) .prereq-banner.prereq-info { background: rgba(129,140,248,0.10); border-color: rgba(129,140,248,0.30); color: #c7d2fe; }
:host(.bento-dark) .prereq-banner code { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.10); }
@media (max-width: 600px) {  .prereq-banner { flex-direction: column; align-items: stretch; padding-left: 20px; }  .prereq-banner .prereq-cta { align-self: flex-start; } }

/* First-run intro banner — premium */
.intro-banner {  position: relative; padding: 18px 52px 18px 22px; margin: 0 0 18px;  background: linear-gradient(135deg, rgba(99,102,241,0.08), rgba(236,72,153,0.06));  border: 1px solid rgba(99,102,241,0.20);  border-radius: var(--bento-radius-sm, 12px);  font-size: 13px; line-height: 1.55; overflow: hidden;  font-family: 'Inter', sans-serif; letter-spacing: -0.005em;  animation: bentoSlideIn 0.4s cubic-bezier(0.4, 0, 0.2, 1);}
.intro-banner::before {  content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px;  background: linear-gradient(90deg, #6366f1, #8b5cf6, #ec4899);}
.intro-banner .intro-headline {  font-weight: 700; font-size: 14.5px; margin-bottom: 10px; letter-spacing: -0.02em;  background: linear-gradient(135deg, #4f46e5, #be185d);  -webkit-background-clip: text; background-clip: text; color: transparent;  display: flex; align-items: center; gap: 8px;}
.intro-banner .intro-steps {  margin: 8px 0 0; padding: 0; list-style: none; counter-reset: introstep;}
.intro-banner .intro-steps li {  margin-bottom: 8px; line-height: 1.55; color: var(--bento-text, #0c0a09);  padding-left: 32px; position: relative; counter-increment: introstep;  font-size: 12.5px;}
.intro-banner .intro-steps li::before {  content: counter(introstep); position: absolute; left: 0; top: -1px;  width: 22px; height: 22px; border-radius: 50%;  background: var(--bento-card, #fff); border: 1px solid rgba(99,102,241,0.25);  display: flex; align-items: center; justify-content: center;  font-size: 11px; font-weight: 800; color: #6366f1;  font-family: 'JetBrains Mono', ui-monospace, monospace;  font-feature-settings: 'tnum' 1;}
.intro-banner .intro-dismiss {  position: absolute; top: 12px; right: 14px;  background: var(--bento-card, transparent); border: 1px solid var(--bento-border, transparent);  cursor: pointer; font-size: 14px; line-height: 1;  color: var(--bento-text-secondary, #64748B);  padding: 4px 8px; border-radius: 999px;  transition: all 0.15s ease;}
.intro-banner .intro-dismiss:hover {  background: var(--bento-bg-2, #e7e5e4); color: var(--bento-text, #0c0a09);  transform: rotate(90deg);}
:host(.bento-dark) .intro-banner { background: linear-gradient(135deg, rgba(129,140,248,0.14), rgba(244,114,182,0.10)); border-color: rgba(129,140,248,0.30); }
:host(.bento-dark) .intro-banner .intro-headline { background: linear-gradient(135deg, #a5b4fc, #f9a8d4); -webkit-background-clip: text; background-clip: text; color: transparent; }
:host(.bento-dark) .intro-banner .intro-steps li { color: #fafaf9; }
:host(.bento-dark) .intro-banner .intro-steps li::before { background: #16161f; border-color: rgba(129,140,248,0.35); color: #a5b4fc; }
:host(.bento-dark) .intro-banner .intro-dismiss { background: #16161f; border-color: #27272f; color: #d6d3d1; }
:host(.bento-dark) .intro-banner .intro-dismiss:hover { background: #27272f; color: #fafaf9; }

${style}

:host(.bento-dark) {
    --bento-bg: var(--primary-background-color, #1a1a2e);
    --bento-card: var(--card-background-color, #16213e);
    --bento-text: var(--primary-text-color, #e2e8f0);
    --bento-text-secondary: var(--secondary-text-color, #94a3b8);
    --bento-border: var(--divider-color, #334155);
    --bento-shadow-sm: 0 1px 3px rgba(0,0,0,0.3);
    --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.4);
  }
/* === DARK MODE ADDED - old comment below === */

        /* === MOBILE FIX === */
        @media (max-width: 768px) {
          .tabs { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; gap: 2px; }
          .tab-btn, .tab-button, .tab-btn { padding: 6px 10px; font-size: 12px; white-space: nowrap; }
          .card, .card-container { padding: 14px; }
          .stats, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid { grid-template-columns: repeat(2, 1fr); gap: 8px; }
          .stat-val, .kpi-val, .metric-val { font-size: 18px; }
          .stat-lbl, .kpi-lbl, .metric-lbl { font-size: 10px; }
          .panels, .board { flex-direction: column; }
          .column { min-width: unset; }
          h2 { font-size: 18px; }
          h3 { font-size: 15px; }
        }
        @media (max-width: 480px) {
          .tabs { gap: 1px; }
          .tab-btn, .tab-button, .tab-btn { padding: 5px 8px; font-size: 11px; }
          .stats, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid { grid-template-columns: 1fr 1fr; }
          .stat-val, .kpi-val, .metric-val { font-size: 16px; }
        }

${_FAMILY_CONTROL_CSS}
${_FAMILY_RECORD_CSS}
/* Layout follows the card's allocated width, including narrow Sections cells. */
:host{display:block;min-width:0;container-type:inline-size}
.card-header{min-width:0;overflow-wrap:anywhere}
@container (max-width: 500px) {
  .card{padding:12px;min-width:0}
  .area-control{display:flex;flex-wrap:wrap;margin:8px 0;min-width:0}
  .area-control select{flex:1 1 100%;width:100%;min-width:0;max-width:100%}
  .controls,.control-group{min-width:0;max-width:100%}
  .controls input[type=text],.controls select{min-width:0;max-width:100%}
  .network-stats{grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr))}
  .background-alerts-status{grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))}
  .background-alerts-section{padding:10px;overflow-wrap:anywhere}
  .battery-card,.battery-right,.rssi-bar{flex-wrap:wrap;min-width:0}
  .battery-name,.battery-info{min-width:0;overflow-wrap:anywhere}
  canvas{max-width:100%;height:auto}
  .device-history{padding:10px}
  .history-provenance dl,.history-data button{grid-template-columns:minmax(0,1fr)}
  .history-controls label{flex-basis:100%}
}
@container (max-width: 260px) {
  .card{padding:8px}
  .card-header{font-size:18px}
  .intro-banner{padding:52px 10px 10px !important}
  .intro-banner .intro-dismiss{top:5px;right:5px}
  .intro-banner .intro-headline{overflow-wrap:anywhere}
  .ht-tab-picker{padding:0;margin-bottom:8px}
  .controls,.control-group{width:100%}
  .controls input[type=text],.controls select{width:100%}
  .stats{padding:8px;overflow-wrap:anywhere}
  .stats span{display:block}
  .device-history{padding:8px}
  .history-plot{margin-inline:12px}
  .area-breakdown>div{min-width:0;max-width:100%;overflow-wrap:anywhere}
  [data-device-dashboard-footer]{padding:8px 0 !important}
  [data-device-dashboard-footer] label,[data-device-dashboard-footer] select,[data-device-dashboard-footer] button{min-width:0;max-width:100%}
}
.coverage-timeline{height:20px;position:relative;background:repeating-linear-gradient(135deg,transparent,transparent 4px,var(--divider-color) 4px,var(--divider-color) 5px);margin:12px 0}.coverage-interval{position:absolute;height:100%;background:var(--success-color,#2e7d32)}.coverage-interval.off{background:var(--error-color,#b91c1c);height:50%;bottom:0}.device-area{display:block;color:var(--secondary-text-color);font-size:12px}.area-breakdown{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.area-breakdown>div{border:1px solid var(--divider-color);border-radius:8px;padding:8px}.area-control{display:flex;align-items:center;gap:8px;margin:12px}.simple-close{margin-inline-start:12px;min-height:44px} :host{color-scheme:light} :host(.bento-dark){color-scheme:dark} @media(max-width:500px){.intro-steps{display:none}} input,select,textarea{accent-color:var(--primary-color);background-color:var(--card-background-color);color:var(--primary-text-color)}
</style>${this._config.show_help === false ? '' : _renderLocalIntro(key => this._t(key))}${html}${this._hass?.user?.is_admin && this._config?.show_support !== false && !_localSupportDismissed() ? _renderLocalSupport(key => this._t(key), this._isPanelMode()) : ''}`;
    // 5.4.1: a full render that would write the same markup leaves the DOM,
    // the open controls and the <style> element alone.
    if (this._domBuilt && !oldDialog && !dialogHtml && markup === this._lastFullHtml && this.shadowRoot.querySelector('.dh-tab-region')) return;
    this.shadowRoot.innerHTML = markup;
    this._lastFullHtml = markup
    _bindLocalIntroDismiss(this.shadowRoot);
    _bindLocalSupportDismiss(this.shadowRoot);
    this._attachEventListeners();
    this._bindAccessManagement();
    this._attachHistoryEvents();
    _bindFamilyNavigation(this, familyFocus);
    this._drawSignalChart();
    const dialog = this.shadowRoot.querySelector('.automation-dialog');
    for (const child of this.shadowRoot.children) {
      if (child.tagName !== 'STYLE' && !child.contains(dialog)) child.toggleAttribute('inert', Boolean(dialog));
    }
    if (oldDialog && focusElsewhere) { /* The answer came while a field outside the card is being used. */ }
    else if (dialog) {
      const retainedFocus = dialogFocusClass && dialog.querySelector('.' + dialogFocusClass);
      const target = retainedFocus && !retainedFocus.disabled ? retainedFocus
        : dialog.querySelector('.automation-dialog-cancel:not(:disabled)') || dialog.querySelector('.automation-yaml-preview');
      target.focus({ preventScroll: true });
      if (dialogSelection && target.matches('.automation-yaml-preview')) target.setSelectionRange(...dialogSelection);
    } else if (oldDialog) {
      this.shadowRoot.querySelector('.background-alerts-generate')?.focus({ preventScroll: true });
    } else if (historyFocus) {
      const target = historyFocus.row ? [...this.shadowRoot.querySelectorAll('[data-history-row]')].find(node=>node.dataset.historyRow===historyFocus.row)
        : historyFocus.view ? [...this.shadowRoot.querySelectorAll('[data-history-view]')].find(node=>node.dataset.historyView===historyFocus.view)
        : historyFocus.className ? this.shadowRoot.querySelector('.'+historyFocus.className) : null;
      if (target && !target.disabled) target.focus({preventScroll:true});
      else {
        const status=this.shadowRoot.querySelector('.history-status');
        status?.setAttribute('tabindex','-1');status?.focus({preventScroll:true});
      }
    } else if (activeElement?.matches('.device-sort-name')) {
      this.shadowRoot.querySelector('.device-sort-name')?.focus({ preventScroll: true });
    } else if (focusedSearch) {
      const search = this.shadowRoot.querySelector('.search-box');
      if (search) {
        search.focus({ preventScroll: true });
        search.setSelectionRange(...searchSelection);
      }
    }

    _bindFamilyRecords(this, recordFocus);
    this._syncDashboardPlacementV53();
    this._restoreFocus(focusSpot);

    // Restore the tab bar offset synchronously so no frame paints at 0.
    const tabs = this.shadowRoot.querySelector('.tabs');
    if (tabs && this._tabsScroll) tabs.scrollLeft = this._tabsScroll;
    this._domBuilt = true;
  }

  // Runs the postponed background refresh once the held <select> is closed
  // (change) or left (blur); a change handler that renders first wins.
  _deferRegionRefreshV541(select) {
    if (this._deferredSelectV541 === select) return;
    this._deferredSelectV541 = select;
    const resume = () => {
      select.removeEventListener('blur', resume);
      select.removeEventListener('change', resume);
      if (this._deferredSelectV541 !== select) return;
      this._deferredSelectV541 = null;
      setTimeout(() => { if (this.isConnected && this._hass) this._updateContent(); }, 0);
    };
    select.addEventListener('blur', resume);
    select.addEventListener('change', resume);
  }

  _updateContent() {
    // Background refresh: patch only the active tab region (see _render).
    if (!this._hass) return;
    this._render(this._domBuilt);
  }

  // Replace the active tab region while carrying over, synchronously and
  // before the next paint, what the user holds there: scroll offsets of the
  // page and inner scrollers, focus and selection, unsaved control values and
  // open disclosures. Elements are matched by tag, id, classes and data-*.
  // 4.3.2: when a refresh only changes the text of device table cells (for example
  // "last seen" times), update those text nodes in place. Nothing is rebuilt, so the
  // table, the narrow record list, focus, open records and scroll stay untouched.
  // Any other difference returns false and the region is patched as a whole.
  _patchTabRegionCells(region, oldMarkup, newMarkup) {
    if (typeof oldMarkup !== 'string' || typeof newMarkup !== 'string') return false;
    const a = oldMarkup.split(/(<[^>]*>)/), b = newMarkup.split(/(<[^>]*>)/);
    if (a.length !== b.length) return false;
    const changed = [];
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      if (i % 2 === 1 || !a[i].trim() || !b[i].trim()) return false;
      if (!/^<td[\s>]/i.test(a[i - 1] || '') || !/^<\/td>/i.test(a[i + 1] || '')) return false;
      changed.push(i);
    }
    if (!changed.length || changed.length > 200) return false;
    const doc = this.ownerDocument;
    const tpl = doc.createElement('template');
    tpl.innerHTML = oldMarkup;
    const decode = html => { const t = doc.createElement('template'); t.innerHTML = html; return t.content.textContent; };
    const table = region.querySelector('table[data-device-records]');
    const body = table?.tBodies?.[0];
    if (!body) return false;
    const mount = this._familyRecordMount?.table === table ? this._familyRecordMount : null;
    const targets = [];
    for (const index of changed) {
      // Find the template cell that holds this token: the n-th <td> opening before it.
      const cellOrdinal = a.slice(0, index).filter(token => /^<td[\s>]/i.test(token)).length - 1;
      const cell = tpl.content.querySelectorAll('td')[cellOrdinal];
      const row = cell?.parentElement;
      const tplTable = row?.closest('table');
      if (!cell || !tplTable?.hasAttribute('data-device-records') || row.parentElement !== tplTable.tBodies[0]) return false;
      if (cell.childNodes.length !== 1 || cell.firstChild.nodeType !== 3 || cell.firstChild.data !== decode(a[index])) return false;
      const r = row.sectionRowIndex, c = cell.cellIndex;
      const liveCell = body.rows[r]?.cells[c];
      const item = mount?.items?.[r]?.cells?.[c];
      const node = item ? item.nodes[0] : liveCell?.firstChild;
      if (!liveCell || !node || node.nodeType !== 3 || node.data !== cell.firstChild.data) return false;
      targets.push([node, decode(b[index])]);
    }
    for (const [node, text] of targets) node.data = text;
    return true;
  }

  _patchTabRegion(region, markup, recordFocus) {
    const root = this.shadowRoot;
    const keyOf = _dhNodeKey;
    const locate = node => {
      const key = keyOf(node);
      return { tag: node.localName, key, index: [...region.querySelectorAll(node.localName)].filter(item => keyOf(item) === key).indexOf(node) };
    };
    const find = spot => [...region.querySelectorAll(spot.tag)].filter(item => keyOf(item) === spot.key)[spot.index] || null;
    const outer = [];
    for (let node = this; node; node = node.assignedSlot || node.parentNode || node.host) {
      if (node.nodeType === 1 && (node.scrollTop || node.scrollLeft)) outer.push([node, node.scrollTop, node.scrollLeft]);
    }
    const page = this.ownerDocument.scrollingElement;
    if (page && !outer.some(([node]) => node === page)) outer.push([page, page.scrollTop, page.scrollLeft]);
    const scrolled = [...region.querySelectorAll('*')].filter(node => node.scrollTop || node.scrollLeft)
      .map(node => [locate(node), node.scrollTop, node.scrollLeft]);
    const drafts = [...region.querySelectorAll('input,textarea,select')].filter(node => node.localName === 'select'
      ? [...node.options].some(option => option.selected !== option.defaultSelected)
      : !['checkbox', 'radio'].includes(node.type) && node.value !== node.defaultValue).map(node => [locate(node), node.value]);
    const disclosures = [...region.querySelectorAll('details')].map(node => [locate(node), node.open]);
    const active = region.contains(root.activeElement) ? root.activeElement : null;
    const focus = active ? locate(active) : null;
    let selection = null;
    try { if (active && typeof active.selectionStart === 'number') selection = [active.selectionStart, active.selectionEnd, active.selectionDirection]; } catch (_) {}

    region.setAttribute('data-refreshed', '');
    region.innerHTML = markup;
    this._attachEventListeners();
    this._attachHistoryEvents();
    this._drawSignalChart();
    _bindFamilyRecords(this, recordFocus);

    for (const [spot, value] of drafts) { const node = find(spot); if (node) node.value = value; }
    for (const [spot, open] of disclosures) { const node = find(spot); if (node && node.open !== open) node.open = open; }
    if (focus && !region.contains(root.activeElement)) {
      const node = find(focus);
      if (node && !node.disabled) {
        node.focus({ preventScroll: true });
        try { if (selection && typeof node.setSelectionRange === 'function') node.setSelectionRange(...selection); } catch (_) {}
      } else this._focusNeighbour([...active.classList])?.focus({ preventScroll: true });
    }
    for (const [spot, top, left] of scrolled) { const node = find(spot); if (node) { node.scrollTop = top; node.scrollLeft = left; } }
    for (const [node, top, left] of outer) {
      if (node.scrollTop !== top) node.scrollTop = top;
      if (node.scrollLeft !== left) node.scrollLeft = left;
    }
  }

  _attachEventListeners() {
    const dialog = this.shadowRoot.querySelector('.automation-dialog');
    if (dialog) dialog.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!this._backgroundAlertDialog?.creating) {
          this._backgroundAlertDialog = null;
          this._render();
        }
      } else if (event.key === 'Tab') {
        const controls = [...dialog.querySelectorAll('textarea, button:not(:disabled)')];
        const first = controls[0], last = controls.at(-1);
        if ((event.shiftKey && this.shadowRoot.activeElement === first) ||
            (!event.shiftKey && this.shadowRoot.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus({ preventScroll: true });
        }
      }
    });
    const registryRetry = this.shadowRoot.querySelector('.registry-retry');
    if (registryRetry) registryRetry.addEventListener('click', () => this._loadRegistries(true));
    // The tab bar survives in-place refreshes; bind each button only once.
    this._boundTabButtons ||= new WeakSet();
    const tabs = this.shadowRoot.querySelectorAll(".tab-btn");
    tabs.forEach((tab) => {
      if (this._boundTabButtons.has(tab)) return;
      this._boundTabButtons.add(tab);
      tab.addEventListener("click", (e) => {
        this._activeTab = e.target.dataset.tab;
        try { localStorage.setItem('ha-tools-device-health-settings', JSON.stringify({ _activeTab: this._activeTab })); } catch(e) { console.debug('[ha-device-health] caught:', e); }
        // Only a sidebar panel owns the URL. A dashboard card must not rewrite
        // it (other cards may share the view); the query string is kept.
        if (this._isPanelMode()) {
          try { history.replaceState(history.state, '', location.pathname + location.search + '#' + this._toolId + '/' + this._activeTab); } catch (_) {}
        }
        this._render();
      });
      // 5.4.1: the tab bar is a tablist; arrow keys, Home and End move to a
      // tab and open it, as in Home Assistant's own tab bars.
      tab.addEventListener("keydown", (event) => {
        const keys = {ArrowRight:1, ArrowDown:1, ArrowLeft:-1, ArrowUp:-1, Home:'first', End:'last'};
        if (!(event.key in keys) || event.altKey || event.ctrlKey || event.metaKey) return;
        const list = [...this.shadowRoot.querySelectorAll('.tabs .tab-btn')].filter(item => !item.hidden && !item.disabled);
        const index = list.indexOf(event.currentTarget);
        if (index < 0 || !list.length) return;
        const step = keys[event.key];
        const next = step === 'first' ? list[0] : step === 'last' ? list[list.length - 1] : list[(index + step + list.length) % list.length];
        event.preventDefault();
        if (next === event.currentTarget) return;
        next.focus({ preventScroll: true });
        next.click();
      });
    });

    this.shadowRoot.querySelector('.area-filter')?.addEventListener('change',e=>{this._areaFilter=e.target.value;this._currentPage=this._batteryPage=this._networkPage=this._alertsPage=1;if(this._historyDevice==='@area'){if(!this._areaFilter)this._historyDevice='';this._cancelDeviceHistory('not_checked',true);this._syncHistoryContext();}else if(this._historyDevice&&!this._inArea(this._deviceArea(this._historyDevice))){this._historyDevice='';this._cancelDeviceHistory('not_checked',true);}this._render();});
    const searchBox = this.shadowRoot.querySelector(".search-box");
    if (searchBox) {
      searchBox.addEventListener("input", (e) => {
        this._searchQuery = e.target.value;
        this._render();
      });
    }

    const filterStatus = this.shadowRoot.querySelector(".filter-status");
    if (filterStatus) {
      filterStatus.addEventListener("change", (e) => {
        this._deviceFilter = e.target.value;
        this._render();
      });
    }

    const toggleGrouping = this.shadowRoot.querySelector(".toggle-grouping");
    if (toggleGrouping) {
      toggleGrouping.addEventListener("click", () => {
        this._groupByDomain = !this._groupByDomain;
        this._render();
      });
    }

    const batterySort = this.shadowRoot.querySelector(".battery-sort");
    if (batterySort) {
      batterySort.addEventListener("change", (e) => {
        this._batterySortBy = e.target.value;
        this._render();
      });
    }

    const dismissButtons = this.shadowRoot.querySelectorAll(".alert-dismiss");
    dismissButtons.forEach((btn) => {
      btn.addEventListener("click", (e) => {
        if (!this._canAccess('actions', 'visible') || !this._canAccess('actions', 'read') || !this._canAccess('actions', 'execute')) return;
        const alertId = e.target.dataset.alertId;
        this._acknowledgedAlerts.add(alertId);
        this._lastHiddenAlert = alertId;
        this._update();
      });
    });

    this.shadowRoot.querySelector(".alert-undo")?.addEventListener("click", () => {
      if (!this._canAccess('actions', 'visible') || !this._canAccess('actions', 'read') || !this._canAccess('actions', 'execute')) return;
      this._acknowledgedAlerts.delete(this._lastHiddenAlert); this._lastHiddenAlert = null; this._update();
    });

    this._bindNotificationSettings();

    const backgroundGenerate = this.shadowRoot.querySelector(".background-alerts-generate");
    if (backgroundGenerate) {
      backgroundGenerate.addEventListener("click", () => this._openBackgroundAutomationDialog());
    }

    const backgroundCancel = this.shadowRoot.querySelector(".automation-dialog-cancel");
    if (backgroundCancel) {
      backgroundCancel.addEventListener("click", () => {
        this._backgroundAlertDialog = null;
        this._render();
      });
    }

    const backgroundCreate = this.shadowRoot.querySelector(".automation-dialog-create");
    if (backgroundCreate) {
      backgroundCreate.addEventListener("click", () => this._createBackgroundAlertAutomations());
    }

    const sortHeaders = this.shadowRoot.querySelectorAll(".device-table th[data-sort]");
    sortHeaders.forEach((header) => {
      header.addEventListener("click", (e) => {
        const sortBy = e.currentTarget.dataset.sort;
        this._sortBy = this._sortBy === sortBy ? sortBy + "-desc" : sortBy;
        this._currentPage = 1;
        this._render();
      });
    });

    // Page size selectors (per tab)
    this.shadowRoot.querySelectorAll(".page-size-selector").forEach(sel => {
      sel.addEventListener("change", (e) => {
        const tab = e.target.dataset.tab;
        const val = parseInt(e.target.value);
        if (tab === 'devices') { this._pageSize = val; this._currentPage = 1; }
        else if (tab === 'batteries') { this._batteryPageSize = val; this._batteryPage = 1; }
        else if (tab === 'network') { this._networkPageSize = val; this._networkPage = 1; }
        else if (tab === 'alerts') { this._alertsPageSize = val; this._alertsPage = 1; }
        this._render();
      });
    });

    // Devices pagination
    const prevBtn = this.shadowRoot.querySelector(".pagination-prev");
    if (prevBtn) {
      prevBtn.addEventListener("click", () => {
        if (this._currentPage > 1) { this._currentPage--; this._render(); }
      });
    }

    const nextBtn = this.shadowRoot.querySelector(".pagination-next");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        const filteredDevices = this._getDevices().filter(
          (d) => (this._deviceFilter === "all" || d.status === this._deviceFilter) &&
                  d.name.toLowerCase().includes(this._searchQuery.toLowerCase())
        );
        const totalPages = Math.ceil(filteredDevices.length / this._pageSize) || 1;
        if (this._currentPage < totalPages) { this._currentPage++; this._render(); }
      });
    }

    // Battery pagination
    const batPrev = this.shadowRoot.querySelector(".bat-prev");
    if (batPrev) {
      batPrev.addEventListener("click", () => {
        if (this._batteryPage > 1) { this._batteryPage--; this._render(); }
      });
    }
    const batNext = this.shadowRoot.querySelector(".bat-next");
    if (batNext) {
      batNext.addEventListener("click", () => {
        const batteries = this._getBatteryDevices();
        const tp = Math.ceil(batteries.length / this._batteryPageSize) || 1;
        if (this._batteryPage < tp) { this._batteryPage++; this._render(); }
      });
    }

    // Network pagination
    const netPrev = this.shadowRoot.querySelector(".net-prev");
    if (netPrev) {
      netPrev.addEventListener("click", () => {
        if (this._networkPage > 1) { this._networkPage--; this._render(); }
      });
    }
    const netNext = this.shadowRoot.querySelector(".net-next");
    if (netNext) {
      netNext.addEventListener("click", () => {
        const networks = this._getNetworkDevices();
        let total = 0;
        Object.values(networks).forEach(arr => total += arr.length);
        const tp = Math.ceil(total / this._networkPageSize) || 1;
        if (this._networkPage < tp) { this._networkPage++; this._render(); }
      });
    }

    // Alerts pagination
    const alertPrev = this.shadowRoot.querySelector(".alert-prev");
    if (alertPrev) {
      alertPrev.addEventListener("click", () => {
        if (this._alertsPage > 1) { this._alertsPage--; this._render(); }
      });
    }
    const alertNext = this.shadowRoot.querySelector(".alert-next");
    if (alertNext) {
      alertNext.addEventListener("click", () => {
        const tp = Math.ceil(this._alerts.filter(alert=>this._inArea(this._deviceRegistry.has(alert.id) ? this._deviceArea(alert.id) : this._entityArea(alert.id))).length / this._alertsPageSize) || 1;
        if (this._alertsPage < tp) { this._alertsPage++; this._render(); }
      });
    }
  }

  _drawSignalChart() {
    const canvas = this.shadowRoot.querySelector("#signal-chart");
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const networks = Object.fromEntries(Object.entries(this._getNetworkDevices()).map(([key,rows])=>[key,rows.filter(d=>this._inArea(this._deviceArea(d.id)))]));
    const allDevices = [];
    Object.keys(networks).forEach((protocol) => {
      networks[protocol].forEach((device) => {
        allDevices.push({ rssi: device.rssi, protocol });
      });
    });

    if (allDevices.length === 0) return;

    const width = rect.width;
    const height = rect.height;
    const padding = 40;
    const chartWidth = width - padding * 2;
    const chartHeight = height - padding * 2;

    // Draw axes
    ctx.strokeStyle = "#E2E8F0";
    ctx.beginPath();
    ctx.moveTo(padding, padding);
    ctx.lineTo(padding, height - padding);
    ctx.lineTo(width - padding, height - padding);
    ctx.stroke();

    // Create histogram
    const bins = 10;
    const histogram = new Array(bins).fill(0);
    const minRssi = -100;
    const maxRssi = -30;
    const binWidth = (maxRssi - minRssi) / bins;

    allDevices.forEach((device) => {
      const binIndex = Math.floor((device.rssi - minRssi) / binWidth);
      if (binIndex >= 0 && binIndex < bins) {
        histogram[binIndex]++;
      }
    });

    const maxCount = Math.max(...histogram);
    const barWidth = chartWidth / bins;

    // Draw bars
    ctx.fillStyle = "#3B82F6";
    histogram.forEach((count, i) => {
      const barHeight = (count / maxCount) * chartHeight;
      const x = padding + i * barWidth;
      const y = height - padding - barHeight;
      ctx.fillRect(x, y, barWidth * 0.9, barHeight);
    });

    // Draw labels
    ctx.fillStyle = "#64748B";
    ctx.font = "12px Inter, sans-serif";
    ctx.textAlign = "center";
    for (let i = 0; i <= bins; i++) {
      const rssi = minRssi + i * binWidth;
      const x = padding + i * barWidth;
      ctx.fillText(rssi.toFixed(0), x, height - padding + 20);
    }

    ctx.textAlign = "left";
    ctx.fillText(this._t('signalStrengthDist'), padding, padding - 10);
  }

  _placementIdentityV53() {
    this._placementGuardV53 ||= createTariffGuardV3({getHass:()=>this._hass, getContext:()=>({config:this._config,variant:this._placementVariantV53||'compact',route:location.pathname+location.search+location.hash}),browser:window});
    return this._placementGuardV53;
  }
  _placementAllowedV53() {
    if (!this.isConnected || this.preview || this._hass?.user?.is_admin !== true) return false;
    if (!this._canAccess('diagnostics', 'visible') || !this._canAccess('diagnostics', 'read') ||
        !this._canAccess('actions', 'visible') || !this._canAccess('actions', 'read') || !this._canAccess('actions', 'execute')) return false;
    const h=this._hass;
    if (!h?.user?.id || h.user.is_active===false || !h.connection || h.connection.connected===false || h.connected===false || navigator.onLine===false || typeof h.callWS!=='function') return false;
    if (!this._placementGuardV53) return true;
    const guard=this._placementGuardV53, token=guard.snapshot();
    return guard.available(token) && guard.current(token,true);
  }
  _placementConfigV53() {
    const variant=this._placementVariantV53||'compact';
    return JSON.parse(JSON.stringify({...this._config,type:'custom:ha-device-health',variant,compact:variant==='compact'}));
  }
  _syncDashboardPlacementV53() {
    if (!this._placementAllowedV53()) { this._dashboardPlacementV53?.close(); return; }
    const container=this.shadowRoot.querySelector('.card');
    if (!container) return;
    const footer=document.createElement('footer'); footer.dataset.deviceDashboardFooter='';
    footer.innerHTML=`<style>footer{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:12px 16px}button,select{min-height:44px;font:inherit;color:var(--primary-text-color);background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:8px;padding:8px} :focus-visible{outline:3px solid var(--primary-color);outline-offset:2px}</style><label><select data-device-dashboard-variant></select></label><button type="button" data-device-dashboard-add></button>`;
    const select=footer.querySelector('select');
    select.setAttribute('aria-label',this._lang==='pl'?'Wariant karty na pulpicie':'Dashboard card variant');
    // The same four sizes as the card editor (5.4.3).
    const variantLabels=this._lang==='pl'?{button:'Przycisk',tile:'Kafelek',compact:'Kompaktowa',full:'Pełna'}:{button:'Button',tile:'Tile',compact:'Compact',full:'Full'};
    for (const variant of LAYOUT.VARIANTS) { const option=document.createElement('option');option.value=variant;option.textContent=variantLabels[variant];select.append(option); }
    select.value=this._placementVariantV53||'compact';
    select.addEventListener('change',()=>{this._placementVariantV53=select.value;this._placementGuardV53?.observe();});
    const button=footer.querySelector('button');button.textContent=this._lang==='pl'?'Dodaj do mojego pulpitu':'Add to my dashboard';
    button.addEventListener('click',()=>{
      if (!this._placementAllowedV53()) return;
      const guard=this._placementIdentityV53();
      if (!this._placementUnsubscribeV53) this._placementUnsubscribeV53=guard.subscribe(()=>this._dashboardPlacementV53?.close());
      this._dashboardPlacementV53 ||= createDashboardPlacementV53({host:this,getHass:()=>this._placementAllowedV53()?this._hass:null,getCardConfig:()=>this._placementConfigV53(),getSourceKey:()=>this._placementIdentityV53().snapshot().epoch,createGuard:createTariffGuardV3,guardPress:dhPressOnce,cardTypes:['custom:ha-device-health']});
      this._dashboardPlacementV53.open();
    });
    container.append(footer);
    // The fallback dialog is a light-DOM child, so it survives card rerenders.
    this.shadowRoot.append(document.createElement('slot'));
    this._dashboardPlacementV53?.update();
  }

  static getConfigElement() {
    const element = document.createElement("ha-device-health-editor");
    return element;
  }

  getCardSize() { return LAYOUT.cardSize(this._layout || {variant:null}, DH_LAYOUT); }
  getGridOptions() { return LAYOUT.cardGridOptions(this._layout || {variant:null}, DH_LAYOUT); }

  static getStubConfig() {
    return {
      type: "custom:ha-device-health",
      variant: "compact",
      battery_warning: DH_NUMBER_DEFAULTS.battery_warning,
      battery_critical: 10,
      offline_alert_minutes: 60,
    };
  }

  connectedCallback() {
    if (this._hass) this._applyTheme(this._hass);
    this._bindHistoryLifecycle();
    _bindFamilyNavigation(this);
    _bindFamilyRecords(this);
    if (this._hass) {
      if (this._accessMode !== 'legacy' && !this._accessUnsubscribe) {
        this._invalidateAccess('pending');
        this._subscribeAccess();
      }
      this._loadRegistries();
      this._subscribeRegistryUpdates();
      this._update();
    }
  }

  disconnectedCallback() {
    if (!this._dashboardPlacementV53?.sourceDisconnected?.()) this._dashboardPlacementV53?.close();
    this._placementUnsubscribeV53?.(); this._placementUnsubscribeV53 = null;
    this._placementGuardV53?.dispose(); this._placementGuardV53 = null;
    _disconnectFamilyNavigation(this);
    _disconnectFamilyRecords(this);
    this._familyRecordWidth = null;
    this._familyNavWidth = null;
    this._cancelDeviceHistory('not_checked',true);
    if (this._accessMode !== 'legacy') this._invalidateAccess('pending');
    this._forgetNotifyDraft();
    if (this._historyConnection?.removeEventListener) {
      this._historyConnection.removeEventListener('ready',this._historyReadyHandler);
      this._historyConnection.removeEventListener('disconnected',this._historyDisconnectHandler);
    }
    this._historyConnection = null;
    this._historyListenersBound = false;
    window.removeEventListener('online',this._historyOnlineHandler);
    window.removeEventListener('offline',this._historyOfflineHandler);
    this._historyBrowserBound = false;
    if (this._backgroundAutomationOperation) this._backgroundAutomationOperation.cancelled = true;
    this._backgroundAlertDialog = null;
    this._backgroundAlertResult = null;
    this._clearOfflineTimer();
    this._stopRegistryUpdates();
    clearTimeout(this._accessRetryTimer); this._accessRetryTimer = null;
    clearTimeout(this._registryRetryTimer); this._registryRetryTimer = null;
    this._registryRetryAt = 0;
    this._registryEpoch++;
    this._registryLoading = null;
    this._registryLoadedAt = 0;
    if (this._renderTimer) clearTimeout(this._renderTimer);
    this._renderTimer = null;
    this._renderScheduled = false;
  }

  setActiveTab(tabId) {
    this._activeTab = tabId;
    this._render();
  }
}

// The card picker has no hass yet: Home Assistant's own language is on <html lang>.
const DH_PICKER_PL = String(document.documentElement?.lang || navigator.language || '').toLowerCase().startsWith('pl');
LAYOUT.registerCardOnce(window, 'ha-device-health', HADeviceHealth, { type: 'ha-device-health', name: 'Device Health',
  description: DH_PICKER_PL ? 'Stan urządzeń, poziom baterii i łączność' : 'Monitor device health, battery levels and connectivity', preview: false });

// Visual editor: Home Assistant's own form with the shared layout schema and
// the Device Health thresholds. Saved YAML keeps only values that differ from
// the defaults, so an untouched card stays as short as before.
class HaDeviceHealthEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = {};
  }
  setConfig(config) {
    this._config = { ...(config || {}) };
    this._render();
  }
  set hass(hass) {
    const previous = this._hass;
    this._hass = hass;
    this._readThreshold();
    if (!previous || previous.language !== hass?.language || previous.areas !== hass?.areas) this._render();
    else if (this._form) this._form.hass = hass;
  }
  // 5.4.3: the integration's low battery threshold wins over battery_warning.
  // An administrator learns here when the card's own value is not used.
  async _readThreshold() {
    const hass = this._hass;
    if (hass?.user?.is_admin !== true || typeof hass.callWS !== 'function' || !hass.config?.components?.includes?.(DH_DOMAIN)) return;
    if (this._thresholdConnection === hass.connection) return;
    this._thresholdConnection = hass.connection;
    try {
      const access = await hass.callWS({type:'ha_device_health/access'});
      const threshold = access?.status === 'active' ? access.battery_threshold : undefined;
      this._integrationThreshold = Number.isFinite(threshold) ? threshold : null;
    } catch (_) { this._integrationThreshold = null; }
    this._renderThresholdNote();
  }
  _renderThresholdNote() {
    const root = this.shadowRoot;
    let note = root.querySelector('.dh-threshold-note');
    const own = this._config.battery_warning === undefined || this._config.battery_warning === '' ? NaN : Number(this._config.battery_warning);
    const threshold = this._integrationThreshold;
    if (this._hass?.user?.is_admin !== true || !Number.isFinite(threshold) || !Number.isFinite(own) || own === threshold) { note?.remove(); return; }
    if (!note) {
      note = document.createElement('p');
      note.className = 'dh-threshold-note';
      note.setAttribute('role', 'note');
      root.insertBefore(note, root.querySelector('ha-form'));
    }
    note.textContent = this._language() === 'pl'
      ? `Próg z karty (${own}%) jest pomijany: obowiązuje próg integracji ${threshold}%, ustawiany w menu Ustawienia → Urządzenia oraz usługi → Device Health → Konfiguruj.`
      : `The card's threshold (${own}%) is not used: the integration threshold of ${threshold}% applies, set in Settings → Devices & services → Device Health → Configure.`;
  }
  _language() { return dhPl(this._hass) || (!this._hass?.language && String(navigator.language || '').startsWith('pl')) ? 'pl' : 'en'; }
  // Area choices come from this Home Assistant; "No area" is the 5.3 value __none__.
  _spec(language) {
    const areas = Object.values(this._hass?.areas || {}).filter(area => area && typeof area.area_id === 'string')
      .sort((a, b) => String(a.name).localeCompare(String(b.name), language));
    return {...DH_LAYOUT, scope:{area_id:{selector:'select', options:[{value:'__none__', label:{en:'No area', pl:'Bez obszaru'}}, ...areas.map(area => ({value:area.area_id, label:String(area.name ?? area.area_id)}))]}}};
  }
  _schema(language) {
    const percent = {number:{min:0, max:100, step:1, mode:'box', unit_of_measurement:'%'}};
    const schema = LAYOUT.editorSchema(this._spec(language), {language, config:this._config});
    const content = schema.find(item => item.name === 'content_group');
    content.schema.splice(1, 0, {name:'battery_warning', selector:percent}, {name:'battery_critical', selector:percent},
      {name:'offline_alert_minutes', selector:{number:{min:0, step:1, mode:'box', unit_of_measurement:'min'}}});
    return schema;
  }
  // Defaults are shown as values so fields start in their real state;
  // _changed removes them again before saving.
  _formData() {
    let normalized = {};
    try { normalized = LAYOUT.normalizeCardLayoutConfig(dhLayoutInput(this._config), DH_LAYOUT); } catch (_) { /* The form still shows the raw values. */ }
    const data = { ...this._config };
    for (const key of ['show_header','show_help','show_support','show_icon','show_name','show_state','appearance','accent','tabs','default_tab']) if (data[key] === undefined && normalized[key] !== undefined) data[key] = normalized[key];
    for (const key of ['tap_target','hold_action','double_tap_action']) if (data[key] === undefined && typeof normalized[key] === 'string') data[key] = normalized[key];
    // 5.3 values: 'inline' opened the full card, a path opened that panel.
    if (data.tap_target === 'inline') data.tap_target = 'full';
    else if (typeof data.tap_target === 'string' && data.tap_target.startsWith('/')) { data.navigation_path = data.tap_target; data.tap_target = 'navigate'; }
    for (const [key, fallback] of Object.entries(DH_NUMBER_DEFAULTS)) {
      const value = data[key] === undefined || data[key] === '' ? fallback : Number(data[key]);
      data[key] = Number.isFinite(value) && value >= 0 ? value : fallback;
    }
    return data;
  }
  _changed(value) {
    const config = LAYOUT.mergeEditorValue(this._config, value, this._spec(this._language()));
    for (const [key, fallback] of Object.entries(DH_NUMBER_DEFAULTS)) {
      const number = value[key] === undefined || value[key] === null || value[key] === '' ? NaN : Number(value[key]);
      if (Number.isFinite(number) && number >= 0 && number !== fallback) config[key] = number;
      else delete config[key];
    }
    return config;
  }
  _render() {
    const language = this._language();
    let form = this.shadowRoot.querySelector('ha-form');
    if (!form) {
      this.shadowRoot.innerHTML = '<style>:host{display:block}.dh-threshold-note{margin:0 0 12px;padding:8px 12px;border-radius:8px;background:color-mix(in srgb,var(--warning-color,#ffa600) 15%,transparent);color:var(--primary-text-color)}</style>';
      form = document.createElement('ha-form');
      form.addEventListener('value-changed', event => {
        event.stopPropagation();
        const config = this._changed(event.detail?.value || {});
        this._config = config;
        this._render();
        this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: { ...config } }, bubbles: true, composed: true }));
      });
      this.shadowRoot.append(form);
      this._form = form;
    }
    const labels = HADeviceHealth._translations[language];
    const names = { ...LAYOUT.editorLabels(language), area_id: language === 'pl' ? 'Obszar' : 'Area',
      battery_warning: labels.editorBatteryWarning, battery_critical: labels.editorBatteryCritical,
      offline_alert_minutes: language === 'pl' ? 'Alert niedostępności po (min)' : 'Offline alert after (min)' };
    const helpers = language === 'pl'
      ? { battery_warning: 'Tylko karta bez integracji: bateria jest niska na tym poziomie lub niżej (domyślnie 20). Z integracją Device Health karta używa progu z opcji integracji (w menu Ustawienia → Urządzenia oraz usługi → Device Health → Konfiguruj), tak jak encje i powiadomienia.',
        tap_entity: 'Puste: encja problemu Device Health.', area_id: 'Puste: wszystkie obszary.' }
      : { battery_warning: 'Card on its own only: a battery is low at or below this level (default 20). With the Device Health integration the card uses the threshold in the integration options (Settings → Devices & services → Device Health → Configure), like the entities and notifications.',
        tap_entity: 'Empty: the Device Health problem entity.', area_id: 'Empty: all areas.' };
    form.hass = this._hass;
    form.data = this._formData();
    form.schema = this._schema(language);
    form.computeLabel = item => names[item.name] ?? item.name;
    form.computeHelper = item => helpers[item.name];
    this._renderThresholdNote();
  }
  connectedCallback() { this._render(); }
}
LAYOUT.registerCardOnce(window, 'ha-device-health-editor', HaDeviceHealthEditor, null);

})();

