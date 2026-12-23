"""5.4.3 device problem notifications, unknown reasons and recovery in a real HA instance."""
from datetime import timedelta

from homeassistant import config_entries
from homeassistant.components import persistent_notification
from homeassistant.config_entries import ConfigEntryState
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed, async_mock_service

from custom_components.ha_device_health import diagnostics
from custom_components.ha_device_health.const import CONF_BATTERY_THRESHOLD, CONF_GLOBAL_AGGREGATES, DOMAIN
from custom_components.ha_device_health.notifications import NOTIFICATION_ID, STORE_KEY, TEST_NOTIFICATION_ID


async def _setup(hass):
    assert await async_setup_component(hass, "lovelace", {})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    entry = result["result"]
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    return entry


def _device(hass, suffix, *, link=None, battery=None, name=None):
    source = MockConfigEntry(domain="test")
    source.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=source.entry_id, identifiers={("test", suffix)}, name=name or suffix.title())
    registry = er.async_get(hass)
    if link is not None:
        entity = registry.async_get_or_create("binary_sensor", "test", f"{suffix}_link", device_id=device.id, config_entry=source)
        hass.states.async_set(entity.entity_id, link, {"device_class": "connectivity"})
    if battery is not None:
        entity = registry.async_get_or_create("sensor", "test", f"{suffix}_battery", device_id=device.id, config_entry=source)
        hass.states.async_set(entity.entity_id, str(battery), {"device_class": "battery", "unit_of_measurement": "%"})
    return device


def _notifications(hass):
    return persistent_notification._async_get_or_create_notifications(hass)


async def _settle(hass, minutes=1):
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(minutes=minutes))
    await hass.async_block_till_done()


async def test_low_battery_is_one_notification_replaced_then_dismissed(hass, hass_storage):
    _device(hass, "hall", battery=8, name="Hall Sensor")
    entry = await _setup(hass)
    await _settle(hass)
    notes = _notifications(hass)
    assert NOTIFICATION_ID in notes
    assert "Hall Sensor" in notes[NOTIFICATION_ID]["message"]
    # A second device: still one notification, now listing both.
    _device(hass, "door", battery=5, name="Door Sensor")
    await _settle(hass, 2)
    notes = _notifications(hass)
    assert [key for key in notes if key.startswith(DOMAIN)] == [NOTIFICATION_ID]
    assert "Door Sensor" in notes[NOTIFICATION_ID]["message"] and "Hall Sensor" in notes[NOTIFICATION_ID]["message"]
    # All fine again: dismissed.
    for suffix in ("hall", "door"):
        entity_id = er.async_get(hass).async_get_entity_id("sensor", "test", f"{suffix}_battery")
        hass.states.async_set(entity_id, "90", {"device_class": "battery", "unit_of_measurement": "%"})
    await _settle(hass, 3)
    assert NOTIFICATION_ID not in _notifications(hass)
    assert hass_storage[STORE_KEY]["data"]["memory"]["notified"]
    assert entry.state is ConfigEntryState.LOADED


async def test_restart_does_not_report_the_same_problems_again(hass, hass_storage):
    _device(hass, "hall", battery=8)
    entry = await _setup(hass)
    calls = async_mock_service(hass, "notify", "mobile_app_phone")
    ws_settings = {"events": {"offline": True, "low_battery": True}, "persistent": True, "notify_services": ["mobile_app_phone"]}
    await hass.data[DOMAIN][entry.entry_id]["notifier"].async_save_settings(ws_settings)
    await _settle(hass)
    assert len(calls) == 1
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    await _settle(hass, 2)
    assert len(calls) == 1
    # Closed by a user: a reload does not bring it back (restarts: test_v544_restart.py).
    persistent_notification.async_dismiss(hass, NOTIFICATION_ID)
    assert await hass.config_entries.async_reload(entry.entry_id)
    await _settle(hass, 3)
    assert NOTIFICATION_ID not in _notifications(hass) and len(calls) == 1


async def _threshold(hass, entry, value):
    """Save the threshold in the options; the integration reloads."""
    hass.config_entries.async_update_entry(entry, options={**entry.options, CONF_BATTERY_THRESHOLD: value})
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED


async def _with_phone(hass, entry):
    calls = async_mock_service(hass, "notify", "mobile_app_phone")
    await hass.data[DOMAIN][entry.entry_id]["notifier"].async_save_settings(
        {"events": {"offline": True, "low_battery": True}, "persistent": True, "notify_services": ["mobile_app_phone"]})
    return calls


