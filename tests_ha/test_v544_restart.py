"""5.4.4: the notification after a restart of Home Assistant.

Every run is a new Home Assistant instance with the same configuration folder;
the Store is really written to and read from disk.
"""
import json
from contextlib import asynccontextmanager
from datetime import timedelta

import pytest
from homeassistant import config_entries, loader
from homeassistant.components import persistent_notification
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED, EVENT_HOMEASSISTANT_STOP
from homeassistant.core import CoreState, callback
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import async_fire_time_changed, async_mock_service, async_test_home_assistant

from custom_components.ha_device_health.const import DOMAIN
from custom_components.ha_device_health.notifications import NOTIFICATION_ID, STORE_KEY

HALL, GATE = "sensor.hall_battery", "sensor.gate_battery"


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations():
    """Not the shared one: it brings the `hass` fixture, whose storage is a mock."""


class Run:
    def __init__(self, hass, freezer):
        self.hass, self.freezer, self.changes = hass, freezer, []
        self.phone = async_mock_service(hass, "notify", "phone")
        persistent_notification.async_register_callback(
            hass, lambda kind, notes: self.changes.append(str(kind)) if NOTIFICATION_ID in notes else None)

    def level(self, entity_id, state):
        self.hass.states.async_set(entity_id, state, {
            "device_class": "battery", "unit_of_measurement": "%", "friendly_name": entity_id.split(".")[1].split("_")[0].title()})

    async def wait(self, minutes=5):
        for _ in range(minutes // 5):
            self.freezer.tick(timedelta(minutes=5))
            async_fire_time_changed(self.hass)
            await self.hass.async_block_till_done()

    @property
    def text(self):
        note = persistent_notification._async_get_or_create_notifications(self.hass).get(NOTIFICATION_ID)
        return note and note["message"]

    @property
    def notifier(self):
        return next(iter(self.hass.data[DOMAIN].values()))["notifier"]


@pytest.fixture
def start(tmp_path, freezer):
    """start(level of each battery) runs one Home Assistant; leaving the block stops it."""
    @asynccontextmanager
    async def run(state=CoreState.running, **levels):
        async with async_test_home_assistant(config_dir=str(tmp_path)) as hass:
            hass.data.pop(loader.DATA_CUSTOM_COMPONENTS, None)
            item = Run(hass, freezer)
            try:
                for name, level in levels.items():
                    item.level(f"sensor.{name}_battery", level)
                assert await async_setup_component(hass, "lovelace", {})
                hass.set_state(state)
                result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
                await hass.async_block_till_done()
                assert result["result"].state is config_entries.ConfigEntryState.LOADED
                yield item
            finally:
                await hass.async_stop(force=True)
                # Home Assistant does not unload entries when it stops; this only clears their timers.
                for entry in hass.config_entries.async_entries(DOMAIN):
                    await hass.config_entries.async_unload(entry.entry_id)
                await item.wait()
    return run


@pytest.fixture
def memory(tmp_path):
    return lambda: json.loads((tmp_path / ".storage" / STORE_KEY).read_text())["data"]["memory"]


async def _report(run):
    """Both batteries reported, in Home Assistant and on the phone."""
    await run.notifier.async_save_settings({"notify_services": ["phone"]})
    await run.wait()
    assert "- Hall: low battery (5%)" in run.text and "- Gate: low battery (6%)" in run.text and len(run.phone) == 1


async def test_problems_that_last_are_shown_again_without_phones(start):
    async with start(hall="5", gate="6") as run:
        await _report(run)
    async with start(hall="5", gate="90") as run:
        assert run.text is None, "Home Assistant keeps no notifications"
        await run.wait()
        assert "- Hall: low battery (5%)" in run.text and "Gate" not in run.text
        await run.wait(120)
        assert run.changes == ["added"] and run.phone == []


async def test_closed_by_the_user_just_before_a_restart_stays_closed(start, memory):
    async with start(hall="5", gate="6") as run:
        await _report(run)
        await run.hass.services.async_call("persistent_notification", "dismiss", {"notification_id": NOTIFICATION_ID}, blocking=True)
        await run.hass.async_block_till_done()  # No later check: only the closing itself saves it.
        assert memory()["dismissed"] is True
    async with start(hall="5", gate="6") as run:
        await run.wait(120)
        assert run.changes == [] and run.phone == []
        # Something new is reported as usual.
        run.level("sensor.attic_battery", "3")
        await run.wait()
        assert "- Attic: low battery (3%)" in run.text and len(run.phone) == 1
    async with start(hall="5", gate="6", attic="3") as run:
        await run.wait()
        assert run.text and run.phone == [], "the new one was not closed"


async def test_closed_while_a_phone_is_being_reached_is_remembered(start, memory):
    async with start(hall="5", gate="6") as run:
        async def close(_call):
            persistent_notification.async_dismiss_all(run.hass)
        run.hass.services.async_register("notify", "phone", close)
        await run.notifier.async_save_settings({"notify_services": ["phone"]})
        await run.wait()
        await run.hass.async_block_till_done(wait_background_tasks=True)
        assert run.changes == ["added", "removed"]
        assert memory()["dismissed"] is True and memory()["pending"] == {} and len(memory()["notified"]) == 2


async def test_clearing_at_shutdown_is_not_closed_by_the_user(start, memory):
    async with start(hall="5", gate="6") as run:
        await _report(run)

        @callback
        def clear(_event):
            persistent_notification.async_dismiss_all(run.hass)
        run.hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, clear)
    assert run.changes[-1] == "removed" and memory()["dismissed"] is False
    async with start(hall="5", gate="6") as run:
        await run.wait()
        assert run.text and run.phone == []


