"""Device Health in a real Home Assistant test instance."""
import json
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from homeassistant import config_entries
from homeassistant.components import frontend
from homeassistant.config_entries import ConfigEntryDisabler, ConfigEntryState
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import device_registry as dr, entity_registry as er, issue_registry as ir
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util

from custom_components.ha_device_health import frontend as dh_frontend, native
from custom_components.ha_device_health.const import CONF_GLOBAL_AGGREGATES, DOMAIN

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "custom_components" / DOMAIN
CARD_URL = "/ha_device_health/ha-device-health.js?v=5.4.4"
LEGACY_HACS_URL = "/hacsfiles/ha-device-health/ha-device-health.js?hacstag=123456789432"
UNRELATED_URL = "/hacsfiles/other-card/other-card.js?hacstag=1"


async def _resources(hass):
    resources = hass.data["lovelace"].resources
    if not resources.loaded:
        await resources.async_load()
        resources.loaded = True
    return resources


async def _add_resource(hass, url):
    return await (await _resources(hass)).async_create_item({"res_type": "module", "url": url})


async def _urls(hass):
    return sorted(item["url"] for item in (await _resources(hass)).async_items())


async def _setup(hass, *, aggregates=False):
    assert await async_setup_component(hass, "lovelace", {})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    entry = result["result"]
    if aggregates:
        hass.config_entries.async_update_entry(entry, options={CONF_GLOBAL_AGGREGATES: True})
        await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    return entry


async def test_config_flow_needs_no_input_and_allows_one_entry(hass):
    entry = await _setup(hass)
    # A new install stores the choice: the device totals are published out of the box.
    assert entry.data == {} and entry.options == {CONF_GLOBAL_AGGREGATES: True}
    again = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert again["type"] is FlowResultType.ABORT and again["reason"] == "already_configured"
    assert await _urls(hass) == [CARD_URL]
    assert len(er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)) == 6
    assert hass.states.get("binary_sensor.device_health_problem") is not None


async def test_opted_in_aggregates_have_translations_and_a_service_device(hass):
    entry = await _setup(hass, aggregates=True)
    entities = er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)
    assert sorted(item.translation_key for item in entities) == [
        "last_refresh", "low_battery", "offline", "problem", "problem_devices", "refresh"]
    assert sorted(item.unique_id for item in entities) == sorted(
        f"{entry.entry_id}_{key}" for key in ("last_refresh", "low_battery", "offline", "problem", "problem_devices", "refresh"))
    device_ids = {item.device_id for item in entities}
    assert len(device_ids) == 1 and None not in device_ids
    device = dr.async_get(hass).async_get(device_ids.pop())
    assert device.name == "Device Health"
    assert device.entry_type is dr.DeviceEntryType.SERVICE
    assert device.sw_version == "5.4.4"
    for language in ("en", "pl"):
        strings = json.loads((COMPONENT / "translations" / f"{language}.json").read_text(encoding="utf-8"))
        for item in entities:
            assert strings["entity"][item.domain][item.translation_key]["name"]
        assert strings["options"]["step"]["init"]["data"][CONF_GLOBAL_AGGREGATES]
        assert "legacy_card_resource" not in strings["issues"]


def _issues(hass):
    return [issue_id for (domain, issue_id) in ir.async_get(hass).issues if domain == DOMAIN]


def _items(hass):
    return [(item["id"], item["url"]) for item in hass.data["lovelace"].resources.async_items()]


def _extra_modules(hass):
    extra = hass.data.get(frontend.DATA_EXTRA_MODULE_URL)
    return [url for url in (getattr(extra, "urls", extra) or ()) if "ha-device-health" in url]


@pytest.fixture
def config_dir(hass, tmp_path):
    hass.config.config_dir = str(tmp_path)
    yield tmp_path


@pytest.fixture
def fast_reconcile():
    with patch.object(dh_frontend, "RECONCILE_DELAY", 0):
        yield


def _plugin(hass, version):
    """Write or remove the Dashboard (HACS plugin) download, as HACS does."""
    path = Path(hass.config.path("www", "community", "ha-device-health", "ha-device-health.js"))
    if version is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"/* HA Tools split — ha-device-health v{version} (2026-12-07) — single-tool standalone repo */\n")


