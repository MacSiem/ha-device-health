"""Device Health in a real Home Assistant test instance."""
import json
from pathlib import Path
from unittest.mock import patch

from homeassistant import config_entries
from homeassistant.components.repairs.const import DOMAIN as REPAIRS_DOMAIN
from homeassistant.config_entries import ConfigEntryState
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import device_registry as dr, entity_registry as er, issue_registry as ir
from homeassistant.setup import async_setup_component

from custom_components.ha_device_health import native
from custom_components.ha_device_health.const import CONF_GLOBAL_AGGREGATES, DOMAIN

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "custom_components" / DOMAIN
CARD_URL = "/ha_device_health/ha-device-health.js?v=5.4.1"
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
    assert device.sw_version == "5.4.1"
    for language in ("en", "pl"):
        strings = json.loads((COMPONENT / "translations" / f"{language}.json").read_text(encoding="utf-8"))
        for item in entities:
            assert strings["entity"][item.domain][item.translation_key]["name"]
        assert strings["options"]["step"]["init"]["data"][CONF_GLOBAL_AGGREGATES]
        assert strings["issues"]["legacy_card_resource"]["fix_flow"]["step"]["confirm"]["description"]


async def test_existing_4_3_card_resource_is_kept_without_a_duplicate(hass):
    """Upgrading from the HACS Dashboard card keeps one card module loaded."""
    assert await async_setup_component(hass, "lovelace", {})
    assert await async_setup_component(hass, "repairs", {})
    await _add_resource(hass, LEGACY_HACS_URL)
    await _add_resource(hass, UNRELATED_URL)
    entry = await _setup(hass)
    assert await _urls(hass) == sorted([LEGACY_HACS_URL, UNRELATED_URL])
    issue = ir.async_get(hass).async_get_issue(DOMAIN, "legacy_card_resource")
    assert issue is not None and issue.is_fixable

    # 5.4.1: submitting the repair points the same resource at the bundled
    # card (same ID, no moment without a card module); nothing else changes.
    resources = await _resources(hass)
    legacy_id = next(item["id"] for item in resources.async_items() if item["url"] == LEGACY_HACS_URL)
    manager = hass.data[REPAIRS_DOMAIN]["flow_manager"]
    flow = await manager.async_init(DOMAIN, data={"issue_id": "legacy_card_resource"})
    assert flow["type"] is FlowResultType.FORM
    assert flow["description_placeholders"] == {"resources": LEGACY_HACS_URL}
    flow = await manager.async_configure(flow["flow_id"], {})
    assert flow["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert await _urls(hass) == sorted([CARD_URL, UNRELATED_URL])
    assert next(item["url"] for item in resources.async_items() if item["id"] == legacy_id) == CARD_URL
    assert ir.async_get(hass).async_get_issue(DOMAIN, "legacy_card_resource") is None
    assert entry.state is ConfigEntryState.LOADED


async def test_a_copy_at_another_path_is_left_to_the_administrator(hass):
    assert await async_setup_component(hass, "lovelace", {})
    assert await async_setup_component(hass, "repairs", {})
    manual = "/local/my-cards/ha-device-health.js"
    await _add_resource(hass, manual)
    await _setup(hass)
    manager = hass.data[REPAIRS_DOMAIN]["flow_manager"]
    flow = await manager.async_init(DOMAIN, data={"issue_id": "legacy_card_resource"})
    flow = await manager.async_configure(flow["flow_id"], {})
    assert flow["errors"] == {"base": "legacy_resource_remains"}
    assert await _urls(hass) == [manual]


async def test_removing_the_integration_removes_a_switched_resource(hass):
    assert await async_setup_component(hass, "lovelace", {})
    assert await async_setup_component(hass, "repairs", {})
    await _add_resource(hass, LEGACY_HACS_URL)
    await _add_resource(hass, UNRELATED_URL)
    entry = await _setup(hass)
    manager = hass.data[REPAIRS_DOMAIN]["flow_manager"]
    flow = await manager.async_init(DOMAIN, data={"issue_id": "legacy_card_resource"})
    await manager.async_configure(flow["flow_id"], {})
    await hass.async_block_till_done()
    assert await _urls(hass) == sorted([CARD_URL, UNRELATED_URL])
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert await _urls(hass) == [UNRELATED_URL]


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
    assert not [key for key in hass_storage if key.startswith(DOMAIN)]


async def test_unrelated_state_changes_do_not_recompute_aggregates(hass):
    entry = await _setup(hass, aggregates=True)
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
        assert calls == []
        hass.states.async_set("sensor.remote_battery", "10", {"unit_of_measurement": "%", "device_class": "battery"})
        await hass.async_block_till_done()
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
