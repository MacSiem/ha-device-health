const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'ha-device-health.js'), 'utf8');

// jsdom has no layout; scroll offsets are stored so synchronous restoration is observable.
function setup({ url = 'http://localhost/', lovelace = true, narrow = false } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url });
  const w = dom.window;
  for (const prop of ['scrollTop', 'scrollLeft']) {
    Object.defineProperty(w.Element.prototype, prop, { configurable: true,
      get() { return this['_qa' + prop] || 0; }, set(value) { this['_qa' + prop] = value; } });
  }
  if (narrow) w.ResizeObserver = class { observe() {} disconnect() {} };
  w.eval(SOURCE);
  const card = w.document.createElement('ha-device-health');
  if (narrow) card._familyRecordWidth = 300;
  w.document.body.append(card);
  if (lovelace) card.setConfig({ show_support: false });
  card._registryLoadedAt = Date.now(); card._registryStatus = 'ready'; card._throttleMs = 0;
  card._entityRegistry = new Map([
    ['binary_sensor.qa_link', { entity_id: 'binary_sensor.qa_link', device_id: 'qa-plug' }],
    ['sensor.qa_plug_battery', { entity_id: 'sensor.qa_plug_battery', device_id: 'qa-plug' }],
  ]);
  card._deviceRegistry = new Map([['qa-plug', { id: 'qa-plug', name: 'QA plug', model: 'P1' }]]);
  const state = (id, value, attributes) => ({ entity_id: id, state: value, attributes,
    last_changed: '2026-11-01T00:00:00Z', last_updated: '2026-11-01T00:00:00Z' });
  const states = {
    'binary_sensor.qa_link': state('binary_sensor.qa_link', 'on', { device_class: 'connectivity' }),
    'sensor.qa_plug_battery': state('sensor.qa_plug_battery', '80', { device_class: 'battery', unit_of_measurement: '%', friendly_name: 'QA plug battery' }),
    'light.qa_unrelated': state('light.qa_unrelated', 'on', { brightness: 1 }),
  };
  const hass = { language: 'en', user: { id: 'qa-admin', is_admin: true }, themes: { darkMode: false }, states };
  card.hass = hass;
  const update = changes => { card.hass = { ...hass, states: { ...card._hass.states, ...changes } }; };
  return { dom, w, card, hass, state, update, root: card.shadowRoot };
}

test('a relevant state change replaces only the tab region, not the card, style or tab bar', () => {
  const { dom, card, root, state, update } = setup();
  try {
    const style = root.querySelector('style'), tabs = root.querySelector('.tabs'), region = root.querySelector('.dh-tab-region');
    const oldTable = root.querySelector('table[data-device-records]');
    let renders = 0; const full = card._render.bind(card);
    card._render = inPlace => { if (!inPlace) renders++; return full(inPlace); };
    update({ 'binary_sensor.qa_link': state('binary_sensor.qa_link', 'unavailable', { device_class: 'connectivity' }),
      'sensor.qa_plug_battery': state('sensor.qa_plug_battery', 'unavailable', {}) });
    assert.equal(renders, 0, 'No full shadowRoot rebuild for a background update');
    assert.equal(root.querySelector('style'), style);
    assert.equal(root.querySelector('.tabs'), tabs);
    assert.equal(root.querySelector('.dh-tab-region'), region);
    assert.notEqual(root.querySelector('table[data-device-records]'), oldTable);
    assert.match(root.querySelector('.device-table tbody').textContent, /UNAVAILABLE/);
    assert.ok(region.hasAttribute('data-refreshed'), 'Refreshed region does not replay the tab fade-in');
    assert.match(root.querySelector('style').textContent, /\.dh-tab-region\[data-refreshed\] \.tab-content\.active \{ animation: none; \}/);
    // Tab buttons are bound once: a click after a patch renders exactly once.
    let clicks = 0; card._render = () => { clicks++; };
    root.querySelector('.tab-btn[data-tab="alerts"]').click();
    assert.equal(clicks, 1);
  } finally { dom.window.close(); }
});

test('an unchanged rendering performs no DOM write', () => {
  const { dom, w, card, root } = setup();
  try {
    const records = []; const observer = new w.MutationObserver(list => records.push(...list));
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    card._updateContent();
    assert.deepEqual(observer.takeRecords(), []);
    assert.equal(records.length, 0);
    assert.doesNotMatch(SOURCE, /data-alert-count|data-device-count|\[data-tab-content\]|TODO: implement incremental/);
  } finally { dom.window.close(); }
});

