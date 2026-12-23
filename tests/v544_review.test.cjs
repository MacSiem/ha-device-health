'use strict';
// 5.4.4 review: access that is not known, texts for the right reader, lost
// choices and focus, the last alert page and generated automations.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'ha-device-health.js'), 'utf8');
const flush = async () => { for (let i = 0; i < 12; i += 1) await new Promise(resolve => setTimeout(resolve, 0)); };
const AT = '2026-12-23T08:00:00.000Z';
const battery = (id, level) => [`sensor.${id}_battery`, { entity_id: `sensor.${id}_battery`, state: String(level), last_changed: AT, last_updated: AT, attributes: { device_class: 'battery', unit_of_measurement: '%', friendly_name: `${id} battery` } }];
const allowed = { diagnostics: { visible: true, read: true }, history: { visible: true, read: true }, actions: { visible: true, read: true, execute: true } };
const active = (extra = {}) => ({ status: 'active', revision: 0, can_manage: true, entry_id: 'e', features: allowed, battery_threshold: 20, totals: true, ...extra });
const fail = (code, message = 'x') => Object.assign(new Error(message), code ? { code } : {});

async function setup({ language = 'en', admin = true, config = {}, states = Object.fromEntries([battery('door', 5)]), answers = {}, components = ['ha_device_health'] } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  // Long timers run only when a test asks for them.
  const timers = new Map(), own = dom.window.setTimeout.bind(dom.window), clear = dom.window.clearTimeout.bind(dom.window);
  dom.window.setTimeout = (callback, ms, ...rest) => { if (!(ms >= 5000)) return own(callback, ms, ...rest); const id = { ms, callback }; timers.set(id, ms); return id; };
  dom.window.clearTimeout = id => { if (!timers.delete(id)) clear(id); };
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-device-health');
  card.setConfig({ show_help: false, show_support: false, ...config });
  dom.window.document.body.append(card);
  const calls = [], reply = {
    'ha_device_health/access': active({ can_manage: admin }), 'config/entity_registry/list': [], 'config/device_registry/list': [],
    'config/auth/list': [{ id: 'u-anna', name: 'Anna', is_active: true }],
    'ha_device_health/policy/get': { policy: { schema: 1, features: {} }, revision: 0 }, 'ha_device_health/policy/set': { revision: 1 },
    'ha_device_health/notifications/get': { settings: {}, notify_services: ['phone'] }, 'ha_device_health/notifications/set': { settings: { events: {}, notify_services: [] } },
    'ha_device_health/notifications/test': { delivered: ['persistent_notification'] }, ...answers };
  let onAccess = null;
  const hass = { language, states, areas: {}, entities: {}, user: { id: 'u', is_admin: admin }, config: { components, time_zone: 'UTC', version: '2026.10.0' },
    connection: { connected: true, addEventListener() {}, removeEventListener() {}, subscribeEvents: async () => () => {}, subscribeMessage: async callback => { onAccess = callback; return () => { onAccess = null; }; } },
    async callWS(message) {
      calls.push(message);
      const value = typeof reply[message.type] === 'function' ? await reply[message.type](message) : reply[message.type];
      if (value instanceof Error) throw value;
      return value;
    } };
  card.hass = hass;
  await flush();
  const root = card.shadowRoot;
  return { dom, card, hass, calls, reply, root, q: selector => root.querySelector(selector), all: selector => [...root.querySelectorAll(selector)],
    notify: () => onAccess?.({ changed: true }), timers,
    run: async ms => { for (const [id, wait] of [...timers]) if (wait === ms) { timers.delete(id); id.callback(); } await flush(); },
    tab: name => { card._activeTab = name; card._render(); }, close: () => dom.window.close() };
}
const small = x => [x.q('.hat-l-value')?.textContent, x.q('.hat-l-secondary, .hat-l-summary')?.textContent, x.q('.hat-l')?.dataset.state];

