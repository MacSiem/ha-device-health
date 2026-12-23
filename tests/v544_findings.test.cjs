'use strict';
// 5.4.4 server test: settings that did not reach the disk, the offline automation,
// a removed area, long names, focus and buttons during a request, removed cards.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(process.env.DH_CARD || join(__dirname, '..', 'ha-device-health.js'), 'utf8');
const flush = async () => { for (let i = 0; i < 12; i += 1) await new Promise(resolve => setTimeout(resolve, 0)); };
const AT = '2026-12-23T08:00:00.000Z';
const state = (id, value, attributes = {}) => [id, { entity_id: id, state: value, last_changed: AT, last_updated: AT, attributes }];
const allowed = { diagnostics: { visible: true, read: true }, history: { visible: true, read: true }, actions: { visible: true, read: true, execute: true } };
const plain = value => JSON.parse(JSON.stringify(value));
const LONG = 'CzujnikBezOdstępów'.repeat(6);
const DEVICES = [{ id: 'hub', name: LONG, area_id: 'cellar', connections: [['mac', 'aa:bb']] }, { id: 'sun', name: 'Sun', entry_type: 'service' }, { id: 'own', name: 'Device Health', entry_type: 'service' }];
const ENTITIES = [['binary_sensor.hub_link', 'hub', 'zha'], ['binary_sensor.hub_door', 'hub', 'zha'], ['sensor.hub_temperature', 'hub', 'zha'], ['sensor.hub_battery', 'hub', 'zha'], ['device_tracker.hub', 'hub', 'router'],
  ['sensor.sun_next_dawn', 'sun', 'sun'], ['binary_sensor.sun_solar_rising', 'sun', 'sun'], ['sensor.device_health_offline', 'own', 'ha_device_health'], ['binary_sensor.device_health_problem', 'own', 'ha_device_health']]
  .map(([entity_id, device_id, platform]) => ({ entity_id, device_id, platform }));
const STATES = Object.fromEntries([state('binary_sensor.hub_link', 'off', { device_class: 'connectivity' }), state('binary_sensor.hub_door', 'on'), state('sensor.hub_temperature', '20'),
  state('sensor.hub_battery', '5', { device_class: 'battery', unit_of_measurement: '%', friendly_name: LONG }), state('device_tracker.hub', 'not_home', { source_type: 'router' }), state('sensor.sun_next_dawn', AT),
  state('binary_sensor.sun_solar_rising', 'on'), state('sensor.device_health_offline', '1'), state('binary_sensor.device_health_problem', 'on'), state('sensor.template_without_device', '1')]);
const EXPECTED = ['device_tracker.hub', 'binary_sensor.hub_link', 'binary_sensor.hub_door', 'sensor.hub_temperature'];

async function setup({ language = 'en', admin = true, config = {}, states = STATES, answers = {}, api = async () => undefined, areas = { cellar: { area_id: 'cellar', name: 'Cellar' } } } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><input id="outside"></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-device-health');
  card.setConfig({ show_help: false, show_support: false, ...config });
  dom.window.document.body.append(card);
  const calls = [], reply = {
    'ha_device_health/access': { status: 'active', revision: 0, can_manage: admin, entry_id: 'e', features: allowed, battery_threshold: 20, totals: true },
    'config/entity_registry/list': ENTITIES, 'config/device_registry/list': DEVICES, 'config/auth/list': [],
    'ha_device_health/policy/get': { policy: { schema: 1, features: {} }, revision: 0 }, 'ha_device_health/policy/set': { revision: 1 },
    'ha_device_health/notifications/get': { settings: {}, notify_services: ['phone'] }, ...answers };
  const hass = { language, states, areas, entities: {}, user: { id: 'u', is_admin: admin }, config: { components: ['ha_device_health'], time_zone: 'UTC', version: '2026.12.2' },
    connection: { connected: true, addEventListener() {}, removeEventListener() {}, subscribeEvents: async () => () => {}, subscribeMessage: async () => () => {} },
    callApi: async (...args) => { calls.push(plain(args)); return api(...args); }, callService: async () => {},
    async callWS(message) {
      const value = typeof reply[message.type] === 'function' ? await reply[message.type](message) : reply[message.type];
      if (value instanceof Error) throw value;
      return value;
    } };
  card.hass = hass;
  await flush();
  const root = card.shadowRoot;
  return { dom, card, hass, calls, root, q: selector => root.querySelector(selector), tab: name => { card._activeTab = name; card._render(); }, close: () => { card.remove(); dom.window.close(); } };
}

