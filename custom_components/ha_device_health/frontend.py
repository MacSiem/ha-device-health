"""Serve the bundled card and keep exactly one source of it, without asking anyone.

The card can come from two places: the integration's own copy and a Dashboard
(HACS plugin) download in ``www/community/ha-device-health``. The newer copy
serves the card; with the same version the integration's copy does. Only
resources at three exact paths are ever changed: the integration's own path,
``/hacsfiles/ha-device-health/ha-device-health.js`` and
``/local/community/ha-device-health/ha-device-health.js``. A copy anywhere else
belongs to the administrator and is left alone. YAML-managed resources are never
edited; there the integration only adds its module when no listed copy can load.

Resources the integration creates itself keep a durable creation receipt, so an
unload deletes only those, and only while the user has not edited them.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
from copy import deepcopy
from datetime import timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

from homeassistant.components import frontend
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import CoreState, HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store

CARD_FILENAME = "ha-device-health.js"
CARD_URL = "/ha_device_health/ha-device-health.js"
STATIC_URL_BASE = "/ha_device_health"
VERSION = "5.4.4"

_LOGGER = logging.getLogger(__name__)

DATA_STATIC = "ha_device_health_static_registered"
DATA_OWNERSHIP = "ha_device_health_frontend_ownership"
OWNERSHIP_KEY = "ha_device_health.frontend"

PLUGIN_DIRECTORY = "ha-device-health"
OWN_PATH = CARD_URL
HACS_PATH = f"/hacsfiles/{PLUGIN_DIRECTORY}/{CARD_FILENAME}"
COMMUNITY_PATH = f"/local/community/{PLUGIN_DIRECTORY}/{CARD_FILENAME}"
PLUGIN_PATHS = (HACS_PATH, COMMUNITY_PATH)
MANAGED_PATHS = (OWN_PATH, *PLUGIN_PATHS)
# Resource changes come in short bursts; one pass after the burst is enough,
# and it never runs inside the caller's own resource change.
RECONCILE_DELAY = 1.0
# YAML resources do not change at runtime, but the Dashboard download can be
# removed or downloaded again; its file is checked this often.
YAML_RECHECK_INTERVAL = timedelta(seconds=15)
_HEADER = re.compile(rb"ha-device-health v(\d+)\.(\d+)\.(\d+)\b")
_OWN_VERSION = tuple(int(part) for part in VERSION.split("."))

INTEGRATION = "integration"
PLUGIN = "plugin"


def versioned_card_url() -> str:
    """Return the cache-busting URL of the bundled card."""
    return f"{CARD_URL}?v={VERSION}"


class _ResourceOwnership:
    """Serialize resource changes and retain durable creation receipts."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.lock = asyncio.Lock()
        # State of the running config entry; reset on every setup.
        self.closed = True
        self.extra_url: str | None = None
        self.card_url = versioned_card_url()
        self.pending: asyncio.Task | None = None
        self.unsubscribe: list = []
        # Resources added since the running setup began, so that a setup that
        # fails can take back exactly those.
        self.created: list[dict[str, str]] = []

    def store(self) -> Store:
        return Store(self.hass, 1, OWNERSHIP_KEY, private=True, atomic_writes=True)

    async def load(self) -> list[dict[str, str]]:
        data = await self.store().async_load()
        return deepcopy((data or {}).get("owned_resources", []))

    async def save(self, owned: list[dict[str, str]]) -> None:
        # Store logs some disk errors without raising and defers shutdown writes.
        # Read through a fresh instance so pending memory is never a receipt.
        if self.hass.state is CoreState.stopping:
            raise ValueError("Cannot save frontend ownership while HA is stopping")
        data = {"owned_resources": deepcopy(owned)}
        await self.store().async_save(data)
        if await self.store().async_load() != data:
            raise ValueError("Frontend ownership save could not be confirmed")


def _ownership(hass: HomeAssistant) -> _ResourceOwnership:
    if DATA_OWNERSHIP not in hass.data:
        hass.data[DATA_OWNERSHIP] = _ResourceOwnership(hass)
    return hass.data[DATA_OWNERSHIP]


def _receipt(item: dict[str, Any]) -> dict[str, str]:
    return {key: item[key] for key in ("id", "url", "type")}


