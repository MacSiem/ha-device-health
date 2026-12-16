'use strict';
// 5.4.3: one low battery threshold. With the integration the card (full card,
// its small sizes and the editor preview) counts with the integration's option
// and the same rules as the entities; on its own it uses the same default.
// tests/test_device_health_model.py checks the integration model against the
// same fixture and totals.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const SOURCES = ['ha-device-health.js', 'custom_components/ha_device_health/www/ha-device-health.js'];
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const fixture = JSON.parse(read('tests/fixtures/problem_counts.json'));
const flush = async (turns = 10) => { for (let i = 0; i < turns; i += 1) await new Promise(resolve => setTimeout(resolve, 0)); };
const ALL = { diagnostics: { visible: true, read: true }, history: { visible: true, read: true }, actions: { visible: true, read: true, execute: true } };

function setup({ source = SOURCES[0], threshold, integration = true, config = {} } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/lovelace/0' });
  dom.window.Element.prototype.checkVisibility = () => true;
  dom.window.eval(read(source));
  const access = { status: 'active', revision: 1, can_manage: true, totals: true, features: ALL, entry_id: 'e1', ...(threshold === undefined ? {} : { battery_threshold: threshold }) };
  const states = Object.fromEntries(Object.entries(fixture.states).map(([entity_id, value]) => [entity_id, { entity_id, ...value }]));
  const hass = { language: 'en', themes: { darkMode: false }, areas: {}, entities: {}, panels: {}, states,
    config: { time_zone: 'UTC', components: integration ? ['ha_device_health'] : [], version: '2026.12.2' },
    connection: { connected: true, subscribeMessage: async () => () => {}, subscribeEvents: async () => () => {} },
    user: { id: 'admin', is_admin: true, is_active: true, group_ids: [] },
    callService: async () => {}, callApi: async () => ({}),
    callWS: async ({ type }) => type === 'ha_device_health/access' ? (integration ? { ...access } : { status: 'absent' })
      : type === 'config/entity_registry/list' ? fixture.entities : type === 'config/device_registry/list' ? fixture.devices : [] };
  const card = dom.window.document.createElement('ha-device-health');
  card.setConfig({ type: 'custom:ha-device-health', ...config });
  dom.window.document.body.append(card);
  card.hass = hass;
  return { dom, card, access, hass, q: s => card.shadowRoot.querySelector(s) };
}

const totals = card => { const model = card._smallModel(); return { offline: model.offline, low_battery: model.low, problem_devices: model.problems }; };
const attention = (x) => { x.card.setActiveTab('batteries'); return Number(x.q('.stats').textContent.match(/(\d+) devices? needs? attention/)[1]); };

for (const source of SOURCES) {
  for (const threshold of Object.keys(fixture.expected)) {
    test(`${source}: with the integration at ${threshold} % the card, its sizes and the panel count like the entities`, async () => {
      const expected = fixture.expected[threshold];
      const x = setup({ source, threshold: Number(threshold), config: { battery_warning: 50 } });
      try {
        await flush();
        assert.equal(x.card._lowBattery(), Number(threshold), 'the integration threshold wins over the card YAML');
        assert.deepEqual(totals(x.card), expected);
        assert.equal(attention(x), expected.low_battery, 'Batteries tab: devices that need attention');
        const lowAlerts = new Set(x.card._alerts.filter(alert => alert.type.startsWith('battery_')).map(alert => alert.id));
        assert.equal(lowAlerts.size, expected.low_battery, 'one battery alert per low device or unlinked sensor');
      } finally { x.dom.window.close(); }
    });
  }

  test(`${source}: the editor preview and the small sizes show the integration's problem count`, async () => {
    const x = setup({ source, threshold: 20, config: { variant: 'tile' } });
    try {
      await flush();
      assert.equal(x.q('.hat-l-value').textContent, `${fixture.expected['20'].problem_devices} problems`);
      assert.equal(x.q('.hat-l-secondary').textContent, '2 offline · 3 low batteries');
    } finally { x.dom.window.close(); }
  });
}

test('a changed integration threshold is counted again without reloading', async () => {
  const x = setup({ threshold: 20 });
  try {
    await flush();
    assert.deepEqual(totals(x.card), fixture.expected['20']);
    x.access.battery_threshold = 30; await x.card._refreshAccess();
    assert.deepEqual(totals(x.card), fixture.expected['30']);
    assert.equal(x.card._alerts.filter(alert => alert.type.startsWith('battery_')).length, fixture.expected['30'].low_battery);
  } finally { x.dom.window.close(); }
});

test('the card on its own uses the integration default (const.py) and its own setting', async () => {
  const integrationDefault = Number(read('custom_components/ha_device_health/const.py').match(/DEFAULT_BATTERY_THRESHOLD = (\d+)/)[1]);
  let x = setup({ integration: false });
  try {
    await flush();
    assert.equal(x.card._lowBattery(), integrationDefault);
    assert.deepEqual(totals(x.card), fixture.expected[String(integrationDefault)]);
  } finally { x.dom.window.close(); }
  x = setup({ integration: false, config: { battery_warning: 30 } });
  try {
    await flush();
    assert.deepEqual(totals(x.card), fixture.expected['30']);
  } finally { x.dom.window.close(); }
});

test('critical never exceeds the low battery threshold', async () => {
  const x = setup({ threshold: 5, config: { battery_critical: 10 } });
  try {
    await flush();
    assert.equal(x.card._criticalBattery(), 5);
    assert.equal(x.card._alerts.filter(alert => alert.type.startsWith('battery_')).length, 1, 'only the 5 % battery');
  } finally { x.dom.window.close(); }
});