test('added but not loaded: nothing opens, each reader is told what to do, and it recovers', async () => {
  for (const [language, admin, words] of [
    ['pl', false, /^Integracja Device Health nie jest załadowana\. Poproś administratora o sprawdzenie integracji\.$/],
    ['pl', true, /nie jest załadowana\. W menu Ustawienia → Urządzenia oraz usługi znajdź „Device Health” i włącz ją albo wybierz „Wczytaj ponownie”\.$/],
    ['en', false, /^Device Health is not loaded\. Ask an administrator to check the integration\.$/],
    ['en', true, /not loaded\. In Settings → Devices & services, find “Device Health” and enable it or choose “Reload”\.$/]]) {
    const x = await setup({ language, admin, answers: { 'ha_device_health/access': { status: 'not_loaded' } } });
    try {
      assert.match(x.q('.access-container').textContent.trim(), words);
      assert.equal(x.q('.tabs'), null);
      assert.equal(x.all('button').length, 0, 'no button that could not work');
      assert.ok(!x.calls.some(call => call.type.startsWith('config/')), 'no registry read');
      x.reply['ha_device_health/access'] = active({ can_manage: admin });
      x.notify(); await flush();
      assert.ok(x.q('.tabs'), 'opens when the integration is back');
      x.reply['ha_device_health/access'] = fail('not_loaded');
      x.notify(); await flush();
      assert.equal(x.card._accessMode, 'not_loaded');
    } finally { x.close(); }
  }
});

test('added but not loaded: the small sizes say so without quick actions', async () => {
  for (const variant of ['button', 'tile', 'compact']) for (const [language, value, line] of [['pl', 'Niedostępna', 'Device Health nie jest załadowana'], ['en', 'Unavailable', 'Device Health is not loaded']]) {
    const x = await setup({ language, admin: false, config: { variant }, answers: { 'ha_device_health/access': { status: 'not_loaded' } } });
    try {
      assert.deepEqual(small(x), [value, line, 'error']);
      assert.equal(x.q('[data-hat-action]'), null);
    } finally { x.close(); }
  }
});

test('a small card tells a failed access read from no access and tries again by itself', async () => {
  const x = await setup({ config: { variant: 'tile' }, answers: { 'ha_device_health/access': new Error('access_timeout') } });
  try {
    assert.deepEqual(small(x), ['Could not read', 'Access was not checked, trying again', 'warn']);
    x.reply['ha_device_health/access'] = active();
    await x.run(15000);
    assert.equal(small(x)[0], '1 problem');
  } finally { x.close(); }
  const y = await setup({ config: { variant: 'tile' }, admin: false, answers: { 'ha_device_health/access': fail('unauthorized') } });
  try { assert.deepEqual(small(y).slice(0, 2), ['No diagnostics access', 'Ask an administrator for access']); } finally { y.close(); }
});

test('a small card does not load forever when the device list fails, and reads it again', async () => {
  const x = await setup({ language: 'pl', config: { variant: 'tile' }, answers: { 'config/device_registry/list': new Error('no') } });
  try {
    assert.deepEqual(small(x), ['Brak odczytu', 'Lista urządzeń nie odpowiada, ponawiam', 'warn']);
    x.reply['config/device_registry/list'] = [];
    await x.run(30000);
    assert.equal(small(x)[0], '1 problem');
  } finally { x.close(); }
});

test('the full card: a failed read, damaged settings and no access have their own sentences', async () => {
  for (const [error, admin, words] of [[new Error('timeout'), true, /could not be checked\. The card tries again by itself/], [fail('invalid_policy'), true, /settings are damaged.*Open “Feature access” below/],
    [fail('invalid_policy'), false, /damaged\. Ask an administrator to repair them/], [fail('unauthorized'), false, /Diagnostics access is unavailable/]]) {
    const x = await setup({ admin, answers: { 'ha_device_health/access': error } });
    try {
      assert.match(x.q('.access-container').textContent, words);
      const node = x.q('.access-container');
      await x.run(15000);
      assert.equal(x.q('.access-container'), node, 'the same result is not announced again');
      x.reply['ha_device_health/access'] = active({ can_manage: admin });
      await x.run(15000);
      assert.ok(x.q('.tabs'));
    } finally { x.close(); }
  }
});

