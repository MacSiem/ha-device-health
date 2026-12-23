"""5.4.4: one computation per burst of changes, and a failed setup cleans up."""
import time
from datetime import timedelta
from unittest.mock import patch

import pytest
from homeassistant import config_entries
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.translation import async_get_exception_message
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed

from custom_components.ha_device_health import native, notifications
from custom_components.ha_device_health.const import DOMAIN

BATTERY = {"device_class": "battery", "unit_of_measurement": "%"}
LOW = "sensor.device_health_low_battery"


async def _setup(hass):
    assert await async_setup_component(hass, "lovelace", {})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    await hass.async_block_till_done()
    assert result["result"].state is ConfigEntryState.LOADED
    return result["result"]


async def _later(hass, seconds):
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=seconds))
    await hass.async_block_till_done()


def _counter(calls):
    original = native.evaluate

    def counting(*args, **kwargs):
        calls.append(1)
        return original(*args, **kwargs)

    return patch.object(native, "evaluate", counting)


async def test_a_burst_is_one_computation_and_keeps_the_last_change(hass):
    await _setup(hass)
    calls = []
    with _counter(calls):
        for index in range(50):
            hass.states.async_set(f"sensor.remote_{index}_battery", "10", BATTERY)
            await hass.async_block_till_done()
        hass.states.async_set("sensor.remote_0_battery", "90", BATTERY)
        await hass.async_block_till_done()
        assert calls == []
        await _later(hass, native.COALESCE_SECONDS + 0.1)
        assert len(calls) == 1
    assert hass.states.get(LOW).state == "49"


async def test_a_change_after_a_computation_is_not_lost(hass):
    await _setup(hass)
    calls = []
    with _counter(calls):
        hass.states.async_set("sensor.one_battery", "10", BATTERY)
        await hass.async_block_till_done()
        await _later(hass, native.COALESCE_SECONDS + 0.1)
        # Arrives during the cooldown that follows the computation.
        hass.states.async_set("sensor.two_battery", "10", BATTERY)
        await hass.async_block_till_done()
        await _later(hass, 2 * native.COALESCE_SECONDS + 0.2)
        assert len(calls) == 2
    assert hass.states.get(LOW).state == "2"


async def test_the_alarm_waits_only_a_few_seconds(hass):
    assert native.COALESCE_SECONDS <= 3
    await _setup(hass)
    hass.states.async_set("sensor.one_battery", "10", BATTERY)
    await hass.async_block_till_done()
    await _later(hass, native.COALESCE_SECONDS + 0.1)
    assert hass.states.get("binary_sensor.device_health_problem").state == "on"


@pytest.mark.parametrize("how", ["unload", "stop"])
async def test_a_pending_computation_is_cancelled(hass, how):
    entry = await _setup(hass)
    calls = []
    with _counter(calls):
        hass.states.async_set("sensor.one_battery", "10", BATTERY)
        await hass.async_block_till_done()
        if how == "unload":
            assert await hass.config_entries.async_unload(entry.entry_id)
        else:
            hass.bus.async_fire(EVENT_HOMEASSISTANT_STOP)
        await hass.async_block_till_done()
        calls.clear()
        await _later(hass, 3 * native.COALESCE_SECONDS)
        assert calls == []


async def test_3000_entities(hass):
    """Measurement: 3000 connectivity and battery entities, a burst of 300 changes."""
    source = MockConfigEntry(domain="test")
    source.add_to_hass(hass)
    devices, registry = dr.async_get(hass), er.async_get(hass)
    ids = []
    for number in range(1500):
        device = devices.async_get_or_create(config_entry_id=source.entry_id, identifiers={("test", str(number))})
        for domain, suffix, value, attrs in (
                ("binary_sensor", "link", "on", {"device_class": "connectivity"}),
                ("sensor", "battery", "80", BATTERY)):
            entity = registry.async_get_or_create(
                domain, "test", f"{number}_{suffix}", device_id=device.id, config_entry=source)
            hass.states.async_set(entity.entity_id, value, attrs)
            ids.append(entity.entity_id)
    await _setup(hass)
    calls = []
    with _counter(calls):
        started = time.perf_counter()
        for entity_id in [item for item in ids if item.startswith("sensor.")][:300]:
            hass.states.async_set(entity_id, "10", BATTERY)
            await hass.async_block_till_done()
        await _later(hass, native.COALESCE_SECONDS + 0.1)
        elapsed = time.perf_counter() - started
    print(f"\nMEASURE 3000 entities, 300 changes: {len(calls)} computations, {elapsed:.3f} s")
    assert hass.states.get(LOW).state == "300"
    assert len(calls) == 1


