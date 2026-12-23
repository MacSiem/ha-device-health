"""Load custom_components/ha_device_health/frontend.py with small Home Assistant stand-ins."""

import asyncio
import importlib.util
import os
import sys
import tempfile
import types
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / "custom_components/ha_device_health/frontend.py"
PLUGIN_DIR = ("www", "community", "ha-device-health")
HACS = "/hacsfiles/ha-device-health/ha-device-health.js"
COMMUNITY = "/local/community/ha-device-health/ha-device-health.js"


class Store:
    def __init__(self, hass, version, key, **kwargs):
        self.hass = hass
        self.key, self.version = key, version
        self.path = hass.config.path(".storage", key)

    async def async_load(self):
        return deepcopy(self.hass.storage.get(self.key))

    async def async_save(self, data):
        self.hass.storage[self.key] = deepcopy(data)

    async def async_remove(self):
        self.hass.storage.pop(self.key, None)


class Resources:
    """ResourceStorageCollection stand-in that notifies listeners like HA does (awaited, in the caller)."""

    def __init__(self, items=()):
        self.items = list(items)
        self.loaded = True
        self.listeners = []
        self.changes = 0
        self.next_id = 1
        self.updates = []
        self.deletes = []

    def async_items(self):
        return [dict(item) for item in self.items]

    def async_add_change_set_listener(self, listener):
        self.listeners.append(listener)
        return lambda: self.listeners.remove(listener)

    async def _notify(self):
        self.changes += 1
        await asyncio.gather(*(listener([]) for listener in list(self.listeners)))

    async def async_create_item(self, data):
        item = {"id": f"new{self.next_id}", "url": data["url"], "type": data["res_type"]}
        self.next_id += 1
        self.items.append(item)
        await self._notify()
        return dict(item)

    async def async_update_item(self, item_id, data):
        item = next(item for item in self.items if item["id"] == item_id)
        item.update(url=data["url"], type=data.get("res_type", item["type"]))
        self.updates.append(item_id)
        await self._notify()
        return dict(item)

    async def async_delete_item(self, item_id):
        self.deletes.append(item_id)
        self.items[:] = [item for item in self.items if item["id"] != item_id]
        await self._notify()


class YamlResources:
    """ResourceYAMLCollection stand-in: read only."""

    def __init__(self, urls=()):
        self.items = [{"id": f"y{index}", "url": url, "type": "module"} for index, url in enumerate(urls)]
        self.loaded = True

    def async_items(self):
        return [dict(item) for item in self.items]


class Harness:
    """A config directory, hass stand-in and the loaded module."""

    def __init__(self, test):
        self.urls, self.intervals, self.tasks = set(), [], []
        self.config_dir = tempfile.TemporaryDirectory()
        test.addCleanup(self.config_dir.cleanup)
        self.module = self._load()
        self.module.RECONCILE_DELAY = 0
        self.resources = Resources()

        async def executor(func, *args):
            return func(*args)

        def background(coro, name=None):
            task = asyncio.get_running_loop().create_task(coro)
            self.tasks.append(task)
            return task

        config = types.SimpleNamespace(components={"lovelace", "hacs"},
                                       path=lambda *parts: os.path.join(self.config_dir.name, *parts))
        self.hass = types.SimpleNamespace(
            data={"lovelace": types.SimpleNamespace(resources=self.resources, resource_mode="storage"),
                  "extra": self.urls},
            storage={}, state="running", config=config,
            async_add_executor_job=executor, async_create_background_task=background,
        )

    def _load(self):
        frontend = types.ModuleType("homeassistant.components.frontend")
        frontend.DATA_EXTRA_MODULE_URL = "extra"
        frontend.add_extra_js_url = lambda hass, url: self.urls.add(url)
        frontend.remove_extra_js_url = lambda hass, url: self.urls.remove(url)
        components = types.ModuleType("homeassistant.components")
        components.frontend = frontend
        http = types.ModuleType("homeassistant.components.http")
        http.StaticPathConfig = object
        core = types.ModuleType("homeassistant.core")
        core.CoreState = types.SimpleNamespace(stopping="stopping")
        core.HomeAssistant = object
        core.callback = lambda func: func
        event = types.ModuleType("homeassistant.helpers.event")

        def track(hass, action, interval):
            self.intervals.append(action)
            return lambda: self.intervals.remove(action)

        event.async_track_time_interval = track
        storage = types.ModuleType("homeassistant.helpers.storage")
        storage.Store = Store
        helpers = types.ModuleType("homeassistant.helpers")
        helpers.event, helpers.storage = event, storage
        modules = {"homeassistant": types.ModuleType("homeassistant"), "homeassistant.components": components,
                   "homeassistant.components.frontend": frontend, "homeassistant.components.http": http,
                   "homeassistant.core": core, "homeassistant.helpers": helpers,
                   "homeassistant.helpers.event": event, "homeassistant.helpers.storage": storage}
        # A package, because frontend.py imports its own disk_store.
        package = modules["device_health_test"] = types.ModuleType("device_health_test")
        package.__path__ = [str(SOURCE.parent)]
        spec = importlib.util.spec_from_file_location("device_health_test.frontend", SOURCE)
        module = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, modules):
            spec.loader.exec_module(module)
        return module

    # Helpers -----------------------------------------------------------------
    @property
    def own(self):
        return self.module.versioned_card_url()

    def ver(self, delta):
        major, minor, patch_ = (int(part) for part in self.module.VERSION.split("."))
        return f"{major}.{minor}.{patch_ + delta}" if patch_ + delta >= 0 else f"{major}.{minor - 1}.9"

    def plugin(self, version):
        """Write (or with None remove) the Dashboard download, as HACS does."""
        path = os.path.join(self.config_dir.name, *PLUGIN_DIR, "ha-device-health.js")
        if version is None:
            if os.path.exists(path):
                os.remove(path)
            return
        os.makedirs(os.path.dirname(path), exist_ok=True)
        Path(path).write_text(
            f"/* HA Tools split — ha-device-health v{version} (2026-12-07) — single-tool standalone repo */\n"
            "(function(){})();\n")

    def res(self, *pairs):
        self.resources.items[:] = [{"id": item_id, "type": "module", "url": url} for item_id, url in pairs]

    def urls_now(self):
        return [item["url"] for item in self.resources.items]

    def yaml(self, *urls):
        self.resources = YamlResources(urls)
        self.hass.data["lovelace"] = types.SimpleNamespace(resources=self.resources, resource_mode="yaml")

    def owned(self):
        return (self.hass.storage.get(self.module.OWNERSHIP_KEY) or {}).get("owned_resources", [])

    async def settle(self, test):
        for _ in range(50):
            pending = [task for task in self.tasks if not task.done()]
            if not pending:
                await asyncio.sleep(0)
                if not [task for task in self.tasks if not task.done()]:
                    return
            await asyncio.gather(*pending, return_exceptions=True)
        test.fail("reconcile did not settle (loop?)")

    async def start(self, test):
        result = await self.module.async_register_card(self.hass)
        await self.settle(test)
        return result
