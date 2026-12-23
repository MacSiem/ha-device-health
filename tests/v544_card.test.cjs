'use strict';
// 5.4.4: history states in the user's words, generated automation notifications
// in the server's language, and the layout 1.0.4 small card without a title.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const SOURCES = ['ha-device-health.js', 'custom_components/ha_device_health/www/ha-device-health.js'];
const AT = Date.parse('2026-10-03T08:15:00Z');

function make(source, { language = 'en', serverLanguage = language, states = {}, formatEntityState, config = {} } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.eval(readFileSync(join(__dirname, '..', source), 'utf8'));
  const card = dom.window.document.createElement('ha-device-health');
  card.setConfig(config);
  dom.window.document.body.append(card);
  card._hass = { language, config: { language: serverLanguage, time_zone: 'UTC', components: [] }, states, user: { id: 'u', is_admin: true }, areas: {}, formatEntityState };
  card._lang = language;
  card._registryStatus = 'ready';
  return { dom, card };
}
const row = (state, entityId = 'binary_sensor.gone', kind = 'reported_available') => ({ time: AT, entityId, kind, state, value: null, unit: '' });
const word = (card, value) => card._historyRowText(value).split(' · ').at(-1);
const LINK = { 'binary_sensor.link': { entity_id: 'binary_sensor.link', state: 'on', attributes: { device_class: 'connectivity' } } };

for (const source of SOURCES) {
  test(`${source}: history states use Home Assistant's formatting`, () => {
    const calls = [];
    const { dom, card } = make(source, { language: 'de', states: LINK, formatEntityState: (stateObj, state) => { calls.push([stateObj.entity_id, state]); return state === 'off' ? 'Getrennt' : state; } });
    try {
      assert.equal(word(card, row('off', 'binary_sensor.link', 'connection')), 'Getrennt');
      assert.deepEqual(calls, [['binary_sensor.link', 'off']]);
    } finally { dom.window.close(); }
  });

  test(`${source}: without Home Assistant's formatting history uses our en/pl words; unknown values stay`, () => {
    for (const [language, expected] of [
      ['pl', ['włączone', 'wyłączone', 'połączono', 'rozłączono', 'w domu', 'poza domem', 'niedostępne', 'nieznany', 'washing']],
      ['en', ['on', 'off', 'connected', 'disconnected', 'home', 'away', 'unavailable', 'unknown', 'washing']],
    ]) {
      const { dom, card } = make(source, { language, states: LINK, formatEntityState: () => { throw new Error('not ready'); } });
      try {
        assert.deepEqual([
          row('on'), row('off'), row('on', 'binary_sensor.link'), row('off', 'binary_sensor.gone', 'connection'),
          row('home', 'device_tracker.gone'), row('not_home', 'device_tracker.gone'), row('unavailable'), row('unknown'), row('washing'),
        ].map(item => word(card, item)), expected, language);
        assert.equal(word(card, row('constructor')), 'constructor');
      } finally { dom.window.close(); }
    }
  });

  test(`${source}: the Polish episode label has no raw state words`, () => {
    const { dom, card } = make(source, { language: 'pl' });
    try { assert.doesNotMatch(card._ht('entity_availability'), /unknown|unavailable/); } finally { dom.window.close(); }
  });

  test(`${source}: generated automations notify in the server's language and keep their names`, () => {
    for (const [serverLanguage, words] of [['pl', [/niska bateria/, /20% lub mniej/, /urządzenie niedostępne/, /niedostępne od 60 min/]], ['en', [/battery alert/, /at or below 20%/, /offline alert/, /unavailable for 60 minutes/]]]) {
      const { dom, card } = make(source, { language: serverLanguage === 'pl' ? 'en' : 'pl', serverLanguage });
      try {
        const [battery, offline] = card._buildBackgroundAutomationPayloads().automations.map(item => item.payload);
        [battery.action[0].data.title, battery.action[0].data.message, offline.action[0].data.title, offline.action[0].data.message]
          .forEach((text, index) => assert.match(text, words[index], serverLanguage));
        assert.deepEqual([battery.alias, offline.alias], ['HA Device Health Battery Alert', 'HA Device Health Offline Alert']);
      } finally { dom.window.close(); }
    }
  });

  test(`${source}: a small card without a title is named and tinted by layout 1.0.4 only`, () => {
    const states = { 'sensor.device_health_problem_devices': { state: '2', attributes: {} }, 'sensor.device_health_offline': { state: '1', attributes: {} }, 'sensor.device_health_low_battery': { state: '1', attributes: {} } };
    for (const variant of ['button', 'tile', 'compact']) {
      const { dom, card } = make(source, { language: 'pl', states, config: { variant } });
      try {
        card._registryStatus = 'loading'; // The published totals drive the card.
        card._render();
        const root = card.shadowRoot, name = root.querySelector('.hat-l-name');
        assert.equal(name.textContent, 'Stan urządzeń');
        assert.equal(name.getAttribute('title'), 'Stan urządzeń');
        assert.equal(root.querySelector('.hat-l').dataset.state, 'error');
        const css = root.querySelector('style').textContent;
        assert.match(css, /--hat-l-tint/);
        assert.doesNotMatch(css, /var\(--hat-l-state\) 22%/);
      } finally { dom.window.close(); }
    }
  });
}