async def test_late_sensors_stay_listed_until_the_first_good_reading(start):
    async with start(hall="5", gate="6") as run:
        await _report(run)
    async with start(hall="unavailable") as run:  # Gate has no state at all yet.
        await run.wait(30)
        assert "Hall" in run.text and "gate" in run.text
        assert run.changes == ["added"], "no flicker while nothing is known"
        run.level(HALL, "5")
        run.level(GATE, "90")
        await run.wait()
        assert "- Hall: low battery (5%)" in run.text and "ate" not in run.text.split("\n\n")[0]
        run.level(HALL, "91")
        await run.wait()
        assert run.text is None and run.phone == []
        assert run.changes[0] == "added" and run.changes[-1] == "removed" and run.changes.count("removed") == 1


async def test_a_late_sensor_gets_its_name_and_level_in_place(start):
    async with start(hall="5", gate="6") as run:
        await _report(run)
    async with start() as run:
        await run.wait()
        assert "low battery" in run.text and "(5%)" not in run.text
        run.level(HALL, "5")
        run.level(GATE, "6")
        await run.wait(30)
        assert "- Hall: low battery (5%)" in run.text and "- Gate: low battery (6%)" in run.text
        assert "removed" not in run.changes and len(run.changes) == 2 and run.phone == []


async def test_nothing_is_shown_before_home_assistant_has_started(start):
    async with start(hall="5", gate="6") as run:
        await _report(run)
    async with start(state=CoreState.starting) as run:
        await run.wait(10)
        assert run.text is None
        run.level(HALL, "90")
        run.level(GATE, "6")
        run.hass.set_state(CoreState.running)
        run.hass.bus.async_fire(EVENT_HOMEASSISTANT_STARTED)
        await run.wait()
        assert run.changes == ["added"] and "Gate" in run.text and "Hall" not in run.text


async def test_with_the_channel_off_nothing_is_shown_after_a_restart(start):
    async with start(hall="5", gate="6") as run:
        await _report(run)
        await run.notifier.async_save_settings({"persistent": False, "notify_services": ["phone"]})
        assert run.text is None
    async with start(hall="5", gate="6") as run:
        await run.wait(60)
        assert run.changes == [] and run.phone == []