test('totals turned off: the option for an administrator, "ask" for a member', async () => {
  const denied = active({ totals: false, features: { diagnostics: { visible: false, read: false } } });
  for (const [admin, language, line] of [[true, 'pl', 'Włącz w opcjach Device Health'], [false, 'pl', 'Poproś administratora o włączenie'], [true, 'en', 'Enable in Device Health options'], [false, 'en', 'Ask an administrator to turn them on']]) {
    const x = await setup({ admin, language, states: {}, config: { variant: 'tile' }, answers: { 'ha_device_health/access': denied } });
    try { assert.equal(small(x)[1], line); } finally { x.close(); }
  }
});

test('the alerts tab goes back to the last page that exists', async () => {
  const many = n => Object.fromEntries(Array.from({ length: n }, (_, i) => battery(`b${i}`, 5)));
  const x = await setup({ states: many(12), config: { default_tab: 'alerts' } });
  try {
    x.card._alertsPageSize = 10; x.card._render();
    x.q('.alert-next').click();
    assert.equal(x.all('.alert-item').length, 2);
    x.card._throttleMs = 0;
    x.card.hass = { ...x.hass, states: many(8) };
    await flush();
    assert.equal(x.all('.alert-item').length, 8);
  } finally { x.close(); }
});

test('a battery exactly at the threshold triggers the automation; one notification per entity', async () => {
  const x = await setup({ language: 'pl' });
  try {
    const { automations } = x.card._buildBackgroundAutomationPayloads();
    const { below } = automations[0].payload.trigger[0];
    assert.ok(20 < below && 20.01 > below, String(below));
    assert.deepEqual(Array.from(automations, item => item.payload.action[0].data.notification_id), [
      "ha_device_health_battery_{{ trigger.entity_id | replace('.', '_') }}", "ha_device_health_offline_{{ trigger.entity_id | replace('.', '_') }}"]);
    x.tab('alerts'); x.card._openBackgroundAutomationDialog();
    const text = x.q('.automation-preview-grid').textContent.replace(/\s+/g, ' ');
    assert.match(text, /poziom baterii równy lub niższy, w %: 20 dla 1/);
    assert.match(text, /liczy inaczej niż karta/);
  } finally { x.close(); }
});

test('a failed test after a successful save says that the settings are saved', async () => {
  const x = await setup({ answers: { 'ha_device_health/notifications/test': new Error('no') } });
  try {
    x.tab('alerts'); x.q('.dh-notify-open').click(); await flush();
    assert.match(x.q('.dh-notify-everyone').textContent, /Every Home Assistant user can see/);
    x.q('.dh-notify-test').click(); await flush();
    assert.equal(x.q('.dh-notify-status').textContent, 'Saved, but the test could not be sent. Try again.');
    x.reply['ha_device_health/notifications/set'] = fail('not_loaded');
    x.q('.dh-notify-save').click(); await flush();
    assert.match(x.q('.dh-notify-status').textContent, /^Device Health is not loaded\./);
  } finally { x.close(); }
});

test('access that changes during a notification request does not leave "Working…"', async () => {
  let finish;
  const x = await setup({ answers: { 'ha_device_health/notifications/get': () => new Promise(resolve => { finish = resolve; }) } });
  try {
    x.tab('alerts'); x.q('.dh-notify-open').click();
    assert.equal(x.q('.dh-notify-open').textContent, 'Working…');
    x.reply['ha_device_health/access'] = active({ revision: 1 });
    x.notify(); await flush();
    finish({ settings: {}, notify_services: [] }); await flush();
    assert.equal(x.q('.dh-notify-open').textContent, 'Notification settings');
    assert.equal(x.q('.dh-notify-open').disabled, false);
  } finally { x.close(); }
});

