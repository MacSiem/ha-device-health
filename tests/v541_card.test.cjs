'use strict';
// Card layout 1.0.4 (ha-tools-shared e2128b9) with the full-card window
// revision 2, Home Assistant's toolbar on a narrow sidebar panel, the tab bar as
// a tablist, household members without administrator requests or actions, and
// background updates that neither serialize every state nor replace a list the
// user has open.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const SOURCES = ['ha-device-health.js', 'custom_components/ha_device_health/www/ha-device-health.js'];
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const DIALOG = 'ha-tools-full-card-dialog-v1';
const LAYOUT_SHA = 'd20f816edec8c73720bcc5c4726f1997be417d1387d1d00f165248f4156010bd';
const flush = async (turns = 8) => { for (let i = 0; i < turns; i += 1) await new Promise(resolve => setTimeout(resolve, 0)); };
const plain = value => JSON.parse(JSON.stringify(value));

// jsdom: native dialog lifecycle only (inert, top layer and layout need Chrome).
function installDialogHarness(window) {
  const modal = new WeakSet();
  const proto = window.HTMLDialogElement.prototype;
  const matches = proto.matches;
  proto.matches = function (selector) { return selector === ':modal' ? modal.has(this) && this.isConnected : matches.call(this, selector); };
  proto.showModal = function () { modal.add(this); this.open = true; };
  proto.close = function () { if (!this.open) return; this.open = false; modal.delete(this); window.queueMicrotask(() => this.dispatchEvent(new window.Event('close'))); };
  window.Element.prototype.checkVisibility = () => true;
}

function load(source = SOURCES[0]) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/lovelace/0' });
  installDialogHarness(dom.window);
  dom.window.eval(read(source));
  return dom;
}

const DEVICES = [{ id: 'd1', name: 'Garage' }, { id: 'd2', name: 'Hall' }];
const ENTITIES = [
  { entity_id: 'binary_sensor.d1_link', device_id: 'd1' }, { entity_id: 'sensor.d1_battery', device_id: 'd1' },
  { entity_id: 'binary_sensor.d2_link', device_id: 'd2' },
];
const st = (entity_id, state, attributes = {}) => ({ entity_id, state, attributes, last_changed: '2026-11-01T00:00:00Z', last_updated: '2026-11-01T00:00:00Z' });
const STATES = {
  'binary_sensor.d1_link': st('binary_sensor.d1_link', 'on', { device_class: 'connectivity' }),
  'sensor.d1_battery': st('sensor.d1_battery', '5', { device_class: 'battery', unit_of_measurement: '%' }),
  'binary_sensor.d2_link': st('binary_sensor.d2_link', 'on', { device_class: 'connectivity' }),
};

function hassFor({ admin = true, language = 'en', components = [], states = STATES, extra = {} } = {}) {
  return { language, themes: { darkMode: false }, areas: {}, entities: {}, panels: {}, states,
    config: { time_zone: 'UTC', components, version: '2026.12.0' },
    user: { id: admin ? 'admin' : 'member', is_admin: admin, is_active: true, group_ids: [] }, ...extra };
}

function mount(dom, config, hass) {
  const card = dom.window.document.createElement('ha-device-health');
  if (config) card.setConfig(config);
  dom.window.document.body.append(card);
  card._entityRegistry = new Map(ENTITIES.map(entry => [entry.entity_id, entry]));
  card._deviceRegistry = new Map(DEVICES.map(entry => [entry.id, entry]));
  card._registryLoadedAt = Date.now(); card._registryStatus = 'ready';
  card.hass = hass;
  return card;
}

const deepActive = doc => { let a = doc.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a; };

for (const source of SOURCES) {
  test(`${source}: card layout 1.0.4 is inlined once with its provenance`, () => {
    const code = read(source);
    assert.equal(createHash('sha256').update(readFileSync(join(__dirname, '..', 'shared', 'ha-tools-card-layout.js'))).digest('hex'), LAYOUT_SHA);
    assert.ok(code.includes(`// Provenance: ha-tools-shared shared/ha-tools-card-layout.js 1.0.4 SHA256 ${LAYOUT_SHA}\n// HA_CARD_LAYOUT_START\n`));
    assert.equal(code.split('function createCardLayoutV1(').length, 2);
    assert.match(code, /const LAYOUT_VERSION = '1\.0\.4';/);
    assert.match(code, /const DIALOG_REVISION = 2;/);
  });
}