test('scroll offsets, focus, selection and unsaved control values survive synchronously', () => {
  const { dom, w, card, root, state, update } = setup();
  try {
    const search = root.querySelector('.search-box');
    search.value = 'QA'; search.dispatchEvent(new w.Event('input'));
    const live = root.querySelector('.search-box'); live.focus(); live.setSelectionRange(1, 2, 'backward');
    root.querySelector('.filter-status').value = 'offline'; // not yet committed by a change event
    root.querySelector('.table-wrapper').scrollLeft = 120;
    w.document.documentElement.scrollTop = 300; // page scroller (jsdom has no scrollingElement)
    update({ 'binary_sensor.qa_link': state('binary_sensor.qa_link', 'off', { device_class: 'connectivity' }) });
    const wrapper = root.querySelector('.table-wrapper');
    assert.equal(wrapper.scrollLeft, 120);
    assert.equal(w.document.documentElement.scrollTop, 300);
    const after = root.querySelector('.search-box');
    assert.equal(root.activeElement, after);
    assert.deepEqual([after.selectionStart, after.selectionEnd, after.selectionDirection], [1, 2, 'backward']);
    assert.equal(after.value, 'QA');
    assert.equal(root.querySelector('.filter-status').value, 'offline');
    assert.equal(card._deviceFilter, 'all', 'The uncommitted draft is not applied as a filter');
  } finally { dom.window.close(); }
});

test('open device records stay open across an in-place refresh in narrow layout', () => {
  const { dom, root, state, update } = setup({ narrow: true });
  try {
    const detail = root.querySelector('.ht-device-records > details');
    assert.ok(detail, 'Narrow layout uses disclosure records');
    detail.open = true; detail.dispatchEvent(new dom.window.Event('toggle'));
    update({ 'binary_sensor.qa_link': state('binary_sensor.qa_link', 'off', { device_class: 'connectivity' }) });
    const next = root.querySelector('.ht-device-records > details');
    assert.notEqual(next, detail);
    assert.equal(next.open, true);
  } finally { dom.window.close(); }
});

test('state signature tracks rendered data only and caches the relevant entity list', () => {
  const { dom, card, state, update } = setup();
  try {
    const base = card._computeStateHash();
    let rebuilt = 0; const relevant = card._isHashRelevant.bind(card);
    card._isHashRelevant = (...args) => { rebuilt++; return relevant(...args); };
    update({ 'light.qa_unrelated': state('light.qa_unrelated', 'off', { brightness: 200 }) });
    const same = (a, b) => card._sameStateSnapshot(a, b);
    assert.ok(same(card._computeStateHash(), base), 'Unrelated entity changes do not alter the signature');
    update({ 'sensor.qa_plug_battery': { ...card._hass.states['sensor.qa_plug_battery'], last_updated: '2026-11-02T00:00:00Z',
      attributes: { ...card._hass.states['sensor.qa_plug_battery'].attributes, icon: 'mdi:battery' } } });
    assert.ok(same(card._computeStateHash(), base), 'Unrendered attributes do not alter the signature');
    assert.equal(rebuilt, 0, 'Same entity count reuses the cached id list');
    update({ 'sensor.qa_plug_battery': state('sensor.qa_plug_battery', '79', { device_class: 'battery', unit_of_measurement: '%', friendly_name: 'QA plug battery' }) });
    assert.ok(!same(card._computeStateHash(), base));
    const renamed = card._computeStateHash();
    update({ 'sensor.qa_plug_battery': state('sensor.qa_plug_battery', '79', { device_class: 'battery', unit_of_measurement: '%', friendly_name: 'Renamed' }) });
    assert.ok(!same(card._computeStateHash(), renamed), 'A rendered attribute alters the signature');
    const counted = card._computeStateHash();
    update({ 'sensor.qa_late_battery': state('sensor.qa_late_battery', 'unavailable', { device_class: 'battery' }) });
    assert.ok(rebuilt > 0, 'A new entity refreshes the cached id list');
    const pending = card._computeStateHash();
    assert.ok(!same(pending, counted));
    update({ 'sensor.qa_late_battery': state('sensor.qa_late_battery', '15', { device_class: 'battery', unit_of_measurement: '%' }) });
    assert.ok(!same(card._computeStateHash(), pending), 'A battery becoming numeric is noticed');
    assert.ok(card._getBatteryDevices().some(battery => battery.id === 'sensor.qa_late_battery'));
  } finally { dom.window.close(); }
});

