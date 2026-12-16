"""5.4 entities, battery threshold option, refresh service, button and diagnostics."""
import json

import pytest
from homeassistant import config_entries
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import EntityCategory
from homeassistant.core import Context
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import ServiceValidationError, Unauthorized
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_device_health import diagnostics
from custom_components.ha_device_health.const import CONF_BATTERY_THRESHOLD, CONF_GLOBAL_AGGREGATES, DOMAIN

PRIVATE_NAME = "Garage Door Sensor Private"


async def _setup(hass, options=None):
    assert await async_setup_component(hass, "lovelace", {})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    entry = result["result"]
    await hass.async_block_till_done()
    if options is not None:
        hass.config_entries.async_update_entry(entry, options=options)
        await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    return entry


async def _existing_entry(hass, options):
    """An entry as an earlier release stored it (5.3 created it with no options)."""
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN, title="Device Health", data={}, options=options)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    return entry


def _device(hass, *, link=None, battery=None, name=PRIVATE_NAME, suffix="garage"):
    """One physical device with a connectivity link and a battery sensor."""
    source = MockConfigEntry(domain="test")
    source.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=source.entry_id, identifiers={("test", suffix)}, name=name)
    registry = er.async_get(hass)
    if link is not None:
        entity = registry.async_get_or_create("binary_sensor", "test", f"{suffix}_link", device_id=device.id, config_entry=source)
        hass.states.async_set(entity.entity_id, link, {"device_class": "connectivity"})
    if battery is not None:
        entity = registry.async_get_or_create("sensor", "test", f"{suffix}_battery", device_id=device.id, config_entry=source)
        hass.states.async_set(entity.entity_id, str(battery), {"device_class": "battery", "unit_of_measurement": "%"})
    return device


async def test_new_entities_have_categories_and_counts_without_names(hass):
    _device(hass, link="off", battery=10)
    _device(hass, link="on", battery=15, name="Second", suffix="second")
    _device(hass, link="on", battery=90, name="Third", suffix="third")
    entry = await _setup(hass, {CONF_GLOBAL_AGGREGATES: True})
    await hass.async_block_till_done()
    assert hass.states.get("sensor.device_health_offline").state == "1"
    assert hass.states.get("sensor.device_health_low_battery").state == "2"
    # Offline with a low battery is still one device with problems.
    problems = hass.states.get("sensor.device_health_problem_devices")
    assert problems.state == "2" and problems.attributes["state_class"] == "measurement"
    assert hass.states.get("binary_sensor.device_health_problem").state == "on"
    registry = er.async_get(hass)
    assert registry.async_get("sensor.device_health_last_refresh").entity_category is EntityCategory.DIAGNOSTIC
    assert hass.states.get("sensor.device_health_last_refresh").attributes["device_class"] == "timestamp"
    assert registry.async_get("button.device_health_refresh").entity_category is None
    for item in er.async_entries_for_config_entry(registry, entry.entry_id):
        state = hass.states.get(item.entity_id)
        assert PRIVATE_NAME not in json.dumps(dict(state.attributes)), item.entity_id
        assert item.unique_id == f"{entry.entry_id}_{item.translation_key}"


async def test_battery_threshold_option_defaults_to_20_and_changes_the_count(hass):
    _device(hass, battery=30)
    entry = await _setup(hass, {CONF_GLOBAL_AGGREGATES: True})
    assert hass.states.get("sensor.device_health_low_battery").state == "0"
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    assert flow["type"] is FlowResultType.FORM
    defaults = {str(key): key.default() for key in flow["data_schema"].schema}
    assert defaults == {CONF_GLOBAL_AGGREGATES: True, CONF_BATTERY_THRESHOLD: 20}
    result = await hass.config_entries.options.async_configure(
        flow["flow_id"], {CONF_GLOBAL_AGGREGATES: True, CONF_BATTERY_THRESHOLD: 35})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert entry.options[CONF_BATTERY_THRESHOLD] == 35
    assert hass.states.get("sensor.device_health_low_battery").state == "1"
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    with pytest.raises(Exception):
        await hass.config_entries.options.async_configure(
            flow["flow_id"], {CONF_GLOBAL_AGGREGATES: True, CONF_BATTERY_THRESHOLD: 101})


