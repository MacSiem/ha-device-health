'use strict';
// 5.4.3: notification settings in the Alerts tab (administrators), greyed
// administrator controls with the reason for household members, one request per
// tap, Undo for a hidden alert and unknown values that say why.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const SOURCES = ['ha-device-health.js', 'custom_components/ha_device_health/www/ha-device-health.js'];
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const flush = async (turns = 10) => { for (let i = 0; i < turns; i += 1) await new Promise(resolve => setTimeout(resolve, 0)); };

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
const ALL = { diagnostics: { visible: true, read: true }, history: { visible: true, read: true }, actions: { visible: true, read: true, execute: true } };

function setup({ admin = true, language = 'en', reply = {}, hold = null, components = ['ha_device_health'], source = SOURCES[0] } = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/lovelace/0' });
  dom.window.Element.prototype.checkVisibility = () => true;
  dom.window.eval(read(source));
  const calls = [];
  const access = { status: 'active', revision: 1, can_manage: admin, totals: true, features: ALL, ...(admin ? { entry_id: 'e1' } : {}) };
  const connection = { connected: true, subscribeMessage: async () => () => {}, subscribeEvents: async () => () => {} };
  const hass = { language, themes: { darkMode: false }, areas: {}, entities: {}, panels: {}, states: STATES,
    config: { time_zone: 'UTC', components, version: '2026.12.0' }, connection,
    user: { id: admin ? 'admin' : 'member', is_admin: admin, is_active: true, group_ids: [] },
    callService: async () => {}, callApi: async () => ({}),
    callWS: async message => {
      calls.push(message);
      if (message.type === 'ha_device_health/access') return access;
      if (message.type === 'config/entity_registry/list') return ENTITIES;
      if (message.type === 'config/device_registry/list') return DEVICES;
      if (hold && message.type === hold.type) await hold.promise;
      if (message.type in reply) return typeof reply[message.type] === 'function' ? reply[message.type](message) : reply[message.type];
      return [];
    } };
  const card = dom.window.document.createElement('ha-device-health');
  card.setConfig({ type: 'custom:ha-device-health' });
  dom.window.document.body.append(card);
  card.hass = hass;
  const q = selector => card.shadowRoot.querySelector(selector);
  const of = type => calls.filter(message => message.type === type);
  return { dom, card, hass, calls, q, of, done: () => dom.window.close() };
}

async function alerts(x) {
  await flush();
  x.q('.tab-btn[data-tab="alerts"]').click();
  await flush();
}

const SETTINGS = { settings: { events: { offline: true, low_battery: true }, persistent: true, notify_services: ['mobile_app_old'] },
  notify_services: ['mobile_app_phone'] };

