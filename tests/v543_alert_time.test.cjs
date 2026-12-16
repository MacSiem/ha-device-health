'use strict';
// 5.4.3 QA on HA 2026.12.2: alert times come from Home Assistant, not from the
// browser clock; they are short (no "GMT+1", only the time for today) and long
// battery names can be read in full at 360 px.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const SOURCES = ['ha-device-health.js', 'custom_components/ha_device_health/www/ha-device-health.js'];
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const flush = async (turns = 10) => { for (let i = 0; i < turns; i += 1) await new Promise(resolve => setTimeout(resolve, 0)); };

// HA says 15:50:30 in Warsaw (14:50:30Z) for the battery; its latest update
// (HA's current time) is 15:55:00. The phone clock runs 180 minutes ahead.
const HA_TIME = '2026-12-16T14:50:30.000Z';
const HA_NOW = '2026-12-16T14:55:00.000Z';
const OFFLINE_75 = '2026-12-16T13:40:00.000Z'; // 75 min before HA_NOW
const OFFLINE_35 = '2026-12-16T14:20:00.000Z'; // 35 min before HA_NOW
const SKEW = 180 * 60000;
const LONG = 'HTK Door sensor battery in the upstairs guest bathroom';
const DEVICES = [{ id: 'door', name: LONG }, { id: 'gate', name: 'Gate' }];
const ENTITIES = [{ entity_id: 'sensor.door_battery', device_id: 'door' }, { entity_id: 'binary_sensor.gate_link', device_id: 'gate' }];
const st = (entity_id, state, attributes, changed = HA_TIME) => ({ entity_id, state, attributes, last_changed: changed, last_updated: changed });

const baseStates = (offlineSince = OFFLINE_75) => ({
  'sensor.door_battery': st('sensor.door_battery', '5', { device_class: 'battery', unit_of_measurement: '%', friendly_name: LONG }),
  'binary_sensor.gate_link': st('binary_sensor.gate_link', 'off', { device_class: 'connectivity' }, offlineSince),
  'sun.sun': st('sun.sun', 'below_horizon', {}, HA_NOW),
});

function setup({ source, language = 'pl', locale = {}, states, skew = SKEW } = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/lovelace/0' });
  dom.window.Element.prototype.checkVisibility = () => true;
  // Both Date.now() and new Date() report the phone clock: HA_NOW + skew, then
  // real time passing; __advance(ms) moves it on (time passing without updates).
  dom.window.eval(`(() => { const Real = Date, start = Real.now(), base = ${Date.parse(HA_NOW) + skew}; let extra = 0;
    const now = () => base + (Real.now() - start) + extra;
    class Phone extends Real { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } }
    globalThis.__advance = ms => { extra += ms; }; globalThis.Date = Phone; })();`);
  dom.window.eval(read(source));
  const hass = { language, locale: { language, time_zone: 'server', ...locale }, themes: { darkMode: false }, areas: {}, entities: {}, panels: {},
    states: states || baseStates(),
    config: { time_zone: 'Europe/Warsaw', components: [], version: '2026.12.2' },
    connection: { connected: true, subscribeMessage: async () => () => {}, subscribeEvents: async () => () => {} },
    user: { id: 'admin', is_admin: true, is_active: true, group_ids: [] },
    callService: async () => {}, callApi: async () => ({}),
    callWS: async ({ type }) => type === 'config/entity_registry/list' ? ENTITIES : type === 'config/device_registry/list' ? DEVICES : [] };
  const card = dom.window.document.createElement('ha-device-health');
  card.setConfig({ type: 'custom:ha-device-health' });
  dom.window.document.body.append(card);
  card.hass = hass;
  return { dom, card, hass, q: s => card.shadowRoot.querySelector(s), qa: s => [...card.shadowRoot.querySelectorAll(s)] };
}

