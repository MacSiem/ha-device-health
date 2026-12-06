"""Every place that names the release version must agree."""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "custom_components/ha_device_health"


def manifest_version():
    return json.loads((COMPONENT / "manifest.json").read_text(encoding="utf-8"))["version"]


class VersionConsistencyTest(unittest.TestCase):
    def test_versions_match_the_manifest(self):
        version = manifest_version()
        self.assertRegex(version, r"^\d+\.\d+\.\d+$")
        frontend = (COMPONENT / "frontend.py").read_text(encoding="utf-8")
        self.assertEqual(re.search(r'^VERSION = "([^"]+)"$', frontend, re.M).group(1), version)
        changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
        # "Unreleased" until the release commit dates the entry and the card banner.
        first = re.search(r"^## (\S+) \((\d{4}-\d{2}-\d{2}|Unreleased)\)$", changelog, re.M)
        self.assertIsNotNone(first)
        self.assertEqual(first.group(1), version)
        for card in (ROOT / "ha-device-health.js", COMPONENT / "www/ha-device-health.js"):
            header = card.read_text(encoding="utf-8").splitlines()[0]
            self.assertIn(f"ha-device-health v{version} ({first.group(2)})", header, card)
        for path in (ROOT / "README.md", ROOT / "tests/test_frontend_delivery.py", ROOT / "tests_ha/test_integration.py"):
            urls = re.findall(r"/ha_device_health/ha-device-health\.js\?v=([0-9.]+)", path.read_text(encoding="utf-8"))
            self.assertTrue(urls, path)
            self.assertEqual(set(urls), {version}, path)

    def test_bundled_card_is_the_dashboard_card(self):
        self.assertEqual((ROOT / "ha-device-health.js").read_bytes(),
                         (COMPONENT / "www/ha-device-health.js").read_bytes())


if __name__ == "__main__":
    unittest.main()