for (const source of SOURCES) {
  test(`${source}: an administrator opens, changes, saves and tests notifications, one request per tap`, async () => {
    let release;
    const hold = { type: 'ha_device_health/notifications/set', promise: new Promise(resolve => { release = resolve; }) };
    const x = setup({ source, hold, reply: {
      'ha_device_health/notifications/get': SETTINGS,
      'ha_device_health/notifications/set': message => ({ settings: message.settings }),
      'ha_device_health/notifications/test': { delivered: ['persistent_notification', 'notify.mobile_app_phone'], skipped: ['notify.mobile_app_old'], failed: [] },
    } });
    try {
      await alerts(x);
      const open = x.q('.dh-notify-open');
      assert.ok(open && !open.disabled);
      open.click(); open.click();
      await flush();
      assert.equal(x.of('ha_device_health/notifications/get').length, 1, 'double tap reads once');
      assert.equal(x.q('[data-notify-event="offline"]').checked, true);
      assert.equal(x.q('[data-notify-event="low_battery"]').checked, true);
      assert.equal(x.q('[data-notify-persistent]').checked, true);
      assert.match(x.q('[data-notify-service="mobile_app_old"]').parentElement.textContent, /not found, will be skipped/);
      assert.equal(x.q('[data-notify-service="mobile_app_phone"]').checked, false);
      const low = x.q('[data-notify-event="low_battery"]');
      low.checked = false; low.dispatchEvent(new x.dom.window.Event('change'));
      const phone = x.q('[data-notify-service="mobile_app_phone"]');
      phone.checked = true; phone.dispatchEvent(new x.dom.window.Event('change'));
      const save = x.q('.dh-notify-save');
      save.click(); save.click();
      await flush();
      assert.equal(x.q('.dh-notify-save').disabled, true, 'busy while saving');
      x.q('.dh-notify-save').click();
      release();
      await flush();
      const sets = x.of('ha_device_health/notifications/set');
      assert.equal(sets.length, 1, 'three taps send one save');
      assert.deepEqual(JSON.parse(JSON.stringify(sets[0].settings)), { events: { offline: true, low_battery: false }, persistent: true, notify_services: ['mobile_app_old', 'mobile_app_phone'] });
      assert.match(x.q('.dh-notify-status').textContent, /Saved\./);
      x.q('.dh-notify-test').click(); x.q('.dh-notify-test').click();
      await flush();
      assert.equal(x.of('ha_device_health/notifications/test').length, 1);
      // The test goes to the saved settings, so the settings shown are saved first.
      assert.equal(x.of('ha_device_health/notifications/set').length, 2, 'the test saves first');
      assert.ok(x.calls.indexOf(x.of('ha_device_health/notifications/set')[1]) < x.calls.indexOf(x.of('ha_device_health/notifications/test')[0]));
      assert.equal(x.q('.dh-notify-test').textContent, 'Save and send a test');
      assert.match(x.q('.dh-notify-note').textContent, /saves the settings above first/);
      assert.equal(x.q('.dh-notify-status').textContent, 'Saved. Sent: notification in Home Assistant, notify.mobile_app_phone. Skipped (service missing): notify.mobile_app_old.');
      x.q('.dh-notify-close').click();
      await flush();
      assert.equal(x.q('.dh-notify-save'), null);
    } finally { x.done(); }
  });
}

test('a failed read or save says so in words (Polish)', async () => {
  const x = setup({ language: 'pl', reply: { 'ha_device_health/notifications/get': () => { throw new Error('x'); } } });
  try {
    await alerts(x);
    assert.match(x.q('.dh-notify').textContent, /Powiadomienia o problemach/);
    x.q('.dh-notify-open').click();
    await flush();
    assert.match(x.q('.dh-notify-status').textContent, /Nie udało się odczytać ustawień powiadomień/);
  } finally { x.done(); }
});

test('a household member sees the administrator controls greyed with the reason and sends no request', async () => {
  for (const language of ['en', 'pl']) {
    const x = setup({ admin: false, language });
    try {
      await alerts(x);
      const open = x.q('.dh-notify-open');
      assert.equal(open.disabled, true);
      const reason = x.card.shadowRoot.getElementById(open.getAttribute('aria-describedby'));
      assert.match(reason.textContent, language === 'pl' ? /Tylko administrator może zmieniać powiadomienia/ : /Only an administrator can change notifications/);
      const locked = x.q('.background-alerts-locked');
      assert.equal(locked.disabled, true);
      assert.equal(x.q('.background-alerts-generate'), null);
      assert.match(x.card.shadowRoot.getElementById(locked.getAttribute('aria-describedby')).textContent, /administrator/);
      open.click(); locked.click();
      await flush();
      assert.deepEqual(x.calls.filter(message => /notifications|policy|lovelace|automation/.test(message.type)), []);
    } finally { x.done(); }
  }
});

test('without the integration an administrator learns that notifications need it', async () => {
  const x = setup({ components: [] });
  try {
    await alerts(x);
    assert.match(x.q('.dh-notify').textContent, /need the Device Health integration/);
    assert.equal(x.q('.dh-notify-open'), null);
  } finally { x.done(); }
});