def _shift(delta):
    major, minor, patch_ = (int(part) for part in dh_frontend.VERSION.split("."))
    return f"{major}.{minor}.{patch_ + delta}"


def _stored(hass_storage, *items):
    hass_storage["lovelace_resources"] = {"version": 1, "minor_version": 1, "key": "lovelace_resources",
                                          "data": {"items": [{"id": item_id, "type": "module", "url": url}
                                                             for item_id, url in items]}}


async def _settle(hass):
    # The reconcile runs as a background task after the change notification.
    for _ in range(3):
        await hass.async_block_till_done(wait_background_tasks=True)


async def test_dashboard_resource_of_the_same_version_is_switched_in_place_without_repair(hass, config_dir, hass_storage):
    """T3: plugin and integration of one version: one resource, the integration's, same ID."""
    _plugin(hass, dh_frontend.VERSION)
    _stored(hass_storage, ("hacs", LEGACY_HACS_URL), ("other", UNRELATED_URL))
    assert await async_setup_component(hass, "repairs", {})
    entry = await _setup(hass)
    assert _items(hass) == [("hacs", CARD_URL), ("other", UNRELATED_URL)]
    assert _extra_modules(hass) == [] and _issues(hass) == []
    # T6: removing the integration hands the same resource back to the Dashboard download.
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert _items(hass) == [("hacs", f"/local/community/ha-device-health/ha-device-health.js?v={dh_frontend.VERSION}"),
                            ("other", UNRELATED_URL)]
    assert _issues(hass) == []


async def test_newer_dashboard_download_keeps_its_resource(hass, config_dir, hass_storage):
    """T3a: the newer copy wins; the HACS resource stays as HACS set it."""
    _plugin(hass, _shift(1))
    _stored(hass_storage, ("own", CARD_URL), ("hacs", LEGACY_HACS_URL))
    entry = await _setup(hass)
    assert _items(hass) == [("hacs", LEGACY_HACS_URL)]
    assert _extra_modules(hass) == [] and _issues(hass) == []
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert _items(hass) == [("hacs", LEGACY_HACS_URL)]


async def test_older_dashboard_download_is_switched_to_the_integration(hass, config_dir, hass_storage):
    """T3b: the integration is newer; the HACS resource points at it in place."""
    _plugin(hass, "4.3.2")
    _stored(hass_storage, ("hacs", LEGACY_HACS_URL))
    await _setup(hass)
    assert _items(hass) == [("hacs", CARD_URL)]


async def test_resource_changes_are_followed_without_restart(hass, config_dir, hass_storage, fast_reconcile):
    """T4/T5/T5a in a real core: the resource collection listener keeps one source."""
    _plugin(hass, dh_frontend.VERSION)
    _stored(hass_storage, ("hacs", LEGACY_HACS_URL))
    entry = await _setup(hass)
    resources = hass.data["lovelace"].resources
    assert _items(hass) == [("hacs", CARD_URL)]
    # Re-download of the same version: HACS adds its resource again.
    await resources.async_create_item({"res_type": "module", "url": LEGACY_HACS_URL})
    await _settle(hass)
    assert _items(hass) == [("hacs", CARD_URL)]
    # Update to a newer version: new file, then HACS adds its resource.
    _plugin(hass, _shift(2))
    await resources.async_create_item({"res_type": "module", "url": LEGACY_HACS_URL + "2"})
    await _settle(hass)
    assert await _urls(hass) == [LEGACY_HACS_URL + "2"]
    # Remove in HACS: files first, then its resource. The integration's comes back at once.
    _plugin(hass, None)
    await resources.async_delete_item(resources.async_items()[0]["id"])
    await _settle(hass)
    assert await _urls(hass) == [CARD_URL]
    assert _issues(hass) == [] and _extra_modules(hass) == []
    # After unload nothing follows any more (and the owned resource goes, as before).
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert await _urls(hass) == []
    await resources.async_create_item({"res_type": "module", "url": LEGACY_HACS_URL})
    await _settle(hass)
    assert await _urls(hass) == [LEGACY_HACS_URL]