for (const variant of ['button', 'tile', 'compact']) {
  test(`${variant}: a tap opens the full card in the shared window, titled once; the page is inert; Esc returns focus; the card does not grow`, async () => {
    const dom = load();
    try {
      const card = mount(dom, { type: 'custom:ha-device-health', variant, title: 'Stan urządzeń' }, hassFor({ language: 'pl' }));
      const root = card.shadowRoot;
      const before = [root.querySelector('[data-dh-small]').innerHTML, card.getCardSize(), JSON.stringify(card.getGridOptions())];
      const open = root.querySelector('[data-hat-open]');
      open.focus(); open.click();
      await flush();
      const dialog = dom.window.document.querySelector(DIALOG);
      assert.ok(dialog, 'the window opened');
      assert.equal(dom.window.document.querySelectorAll(DIALOG).length, 1);
      assert.deepEqual([root.querySelector('[data-dh-small]').innerHTML, card.getCardSize(), JSON.stringify(card.getGridOptions())], before, 'the small card keeps its markup, size and grid');
      assert.equal(root.querySelector('.tabs'), null, 'no full card in place');
      const box = dialog.shadowRoot.querySelector('dialog');
      assert.equal(box.getAttribute('aria-modal'), 'true');
      assert.equal(dialog.shadowRoot.querySelector('h2#t').textContent, 'Stan urządzeń');
      const inner = dialog.card;
      assert.equal(inner.localName, 'ha-device-health');
      assert.equal(inner._layout.variant, 'full');
      assert.equal(inner._raw.show_title, false);
      assert.ok(inner.shadowRoot.querySelector('.tabs'), 'the window shows the full card');
      assert.equal(inner.shadowRoot.querySelector('.card-header'), null, 'the title is not repeated inside the window');
      assert.equal(card.inert, true, 'the page behind the window is inert');
      assert.equal(card.getAttribute('aria-hidden'), 'true');
      box.dispatchEvent(new dom.window.Event('cancel', { cancelable: true }));
      await flush();
      assert.equal(dom.window.document.querySelector(DIALOG), null);
      assert.equal(card.inert, false);
      assert.equal(card.hasAttribute('aria-hidden'), false);
      assert.equal(root.activeElement, root.querySelector('[data-hat-open]'), 'focus returns to the small card');
    } finally { dom.window.close(); }
  });
}

test('window title: the card name, then its title, then the tool name in the HA language', async () => {
  const dom = load();
  try {
    for (const [config, language, expected] of [
      [{ name: 'Urządzenia', title: 'Stan' }, 'pl', 'Urządzenia'],
      [{ title: 'Stan' }, 'en', 'Stan'],
      [{}, 'en', 'Device Health'],
      [{}, 'pl', 'Stan urządzeń'],
    ]) {
      const card = mount(dom, { type: 'custom:ha-device-health', variant: 'tile', ...config }, hassFor({ language }));
      card.shadowRoot.querySelector('[data-hat-open]').click();
      const dialog = dom.window.document.querySelector(DIALOG);
      assert.equal(dialog.shadowRoot.querySelector('#t').textContent, expected, JSON.stringify(config));
      dialog.close();
      card.remove();
    }
  } finally { dom.window.close(); }
});

test('Tab and Shift+Tab stay inside the window', async () => {
  const dom = load();
  try {
    const card = mount(dom, { type: 'custom:ha-device-health', variant: 'button' }, hassFor());
    card.shadowRoot.querySelector('[data-hat-open]').click();
    await flush();
    const dialog = dom.window.document.querySelector(DIALOG);
    const close = dialog.shadowRoot.querySelector('[data-close]');
    assert.equal(deepActive(dom.window.document), close, 'the close button has focus first');
    const tab = shift => dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true }));
    tab(true);
    const last = deepActive(dom.window.document);
    assert.notEqual(last, close);
    assert.ok(dialog.card.shadowRoot.contains(last), 'Shift+Tab from the close button wraps to the last control of the card');
    tab(false);
    assert.equal(deepActive(dom.window.document), close, 'Tab from the last control wraps to the close button');
    dialog.close();
  } finally { dom.window.close(); }
});