for (const [language, expected] of [['pl', /^Nie zapisano ustawień, nadal działają poprzednie\. Sprawdź wolne miejsce na dysku i log Home Assistanta/], ['en', /^Settings were not saved, the previous ones still apply\. Check the free disk space and the Home Assistant log/]]) {
  test(`notification settings that did not reach the disk are not called saved (${language})`, async () => {
    const x = await setup({ language, answers: { 'ha_device_health/notifications/set': () => { throw Object.assign(new Error('x'), { code: 'not_saved' }); } } });
    try {
      x.tab('alerts');
      for (const button of ['.dh-notify-save', '.dh-notify-test']) {
        x.card._notifyDraft = null; x.card._render();
        x.q('.dh-notify-open').click(); await flush();
        x.q('[data-notify-persistent]').click();
        x.q(button).click(); await flush();
        assert.match(x.q('.dh-notify-status').textContent, expected);
        assert.equal(x.q('[data-notify-persistent]').checked, false, 'the choice stays on screen, ready to save again');
      }
    } finally { x.close(); }
  });
}

test('the offline automation watches the devices of the card, also connection sensors, not the sun or Device Health', async () => {
  const x = await setup();
  try {
    const [trigger] = plain(x.card._buildBackgroundAutomationPayloads().automations[1].payload.trigger);
    assert.deepEqual([...trigger.entity_id].sort(), [...EXPECTED].sort());
    // "off" means disconnected; it is the card and the problem notifications that report it.
    assert.deepEqual([trigger.to, trigger.for], ['unavailable', { minutes: 60 }]);
  } finally { x.close(); }
});

const OLD = "{{ state_attr(trigger.entity_id, 'friendly_name') or trigger.entity_id }} ({{ trigger.entity_id }})";
test('updating the automations keeps what an administrator changed in them', async () => {
  const saved = {
    ha_device_health_battery_alert: { id: 'ha_device_health_battery_alert', alias: 'HA Device Health Battery Alert', description: 'Generated by the Device Health card. Re-run from the card to update the entity list.', mode: 'queued', max: 20,
      trigger: [{ platform: 'numeric_state', entity_id: ['sensor.gone_battery'], below: 15 }], condition: [],
      action: [{ service: 'persistent_notification.create', data: { title: 'Device Health battery alert', message: `${OLD} is at {{ trigger.to_state.state }}%, below 15%.` } }] },
    ha_device_health_offline_alert: { id: 'ha_device_health_offline_alert', alias: 'Moje offline', description: 'moje', mode: 'single',
      triggers: [{ trigger: 'time', at: '08:00' }, { trigger: 'state', entity_id: ['sensor.sun_next_dawn'], to: 'unavailable', for: { minutes: 5 }, id: 'mine' }],
      conditions: [{ condition: 'time', after: '07:00' }],
      actions: [{ action: 'notify.phone', data: { message: 'own' } }, { action: 'persistent_notification.create', data: { title: 'Own title', message: 'Own text' } }] },
  };
  const x = await setup({ states: { ...STATES, ...Object.fromEntries([state('automation.ha_device_health_battery_alert', 'on', { id: 'ha_device_health_battery_alert' }), state('automation.renamed', 'on', { id: 'ha_device_health_offline_alert' })]) },
    api: async (method, path) => method === 'get' ? saved[path.split('/').at(-1)] : undefined });
  try {
    x.tab('alerts'); x.card._openBackgroundAutomationDialog();
    await x.card._createBackgroundAlertAutomations();
    const posts = Object.fromEntries(x.calls.filter(call => call[0] === 'post').map(call => [call[1].split('/').at(-1), call[2]]));
    const battery = posts.ha_device_health_battery_alert, offline = posts.ha_device_health_offline_alert;
    assert.deepEqual(battery.trigger, [{ platform: 'numeric_state', entity_id: ['sensor.hub_battery'], below: 20.001 }]);
    assert.match(battery.action[0].data.message, /at or below 20%/);
    assert.match(battery.action[0].data.notification_id, /^ha_device_health_battery_/);
    assert.deepEqual([offline.alias, offline.description, offline.mode, offline.conditions, offline.actions], ['Moje offline', 'moje', 'single', saved.ha_device_health_offline_alert.conditions, saved.ha_device_health_offline_alert.actions]);
    assert.deepEqual(offline.triggers[0], { trigger: 'time', at: '08:00' });
    assert.deepEqual({ ...offline.triggers[1], entity_id: [...offline.triggers[1].entity_id].sort() }, { trigger: 'state', entity_id: [...EXPECTED].sort(), to: 'unavailable', for: { minutes: 60 }, id: 'mine' });
    assert.equal(offline.trigger, undefined);
    assert.match(x.root.textContent, /Updated existing automation ha_device_health_offline_alert/);
  } finally { x.close(); }
});