async def test_a_lower_threshold_after_a_reload_updates_the_notification(hass):
    _device(hass, "hall", battery=8, name="Hall Sensor")
    _device(hass, "door", battery=29, name="Door Sensor")
    entry = await _setup(hass)
    await _threshold(hass, entry, 30)
    calls = await _with_phone(hass, entry)
    await _settle(hass)
    note = _notifications(hass)[NOTIFICATION_ID]
    assert note["title"].endswith("(2)") and "Door Sensor" in note["message"]
    assert len(calls) == 1
    # Back to 20: a new notifier starts; the shown notification lists one device.
    await _threshold(hass, entry, 20)
    await _settle(hass, 2)
    note = _notifications(hass)[NOTIFICATION_ID]
    assert note["title"].endswith("(1)")
    assert "Hall Sensor" in note["message"] and "Door Sensor" not in note["message"]
    # Fewer problems are not news: nothing goes to the phone.
    assert len(calls) == 1


async def test_a_reload_with_the_same_problems_sends_nothing_and_keeps_the_notification(hass):
    _device(hass, "hall", battery=8, name="Hall Sensor")
    entry = await _setup(hass)
    calls = await _with_phone(hass, entry)
    await _settle(hass)
    before = dict(_notifications(hass)[NOTIFICATION_ID])
    assert len(calls) == 1
    for minutes in (2, 3):
        assert await hass.config_entries.async_reload(entry.entry_id)
        await hass.async_block_till_done()
        await _settle(hass, minutes)
    assert len(calls) == 1
    assert _notifications(hass)[NOTIFICATION_ID] == before, "the same notification is not written again"


async def test_no_problems_after_a_reload_removes_the_notification(hass):
    _device(hass, "door", battery=29, name="Door Sensor")
    entry = await _setup(hass)
    await _threshold(hass, entry, 30)
    calls = await _with_phone(hass, entry)
    await _settle(hass)
    assert NOTIFICATION_ID in _notifications(hass) and len(calls) == 1
    await _threshold(hass, entry, 20)
    await _settle(hass, 2)
    assert NOTIFICATION_ID not in _notifications(hass)
    assert len(calls) == 1


async def test_offline_device_is_reported_after_an_hour(hass, freezer):
    _device(hass, "gate", link="on", name="Gate")
    await _setup(hass)
    link = er.async_get(hass).async_get_entity_id("binary_sensor", "test", "gate_link")
    hass.states.async_set(link, "off", {"device_class": "connectivity"})
    freezer.tick(timedelta(minutes=1))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert NOTIFICATION_ID not in _notifications(hass)
    # Checked every five minutes; due once offline for the card's default 60 minutes.
    for _ in range(13):
        freezer.tick(timedelta(minutes=5))
        async_fire_time_changed(hass)
        await hass.async_block_till_done()
    assert "- Gate: offline" in _notifications(hass)[NOTIFICATION_ID]["message"]


async def test_many_problems_at_first_install_are_one_summary(hass):
    for index in range(15):
        _device(hass, f"s{index:02}", battery=3)
    await _setup(hass)
    await _settle(hass)
    notes = [key for key in _notifications(hass) if key.startswith(DOMAIN)]
    assert notes == [NOTIFICATION_ID]
    assert "…and 5 more." in _notifications(hass)[NOTIFICATION_ID]["message"]


async def test_phones_missing_or_failing_are_skipped(hass):
    _device(hass, "hall", battery=8)
    entry = await _setup(hass)
    good = async_mock_service(hass, "notify", "mobile_app_good")

    async def broken(call):
        raise HomeAssistantError("phone offline")

    hass.services.async_register("notify", "mobile_app_broken", broken)
    notifier = hass.data[DOMAIN][entry.entry_id]["notifier"]
    await notifier.async_save_settings({"notify_services": ["mobile_app_broken", "mobile_app_good", "mobile_app_gone"]})
    result = await notifier.async_send_test()
    assert result == {"delivered": ["persistent_notification", "notify.mobile_app_good"],
                      "skipped": ["notify.mobile_app_gone"], "failed": ["notify.mobile_app_broken"]}
    assert len(good) == 1 and TEST_NOTIFICATION_ID in _notifications(hass)