test('the tile is drawn by the module like the button, in the dashboard font', () => {
  const dom = load();
  try {
    const hass = hassFor({ language: 'pl' });
    const button = mount(dom, { type: 'custom:ha-device-health', variant: 'button' }, hass);
    const tile = mount(dom, { type: 'custom:ha-device-health', variant: 'tile' }, hass);
    for (const card of [button, tile]) {
      const css = [...card.shadowRoot.querySelectorAll('style')].map(style => style.textContent).join('\n');
      assert.match(css, /:host\{display:block;block-size:100%;font-family:inherit\}/);
      assert.match(css, /\.hat-l\[data-variant=button\] \.hat-l-icon,\.hat-l\[data-variant=tile\] \.hat-l-icon\{inline-size:42px;block-size:42px;--mdc-icon-size:24px/);
    }
    assert.equal(button.shadowRoot.querySelector('.hat-l').dataset.variant, 'button');
    assert.equal(tile.shadowRoot.querySelector('.hat-l').dataset.variant, 'tile');
    assert.equal(tile.shadowRoot.querySelector('.hat-l-name').textContent, 'Stan urządzeń');
    assert.equal(tile.shadowRoot.querySelector('.hat-l-value').textContent, '1 problem');
    assert.equal(button.shadowRoot.querySelector('.hat-l-value').textContent, '1 problem');
  } finally { dom.window.close(); }
});

// panel_custom sets hass, narrow, route and panel; it never calls setConfig.
const PANEL = { url_path: 'ha-device-health', title: 'Device Health', component_name: 'custom' };
function panel(dom, narrow, extra = {}) {
  const el = mount(dom, null, hassFor({ extra }));
  el.narrow = narrow;
  el.route = { prefix: '/ha-device-health', path: '' };
  el.panel = PANEL;
  return el;
}

test('a narrow panel has Home Assistant\'s menu button and the title once, in the toolbar', () => {
  const dom = load();
  try {
    const el = panel(dom, true);
    const root = el.shadowRoot, bar = root.querySelector('.hat-panel-toolbar');
    assert.ok(bar, 'toolbar at phone width');
    assert.equal(root.firstElementChild, bar);
    assert.equal(bar.querySelector('ha-menu-button').narrow, true);
    assert.equal(bar.querySelector('ha-menu-button').hass, el._hass);
    assert.equal(bar.querySelector('.hat-panel-title').textContent, 'Device Health');
    assert.equal(bar.querySelector('style[data-dh-panel-title]').textContent, '.hat-panel-toolbar ~ * .card-header{display:none}', 'the card title is hidden under the toolbar');
    assert.ok(root.querySelector('.tabs .tab-btn'), 'tabs stay');
    // A full render and a background update keep the same toolbar first.
    el._lastFullHtml = null; el._render();
    assert.equal(root.querySelector('.hat-panel-toolbar'), bar);
    assert.equal(root.firstElementChild, bar);
    el.hass = { ...el._hass, states: { ...el._hass.states, 'binary_sensor.d2_link': st('binary_sensor.d2_link', 'off', { device_class: 'connectivity' }) } };
    assert.equal(root.firstElementChild, bar);
    assert.equal(bar.querySelector('ha-menu-button').hass, el._hass);
    // Wide again: no toolbar, the card's own title is back.
    el.narrow = false;
    assert.equal(root.querySelector('.hat-panel-toolbar'), null);
    assert.ok(root.querySelector('.card-header'));
  } finally { dom.window.close(); }
});

test('a wide panel with the sidebar hidden gets the toolbar; a dashboard card never does', () => {
  const dom = load();
  try {
    assert.equal(panel(dom, false).shadowRoot.querySelector('.hat-panel-toolbar'), null);
    assert.ok(panel(dom, false, { dockedSidebar: 'always_hidden' }).shadowRoot.querySelector('.hat-panel-toolbar'));
    const card = mount(dom, { type: 'custom:ha-device-health' }, hassFor({ extra: { dockedSidebar: 'always_hidden' } }));
    assert.equal(card.shadowRoot.querySelector('.hat-panel-toolbar'), null);
    assert.ok(card.shadowRoot.querySelector('.card-header'));
  } finally { dom.window.close(); }
});

test('the tab bar is a tablist: arrow keys, Home and End move to a tab and open it', () => {
  const dom = load();
  try {
    const card = mount(dom, { type: 'custom:ha-device-health' }, hassFor());
    const root = card.shadowRoot;
    const tabs = () => [...root.querySelectorAll('.tabs .tab-btn')];
    assert.equal(root.querySelector('.tabs').getAttribute('role'), 'tablist');
    assert.deepEqual(tabs().map(tab => [tab.getAttribute('role'), tab.getAttribute('aria-selected'), tab.tabIndex]),
      [['tab', 'true', 0], ['tab', 'false', -1], ['tab', 'false', -1], ['tab', 'false', -1]]);
    const key = (target, name) => target.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    tabs()[0].focus();
    key(tabs()[0], 'ArrowRight');
    assert.equal(card._activeTab, 'batteries');
    assert.equal(root.activeElement, tabs()[1], 'focus moves with the selection');
    assert.equal(tabs()[1].getAttribute('aria-selected'), 'true');
    key(tabs()[1], 'End');
    assert.equal(card._activeTab, 'alerts');
    key(tabs()[3], 'ArrowRight');
    assert.equal(card._activeTab, 'devices', 'wraps around');
    key(tabs()[0], 'ArrowLeft');
    assert.equal(card._activeTab, 'alerts');
    key(tabs()[3], 'Home');
    assert.equal(card._activeTab, 'devices');
    assert.equal(root.activeElement, tabs()[0]);
  } finally { dom.window.close(); }
});

test('Polish labels read as sentences and the grouping button says it groups by area', () => {
  const dom = load();
  try {
    const card = mount(dom, { type: 'custom:ha-device-health', default_tab: 'batteries' }, hassFor({ language: 'pl' }));
    const text = card.shadowRoot.textContent.replace(/\s+/g, ' ');
    assert.match(text, /Stan urządzeń/);
    assert.match(text, /Podsumowanie stanu baterii: 1 urządzenie wymaga uwagi/);
    assert.doesNotMatch(text, /Zdrowie Urządzeń|urządzenie\(ń\)|Podsumowanie Zdrowia/);
    card.shadowRoot.querySelector('.tab-btn[data-tab="devices"]').click();
    const group = card.shadowRoot.querySelector('.toggle-grouping');
    assert.equal(group.textContent, 'Grupuj według obszaru');
    assert.equal(group.getAttribute('aria-pressed'), 'false');
    group.click();
    assert.equal(card.shadowRoot.querySelector('.toggle-grouping').getAttribute('aria-pressed'), 'true');
    assert.match(card.shadowRoot.textContent, /Wszystkie urządzenia/);
  } finally { dom.window.close(); }
});

// Household member with the integration: the access snapshot allows the
// read-only features; administrator requests and actions never appear.
test('a household member sends no administrator request and gets no administrator action, notice or access settings', async () => {
  for (const variant of [undefined, 'button', 'tile', 'compact']) {
    const dom = new JSDOM('<!doctype html><html><head><script type="qa" src="/hacsfiles/ha-device-health/ha-device-health.js"></script></head><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/lovelace/0' });
    try {
      installDialogHarness(dom.window);
      dom.window.eval(read(SOURCES[0]));
      const calls = [];
      const access = { status: 'active', revision: 3, can_manage: false, totals: true,
        features: { diagnostics: { visible: true, read: true }, history: { visible: true, read: true }, actions: { visible: false, read: false, execute: false } } };
      const connection = { connected: true, subscribeMessage: async (_cb, message) => { calls.push(message.type); return () => {}; },
        subscribeEvents: async (_cb, type) => { calls.push('subscribe_events:' + type); return () => {}; } };
      const hass = hassFor({ admin: false, language: 'pl', components: ['ha_device_health'], extra: {
        connection, callService: async (...args) => { calls.push('call_service:' + args.slice(0, 2).join('.')); },
        callApi: async (method, path) => { calls.push(`${method} ${path}`); return {}; },
        callWS: async message => { calls.push(message.type); if (message.type === 'ha_device_health/access') return access;
          if (message.type === 'config/entity_registry/list') return ENTITIES; if (message.type === 'config/device_registry/list') return DEVICES; return []; } } });
      const card = dom.window.document.createElement('ha-device-health');
      card.setConfig({ type: 'custom:ha-device-health', ...(variant ? { variant } : {}) });
      dom.window.document.body.append(card);
      card.hass = hass;
      await flush(12);
      const forbidden = calls.filter(type => /^ha_device_health\/policy\/|^lovelace\/|^call_service|^post |\/(create|update|delete|save|reload|refresh)$/.test(type));
      assert.deepEqual(forbidden, [], `${variant || 'full'}: ${calls.join(', ')}`);
      const roots = [card.shadowRoot];
      if (variant) {
        assert.equal(card.shadowRoot.querySelectorAll('[data-hat-action]').length, 0, 'no small-card actions');
        card.shadowRoot.querySelector('[data-hat-open]').click();
        await flush(12);
        const dialog = dom.window.document.querySelector(DIALOG);
        assert.ok(dialog);
        roots.push(dialog.card.shadowRoot);
      }
      const full = roots.at(-1);
      assert.ok(full.querySelector('.tabs'), `${variant || 'full'}: the household member gets the full card`);
      for (const root of roots) {
        if (!root.querySelector('.tabs')) continue;
        for (const tab of ['devices', 'batteries', 'network', 'alerts']) {
          root.querySelector(`.tab-btn[data-tab="${tab}"]`)?.click();
          assert.equal(root.querySelector('.background-alerts-generate'), null, `${tab}: no automation generator`);
          assert.equal(root.querySelector('.access-manage, .access-policy'), null, `${tab}: no feature access settings`);
          assert.equal(root.querySelector('[data-device-dashboard-footer]'), null, `${tab}: no "add to my dashboard"`);
          assert.equal(root.querySelector('.migration-notice'), null, `${tab}: no migration notice`);
          assert.equal(root.querySelector('.donate-section'), null, `${tab}: no support link`);
          // 5.4.3: administrator controls are shown greyed, each with the reason in words.
          for (const button of [...root.querySelectorAll('button:disabled')].filter(item => !/pagination|page-btn/.test(item.className))) {
            const reason = root.getElementById(button.getAttribute('aria-describedby') || '');
            assert.ok(reason && /administrator/.test(reason.textContent), `${tab}: ${button.className} says why it is disabled`);
          }
        }
      }
      const after = calls.filter(type => /^ha_device_health\/policy\/|^lovelace\/|^call_service|^post /.test(type));
      assert.deepEqual(after, [], `${variant || 'full'} after walking the tabs: ${calls.join(', ')}`);
      assert.ok(calls.includes('ha_device_health/access'));
    } finally { dom.window.close(); }
  }
});

