"""5.4.4 second review, with files on disk and real restarts (see test_v544_restart)."""
from datetime import timedelta
from types import SimpleNamespace

import pytest

from custom_components.ha_device_health import websocket_api
from custom_components.ha_device_health.const import DOMAIN
from custom_components.ha_device_health.notifications import STORE_KEY
from homeassistant.helpers import device_registry as dr, entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry
from test_v544_restart import auto_enable_custom_integrations, memory, start  # noqa: F401

LINK = {"device_class": "connectivity"}


def _gate(hass, state):
    source = next(iter(hass.config_entries.async_entries("test")), None) or MockConfigEntry(domain="test", entry_id="test")
    if not hass.config_entries.async_get_entry("test"):
        source.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(config_entry_id="test", identifiers={("test", "gate")}, name="Gate")
    entity = er.async_get(hass).async_get_or_create("binary_sensor", "test", "gate", device_id=device.id, config_entry=source)
    hass.states.async_set(entity.entity_id, state, LINK)
    return device


async def test_time_while_home_assistant_was_off_is_not_offline_time(start, memory, freezer, tmp_path):  # noqa: F811
    async with start() as run:
        _gate(run.hass, "off")
        await run.wait(20)
        assert run.text is None and list(memory()["seen"]) == list(memory()["since"])
        device_id = next(iter(memory()["since"])).split(":")[1]
    freezer.tick(timedelta(hours=3))
    async with start() as run:
        # Home Assistant 2025.2 gives the device of this test a new ID in every run.
        store = tmp_path / ".storage" / STORE_KEY
        store.write_text(store.read_text().replace(device_id, _gate(run.hass, "off").id))
        await run.wait(25)
        assert run.text is None, "offline for about 45 minutes in all"
        await run.wait(30)
        assert "- Gate: offline" in run.text, "the time before the restart counts"


@pytest.mark.parametrize("copy", [True, False])
async def test_a_really_damaged_file_does_not_open_access(start, tmp_path, copy):  # noqa: F811
    async with start(hall="50") as run:
        hass = run.hass
        await hass.auth.async_create_user("Owner", group_ids=["system-admin"])
        member = await hass.auth.async_create_user("Member", group_ids=["system-users"])
        entry_id, data = next(iter(hass.data[DOMAIN].items()))
        access = {"policy": {"schema": 1, "features": {"diagnostics": {"read": {"mode": "admin"}}}}, "revision": 1}
        await data["store"].async_save(access)
        if copy:
            await data["recovery"].async_save({"access": access})
        connection = SimpleNamespace(user=member)
        assert (await websocket_api.access_snapshot(hass, connection))["features"]["diagnostics"]["read"] is False
        path = tmp_path / ".storage" / f"{DOMAIN}.{entry_id}.access"
        path.write_text("{broken")
        if copy:
            assert (await websocket_api.access_snapshot(hass, connection))["features"]["diagnostics"]["read"] is False
            assert path.exists()
        else:
            for _ in range(2):
                with pytest.raises(ValueError, match="invalid_policy"):
                    await websocket_api.access_snapshot(hass, connection)
            assert not path.exists() and list(path.parent.glob(f"{path.name}.corrupt.*"))