test('unsaved feature access choices survive a tab change and are what Save sends', async () => {
  const x = await setup();
  try {
    x.q('.access-manage').click(); await flush();
    const select = x.q('[data-access-rule="history-read"]');
    select.value = 'selected_users'; select.dispatchEvent(new x.dom.window.Event('change', { bubbles: true }));
    x.q('[data-access-user-list="history-read"] input').checked = true;
    x.q('.tab-btn[data-tab="batteries"]').click();
    assert.equal(x.q('[data-access-rule="history-read"]').value, 'selected_users');
    assert.equal(x.q('[data-access-user-list="history-read"]').hidden, false);
    assert.equal(x.q('[data-access-user-list="history-read"] input').checked, true);
    x.q('.access-save').click(); await flush();
    const { features } = x.calls.find(call => call.type === 'ha_device_health/policy/set').policy;
    assert.deepEqual(JSON.parse(JSON.stringify([features.history.read, features.history.visible])), [{ mode: 'selected_users', user_ids: ['u-anna'] }, { mode: 'inherit' }]);
    // Cancel forgets them.
    x.q('.access-manage').click(); await flush();
    x.q('[data-access-rule="history-read"]').value = 'admin'; x.q('.access-cancel').click();
    x.q('.access-manage').click(); await flush();
    assert.equal(x.q('[data-access-rule="history-read"]').value, 'inherit');
  } finally { x.close(); }
});

test('keyboard focus stays on, or next to, the control that was used', async () => {
  const states = Object.fromEntries(Array.from({ length: 12 }, (_, i) => battery(`b${i}`, 5)));
  const x = await setup({ states });
  const press = selector => { const node = x.q(selector); node.focus(); node.click(); };
  const focused = () => x.root.activeElement?.className || null;
  try {
    x.card._alertsPageSize = 10; x.tab('alerts');
    press('.alert-next'); assert.match(String(focused()), /alert-prev/, 'the last page: Next is off');
    press('.alert-dismiss'); assert.match(String(focused()), /alert-undo/);
    press('.alert-undo'); assert.match(String(focused()), /alert-dismiss/);
    const size = x.q('.page-size-selector'); size.focus(); size.value = '20'; size.dispatchEvent(new x.dom.window.Event('change', { bubbles: true }));
    assert.match(String(focused()), /page-size-selector/);
    press('.dh-notify-open'); await flush();
    assert.equal(x.root.activeElement?.type, 'checkbox');
    press('.dh-notify-save'); await flush();
    assert.match(String(focused()), /dh-notify-save/, 'disabled while saving, focused again after');
    press('.access-manage'); await flush();
    assert.equal(x.root.activeElement?.localName, 'select');
    press('.access-save'); await flush();
    assert.match(String(focused()), /access-manage/);
    // Focus the user moved elsewhere is not taken back.
    const outside = x.dom.window.document.createElement('button'); x.dom.window.document.body.append(outside);
    press('.dh-notify-close'); press('.dh-notify-open'); outside.focus(); await flush();
    assert.equal(x.dom.window.document.activeElement, outside);
  } finally { x.close(); }
});

test('an entity in the card configuration that does not exist is named in every size', async () => {
  const gone = 'binary_sensor.gone';
  for (const [variant, admin] of [['full', true], ['compact', false], ['button', true], ['tile', false]]) {
    const x = await setup({ language: 'pl', admin, config: { variant, tap_target: 'more-info', tap_entity: gone } });
    try {
      const help = admin ? /Edytuj tę kartę/ : /Poproś administratora/;
      if (variant === 'full') { const note = x.q('[data-dh-missing-entity]'); assert.match(note.textContent, /binary_sensor\.gone/); assert.match(note.textContent, help); }
      else if (variant === 'compact') { assert.match(x.q('.hat-l-notice').textContent, /binary_sensor\.gone/); assert.match(x.q('.hat-l-notice').textContent, help); }
      else { assert.equal(x.q('.hat-l-secondary').textContent, 'Brak encji'); assert.match(x.q('[data-hat-open]').title, help); }
      if (variant !== 'full') assert.match(x.q('.hat-l').dataset.state, /warn|error/);
      x.card._throttleMs = 0;
      x.card.hass = { ...x.hass, states: { ...x.hass.states, [gone]: { entity_id: gone, state: 'off', attributes: {} } } };
      await flush();
      assert.doesNotMatch(x.root.textContent.replace(/<style>[^]*?<\/style>/g, ''), /Nie znaleziono encji|Brak encji/);
    } finally { x.close(); }
  }
});