async def _reconcile_owned(
    state: _ResourceOwnership, resources: Any,
) -> list[dict[str, str]]:
    """Keep only creation receipts whose resource the user has not edited."""
    saved = await state.load()
    # Store I/O yields: read current resources after it, not a stale snapshot.
    current = {item["id"]: item for item in resources.async_items()}
    owned = [record for record in saved if record.get("id") in current
             and all(current[record["id"]].get(key) == record.get(key)
                     for key in ("url", "type"))]
    if owned != saved:
        await state.save(owned)
    return owned


async def _delete_owned(
    state: _ResourceOwnership, resources: Any, owned: list[dict[str, str]],
    record: dict[str, str],
) -> None:
    """Keep the receipt until deletion succeeds, then persist the reduction."""
    remaining = [item for item in owned if item["id"] != record["id"]]
    current = next((item for item in resources.async_items() if item["id"] == record["id"]), None)
    if current is not None and _receipt(current) == record:
        await resources.async_delete_item(record["id"])
    await state.save(remaining)
    owned[:] = remaining


async def _save_created(
    state: _ResourceOwnership, resources: Any, owned: list[dict[str, str]], created: dict[str, Any],
) -> None:
    """Persist the receipt of a resource the integration has just created."""
    if not isinstance(created.get("id"), str) or not created["id"]:
        raise ValueError("Lovelace did not return a created resource ID")
    record = _receipt(created)
    try:
        await state.save([*owned, record])
    except Exception:
        # Store I/O yields; a user may have edited this same ID meanwhile.
        current = next((item for item in resources.async_items() if item["id"] == record["id"]), None)
        if current is not None and _receipt(current) == record:
            await resources.async_delete_item(record["id"])
        raise
    owned.append(record)


async def async_register_static(hass: HomeAssistant) -> None:
    """Serve custom_components/ha_device_health/www once per HA run."""
    if hass.data.get(DATA_STATIC):
        return
    www = Path(__file__).parent / "www"
    if not await hass.async_add_executor_job((www / CARD_FILENAME).is_file):
        raise FileNotFoundError(f"Bundled Device Health card missing: {CARD_FILENAME}")
    await hass.http.async_register_static_paths(
        [StaticPathConfig(STATIC_URL_BASE, str(www), cache_headers=False)]
    )
    hass.data[DATA_STATIC] = True


def _resources(hass: HomeAssistant) -> Any | None:
    lovelace = hass.data.get("lovelace")
    if lovelace is None:
        return None
    return getattr(lovelace, "resources", None) or (
        lovelace.get("resources") if isinstance(lovelace, dict) else None
    )


def _lovelace_mode(hass: HomeAssistant) -> str | None:
    lovelace = hass.data.get("lovelace")
    if lovelace is None:
        return None
    for attr in ("resource_mode", "mode"):
        if (mode := getattr(lovelace, attr, None)) is not None:
            return mode
    if isinstance(lovelace, dict):
        return lovelace.get("resource_mode") or lovelace.get("mode")
    return None


def _is_yaml(hass: HomeAssistant, resources: Any) -> bool:
    # A collection that cannot create items is managed in YAML.
    return _lovelace_mode(hass) == "yaml" or not hasattr(resources, "async_create_item")


async def _async_ensure_loaded(resources: Any) -> None:
    if not getattr(resources, "loaded", True):
        await resources.async_load()
        resources.loaded = True


def _path(url: Any) -> str:
    return url.split("?", 1)[0] if isinstance(url, str) else ""


def _is_ours(url: str) -> bool:
    return _path(url) == OWN_PATH


def _is_copy(url: str) -> bool:
    return _path(url).rsplit("/", 1)[-1] == CARD_FILENAME


def _components(hass: HomeAssistant) -> Any:
    return getattr(getattr(hass, "config", None), "components", None) or ()


def _plugin_file(hass: HomeAssistant) -> str:
    return hass.config.path("www", "community", PLUGIN_DIRECTORY, CARD_FILENAME)


def _read_plugin_version(path: str) -> tuple[int, ...] | None:
    """None when the Dashboard download is absent, () when its version is unknown."""
    try:
        with open(path, "rb") as file:
            first = file.readline(512)
    except OSError:
        return None
    match = _HEADER.search(first)
    return tuple(int(part) for part in match.groups()) if match else ()


