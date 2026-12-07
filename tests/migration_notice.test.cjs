'use strict';
// HACS Dashboard → Integration notice. 5.4.1: administrators only, with the
// integration installed, and only while a copy of the card still loads from
// outside the integration (a HACS Dashboard resource, a manual /local copy or a
// wrapper that loads one). It links to the README steps that remove that copy;
// the close button sits in the notice's top corner and the dismissal is remembered.
// Before 5.4.1 the notice was shown to administrators WITHOUT the integration.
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
      assert.equal(box.textContent.replace('×', ''), 'The Device Health card also loads from the old HACS (Dashboard) resource. The integration provides the card itself — follow “Moving from the Dashboard card to the Integration” in the README so the card loads only once.');
      let link = box.querySelector('a.migration-link');
      assert.equal(link.getAttribute('href'), 'https://github.com/MacSiem/ha-device-health#moving-from-the-dashboard-card-to-the-integration');
      assert.equal(link.getAttribute('target'), '_blank');
      assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
      assert.match(link.getAttribute('style'), /display:inline;min-height:0 !important;min-width:0 !important/, 'stays inline in the text');
      assert.match(box.getAttribute('style'), /position:relative;.*padding-inline-end:52px/);
      const close = box.querySelector('button.migration-dismiss');
      assert.equal(box.lastElementChild, close);
      assert.match(close.getAttribute('style'), /position:absolute;top:2px;inset-inline-end:2px;min-width:44px;min-height:44px/);
      assert.equal(close.getAttribute('aria-label'), 'Dismiss migration notice');
      assert.equal(close.textContent, '×');
      card.hass = { ...f.hass, language: 'pl' };
      box = notice(card);
      assert.equal(box.textContent.replace('×', ''), 'Karta Device Health ładuje się też ze starego zasobu HACS (Dashboard). Integracja dostarcza kartę sama — wykonaj kroki „Przejście z karty Dashboard na integrację” z README, żeby karta ładowała się tylko raz.');
      link = box.querySelector('a.migration-link');
      assert.equal(link.getAttribute('href'), 'https://github.com/MacSiem/ha-device-health#przej%C5%9Bcie-z-karty-dashboard-na-integracj%C4%99');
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

  test(`${source}: without the integration installed there is no second copy to remove, so no notice`, async () => {
    const f = setup(source, { scripts: [HACS] });
    try {
      const card = await f.mount({ ...f.hass, config: { ...f.hass.config, components: [] } });
      assert.ok(card.shadowRoot.querySelector('.tabs'));
      assert.equal(notice(card), null);
      assert.ok(notice(await f.mount()));
    } finally { f.dom.window.close(); }
  });
}