test("Home Assistant's latest time is read once per update for all cards and parses only what changed", async () => {
  const x = await setup();
  try {
    const states = Object.fromEntries(Array.from({ length: 500 }, (_, i) => battery(`p${i}`, 90)));
    const other = x.dom.window.document.createElement('ha-device-health');
    const parse = x.dom.window.Date.parse; let parsed = 0;
    x.dom.window.Date.parse = value => { parsed += 1; return parse(value); };
    x.card._hass = { ...x.hass, states }; x.card._haNow();
    assert.equal(parsed, 500);
    other._hass = { ...x.hass, states }; other._haNow();
    assert.equal(parsed, 500, 'the second card reuses it');
    const later = { ...states['sensor.p1_battery'], last_updated: '2026-12-23T09:00:00.000Z' };
    x.card._hass = { ...x.hass, states: { ...states, 'sensor.p1_battery': later } };
    assert.equal(x.card._haNow(), parse('2026-12-23T09:00:00.000Z'));
    assert.equal(parsed, 501);
  } finally { x.close(); }
});

test('the README and the changelog quote what the card says', () => {
  const doc = name => readFileSync(join(__dirname, '..', name), 'utf8').replace(/\s+/g, ' ');
  const readme = doc('README.md'), changelog = doc('CHANGELOG.md');
  for (const text of ['Device Health is not loaded', 'Ask an administrator to turn them on', 'Enable in Device Health options', 'Could not read', 'Save and send a test', 'Notification in Home Assistant',
    'Powiadomienie w Home Assistant z nazwami urządzeń widzi każdy użytkownik Home Assistant, także ten bez dostępu do diagnostyki w tej karcie.']) {
    assert.ok(SOURCE.includes(text), `card: ${text}`); assert.ok(readme.includes(text), `README: ${text}`);
  }
  for (const text of ['Saved, but the test could not be sent', 'Could not read', 'No diagnostics access', 'Working…']) assert.ok(SOURCE.includes(text) && changelog.includes(text), text);
  assert.doesNotMatch(readme + SOURCE, /(?<!menu )Ustawienia → /, 'Polish: "w menu Ustawienia → …"');
  assert.doesNotMatch(readme + changelog + SOURCE, /Settings → Repairs/);
  assert.doesNotMatch(readme, /integration deletes both/);
});

test('settings that could not be written: the reason, and the choices stay until they are saved', async () => {
  for (const [language, text] of [['pl', 'Nie zapisano ustawień. Sprawdź wolne miejsce na dysku i log Home Assistanta, a potem zapisz ponownie.'],
    ['en', 'Settings were not saved. Check the free disk space and the Home Assistant log, then save again.']]) {
    const x = await setup({ language, answers: { 'ha_device_health/policy/set': fail('not_saved') } });
    const alerts = () => x.all('.access-container [role=alert], .access-policy [role=alert]').map(item => item.textContent);
    try {
      x.q('.access-manage').click(); await flush();
      x.q('[data-access-rule="history-read"]').value = 'admin';
      x.q('.access-save').click(); await flush();
      assert.ok(alerts().includes(text));
      assert.equal(x.q('[data-access-rule="history-read"]').value, 'admin');
      assert.equal(x.q('.access-save').disabled, false);
      x.reply['ha_device_health/policy/set'] = { revision: 1 };
      x.q('.access-save').click(); await flush();
      const sent = x.calls.filter(call => call.type === 'ha_device_health/policy/set');
      assert.deepEqual(sent.map(call => call.policy.features.history.read.mode), ['admin', 'admin']);
      assert.ok(x.q('.access-manage') && !x.root.textContent.includes(text), 'saved: the message is gone');
    } finally { x.close(); }
  }
  for (const name of ['README.md', 'CHANGELOG.md']) assert.ok(readFileSync(join(__dirname, '..', name), 'utf8').replace(/\s+/g, ' ')
    .includes('Settings were not saved. Check the free disk space and the Home Assistant log, then save again.'), name);
});

// Second review.
const entry = (extra = {}) => ({ entry_id: 'e', domain: 'ha_device_health', source: 'user', state: 'not_loaded', disabled_by: 'user', ...extra });
const member = { diagnostics: { visible: false, read: false } };