test('an existing automation that cannot be read is not overwritten; one without a saved configuration is created', async () => {
  for (const [error, posts] of [[Object.assign(new Error('x'), { status_code: 500 }), 0], [new Error('network'), 0], [Object.assign(new Error('x'), { status_code: 404 }), 1]]) {
    const x = await setup({ states: { ...STATES, ...Object.fromEntries([state('automation.ha_device_health_offline_alert', 'on')]) }, api: async method => { if (method === 'get') throw error; } });
    try {
      x.card._openBackgroundAutomationDialog();
      await x.card._createBackgroundAlertAutomations();
      assert.equal(x.calls.filter(call => call[0] === 'post' && /offline/.test(call[1])).length, posts);
      assert.equal(x.card._backgroundAlertResult.results[1].code, posts ? 'success' : 'error');
    } finally { x.close(); }
  }
});

test('a chosen area that no longer exists is named in every size, with where to change it', async () => {
  for (const [language, admin, words] of [['pl', true, [/Wybrany obszar nie istnieje: piwnica\./, /edytuj tę kartę i ustaw pole „Obszar”/]], ['pl', false, [/Wybrany obszar nie istnieje: piwnica\./, /Poproś administratora/]],
    ['en', true, [/The chosen area does not exist: piwnica\./, /edit this card and set the “Area” field/]], ['en', false, [/The chosen area does not exist: piwnica\./, /Ask an administrator/]]]) {
    for (const variant of ['full', 'compact', 'tile', 'button']) {
      const x = await setup({ language, admin, config: { variant, area_id: 'piwnica' } });
      try {
        const text = variant === 'full' ? x.q('[data-dh-missing-entity]')?.textContent : variant === 'compact' ? x.root.textContent : x.q('[data-hat-open]').title;
        for (const word of words) assert.match(text || '', word, `${language} ${variant}`);
        if (variant === 'full') { assert.equal(x.q('.area-filter').value, 'piwnica'); assert.match(x.q('.area-filter').selectedOptions[0].textContent, /nie istnieje|does not exist/); }
        else assert.equal(x.q('.hat-l').dataset.state, 'warn');
        if (variant !== 'full') { assert.match(x.root.textContent, /Obszar nie istnieje|Area not found/); assert.doesNotMatch(x.root.textContent, /Brak problemów|No problems/); }
      } finally { x.close(); }
    }
  }
  // Known, "No area", or areas not sent yet: nothing to say.
  for (const [area_id, areas] of [['cellar', undefined], ['__none__', undefined], ['', undefined], ['piwnica', null]]) {
    const x = await setup({ config: { area_id }, ...(areas === null ? { areas } : {}) });
    try { assert.equal(x.q('[data-dh-missing-entity]'), null, area_id); } finally { x.close(); }
  }
});