function bigHass(count) {
  const states = {}, entries = [];
  for (let i = 0; i < count; i += 1) {
    const id = i % 10 === 0 ? `sensor.dev_${i}_battery` : `light.unrelated_${i}`;
    states[id] = st(id, i % 10 === 0 ? String(50 + (i % 40)) : 'on', i % 10 === 0 ? { device_class: 'battery', unit_of_measurement: '%' } : { brightness: i });
    if (i % 10 === 0) entries.push({ entity_id: id, device_id: `dev_${i}` });
  }
  return { states, entries, devices: entries.map(entry => ({ id: entry.device_id, name: entry.device_id })) };
}

test('set hass with 5000 entities serializes nothing and stays fast', () => {
  const dom = load();
  try {
    const big = bigHass(5000);
    const card = dom.window.document.createElement('ha-device-health');
    card.setConfig({ type: 'custom:ha-device-health' });
    dom.window.document.body.append(card);
    card._entityRegistry = new Map(big.entries.map(entry => [entry.entity_id, entry]));
    card._deviceRegistry = new Map(big.devices.map(entry => [entry.id, entry]));
    card._registryLoadedAt = Date.now(); card._registryStatus = 'ready'; card._throttleMs = 60000;
    let hass = hassFor({ states: big.states });
    card.hass = hass;
    card._lastRenderTime = Date.now();
    const W = dom.window, native = W.JSON.stringify, nodeNative = JSON.stringify;
    let serialized = 0;
    W.JSON.stringify = function (...args) { serialized += 1; return native.apply(this, args); };
    JSON.stringify = function (...args) { serialized += 1; return nodeNative.apply(this, args); };
    const times = [];
    try {
      for (let i = 0; i < 200; i += 1) {
        const id = i % 2 ? `light.unrelated_${(i % 400) * 10 + 1}` : `sensor.dev_${(i % 400) * 10}_battery`;
        hass = { ...hass, states: { ...hass.states, [id]: st(id, i % 2 ? 'off' : String(i % 90), hass.states[id].attributes) } };
        const start = process.hrtime.bigint();
        card.hass = hass;
        times.push(Number(process.hrtime.bigint() - start) / 1e6);
      }
    } finally { W.JSON.stringify = native; JSON.stringify = nodeNative; }
    if (card._renderTimer) { W.clearTimeout(card._renderTimer); card._renderTimer = null; }
    assert.equal(serialized, 0, 'no JSON.stringify on the set hass path');
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)];
    test.diagnostic?.(`set hass, 5000 entities: p50 ${times[100].toFixed(3)} ms, p95 ${p95.toFixed(3)} ms`);
    console.log(`# set hass, 5000 entities: p50 ${times[100].toFixed(3)} ms, p95 ${p95.toFixed(3)} ms`);
    assert.ok(p95 < 25, `p95 ${p95} ms`);
  } finally { dom.window.close(); }
});

