'use strict';
// The shared card layout module is a byte copy of ha-tools-shared; both shipped
// cards carry its factory between markers and record the source hash.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const files = ['ha-device-health.js', 'custom_components/ha_device_health/www/ha-device-health.js'];

test('both card bundles carry the exact shared card layout factory and its hash', () => {
  const layout = fs.readFileSync(path.join(root, 'shared', 'ha-tools-card-layout.js'));
  const canonical = layout.toString('utf8').split('// Node tests use the canonical factory;')[0].trimEnd();
  const sha = crypto.createHash('sha256').update(layout).digest('hex');
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const start = '// HA_CARD_LAYOUT_START\n', end = '\n// HA_CARD_LAYOUT_END';
    assert.equal(source.split(start).length, 2, `${file}: one card layout marker`);
    assert.equal(source.split(start)[1].split(end)[0], canonical, `${file}: card layout must be the canonical factory`);
    const recorded = source.match(/^\/\/ Provenance: ha-tools-shared shared\/ha-tools-card-layout\.js 1\.0\.3 SHA256 ([0-9a-f]{64})\n\/\/ HA_CARD_LAYOUT_START$/m);
    assert.ok(recorded, `${file}: provenance line`);
    assert.equal(recorded[1], sha, `${file}: provenance hash`);
  }
});
