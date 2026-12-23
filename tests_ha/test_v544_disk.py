"""5.4.4: settings and memory files on a full disk, or put back from a backup while Home Assistant runs."""
import asyncio
import json
import threading
import time
from unittest.mock import patch

import pytest
from homeassistant.components import persistent_notification
from homeassistant.core import CoreState
from homeassistant.helpers.storage import Store, get_internal_store_manager
from homeassistant.util.file import WriteError

from custom_components.ha_device_health import websocket_api
from custom_components.ha_device_health.const import DOMAIN
from custom_components.ha_device_health.frontend import OWNERSHIP_KEY, _ownership
from custom_components.ha_device_health.notifications import NOTIFICATION_ID, STORE_KEY
from test_v544_restart import auto_enable_custom_integrations, start  # noqa: F401


class Connection:
    def __init__(self, user):
        self.user, self.results, self.errors, self.key = user, [], [], None

    def send_result(self, _id, value=None):
        self.results.append(value)

    def send_error(self, _id, code, _text, translation_key=None):
        self.errors.append(code)
        self.key = translation_key


async def ask(run, command, **values):
    user = await run.hass.auth.async_create_user("Admin", group_ids=["system-admin"])
    connection = Connection(user)
    await command.__wrapped__(run.hass, connection, {"id": 1, "type": "x", **values})
    return connection


def full_disk():
    async def write(*_args):
        raise WriteError("[Errno 28] No space left on device")

    return patch.object(Store, "_async_write_data", write)


async def list_files_now(hass):
    """What Home Assistant does once, at its start: files that appear later are not in its list."""
    manager = get_internal_store_manager(hass)
    manager._initialized, manager._invalidated = False, set()
    await manager.async_initialize()


@pytest.fixture
def files(tmp_path):
    class Files:
        def path(self, key):
            return tmp_path / ".storage" / key

        def read(self, key):
            return json.loads(self.path(key).read_text())["data"]

        def write(self, key, data):
            self.path(key).parent.mkdir(exist_ok=True)
            self.path(key).write_text(json.dumps({"version": 1, "minor_version": 1, "key": key, "data": data}))

    return Files()


async def test_notification_settings_that_do_not_reach_the_disk_are_not_saved(start, files):  # noqa: F811
    async with start(hall="5") as run:
        assert (await ask(run, websocket_api.set_notifications, settings={"notify_services": ["phone"]})).results
        await run.wait()
        assert run.text and files.read(STORE_KEY)["settings"]["notify_services"] == ["phone"]
        before = files.read(STORE_KEY)["settings"]
        with full_disk():
            answer = await ask(run, websocket_api.set_notifications,
                               settings={"persistent": False, "notify_services": [], "events": {"offline": False}})
        assert (answer.results, answer.errors) == ([], ["not_saved"])
        # Home Assistant, the card and the disk still agree, and the list stays on screen.
        shown = await ask(run, websocket_api.get_notifications)
        assert shown.results[0]["settings"] == before == files.read(STORE_KEY)["settings"]
        assert run.text
        # Once there is space again the same choice is saved.
        answer = await ask(run, websocket_api.set_notifications, settings={"persistent": False, "notify_services": []})
        assert answer.results and files.read(STORE_KEY)["settings"]["persistent"] is False and not run.text


async def test_a_disk_that_does_not_answer_ends_as_not_saved(start):  # noqa: F811
    async with start(hall="50") as run:
        gate = asyncio.Event()

        async def hangs(*_args):
            await gate.wait()

        with patch.object(Store, "_async_write_data", hangs):
            save = asyncio.create_task(ask(run, websocket_api.set_notifications, settings={"persistent": False}))
            for _ in range(20):
                await asyncio.sleep(0)
            run.freezer.tick(20)
            for _ in range(50):
                await asyncio.sleep(0)
            assert save.done()
            answer = await save
            gate.set()
            await turns()
        assert answer.errors == ["not_saved"]


class SlowDisk:
    """The first write of the notification file hangs in its thread until let_go()."""

    def __init__(self):
        self.gate, self.started, self.done = threading.Event(), False, False

    def __enter__(self):
        # The first name is that of newer versions of Home Assistant.
        name = next(name for name in ("_write_prepared_data", "_write_data") if hasattr(Store, name))
        real, disk = getattr(Store, name), self

        def write(store, *args):
            first = store.key == STORE_KEY and not disk.started
            if first:
                disk.started = True
                disk.gate.wait(30)
            real(store, *args)
            disk.done = disk.done or first

        self._patch = patch.object(Store, name, write)
        self._patch.start()
        return self

    def __exit__(self, *_args):
        self.gate.set()
        self._patch.stop()

    async def let_go(self):
        self.gate.set()
        await turns(lambda: self.done)
        await turns()


