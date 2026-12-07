'use strict';
// HACS Dashboard → Integration notices, administrators only. 5.4.1: with the
// integration installed, the double-load notice shows while a copy of the card
// still loads from outside the integration (a HACS Dashboard resource, a manual
// /local copy or a wrapper that loads one); it names that copy and points to
// Settings → Repairs. Without the integration, the card-only notice links to the
// README migration steps. Each close button sits in the notice's top corner and
// each dismissal is remembered under its own key.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const OWN = '/ha_device_health/ha-device-health.js?v=5.4.1';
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

  test(`${source}: a HACS Dashboard copy shows the localized notice with the close button in its corner; dismissal is remembered`, async () => {
    const f = setup(source, { scripts: [OWN, HACS] });
    try {
      const card = await f.mount();
      let box = notice(card);
      assert.ok(box);
      assert.equal(box.getAttribute('data-notice'), 'double-load');
      assert.equal(box.textContent.replace('×', ''), 'The Device Health card also loads from /hacsfiles/ha-device-health/ha-device-health.js. Open Settings → Repairs and select “Switch the Device Health resource” – your cards keep working. Then remove the Dashboard entry in HACS.');
      assert.equal(box.querySelector('code').textContent, '/hacsfiles/ha-device-health/ha-device-health.js', 'names the copy without its query');
      let link = box.querySelector('a.migration-link');
      assert.equal(link.getAttribute('href'), '/config/repairs');
      assert.equal(link.getAttribute('target'), null, 'Repairs opens inside Home Assistant');
      assert.match(link.getAttribute('style'), /display:inline;min-height:0 !important;min-width:0 !important/, 'stays inline in the text');
      assert.match(box.getAttribute('style'), /position:relative;.*padding-inline-end:52px/);
      const close = box.querySelector('button.migration-dismiss');
      assert.equal(box.lastElementChild, close);
      assert.match(close.getAttribute('style'), /position:absolute;top:2px;inset-inline-end:2px;min-width:44px;min-height:44px/);
      assert.equal(close.getAttribute('aria-label'), 'Dismiss migration notice');
      assert.equal(close.textContent, '×');
      card.hass = { ...f.hass, language: 'pl' };
      box = notice(card);
      assert.equal(box.textContent.replace('×', ''), 'Karta Device Health ładuje się też z /hacsfiles/ha-device-health/ha-device-health.js. Otwórz Ustawienia → Naprawy i wybierz „Przełącz zasób Device Health” – karty działają dalej. Potem usuń wpis Dashboard w HACS.');
      link = box.querySelector('a.migration-link');
      assert.equal(link.getAttribute('href'), '/config/repairs');
      assert.equal(box.lastElementChild, box.querySelector('button.migration-dismiss'), 'the × stays last, in the corner');
      assert.equal(box.querySelector('button').getAttribute('aria-label'), 'Ukryj informację o migracji');
      box.querySelector('button').click();
      assert.equal(notice(card), null);
      assert.equal(f.dom.window.localStorage.getItem('ha-device-health-migration-notice-v3-dismissed'), '1');
      assert.equal(notice(await f.mount()), null, 'a new card remembers the dismissal');
      f.dom.window.localStorage.clear();
      assert.ok(notice(await f.mount()), 'back without the remembered dismissal');
    } finally { f.dom.window.close(); }
  });

  test(`${source}: closing the 5.4.0 notice (v2 key) does not hide the new actionable notice`, async () => {
    const f = setup(source, { scripts: [OWN, HACS] });
    try {
      f.dom.window.localStorage.setItem('ha-device-health-migration-notice-v2-dismissed', '1');
      assert.ok(notice(await f.mount()));
    } finally { f.dom.window.close(); }
  });

  test(`${source}: /local/community, a manual /local copy and a wrapper that loads one count as copies outside the integration`, async () => {
    for (const options of [
      { scripts: ['/local/community/ha-device-health/ha-device-health.js?v=5.4.0'] },
      { scripts: [OWN, '/local/ha-device-health.js'] },
      { scripts: [OWN, '/local/scoped/ha-device-health.js?lazy=20261018'] },
      { scripts: [OWN, '/local/scoped/ha-tools-wrapper.js'], entries: ['http://qa.invalid/local/community/ha-device-health/ha-device-health.js'] },
    ]) {
      const f = setup(source, options);
      try { assert.ok(notice(await f.mount()), JSON.stringify(options)); } finally { f.dom.window.close(); }
    }
    for (const options of [
      { scripts: [OWN, '/local/community/ha-device-health-extra/other-card.js'] },
      { scripts: [OWN], entries: ['http://qa.invalid' + OWN, 'http://qa.invalid/ha_device_health/ha-device-health.js?v=5.4.0'] },
    ]) {
      const f = setup(source, options);
      try { assert.equal(notice(await f.mount()), null, JSON.stringify(options)); } finally { f.dom.window.close(); }
    }
  });

  test(`${source}: household members and inactive administrators never see the notice`, async () => {
    const f = setup(source, { scripts: [HACS] });
    try {
      assert.equal(notice(await f.mount({ ...f.hass, user: { id: 'member', is_admin: false, is_active: true } })), null);
      assert.equal(notice(await f.mount({ ...f.hass, user: { id: 'old-admin', is_admin: true, is_active: false } })), null);
      assert.ok(notice(await f.mount()));
    } finally { f.dom.window.close(); }
  });

  test(`${source}: the path of the copy is shown as text`, async () => {
    const f = setup(source, { scripts: [OWN, '/local/a<b>/ha-device-health.js'] });
    try {
      const box = notice(await f.mount());
      assert.equal(box.querySelector('code').textContent, '/local/a<b>/ha-device-health.js');
      assert.equal(box.querySelector('b'), null, 'the path is text, not markup');
    } finally { f.dom.window.close(); }
  });

  test(`${source}: card only (no integration): administrators see the installation notice with the README link; its dismissal is separate`, async () => {
    const f = setup(source, { scripts: [HACS] });
    const cardOnly = { ...f.hass, config: { ...f.hass.config, components: ['lovelace', 'history'] } };
    try {
      const card = await f.mount(cardOnly);
      assert.ok(card.shadowRoot.querySelector('.tabs'), 'the full card is rendered');
      let box = notice(card);
      assert.equal(box.getAttribute('data-notice'), 'card-only');
      assert.equal(box.textContent.replace('×', ''), 'The Device Health integration is not installed – HACS installed only the card. The card keeps working; see “Migrating from the Dashboard install with no downtime” in the README.');
      let link = box.querySelector('a.migration-link');
      assert.equal(link.getAttribute('href'), 'https://github.com/MacSiem/ha-device-health#migrating-from-the-dashboard-card-only-install--no-downtime');
      assert.equal(link.getAttribute('target'), '_blank');
      assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
      assert.equal(box.lastElementChild, box.querySelector('button.migration-dismiss'));
      assert.equal(box.querySelector('button').getAttribute('aria-label'), 'Dismiss installation notice');
      card.hass = { ...cardOnly, language: 'pl' };
      box = notice(card);
      assert.equal(box.textContent.replace('×', ''), 'Integracja Device Health nie jest zainstalowana – HACS zainstalował tylko kartę. Karta działa dalej; kroki są w README: „Migracja z instalacji Dashboard bez przerwy”.');
      assert.equal(box.querySelector('a').getAttribute('href'), 'https://github.com/MacSiem/ha-device-health#migracja-z-instalacji-dashboard-sama-karta--bez-przerwy');
      assert.equal(box.querySelector('button').getAttribute('aria-label'), 'Ukryj informację o instalacji');
      // Household members and inactive administrators see nothing.
      assert.equal(notice(await f.mount({ ...cardOnly, user: { id: 'member', is_admin: false, is_active: true } })), null);
      assert.equal(notice(await f.mount({ ...cardOnly, user: { id: 'old-admin', is_admin: true, is_active: false } })), null);
      // Separate keys: closing one notice leaves the other.
      f.dom.window.localStorage.setItem('ha-device-health-migration-notice-v3-dismissed', '1');
      assert.ok(notice(await f.mount(cardOnly)), 'the double-load dismissal does not hide the card-only notice');
      f.dom.window.localStorage.clear();
      box = notice(card);
      box.querySelector('button').click();
      assert.equal(notice(card), null);
      assert.equal(f.dom.window.localStorage.getItem('ha-device-health-card-only-notice-v1-dismissed'), '1');
      assert.equal(f.dom.window.localStorage.getItem('ha-device-health-migration-notice-v3-dismissed'), null);
      assert.equal(notice(await f.mount(cardOnly)), null, 'a new card remembers the dismissal');
      assert.ok(notice(await f.mount()), 'with the integration the double-load notice still shows');
    } finally { f.dom.window.close(); }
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