async def test_retired_repair_of_5_4_1_is_removed_on_update(hass, config_dir, hass_storage):
    """T10: the resource was switched by the 5.4.1 repair, its issue is still registered."""
    _plugin(hass, dh_frontend.VERSION)
    _stored(hass_storage, ("hacs", "/ha_device_health/ha-device-health.js?v=old"))
    ir.async_create_issue(hass, DOMAIN, "legacy_card_resource", is_fixable=True,
                          severity=ir.IssueSeverity.WARNING, translation_key="legacy_card_resource")
    assert _issues(hass) == ["legacy_card_resource"]
    await _setup(hass)
    assert _issues(hass) == []
    assert _items(hass) == [("hacs", CARD_URL)]


async def test_disabling_the_integration_hands_the_card_back(hass, config_dir, hass_storage):
    _plugin(hass, dh_frontend.VERSION)
    _stored(hass_storage, ("hacs", LEGACY_HACS_URL))
    entry = await _setup(hass)
    assert _items(hass) == [("hacs", CARD_URL)]
    assert await hass.config_entries.async_set_disabled_by(entry.entry_id, ConfigEntryDisabler.USER)
    await hass.async_block_till_done()
    assert _items(hass) == [("hacs", f"/local/community/ha-device-health/ha-device-health.js?v={dh_frontend.VERSION}")]
    assert await hass.config_entries.async_set_disabled_by(entry.entry_id, None)
    await hass.async_block_till_done()
    assert _items(hass) == [("hacs", CARD_URL)]


async def test_disabling_without_the_download_removes_a_switched_resource(hass, config_dir, hass_storage):
    _stored(hass_storage, ("switched", CARD_URL), ("other", UNRELATED_URL))
    entry = await _setup(hass)
    assert await hass.config_entries.async_set_disabled_by(entry.entry_id, ConfigEntryDisabler.USER)
    await hass.async_block_till_done()
    assert _items(hass) == [("other", UNRELATED_URL)]


async def test_a_copy_at_another_path_is_left_to_the_administrator(hass, config_dir):
    assert await async_setup_component(hass, "lovelace", {})
    assert await async_setup_component(hass, "repairs", {})
    manual = "/local/my-cards/ha-device-health.js"
    await _add_resource(hass, manual)
    entry = await _setup(hass)
    assert await _urls(hass) == [manual], "nothing is added next to the administrator's copy"
    assert _issues(hass) == [] and _extra_modules(hass) == []
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert await _urls(hass) == [manual]


async def test_removing_the_integration_removes_a_switched_resource(hass, config_dir, hass_storage):
    _stored(hass_storage, ("switched", CARD_URL), ("other", UNRELATED_URL))
    entry = await _setup(hass)
    assert await _urls(hass) == sorted([CARD_URL, UNRELATED_URL])
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert await _urls(hass) == [UNRELATED_URL]


def _yaml_resources(*urls):
    """YAML-managed resources. Home Assistant 2025.2 has only `mode` for the default dashboard and its resources."""
    from homeassistant.components.lovelace import const

    key = getattr(const, "CONF_RESOURCE_MODE", "mode")
    return {"lovelace": {key: "yaml", "resources": [{"url": url, "type": "module"} for url in urls]}}


async def test_yaml_resources_without_the_card_get_the_module_and_no_repair(hass, config_dir):
    """T7a: YAML is never edited; the integration adds its module (5.4.1 added nothing)."""
    assert await async_setup_component(hass, "lovelace", _yaml_resources())
    entry = await _setup(hass)
    modules = _extra_modules(hass)
    assert len(modules) == 1 and modules[0].startswith(CARD_URL)
    assert _issues(hass) == []
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert _extra_modules(hass) == [] and _issues(hass) == []


async def test_yaml_resource_with_the_integration_card_adds_nothing(hass, config_dir):
    assert await async_setup_component(hass, "lovelace", _yaml_resources(CARD_URL))
    await _setup(hass)
    assert _extra_modules(hass) == [] and _issues(hass) == []