async def turns(ready=None):
    """Real time for threads while the clock of the test stands still."""
    for step in range(600):
        if ready() if ready else step > 25:
            return
        await asyncio.get_running_loop().run_in_executor(None, time.sleep, .005)
    raise AssertionError("not ready")


async def limit(run, task):
    """Nobody waits longer than the limit."""
    await turns()
    assert not task.done()
    run.freezer.tick(20)
    await turns(task.done)
    return await task


async def test_a_write_that_ends_late_applies_after_the_answer(start, files):  # noqa: F811
    async with start(hall="50") as run:
        await run.notifier.async_save_settings({"notify_services": ["old"]})
        with SlowDisk() as disk:
            answer = await limit(run, asyncio.create_task(
                ask(run, websocket_api.set_notifications, settings={"notify_services": ["phone"]})))
            assert (answer.errors, answer.key) == (["not_saved"], "not_confirmed")
            # The card gets an answer meanwhile: what still applies.
            shown = await limit(run, asyncio.create_task(ask(run, websocket_api.get_notifications)))
            assert shown.results[0]["settings"]["notify_services"] == ["old"]
            await disk.let_go()
        await run.wait()
        assert (await run.notifier.async_settings())["notify_services"] == ["phone"]
        assert files.read(STORE_KEY)["settings"]["notify_services"] == ["phone"]


@pytest.mark.parametrize("first", ["settings", "memory"])
async def test_a_late_write_never_replaces_a_newer_one(start, files, first):  # noqa: F811
    async with start(hall="50") as run:
        await run.notifier.async_save_settings({"notify_services": ["old"]})
        await run.wait(10)
        with SlowDisk() as disk:
            if first == "settings":
                task = asyncio.create_task(ask(run, websocket_api.set_notifications, settings={"notify_services": ["first"]}))
                assert (await limit(run, task)).errors == ["not_saved"]
            else:
                run.level("sensor.hall_battery", "5")
                task = asyncio.create_task(run.notifier.async_evaluate())
                await turns(lambda: disk.started)
                run.freezer.tick(20)  # The check goes on without the disk.
                await turns()
            # Not started while the old write is still running: nothing of it applies later.
            answer = await limit(run, asyncio.create_task(
                ask(run, websocket_api.set_notifications, settings={"notify_services": ["second"]})))
            assert (answer.results, answer.errors, answer.key) == ([], ["not_saved"], None)
            await disk.let_go()
            if first == "memory":
                run.freezer.tick(20)
                await turns(task.done)
            in_use = ["first"] if first == "settings" else ["old"]
            assert (await run.notifier.async_settings())["notify_services"] == in_use
            # The disk answers again: what is said to be saved stays.
            answer = await ask(run, websocket_api.set_notifications, settings={"notify_services": ["phone"]})
            assert answer.results and files.read(STORE_KEY)["settings"]["notify_services"] == ["phone"]
            await turns()
        await run.wait(10)
        assert (await run.notifier.async_settings())["notify_services"] == ["phone"]
        assert files.read(STORE_KEY)["settings"]["notify_services"] == ["phone"]


async def test_a_problem_is_reported_while_the_disk_hangs(start):  # noqa: F811
    async with start(hall="50") as run:
        await run.notifier.async_save_settings({"notify_services": ["phone"]})
        await run.wait(10)
        with SlowDisk() as disk:
            run.level("sensor.hall_battery", "5")
            check = asyncio.create_task(run.notifier.async_evaluate())
            for _ in range(3):
                await turns()
                run.freezer.tick(20)
            await turns(lambda: check.done() and run.phone)
            assert "Hall" in run.text and len(run.phone) == 1
            await disk.let_go()
        await run.wait(10)
        assert len(run.phone) == 1


async def test_home_assistant_stops_while_the_disk_hangs(start, files):  # noqa: F811
    with SlowDisk() as disk:
        async with start(hall="50") as run:
            save = asyncio.create_task(ask(run, websocket_api.set_notifications, settings={"notify_services": ["phone"]}))
            assert (await limit(run, save)).errors == ["not_saved"]
        assert disk.started and not disk.done, "the stop waited for the disk"
        await disk.let_go()
    assert files.read(STORE_KEY)["settings"]["notify_services"] == ["phone"]


