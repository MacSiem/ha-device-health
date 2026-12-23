"""5.4.4 second review: rows of "Notification states" in docs/device-health-backend-contract.md,
a disabled integration, a failed reload and damaged access settings, in a real Home Assistant."""
import asyncio
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

import pytest
from homeassistant.components import persistent_notification
from homeassistant.config_entries import ConfigEntryDisabler, ConfigEntryState
from homeassistant.helpers import device_registry as dr, entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_mock_service

from custom_components.ha_device_health import notifications
from custom_components.ha_device_health.const import DOMAIN
from custom_components.ha_device_health.notifications import NOTIFICATION_ID, STORE_KEY
from test_v544_review import BATTERY, GATE, HALL, LINK, _device, _id, _note, _phone, _setup, _wait, reported  # noqa: F401

ADMIN_ONLY = {"schema": 1, "features": {"diagnostics": {"read": {"mode": "admin"}, "visible": {"mode": "admin"}}}}


def _notifier(hass, entry):
    return hass.data[DOMAIN][entry.entry_id]["notifier"]


def _pilot(hass):
    """A registered battery sensor without a device."""
    source = MockConfigEntry(domain="test")
    source.add_to_hass(hass)
    entity = er.async_get(hass).async_get_or_create("sensor", "test", "pilot", suggested_object_id="old_battery", config_entry=source)
    hass.states.async_set(entity.entity_id, "5", {**BATTERY, "friendly_name": "Pilot"})
    return entity.entity_id


@pytest.fixture
async def pilot(hass, freezer):
    """The battery above, reported in Home Assistant and on a phone."""
    calls = async_mock_service(hass, "notify", "phone")
    entity_id = _pilot(hass)
    entry = await _setup(hass)
    await _phone(hass, entry, "phone")
    await _wait(hass, freezer, 5)
    assert len(calls) == 1 and "- Pilot: low battery (5%)" in _note(hass)["message"]
    calls.clear()
    return entry, calls, entity_id


async def test_closed_then_a_new_problem_while_the_channel_is_off(hass, freezer, reported):  # noqa: F811
    entry, _, _, _ = reported
    persistent_notification.async_dismiss(hass, NOTIFICATION_ID)
    await hass.async_block_till_done()
    await _notifier(hass, entry).async_save_settings({"persistent": False})
    _device(hass, "attic", "sensor", "battery", "3", BATTERY)
    await _wait(hass, freezer, 10)
    assert _note(hass) is None
    await _notifier(hass, entry).async_save_settings({"persistent": True})
    await _wait(hass, freezer, 5)
    assert "- Attic: low battery (3%)" in _note(hass)["message"]


async def test_closed_and_the_channel_off_and_on_without_a_new_problem_stays_closed(hass, freezer, reported):  # noqa: F811
    entry, _, _, _ = reported
    persistent_notification.async_dismiss(hass, NOTIFICATION_ID)
    await hass.async_block_till_done()
    for persistent in (False, True):
        await _notifier(hass, entry).async_save_settings({"persistent": persistent})
        await _wait(hass, freezer, 10)
        assert _note(hass) is None


async def test_a_new_entity_id_keeps_one_row_and_no_new_message(hass, hass_storage, freezer, pilot):
    _, calls, old = pilot
    er.async_get(hass).async_update_entity(old, new_entity_id="sensor.new_battery")
    hass.states.async_remove(old)
    hass.states.async_set("sensor.new_battery", "5", {**BATTERY, "friendly_name": "Pilot"})
    await _wait(hass, freezer, 60)
    assert _note(hass)["message"].count("low battery") == 1 and "(1)" in _note(hass)["title"] and calls == []
    assert hass_storage[STORE_KEY]["data"]["memory"]["notified"] == ["low_battery:sensor.new_battery"]


async def test_a_new_entity_id_while_not_running_and_without_a_reading(hass, freezer, reported):  # noqa: F811
    entry, calls, _, _ = reported
    old = _id(hass, GATE)
    hass.states.async_set(old, "unavailable", LINK)
    await _wait(hass, freezer, 5)
    assert await hass.config_entries.async_unload(entry.entry_id)
    er.async_get(hass).async_update_entity(old, new_entity_id="binary_sensor.renamed")
    hass.states.async_remove(old)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await _wait(hass, freezer, 10)
    assert "- Gate: offline" in _note(hass)["message"]
    hass.states.async_set("binary_sensor.renamed", "off", LINK)
    await _wait(hass, freezer, 70)
    assert "- Gate: offline" in _note(hass)["message"] and calls == []


