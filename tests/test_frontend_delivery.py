"""Exercise frontend resource ownership and preservation of HACS resources."""

import importlib.util
import sys
import types
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / "custom_components/ha_device_health/frontend.py"


class Store:
    def __init__(self, hass, version, key, **kwargs):
        self.hass = hass
        self.key = key

    async def async_load(self):
        return deepcopy(self.hass.storage.get(self.key))

    async def async_save(self, data):
        self.hass.storage[self.key] = deepcopy(data)


class Resources:
    def __init__(self, items=()):
        self.items = list(items)
        self.loaded = True
        self.next_id = 1
        self.updates = []
        self.deletes = []

    def async_items(self):
        return self.items

    async def async_create_item(self, data):
        item = {"id": str(self.next_id), "url": data["url"], "type": data["res_type"]}
        self.next_id += 1
        self.items.append(item)
        return item

    async def async_update_item(self, item_id, data):
        item = next(item for item in self.items if item["id"] == item_id)
        item.update(url=data["url"], type=data.get("res_type", item["type"]))
        self.updates.append(item_id)
        return item

    async def async_delete_item(self, item_id):
        self.deletes.append(item_id)
        self.items[:] = [item for item in self.items if item["id"] != item_id]


def load_frontend():
    modules = {
        name: types.ModuleType(name)
        for name in (
            "homeassistant", "homeassistant.components", "homeassistant.components.frontend",
            "homeassistant.components.http", "homeassistant.core",
            "homeassistant.helpers", "homeassistant.helpers.storage",
        )
    }
    modules["homeassistant.components"].frontend = modules["homeassistant.components.frontend"]
    modules["homeassistant.components.http"].StaticPathConfig = object
    modules["homeassistant.core"].CoreState = types.SimpleNamespace(stopping="stopping")
    modules["homeassistant.core"].HomeAssistant = object
    modules["homeassistant.helpers.storage"].Store = Store
    spec = importlib.util.spec_from_file_location("device_health_frontend_test", SOURCE)
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(module)
    return module


class FrontendDeliveryTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.frontend = load_frontend()
        self.resources = Resources()
        self.hass = types.SimpleNamespace(
            data={"lovelace": types.SimpleNamespace(resources=self.resources)},
            storage={}, state="running",
        )

    async def test_create_restart_and_remove_only_owned_resource(self):
        self.assertEqual(await self.frontend.async_register_card(self.hass), "resource")
        self.assertEqual(await self.frontend.async_register_card(self.hass), "resource")
        self.assertEqual(len(self.resources.items), 1)
        self.assertEqual(self.resources.items[0]["url"], "/ha_device_health/ha-device-health.js?v=5.4.1")
        await self.frontend.async_unregister_card(self.hass)
        self.assertEqual(self.resources.items, [])

    async def test_existing_hacs_url_is_not_adopted_or_deleted(self):
        existing = {"id": "hacs", "url": "/hacsfiles/ha-device-health/ha-device-health.js?hacstag=123", "type": "module"}
        self.resources.items.append(existing.copy())
        self.assertEqual(await self.frontend.async_register_card(self.hass), "migration_required")
        await self.frontend.async_unregister_card(self.hass)
        self.assertEqual(self.resources.items, [existing])

    async def test_existing_marketplace_url_is_preserved(self):
        existing = {"id": "marketplace", "url": "/local/community/ha-device-health/ha-device-health.js?v=4", "type": "module"}
        self.resources.items.append(existing.copy())
        self.assertEqual(await self.frontend.async_register_card(self.hass), "migration_required")
        await self.frontend.async_unregister_card(self.hass)
        self.assertEqual(self.resources.items, [existing])

    async def test_legacy_migration_retries_preserve_unrelated_and_card_config(self):
        legacy = {"id": "hacs", "url": "/local/community/ha-device-health/ha-device-health.js?v=4.3.1", "type": "module"}
        other = {"id": "other", "url": "/local/other.js", "type": "module"}
        self.resources.items.extend([legacy, other])
        config = {"type": "custom:ha-device-health", "title": "My devices", "future": {"keep": True}}
        before = deepcopy(config)
        for _ in range(2):
            self.assertEqual(await self.frontend.async_register_card(self.hass), "migration_required")
            self.assertEqual(self.resources.items, [legacy, other])
        # HACS or the administrator removes the old resource, not the integration.
        await self.resources.async_delete_item("hacs")
        for _ in range(2):
            self.assertEqual(await self.frontend.async_register_card(self.hass), "resource")
        self.assertEqual(config, before)
        self.assertEqual(self.resources.items[0], other)
        self.assertEqual(len(self.resources.items), 2)
        self.assertEqual(self.resources.items[1]["url"], self.frontend.versioned_card_url())
        await self.frontend.async_unregister_card(self.hass)
        self.assertEqual(self.resources.items, [other])

    async def test_missing_and_yaml_resources_do_not_inject(self):
        self.hass.data["lovelace"] = None
        self.assertEqual(await self.frontend.async_register_card(self.hass), "manual_required")
        self.hass.data["lovelace"] = types.SimpleNamespace(resources=self.resources, mode="yaml")
        self.assertEqual(await self.frontend.async_register_card(self.hass), "manual_required")
        self.assertEqual(self.resources.items, [])

    async def test_user_edit_after_creation_is_preserved(self):
        await self.frontend.async_register_card(self.hass)
        self.resources.items[0]["url"] = "/local/ha-device-health.js"
        await self.frontend.async_unregister_card(self.hass)
        self.assertEqual(self.resources.items[0]["url"], "/local/ha-device-health.js")