for (const source of SOURCES) {
  test(`${source}: alert and history times are Home Assistant's last_changed, not the skewed browser clock`, async () => {
    const x = setup({ source });
    try {
      await flush();
      assert.ok(Math.abs(x.dom.window.Date.now() - Date.parse(HA_NOW) - SKEW) < 5000, 'the browser clock is mocked 180 min ahead');
      const byType = Object.fromEntries(x.card._alerts.map(alert => [alert.type, alert]));
      assert.equal(byType.battery_critical.timestamp, HA_TIME);
      assert.equal(byType.offline.timestamp, OFFLINE_75);
      assert.equal(x.card._alertHistory.length, 2);
      x.q('.tab-btn[data-tab="alerts"]').click(); await flush();
      const shown = [...x.qa('.alert-time'), ...x.qa('.alert-history-time')].map(node => node.textContent.trim()).sort();
      assert.deepEqual(shown, ['14:40:00', '14:40:00', '15:50:30', '15:50:30'], 'today: the HA time only, without date or offset');
      for (const text of shown) assert.doesNotMatch(text, /GMT|UTC|1[78]:/);
      assert.ok(x.qa('.alert-time time').some(node => node.getAttribute('datetime') === HA_TIME));
    } finally { x.dom.window.close(); }
  });
}

test('without a timestamp on the entity the alert uses the latest Home Assistant update, not the browser clock', async () => {
  const states = {
    'sensor.door_battery': { entity_id: 'sensor.door_battery', state: '5', attributes: { device_class: 'battery', unit_of_measurement: '%' } },
    'sensor.other': st('sensor.other', '1', {}, HA_TIME),
  };
  const x = setup({ source: SOURCES[0], states });
  try {
    await flush();
    // The current HA time: its latest update plus the moments since it arrived.
    const at = Date.parse(x.card._alerts.find(alert => alert.type === 'battery_critical').timestamp);
    assert.ok(at >= Date.parse(HA_TIME) && at - Date.parse(HA_TIME) < 5000, new Date(at).toISOString());
  } finally { x.dom.window.close(); }
});

test('weak signal alerts take the time of the signal reading', async () => {
  const x = setup({ source: SOURCES[0] });
  try {
    await flush();
    x.card._deviceRegistry.set('gate', { id: 'gate', name: 'Gate', connections: [['zigbee', 'x']] });
    x.card._entityRegistry.set('sensor.gate_rssi', { device_id: 'gate' });
    x.card.hass = { ...x.hass, states: { ...x.hass.states, 'sensor.gate_rssi': st('sensor.gate_rssi', '-92', {}, '2026-12-16T13:00:00.000Z') } };
    x.card._generateAlerts();
    const weak = x.card._alerts.find(alert => alert.type === 'signal_weak');
    assert.equal(weak.timestamp, '2026-12-16T13:00:00.000Z');
  } finally { x.dom.window.close(); }
});

for (const [label, skew] of [['ahead', SKEW], ['behind', -SKEW]]) {
  test(`offline is counted in HA time with the phone clock 180 min ${label}`, async () => {
    // 35 min offline in HA time: no alert, whatever the phone clock says.
    let x = setup({ source: SOURCES[0], skew, states: baseStates(OFFLINE_35) });
    try {
      await flush();
      assert.equal(x.card._alerts.some(alert => alert.type === 'offline'), false, 'not before 60 min of HA time');
      assert.match(x.card._calculateUptime(OFFLINE_35), /^35 /);
    } finally { x.dom.window.close(); }
    // 75 min offline in HA time: the alert is there, not delayed.
    x = setup({ source: SOURCES[0], skew, states: baseStates(OFFLINE_75) });
    try {
      await flush();
      assert.equal(x.card._alerts.some(alert => alert.type === 'offline'), true, 'at 75 min of HA time');
      assert.match(x.card._calculateUptime(OFFLINE_75), /^1 /);
    } finally { x.dom.window.close(); }
  });
}

test('a quiet system with no update for 2 h still reports a device offline', async () => {
  const x = setup({ source: SOURCES[0], states: baseStates(OFFLINE_35) });
  try {
    await flush();
    assert.equal(x.card._alerts.some(alert => alert.type === 'offline'), false);
    x.dom.window.__advance(2 * 3600000); // two hours pass, Home Assistant sends nothing
    x.card._generateAlerts();
    const offline = x.card._alerts.find(alert => alert.type === 'offline');
    assert.ok(offline, 'offline after 2 h without updates');
    assert.equal(offline.timestamp, OFFLINE_35);
    assert.match(x.card._calculateUptime(OFFLINE_35), /^2 /);
  } finally { x.dom.window.close(); }
});

