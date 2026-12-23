// 5.4.4: a held Enter key, a second tap and a control that goes away, in a real browser.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
let chromium; try { ({ chromium } = require(process.env.DH_PLAYWRIGHT_CORE || 'playwright-core')); } catch (_) {}
const executablePath = process.env.DH_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const skip = !(chromium && existsSync(executablePath));
const SOURCE = readFileSync(process.env.DH_CARD || join(__dirname, '..', 'ha-device-health.js'), 'utf8');

async function withCard(config, run, setup = {}) {
  const browser = await chromium.launch({ headless: true, executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    await page.route('http://card.test/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"></body>' }));
    await page.goto('http://card.test/');
    await page.addScriptTag({ content: SOURCE });
    await page.evaluate(async ({ config, setup }) => {
      const at = new Date(Date.now() - 9e6).toISOString(), state = (id, value, attributes = {}) => [id, { entity_id: id, state: value, last_changed: at, last_updated: at, attributes }];
      const names = ['a', 'b', 'c', 'd'], allowed = { diagnostics: { visible: true, read: true }, history: { visible: true, read: true }, actions: { visible: true, read: true, execute: true } };
      window.calls = [];
      const later = value => new Promise(resolve => setTimeout(resolve, 15, value));
      const reply = { 'ha_device_health/access': { status: 'active', revision: 0, can_manage: true, entry_id: 'e', features: allowed, battery_threshold: 20, totals: true },
        'config/entity_registry/list': [{ entity_id: 'device_tracker.a', device_id: 'a', platform: 'router' }, ...names.map(id => ({ entity_id: `sensor.${id}_battery`, device_id: id, platform: 'zha' }))], 'config/device_registry/list': names.map(id => ({ id, name: `Device ${id}`, connections: [['mac', id]] })),
        'config/auth/list': [], 'ha_device_health/policy/get': { policy: { schema: 1, features: {} }, revision: 0 }, 'ha_device_health/policy/set': { revision: 1 },
        'ha_device_health/notifications/get': { settings: {}, notify_services: ['phone'] }, 'ha_device_health/notifications/set': {}, 'ha_device_health/notifications/test': { delivered: ['phone'] }, 'lovelace/dashboards/list': [] };
      const hass = { language: 'en', states: Object.fromEntries([state('device_tracker.a', 'home', { source_type: 'router' }), ...names.map(id => state(`sensor.${id}_battery`, '5', { device_class: 'battery', unit_of_measurement: '%' }))]), areas: {}, entities: {}, panels: {}, user: { id: 'u', is_admin: true },
        config: { components: ['ha_device_health'], time_zone: 'UTC', version: '2026.12.2' }, connection: { connected: true, addEventListener() {}, removeEventListener() {}, subscribeEvents: async () => () => {}, subscribeMessage: async () => () => {} },
        callApi: async (method, path) => { calls.push(`${method} ${path}`); await later(); if (method === 'get') throw { status_code: 404 }; }, callService: async (domain, service) => { calls.push(`${domain}.${service}`); await later(); },
        callWS: async message => { calls.push(message.type); await later(); if (setup.fail === message.type && !window.repaired) throw new Error('x'); return reply[message.type]; } };
      const card = document.createElement('ha-device-health');
      card.setConfig({ show_help: false, show_support: false, ...config });
      document.body.append(card); card.hass = hass; window.card = card;
      await new Promise(resolve => setTimeout(resolve, 200));
      if (!config.variant) card.setActiveTab(setup.tab || 'alerts');
    }, { config, setup });
    const button = selector => page.locator('ha-device-health').first().locator(selector).first();
    const x = { page, button,
      count: type => page.evaluate(type => window.calls.filter(item => item.includes(type)).length, type),
      dialog: () => page.evaluate(() => Boolean(document.querySelector('ha-tools-full-card-dialog-v1, [data-ha-tools-placement]') || window.card.shadowRoot.querySelector('.automation-dialog'))),
      // Enter held for about a second, as a keyboard repeats it.
      async hold(selector) { await button(selector).focus(); for (let i = 0; i < 20; i += 1) { await page.keyboard.down('Enter'); await page.waitForTimeout(40); } await page.keyboard.up('Enter'); await page.waitForTimeout(150); },
      // Two taps on the same spot.
      async tapTwice(selector, gap) { const target = button(selector); await target.scrollIntoViewIfNeeded(); const box = await target.boundingBox(), at = [box.x + box.width / 2, box.y + box.height / 2]; await page.mouse.click(...at); await page.waitForTimeout(gap); await page.mouse.click(...at); await page.waitForTimeout(250); },
      focused: () => page.evaluate(() => { let node = document.activeElement; while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement; return node ? `${node.localName}.${node.className}` : ''; }) };
    await run(x);
  } finally { await browser.close(); }
}

