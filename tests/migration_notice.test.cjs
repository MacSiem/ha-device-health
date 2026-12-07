'use strict';
// 5.4.2: nothing to migrate. The Dashboard (card-only) install is a complete
// installation and the integration settles the card source by itself, so the
// card shows no migration, card-only or double-load notice to anyone, links to
// no README steps or Repairs and writes no notice keys.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const OWN = '/ha_device_health/ha-device-health.js?v=5.4.2';
const HACS = '/hacsfiles/ha-device-health/ha-device-health.js?hacstag=1181';
const ACCESS = { status: 'active', revision: 1, can_manage: true, entry_id: 'entry', totals: true,
  features: { diagnostics: { visible: true, read: true }, history: { visible: true, read: true }, actions: { visible: true, read: true, execute: true } } };
const flush = async () => { for (let i = 0; i < 8; i += 1) await new Promise(resolve => setTimeout(resolve, 0)); };

function setup(source, { scripts = [OWN], entries = [] } = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://qa.invalid/lovelace/0', virtualConsole: new VirtualConsole() });
  const doc = dom.window.document;
  // Resource <script> elements as Home Assistant adds them (not executed by jsdom).
  for (const src of scripts) { const s = doc.createElement('script'); s.type = 'module-qa'; s.setAttribute('src', src); doc.head.append(s); }
  dom.window.performance.getEntriesByType = type => type === 'resource' ? entries.map(name => ({ name })) : [];
  dom.window.eval(readFileSync(join(__dirname, '..', source), 'utf8'));
  const connection = { connected: true, subscribeMessage: async () => () => {}, subscribeEvents: async () => () => {} };
  const hass = { language: 'en', themes: {}, states: {}, areas: {}, connection,
    user: { id: 'qa', is_admin: true, is_active: true }, config: { components: ['ha_device_health'], version: '2026.12.0' },
    callWS: async message => message.type === 'ha_device_health/access' ? ACCESS : [] };
  const mount = async (h = hass) => {
    const card = doc.createElement('ha-device-health'); card.setConfig({ show_support: false }); doc.body.append(card);
    card.hass = h; await flush(); return card;
  };
  return { dom, doc, hass, mount };
}
const notice = card => card.shadowRoot.querySelector('.migration-notice');