async def test_a_removed_registered_sensor_leaves_at_the_next_check(hass, hass_storage, freezer, pilot):
    _, _, entity_id = pilot
    er.async_get(hass).async_remove(entity_id)
    hass.states.async_remove(entity_id)
    await _wait(hass, freezer, 5)
    assert _note(hass) is None
    assert hass_storage[STORE_KEY]["data"]["memory"]["entities"] == {}


async def test_time_without_a_reading_is_not_offline_time(hass, freezer):
    calls = async_mock_service(hass, "notify", "phone")
    _device(hass, "gate", "binary_sensor", "link", "on", LINK)
    entry = await _setup(hass)
    await _phone(hass, entry, "phone")
    await _wait(hass, freezer, 5)
    link = _id(hass, GATE)
    hass.states.async_set(link, "off", LINK)
    await _wait(hass, freezer, 5)
    hass.states.async_set(link, "unavailable", LINK)
    await _wait(hass, freezer, 120)
    hass.states.async_set(link, "off", LINK)
    await _wait(hass, freezer, 45)
    assert calls == [] and _note(hass) is None, "offline for about 50 minutes"
    await _wait(hass, freezer, 20)
    assert len(calls) == 1 and "- Gate: offline" in _note(hass)["message"], "the time before the gap counts"


async def test_an_offline_device_with_short_gaps_is_still_reported(hass, freezer):
    """Offline all the time; every 10 minutes the sensor is unavailable for a minute."""
    _device(hass, "gate", "binary_sensor", "link", "off", LINK)
    await _setup(hass)
    link, minutes = _id(hass, GATE), 0
    while _note(hass) is None and minutes < 180:
        hass.states.async_set(link, "off", LINK)
        await _wait(hass, freezer, 5)
        await _wait(hass, freezer, 4)
        hass.states.async_set(link, "unavailable", LINK)
        await _wait(hass, freezer, 1)
        minutes += 10
    assert 60 <= minutes <= 80


async def test_disabling_after_a_failed_reload_removes_the_notification(hass, freezer, reported):  # noqa: F811
    entry, calls, _, _ = reported
    with patch.object(notifications, "async_setup_notifications", side_effect=RuntimeError("x")):
        await hass.config_entries.async_reload(entry.entry_id)
    assert entry.state is ConfigEntryState.SETUP_ERROR
    assert _note(hass) is not None
    await hass.config_entries.async_set_disabled_by(entry.entry_id, ConfigEntryDisabler.USER)
    await hass.async_block_till_done()
    assert _note(hass) is None
    await hass.config_entries.async_set_disabled_by(entry.entry_id, None)
    await _wait(hass, freezer, 5)
    assert _note(hass) is not None and calls == []


async def test_a_reload_during_a_slow_message_sends_it_once(hass, hass_storage, freezer):
    got, answer = [], asyncio.Event()

    async def slow(call):
        got.append(call.data["message"])
        if len(got) == 1:
            await answer.wait()

    hass.services.async_register("notify", "slow", slow)
    _device(hass, "hall", "sensor", "battery", "8", BATTERY)
    entry = await _setup(hass)
    await _phone(hass, entry, "slow")
    sending = asyncio.create_task(_notifier(hass, entry).async_evaluate())
    while not got:
        await asyncio.sleep(0)
    await asyncio.wait_for(hass.config_entries.async_reload(entry.entry_id), 5)
    await _notifier(hass, entry).async_settings()  # The card opens the settings.
    # The new run checks while the phone still has not answered, and finds one more problem.
    _device(hass, "attic", "sensor", "battery", "3", BATTERY)
    freezer.tick(timedelta(seconds=20))  # Within the time limit of a phone.
    await _notifier(hass, entry).async_evaluate()
    assert len(got) == 1
    answer.set()
    await sending
    await hass.async_block_till_done(wait_background_tasks=True)
    await _wait(hass, freezer, 10)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert len(got) == 2, "the first message once, then the new problem"
    assert "Attic" not in got[0] and "Attic" in got[1]
    assert hass_storage[STORE_KEY]["data"]["memory"]["pending"] == {}


async def _ask(client, kind, **data):
    await client.send_json_auto_id({"type": kind, **data})
    return await client.receive_json()