test('an open "Show" list and the <style> element are not replaced by background updates; the update follows when the list closes', async () => {
  const dom = load();
  try {
    const card = mount(dom, { type: 'custom:ha-device-health', show_support: false }, hassFor());
    card._throttleMs = 0;
    const root = card.shadowRoot;
    const style = root.querySelector('style'), select = root.querySelector('.page-size-selector');
    select.focus();
    assert.equal(root.activeElement, select);
    let hass = card._hass;
    for (const state of ['off', 'on', 'unavailable']) {
      hass = { ...hass, states: { ...hass.states, 'binary_sensor.d2_link': st('binary_sensor.d2_link', state, { device_class: 'connectivity' }) } };
      card.hass = hass;
    }
    assert.equal(root.querySelector('.page-size-selector'), select, 'the open list is the same element');
    assert.equal(root.activeElement, select);
    assert.equal(root.querySelector('style'), style, 'the style element is the same');
    select.blur();
    select.dispatchEvent(new dom.window.FocusEvent('blur'));
    await flush();
    assert.notEqual(root.querySelector('.page-size-selector'), select, 'the postponed update ran after the list closed');
    assert.equal(root.querySelector('style'), style);
    assert.match(root.querySelector('.stats').textContent, /Online:\s*1/);
  } finally { dom.window.close(); }
});

