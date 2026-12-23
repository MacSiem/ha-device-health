"""5.4.2: the card source is settled automatically, so there is no migration repair.

The 5.3-5.4.1 issue ``legacy_card_resource`` is deleted when Home Assistant
starts; no repair flow, platform or translation for it remains. The only issue
(5.4.4) says that the saved access settings are damaged.
"""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "custom_components/ha_device_health"


class NoMigrationRepairTest(unittest.TestCase):
    def test_no_repair_flow_or_translations(self):
        self.assertFalse((COMPONENT / "repairs.py").exists())
        for language in ("en", "pl"):
            strings = json.loads((COMPONENT / "translations" / f"{language}.json").read_text(encoding="utf-8"))
            self.assertEqual(set(strings["issues"]), {"damaged_access_settings"}, language)
            self.assertEqual(set(strings["issues"]["damaged_access_settings"]), {"title", "description"}, language)
        for path in COMPONENT.glob("*.py"):
            source = path.read_text(encoding="utf-8")
            created = source.count("async_create_issue(")
            self.assertEqual(created, source.count("async_create_issue(hass, DOMAIN, DAMAGED_ACCESS_ISSUE,"), path)
            self.assertNotIn("switch_legacy", source, path)

    def test_the_retired_issue_is_deleted_on_start_and_removal(self):
        source = (COMPONENT / "__init__.py").read_text(encoding="utf-8")
        self.assertRegex(source, r'_RETIRED_ISSUES = \("legacy_card_resource",\)')
        setup = re.search(r"async def async_setup\(hass, config\):\n    (.+)\n", source).group(1)
        self.assertEqual(setup, "_delete_retired_issues(hass)")
        remove = source[source.index("async def async_remove_entry"):]
        self.assertIn("_delete_retired_issues(hass)", remove)


if __name__ == "__main__":
    unittest.main()