async def test_a_member_can_read_that_a_disabled_entry_exists(hass, hass_ws_client, hass_read_only_access_token):
    """What the card uses after a restart, when the domain is not in config.components."""
    from homeassistant.setup import async_setup_component

    entry = await _setup(hass)
    assert await async_setup_component(hass, "config", {})
    member = await hass_ws_client(hass, hass_read_only_access_token)
    await hass.config_entries.async_set_disabled_by(entry.entry_id, ConfigEntryDisabler.USER)
    assert DOMAIN not in hass.config_entries.async_domains(), "not loaded at the next start"
    # hass.entities and hass.states of the card have no trace of it.
    shown = (await _ask(member, "config/entity_registry/list_for_display"))["result"]["entities"]
    assert not [item for item in shown if item.get("pl") == DOMAIN]
    found = (await _ask(member, "config_entries/get", domain=DOMAIN))["result"]
    assert [(item["domain"], item["disabled_by"]) for item in found] == [(DOMAIN, "user")]
    await hass.config_entries.async_remove(entry.entry_id)
    assert (await _ask(member, "config_entries/get", domain=DOMAIN))["result"] == []


@pytest.fixture
def damage(hass, hass_storage):
    """What Home Assistant leaves of a file that is not JSON: no data and a renamed file."""
    made = []

    def run(entry):
        key = f"{DOMAIN}.{entry.entry_id}.access"
        hass_storage.pop(key, None)
        path = Path(hass.config.path(".storage", f"{key}.corrupt.2026-12-23T08:00:00+00:00"))
        path.parent.mkdir(exist_ok=True)
        path.write_text("{broken")
        made.append(path)

    yield run
    for path in made:
        path.unlink(missing_ok=True)


async def test_damaged_access_settings_come_back_from_the_copy(hass, damage, hass_ws_client, hass_read_only_access_token):
    entry = await _setup(hass)
    admin, member = await hass_ws_client(hass), await hass_ws_client(hass, hass_read_only_access_token)
    assert (await _ask(admin, f"{DOMAIN}/policy/set", entry_id=entry.entry_id, revision=0, policy=ADMIN_ONLY))["success"]
    for reload in (False, True):
        damage(entry)
        if reload:
            assert await hass.config_entries.async_reload(entry.entry_id)
        access = (await _ask(member, f"{DOMAIN}/access"))["result"]
        assert access["revision"] == 1 and access["features"]["diagnostics"] == {"visible": False, "read": False}


async def test_settings_saved_before_the_update_get_a_copy(hass, hass_storage, damage, hass_ws_client):
    entry = await _setup(hass)
    assert f"{DOMAIN}.recovery" not in hass_storage, "nothing to copy on a fresh installation"
    await hass.data[DOMAIN][entry.entry_id]["store"].async_save({"policy": ADMIN_ONLY, "revision": 4})
    assert await hass.config_entries.async_reload(entry.entry_id)
    assert hass_storage[f"{DOMAIN}.recovery"]["data"] == {"access": {"policy": ADMIN_ONLY, "revision": 4}}


async def test_damaged_access_settings_without_a_copy_stay_closed_until_saved_anew(
        hass, damage, hass_ws_client, hass_read_only_access_token):
    entry = await _setup(hass)
    admin, member = await hass_ws_client(hass), await hass_ws_client(hass, hass_read_only_access_token)
    assert (await _ask(member, f"{DOMAIN}/access"))["result"]["status"] == "active", "a fresh installation has no file"
    damage(entry)
    for client in (member, admin):
        assert (await _ask(client, f"{DOMAIN}/access"))["error"]["code"] == "invalid_policy"
    assert await hass.config_entries.async_reload(entry.entry_id)
    assert (await _ask(member, f"{DOMAIN}/access"))["error"]["code"] == "invalid_policy"
    assert not (await _ask(member, f"{DOMAIN}/policy/get", entry_id=entry.entry_id))["success"]
    read = (await _ask(admin, f"{DOMAIN}/policy/get", entry_id=entry.entry_id))["result"]
    assert read == {"policy": {"schema": 1, "features": {}}, "revision": 0, "damaged": True}
    assert not (await _ask(member, f"{DOMAIN}/policy/set", entry_id=entry.entry_id, revision=0, policy=ADMIN_ONLY))["success"]
    assert (await _ask(admin, f"{DOMAIN}/policy/set", entry_id=entry.entry_id, revision=0, policy=ADMIN_ONLY))["success"]
    assert (await _ask(member, f"{DOMAIN}/access"))["result"]["features"]["diagnostics"]["read"] is False
    assert await hass.config_entries.async_reload(entry.entry_id)
    assert (await _ask(admin, f"{DOMAIN}/access"))["result"]["features"]["diagnostics"]["read"] is True