test('disabled integration after a restart: the card stays closed and follows what happens to the entry', async () => {
  for (const [language, admin, words] of [['pl', false, /nie jest załadowana\. Poproś administratora/], ['en', true, /not loaded\. In Settings → Devices & services/]]) {
    const x = await setup({ language, admin, components: ['config'], answers: { 'config_entries/get': [entry()] } });
    try {
      assert.match(x.q('.access-container').textContent.trim(), words);
      assert.equal(x.q('.tabs'), null);
      assert.deepEqual(x.calls.map(call => ({ ...call })), [{ type: 'config_entries/get', domain: 'ha_device_health' }], 'no registry read');
      x.card.hass = { ...x.hass }; await flush();
      assert.equal(x.calls.length, 1, 'not asked at every update');
      // Enabled again: Home Assistant adds the domain to config.components.
      x.card.hass = { ...x.hass, config: { ...x.hass.config, components: ['config', 'ha_device_health'] } }; await flush();
      assert.equal(x.card._accessMode, 'ready'); assert.ok(x.q('.tabs'));
    } finally { x.close(); }
    const y = await setup({ language, admin, components: ['config'], config: { default_tab: 'batteries' }, answers: { 'config_entries/get': [entry()] } });
    try {
      await y.run(15000);
      assert.equal(y.q('.tabs'), null, 'still disabled');
      y.reply['config_entries/get'] = [];
      await y.run(15000);
      assert.ok(y.q('.tabs'), 'removed: the card on its own');
      assert.match(y.q('.battery-name').textContent, /door/i, 'with its content');
    } finally { y.close(); }
  }
});

test('the card on its own opens as before; an entry that could not be asked for keeps it closed', async () => {
  for (const answer of [[], [entry({ domain: 'other' })], [entry({ source: 'ignore' })], fail('unknown_command')]) {
    const x = await setup({ admin: false, components: [], answers: { 'config_entries/get': answer } });
    try { assert.equal(x.card._accessMode, 'legacy'); assert.ok(x.q('.tabs')); assert.ok(!x.calls.some(call => call.type.startsWith('ha_device_health/'))); } finally { x.close(); }
  }
  const x = await setup({ admin: false, components: [], answers: { 'config_entries/get': new Error('timeout') } });
  try {
    assert.match(x.q('.access-container').textContent, /could not be checked/); assert.equal(x.q('.tabs'), null);
    x.reply['config_entries/get'] = [];
    await x.run(15000);
    assert.ok(x.q('.tabs'));
  } finally { x.close(); }
});

test('not loaded comes before a missing entity in every size', async () => {
  for (const variant of ['button', 'tile', 'compact', 'full']) {
    const x = await setup({ language: 'pl', config: { variant, tap_target: 'more-info', tap_entity: 'binary_sensor.device_health_problem' }, answers: { 'ha_device_health/access': { status: 'not_loaded' } } });
    try {
      if (variant !== 'full') assert.equal(small(x)[1], 'Device Health nie jest załadowana');
      assert.doesNotMatch(x.root.textContent.replace(/<style>[^]*?<\/style>/g, ''), /Nie znaleziono encji|Brak encji/);
      assert.doesNotMatch(x.root.innerHTML, /Edytuj tę kartę/);
    } finally { x.close(); }
  }
});

const draftOf = async x => {
  x.tab('alerts'); x.q('.dh-notify-open').click(); await flush();
  const box = x.q('[data-notify-persistent]'); box.checked = false; box.dispatchEvent(new x.dom.window.Event('change'));
};

test('one failed access read changes nothing; the second closes the card; unsaved notification settings survive both', async () => {
  const x = await setup();
  try {
    await draftOf(x);
    x.reply['ha_device_health/access'] = new Error('access_timeout');
    await x.card._refreshAccess(); await flush();
    assert.equal(x.card._accessMode, 'ready'); assert.equal(x.q('[data-notify-persistent]').checked, false);
    x.reply['ha_device_health/access'] = active();
    await x.card._refreshAccess();
    x.reply['ha_device_health/access'] = new Error('access_timeout');
    await x.card._refreshAccess(); await flush();
    assert.equal(x.card._accessMode, 'ready', 'a good read in between starts again');
    await x.card._refreshAccess(); await flush();
    assert.equal(x.card._accessMode, 'error'); assert.equal(x.q('.tabs'), null);
    x.reply['ha_device_health/access'] = active();
    await x.run(15000);
    assert.equal(x.q('[data-notify-persistent]').checked, false);
    // Another account never sees them.
    x.card.hass = { ...x.hass, user: { id: 'other', is_admin: true } }; await flush();
    assert.equal(x.card._notifyDraft, null);
  } finally { x.close(); }
});

