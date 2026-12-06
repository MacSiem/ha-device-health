const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

function fixture() {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.eval(readFileSync(join(__dirname, '..', 'ha-device-health.js'), 'utf8'));
  return dom;
}

test('editor locale changes relabel the form without rewriting the authored config or emitting events', () => {
  const dom = fixture();
  try {
    const editor = dom.window.document.createElement('ha-device-health-editor');
    editor.setConfig({ title: 'Draft <img> {id} $&', battery_warning: 0, battery_critical: 2, show_support: false });
    dom.window.document.body.append(editor);
    const events = [];
    editor.addEventListener('config-changed', event => events.push(JSON.stringify(event.detail.config)));
    editor.hass = { language: 'en' };
    const form = editor.shadowRoot.querySelector('ha-form');
    const config = JSON.stringify(editor._config);
    assert.equal(form.computeLabel({ name: 'title' }), 'Title');
    assert.equal(form.computeLabel({ name: 'battery_warning' }), 'Battery warning %');
    editor.hass = { language: 'pl' };
    assert.equal(editor.shadowRoot.querySelector('ha-form'), form, 'the form element is kept');
    assert.deepEqual(['title', 'battery_warning', 'battery_critical', 'variant', 'default_tab', 'tap_target', 'area_id', 'show_help', 'show_support', 'tabs'].map(name => form.computeLabel({ name })),
      ['Tytuł', 'Ostrzeżenie baterii (%)', 'Krytyczny poziom baterii (%)', 'Rozmiar karty', 'Pierwsza zakładka', 'Akcja dotknięcia', 'Obszar', 'Pokaż pomoc', 'Pokaż wsparcie (administrator)', 'Widoczne zakładki']);
    assert.equal(form.data.title, 'Draft <img> {id} $&');
    assert.equal(form.data.battery_warning, 0);
    assert.equal(JSON.stringify(editor._config), config);
    assert.equal(events.length, 0);
    assert.equal(editor.shadowRoot.querySelector('img'), null);
    editor.hass = { language: 'en' };
    assert.equal(form.computeLabel({ name: 'title' }), 'Title');
    assert.equal(JSON.stringify(editor._config), config);
    assert.equal(events.length, 0);
  } finally { dom.window.close(); }
});

test('unconfigured panel and fresh stub follow HA locale without rewriting explicitly authored titles', () => {
  const dom = fixture();
  try {
    const card = dom.window.document.createElement('ha-device-health');
    card._registryLoadedAt = Date.now();
    card.hass = { language: 'pl', states: {} };
    assert.equal(card.shadowRoot.querySelector('.card-header').textContent, 'Zdrowie Urządzeń');
    card.setConfig(card.constructor.getStubConfig());
    assert.equal(card.shadowRoot.querySelector('.hat-l-name').textContent, 'Zdrowie Urządzeń');
    card.hass = { language: 'en', states: {} };
    assert.equal(card.shadowRoot.querySelector('.hat-l-name').textContent, 'Device Health');
    card.setConfig({ title: 'Device Health' });
    card.hass = { language: 'pl', states: {} };
    assert.equal(card.shadowRoot.querySelector('.card-header').textContent, 'Device Health');
    card.setConfig({ title: '<img src=x> {name} $&' });
    assert.equal(card.shadowRoot.querySelector('.card-header').textContent, '<img src=x> {name} $&');
    assert.equal(card.shadowRoot.querySelector('.card-header img'), null);
  } finally { dom.window.close(); }
});

test('editor initializes Polish labels and an empty title without inserting a translated config value', () => {
  const dom = fixture();
  try {
    const editor = dom.window.document.createElement('ha-device-health-editor');
    editor.hass = { language: 'pl' }; editor.setConfig({ battery_warning: 30 });
    dom.window.document.body.append(editor);
    const form = editor.shadowRoot.querySelector('ha-form');
    assert.equal(form.data.title, undefined);
    assert.equal(form.computeLabel({ name: 'title' }), 'Tytuł');
    assert.equal(Object.hasOwn(editor._config, 'title'), false);
  } finally { dom.window.close(); }
});
