"""Frontend resource ownership: creation receipts, unload and user edits.

The newer-copy rule itself is covered by test_frontend_migration.py.
"""

import unittest
from copy import deepcopy

from frontend_harness import COMMUNITY, HACS, Harness


class FrontendDeliveryTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.h = Harness(self)
        self.frontend = self.h.module
        self.hass = self.h.hass

    async def test_create_restart_and_unload_only_owned_resource(self):
        self.assertEqual(await self.h.start(self), "integration")
        self.assertEqual(await self.h.start(self), "integration")
        self.assertEqual(self.h.urls_now(), ["/ha_device_health/ha-device-health.js?v=5.4.2"])
        self.assertEqual([record["id"] for record in self.h.owned()], [self.h.resources.items[0]["id"]])
        await self.frontend.async_unregister_card(self.hass)
        self.assertEqual(self.h.resources.items, [])
        self.assertEqual(self.h.owned(), [])

    async def test_outdated_version_of_the_owned_resource_is_updated_with_its_receipt(self):
        await self.h.start(self)
        item_id = self.h.resources.items[0]["id"]
        self.h.resources.items[0]["url"] = "/ha_device_health/ha-device-health.js?v=old"
        self.hass.storage[self.frontend.OWNERSHIP_KEY]["owned_resources"][0]["url"] = self.h.resources.items[0]["url"]
        await self.h.start(self)
        self.assertEqual(self.h.resources.items, [{"id": item_id, "type": "module", "url": self.h.own}])
        self.assertEqual(self.h.owned(), [{"id": item_id, "type": "module", "url": self.h.own}])
        await self.frontend.async_unregister_card(self.hass)
        self.assertEqual(self.h.resources.items, [], "the updated receipt still allows the cleanup")

    async def test_a_switched_resource_is_not_owned_and_stays_on_unload(self):
        # 5.4.1 repair had switched the HACS resource in place; nobody created it here.
        self.h.res(("hacs", self.h.own), ("other", "/local/other.js"))
        await self.h.start(self)
        self.assertEqual(self.h.owned(), [])
        await self.frontend.async_unregister_card(self.hass)
        self.assertEqual(self.h.urls_now(), [self.h.own, "/local/other.js"])

    async def test_user_edit_after_creation_is_preserved(self):
        await self.h.start(self)
        self.h.resources.items[0]["url"] = "/local/ha-device-health.js"
        await self.frontend.async_unregister_card(self.hass)
        self.assertEqual(self.h.urls_now(), ["/local/ha-device-health.js"])

    async def test_user_edit_to_another_path_is_a_foreign_copy_and_nothing_is_added(self):
        await self.h.start(self)
        self.h.resources.items[0]["url"] = "/local/my-cards/ha-device-health.js"
        self.assertEqual(await self.h.start(self), "foreign_resource")
        self.assertEqual(self.h.urls_now(), ["/local/my-cards/ha-device-health.js"])
        self.assertEqual(self.h.owned(), [], "the receipt of an edited resource is dropped")

    async def test_unrelated_resources_and_card_config_are_never_touched(self):
        other = {"id": "other", "url": "/local/other.js", "type": "module"}
        self.h.resources.items.append(dict(other))
        config = {"type": "custom:ha-device-health", "title": "My devices", "future": {"keep": True}}
        before = deepcopy(config)
        for _ in range(2):
            await self.h.start(self)
        self.assertEqual(config, before)
        self.assertEqual(self.h.resources.items[0], other)
        self.assertEqual(self.h.urls_now()[1:], [self.h.own])
        await self.frontend.async_unregister_card(self.hass)
        self.assertEqual(self.h.resources.items, [other])

    async def test_a_failed_receipt_save_removes_the_unconfirmed_resource(self):
        original = self.frontend._ResourceOwnership.save

        async def failing(state, owned):
            if owned:
                raise ValueError("disk")
            return await original(state, owned)

        self.frontend._ResourceOwnership.save = failing
        try:
            with self.assertRaises(ValueError):
                await self.frontend.async_register_card(self.hass)
        finally:
            self.frontend._ResourceOwnership.save = original
        self.assertEqual(self.h.resources.items, [])
        self.assertEqual(self.h.resources.listeners, [], "a failed setup leaves no listener behind")

    async def test_missing_collection_with_receipts_defers_cleanup(self):
        await self.h.start(self)
        self.hass.data["lovelace"] = None
        with self.assertRaises(ValueError):
            await self.frontend.async_unregister_card(self.hass)

    async def test_removal_keeps_no_receipts_and_removes_the_store(self):
        await self.h.start(self)
        await self.frontend.async_unregister_card(self.hass)
        self.assertIsNone(await self.frontend.async_remove_card_resources(self.hass))
        await self.frontend.async_remove_ownership_if_empty(self.hass)
        self.assertNotIn(self.frontend.OWNERSHIP_KEY, self.hass.storage)

    def test_managed_paths_are_exact(self):
        self.assertEqual(self.frontend.MANAGED_PATHS, ("/ha_device_health/ha-device-health.js", HACS, COMMUNITY))


if __name__ == "__main__":
    unittest.main()