async def test_refresh_without_an_entry_explains_itself_in_both_languages(hass):
    entry = await _setup(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert hass.services.has_service(DOMAIN, "refresh")
    with pytest.raises(ServiceValidationError) as error:
        await hass.services.async_call(DOMAIN, "refresh", {}, blocking=True)
    assert error.value.translation_key == "not_loaded"
    for language, words in (("en", "not set up or not loaded"), ("pl", "nie jest załadowana")):
        hass.config.language = language
        await async_setup_component(hass, "homeassistant", {})
        from homeassistant.helpers.translation import async_get_translations
        strings = await async_get_translations(hass, language, "exceptions", [DOMAIN])
        assert words in strings[f"component.{DOMAIN}.exceptions.not_loaded.message"]


async def test_the_notification_is_polish_on_a_polish_server(hass, freezer):
    hass.config.language = "pl"
    hass.states.async_set("sensor.pilot_battery", "5", {**BATTERY, "friendly_name": "Pilot"})
    await _setup(hass)
    freezer.tick(timedelta(seconds=notifications.DEBOUNCE_SECONDS + 1))
    async_fire_time_changed(hass)
    await hass.async_block_till_done(wait_background_tasks=True)
    from homeassistant.components import persistent_notification
    shown = persistent_notification._async_get_or_create_notifications(hass)[notifications.NOTIFICATION_ID]
    assert shown["title"] == "Device Health: urządzenia wymagające uwagi (1)"
    assert "- Pilot: niska bateria (5\u00a0%)" in shown["message"]


def _urls(hass):
    return [item["url"] for item in hass.data["lovelace"].resources.async_items()]


async def _failing_setup(hass, preexisting=()):
    assert await async_setup_component(hass, "lovelace", {})
    resources = hass.data["lovelace"].resources
    await resources.async_load()
    resources.loaded = True
    for url in preexisting:
        await resources.async_create_item({"res_type": "module", "url": url})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN, title="Device Health", data={}, options={})
    entry.add_to_hass(hass)

    async def fail(*args):
        raise RuntimeError("late failure")

    calls = []
    with patch.object(notifications, "async_setup_notifications", fail), _counter(calls):
        assert not await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        assert entry.state is ConfigEntryState.SETUP_ERROR
        calls.clear()
        hass.states.async_set("sensor.one_battery", "10", BATTERY)
        await hass.async_block_till_done()
        await _later(hass, 60)
        assert calls == []  # No listener or timer of the attempt is left.
    return entry


async def test_a_failed_setup_removes_what_it_created(hass, hass_storage):
    entry = await _failing_setup(hass, preexisting=("/local/other.js",))
    assert _urls(hass) == ["/local/other.js"]
    assert entry.entry_id not in hass.data[DOMAIN]
    assert er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id) == []
    assert dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id) == []
    assert hass.states.get(LOW) is None
    assert not hass_storage.get("ha_device_health.frontend", {}).get("data", {}).get("owned_resources")
    # The next attempt succeeds from a clean state.
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED and hass.states.get(LOW) is not None


async def test_a_failed_setup_keeps_what_was_there_before(hass, hass_storage):
    entry = await _setup(hass)
    registry = er.async_get(hass)
    registry.async_update_entity(LOW, name="My name")
    kept_entities = {item.entity_id for item in er.async_entries_for_config_entry(registry, entry.entry_id)}
    urls = _urls(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    # An unload deletes the own resource; one the administrator keeps must stay.
    resources = hass.data["lovelace"].resources
    await resources.async_create_item({"res_type": "module", "url": urls[0]})
    hass_storage["ha_device_health.notifications"] = {
        "version": 1, "minor_version": 1, "key": "ha_device_health.notifications", "data": {"settings": {"persistent": False}}}

    async def fail(*args):
        raise RuntimeError("late failure")

    with patch.object(notifications, "async_setup_notifications", fail):
        assert not await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    assert _urls(hass) == urls
    assert {item.entity_id for item in er.async_entries_for_config_entry(registry, entry.entry_id)} == kept_entities
    assert registry.async_get(LOW).name == "My name"
    assert hass_storage["ha_device_health.notifications"]["data"]["settings"] == {"persistent": False}
