'use strict';
// 5.4 card sizes from the shared layout module: grids, one summary, household
// read-only state, entity binding, the ha-form editor and the full-card dialog.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const SOURCES = ['ha-device-health.js', 'custom_components/ha_device_health/www/ha-device-health.js'];
const plain = value => JSON.parse(JSON.stringify(value));
const flush = async () => { for (let i = 0; i < 6; i += 1) await new Promise(resolve => setTimeout(resolve, 0)); };

function load(source) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const proto = dom.window.HTMLDialogElement?.prototype;
  if (proto && !proto.showModal) {
    proto.showModal = function () { this.setAttribute('open', ''); };
    proto.close = function () { this.removeAttribute('open'); };
  }
  dom.window.eval(readFileSync(source, 'utf8'));
  return dom;
}

// Registry-backed card (5.3 legacy access: no integration in config.components).
function cardWith(source, config, { language = 'en', admin = true, devices = [], entities = [], states = {}, hassExtra = {} } = {}) {
  const dom = load(source);
  const card = dom.window.document.createElement('ha-device-health');
  card.setConfig(config);
  dom.window.document.body.append(card);
  card._hass = { language, config: { time_zone: 'UTC', components: [] }, states, user: { id: 'u', is_admin: admin }, areas: {}, ...hassExtra };
  card._deviceRegistry = new Map(devices.map(device => [device.id, device]));
  card._entityRegistry = new Map(entities.map(entity => [entity.entity_id, entity]));
  card._registryStatus = 'ready';
  card._render();
  return { dom, card, root: card.shadowRoot };
}

// Two devices: one offline with a 5 % battery, one online with a 25 % battery.
const FLEET = {
  devices: [{ id: 'd1', name: 'Garage <b>sensor</b>' }, { id: 'd2', name: 'Hall' }, { id: 'd3', name: 'Desk' }],
  entities: [
    { entity_id: 'binary_sensor.d1_link', device_id: 'd1' }, { entity_id: 'sensor.d1_battery', device_id: 'd1' },
    { entity_id: 'binary_sensor.d2_link', device_id: 'd2' }, { entity_id: 'sensor.d2_battery', device_id: 'd2' },
    { entity_id: 'binary_sensor.d3_link', device_id: 'd3' },
  ],
  states: {
    'binary_sensor.d1_link': { entity_id: 'binary_sensor.d1_link', state: 'off', attributes: { device_class: 'connectivity' } },
    'sensor.d1_battery': { entity_id: 'sensor.d1_battery', state: '5', attributes: { device_class: 'battery', unit_of_measurement: '%' } },
    'binary_sensor.d2_link': { entity_id: 'binary_sensor.d2_link', state: 'on', attributes: { device_class: 'connectivity' } },
    'sensor.d2_battery': { entity_id: 'sensor.d2_battery', state: '25', attributes: { device_class: 'battery', unit_of_measurement: '%' } },
    'binary_sensor.d3_link': { entity_id: 'binary_sensor.d3_link', state: 'on', attributes: { device_class: 'connectivity' } },
  },
};
const AGGREGATES = {
  'sensor.device_health_offline': { entity_id: 'sensor.device_health_offline', state: '0', attributes: {} },
  'sensor.device_health_low_battery': { entity_id: 'sensor.device_health_low_battery', state: '4', attributes: {} },
  'sensor.device_health_problem_devices': { entity_id: 'sensor.device_health_problem_devices', state: '4', attributes: {} },
  'binary_sensor.device_health_problem': { entity_id: 'binary_sensor.device_health_problem', state: 'on', attributes: { device_class: 'problem' } },
};