for (const source of ['ha-device-health.js', 'custom_components/ha_device_health/www/ha-device-health.js']) {
  test(`${source}: no notice when the card loads only from the integration`, async () => {
    const f = setup(source);
    try {
      const card = await f.mount();
      assert.ok(card.shadowRoot.querySelector('.tabs'), 'the full card is rendered');
      assert.equal(notice(card), null);
    } finally { f.dom.window.close(); }
  });

  test(`${source}: no notice for anyone, with or without the integration, and with a second copy loaded`, async () => {
    const copies = [
      { scripts: [OWN] },
      { scripts: [OWN, HACS] },
      { scripts: [HACS] },
      { scripts: ['/local/community/ha-device-health/ha-device-health.js?v=5.4.1'] },
      { scripts: [OWN, '/local/ha-device-health.js'] },
      { scripts: [OWN, '/local/scoped/ha-tools-wrapper.js'], entries: ['http://qa.invalid/local/community/ha-device-health/ha-device-health.js'] },
    ];
    for (const options of copies) {
      const f = setup(source, options);
      try {
        for (const components of [['ha_device_health', 'lovelace'], ['lovelace', 'history']]) {
          for (const user of [{ id: 'qa', is_admin: true, is_active: true }, { id: 'member', is_admin: false, is_active: true }]) {
            for (const language of ['en', 'pl']) {
              const card = await f.mount({ ...f.hass, language, user, config: { ...f.hass.config, components } });
              const label = JSON.stringify({ options, components, user: user.id, language });
              assert.ok(card.shadowRoot.querySelector('.tabs'), `${label}: the full card is rendered`);
              assert.equal(notice(card), null, label);
              assert.equal(card.shadowRoot.querySelector('.migration-dismiss, .migration-link, a[href="/config/repairs"]'), null, label);
              assert.doesNotMatch(card.shadowRoot.textContent, /HACS installed only the card|HACS zainstalował tylko kartę|also loads from|ładuje się też z|Switch the Device Health resource|Przełącz zasób Device Health|migrat|Migrac/i, label);
            }
          }
        }
        const keys = [];
        for (let i = 0; i < f.dom.window.localStorage.length; i += 1) keys.push(f.dom.window.localStorage.key(i));
        assert.deepEqual(keys.filter(key => key.includes('notice')), [], 'no notice keys are written');
      } finally { f.dom.window.close(); }
    }
  });

  test(`${source}: card only: no integration requests and no access errors in full, button and tile`, async () => {
    const f = setup(source, { scripts: [HACS] });
    const calls = [];
    const cardOnly = { ...f.hass, config: { ...f.hass.config, components: ['lovelace', 'history'] },
      callWS: async message => { calls.push(message.type); if (String(message.type).startsWith('ha_device_health/')) throw Object.assign(Error('Unknown command.'), { code: 'unknown_command' }); return []; },
      connection: { ...f.hass.connection, subscribeMessage: async (_cb, message) => { calls.push(message?.type); return () => {}; } } };
    try {
      for (const admin of [true, false]) {
        for (const variant of [null, 'button', 'tile']) {
          const card = f.doc.createElement('ha-device-health');
          card.setConfig(variant ? { show_support: false, variant } : { show_support: false });
          f.doc.body.append(card);
          card.hass = { ...cardOnly, user: { id: admin ? 'qa' : 'member', is_admin: admin, is_active: true } };
          await flush();
          const text = card.shadowRoot.textContent;
          assert.doesNotMatch(text, /Checking access|Diagnostics access is unavailable|Unknown command|access_timeout|Retry/, `${admin} ${variant}`);
          assert.equal(card.shadowRoot.querySelector('.access-container'), null, `${admin} ${variant}`);
          if (variant === null) assert.ok(card.shadowRoot.querySelector('.tabs'), `${admin}: the full card renders`);
          else assert.equal(card._layout?.variant, variant, 'the small size renders');
          assert.ok(text.trim().length > 0, `${admin} ${variant}: renders content`);
        }
      }
      assert.deepEqual(calls.filter(type => String(type).startsWith('ha_device_health/')), [], 'no integration commands without the integration');
    } finally { f.dom.window.close(); }
  });

  test(`${source}: user settings use the same storage keys with and without the integration`, async () => {
    // Card configuration lives in the dashboard YAML/storage and the browser's
    // localStorage; neither depends on the integration, so moving from the
    // Dashboard install to the Integration keeps them.
    const seen = {};
    for (const components of [['lovelace'], ['lovelace', 'ha_device_health']]) {
      const f = setup(source, { scripts: [OWN] });
      try {
        const storage = f.dom.window.localStorage;
        storage.setItem('ha-intro-dismissed-ha-device-health', '1');
        storage.setItem('ha-device-health-support-dismissed', '1');
        storage.setItem('ha-device-health-card-only-notice-v1-dismissed', '1');
        const card = await f.mount({ ...f.hass, config: { ...f.hass.config, components } });
        assert.equal(card.shadowRoot.querySelector('.intro-banner'), null, `${components}: intro dismissal kept`);
        assert.equal(notice(card), null);
        const tabs = [...card.shadowRoot.querySelectorAll('.tabs button[data-tab]')];
        tabs[tabs.length - 1].click();
        await flush();
        const keys = [];
        for (let i = 0; i < storage.length; i += 1) keys.push(storage.key(i));
        seen[components.join()] = keys.filter(key => !key.includes('notice')).sort();
      } finally { f.dom.window.close(); }
    }
    const [cardOnly, integration] = Object.values(seen);
    assert.deepEqual(cardOnly, integration);
    assert.ok(cardOnly.length >= 3, JSON.stringify(cardOnly));
  });
}