async def async_plugin_version(hass: HomeAssistant) -> tuple[int, ...] | None:
    """Version in the first line of the Dashboard download's card file."""
    return await hass.async_add_executor_job(_read_plugin_version, _plugin_file(hass))


def _winner(plugin_version: tuple[int, ...] | None) -> str:
    """The newer copy wins; the same (or an unreadable) version goes to the integration."""
    if plugin_version and plugin_version > _OWN_VERSION:
        return PLUGIN
    return INTEGRATION


def _plugin_url(hass: HomeAssistant, plugin_version: tuple[int, ...] | None) -> str:
    # HACS serves /hacsfiles; Home Assistant's own catalog uses /local/community.
    # Either keeps managing a resource under its path on its next update.
    base = HACS_PATH if "hacs" in _components(hass) else COMMUNITY_PATH
    version = ".".join(str(part) for part in plugin_version) if plugin_version else VERSION
    return f"{base}?v={version}"


def _extra_urls(hass: HomeAssistant) -> Any:
    extra_modules = hass.data.get(frontend.DATA_EXTRA_MODULE_URL)
    return getattr(extra_modules, "urls", extra_modules) or ()


def _foreign_copies(hass: HomeAssistant, items: list[dict[str, Any]], state: _ResourceOwnership) -> list[str]:
    """Copies the integration never changes: other paths and frontend extra modules."""
    urls = [url for url in _extra_urls(hass) if url != state.extra_url]
    urls.extend(item.get("url", "") for item in items if _path(item.get("url", "")) not in MANAGED_PATHS)
    return [url for url in urls if _is_copy(url)]


def _served_file(hass: HomeAssistant, path: str) -> str | None:
    """The file behind a /local or /hacsfiles path, or None for any other path."""
    for prefix, base in (("/hacsfiles/", ("www", "community")), ("/local/", ("www",))):
        if path.startswith(prefix):
            return hass.config.path(*base, *path[len(prefix):].split("/"))
    return None


async def async_reconcile_card(hass: HomeAssistant) -> str:
    """Make the card load from exactly one source; safe to call any number of times."""
    state = _ownership(hass)
    async with state.lock:
        if state.closed:
            return "unavailable"
        resources = _resources(hass)
        if resources is None:
            return _set_extra(hass, state, True)
        if _is_yaml(hass, resources):
            return await _async_reconcile_yaml(hass, state, resources)
        await _async_ensure_loaded(resources)
        if state.closed:
            return "unavailable"
        return await _async_reconcile_storage(hass, state, resources)


def _set_extra(hass: HomeAssistant, state: _ResourceOwnership, wanted: bool) -> str:
    """Add or remove only the module URL this runtime owns (YAML, or no resources)."""
    if wanted and not state.extra_url:
        state.extra_url = f"{versioned_card_url()}&owner={uuid4().hex}"
        frontend.add_extra_js_url(hass, state.extra_url)
    elif not wanted and state.extra_url:
        if state.extra_url in _extra_urls(hass):
            frontend.remove_extra_js_url(hass, state.extra_url)
        state.extra_url = None
    state.card_url = state.extra_url or versioned_card_url()
    return "extra_module" if state.extra_url else "existing_resource"


def _listed_copy_loads(url: str, files: dict[str, str | None]) -> bool:
    """A YAML copy loads when it is the integration's or its file is on disk."""
    if _is_ours(url):
        return True
    path = files.get(url)
    return path is None or os.path.isfile(path)


async def _async_reconcile_yaml(hass: HomeAssistant, state: _ResourceOwnership, resources: Any) -> str:
    """Never edit YAML; add the module only when no listed copy can load."""
    copies = [item.get("url", "") for item in resources.async_items() or ()
              if _is_copy(item.get("url", ""))]
    copies += _foreign_copies(hass, [], state)
    files = {url: _served_file(hass, _path(url)) for url in copies}
    working = await hass.async_add_executor_job(
        lambda: [url for url in copies if _listed_copy_loads(url, files)])
    if state.closed:
        return "unavailable"
    result = _set_extra(hass, state, not working)
    managed = [url for url in working if _path(url) in MANAGED_PATHS]
    if managed:
        state.card_url = managed[0]
    if len(working) > 1:
        _LOGGER.debug("Device Health card is listed more than once: %s", working)
    return result