async def test_settings_are_not_confirmed_while_home_assistant_stops(start):  # noqa: F811
    async with start(hall="50") as run:
        run.hass.set_state(CoreState.stopping)
        assert (await ask(run, websocket_api.set_notifications, settings={"persistent": False})).errors == ["not_saved"]


async def test_a_full_disk_neither_repeats_nor_holds_up_a_message(start, files, caplog):  # noqa: F811
    async with start(hall="50") as run:
        await run.notifier.async_save_settings({"notify_services": ["phone"]})
        with full_disk():
            run.level("sensor.hall_battery", "5")
            await run.wait(30)
            assert len(run.phone) == 1 and "Hall" in run.text
        assert caplog.text.count("could not save its notification memory") == 1
        await run.wait(10)
        assert files.read(STORE_KEY)["memory"]["notified"] == ["low_battery:sensor.hall_battery"]
        assert len(run.phone) == 1


async def test_a_notification_file_put_back_while_running_is_taken_over(start, files):  # noqa: F811
    kept = {}
    async with start(hall="5") as run:
        await run.notifier.async_save_settings({"notify_services": ["phone"], "events": {"offline": False}})
        await run.wait(10)
        kept.update(files.read(STORE_KEY))
        assert len(run.phone) == 1
    files.path(STORE_KEY).unlink()
    async with start(hall="50") as run:  # A new system; its list of files was read at the start.
        await list_files_now(run.hass)
        files.write(STORE_KEY, kept)
        run.level("sensor.hall_battery", "5")
        await run.wait(10)
        assert (await run.notifier.async_settings())["notify_services"] == ["phone"]
        assert files.read(STORE_KEY)["settings"] == kept["settings"]
        assert len(run.phone) == 0  # It was reported before the backup.


async def test_a_file_put_back_later_replaces_the_settings_in_use(start, files):  # noqa: F811
    async with start(hall="5") as run:
        await run.notifier.async_save_settings({"notify_services": ["phone"]})
        await run.wait(10)
        old = files.read(STORE_KEY)
        old["settings"]["notify_services"] = ["tablet"]
        old["memory"]["notified"] = ["low_battery:sensor.gate_battery"]
        files.write(STORE_KEY, old)
        run.level("sensor.gate_battery", "4")
        await run.wait(10)
        assert files.read(STORE_KEY)["settings"]["notify_services"] == ["tablet"]
        assert files.read(STORE_KEY)["memory"]["notified"] == ["low_battery:sensor.gate_battery", "low_battery:sensor.hall_battery"]
        assert len(run.phone) == 1


@pytest.mark.parametrize("content", ["[1, 2]", '{"version": 1, "data": [1]}', '{"version": 7, "data": {}}', "{broken"])
async def test_an_unusable_notification_file_is_kept_as_a_copy(start, files, content):  # noqa: F811
    async with start(hall="50") as run:
        files.path(STORE_KEY).write_text(content)
        await run.notifier.async_save_settings({"notify_services": ["phone"]})
        copies = list(files.path(STORE_KEY).parent.glob(f"{STORE_KEY}.corrupt.*"))
        assert [item.read_text() for item in copies] == [content]
        assert files.read(STORE_KEY)["settings"]["notify_services"] == ["phone"]


STRICT = {"schema": 1, "features": {"diagnostics": {"read": {"mode": "admin"}}}}


async def test_access_settings_put_back_while_running_apply(start, files):  # noqa: F811
    async with start(hall="50") as run:
        entry_id, data = next(iter(run.hass.data[DOMAIN].items()))
        files.path(f"{DOMAIN}.{entry_id}.access").unlink(missing_ok=True)
        await list_files_now(run.hass)
        files.write(f"{DOMAIN}.{entry_id}.access", {"policy": STRICT, "revision": 4})
        assert await websocket_api.read_policy(data) == {"policy": STRICT, "revision": 4}
        answer = await ask(run, websocket_api.set_policy, entry_id=entry_id, policy=STRICT, revision=0)
        assert answer.errors == ["conflict"]
        assert files.read(f"{DOMAIN}.{entry_id}.access")["revision"] == 4


async def test_a_resource_record_put_back_while_running_is_read(start, files):  # noqa: F811
    async with start(hall="50") as run:
        state = _ownership(run.hass)
        files.path(OWNERSHIP_KEY).unlink(missing_ok=True)
        await list_files_now(run.hass)
        assert await state.load() == []
        owned = [{"id": "a", "url": "/x", "type": "module"}]
        files.write(OWNERSHIP_KEY, {"owned_resources": owned})
        assert await state.load() == owned
        assert NOTIFICATION_ID not in persistent_notification._async_get_or_create_notifications(run.hass)