async def test_battery_threshold_option_is_a_number_box_with_percent(hass):
    """The frontend gets a box that shows the value, not a bare slider."""
    from homeassistant.helpers.selector import NumberSelector

    entry = await _setup(hass, {CONF_GLOBAL_AGGREGATES: True, CONF_BATTERY_THRESHOLD: 0})
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    fields = {str(key): (key, value) for key, value in flow["data_schema"].schema.items()}
    key, selector = fields[CONF_BATTERY_THRESHOLD]
    assert isinstance(selector, NumberSelector)
    number = selector.serialize()["selector"]["number"]
    assert {name: number[name] for name in ("min", "max", "step", "unit_of_measurement", "mode")} == {
        "min": 1, "max": 100, "step": 1, "unit_of_measurement": "%", "mode": "box"}
    # A stored 0 (allowed before) stays in force until saved and shows as 1.
    assert key.default() == 1
    assert entry.options[CONF_BATTERY_THRESHOLD] == 0
    result = await hass.config_entries.options.async_configure(
        flow["flow_id"], {CONF_GLOBAL_AGGREGATES: True, CONF_BATTERY_THRESHOLD: 25.0})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert entry.options[CONF_BATTERY_THRESHOLD] == 25 and type(entry.options[CONF_BATTERY_THRESHOLD]) is int
    for bad in (0, 101):
        flow = await hass.config_entries.options.async_init(entry.entry_id)
        with pytest.raises(Exception):
            await hass.config_entries.options.async_configure(
                flow["flow_id"], {CONF_GLOBAL_AGGREGATES: True, CONF_BATTERY_THRESHOLD: bad})
    assert entry.options[CONF_BATTERY_THRESHOLD] == 25


async def test_the_card_reads_the_battery_threshold_of_the_integration(hass, hass_ws_client, hass_read_only_access_token):
    """5.4.3: one threshold. Every user's card counts with the integration option."""
    entry = await _setup(hass, {CONF_GLOBAL_AGGREGATES: True})
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id({"type": f"{DOMAIN}/access"})
    assert (await client.receive_json())["result"]["battery_threshold"] == 20
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    await hass.config_entries.options.async_configure(flow["flow_id"], {CONF_GLOBAL_AGGREGATES: True, CONF_BATTERY_THRESHOLD: 35})
    await hass.async_block_till_done()
    await client.send_json_auto_id({"type": f"{DOMAIN}/access"})
    assert (await client.receive_json())["result"]["battery_threshold"] == 35


async def test_refresh_service_returns_counts_and_updates_published_entities(hass, hass_admin_user, hass_read_only_user):
    _device(hass, link="off", battery=12)
    await _setup(hass, {CONF_GLOBAL_AGGREGATES: True})
    before = hass.states.get("sensor.device_health_last_refresh").state
    response = await hass.services.async_call(
        DOMAIN, "refresh", {}, blocking=True, return_response=True, context=Context(user_id=hass_admin_user.id))
    assert {key: response[key] for key in ("offline", "low_battery", "problem_devices", "problem", "battery_threshold", "published")} == {
        "offline": 1, "low_battery": 1, "problem_devices": 1, "problem": True, "battery_threshold": 20, "published": True}
    assert PRIVATE_NAME not in json.dumps(response)
    await hass.async_block_till_done()
    assert hass.states.get("sensor.device_health_last_refresh").state >= before
    with pytest.raises(Unauthorized):
        await hass.services.async_call(DOMAIN, "refresh", {}, blocking=True, context=Context(user_id=hass_read_only_user.id))
    # Automations (no user) may refresh without a response.
    assert await hass.services.async_call(DOMAIN, "refresh", {}, blocking=True) is None


