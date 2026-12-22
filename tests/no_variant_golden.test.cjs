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
const { contrastBack } = require('./helpers/contrast_544.cjs');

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
  // 5.4.3, Polish word order of the network totals.
  ['>Inne Urządzenia<', '>Inne urządzenia<'],
  ['>Zigbee Urządzenia<', '>Urządzenia Zigbee<'],
];
// 5.4.1 audit, the tab bar is a tablist with one selected tab in the Tab order.
// These attributes are checked, then removed from the current render.
const TABLIST = / role="tablist" aria-label="(?:Device Health tabs|Zakładki Device Health)"/g;
const TAB = /(<button class="tab-btn (active|)" data-tab="[a-z]+") role="tab" aria-selected="(true|false)" tabindex="(0|-1)"/g;
// 5.4.1 owner review, "Rozkład stanów" is a grid (label, count aligned right,
// bar from a common start). Its CSS block and the row markup are checked, then
// turned back into the 5.4.0 "Label: count" rows before comparing.
const DIST_CSS = /      \/\* Status distribution as a grid[^\n]*\n(?:      \.snapshot-distribution [^\n]*\n)+\n/;
const DIST_ROW = /<div class="dist-row"><span class="dist-label">([^<]*)<\/span><span class="dist-count">([^<]*)<\/span>(<meter class="dist-meter" min="0" max="\d+" value="\d+" aria-label="[^"]*"><\/meter>|<span class="dist-meter"><\/span>)<\/div>/g;
const DIST_GRID = /<div class="dist-grid">((?:<div><span>[^<]*<\/span>(?:<meter[^>]*><\/meter>)?<\/div>)*)<\/div><\/section>/g;
const distBack = html => html.replace(DIST_CSS, '')
  .replace(DIST_ROW, (match, label, count, meter) => `<div><span>${label}: ${count}</span>${meter.startsWith('<meter') ? meter.replace(' class="dist-meter"', '').replace(/ aria-label="[^"]*"/, '') : ''}</div>`)
  .replace(DIST_GRID, '$1</section>');
// 5.4.1 owner review, percentages follow the Home Assistant number format; in
// Polish that is a decimal comma and a no-break space before % ("50,0 %").
const PL_PERCENT = /(\d),(\d)&nbsp;%|(\d)&nbsp;%/g;
const percentBack = html => html.replace(PL_PERCENT, (match, a, b, c) => c ? `${c}%` : `${a}.${b}%`);

// 5.4.3, device problem notifications: the styles of the notification settings
// and the settings section in the Alerts tab are checked, then removed.
const NOTIFY_CSS = /\/\* dh-notify styles \*\/\n[\s\S]*?\/\* end dh-notify styles \*\/\n/;
const NOTIFY_SECTION = /<section class="dh-notify">[\s\S]*?<\/section>/;
// 5.4.3, selected users are chosen by name: the styles of that list are removed.
const ACCESS_USERS_CSS = /\/\* dh-access-users styles \*\/\n[\s\S]*?\/\* end dh-access-users styles \*\/\n/;
const notifyBack = (html, name) => {
  assert.equal((html.match(NOTIFY_CSS) || []).length, 1, `${name}: the notification styles`);
  return html.replace(NOTIFY_CSS, '').replace(NOTIFY_SECTION, '').replace(ACCESS_USERS_CSS, '');
};

// 5.4.3, a long battery name wraps to two lines and has its full name as a
// title: the new style block and the title are checked, then turned back.
const BATTERY_CSS_543 = `      .battery-name {
        font-size: 13px;
        font-weight: 500;
        color: var(--tc);
        overflow: hidden;
        overflow-wrap: anywhere;
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        line-clamp: 2;
      }`;
const BATTERY_CSS_540 = `      .battery-name {
        font-size: 13px;
        font-weight: 500;
        color: var(--tc);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }`;
const BATTERY_NAME = /<div class="battery-name" title="([^"]*)">([^<]*)<\/div>/g;
const batteryBack = (html, name) => {
  assert.equal(html.split(BATTERY_CSS_543).length, 2, `${name}: the two-line battery name style`);
  return html.replace(BATTERY_CSS_543, BATTERY_CSS_540).replace(BATTERY_NAME, (match, title, text) => {
    assert.equal(title, text.replace(/&lt;/g, '<').replace(/&gt;/g, '>'), `${name}: the battery title is the full name`);
    return `<div class="battery-name">${text}</div>`;
  });
};