// The page width itself is measured in tests/narrow_card_browser.test.cjs (needs Chrome).
test('names without spaces may break in Network, in the alert history and in the area breakdown', async () => {
  const x = await setup();
  try {
    const css = [...x.root.querySelectorAll('style')].map(node => node.textContent).join('\n');
    const rule = [...css.matchAll(/^ *([^{}\n]+?) *\{([^}]*)\}/gm)].filter(match => /overflow-wrap: *(anywhere|break-word)/.test(match[2])).flatMap(match => match[1].split(',').map(item => item.trim())).filter(item => item.startsWith('.'));
    for (const [tab, minimum] of [['network', 1], ['alerts', 2], ['devices', 1]]) {
      x.card._groupByDomain = true; x.tab(tab);
      const names = [...x.root.querySelectorAll('.dh-tab-region *')].filter(node => !node.children.length && !['OPTION', 'TD'].includes(node.tagName) && (node.textContent.includes(LONG) || node.textContent === 'Cellar'));
      assert.ok(names.length >= minimum, tab);
      for (const node of names) if (!node.closest('td,summary,.battery-name')) assert.ok(rule.some(selector => node.closest(selector)), `${tab}: ${node.outerHTML.slice(0, 80)}`);
    }
  } finally { x.close(); }
});

test('the buttons of Feature access are off while their request runs and come back after it', async () => {
  let answer;
  const held = () => new Promise((resolve, reject) => { answer = { resolve, reject }; });
  const x = await setup({ answers: { 'ha_device_health/policy/get': held, 'ha_device_health/policy/set': held } });
  try {
    x.q('.access-manage').click(); await flush();
    assert.equal(x.q('.access-manage').disabled, true);
    answer.reject(new Error('x')); await flush();
    assert.equal(x.q('.access-manage').disabled, false);
    x.q('.access-manage').click(); await flush();
    answer.resolve({ policy: { schema: 1, features: {} }, revision: 0 }); await flush();
    for (let i = 0; i < 2; i += 1) { // The same failure twice in a row, too.
      x.q('.access-save').click(); await flush();
      x.card._render(); // Any other redraw meanwhile.
      assert.equal(x.q('.access-save').disabled, true);
      answer.reject(Object.assign(new Error('x'), { code: 'not_saved' })); await flush();
      assert.equal(x.q('.access-save').disabled, false);
    }
  } finally { x.close(); }
});

test('an answer does not take focus from a field outside the card', async () => {
  let answer;
  const x = await setup({ api: () => new Promise(resolve => { answer = resolve; }), answers: { 'ha_device_health/notifications/get': () => new Promise(resolve => { answer = resolve; }) } });
  const outside = x.dom.window.document.querySelector('#outside');
  try {
    x.tab('alerts');
    x.q('.dh-notify-open').focus(); x.q('.dh-notify-open').click(); await flush();
    outside.focus();
    answer({ settings: {}, notify_services: [] }); await flush();
    assert.ok(x.q('.dh-notify-save'));
    assert.equal(x.dom.window.document.activeElement, outside);
    x.q('.background-alerts-generate').click();
    x.q('.automation-dialog-create').focus(); x.q('.automation-dialog-create').click(); await flush();
    outside.focus();
    for (let i = 0; i < 3; i += 1) { answer(); await flush(); }
    assert.ok(x.q('.automation-dialog-results'));
    assert.equal(x.dom.window.document.activeElement, outside);
  } finally { x.close(); }
});

test('a card taken off the page does not join the shared access checks again', async () => {
  const x = await setup();
  try {
    x.card.remove();
    x.card._startAccessPolling(x.hass.connection);
    assert.equal(x.card._accessPollingConnection, null);
  } finally { x.close(); }
});

