'use strict';
// Render of cards configured without `variant` (the full card used before card
// sizes), used to prove a release leaves them unchanged.
// `node tests/helpers/no_variant_render.cjs <card.js> <out.json>` writes the
// golden file from a given card source (for 5.4.0 the released card of v5.4.0).
// The clock is stopped and the time zone pinned before any date is formatted,
// so relative times ("last seen") and dates render the same on every machine.
process.env.TZ = 'Europe/Warsaw';
const { readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const NOW = Date.parse('2026-12-01T10:00:00.000Z');
// 5.4.0 reads the v2 key; 5.4.1 reads v3 (new notice) and, without the
// integration (these scenarios), the card-only key. Dismiss all: the notices
// have their own tests (migration_notice.test.cjs).
const MIGRATION_DISMISSED = ['ha-device-health-migration-notice-v2-dismissed', 'ha-device-health-migration-notice-v3-dismissed', 'ha-device-health-card-only-notice-v1-dismissed'];

const at = minutesAgo => new Date(NOW - minutesAgo * 60000).toISOString();
const state = (id, value, attributes = {}, minutesAgo = 30) => ({ entity_id: id, state: value, attributes,
  last_changed: at(minutesAgo), last_updated: at(minutesAgo) });

// Four devices in two areas: one offline with a critical battery, one with a
// low battery, a Wi-Fi tracker and a Zigbee plug with a link quality.
const DEVICES = [
  { id: 'd1', name: 'Garage <b>sensor</b>', area_id: 'garage', manufacturer: 'Acme', model: 'G1' },
  { id: 'd2', name: 'Hall motion', area_id: 'hall', manufacturer: 'Acme', model: 'M2' },
  { id: 'd3', name: 'Phone', area_id: null, manufacturer: 'Phone Co', model: 'P' },
  { id: 'd4', name: 'Desk plug', area_id: 'hall', manufacturer: 'Plugs', model: 'Z', connections: [['zigbee', '00:11:22:33:44:55:66:77']] },
];
const ENTITIES = [
  { entity_id: 'binary_sensor.garage_link', device_id: 'd1', platform: 'demo' },
  { entity_id: 'sensor.garage_battery', device_id: 'd1', platform: 'demo' },
  { entity_id: 'binary_sensor.hall_motion', device_id: 'd2', platform: 'demo' },
  { entity_id: 'sensor.hall_motion_battery', device_id: 'd2', platform: 'demo' },
  { entity_id: 'device_tracker.phone', device_id: 'd3', platform: 'demo' },
  { entity_id: 'switch.desk_plug', device_id: 'd4', platform: 'zha' },
  { entity_id: 'sensor.desk_plug_linkquality', device_id: 'd4', platform: 'zha' },
];
const STATES = {
  'binary_sensor.garage_link': state('binary_sensor.garage_link', 'unavailable', { device_class: 'connectivity', friendly_name: 'Garage link' }, 240),
  'sensor.garage_battery': state('sensor.garage_battery', '5', { device_class: 'battery', unit_of_measurement: '%', friendly_name: 'Garage <b>battery</b>' }, 240),
  'binary_sensor.hall_motion': state('binary_sensor.hall_motion', 'off', { device_class: 'motion', friendly_name: 'Hall motion' }, 12),
  'sensor.hall_motion_battery': state('sensor.hall_motion_battery', '24', { device_class: 'battery', unit_of_measurement: '%', friendly_name: 'Hall motion battery' }, 90),
  'device_tracker.phone': state('device_tracker.phone', 'home', { source_type: 'router', ip: '192.168.1.20', friendly_name: 'Phone' }, 5),
  'switch.desk_plug': state('switch.desk_plug', 'on', { friendly_name: 'Desk plug' }, 3),
  'sensor.desk_plug_linkquality': state('sensor.desk_plug_linkquality', '120', { unit_of_measurement: 'lqi', friendly_name: 'Desk plug linkquality' }, 3),
  // 5.4.3 counts elapsed time in Home Assistant time (its latest update): the
  // unrelated light was updated at NOW, as 5.4.0's stopped browser clock.
  'light.unrelated': state('light.unrelated', 'on', { friendly_name: 'Unrelated light' }, 0),
};
const AREAS = { garage: { area_id: 'garage', name: 'Garage' }, hall: { area_id: 'hall', name: 'Hall' } };

function hassFor({ admin = true, language = 'en' } = {}) {
  return {
    language, locale: { language, number_format: 'language', time_format: '24', date_format: 'language', time_zone: 'local' },
    config: { time_zone: 'Europe/Warsaw', components: [], version: '2026.12.0' },
    user: admin ? { id: 'qa-admin', name: 'Admin', is_admin: true, is_owner: true, is_active: true, group_ids: [] }
      : { id: 'qa-household', name: 'Household', is_admin: false, is_owner: false, is_active: true, group_ids: [] },
    themes: { darkMode: false }, selectedTheme: null, areas: AREAS, entities: {}, devices: {}, panels: {},
    states: STATES,
  };
}

// Each scenario: [name, card config, hass options].
const SCENARIOS = [
  ['admin, English, Devices, own title with markup', { title: 'Health <b>', show_support: true }, {}],
  ['household, Polish, Batteries first', { default_tab: 'batteries' }, { admin: false, language: 'pl' }],
  ['admin, Polish, own title, no help, no support, Network first', { title: 'Urządzenia', show_help: false, show_support: false, default_tab: 'network' }, { language: 'pl' }],
  ['admin, English, Alerts first, area Hall', { default_tab: 'alerts', area_id: 'hall', show_support: false }, {}],
  ['admin, English, no header, two tabs', { show_header: false, tabs: ['devices', 'alerts'], show_support: false }, {}],
];

function renderNoVariant(source) {
  const out = [];
  for (const [name, config, options] of SCENARIOS) {
    const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
      beforeParse(window) {
        const RealDate = window.Date;
        class FixedDate extends RealDate {
          constructor(...args) { super(...(args.length ? args : [NOW])); }
          static now() { return NOW; }
        }
        window.Date = FixedDate;
        for (const key of MIGRATION_DISMISSED) window.localStorage.setItem(key, '1');
        window.localStorage.setItem('ha-intro-dismissed-ha-device-health', '');
      } });
    try {
      const w = dom.window;
      Object.defineProperty(w.navigator, 'language', { value: 'en-US', configurable: true });
      w.eval(source);
      const card = w.document.createElement('ha-device-health');
      // 5.4.3 lowered the default low battery threshold to the integration's 20 %;
      // the 5.4.0 default (30 %) is pinned so the render compares with 5.4.0.
      card.setConfig({ type: 'custom:ha-device-health', battery_warning: 30, ...config });
      w.document.body.append(card);
      card._entityRegistry = new Map(ENTITIES.map(entry => [entry.entity_id, entry]));
      card._deviceRegistry = new Map(DEVICES.map(entry => [entry.id, entry]));
      card._registryLoadedAt = NOW; card._registryStatus = 'ready';
      card.hass = hassFor(options);
      const version = (source.match(/ha-device-health v([0-9.]+)/) || [])[1];
      let html = card.shadowRoot.innerHTML;
      if (version) html = html.split(version).join('<version>');
      out.push({ name, grid: JSON.parse(JSON.stringify(card.getGridOptions())), size: card.getCardSize(), html });
    } finally { dom.window.close(); }
  }
  return out;
}

module.exports = { renderNoVariant, SCENARIOS };

if (require.main === module) {
  const rows = renderNoVariant(readFileSync(resolve(process.argv[2]), 'utf8'));
  writeFileSync(process.argv[3], JSON.stringify(rows, null, 1) + '\n');
  console.log(rows.map(row => [row.name, row.html.length]));
}