test('long alert names wrap inside the alert row; labels use break-word without !important', () => {
  const { dom, card, root } = setup();
  try {
    card._activeTab = 'alerts'; card._render();
    const css = root.querySelector('style').textContent;
    const rule = selector => css.match(new RegExp('(?:^|\\n)\\s*' + selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'))?.[1] || '';
    assert.match(rule('.alert-item'), /flex-wrap:\s*wrap/);
    assert.match(rule('.alert-text'), /min-width:\s*0/);
    assert.match(rule('.alert-text'), /overflow-wrap:\s*break-word/);
    assert.match(rule('.alert-actions'), /flex:\s*0 0 auto/);
    const global = rule(':host button,:host summary,:host a[href]');
    assert.match(global, /white-space:normal;overflow-wrap:break-word/);
    assert.doesNotMatch(global, /!important|anywhere/);
    assert.match(rule(':host .tabs button,:host .det-tabs button'), /overflow-wrap:break-word/);
  } finally { dom.window.close(); }
});

test('dashboard card tab clicks never rewrite the URL', () => {
  const { dom, w, root } = setup({ url: 'http://localhost/lovelace/0?edit=1' });
  try {
    root.querySelector('.tab-btn[data-tab="alerts"]').click();
    assert.equal(w.location.href, 'http://localhost/lovelace/0?edit=1');
  } finally { dom.window.close(); }
});

test('sidebar panel tab clicks write the hash and keep the query string', () => {
  const { dom, w, card, root } = setup({ url: 'http://localhost/device-health?debug=1', lovelace: false });
  try {
    root.querySelector('.tab-btn[data-tab="network"]').click();
    assert.equal(w.location.search, '?debug=1');
    assert.equal(w.location.hash, '#' + card._toolId + '/network');
  } finally { dom.window.close(); }
});

test('card picker registration is not duplicated when the resource loads twice', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  try {
    dom.window.eval(SOURCE); dom.window.eval(SOURCE);
    assert.equal(dom.window.customCards.filter(card => card.type === 'ha-device-health').length, 1);
  } finally { dom.window.close(); }
});

test('theme detection reads computed style only when the theme changes', () => {
  const { dom, w, card, hass } = setup();
  try {
    const original = w.getComputedStyle; let reads = 0;
    w.getComputedStyle = (node, ...rest) => { if (node === card) reads++; return original.call(w, node, ...rest); };
    for (let i = 0; i < 5; i++) card.hass = { ...hass, states: card._hass.states };
    assert.equal(reads, 0, 'Ordinary updates do not read computed style');
    card.hass = { ...hass, themes: { darkMode: true } };
    assert.equal(reads, 1);
    card.hass = { ...hass, themes: card._hass.themes, selectedTheme: { theme: 'qa' } };
    assert.equal(reads, 2);
    w.getComputedStyle = original;
  } finally { dom.window.close(); }
});

test('a refresh that only changes cell text keeps the table and patches the text in place', () => {
  for (const narrow of [false, true]) {
    const { dom, w, card, root, state, update } = setup({ narrow });
    try {
      const table = root.querySelector('table[data-device-records]');
      const before = root.querySelector('.device-table tbody').textContent;
      const records = []; const observer = new w.MutationObserver(list => records.push(...list));
      observer.observe(root, { subtree: true, childList: true });
      const next = state('binary_sensor.qa_link', 'on', { device_class: 'connectivity' });
      next.last_changed = next.last_updated = '2026-11-02T00:00:00Z';
      update({ 'binary_sensor.qa_link': next });
      assert.equal(root.querySelector('table[data-device-records]'), table, `table kept (narrow=${narrow})`);
      assert.equal(observer.takeRecords().filter(r => r.removedNodes.length).length, 0, 'no nodes removed');
      assert.notEqual(root.querySelector('.device-table tbody').textContent + (narrow ? root.querySelector('.ht-device-records')?.textContent : ''), before);
    } finally { dom.window.close(); }
  }
});
