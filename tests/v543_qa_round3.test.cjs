'use strict';
// 5.4.3 QA on a home HA: times without "GMT+1" outside the alerts too, selected
// users chosen by name, Polish words for unknown/unavailable and the picker.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const SOURCES = ['ha-device-health.js', 'custom_components/ha_device_health/www/ha-device-health.js'];
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const flush = async (turns = 10) => { for (let i = 0; i < turns; i += 1) await new Promise(resolve => setTimeout(resolve, 0)); };
const ALL = { diagnostics: { visible: true, read: true }, history: { visible: true, read: true }, actions: { visible: true, read: true, execute: true } };

function setup({ source = SOURCES[0], language = 'en', users, lang = '' } = {}) {
  const dom = new JSDOM(`<!doctype html><html lang="${lang}"><body></body></html>`, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/lovelace/0' });
  dom.window.Element.prototype.checkVisibility = () => true;
  dom.window.eval(read(source));
  const calls = [];
  const now = new Date().toISOString();
  const hass = { language, locale: { language, time_zone: 'server', time_format: '24' }, themes: { darkMode: false }, areas: {}, entities: {}, panels: {},
    states: { 'binary_sensor.d1_link': { entity_id: 'binary_sensor.d1_link', state: 'on', attributes: { device_class: 'connectivity' }, last_changed: now, last_updated: now } },
    config: { time_zone: 'Europe/Warsaw', components: ['ha_device_health'], version: '2026.12.2' },
    connection: { connected: true, subscribeMessage: async () => () => {}, subscribeEvents: async () => () => {} },
    user: { id: 'admin', is_admin: true, is_active: true, group_ids: [] },
    callService: async () => {}, callApi: async () => ({}),
    callWS: async message => {
      calls.push(message);
      if (message.type === 'ha_device_health/access') return { status: 'active', revision: 1, can_manage: true, totals: true, features: ALL, entry_id: 'e1', battery_threshold: 20 };
      if (message.type === 'config/entity_registry/list') return [{ entity_id: 'binary_sensor.d1_link', device_id: 'd1' }];
      if (message.type === 'config/device_registry/list') return [{ id: 'd1', name: 'Hall' }];
      if (message.type === 'ha_device_health/policy/get') return { revision: 3, policy: { schema: 1, features: { history: { read: { mode: 'selected_users', user_ids: ['u-anna', 'u-gone'] } } } } };
      if (message.type === 'ha_device_health/policy/set') return { revision: 4 };
      if (message.type === 'config/auth/list') { if (users instanceof Error) throw users; return users; }
      return [];
    } };
  const card = dom.window.document.createElement('ha-device-health');
  card.setConfig({ type: 'custom:ha-device-health' });
  dom.window.document.body.append(card);
  card.hass = hass;
  return { dom, card, hass, calls, q: s => card.shadowRoot.querySelector(s), qa: s => [...card.shadowRoot.querySelectorAll(s)] };
}

for (const source of SOURCES) {
  test(`${source}: Devices tab and Recorder history show times without GMT`, async () => {
    const x = setup({ source, language: 'pl' });
    try {
      await flush();
      assert.doesNotMatch(x.q('.device-table tbody').textContent, /GMT/, 'Devices tab');
      assert.match(x.q('.device-table tbody').textContent, /\b\d{2}:\d{2}:\d{2}\b/);
      const older = Date.parse('2026-10-03T08:15:00Z');
      assert.equal(x.card._historyDate(older), '3.10.2026, 10:15:00');
      assert.doesNotMatch(x.card._historyRowText({ time: older, entityId: 'sensor.x', kind: 'reported_unknown', value: null, state: 'unknown' }), /GMT|unknown/);
      assert.match(x.card._historyRowText({ time: older, entityId: 'sensor.x', kind: 'reported_unavailable', value: null, state: 'unavailable' }), /niedostępne/);
      // A time that occurs twice when the clocks go back keeps its offset.
      assert.match(x.card._historyDate(Date.parse('2026-10-25T00:30:00Z')), /02:30:00 GMT\+2/);
      assert.match(x.card._historyDate(Date.parse('2026-10-25T01:30:00Z')), /02:30:00 GMT\+1/);
    } finally { x.dom.window.close(); }
  });
}

test('selected users are chosen by name from the Home Assistant users', async () => {
  const users = [
    { id: 'u-zed', name: 'Zed', is_active: true, system_generated: false },
    { id: 'u-anna', name: 'Anna', is_active: true, system_generated: false },
    { id: 'u-supervisor', name: 'Supervisor', is_active: true, system_generated: true },
    { id: 'u-off', name: 'Old', is_active: false, system_generated: false },
  ];
  const x = setup({ language: 'pl', users });
  try {
    await flush();
    x.q('.access-manage').click(); await flush();
    assert.equal(x.qa('textarea').length, 0, 'no IDs to type');
    const list = x.q('[data-access-user-list="history-read"]');
    assert.equal(list.hidden, false, 'shown for "Wybrani użytkownicy"');
    const names = [...list.querySelectorAll('label')].map(label => label.textContent.trim());
    assert.deepEqual(names, ['Anna', 'Zed', 'u-gone (nie ma już takiego użytkownika)']);
    assert.equal(x.q('[data-access-user-list="diagnostics-read"]').hidden, true, 'hidden for other modes');
    const select = x.q('[data-access-rule="diagnostics-read"]');
    select.value = 'selected_users'; select.dispatchEvent(new x.dom.window.Event('change'));
    assert.equal(x.q('[data-access-user-list="diagnostics-read"]').hidden, false);
    x.q('[data-access-user-list="diagnostics-read"] input[value="u-zed"]').checked = true;
    x.q('[data-access-user-list="history-read"] input[value="u-gone"]').checked = false;
    x.q('.access-save').click(); await flush();
    const write = x.calls.find(call => call.type === 'ha_device_health/policy/set');
    assert.deepEqual(JSON.parse(JSON.stringify(write.policy.features.history.read)), { mode: 'selected_users', user_ids: ['u-anna'] });
    assert.deepEqual(JSON.parse(JSON.stringify(write.policy.features.diagnostics.read)), { mode: 'selected_users', user_ids: ['u-zed'] });
  } finally { x.dom.window.close(); }
});

test('without the users list the IDs are typed with where Home Assistant shows them', async () => {
  const x = setup({ language: 'pl', users: new Error('unauthorized') });
  try {
    await flush();
    x.q('.access-manage').click(); await flush();
    assert.equal(x.q('[data-access-users="history-read"]').value, 'u-anna\nu-gone');
    assert.match(x.q('[data-access-users-for="history-read"]').textContent, /w menu Ustawienia → Osoby → zakładka Użytkownicy/);
  } finally { x.dom.window.close(); }
});

test('Polish texts say „nieznany” and „niedostępne”, never the raw states', async () => {
  const x = setup({ language: 'pl' });
  try {
    await flush();
    for (const key of ['eventNote', 'reported_unknown', 'reported_unavailable']) assert.doesNotMatch(x.card._ht(key), /unknown|unavailable/, key);
    assert.doesNotMatch(read(SOURCES[0]).match(/Tylko od jednej zapisanej obserwacji[^']*'/)[0], /unknown|unavailable/);
  } finally { x.dom.window.close(); }
});

for (const [lang, description] of [['pl', 'Stan urządzeń, poziom baterii i łączność'], ['en', 'Monitor device health, battery levels and connectivity']]) {
  test(`the card picker describes the card in the Home Assistant language (${lang})`, () => {
    const x = setup({ lang });
    try {
      const entry = x.dom.window.customCards.find(card => card.type === 'ha-device-health');
      assert.equal(entry.description, description);
    } finally { x.dom.window.close(); }
  });
}

// The integration threshold wins over the card's battery_warning; the editor says so.
for (const source of SOURCES) {
  test(`${source}: the card editor tells an administrator that the card threshold is not used`, async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
    try {
      dom.window.eval(read(source));
      const editorFor = async ({ language = 'pl', admin = true, config, integration = true }) => {
        const editor = dom.window.document.createElement('ha-device-health-editor');
        dom.window.document.body.append(editor);
        editor.setConfig({ type: 'custom:ha-device-health', ...config });
        editor.hass = { language, areas: {}, user: { id: 'u', is_admin: admin }, connection: {},
          config: { components: integration ? ['ha_device_health'] : [] },
          callWS: async ({ type }) => type === 'ha_device_health/access' ? { status: 'active', battery_threshold: 20 } : null };
        await flush();
        return editor;
      };
      const note = editor => editor.shadowRoot.querySelector('.dh-threshold-note')?.textContent || null;
      let editor = await editorFor({ config: { battery_warning: 30 } });
      assert.equal(note(editor), 'Próg z karty (30%) jest pomijany: obowiązuje próg integracji 20%, ustawiany w menu Ustawienia → Urządzenia oraz usługi → Device Health → Konfiguruj.');
      editor.setConfig({ type: 'custom:ha-device-health', battery_warning: 20 });
      assert.equal(note(editor), null, 'the same value: nothing to say');
      editor.setConfig({ type: 'custom:ha-device-health', battery_warning: 45 });
      assert.match(note(editor), /\(45%\)/, 'follows a changed value');
      editor = await editorFor({ language: 'en', config: { battery_warning: 30 } });
      assert.equal(note(editor), "The card's threshold (30%) is not used: the integration threshold of 20% applies, set in Settings → Devices & services → Device Health → Configure.");
      assert.equal(note(await editorFor({ config: {} })), null, 'no battery_warning in YAML');
      assert.equal(note(await editorFor({ admin: false, config: { battery_warning: 30 } })), null, 'administrators only');
      assert.equal(note(await editorFor({ integration: false, config: { battery_warning: 30 } })), null, 'the card on its own uses its value');
    } finally { dom.window.close(); }
  });
}