async def test_refresh_without_published_aggregates_answers_the_admin_only(hass, hass_admin_user):
    _device(hass, battery=5)
    entry = await _existing_entry(hass, {CONF_GLOBAL_AGGREGATES: False})
    response = await hass.services.async_call(
        DOMAIN, "refresh", {}, blocking=True, return_response=True, context=Context(user_id=hass_admin_user.id))
    assert response["low_battery"] == 1 and response["published"] is False
    assert not er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)
    assert await hass.config_entries.async_unload(entry.entry_id)
    with pytest.raises(ServiceValidationError):
        await hass.services.async_call(
            DOMAIN, "refresh", {}, blocking=True, return_response=True, context=Context(user_id=hass_admin_user.id))


async def test_refresh_button_uses_the_presser_context(hass, hass_admin_user, hass_read_only_user):
    await _setup(hass, {CONF_GLOBAL_AGGREGATES: True})
    await hass.services.async_call(
        "button", "press", {"entity_id": "button.device_health_refresh"}, blocking=True, context=Context(user_id=hass_admin_user.id))
    assert hass.states.get("button.device_health_refresh").state not in ("unknown", "unavailable")
    with pytest.raises(Unauthorized):
        await hass.services.async_call(
            "button", "press", {"entity_id": "button.device_health_refresh"}, blocking=True,
            context=Context(user_id=hass_read_only_user.id))


async def test_turning_aggregates_off_clears_every_published_state(hass):
    entry = await _setup(hass, {CONF_GLOBAL_AGGREGATES: True})
    ids = [item.entity_id for item in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)]
    assert len(ids) == 6
    hass.config_entries.async_update_entry(entry, options={CONF_GLOBAL_AGGREGATES: False})
    await hass.async_block_till_done()
    assert all(hass.states.get(entity_id) is None for entity_id in ids)
    # Registry entries (and their unique IDs) stay for a later opt-in.
    assert len(er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)) == 6


async def test_diagnostics_hold_counts_and_flags_only(hass):
    _device(hass, link="off", battery=12)
    entry = await _setup(hass, {CONF_GLOBAL_AGGREGATES: True, CONF_BATTERY_THRESHOLD: 25})
    result = await diagnostics.async_get_config_entry_diagnostics(hass, entry)
    assert result["options"] == {"global_aggregates": True, "battery_threshold": 25}
    assert result["aggregates"]["offline"] == 1 and result["aggregates"]["problem_devices"] == 1
    dumped = json.dumps(result)
    assert PRIVATE_NAME not in dumped and "binary_sensor." not in dumped and "sensor." not in dumped


async def test_5_3_entry_without_a_stored_choice_publishes_the_totals(hass, hass_ws_client):
    """5.3 created entries with data={} and no options; only saving the options stored a value."""
    entry = await _existing_entry(hass, {})
    assert len(er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)) == 6
    assert hass.states.get("binary_sensor.device_health_problem") is not None
    assert entry.options == {}, "nothing is written to an existing entry"
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    defaults = {str(key): key.default() for key in flow["data_schema"].schema}
    assert defaults[CONF_GLOBAL_AGGREGATES] is True
    result = await diagnostics.async_get_config_entry_diagnostics(hass, entry)
    assert result["options"]["global_aggregates"] is True
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/access"})
    assert (await client.receive_json())["result"]["totals"] is True


@pytest.mark.parametrize("stored", [False, True])
async def test_a_stored_choice_is_kept(hass, hass_ws_client, hass_read_only_access_token, stored):
    entry = await _existing_entry(hass, {CONF_GLOBAL_AGGREGATES: stored})
    assert entry.options == {CONF_GLOBAL_AGGREGATES: stored}
    published = er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)
    assert len(published) == (6 if stored else 0)
    assert (hass.states.get("binary_sensor.device_health_problem") is not None) is stored
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    defaults = {str(key): key.default() for key in flow["data_schema"].schema}
    assert defaults[CONF_GLOBAL_AGGREGATES] is stored
    # A household user learns only whether the totals are published.
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id({"type": f"{DOMAIN}/access"})
    access = (await client.receive_json())["result"]
    assert access["totals"] is stored and "entry_id" not in access