test('Feature access: a double tap on Save sends one request', async () => {
  let release;
  const x = setup({ reply: { 'ha_device_health/policy/get': { policy: { schema: 1, features: {} }, revision: 1 } },
    hold: { type: 'ha_device_health/policy/set', promise: new Promise(resolve => { release = resolve; }) } });
  try {
    await flush();
    x.q('.access-manage').click(); x.q('.access-manage').click();
    await flush();
    assert.equal(x.of('ha_device_health/policy/get').length, 1);
    x.q('.access-save').click(); x.q('.access-save').click();
    release();
    await flush();
    assert.equal(x.of('ha_device_health/policy/set').length, 1);
  } finally { x.done(); }
});

test('a hidden alert comes back with Undo', async () => {
  const x = setup();
  try {
    await alerts(x);
    const before = x.card.shadowRoot.querySelectorAll('.alert-dismiss').length;
    assert.ok(before > 0);
    x.q('.alert-dismiss').click();
    await flush();
    assert.equal(x.card.shadowRoot.querySelectorAll('.alert-dismiss').length, before - 1);
    x.q('.alert-undo').click();
    await flush();
    assert.equal(x.card.shadowRoot.querySelectorAll('.alert-dismiss').length, before);
    assert.equal(x.q('.alert-undo'), null);
  } finally { x.done(); }
});

test('unknown values in the small sizes and the availability say why', async () => {
  const unknown = id => ({ entity_id: id, state: 'unknown', attributes: {} });
  for (const [language, states, value, secondary] of [
    ['en', {}, 'No diagnostics access', 'Ask an administrator for access'],
    ['pl', {}, 'Brak dostępu do diagnostyki', 'Poproś administratora o dostęp'],
    ['pl', { 'sensor.device_health_offline': { entity_id: 'sensor.device_health_offline', state: '0', attributes: {} },
      'sensor.device_health_low_battery': unknown('sensor.device_health_low_battery'),
      'binary_sensor.device_health_problem': unknown('binary_sensor.device_health_problem') }, 'Stan nieznany', 'Brak czujników baterii w %'],
    ['en', { 'sensor.device_health_offline': unknown('sensor.device_health_offline'),
      'sensor.device_health_low_battery': { entity_id: 'sensor.device_health_low_battery', state: '0', attributes: {} },
      'binary_sensor.device_health_problem': unknown('binary_sensor.device_health_problem') }, 'State unknown', 'No connection sensors'],
  ]) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
    try {
      dom.window.eval(read(SOURCES[0]));
      const card = dom.window.document.createElement('ha-device-health');
      card.setConfig({ type: 'custom:ha-device-health', variant: 'tile' });
      dom.window.document.body.append(card);
      card.hass = { language, states, entities: {}, user: { id: 'member', is_admin: false },
        config: { components: ['ha_device_health'], version: '2026.12.0' },
        connection: { connected: true, subscribeMessage: async () => () => {}, subscribeEvents: async () => () => {} },
        async callWS(message) {
          if (message.type === 'ha_device_health/access') return { status: 'active', revision: 0, can_manage: false, totals: true,
            features: { diagnostics: { visible: false, read: false }, history: { visible: false, read: false }, actions: { visible: false, read: false, execute: false } } };
          throw new Error('unexpected ' + message.type);
        } };
      await flush();
      card.hass = { ...card._hass };
      assert.equal(card.shadowRoot.querySelector('.hat-l-value').textContent, value);
      assert.equal(card.shadowRoot.querySelector('.hat-l-secondary').textContent, secondary);
    } finally { dom.window.close(); }
  }
  const code = read(SOURCES[0]);
  assert.match(code, /Device Health is not running: check Devices & services/);
  assert.match(code, /Device Health nie działa: sprawdź Urządzenia oraz usługi/);
  assert.ok(!code.includes(": 'N/A'"), 'availability no longer shows N/A');
  assert.match(code, /no device reports its connection yet/);
  assert.match(code, /żadne urządzenie nie zgłasza jeszcze stanu połączenia/);
});
