"""5.4.4 review: the life of a reported problem, access while not loaded, failed setup steps."""
from datetime import timedelta
from unittest.mock import patch

import pytest
from homeassistant import config_entries
from homeassistant.components import persistent_notification
from homeassistant.config_entries import ConfigEntryDisabler, ConfigEntryState
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed, async_mock_service

from custom_components.ha_device_health import frontend, recovery
from custom_components.ha_device_health.const import DOMAIN
from custom_components.ha_device_health.notifications import NOTIFICATION_ID, STORE_KEY

BATTERY = {"device_class": "battery", "unit_of_measurement": "%"}
LINK = {"device_class": "connectivity"}
GATE, HALL = ("binary_sensor", "gate_link"), ("sensor", "hall_battery")


def _id(hass, entity):
    """Entity IDs of new registrations differ between Home Assistant versions."""
    domain, unique_id = entity
    return er.async_get(hass).async_get_entity_id(domain, "test", unique_id)


async def _setup(hass):
    assert await async_setup_component(hass, "lovelace", {})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    await hass.async_block_till_done()
    assert result["result"].state is ConfigEntryState.LOADED
    return result["result"]


def _device(hass, name, domain, suffix, state, attrs):
    source = MockConfigEntry(domain="test")
    source.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(config_entry_id=source.entry_id, identifiers={("test", name)}, name=name.title())
    entity = er.async_get(hass).async_get_or_create(domain, "test", f"{name}_{suffix}", device_id=device.id, config_entry=source)
    hass.states.async_set(entity.entity_id, state, attrs)
    return device