// Large installations: the same data, no later than before, for much less work.
test('many changes: one reading of the states per refresh, the last value is shown, times stay right', async () => {
  const x = await setup();
  try {
    x.tab('batteries'); x.card.hass = { ...x.hass }; // the first update draws at once
    const { card, dom, hass } = x, count = { hash: 0, alerts: 0, devices: 0, intl: 0 };
    const spy = (name, key) => { const own = card[name]; if (own) card[name] = function (...args) { count[key] += 1; return own.apply(this, args); }; };
    spy('_computeStateHash', 'hash'); spy('_generateAlerts', 'alerts');
    // The lists are read by both the alerts and the tab: count the passes over the device registry.
    const values = card._deviceRegistry.values.bind(card._deviceRegistry); card._deviceRegistry.values = () => { count.devices += 1; return values(); };
    const Format = dom.window.Intl.DateTimeFormat;
    dom.window.Intl.DateTimeFormat = function (...args) { if (args.length) count.intl += 1; return new Format(...args); };
    card._throttleMs = 200; card._lastRenderTime = Date.now();
    let states = hass.states;
    for (let level = 60; level > 10; level -= 1) {
      const id = 'sensor.hub_battery'; states = { ...states, [id]: { ...states[id], state: String(level), last_changed: AT, last_updated: AT } };
      card.hass = { ...hass, states };
    }
    assert.equal(count.alerts, 0, 'the refresh waits for the end of the interval');
    assert.ok(count.hash <= 1, `states compared ${count.hash} times for 50 changes`);
    await new Promise(resolve => setTimeout(resolve, 260));
    assert.match(x.q('.dh-tab-region').textContent, /11\s?%/, 'the last value');
    assert.equal(count.alerts, 1);
    assert.ok(count.devices <= 3, `${count.devices} passes over the devices for one refresh`);
    const before = count.intl;
    card._lastRenderTime = 0;
    card.hass = { ...hass, states: { ...states, 'sensor.hub_battery': { ...states['sensor.hub_battery'], state: '9' } } };
    assert.match(x.q('.dh-tab-region').textContent, /9\s?%/, 'a change after a quiet time is shown at once');
    assert.ok(count.intl - before <= 0, 'formats are made once');
    // The same value again right after a refresh changes nothing.
    const alerts = count.alerts; card.hass = { ...card._hass, states: { ...card._hass.states } };
    assert.equal(count.alerts, alerts);
  } finally { x.close(); }
});

test('Home Assistant time counts from the moment its update came, also when it is read later', async () => {
  const x = await setup();
  try {
    const { card, hass, dom } = x, real = dom.window.Date.now;
    let now = 1000000; dom.window.Date.now = () => now;
    card._renderScheduled = true;
    card.hass = { ...hass, states: { ...hass.states, 'sensor.hub_temperature': { ...hass.states['sensor.hub_temperature'], last_updated: '2026-12-23T09:00:00.000Z' } } };
    now += 4000;
    assert.equal(card._haClock(), Date.parse('2026-12-23T09:00:04.000Z'));
    dom.window.Date.now = real;
  } finally { x.close(); }
});

test('names are repaired as before', async () => {
  const x = await setup();
  try {
    for (const [name, expected] of [['Salon', 'Salon'], ['100% %41', '100% %41'], ['Łazienka', 'Łazienka'], ['Pokój', 'Pokój'], ['PokÃ³j', 'Pokój'], [undefined, 'undefined'], [12, '12'], ['', '']])
      for (let i = 0; i < 2; i += 1) assert.equal(x.card._sanitize(name), expected);
  } finally { x.close(); }
});

test('a card taken off the page while a refresh waits still refreshes when it is back', async () => {
  const x = await setup();
  try {
    const { card, hass, dom } = x; x.tab('batteries');
    card._throttleMs = 50; card._lastRenderTime = Date.now();
    card.remove();
    const states = { ...hass.states, 'sensor.hub_battery': { ...hass.states['sensor.hub_battery'], state: '44' } };
    card.hass = { ...hass, states };
    await new Promise(resolve => setTimeout(resolve, 90));
    dom.window.document.body.append(card); card._lastRenderTime = 0; card.hass = { ...hass, states: { ...states } };
    await flush();
    assert.match(x.q('.dh-tab-region').textContent, /44\s?%/);
  } finally { x.close(); }
});