const SAVES = [
  ['notification settings', 'ha_device_health/notifications/set', async x => { await x.button('.dh-notify-open').click(); await x.button('.dh-notify-save').waitFor(); await x.page.waitForTimeout(700); return '.dh-notify-save'; }],
  ['notification test', 'ha_device_health/notifications/test', async x => { await x.button('.dh-notify-open').click(); await x.button('.dh-notify-test').waitFor(); await x.page.waitForTimeout(700); return '.dh-notify-test'; }],
  ['feature access', 'ha_device_health/policy/set', async x => { await x.button('.access-manage').click(); await x.button('.access-save').waitFor(); await x.page.waitForTimeout(700); return '.access-save'; }],
  ['background automations', 'post config/automation/config/ha_device_health_battery_alert', async x => { await x.button('.background-alerts-generate').click(); await x.button('.automation-dialog-create').waitFor(); await x.page.waitForTimeout(700); return '.automation-dialog-create'; }],
];
for (const [name, call, open] of SAVES) {
  test(`held Enter runs once: ${name}`, { skip, timeout: 60000 }, () => withCard({}, async x => { await x.hold(await open(x)); assert.equal(await x.count(call), 1); }));
  for (const gap of [250, 400, 550]) test(`a second tap after ${gap} ms runs nothing: ${name}`, { skip, timeout: 60000 }, () => withCard({}, async x => {
    const selector = await open(x), before = await x.page.evaluate(() => window.calls.filter(item => item.includes('policy/get')).length); await x.tapTwice(selector, gap);
    assert.equal(await x.count(call), 1); assert.equal(await x.count('policy/get'), before); }));
}
for (const variant of ['tile', 'button', 'compact']) {
  test(`held Enter opens the card window and leaves it open (${variant})`, { skip, timeout: 60000 }, () => withCard({ variant }, async x => { await x.hold('[data-hat-open]'); assert.equal(await x.dialog(), true); }));
  for (const gap of [250, 550]) test(`a second tap after ${gap} ms leaves the card window as it opened (${variant})`, { skip, timeout: 60000 }, () => withCard({ variant }, async x => {
    // The small card lies where the window's close button appears.
    await x.page.evaluate(() => { document.body.style.paddingTop = '4px'; }); const box = await x.button('[data-hat-open]').boundingBox();
    const at = [Math.min(366, box.x + box.width - 4), 24]; await x.page.mouse.click(...at); await x.page.waitForTimeout(gap); await x.page.mouse.click(...at); await x.page.waitForTimeout(200); assert.equal(await x.dialog(), true); }));
}
test('held Enter opens the automation preview and leaves it open', { skip, timeout: 60000 }, () => withCard({}, async x => { await x.hold('.background-alerts-generate'); assert.equal(await x.dialog(), true); }));
test('held Enter opens "Add to my dashboard" and leaves it open', { skip, timeout: 60000 }, () => withCard({}, async x => { await x.hold('[data-device-dashboard-footer] button'); assert.equal(await x.dialog(), true); }));
test('held Enter hides one alert', { skip, timeout: 60000 }, () => withCard({}, async x => { const left = () => x.button('.alert-dismiss').page().locator('ha-device-health .alert-dismiss').count(); const before = await left(); await x.hold('.alert-dismiss'); assert.equal(await left(), before - 1); }));
test('a second tap hides no other alert', { skip, timeout: 60000 }, () => withCard({}, async x => { const left = () => x.page.locator('ha-device-health .alert-dismiss').count(); const before = await left(); await x.tapTwice('.alert-dismiss', 400); assert.equal(await left(), before - 1); }));
for (const [name, selector, config, setup] of [['the tip', '.intro-dismiss', { show_help: true }], ['the support line', '.support-dismiss', { show_support: true }],
  ['an alert', '.alert-dismiss', {}], ['Cancel in feature access', '.access-cancel', {}], ['Close in notifications', '.dh-notify-close', {}], ['Retry of the device list', '.registry-retry', {}, { fail: 'config/device_registry/list' }]]) {
  test(`keyboard focus stays in the card after ${name} goes away`, { skip, timeout: 60000 }, () => withCard(config, async x => {
    if (selector === '.access-cancel') await x.button('.access-manage').click(); if (selector === '.dh-notify-close') await x.button('.dh-notify-open').click();
    await x.button(selector).waitFor(); await x.page.waitForTimeout(700); await x.page.evaluate(() => { window.repaired = true; }); await x.button(selector).focus(); await x.page.keyboard.press('Enter'); await x.page.waitForTimeout(300);
    assert.equal(await x.button(selector).count() === 0 || selector === '.alert-dismiss', true, 'gone'); assert.doesNotMatch(await x.focused(), /^(body|ha-device-health)?\.?$/); }, setup));
}
test('a later tap saves again', { skip, timeout: 60000 }, () => withCard({}, async x => { await x.tapTwice(await SAVES[0][2](x), 900); assert.equal(await x.count('notifications/set'), 2); }));
test('a small card keeps its own double tap', { skip, timeout: 60000 }, () => withCard({ variant: 'tile', tap_target: 'none', double_tap_action: 'full' }, async x => { await x.tapTwice('[data-hat-open]', 120); assert.equal(await x.dialog(), true); }));