async def _async_reconcile_storage(hass: HomeAssistant, state: _ResourceOwnership, resources: Any) -> str:
    plugin_version = await async_plugin_version(hass)
    owned = await _reconcile_owned(state, resources)
    if state.closed:
        return "unavailable"
    # In storage mode one resource serves the card, never an extra module.
    _set_extra(hass, state, False)
    owned_ids = {record["id"] for record in owned}
    items = list(resources.async_items())
    managed = [item for item in items if _path(item.get("url", "")) in MANAGED_PATHS]
    foreign = _foreign_copies(hass, items, state)
    if foreign:
        _LOGGER.debug("Device Health card copies left as they are: %s", foreign)
    winner = _winner(plugin_version)
    if winner == PLUGIN:
        preferred = HACS_PATH if "hacs" in _components(hass) else COMMUNITY_PATH
        plugin_items = sorted((item for item in managed if _path(item["url"]) in PLUGIN_PATHS),
                              key=lambda item: _path(item["url"]) != preferred)
        if plugin_items:
            keep, target = plugin_items[0], plugin_items[0]["url"]  # HACS keeps managing it
        else:
            keep, target = (managed[0] if managed else None), _plugin_url(hass, plugin_version)
    else:
        # Prefer the resource the integration created, then any on its own path.
        own = sorted((item for item in managed if _is_ours(item["url"])),
                     key=lambda item: item["id"] not in owned_ids)
        keep, target = (own[0] if own else managed[0] if managed else None), versioned_card_url()
    if keep is None and foreign:
        # The administrator's own copy loads the card; adding one would load it twice.
        state.card_url = versioned_card_url()
        return "foreign_resource"
    if keep is None:
        created = await resources.async_create_item({"res_type": "module", "url": target})
        state.created.append(_receipt(created))
        if winner == INTEGRATION:
            await _save_created(state, resources, owned, created)
    elif keep["url"] != target:
        # In place: the resource keeps its ID, so dashboards never lose the card.
        updated = await resources.async_update_item(keep["id"], {"url": target})
        if keep["id"] in owned_ids:
            if winner == INTEGRATION:
                next_owned = [_receipt(updated) if record["id"] == keep["id"] else record
                              for record in owned]
            else:
                # Now the Dashboard download's resource: HACS manages it from here on.
                next_owned = [record for record in owned if record["id"] != keep["id"]]
            await state.save(next_owned)
            owned[:] = next_owned
    for item in managed:
        if keep is not None and item["id"] == keep["id"]:
            continue
        record = next((record for record in owned if record["id"] == item["id"]), None)
        if record is not None:
            await _delete_owned(state, resources, owned, record)
        else:
            await resources.async_delete_item(item["id"])
    state.card_url = target
    return winner


def _schedule(hass: HomeAssistant, state: _ResourceOwnership) -> None:
    if state.closed or state.pending is not None:
        return

    async def run() -> None:
        await asyncio.sleep(RECONCILE_DELAY)
        state.pending = None
        try:
            await async_reconcile_card(hass)
        except Exception:  # noqa: BLE001 - the next change or start tries again
            _LOGGER.warning("Device Health card resource could not be updated", exc_info=True)

    state.pending = hass.async_create_background_task(run(), "ha_device_health card source")


def _watch(hass: HomeAssistant, state: _ResourceOwnership) -> None:
    """Follow Dashboard downloads being removed, updated or downloaded again."""
    resources = _resources(hass)
    if resources is None:
        return
    if _is_yaml(hass, resources):
        @callback
        def recheck(_now: Any) -> None:
            _schedule(hass, state)

        state.unsubscribe.append(async_track_time_interval(hass, recheck, YAML_RECHECK_INTERVAL))
    elif hasattr(resources, "async_add_change_set_listener"):
        async def changed(_change_set: Any) -> None:
            # Never change resources inside the caller's notification (it may
            # still iterate them); the pass runs after the burst instead.
            _schedule(hass, state)

        state.unsubscribe.append(resources.async_add_change_set_listener(changed))