// 5.4.3, alert times are Home Assistant's last_changed (not the stopped browser
// clock), without "GMT+1" and only the time for today. The new times are
// checked against the fixture's states, then both sides become a placeholder.
const NEW_ALERT_TIME = /(<div class="alert-(?:history-)?time"[^>]*>)<time datetime="([^"]+)">([^<]*)<\/time><\/div>/g;
const OLD_ALERT_TIME = /(<div class="alert-time">|<div style="font-size: 11px; color: var\(--ts\); margin-top: 2px;">)[^<]*<\/div>/g;
const alertTimeBack = (html, name) => html.replace(NEW_ALERT_TIME, (match, open, iso, text) => {
  assert.notEqual(iso, '2026-12-01T10:00:00.000Z', `${name}: the alert time is not the browser clock`);
  assert.doesNotMatch(text, /GMT|2026/, `${name}: today's alert shows only the time`);
  assert.equal(text, new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/Warsaw', hourCycle: 'h23' }), `${name}: the alert time`);
  return '<div>ALERT_TIME</div>';
});
const alertTimeOld = html => html.replace(OLD_ALERT_TIME, '<div>ALERT_TIME</div>');
// 5.4.3, other times (Devices tab, Recorder history) use the same format: no
// "GMT+1", only the time on the day of the stopped clock (2026-12-01).
const OLD_TIME = /(\d{2})\/(\d{2})\/(\d{4}), (\d{2}:\d{2}:\d{2}) GMT\+1/g;
const timeOld = html => html.replace(OLD_TIME, (match, month, day, year, clock) =>
  `${month}/${day}/${year}` === '12/01/2026' ? clock : `${Number(month)}/${Number(day)}/${year}, ${clock}`);

for (const file of SOURCES) {
  test(`${file}: cards without variant render as 5.4.0 apart from the named 5.4.1 changes (DOM, grid and card size)`, () => {
    const now = renderNoVariant(readFileSync(join(__dirname, '..', file), 'utf8'));
    assert.deepEqual(now.map(row => row.name), golden.map(row => row.name));
    for (const [index, expected] of golden.entries()) {
      let html = alertTimeBack(batteryBack(notifyBack(contrastBack(now[index].html, expected.name), expected.name), expected.name), expected.name);
      assert.equal((html.match(TABLIST) || []).length, 1, `${expected.name}: one tablist`);
      let tabs = 0;
      html = html.replace(TAB, (match, start, active, selected, tabindex) => {
        tabs++;
        assert.equal(selected, String(active === 'active'), `${expected.name}: aria-selected follows the active tab`);
        assert.equal(tabindex, active === 'active' ? '0' : '-1', `${expected.name}: only the selected tab is in the Tab order`);
        return start;
      }).replace(TABLIST, '');
      assert.equal((html.match(DIST_CSS) || []).length, 1, `${expected.name}: the distribution grid CSS`);
      if (/snapshot-distribution/.test(expected.html)) assert.equal((html.match(/<div class="dist-row">/g) || []).length, 4, `${expected.name}: four distribution rows`);
      if (/Polish/.test(expected.name)) assert.ok(!/\d%/.test(html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/ style="[^"]*"/g, '')), `${expected.name}: no Polish percentage without the space`);
      else assert.ok(!/&nbsp;%/.test(html), `${expected.name}: English percentages without a space`);
      html = percentBack(distBack(html));
      assert.ok(tabs >= 2, `${expected.name}: tabs carry role="tab"`);
      assert.doesNotMatch(html, /GMT[+-]\d/, `${expected.name}: no GMT offset`);
      let before = timeOld(alertTimeOld(expected.html));
      for (const [old, renamed] of RENAMED_LABELS) before = before.split(old).join(renamed);
      assert.deepEqual(now[index].grid, expected.grid, expected.name);
      assert.equal(now[index].size, expected.size, expected.name);
      assert.equal(html, before, expected.name);
    }
  });
}