async def _wait(hass, freezer, minutes):
    """Let time pass in the steps of the periodic check."""
    for _ in range(max(1, minutes // 5)):
        freezer.tick(timedelta(minutes=min(minutes, 5)))
        async_fire_time_changed(hass)
        await hass.async_block_till_done()


def _note(hass):
    return persistent_notification._async_get_or_create_notifications(hass).get(NOTIFICATION_ID)


async def _phone(hass, entry, *services):
    await hass.data[DOMAIN][entry.entry_id]["notifier"].async_save_settings({"notify_services": list(services)})


@pytest.fixture
async def reported(hass, freezer):
    """A gate offline for over an hour and a low hall battery, both reported."""
    calls = async_mock_service(hass, "notify", "phone")
    gate = _device(hass, "gate", "binary_sensor", "link", "off", LINK)
    hall = _device(hass, "hall", "sensor", "battery", "8", BATTERY)
    entry = await _setup(hass)
    await _phone(hass, entry, "phone")
    await _wait(hass, freezer, 70)
    assert "- Gate: offline" in _note(hass)["message"] and "- Hall: low battery (8%)" in _note(hass)["message"]
    assert len(calls) == 2
    calls.clear()
    return entry, calls, gate, hall


async def test_a_restart_with_late_sensors_reports_nothing_again(hass, freezer, reported):
    entry, calls, _, _ = reported
    # What a restart leaves: the Store. The notification and the states are gone.
    assert await hass.config_entries.async_unload(entry.entry_id)
    persistent_notification._async_get_or_create_notifications(hass).clear()
    hass.data.pop(f"{DOMAIN}_notification_shown", None)
    hass.states.async_remove(_id(hass, GATE))
    hass.states.async_remove(_id(hass, HALL))
    assert await hass.config_entries.async_setup(entry.entry_id)
    await _wait(hass, freezer, 90)  # Longer than the hour that forgets a fixed problem.
    hass.states.async_set(_id(hass, GATE), "off", LINK)
    hass.states.async_set(_id(hass, HALL), "8", BATTERY)
    await _wait(hass, freezer, 130)
    assert calls == []
    assert "- Gate: offline" in _note(hass)["message"] and "- Hall: low battery (8%)" in _note(hass)["message"]


@pytest.mark.parametrize("state", ["unavailable", "unknown", None])
async def test_a_silent_sensor_keeps_the_notification(hass, freezer, reported, state):
    _, calls, _, _ = reported
    before = dict(_note(hass))
    for entity, attrs in ((GATE, LINK), (HALL, BATTERY)):
        entity_id = _id(hass, entity)
        if state is None:
            hass.states.async_remove(entity_id)
        else:
            hass.states.async_set(entity_id, state, attrs)
    await _wait(hass, freezer, 90)
    assert _note(hass) == before
    hass.states.async_set(_id(hass, GATE), "off", LINK)
    hass.states.async_set(_id(hass, HALL), "8", BATTERY)
    await _wait(hass, freezer, 70)
    assert _note(hass) == before and calls == []


async def test_a_problem_back_within_an_hour_is_shown_again_without_a_phone_message(hass, freezer, reported):
    _, calls, _, _ = reported
    hass.states.async_set(_id(hass, GATE), "on", LINK)
    hass.states.async_set(_id(hass, HALL), "21", BATTERY)
    await _wait(hass, freezer, 10)
    assert _note(hass) is None
    hass.states.async_set(_id(hass, HALL), "20", BATTERY)
    await _wait(hass, freezer, 10)
    assert "- Hall: low battery (20%)" in _note(hass)["message"] and calls == []


async def test_a_notification_dismissed_by_the_user_does_not_come_back(hass, freezer, reported):
    _, calls, _, _ = reported
    persistent_notification.async_dismiss(hass, NOTIFICATION_ID)
    hass.states.async_set(_id(hass, HALL), "21", BATTERY)
    await _wait(hass, freezer, 10)
    hass.states.async_set(_id(hass, HALL), "8", BATTERY)
    await _wait(hass, freezer, 10)
    assert _note(hass) is None and calls == []


async def test_removed_devices_do_not_hold_the_notification(hass, hass_storage, freezer, reported):
    _, _, gate, hall = reported
    # Home Assistant removes the entities of a removed device with their states.
    ids = [_id(hass, GATE), _id(hass, HALL)]
    for device in (gate, hall):
        dr.async_get(hass).async_remove_device(device.id)
    for entity_id in ids:
        hass.states.async_remove(entity_id)
    await _wait(hass, freezer, 5)
    assert _note(hass) is None
    assert hass_storage[STORE_KEY]["data"]["memory"]["notified"] == []


async def test_a_deleted_yaml_sensor_does_not_hold_the_notification_forever(hass, freezer):
    hass.states.async_set("sensor.pilot_battery", "5", {**BATTERY, "friendly_name": "Pilot"})
    await _setup(hass)
    await _wait(hass, freezer, 5)
    hass.states.async_remove("sensor.pilot_battery")
    await _wait(hass, freezer, 60)
    assert _note(hass) is not None
    freezer.tick(timedelta(hours=24))
    await _wait(hass, freezer, 5)
    assert _note(hass) is None


async def test_reload_keeps_the_notification_and_disabling_removes_it_until_enabled(hass, freezer, reported):
    entry, calls, _, _ = reported
    before = dict(_note(hass))
    assert await hass.config_entries.async_reload(entry.entry_id)
    assert _note(hass) == before
    assert await hass.config_entries.async_set_disabled_by(entry.entry_id, ConfigEntryDisabler.USER)
    await hass.async_block_till_done()
    assert _note(hass) is None
    assert await hass.config_entries.async_set_disabled_by(entry.entry_id, None)
    await _wait(hass, freezer, 5)
    assert _note(hass)["message"] == before["message"] and calls == []


async def test_removing_the_integration_removes_the_notification(hass, hass_storage, freezer, reported):
    entry, calls, _, _ = reported
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert _note(hass) is None
    assert hass_storage[STORE_KEY]["data"]["memory"]["notified"], "what was reported is kept"
    await _setup(hass)
    await _wait(hass, freezer, 5)
    assert _note(hass) is not None and calls == []


async def test_turning_the_channel_off_removes_the_notification_at_once(hass, freezer, reported):
    entry, calls, _, _ = reported
    notifier = hass.data[DOMAIN][entry.entry_id]["notifier"]
    await notifier.async_save_settings({"persistent": False, "notify_services": ["phone"]})
    assert _note(hass) is None
    await _wait(hass, freezer, 10)
    assert _note(hass) is None
    await notifier.async_save_settings({"persistent": True, "notify_services": ["phone"]})
    await _wait(hass, freezer, 5)
    assert _note(hass) is not None and calls == []


async def test_a_phone_that_appears_later_or_fails_once_gets_the_message(hass, freezer, hass_storage):
    good = async_mock_service(hass, "notify", "good")
    tries = []

    async def flaky(call):
        tries.append(call.data["message"])
        if len(tries) == 1:
            raise HomeAssistantError("no connection")

    hass.services.async_register("notify", "flaky", flaky)
    _device(hass, "hall", "sensor", "battery", "8", BATTERY)
    entry = await _setup(hass)
    await _phone(hass, entry, "good", "flaky", "late")
    await _wait(hass, freezer, 5)
    assert (len(good), len(tries)) == (1, 1)
    # The retry survives a restart.
    assert await hass.config_entries.async_reload(entry.entry_id)
    late = async_mock_service(hass, "notify", "late")
    await _wait(hass, freezer, 30)
    assert (len(good), len(tries), len(late)) == (1, 2, 1)
    assert "- Hall: low battery (8%)" in late[0].data["message"]
    assert hass_storage[STORE_KEY]["data"]["memory"]["pending"] == {}


async def test_names_are_escaped_in_home_assistant_only(hass, freezer):
    calls = async_mock_service(hass, "notify", "phone")
    hass.states.async_set("sensor.x_battery", "5", {**BATTERY, "friendly_name": "[Hall](https://evil.test)"})
    entry = await _setup(hass)
    await _phone(hass, entry, "phone")
    await _wait(hass, freezer, 5)
    assert "- \\[Hall\\](https\\://evil.test): low battery (5%)" in _note(hass)["message"]
    assert "- [Hall](https://evil.test): low battery (5%)" in calls[0].data["message"]


async def test_household_users_can_read_home_assistant_notifications(hass, freezer, hass_ws_client, hass_read_only_access_token):
    """Why the setting and the README warn about it."""
    _device(hass, "hall", "sensor", "battery", "8", BATTERY)
    await _setup(hass)
    await _wait(hass, freezer, 5)
    member = await hass_ws_client(hass, hass_read_only_access_token)
    await member.send_json_auto_id({"type": "persistent_notification/get"})
    assert "Hall" in (await member.receive_json())["result"][0]["message"]


async def _access(client):
    await client.send_json_auto_id({"type": f"{DOMAIN}/access"})
    return (await client.receive_json())["result"]


async def test_an_added_but_not_loaded_entry_is_not_absent(hass, hass_ws_client, hass_read_only_access_token):
    entry = await _setup(hass)
    member, admin = await hass_ws_client(hass, hass_read_only_access_token), await hass_ws_client(hass)
    assert (await _access(member))["status"] == "active"
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert await _access(member) == {"status": "not_loaded", "revision": None, "features": {}, "can_manage": False}
    assert (await _access(admin))["status"] == "not_loaded"
    assert await hass.config_entries.async_set_disabled_by(entry.entry_id, ConfigEntryDisabler.USER)
    assert (await _access(member))["status"] == "not_loaded"
    await admin.send_json_auto_id({"type": f"{DOMAIN}/access/subscribe"})
    assert (await admin.receive_json())["success"]
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert (await admin.receive_json())["event"] == {"changed": True}, "cards learn that it is gone"
    assert (await _access(member))["status"] == "absent"


@pytest.mark.parametrize("step", [(recovery, "async_restore"), (frontend, "_watch")])
async def test_a_failure_in_the_first_setup_steps_leaves_no_card_resource(hass, step):
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN, title="Device Health", data={}, options={})
    entry.add_to_hass(hass)

    def fail(*args):
        raise RuntimeError("early failure")

    with patch.object(*step, fail):
        assert not await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.SETUP_ERROR
    assert [item["url"] for item in hass.data["lovelace"].resources.async_items()] == []
    assert entry.entry_id not in hass.data[DOMAIN]
    assert await hass.config_entries.async_reload(entry.entry_id)
    assert entry.state is ConfigEntryState.LOADED


async def test_damaged_access_settings_have_their_own_answer_and_stay_closed(hass, hass_ws_client):
    entry = await _setup(hass)
    await hass.data[DOMAIN][entry.entry_id]["store"].async_save({"policy": {"schema": 9}, "revision": 0})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/access"})
    reply = await client.receive_json()
    assert not reply["success"] and reply["error"]["code"] == "invalid_policy"