test('the recorder history window ends at the current HA time, not the phone clock', async () => {
  const x = setup({ source: SOURCES[0] });
  try {
    await flush();
    assert.ok(Math.abs(x.card._haClock() - Date.parse(HA_NOW)) < 5000, String(new Date(x.card._haClock())));
  } finally { x.dom.window.close(); }
});

test('an older alert shows date and time in the HA language without GMT, in Polish and English', async () => {
  const older = '2026-10-03T00:00:00Z';
  for (const [language, locale, date, clock] of [
    ['pl', {}, /^3\.10\.2026, 02:00:00$/, null],
    ['en', { time_format: '24' }, /^10\/3\/2026, 02:00:00$/, null],
    ['en', { time_format: '12' }, /^10\/3\/2026, 2:00:00\sAM$/, null],
  ]) {
    const x = setup({ source: SOURCES[0], language, locale });
    try {
      await flush();
      const text = x.card._alertTime(older);
      assert.match(text, date, `${language} ${JSON.stringify(locale)}: ${text}`);
      assert.doesNotMatch(text, /GMT|UTC/);
      assert.equal(x.card._alertTime(HA_TIME).includes('2026'), false, 'today stays time only');
      assert.equal(x.card._alertTime('not a time'), '—');
    } finally { x.dom.window.close(); }
  }
});

test('the user time zone setting applies to alert times', async () => {
  const x = setup({ source: SOURCES[0], locale: { time_zone: 'server' } });
  try {
    await flush();
    x.hass.config.time_zone = 'America/New_York';
    assert.equal(x.card._alertTime(HA_TIME), '09:50:30');
  } finally { x.dom.window.close(); }
});

for (const source of SOURCES) {
  test(`${source}: a long battery name wraps to two lines and keeps the full name in its title`, async () => {
    const x = setup({ source });
    try {
      await flush();
      x.q('.tab-btn[data-tab="batteries"]').click(); await flush();
      const name = x.q('.battery-name');
      assert.equal(name.getAttribute('title'), name.textContent);
      assert.equal(name.textContent, LONG);
      const css = [...x.card.shadowRoot.querySelectorAll('style')].map(style => style.textContent).join('\n');
      const rule = css.match(/\.battery-name\s*\{([^}]*)\}/)[1];
      assert.match(rule, /-webkit-line-clamp:\s*2/);
      assert.match(rule, /overflow-wrap:\s*anywhere/);
      assert.doesNotMatch(rule, /nowrap/);
    } finally { x.dom.window.close(); }
  });
}

// Like Home Assistant: no leading zero on a 12-hour clock, two digits on 24 hours.
for (const [language, locale, expected] of [['en', { time_format: '12' }, /^5:22:30\sPM$/], ['en', { time_format: 'language' }, /^5:22:30\sPM$/], ['pl', { time_format: '24' }, /^17:01:05$/], ['pl', { time_format: 'language' }, /^09:05:00$/]]) {
  test(`the hour is shown like Home Assistant (${language} ${locale.time_format})`, async () => {
    const x = setup({ source: SOURCES[0], language, locale, skew: 0 });
    try {
      await flush();
      const at = language === 'pl' && locale.time_format === 'language' ? '2026-12-16T08:05:00.000Z' : language === 'pl' ? '2026-12-16T16:01:05.000Z' : '2026-12-16T16:22:30.000Z';
      assert.match(x.card._alertTime(at), expected);
      // Devices tab and Recorder history use the same function.
      assert.equal(x.card._historyDate(Date.parse(at)), x.card._alertTime(at));
      x.card._getDevices = () => [{ id: 'd', name: 'D', type: 'm', status: 'online', lastSeen: at, uptime: '—' }];
      x.card._activeTab = 'devices'; x.card._render();
      assert.ok(x.q('.device-table tbody').textContent.includes(x.card._alertTime(at)));
    } finally { x.dom.window.close(); }
  });
}