test('with live registry subscriptions there is no 5-minute registry re-read; without them there is', async () => {
  for (const subscribed of [true, false]) {
    const dom = load();
    try {
      const calls = [];
      const connection = { connected: true, subscribeEvents: subscribed ? async () => () => {} : async () => { throw new Error('unsupported'); } };
      const hass = hassFor({ extra: { connection, callWS: async message => { calls.push(message.type); return message.type === 'config/entity_registry/list' ? ENTITIES : DEVICES; } } });
      const card = dom.window.document.createElement('ha-device-health');
      card.setConfig({ type: 'custom:ha-device-health' });
      dom.window.document.body.append(card);
      card.hass = hass;
      await flush();
      assert.deepEqual(calls.sort(), ['config/device_registry/list', 'config/entity_registry/list', 'config_entries/get'], 'first read');
      calls.length = 0;
      card._registryLoadedAt = Date.now() - 6 * 60000;
      card.hass = { ...hass, states: { ...hass.states } };
      await flush();
      assert.deepEqual(calls.sort(), subscribed ? [] : ['config/device_registry/list', 'config/entity_registry/list'], subscribed ? 'subscribed' : 'not subscribed');
      // A registry event still reads the registries.
      calls.length = 0;
    } finally { dom.window.close(); }
  }
});

test('a dashboard card full window keeps the raw config apart from show_title', () => {
  const dom = load();
  try {
    const card = mount(dom, { type: 'custom:ha-device-health', variant: 'compact', title: 'Mine', tabs: ['batteries', 'alerts'] }, hassFor());
    card.shadowRoot.querySelector('[data-hat-open]').click();
    const dialog = dom.window.document.querySelector(DIALOG);
    assert.deepEqual(plain(dialog.card._raw), { type: 'custom:ha-device-health', title: 'Mine', tabs: ['batteries', 'alerts'], variant: 'full', show_title: false });
    dialog.close();
  } finally { dom.window.close(); }
});