class LegacySwitchTest(unittest.IsolatedAsyncioTestCase):
    """5.4.1: the repair switches the HACS Dashboard resource in place (no gap)."""

    def setUp(self):
        self.frontend = load_frontend()
        self.resources = Resources()
        self.hass = types.SimpleNamespace(
            data={"lovelace": types.SimpleNamespace(resources=self.resources)},
            storage={}, state="running",
        )

    async def test_hacs_and_local_community_resources_switch_in_place(self):
        for legacy_url in ("/hacsfiles/ha-device-health/ha-device-health.js?hacstag=1181",
                           "/local/community/ha-device-health/ha-device-health.js"):
            with self.subTest(legacy_url):
                self.setUp()
                other = {"id": "other", "url": "/local/community/Bubble-Card/bubble-card.js", "type": "module"}
                self.resources.items.extend([{"id": "legacy", "url": legacy_url, "type": "module"}, other.copy()])
                # Setup leaves it alone and raises the repair (no second copy).
                self.assertEqual(await self.frontend.async_register_card(self.hass), "migration_required")
                self.assertEqual(self.resources.items[0]["url"], legacy_url)
                self.assertEqual(len(self.resources.items), 2)
                self.assertEqual(await self.frontend.async_switch_legacy_resource(self.hass), "switched")
                self.assertEqual([item["id"] for item in self.resources.items], ["legacy", "other"], "same ID, nothing added or removed")
                self.assertEqual(self.resources.items[0]["url"].split("?")[0], self.frontend.CARD_URL)
                self.assertEqual(self.resources.items[0]["url"], self.frontend.versioned_card_url())
                self.assertEqual(self.resources.items[0]["type"], "module")
                self.assertEqual(self.resources.items[1], other)
                self.assertEqual(self.resources.deletes, [])
                # Next start: the switched resource is the integration's copy.
                self.assertEqual(await self.frontend.async_register_card(self.hass), "existing_resource")
                self.assertEqual(len(self.resources.items), 2)

    async def test_duplicate_legacy_next_to_our_copy_is_removed_without_a_gap(self):
        ours = {"id": "ours", "url": self.frontend.versioned_card_url(), "type": "module"}
        self.resources.items.extend([ours.copy(), {"id": "legacy", "url": "/hacsfiles/ha-device-health/ha-device-health.js", "type": "module"}])
        self.assertEqual(await self.frontend.async_switch_legacy_resource(self.hass), "switched")
        self.assertEqual(self.resources.items, [ours])

    async def test_foreign_paths_and_file_names_stay_unchanged(self):
        for url in ("/local/my/ha-device-health.js", "/local/ha-device-health.js?v=1",
                    "/hacsfiles/ha-device-health/other.js", "/local/community/ha-device-health-fork/ha-device-health.js"):
            with self.subTest(url):
                self.setUp()
                item = {"id": "x", "url": url, "type": "module"}
                self.resources.items.append(item.copy())
                result = await self.frontend.async_switch_legacy_resource(self.hass)
                self.assertEqual(self.resources.items[0], item, "left as it is")
                self.assertEqual(self.resources.updates, [])
                self.assertEqual(result, "migration_required" if url.endswith("ha-device-health.js") or "ha-device-health.js?" in url else "resource")

    async def test_yaml_resources_need_manual_change(self):
        legacy = {"id": "legacy", "url": "/hacsfiles/ha-device-health/ha-device-health.js", "type": "module"}
        self.resources.items.append(legacy.copy())
        self.hass.data["lovelace"] = types.SimpleNamespace(resources=self.resources, mode="yaml")
        self.assertEqual(await self.frontend.async_switch_legacy_resource(self.hass), "manual_required")
        self.assertEqual(self.resources.items, [legacy])
        self.hass.data["lovelace"] = None
        self.assertEqual(await self.frontend.async_switch_legacy_resource(self.hass), "manual_required")

    async def test_stale_version_on_our_path_is_bumped_on_every_start(self):
        self.resources.items.append({"id": "manual", "url": self.frontend.CARD_URL + "?v=" + "5.4.0", "type": "module"})
        self.assertEqual(await self.frontend.async_register_card(self.hass), "existing_resource")
        self.assertEqual(self.resources.items, [{"id": "manual", "url": self.frontend.versioned_card_url(), "type": "module"}])
        self.assertEqual(await self.frontend.async_register_card(self.hass), "existing_resource")
        self.assertEqual(self.resources.updates, ["manual"], "no write when already current")

    async def test_removing_the_integration_removes_resources_on_its_path_only(self):
        other = {"id": "other", "url": "/local/my/ha-device-health.js", "type": "module"}
        self.resources.items.extend([
            {"id": "switched", "url": self.frontend.versioned_card_url(), "type": "module"},
            {"id": "old", "url": self.frontend.CARD_URL + "?v=" + "5.3.0", "type": "module"}, other.copy()])
        await self.frontend.async_remove_card_resources(self.hass)
        self.assertEqual(self.resources.items, [other])
        self.hass.data["lovelace"] = types.SimpleNamespace(resources=self.resources, mode="yaml")
        await self.frontend.async_remove_card_resources(self.hass)
        self.assertEqual(self.resources.items, [other])

    def test_switchable_paths_are_exact(self):
        ok = ["/hacsfiles/ha-device-health/ha-device-health.js", "/hacsfiles/ha-device-health/ha-device-health.js?hacstag=1",
              "/local/community/ha-device-health/ha-device-health.js?v=4.3.2"]
        no = ["/local/ha-device-health.js", "/local/community/ha-device-health/sub/ha-device-health.js",
              "/hacsfiles/ha-device-health/ha-device-health.js.gz", "/ha_device_health/ha-device-health.js",
              "https://evil.example/hacsfiles/ha-device-health/ha-device-health.js"]
        self.assertEqual([self.frontend.is_switchable_legacy(url) for url in ok], [True] * len(ok))
        self.assertEqual([self.frontend.is_switchable_legacy(url) for url in no], [False] * len(no))


if __name__ == "__main__":
    unittest.main()