async def test_yaml_dashboard_download_is_followed_on_disk(hass, config_dir, fast_reconcile):
    """T7: YAML lists the Dashboard download; removing it brings the module without a restart."""
    _plugin(hass, dh_frontend.VERSION)
    assert await async_setup_component(hass, "lovelace", _yaml_resources(LEGACY_HACS_URL))
    await _setup(hass)
    assert _extra_modules(hass) == [] and _issues(hass) == []
    _plugin(hass, None)
    async_fire_time_changed(hass, dt_util.utcnow() + dh_frontend.YAML_RECHECK_INTERVAL)
    await _settle(hass)
    assert len(_extra_modules(hass)) == 1
    _plugin(hass, dh_frontend.VERSION)
    async_fire_time_changed(hass, dt_util.utcnow() + 2 * dh_frontend.YAML_RECHECK_INTERVAL)
    await _settle(hass)
    assert _extra_modules(hass) == []
    assert [item["url"] for item in hass.data["lovelace"].resources.async_items()] == [LEGACY_HACS_URL]


async def test_unload_and_remove_delete_only_own_resource_and_data(hass, hass_storage):
    assert await async_setup_component(hass, "lovelace", {})
    await _add_resource(hass, UNRELATED_URL)
    entry = await _setup(hass)
    assert await _urls(hass) == sorted([CARD_URL, UNRELATED_URL])
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert await _urls(hass) == [UNRELATED_URL]
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert await _urls(hass) == sorted([CARD_URL, UNRELATED_URL])
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert await _urls(hass) == [UNRELATED_URL]
    # 5.4.3: only the administrator's settings are kept, as a recovery source.
    assert not [key for key in hass_storage if key.startswith(DOMAIN)
                and key not in (f"{DOMAIN}.recovery", f"{DOMAIN}.notifications")]


async def _coalesced(hass):
    """Let the collected changes be computed."""
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=native.COALESCE_SECONDS + 0.1))
    await hass.async_block_till_done()


async def test_unrelated_state_changes_do_not_recompute_aggregates(hass):
    entry = await _setup(hass, aggregates=True)
    await _coalesced(hass)  # The changes made by setup itself.
    calls = []
    original = native.evaluate

    def counting(*args, **kwargs):
        calls.append(args)
        return original(*args, **kwargs)

    with patch.object(native, "evaluate", counting):
        for value in range(20):
            hass.states.async_set("sensor.kitchen_power", str(value), {"unit_of_measurement": "W", "device_class": "power"})
            hass.states.async_set("sensor.kitchen_humidity", str(40 + value), {"unit_of_measurement": "%", "device_class": "humidity"})
            await hass.async_block_till_done()
        await _coalesced(hass)
        assert calls == []
        hass.states.async_set("sensor.remote_battery", "10", {"unit_of_measurement": "%", "device_class": "battery"})
        await hass.async_block_till_done()
        await _coalesced(hass)
        assert calls
    assert hass.states.get("sensor.device_health_low_battery").state == "1"
    assert entry.state is ConfigEntryState.LOADED


async def test_household_user_gets_no_admin_data(hass, hass_ws_client, hass_read_only_access_token):
    entry = await _setup(hass)
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id({"type": f"{DOMAIN}/access"})
    access = await client.receive_json()
    assert access["success"] and "entry_id" not in access["result"] and access["result"]["can_manage"] is False
    assert access["result"]["totals"] is True
    for message in (
        {"type": f"{DOMAIN}/policy/get", "entry_id": entry.entry_id},
        {"type": f"{DOMAIN}/policy/set", "entry_id": entry.entry_id, "policy": {"schema": 1, "features": {}}, "revision": 0},
    ):
        await client.send_json_auto_id(message)
        denied = await client.receive_json()
        assert not denied["success"] and denied["error"]["code"] == "unauthorized"
    admin = await hass_ws_client(hass)
    await admin.send_json_auto_id({"type": f"{DOMAIN}/access"})
    access = await admin.receive_json()
    assert access["success"] and access["result"]["entry_id"] == entry.entry_id


async def test_aggregate_entity_ids_do_not_depend_on_language(hass):
    hass.config.language = "pl"
    entry = await _setup(hass, aggregates=True)
    entities = er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)
    assert sorted(item.entity_id for item in entities) == [
        "binary_sensor.device_health_problem",
        "button.device_health_refresh",
        "sensor.device_health_last_refresh",
        "sensor.device_health_low_battery",
        "sensor.device_health_offline",
        "sensor.device_health_problem_devices",
    ]
    for entity_id in ("sensor.device_health_low_battery", "sensor.device_health_offline", "sensor.device_health_problem_devices"):
        assert "unit_of_measurement" not in hass.states.get(entity_id).attributes