for (const source of SOURCES) {
  test(`${source}: grids follow the size; no variant keeps the 5.3 full grid`, () => {
    const dom = load(source);
    try {
      const make = config => { const card = dom.window.document.createElement('ha-device-health'); card.setConfig(config); return card; };
      const full = { columns: 12, min_rows: 3, min_columns: 6 };
      for (const [config, grid, size] of [
        [{}, full, 6], [{ variant: 'full' }, full, 6], [{ variant: 'bogus' }, full, 6],
        [{ variant: 'button' }, { columns: 6, rows: 1, min_columns: 3, min_rows: 1, max_rows: 1 }, 1],
        [{ variant: 'tile' }, { columns: 6, rows: 1, min_columns: 3, min_rows: 1, max_rows: 2 }, 1],
        [{ variant: 'compact' }, { columns: 12, rows: 'auto', min_rows: 2, min_columns: 6 }, 3],
        [{ compact: true }, { columns: 12, rows: 'auto', min_rows: 2, min_columns: 6 }, 3],
        [{ variant: 'bogus', compact: true }, { columns: 12, rows: 'auto', min_rows: 2, min_columns: 6 }, 3],
        [{ variant: 'tile', compact: true }, { columns: 6, rows: 1, min_columns: 3, min_rows: 1, max_rows: 2 }, 1],
      ]) {
        const card = make(config);
        assert.deepEqual(plain(card.getGridOptions()), grid, JSON.stringify(config));
        assert.equal(card.getCardSize(), size, JSON.stringify(config));
      }
      // Keys read before 5.4 never throw; new keys are validated.
      for (const config of [{ tap_target: 42 }, { tabs: ['bogus'] }, { default_tab: 'nope' }, { area_id: '' }, { battery_warning: 'x' }]) make(config);
      for (const config of [{ appearance: 'neon' }, { show_icon: 'yes' }, { tap_entity: 'not an id' }, { hold_action: 'more-info' }, { icon: '<x>' }]) {
        assert.throws(() => make(config), undefined, JSON.stringify(config));
      }
    } finally { dom.window.close(); }
  });

  test(`${source}: one summary drives button, tile and compact`, () => {
    for (const [variant, lineHasSecondary] of [['button', true], ['tile', true], ['compact', false]]) {
      const { dom, root } = cardWith(source, { variant }, FLEET);
      try {
        const surface = root.querySelector(`.hat-l[data-variant="${variant}"]`);
        assert.ok(surface);
        assert.equal(surface.dataset.state, 'error', 'offline and a critical battery are errors');
        assert.equal(root.querySelector('.hat-l-name').textContent, 'Device Health');
        assert.equal(root.querySelector('.hat-l-value').textContent, '2 problems');
        const secondary = lineHasSecondary ? root.querySelector('.hat-l-line .hat-l-secondary') : root.querySelector('.hat-l-summary');
        assert.equal(secondary.textContent, '1 offline · 2 low batteries');
        assert.equal(root.querySelector('.hat-l-actions'), null, 'no quick actions');
        assert.equal(root.querySelector('[data-hat-open]').getAttribute('role'), 'button');
        assert.equal(root.querySelector('.tabs'), null);
      } finally { dom.window.close(); }
    }
    const warn = cardWith(source, { variant: 'tile', battery_critical: 1 }, { ...FLEET, states: { ...FLEET.states, 'binary_sensor.d1_link': { ...FLEET.states['binary_sensor.d1_link'], state: 'on' } } });
    try {
      assert.equal(warn.root.querySelector('.hat-l').dataset.state, 'warn');
      assert.equal(warn.root.querySelector('.hat-l-value').textContent, '2 problems');
      assert.equal(warn.root.querySelector('.hat-l-secondary').textContent, '2 low batteries');
    } finally { warn.dom.window.close(); }
    const ok = cardWith(source, { variant: 'tile', battery_warning: 4, area_id: 'none-here' }, FLEET);
    try {
      assert.equal(ok.root.querySelector('.hat-l').dataset.state, 'ok');
      assert.equal(ok.root.querySelector('.hat-l-value').textContent, 'No problems');
    } finally { ok.dom.window.close(); }
    const pl = cardWith(source, { variant: 'tile', title: 'Stan urządzeń' }, { ...FLEET, language: 'pl' });
    try {
      assert.equal(pl.root.querySelector('.hat-l-name').textContent, 'Stan urządzeń');
      assert.equal(pl.root.querySelector('.hat-l-value').textContent, '2 problemy');
      assert.equal(pl.root.querySelector('.hat-l-secondary').textContent, '1 offline · 2 niskie baterie');
    } finally { pl.dom.window.close(); }
  });

  test(`${source}: household members without diagnostics read the published entities only`, async () => {
    const dom = load(source);
    try {
      const calls = [];
      const card = dom.window.document.createElement('ha-device-health');
      card.setConfig({ variant: 'button', appearance: 'pill' });
      dom.window.document.body.append(card);
      const hass = {
        language: 'en', user: { id: 'member', is_admin: false }, states: { ...AGGREGATES },
        config: { components: ['ha_device_health'], version: '2026.11.3' },
        entities: { 'binary_sensor.device_health_problem': { entity_id: 'binary_sensor.device_health_problem', platform: 'ha_device_health', translation_key: 'problem' } },
        connection: { connected: true, addEventListener() {}, removeEventListener() {}, subscribeMessage: async () => () => {}, subscribeEvents: async () => () => {} },
        async callWS(message) {
          calls.push(message.type);
          if (message.type === 'ha_device_health/access') return { status: 'active', revision: 0, can_manage: false, features: { diagnostics: { visible: false, read: false }, history: { visible: false, read: false }, actions: { visible: false, read: false, execute: false } } };
          throw new Error('unexpected ' + message.type);
        },
      };
      card.hass = hass;
      await flush();
      card.hass = { ...hass };
      const root = card.shadowRoot;
      assert.equal(root.querySelector('.hat-l').dataset.appearance, 'pill');
      assert.equal(root.querySelector('.hat-l-value').textContent, '4 problems');
      assert.equal(root.querySelector('.hat-l-secondary').textContent, '4 low batteries');
      assert.equal(root.querySelector('.hat-l').dataset.state, 'warn');
      assert.ok(calls.length > 0 && calls.every(type => type === 'ha_device_health/access'), JSON.stringify(calls));
      // Without published entities the card says so instead of disappearing.
      card.hass = { ...hass, states: {}, entities: {} };
      assert.equal(root.querySelector('.hat-l-value').textContent, 'No diagnostics access');
      assert.equal(root.querySelector('.hat-l').dataset.state, 'idle');
      assert.ok(calls.every(type => type === 'ha_device_health/access'));
    } finally { dom.window.close(); }
  });

  test(`${source}: without diagnostics and with the totals turned off the card explains it, read-only`, async () => {
    for (const [language, value, secondary] of [['en', 'Totals off', 'Enable in Device Health options'], ['pl', 'Sumy wyłączone', 'Włącz w opcjach Device Health']]) {
      const dom = load(source);
      try {
        const calls = [];
        let totals = false;
        const card = dom.window.document.createElement('ha-device-health');
        card.setConfig({ variant: 'tile' });
        dom.window.document.body.append(card);
        const hass = {
          language, user: { id: 'member', is_admin: false }, states: {}, entities: {},
          config: { components: ['ha_device_health'], version: '2026.11.3' },
          connection: { connected: true, addEventListener() {}, removeEventListener() {}, subscribeMessage: async () => () => {}, subscribeEvents: async () => () => {} },
          async callWS(message) {
            calls.push(message.type);
            if (message.type === 'ha_device_health/access') return { status: 'active', revision: 0, can_manage: false, totals, features: { diagnostics: { visible: false, read: false }, history: { visible: false, read: false }, actions: { visible: false, read: false, execute: false } } };
            throw new Error('unexpected ' + message.type);
          },
        };
        card.hass = hass;
        await flush();
        const root = card.shadowRoot;
        assert.equal(root.querySelector('.hat-l-value').textContent, value);
        assert.equal(root.querySelector('.hat-l-secondary').textContent, secondary);
        assert.equal(root.querySelector('.hat-l').dataset.state, 'idle');
        assert.equal(root.querySelectorAll('button:not([data-hat-open]), input, select').length, 0, 'read-only: no controls');
        assert.ok(calls.every(type => type === 'ha_device_health/access'), JSON.stringify(calls));
        // Once the totals are published again, the reason disappears.
        totals = true;
        await card._refreshAccess();
        assert.notEqual(root.querySelector('.hat-l-value').textContent, value);
      } finally { dom.window.close(); }
    }
  });

  test(`${source}: a card bound to a Device Health entity shows and opens that entity`, () => {
    const states = { ...FLEET.states, ...AGGREGATES };
    const bound = cardWith(source, { variant: 'tile', tap_target: 'more-info', tap_entity: 'sensor.device_health_problem_devices' }, { ...FLEET, states });
    try {
      assert.equal(bound.root.querySelector('.hat-l-value').textContent, '4 problems', 'entity totals, not the card model');
      let opened = null;
      bound.card.addEventListener('hass-more-info', event => { opened = event.detail.entityId; });
      bound.root.querySelector('[data-hat-open]').click();
      assert.equal(opened, 'sensor.device_health_problem_devices');
    } finally { bound.dom.window.close(); }
    const implicit = cardWith(source, { variant: 'button', tap_target: 'more-info' }, { ...FLEET, states });
    try {
      assert.equal(implicit.root.querySelector('.hat-l-value').textContent, '2 problems', 'unbound cards keep their own model');
      let opened = null;
      implicit.card.addEventListener('hass-more-info', event => { opened = event.detail.entityId; });
      implicit.root.querySelector('[data-hat-open]').dispatchEvent(new implicit.dom.window.KeyboardEvent('keydown', { key: 'Enter' }));
      assert.equal(opened, 'binary_sensor.device_health_problem');
    } finally { implicit.dom.window.close(); }
  });

  test(`${source}: names and values are escaped`, () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const { dom, root } = cardWith(source, { variant: 'compact', title: hostile, name: `${hostile}"'&` }, {
      ...FLEET, states: { ...FLEET.states, 'sensor.device_health_offline': { entity_id: 'sensor.device_health_offline', state: hostile, attributes: {} } },
    });
    try {
      assert.equal(root.querySelector('img'), null);
      assert.equal(root.querySelector('.hat-l-name').textContent, `${hostile}"'&`);
      assert.match(root.querySelector('[data-hat-open]').getAttribute('aria-label'), /<img src=x/);
      const titleOnly = cardWith(source, { variant: 'tile', title: hostile }, FLEET);
      try {
        assert.equal(titleOnly.root.querySelector('img'), null);
        assert.equal(titleOnly.root.querySelector('.hat-l-name').textContent, hostile);
      } finally { titleOnly.dom.window.close(); }
    } finally { dom.window.close(); }
  });

  test(`${source}: tapping a small card opens the full card in a dialog and Esc closes it`, () => {
    const { dom, card, root } = cardWith(source, { type: 'custom:ha-device-health', variant: 'tile', appearance: 'pill', title: 'Devices', tabs: ['batteries', 'alerts'], area_id: 'garage', battery_warning: 25, hold_action: 'none' }, FLEET);
    try {
      root.querySelector('[data-hat-open]').click();
      const dialog = dom.window.document.querySelector('ha-tools-full-card-dialog-v1');
      assert.ok(dialog);
      assert.deepEqual(plain(dialog.card._raw), { type: 'custom:ha-device-health', title: 'Devices', tabs: ['batteries', 'alerts'], area_id: 'garage', battery_warning: 25, variant: 'full' });
      assert.ok(dialog.card.shadowRoot.querySelector('.tabs'), 'the dialog shows the full card');
      assert.equal(dialog.shadowRoot.querySelector('h2').textContent, 'Devices');
      // A second tap does not stack dialogs; hass updates reach the dialog card.
      root.querySelector('[data-hat-open]').click();
      assert.equal(dom.window.document.querySelectorAll('ha-tools-full-card-dialog-v1').length, 1);
      const next = { ...card._hass, language: 'pl' };
      card.hass = next;
      assert.equal(dialog.card._hass, next);
      dialog.shadowRoot.querySelector('dialog').dispatchEvent(new dom.window.Event('cancel', { cancelable: true }));
      assert.equal(dom.window.document.querySelector('ha-tools-full-card-dialog-v1'), null);
    } finally { dom.window.close(); }
  });

  test(`${source}: the editor saves minimal YAML and clearing the size restores the earlier layout`, () => {
    const dom = load(source);
    try {
      const editor = dom.window.document.createElement('ha-device-health-editor');
      editor.hass = { language: 'en', areas: { garage: { area_id: 'garage', name: '<img src=x>' } } };
      const events = [];
      editor.addEventListener('config-changed', event => events.push(plain(event.detail.config)));
      dom.window.document.body.append(editor);
      const change = patch => {
        const form = editor.shadowRoot.querySelector('ha-form');
        form.dispatchEvent(new dom.window.CustomEvent('value-changed', { detail: { value: { ...form.data, ...patch } } }));
        return events.at(-1);
      };
      editor.setConfig({ type: 'custom:ha-device-health' });
      const form = editor.shadowRoot.querySelector('ha-form');
      assert.equal(form.data.battery_warning, 30);
      assert.equal(form.data.tap_target, 'full');
      assert.deepEqual(change({}), { type: 'custom:ha-device-health' }, 'untouched defaults are not written');
      assert.deepEqual(change({ variant: 'button', appearance: 'pill', battery_warning: 25 }), { type: 'custom:ha-device-health', variant: 'button', appearance: 'pill', battery_warning: 25 });
      assert.deepEqual(change({ battery_warning: 30, appearance: 'card' }), { type: 'custom:ha-device-health', variant: 'button' });
      assert.deepEqual(change({ battery_warning: undefined }), { type: 'custom:ha-device-health', variant: 'button' });
      // Legacy compact: choosing a size keeps compact: true, clearing it brings compact back.
      editor.setConfig({ type: 'custom:ha-device-health', compact: true, title: 'Mine' });
      const tile = change({ variant: 'tile' });
      assert.deepEqual(tile, { type: 'custom:ha-device-health', compact: true, title: 'Mine', variant: 'tile' });
      const cleared = change({ variant: undefined });
      assert.deepEqual(cleared, { type: 'custom:ha-device-health', compact: true, title: 'Mine' });
      const card = dom.window.document.createElement('ha-device-health');
      card.setConfig(cleared);
      assert.equal(plain(card.getGridOptions()).rows, 'auto');
      // An area and the 5.3 "no area" value are both offered; area names are data, not markup.
      const fields = new Map();
      const walk = items => items.forEach(item => item.schema ? walk(item.schema) : fields.set(item.name, item));
      walk(editor.shadowRoot.querySelector('ha-form').schema);
      assert.deepEqual(plain(fields.get('area_id').selector.select.options.map(option => option.value)), ['__none__', 'garage']);
      assert.equal(editor.shadowRoot.querySelector('img'), null);
      assert.deepEqual(change({ area_id: 'garage' }).area_id, 'garage');
      assert.equal(Object.hasOwn(change({ area_id: undefined }), 'area_id'), false);
      assert.ok(fields.get('battery_warning').selector.number);
      assert.match(editor.shadowRoot.querySelector('ha-form').computeHelper({ name: 'battery_warning' }), /integration options/);
    } finally { dom.window.close(); }
  });

  test(`${source}: loading the bundle twice registers one card and one picker entry`, () => {
    const dom = load(source);
    try {
      dom.window.eval(readFileSync(source, 'utf8'));
      assert.equal(dom.window.customCards.filter(card => card.type === 'ha-device-health').length, 1);
      assert.ok(dom.window.customElements.get('ha-device-health-editor'));
    } finally { dom.window.close(); }
  });
}