async def async_register_card(hass: HomeAssistant) -> str:
    """Settle the card source now and follow later resource changes."""
    state = _ownership(hass)
    await _async_stop(hass, state)
    state.closed = False
    state.created = []
    try:
        result = await async_reconcile_card(hass)
        _watch(hass, state)
    except BaseException:
        await _async_stop(hass, state)
        raise
    return result


def card_url(hass: HomeAssistant) -> str:
    """The URL the dashboards load the card from at the moment."""
    return _ownership(hass).card_url


async def _async_stop(hass: HomeAssistant, state: _ResourceOwnership) -> None:
    """Stop following changes and remove the module this runtime added."""
    state.closed = True
    while state.unsubscribe:
        state.unsubscribe.pop()()
    pending, state.pending = state.pending, None
    if pending is not None and not pending.done():
        pending.cancel()
    async with state.lock:
        _set_extra(hass, state, False)


async def _async_hand_back(hass: HomeAssistant, resources: Any) -> str | None:
    """Point the integration's resource at the Dashboard download, or remove it.

    With the download on disk the resource keeps its ID and only its URL
    changes; without it the resource goes, since its static path is gone after
    the next restart. Other resources are not touched.
    """
    items = list(resources.async_items())
    own = [item for item in items if _is_ours(item.get("url", ""))]
    if not own:
        return None
    plugin_version = await async_plugin_version(hass)
    result = "removed"
    if plugin_version is not None and not any(_path(item.get("url", "")) in PLUGIN_PATHS for item in items):
        await resources.async_update_item(own[0]["id"], {"url": _plugin_url(hass, plugin_version)})
        own, result = own[1:], PLUGIN
    for item in own:
        await resources.async_delete_item(item["id"])
    return result


async def async_discard_created_card(hass: HomeAssistant) -> None:
    """A failed setup: stop following changes and delete what it created.

    Resources that existed before this setup stay, as does a created one that
    was edited meanwhile.
    """
    state = _ownership(hass)
    await _async_stop(hass, state)
    async with state.lock:
        if not state.created:
            return
        resources = _resources(hass)
        owned = await state.load()
        for record in list(state.created):
            await _delete_owned(state, resources, owned, record)
            state.created.remove(record)


async def async_unregister_card(hass: HomeAssistant, *, hand_back: bool = False) -> None:
    """Stop following changes; delete only resources with still-valid receipts.

    With the Dashboard download on disk (or with ``hand_back``, used when the
    entry is disabled) the integration's resource is handed back to the download
    instead, so removing or disabling the integration never leaves the card
    without a resource. YAML is never edited.
    """
    state = _ownership(hass)
    await _async_stop(hass, state)
    async with state.lock:
        resources = _resources(hass)
        if resources is None or not hasattr(resources, "async_delete_item"):
            # A missing collection does not prove the resources were removed.
            if await state.load():
                raise ValueError("Lovelace resources unavailable for ownership cleanup")
            return
        if _lovelace_mode(hass) == "yaml":
            return
        await _async_ensure_loaded(resources)
        owned = await _reconcile_owned(state, resources)
        if hand_back or await async_plugin_version(hass) is not None:
            await _async_hand_back(hass, resources)
            if owned:
                await state.save([])
            return
        for record in list(owned):
            await _delete_owned(state, resources, owned, record)


async def async_remove_card_resources(hass: HomeAssistant) -> str | None:
    """Integration removed: hand its resource back to the Dashboard download.

    Every resource on the integration's own path goes, or with the download on
    disk the first one points at it in place. Other resources are not touched;
    YAML is never edited.
    """
    state = _ownership(hass)
    async with state.lock:
        resources = _resources(hass)
        if (resources is None or not hasattr(resources, "async_delete_item")
                or _lovelace_mode(hass) == "yaml"):
            return None
        await _async_ensure_loaded(resources)
        result = await _async_hand_back(hass, resources)
        if await state.load():
            await state.save([])
        return result


async def async_remove_ownership_if_empty(hass: HomeAssistant) -> None:
    """Delete the receipt store once no owned resource remains to clean up."""
    state = _ownership(hass)
    async with state.lock:
        # A remaining receipt is the only record of a resource still to delete.
        if not await state.load():
            await state.store().async_remove()