test('an answer that denies access, and a failed read before an action, close the card at once', async () => {
  for (const [error, strict] of [[fail('unauthorized'), false], [fail('invalid_policy'), false], [new Error('access_timeout'), true]]) {
    const x = await setup();
    try {
      x.reply['ha_device_health/access'] = error;
      assert.equal(await x.card._refreshAccess(strict), false); await flush();
      assert.equal(x.card._accessMode, 'error');
    } finally { x.close(); }
  }
  assert.equal(SOURCE.split("this._accessMode !== 'legacy' && !await this._refreshAccess(true)").length, 5, 'history and automations');
});

test('saving feature access keeps focus and unsaved notification settings when the change event comes first', async () => {
  let x;
  x = await setup({ answers: { 'ha_device_health/policy/set': async () => {
    // As the backend: the event is sent before the answer.
    x.reply['ha_device_health/access'] = active({ revision: 1 }); x.notify(); await flush(); return { revision: 1 };
  } } });
  try {
    await draftOf(x);
    x.q('.access-manage').click(); await flush();
    const save = x.q('.access-save'); save.focus(); save.click(); await flush(); await flush();
    assert.match(String(x.root.activeElement?.className), /access-manage/);
    assert.equal(x.q('[data-notify-persistent]').checked, false);
  } finally { x.close(); }
});

test('typing user IDs without diagnostics access: an update keeps the caret', async () => {
  const x = await setup({ answers: { 'config/auth/list': new Error('no'), 'ha_device_health/access': active({ features: member }) } });
  try {
    x.q('.access-manage').click(); await flush();
    const select = x.q('[data-access-rule="history-read"]');
    select.value = 'selected_users'; select.dispatchEvent(new x.dom.window.Event('change'));
    const field = x.q('[data-access-users="history-read"]');
    field.focus(); field.value = 'abcdef'; field.setSelectionRange(2, 4);
    x.card.hass = { ...x.hass };
    const now = x.root.activeElement;
    assert.deepEqual([now?.dataset.accessUsers, now?.value, now?.selectionStart, now?.selectionEnd], ['history-read', 'abcdef', 2, 4]);
  } finally { x.close(); }
});

test('damaged access settings: an administrator saves them anew in the card, a member cannot', async () => {
  const answers = { 'ha_device_health/access': fail('invalid_policy'), 'config_entries/get': [entry({ state: 'loaded', disabled_by: null })] };
  const y = await setup({ admin: false, answers });
  try { assert.equal(y.q('.access-manage'), null); assert.match(y.q('.access-container').textContent, /Ask an administrator/); } finally { y.close(); }
  let x;
  x = await setup({ answers: { ...answers, 'ha_device_health/policy/set': async () => { x.reply['ha_device_health/access'] = active({ revision: 1 }); return { revision: 1 }; } } });
  try {
    x.q('.access-manage').click(); await flush();
    x.q('[data-access-rule="diagnostics-read"]').value = 'admin';
    await x.run(15000);
    assert.equal(x.q('[data-access-rule="diagnostics-read"]').value, 'admin', 'the next failed read keeps the choices');
    x.q('.access-save').click(); await flush();
    const sent = x.calls.find(call => call.type === 'ha_device_health/policy/set');
    assert.deepEqual([sent.entry_id, sent.revision, sent.policy.features.diagnostics.read.mode], ['e', 0, 'admin']);
    assert.equal(x.card._accessMode, 'ready'); assert.ok(x.q('.tabs'));
    x.reply['ha_device_health/access'] = active({ revision: 2 }); x.notify(); await flush();
    assert.equal(x.card._access.revision, 2, 'subscribed again');
  } finally { x.close(); }
});