// Existing YAML without `variant` must render the 5.3 full card byte for byte.
let previous = null;
try { previous = execFileSync('git', ['show', '09a1695:ha-device-health.js'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { /* Shallow CI checkout: compared locally. */ }
test('no variant renders the same full card markup as 5.3.0', { skip: !previous }, () => {
  const render = (code, config) => {
    const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
    dom.window.eval(code);
    const card = dom.window.document.createElement('ha-device-health');
    card.setConfig(config);
    dom.window.document.body.append(card);
    card._hass = { language: 'en', config: { time_zone: 'UTC', components: [] }, states: { 'sensor.qa_battery': { entity_id: 'sensor.qa_battery', state: '40', attributes: { device_class: 'battery', unit_of_measurement: '%' } } }, user: { id: 'u', is_admin: false }, areas: {} };
    card._registryStatus = 'ready';
    card._render();
    const html = card.shadowRoot.innerHTML;
    dom.window.close();
    return html;
  };
  for (const config of [{ type: 'custom:ha-device-health' }, { type: 'custom:ha-device-health', title: 'Stan', tabs: ['batteries', 'alerts'], default_tab: 'alerts', show_help: false, show_support: false, battery_warning: 35 }, { variant: 'full' }]) {
    assert.equal(render(readFileSync(SOURCES[0], 'utf8'), config), render(previous, config), JSON.stringify(config));
  }
});
