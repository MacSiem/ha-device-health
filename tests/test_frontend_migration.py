"""Card source reconcile: the newer copy wins, one source, no repair, YAML never edited.

Matrix: {storage, YAML} x {only the Dashboard download (P), only the integration
(I), P+I same version, P newer, I newer} x {Dashboard download removed, updated,
downloaded again} x {integration removed, disabled or reloaded with and without
the download}.
"""

import os
import unittest
from pathlib import Path

from frontend_harness import COMMUNITY, HACS, PLUGIN_DIR, Harness


class ReconcileTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.h = Harness(self)
        self.m = self.h.module
        self.hass = self.h.hass
        self.own = self.h.own

    async def start(self):
        return await self.h.start(self)

    async def settle(self):
        await self.h.settle(self)

    # Storage mode ------------------------------------------------------------
    async def test_storage_only_integration_creates_exactly_one_resource(self):
        self.assertEqual(await self.start(), "integration")
        self.assertEqual(self.h.urls_now(), [self.own])
        self.assertFalse(self.h.urls, "storage mode uses one resource, no extra module")
        self.assertEqual(await self.m.async_reconcile_card(self.hass), "integration")
        self.assertEqual(self.h.urls_now(), [self.own])

    async def test_storage_only_integration_updates_its_own_version(self):
        self.h.res(("own", self.m.OWN_PATH + "?v=5.4.1"), ("other", "/hacsfiles/other-card/other-card.js"))
        await self.start()
        self.assertEqual(self.h.resources.items, [{"id": "own", "type": "module", "url": self.own},
                                                  {"id": "other", "type": "module", "url": "/hacsfiles/other-card/other-card.js"}])

    async def test_storage_plugin_only_same_version_is_switched_in_place(self):
        for path in (HACS + "?hacstag=1181", COMMUNITY + "?v=1181-v5.4.2"):
            self.h.plugin(self.h.ver(0))
            self.h.res(("hacs", path), ("other", "/hacsfiles/other-card/other-card.js"))
            await self.start()
            self.assertEqual(self.h.resources.items[0], {"id": "hacs", "type": "module", "url": self.own},
                             "same ID, integration URL: removing the Dashboard entry later does not touch it")
            self.assertEqual(self.h.urls_now()[1:], ["/hacsfiles/other-card/other-card.js"])
            self.assertEqual(self.h.owned(), [], "a switched resource is not the integration's creation")

    async def test_storage_plugin_and_integration_tie_keeps_one_integration_resource(self):
        self.h.plugin(self.h.ver(0))
        self.h.res(("hacs", HACS + "?hacstag=1"), ("own", self.own))
        self.assertEqual(await self.start(), "integration")
        self.assertEqual([item["id"] for item in self.h.resources.items], ["own"])

    async def test_storage_plugin_newer_keeps_the_hacs_resource_and_drops_its_own(self):
        self.h.plugin(self.h.ver(1))
        await self.start()  # the integration created (and owns) its resource first
        self.assertEqual(self.h.urls_now(), [f"{HACS}?v={self.h.ver(1)}"], "nothing to keep: a plugin resource is added")
        self.h.res(("own", self.own), ("hacs", HACS + "?hacstag=2"))
        self.assertEqual(await self.m.async_reconcile_card(self.hass), "plugin")
        self.assertEqual(self.h.resources.items, [{"id": "hacs", "type": "module", "url": HACS + "?hacstag=2"}])
        self.assertFalse(self.h.urls)
        self.assertEqual(self.m.card_url(self.hass), HACS + "?hacstag=2")

    async def test_storage_plugin_newer_rewrites_a_switched_resource_back_in_place(self):
        # 5.4.1 repair had moved the HACS resource to the integration URL.
        self.h.plugin(self.h.ver(1))
        self.h.res(("hacs", self.own))
        await self.start()
        self.assertEqual(self.h.resources.items, [{"id": "hacs", "type": "module", "url": f"{HACS}?v={self.h.ver(1)}"}])
        self.hass.config.components = {"lovelace"}  # Home Assistant's own catalog, no HACS
        self.h.res(("hacs", self.own))
        await self.m.async_reconcile_card(self.hass)
        self.assertEqual(self.h.urls_now(), [f"{COMMUNITY}?v={self.h.ver(1)}"])

    async def test_storage_plugin_newer_takes_over_an_owned_resource_and_forgets_its_receipt(self):
        await self.start()
        item_id = self.h.resources.items[0]["id"]
        self.assertEqual(len(self.h.owned()), 1)
        self.h.plugin(self.h.ver(1))
        await self.m.async_reconcile_card(self.hass)
        self.assertEqual(self.h.resources.items, [{"id": item_id, "type": "module", "url": f"{HACS}?v={self.h.ver(1)}"}])
        self.assertEqual(self.h.owned(), [], "HACS manages it now; an unload must not delete it")
        await self.m.async_unregister_card(self.hass)
        self.assertEqual(self.h.urls_now(), [f"{HACS}?v={self.h.ver(1)}"])

    async def test_storage_plugin_newer_prefers_the_engine_path_and_removes_duplicates(self):
        self.h.plugin(self.h.ver(1))
        self.hass.config.components = {"lovelace"}
        self.h.res(("a", HACS + "?hacstag=1"), ("b", COMMUNITY + "?v=x"), ("own", self.own))
        await self.start()
        self.assertEqual([item["id"] for item in self.h.resources.items], ["b"])

    async def test_storage_integration_newer_switches_the_plugin_resource_in_place(self):
        self.h.plugin(self.h.ver(-1))
        self.h.res(("hacs", HACS + "?hacstag=1"))
        self.assertEqual(await self.start(), "integration")
        self.assertEqual(self.h.resources.items, [{"id": "hacs", "type": "module", "url": self.own}])

    async def test_storage_unknown_plugin_version_counts_as_a_tie(self):
        self.h.plugin(self.h.ver(0))
        Path(os.path.join(self.h.config_dir.name, *PLUGIN_DIR, "ha-device-health.js")).write_text("// no header\n")
        self.h.res(("hacs", HACS))
        self.assertEqual(await self.start(), "integration")
        self.assertEqual(self.h.urls_now(), [self.own])

    async def test_storage_version_4_3_2_download_loses_to_the_integration(self):
        self.h.plugin("4.3.2")
        self.h.res(("hacs", HACS + "?hacstag=432"))
        await self.start()
        self.assertEqual(self.h.resources.items, [{"id": "hacs", "type": "module", "url": self.own}])

    async def test_storage_other_paths_are_never_touched(self):
        manual = "/local/ha-device-health.js"
        renamed = "/hacsfiles/health/ha-device-health.js"
        self.h.res(("manual", manual), ("renamed", renamed))
        self.assertEqual(await self.start(), "foreign_resource")
        self.assertEqual(self.h.urls_now(), [manual, renamed], "administrator copies stay, nothing is added")
        self.assertFalse(self.h.urls)
        self.h.res(("manual", manual), ("hacs", HACS))
        await self.m.async_reconcile_card(self.hass)
        self.assertEqual(self.h.urls_now(), [manual, self.own])
        self.h.urls.add("/local/extra/ha-device-health.js")  # frontend: extra_module_url by hand
        self.h.res()
        self.assertEqual(await self.m.async_reconcile_card(self.hass), "foreign_resource")
        self.assertEqual(self.h.urls_now(), [])

    # Listener ----------------------------------------------------------------
    async def test_listener_dashboard_removed_brings_the_integration_resource_back(self):
        self.h.plugin(self.h.ver(1))
        self.h.res(("hacs", HACS + "?hacstag=2"))
        await self.start()
        self.assertEqual(self.h.urls_now(), [HACS + "?hacstag=2"])
        # HACS Remove: files first, then its resource; no restart.
        self.h.plugin(None)
        await self.h.resources.async_delete_item("hacs")
        await self.settle()
        self.assertEqual(self.h.urls_now(), [self.own])
        self.assertEqual(self.m.card_url(self.hass), self.own)
        self.assertEqual(len(self.h.owned()), 1, "the re-added resource is the integration's own")

    async def test_listener_dashboard_removed_after_switch_changes_nothing(self):
        self.h.plugin(self.h.ver(0))
        self.h.res(("hacs", HACS))
        await self.start()
        before = self.h.resources.changes
        self.h.plugin(None)  # HACS finds no resource under its namespace to remove
        await self.settle()
        self.assertEqual(self.h.urls_now(), [self.own])
        self.assertEqual(self.h.resources.changes, before)

    async def test_listener_dashboard_update_newer_takes_over_older_hands_back(self):
        self.h.plugin(self.h.ver(0))
        self.h.res(("hacs", HACS + "?hacstag=1"))
        await self.start()
        self.assertEqual(self.h.urls_now(), [self.own])
        # HACS update to a newer version: new file, then a new resource (its own was switched).
        self.h.plugin(self.h.ver(2))
        await self.h.resources.async_create_item({"res_type": "module", "url": HACS + "?hacstag=3"})
        await self.settle()
        self.assertEqual(self.h.urls_now(), [HACS + "?hacstag=3"])
        # A later HACS update that is older than the integration again (e.g. rollback).
        self.h.plugin(self.h.ver(-1))
        await self.h.resources.async_update_item(self.h.resources.items[0]["id"], {"url": HACS + "?hacstag=0"})
        await self.settle()
        self.assertEqual(self.h.urls_now(), [self.own])

    async def test_listener_redownload_of_the_same_version_leaves_one_resource(self):
        self.h.plugin(self.h.ver(0))
        self.h.res(("own", self.own))
        await self.start()
        self.h.plugin(self.h.ver(0))
        await self.h.resources.async_create_item({"res_type": "module", "url": COMMUNITY + "?v=1-v5"})
        await self.settle()
        self.assertEqual(self.h.resources.items, [{"id": "own", "type": "module", "url": self.own}])

    async def test_listener_settles_without_a_loop_and_stops_after_unload(self):
        self.h.plugin(self.h.ver(0))
        self.h.res(("a", HACS), ("b", COMMUNITY), ("own", self.own))
        await self.start()
        changes = self.h.resources.changes
        await self.m.async_reconcile_card(self.hass)
        await self.settle()
        self.assertEqual(self.h.resources.changes, changes, "an idempotent pass changes nothing")
        self.assertLessEqual(changes, 3)
        self.h.plugin(None)
        await self.m.async_unregister_card(self.hass)
        self.assertEqual(self.h.resources.listeners, [])
        await self.h.resources.async_create_item({"res_type": "module", "url": HACS})
        await self.settle()
        self.assertEqual(len(self.h.resources.items), 2, "no reconcile after unload")
        self.assertEqual(await self.m.async_reconcile_card(self.hass), "unavailable")

    async def test_unload_fences_inflight_resource_load(self):
        import asyncio
        started, resume = asyncio.Event(), asyncio.Event()

        async def load():
            started.set()
            await resume.wait()

        self.h.resources.loaded = False
        self.h.resources.async_load = load
        state = self.m._ownership(self.hass)
        state.closed = False
        pending = asyncio.create_task(self.m.async_reconcile_card(self.hass))
        await started.wait()
        cleanup = asyncio.create_task(self.m.async_unregister_card(self.hass))
        await asyncio.sleep(0)
        resume.set()
        self.assertEqual(await pending, "unavailable")
        await cleanup
        self.assertEqual(self.h.resources.items, [])

    # YAML mode ---------------------------------------------------------------
    async def test_yaml_is_never_edited_and_the_module_is_added_only_without_a_working_copy(self):
        cases = [
            ((), None, True),                         # only integration, nothing listed (5.4.1: no card at all)
            ((self.own,), None, False),               # integration listed by hand
            ((HACS,), "0", False),                    # plugin listed, file there (tie)
            ((HACS,), "1", False),                    # plugin newer
            ((COMMUNITY + "?v=1",), "-1", False),     # integration newer: YAML still not edited
            ((HACS,), None, True),                    # plugin listed but its files are gone
            ((HACS, self.own), "0", False),           # both listed
            (("https://cdn.example/ha-device-health.js",), None, False),  # unknown path counts as working
        ]
        for listed, plugin, extra in cases:
            self.h.plugin(None if plugin is None else self.h.ver(int(plugin)))
            self.h.yaml(*listed)
            result = await self.m.async_register_card(self.hass)
            state = self.m._ownership(self.hass)
            self.assertEqual(bool(state.extra_url), extra, (listed, plugin))
            self.assertEqual(result, "extra_module" if extra else "existing_resource")
            self.assertEqual(self.h.urls_now(), list(listed), "YAML resources are never changed")
            if extra:
                self.assertEqual(self.h.urls, {state.extra_url})
                self.assertTrue(state.extra_url.startswith(self.own + "&owner="))
            await self.m.async_unregister_card(self.hass)
            self.assertFalse(self.h.urls)
            self.assertEqual(self.h.intervals, [])

    async def test_yaml_recheck_follows_the_dashboard_download(self):
        self.h.plugin(self.h.ver(0))
        self.h.yaml(HACS)
        await self.start()
        self.assertFalse(self.h.urls)
        self.assertEqual(len(self.h.intervals), 1)
        self.h.plugin(None)  # HACS Remove in YAML mode: files go, YAML still lists the path
        self.h.intervals[0](None)
        await self.settle()
        self.assertEqual(len(self.h.urls), 1)
        self.assertEqual(self.m.card_url(self.hass), next(iter(self.h.urls)))
        self.h.plugin(self.h.ver(0))  # downloaded again
        self.h.intervals[0](None)
        await self.settle()
        self.assertFalse(self.h.urls)
        self.assertEqual(self.h.urls_now(), [HACS])
        await self.m.async_unregister_card(self.hass)
        self.assertEqual(self.h.intervals, [])

    async def test_without_resources_the_module_is_added(self):
        self.hass.data["lovelace"] = None
        self.assertEqual(await self.m.async_register_card(self.hass), "extra_module")
        self.assertEqual(len(self.h.urls), 1)
        await self.m.async_unregister_card(self.hass)
        self.assertFalse(self.h.urls)

    # Unload, disable and removal ---------------------------------------------
    async def test_reload_with_the_download_hands_back_and_takes_over_in_place(self):
        self.h.plugin(self.h.ver(0))
        await self.start()
        item_id = self.h.resources.items[0]["id"]
        await self.m.async_unregister_card(self.hass)  # reload, first half
        self.assertEqual(self.h.resources.items, [{"id": item_id, "type": "module", "url": f"{HACS}?v={self.h.ver(0)}"}],
                         "never a moment without a resource")
        await self.start()  # reload, second half
        self.assertEqual(self.h.resources.items, [{"id": item_id, "type": "module", "url": self.own}])

    async def test_disable_without_the_download_removes_every_own_resource(self):
        self.h.res(("switched", self.own), ("other", "/local/other.js"))
        await self.start()
        await self.m.async_unregister_card(self.hass, hand_back=True)
        self.assertEqual(self.h.urls_now(), ["/local/other.js"])

    async def test_disable_with_the_download_hands_the_resource_back(self):
        self.h.plugin(self.h.ver(-1))
        self.h.res(("hacs", HACS + "?hacstag=1"))
        await self.start()
        await self.m.async_unregister_card(self.hass, hand_back=True)
        self.assertEqual(self.h.resources.items, [{"id": "hacs", "type": "module", "url": f"{HACS}?v={self.h.ver(-1)}"}])

    async def test_remove_entry_hands_the_resource_back_to_the_dashboard_download(self):
        self.h.plugin(self.h.ver(-1))
        self.h.res(("hacs", self.own), ("other", "/hacsfiles/other-card/other-card.js"))
        self.assertEqual(await self.m.async_remove_card_resources(self.hass), "plugin")
        self.assertEqual(self.h.resources.items[0], {"id": "hacs", "type": "module", "url": f"{HACS}?v={self.h.ver(-1)}"})
        self.assertEqual(self.h.urls_now()[1:], ["/hacsfiles/other-card/other-card.js"])

    async def test_remove_entry_without_the_download_removes_only_its_resource(self):
        self.h.res(("own", self.own), ("other", "/hacsfiles/other-card/other-card.js"), ("manual", "/local/ha-device-health.js"))
        self.assertEqual(await self.m.async_remove_card_resources(self.hass), "removed")
        self.assertEqual(self.h.urls_now(), ["/hacsfiles/other-card/other-card.js", "/local/ha-device-health.js"])

    async def test_remove_entry_with_a_plugin_resource_already_there_drops_the_own_one(self):
        self.h.plugin(self.h.ver(0))
        self.h.res(("own", self.own), ("hacs", HACS + "?hacstag=1"))
        self.assertEqual(await self.m.async_remove_card_resources(self.hass), "removed")
        self.assertEqual(self.h.urls_now(), [HACS + "?hacstag=1"])

    async def test_remove_after_unload_of_an_owned_resource_keeps_the_card(self):
        # HA unloads the entry before removing it: the owned resource is handed back first.
        self.h.plugin(self.h.ver(0))
        await self.start()
        await self.m.async_unregister_card(self.hass)
        self.assertIsNone(await self.m.async_remove_card_resources(self.hass))
        self.assertEqual(self.h.urls_now(), [f"{HACS}?v={self.h.ver(0)}"])

    async def test_remove_entry_never_edits_yaml(self):
        self.h.plugin(self.h.ver(0))
        self.h.yaml(self.own)
        self.assertIsNone(await self.m.async_remove_card_resources(self.hass))
        self.assertEqual(self.h.urls_now(), [self.own])


if __name__ == "__main__":
    unittest.main()
