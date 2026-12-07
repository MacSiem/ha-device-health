'use strict';
// A card configured without `variant` (the full card) renders exactly as
// Device Health 5.4.0. The golden file was written from the released 5.4.0
// card by tests/helpers/no_variant_render.cjs with a stopped clock and a pinned
// time zone; the version string is the only part replaced there.
// 5.4.1 changes are named below and applied before comparing; anything else
// that differs fails the test.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { renderNoVariant } = require('./helpers/no_variant_render.cjs');

const golden = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'no_variant_render_5.4.0.json'), 'utf8'));
const SOURCES = ['ha-device-health.js', 'custom_components/ha_device_health/www/ha-device-health.js'];

// 5.4.1 audit, Polish labels in sentence case, the grouping button says what it
// groups by, and the battery count uses real plural forms. [5.4.0, 5.4.1]
const RENAMED_LABELS = [
  ['>Zdrowie Urządzeń<', '>Stan urządzeń<'],
  ['>Group</button>', '>Group by area</button>'],
  ['>Grupuj</button>', '>Grupuj według obszaru</button>'],
  ['Podsumowanie Zdrowia Baterii: 2 urządzenie(ń) wymaga uwagi', 'Podsumowanie stanu baterii: 2 urządzenia wymagają uwagi'],
  ['Battery Health Summary: 2 device(s) need attention', 'Battery Health Summary: 2 devices need attention'],
];
// 5.4.1 audit, the tab bar is a tablist with one selected tab in the Tab order.
// These attributes are checked, then removed from the current render.
const TABLIST = / role="tablist" aria-label="(?:Device Health tabs|Zakładki Device Health)"/g;
const TAB = /(<button class="tab-btn (active|)" data-tab="[a-z]+") role="tab" aria-selected="(true|false)" tabindex="(0|-1)"/g;

for (const file of SOURCES) {
  test(`${file}: cards without variant render as 5.4.0 apart from the named 5.4.1 changes (DOM, grid and card size)`, () => {
    const now = renderNoVariant(readFileSync(join(__dirname, '..', file), 'utf8'));
    assert.deepEqual(now.map(row => row.name), golden.map(row => row.name));
    for (const [index, expected] of golden.entries()) {
      let html = now[index].html;
      assert.equal((html.match(TABLIST) || []).length, 1, `${expected.name}: one tablist`);
      let tabs = 0;
      html = html.replace(TAB, (match, start, active, selected, tabindex) => {
        tabs++;
        assert.equal(selected, String(active === 'active'), `${expected.name}: aria-selected follows the active tab`);
        assert.equal(tabindex, active === 'active' ? '0' : '-1', `${expected.name}: only the selected tab is in the Tab order`);
        return start;
      }).replace(TABLIST, '');
      assert.ok(tabs >= 2, `${expected.name}: tabs carry role="tab"`);
      let before = expected.html;
      for (const [old, renamed] of RENAMED_LABELS) before = before.split(old).join(renamed);
      assert.deepEqual(now[index].grid, expected.grid, expected.name);
      assert.equal(now[index].size, expected.size, expected.name);
      assert.equal(html, before, expected.name);
    }
  });
}