async def test_turned_off_event_sends_nothing(hass):
    _device(hass, "hall", battery=8)
    entry = await _setup(hass)
    await hass.data[DOMAIN][entry.entry_id]["notifier"].async_save_settings({"events": {"low_battery": False}})
    await _settle(hass)
    assert NOTIFICATION_ID not in _notifications(hass)


async def test_websocket_settings_are_admin_only(hass, hass_ws_client, hass_read_only_access_token):
    async_mock_service(hass, "notify", "mobile_app_phone")
    await _setup(hass)
    member = await hass_ws_client(hass, hass_read_only_access_token)
    for message in ({"type": f"{DOMAIN}/notifications/get"}, {"type": f"{DOMAIN}/notifications/test"},
                    {"type": f"{DOMAIN}/notifications/set", "settings": {"persistent": False}}):
        await member.send_json_auto_id(message)
        reply = await member.receive_json()
        assert not reply["success"] and reply["error"]["code"] == "unauthorized"
    admin = await hass_ws_client(hass)
    await admin.send_json_auto_id({"type": f"{DOMAIN}/notifications/get"})
    reply = (await admin.receive_json())["result"]
    assert reply["settings"]["events"] == {"offline": True, "low_battery": True}
    assert "mobile_app_phone" in reply["notify_services"] and "persistent_notification" not in reply["notify_services"]
    await admin.send_json_auto_id({"type": f"{DOMAIN}/notifications/set", "settings": {"notify_services": ["notify.x"]}})
    reply = await admin.receive_json()
    assert not reply["success"] and reply["error"]["code"] == "invalid_format"
    await admin.send_json_auto_id({"type": f"{DOMAIN}/notifications/set",
                                   "settings": {"events": {"offline": False}, "notify_services": ["mobile_app_phone"]}})
    reply = await admin.receive_json()
    assert reply["result"]["settings"]["notify_services"] == ["mobile_app_phone"]


async def test_remove_and_add_again_keeps_the_settings(hass, hass_ws_client):
    entry = await _setup(hass)
    admin = await hass_ws_client(hass)
    policy = {"schema": 1, "features": {"history": {"read": {"mode": "admin"}}}}
    await admin.send_json_auto_id({"type": f"{DOMAIN}/policy/set", "entry_id": entry.entry_id, "revision": 0, "policy": policy})
    assert (await admin.receive_json())["success"]
    await admin.send_json_auto_id({"type": f"{DOMAIN}/notifications/set", "settings": {"events": {"low_battery": False}}})
    assert (await admin.receive_json())["success"]
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    entry = await _setup(hass)
    await admin.send_json_auto_id({"type": f"{DOMAIN}/policy/get", "entry_id": entry.entry_id})
    reply = (await admin.receive_json())["result"]
    assert reply == {"policy": policy, "revision": 1}
    await admin.send_json_auto_id({"type": f"{DOMAIN}/notifications/get"})
    assert (await admin.receive_json())["result"]["settings"]["events"]["low_battery"] is False


async def test_unknown_totals_say_why(hass):
    _device(hass, "plug", link="on")
    entry = await _setup(hass)
    hass.config_entries.async_update_entry(entry, options={CONF_GLOBAL_AGGREGATES: True})
    await hass.async_block_till_done()
    low = hass.states.get("sensor.device_health_low_battery")
    assert low.state == "unknown" and low.attributes["unknown_reason"] == "no_battery_sensors"
    assert "unknown_reason" not in hass.states.get("sensor.device_health_offline").attributes
    assert hass.states.get("binary_sensor.device_health_problem").attributes["unknown_reason"] == "no_battery_sensors"
    data = await diagnostics.async_get_config_entry_diagnostics(hass, entry)
    assert data["notifications"] == {"events": {"offline": True, "low_battery": True}, "persistent": True, "notify_services": 0}


async def test_notifications_work_with_the_totals_turned_off(hass):
    _device(hass, "hall", battery=8, name="Hall Sensor")
    entry = await _setup(hass)
    hass.config_entries.async_update_entry(entry, options={CONF_GLOBAL_AGGREGATES: False})
    await hass.async_block_till_done()
    assert hass.states.get("sensor.device_health_low_battery") is None
    await _settle(hass)
    assert "Hall Sensor" in _notifications(hass)[NOTIFICATION_ID]["message"]