// 5.4.1 owner review: panel title in the HA language, numbers in the HA number
// format, and the status distribution as a grid.
test('the panel toolbar shows the tool name in the Home Assistant language; a sidebar title of your own stays', () => {
  const dom = load();
  try {
    const titleOf = (language, title) => {
      const el = mount(dom, null, hassFor({ language }));
      el.narrow = true; el.route = { prefix: '/ha-device-health', path: '' };
      el.panel = { ...PANEL, title };
      return el.shadowRoot.querySelector('.hat-panel-toolbar .hat-panel-title').textContent;
    };
    assert.equal(titleOf('pl', 'Device Health'), 'Stan urządzeń');
    assert.equal(titleOf('en', 'Device Health'), 'Device Health');
    assert.equal(titleOf('pl', undefined), 'Stan urządzeń');
    assert.equal(titleOf('en', 'Stan urządzeń'), 'Device Health');
    assert.equal(titleOf('pl', 'Moje sprzęty'), 'Moje sprzęty');
    // The same name as the full-card window title.
    const card = mount(dom, { type: 'custom:ha-device-health' }, hassFor({ language: 'pl' }));
    assert.equal(card.shadowRoot.querySelector('.card-header').textContent.trim(), 'Stan urządzeń');
  } finally { dom.window.close(); }
});

test('percentages and decimals follow the Home Assistant number format (Polish: 91,8 %; English: 91.8%)', () => {
  const dom = load();
  try {
    const states = { ...STATES, 'sensor.d1_battery': st('sensor.d1_battery', '10.5', { device_class: 'battery', unit_of_measurement: '%' }),
      'binary_sensor.d2_link': st('binary_sensor.d2_link', 'off', { device_class: 'connectivity' }) };
    const text = (language, number_format) => {
      const hass = hassFor({ language, states, extra: { locale: { language, number_format } } });
      const card = mount(dom, { type: 'custom:ha-device-health', battery_warning: 30 }, hass);
      const visible = () => [...card.shadowRoot.children].filter(node => node.localName !== 'style').map(node => { const copy = node.cloneNode(true); copy.querySelectorAll('style').forEach(style => style.remove()); return copy.textContent; }).join(' ').replace(/[ \t\n\r]+/g, ' '); // keeps the no-break space
      card.shadowRoot.querySelector('.tab-btn[data-tab="devices"]').click(); // the last tab is remembered per session
      const devices = visible();
      card.shadowRoot.querySelector('.tab-btn[data-tab="batteries"]').click();
      return { devices, batteries: visible() };
    };
    const pl = text('pl', 'language');
    assert.match(pl.devices, /Dostępność: 50,0 %/);
    assert.match(pl.batteries, /10,5 %/);
    assert.match(pl.batteries, /lub poniżej \(30 %\):/);
    assert.doesNotMatch(pl.devices + pl.batteries, /\d\.\d\s?%|\d%/, 'no English decimal point or missing space in Polish');
    const en = text('en', 'language');
    assert.match(en.devices, /Availability: 50\.0%/);
    assert.match(en.batteries, /10\.5%/);
    assert.match(en.batteries, /threshold \(30%\):/);
    // The profile number format wins over the language.
    assert.match(text('en', 'decimal_comma').devices, /Availability: 50,0%/);
    assert.match(text('pl', 'comma_decimal').devices, /Dostępność: 50\.0 %/);
  } finally { dom.window.close(); }
});

test('"Rozkład stanów" is a grid: label, count aligned right and every bar from the same column', () => {
  const dom = load();
  try {
    const card = mount(dom, { type: 'custom:ha-device-health' }, hassFor({ language: 'pl' }));
    const section = card.shadowRoot.querySelector('.snapshot-distribution');
    const rows = [...section.querySelectorAll('.dist-grid > .dist-row')];
    assert.equal(rows.length, 4);
    for (const row of rows) {
      assert.deepEqual([...row.children].map(child => child.className), ['dist-label', 'dist-count', 'dist-meter']);
      assert.doesNotMatch(row.querySelector('.dist-label').textContent, /:/);
      assert.match(row.querySelector('.dist-count').textContent, /^\d+$/);
      assert.equal(row.querySelector('meter.dist-meter').getAttribute('aria-label'), row.querySelector('.dist-label').textContent);
    }
    assert.deepEqual(rows.map(row => row.querySelector('.dist-label').textContent), ['Online', 'Offline', 'Niedostępne', 'Brak stanu encji']);
    const css = [...card.shadowRoot.querySelectorAll('style')].map(style => style.textContent).join('\n');
    assert.match(css, /\.snapshot-distribution \.dist-grid \{ display: grid; grid-template-columns: minmax\(0, max-content\) max-content minmax\(48px, 1fr\); column-gap: 12px;/);
    assert.match(css, /\.snapshot-distribution \.dist-row \{ display: contents; \}/);
    assert.match(css, /\.snapshot-distribution \.dist-count \{ text-align: end;/);
  } finally { dom.window.close(); }
});

