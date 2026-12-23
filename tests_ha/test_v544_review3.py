"""5.4.4 third review: a phone that never answers, and access settings files that are JSON but not valid.

Files are really on disk (see test_v544_restart). With the frozen clock a silent phone
reaches its time limit only when the test moves the clock.
"""
import asyncio
import itertools
import json
import os
import time
from contextlib import asynccontextmanager
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from homeassistant import config_entries
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import CoreState
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.storage import Store
from homeassistant.util.file import WriteError

from custom_components.ha_device_health import websocket_api
from custom_components.ha_device_health.const import DOMAIN
from custom_components.ha_device_health.notifications import SHARED_KEY
from test_v544_restart import GATE, auto_enable_custom_integrations, memory, start  # noqa: F401

LOW_HALL, LOW_GATE = "low_battery:sensor.hall_battery", "low_battery:sensor.gate_battery"
# Settings are sorted, so these are called before and after "phone".
ORDERS = ["a_silent", "z_silent"]


def _saving():
    """Our own checks and answers of phones still being saved; the disk takes real time."""
    names = {f"{DOMAIN}_notifications", f"{DOMAIN}_notify_result"}
    return any(task.get_name() in names for task in asyncio.all_tasks() if not task.done())


async def _work(busy=_saving):
    """Let everything run that does not wait for the clock: 25 quiet steps, after a slow disk (a few seconds at most)."""
    quiet = 0
    for _ in range(600):
        quiet = 0 if busy() else quiet + 1
        if quiet > 25:
            return
        await asyncio.get_running_loop().run_in_executor(None, time.sleep, 0.005)


async def _done(coroutine):
    """The call must end by itself, without the clock moving."""
    task = asyncio.create_task(coroutine)
    await _work(lambda: not task.done() or _saving())
    if not task.done():
        task.cancel()
        pytest.fail("still waiting for the phone")
    return task.result()


@asynccontextmanager
async def _silent(run, service):
    """A notify action that never answers, together with one that works."""
    calls, answer = [], asyncio.Event()

    async def silent(call):
        calls.append(call.data["message"])
        await answer.wait()

    run.hass.services.async_register("notify", service, silent)
    try:
        await run.notifier.async_save_settings({"notify_services": [service, "phone"]})
        await _done(run.notifier.async_evaluate())
        assert "Hall" in run.text and len(run.phone) == len(calls) == 1
        yield calls
    finally:
        answer.set()


async def _limit(run, seconds=31):
    run.freezer.tick(timedelta(seconds=seconds))
    await _work()


def _sending(run):
    return run.hass.data[SHARED_KEY].sending


@pytest.mark.parametrize("service", ORDERS)
async def test_a_silent_phone_holds_up_nothing_else(start, memory, caplog, service):  # noqa: F811
    async with start(hall="5") as run, _silent(run, service) as calls:
        assert _sending(run) == {service}
        run.level(GATE, "6")
        await _done(run.notifier.async_evaluate())
        assert "Gate" in run.text and len(run.phone) == 2 and len(calls) == 1
        await _done(run.notifier.async_save_settings({"notify_services": [service, "phone"], "events": {"offline": False}}))
        await _limit(run, 29)
        assert _sending(run) == {service}
        await _limit(run, 2)
        assert _sending(run) == set()
        assert memory()["pending"][service] == {**memory()["pending"][service], "items": [LOW_GATE, LOW_HALL], "failures": 1}
        warnings = [item.getMessage() for item in caplog.records if item.name.endswith(".notifications")]
        assert warnings == [f"Device Health: notify.{service} did not answer within 30 seconds"]
        # Tried again like after an error, only that phone, with both problems.
        await _limit(run, 300)
        await _done(run.notifier.async_evaluate())
        assert len(calls) == 2 and "Hall" in calls[1] and "Gate" in calls[1] and len(run.phone) == 2
        await _limit(run)
        assert memory()["pending"][service]["failures"] == 2
        assert len([item for item in caplog.records if "did not answer" in item.getMessage()]) == 1


@pytest.mark.parametrize("service", ORDERS)
async def test_a_silent_phone_and_a_reload(start, memory, service):  # noqa: F811
    async with start(hall="5") as run, _silent(run, service) as calls:
        await _done(run.hass.config_entries.async_reload(next(iter(run.hass.data[DOMAIN]))))
        run.level(GATE, "6")
        await _done(run.notifier.async_evaluate())
        assert "Gate" in run.text and len(run.phone) == 2 and len(calls) == 1, "not called twice at once"
        await _done(run.notifier.async_save_settings({"notify_services": [service, "phone"]}))
        await _limit(run)
        assert _sending(run) == set() and memory()["pending"][service]["failures"] == 1
        await _limit(run, 300)
        await _done(run.notifier.async_evaluate())
        assert len(calls) == 2 and "Gate" in calls[1] and len(run.phone) == 2


@pytest.mark.parametrize("reload", [False, True])
@pytest.mark.parametrize("service", ORDERS)
async def test_a_silent_phone_that_is_unselected(start, memory, service, reload):  # noqa: F811
    async with start(hall="5") as run, _silent(run, service) as calls:
        if reload:
            await _done(run.hass.config_entries.async_reload(next(iter(run.hass.data[DOMAIN]))))
        await _done(run.notifier.async_save_settings({"notify_services": ["phone"]}))
        run.level(GATE, "6")
        await _done(run.notifier.async_evaluate())
        assert "Gate" in run.text and len(run.phone) == 2
        for _ in range(3):
            await _limit(run, 3600)
            await _done(run.notifier.async_evaluate())
        assert _sending(run) == set() and memory()["pending"] == {} and len(calls) == 1 and len(run.phone) == 2


@pytest.mark.parametrize("service", ORDERS)
async def test_a_silent_phone_when_home_assistant_stops(start, memory, service):  # noqa: F811
    async with start(hall="5") as run, _silent(run, service):
        await _done(run.hass.async_stop(force=True))
        assert _sending(run) == set()
        assert memory()["pending"] == {service: {"items": [LOW_HALL], "failures": 0, "at": None}}
    async with start(hall="5") as run:
        calls = []

        async def answers(call):
            calls.append(call.data["message"])

        run.hass.services.async_register("notify", service, answers)
        await _done(run.notifier.async_evaluate())
        await _done(run.notifier.async_evaluate())
        assert len(calls) == 1 and run.phone == [] and memory()["pending"] == {}


@pytest.mark.parametrize("service", ORDERS)
async def test_a_test_message_does_not_wait_longer_than_the_limit(start, service):  # noqa: F811
    async with start(hall="5") as run, _silent(run, service):
        await _limit(run)
        sending = asyncio.create_task(run.notifier.async_send_test())
        await _work()
        try:
            assert len(run.phone) == 2 and not sending.done()
            await _limit(run)
            assert sending.done()
        finally:
            sending.cancel()
        assert sending.result() == {"delivered": ["persistent_notification", "notify.phone"], "skipped": [],
                                    "failed": [f"notify.{service}"]}


async def test_a_problem_found_while_a_slow_phone_answers_is_sent_after_it(start, memory):  # noqa: F811
    async with start(hall="5") as run:
        calls, answer = [], asyncio.Event()

        async def slow(call):
            calls.append(call.data["message"])
            await answer.wait()

        run.hass.services.async_register("notify", "slow", slow)
        await run.notifier.async_save_settings({"notify_services": ["slow"]})
        await _done(run.notifier.async_evaluate())
        run.level(GATE, "6")
        await _done(run.notifier.async_evaluate())
        answer.set()
        await _work()
        assert len(calls) == 1 and memory()["pending"]["slow"]["items"] == [LOW_GATE]
        await _done(run.notifier.async_evaluate())
        assert len(calls) == 2 and "Gate" in calls[1] and memory()["pending"] == {}


async def test_a_message_that_arrived_just_before_a_stop_is_not_repeated(start, memory):  # noqa: F811
    async with start(hall="5") as run:
        await run.notifier.async_save_settings({"notify_services": ["phone"]})
        write = run.notifier.store._async_write_data
        writes = []

        async def slow_disk(*args):
            writes.append(True)
            if len(writes) == 2:  # The answer of the phone.
                await _work()
            await write(*args)

        with patch.object(run.notifier.store, "_async_write_data", slow_disk):
            await run.notifier.async_evaluate()
            while len(writes) < 2:
                await asyncio.sleep(0)
            assert len(run.phone) == 1
            # What Home Assistant does first when it stops.
            for task in list(run.hass._background_tasks):
                task.cancel()
            await _work()
            await _work()
        assert memory()["pending"] == {}


async def test_a_phone_that_answers_while_a_check_saves_is_not_called_again(start, memory):  # noqa: F811
    async with start(hall="5", porch="6") as run:
        calls, answer, gate, held = [], asyncio.Event(), asyncio.Event(), []

        async def slow(call):
            calls.append(call.data["message"])
            await answer.wait()

        run.hass.services.async_register("notify", "slow", slow)
        notifier = run.notifier
        await notifier.async_save_settings({"notify_services": ["slow"]})
        await _done(notifier.async_evaluate())
        write = notifier.store.async_save

        async def save(data):
            await write(data)
            if not held:
                held.append(True)
                await gate.wait()

        with patch.object(notifier.store, "async_save", save):
            run.level("sensor.porch_battery", "90")
            check = asyncio.create_task(notifier.async_evaluate())
            await _work(lambda: not held)
            assert held and not check.done()
            answer.set()
            await _work()
            gate.set()
            await _work(lambda: not check.done() or _saving())
            assert check.done()
            await check
        assert len(calls) == 1 and memory()["pending"] == {}


async def test_the_log_names_the_kind_of_error_and_only_debug_has_its_text(start, caplog):  # noqa: F811
    async with start(hall="5") as run:
        async def fails(call):
            raise ValueError(f"cannot send {call.data['message']}")

        run.hass.services.async_register("notify", "broken", fails)
        await run.notifier.async_save_settings({"notify_services": ["broken"]})
        caplog.set_level("DEBUG")
        await _done(run.notifier.async_evaluate())
        await _done(run.notifier.async_send_test())
        ours = [item for item in caplog.records if item.name.endswith(".notifications")]
        shown = [item for item in ours if item.levelname != "DEBUG"]
        assert [item.getMessage() for item in shown] == ["Device Health could not send the notification to notify.broken: ValueError"] * 2
        assert not any(item.exc_info for item in shown)
        assert any(item.exc_info and "Hall" in str(item.exc_info[1]) for item in ours if item.levelname == "DEBUG")


# --- Access settings ---------------------------------------------------------

STRICT = {"schema": 1, "features": {"diagnostics": {"read": {"mode": "admin"}}}}
WIDE = {"schema": 1, "features": {}}
HEAD = '"version": 1, "minor_version": 1, "key": "x"'


class Access:
    """The access settings of one run, as an administrator and a household member use them."""

    def __init__(self, run, folder):
        self.run, self.hass, self.folder = run, run.hass, folder

    async def users(self):
        self.admin = await self.hass.auth.async_create_user("Owner", group_ids=["system-admin"])
        self.member = await self.hass.auth.async_create_user("Member", group_ids=["system-users"])
        return self

    @property
    def entry_id(self):
        return next(iter(self.hass.data[DOMAIN]))

    @property
    def data(self):
        return self.hass.data[DOMAIN][self.entry_id]

    @property
    def path(self):
        return self.folder / f"{DOMAIN}.{self.entry_id}.access"

    async def ask(self, command, user=None, **message):
        replies = []
        connection = SimpleNamespace(user=user or self.admin, send_result=lambda _id, result=None: replies.append(result),
                                     send_error=lambda _id, code, _text: replies.append(code))
        await command.__wrapped__(self.hass, connection, {"id": 1, "entry_id": self.entry_id, **message})
        return replies[0]

    async def save(self, policy, revision):
        return await self.ask(websocket_api.set_policy, policy=policy, revision=revision)

    async def member_reads(self):
        """True or False, or the error code."""
        reply = await self.ask(websocket_api.access, self.member)
        return reply if isinstance(reply, str) else reply["features"]["diagnostics"]["read"]

    async def reload(self):
        assert await self.hass.config_entries.async_reload(self.entry_id)

    def issues(self):
        """(ours, Home Assistant's own for the same file)"""
        found = list(ir.async_get(self.hass).issues)
        return ((DOMAIN, "damaged_access_settings") in found,
                len([item for domain, item in found if domain == "homeassistant" and item.startswith("storage_corruption_")]))


@pytest.fixture
def access(start, tmp_path):  # noqa: F811
    @asynccontextmanager
    async def run():
        async with start(hall="50") as item:
            yield await Access(item, tmp_path / ".storage").users()
    return run


@pytest.mark.parametrize("copy", [False, True])
@pytest.mark.parametrize("text", ['{"foo": 1}', "{%s}" % HEAD, "[]", "[1]", "5", "null", '"x"', '{"data": {}}',
                                  '{%s, "data": {"policy": {"schema": 9}, "revision": 1}}' % HEAD, '{%s, "data": []}' % HEAD])
async def test_a_file_that_is_json_but_not_access_settings_is_damaged(access, text, copy):
    async with access() as item:
        await item.data["store"].async_save({"policy": STRICT, "revision": 3})
        if copy:
            await item.data["recovery"].async_save({"access": {"policy": STRICT, "revision": 3}})
        item.path.write_text(text)
        for reload in (False, True):
            if reload:
                await item.reload()
            assert await item.member_reads() == "invalid_policy"
            assert await item.ask(websocket_api.get_policy) == {"policy": WIDE, "revision": 0, "damaged": True}
        assert item.issues() == (True, 0)
        assert await item.save(STRICT, 0) == {"revision": 1}
        assert await item.member_reads() is False and item.issues() == (False, 0)
        await item.reload()
        assert await item.member_reads() is False and item.issues() == (False, 0)


@pytest.mark.parametrize("text", ["{}", '{%s, "data": null}' % HEAD])
@pytest.mark.parametrize("copy", [False, True])
async def test_an_emptied_file_does_not_open_access(access, text, copy):
    async with access() as item:
        assert await item.member_reads() is True, "no file at all: a new installation"
        await item.data["store"].async_save({"policy": STRICT, "revision": 3})
        if copy:
            await item.data["recovery"].async_save({"access": {"policy": STRICT, "revision": 3}})
        item.path.write_text(text)
        assert await item.member_reads() == (False if copy else "invalid_policy")


async def _add_again(item):
    assert await item.hass.config_entries.async_remove(item.entry_id)
    await item.hass.async_block_till_done()
    result = await item.hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    await item.hass.async_block_till_done()
    assert result["result"].state is ConfigEntryState.LOADED


async def test_invalid_content_does_not_replace_a_good_copy_on_removal(access):
    async with access() as item:
        assert await item.save(STRICT, 0) == {"revision": 1}
        await item.data["store"].async_save({"policy": {"schema": 9}, "revision": 7})
        await _add_again(item)
        assert await item.member_reads() is False
        assert (await item.ask(websocket_api.get_policy))["policy"] == STRICT


async def test_an_invalid_copy_does_not_come_back(access):
    async with access() as item:
        await item.data["recovery"].async_save({"access": {"policy": {"schema": 9}, "revision": 7}})
        await _add_again(item)
        assert not item.path.exists() and await item.ask(websocket_api.get_policy) == {"policy": WIDE, "revision": 0}


@pytest.mark.parametrize("error", [WriteError("full"), OSError("full")])
async def test_an_old_copy_does_not_come_back_when_the_new_one_was_not_saved(access, error):
    async def fail(*_args):
        raise error  # Home Assistant only logs the first one.

    async with access() as item:
        assert await item.save(WIDE, 0) == {"revision": 1}
        assert (item.folder / f"{DOMAIN}.recovery").exists()
        with patch.object(item.data["recovery"], "_async_write_data", fail):
            assert await item.save(STRICT, 1) == {"revision": 2}
        assert not (item.folder / f"{DOMAIN}.recovery").exists() and await item.member_reads() is False
        item.path.write_text("{broken")
        assert await item.member_reads() == "invalid_policy"


async def test_settings_are_not_saved_when_the_old_copy_cannot_go(access):
    async def fail(*_args):
        raise OSError("read-only")

    async with access() as item:
        assert await item.save(WIDE, 0) == {"revision": 1}
        with patch.object(item.data["recovery"], "_async_write_data", fail), \
                patch.object(item.data["recovery"], "async_remove", fail):
            assert await item.save(STRICT, 1) == "not_saved"
        # Nothing changed, and the same save works afterwards.
        assert json.loads(item.path.read_text())["data"] == {"policy": WIDE, "revision": 1}
        assert await item.save(STRICT, 1) == {"revision": 2} and await item.member_reads() is False


@pytest.mark.parametrize("error", [WriteError("full"), OSError("full")])
@pytest.mark.parametrize("before", ["none", "saved", "damaged"])
async def test_settings_that_are_not_on_disk_are_not_reported_as_saved(access, before, error):
    async def fail(*_args):
        raise error

    async with access() as item:
        copy, revision, expected = item.folder / f"{DOMAIN}.recovery", 0, True
        if before == "saved":
            assert await item.save(WIDE, 0) == {"revision": 1}
            revision = 1
        if before == "damaged":
            item.path.write_text("[]")
            await item.reload()
            expected = "invalid_policy"
        with patch.object(item.data["store"], "_async_write_data", fail):
            assert await item.save(STRICT, revision) == "not_saved"
        # The previous rules apply, also later: the copy has no trace of the new ones.
        assert await item.member_reads() == expected
        assert item.issues()[0] is (before == "damaged"), "the repair stays until a confirmed save"
        assert (json.loads(copy.read_text())["data"]["access"] == {"policy": WIDE, "revision": 1}) if before == "saved" else not copy.exists()
        assert await item.save(STRICT, revision) == {"revision": revision + 1}
        assert await item.member_reads() is False and item.issues() == (False, 0)


def _admin_only(*features):
    return {"schema": 1, "features": {name: {"read": {"mode": "admin"}} for name in features}}


# Every rule set gives a household member another (diagnostics, history).
CLOSED, OPEN = "invalid_policy", (True, True)
OLD, NEW = _admin_only("diagnostics"), _admin_only("history")
COPIES = {"wider": (_admin_only(), OPEN), "narrower": (_admin_only("diagnostics", "history"), (False, False)), "none": None, "damaged": None}
SEEN_OLD, SEEN_NEW = (False, True), (True, False)


async def _seen(item):
    reply = await item.ask(websocket_api.access, item.member)
    return reply if isinstance(reply, str) else (reply["features"]["diagnostics"]["read"], reply["features"]["history"]["read"])


def _file(key, data):
    return json.dumps({"version": 1, "minor_version": 1, "key": key, "data": data})


@pytest.mark.parametrize("copy", COPIES)
@pytest.mark.parametrize("main", ["good", "missing", "not_json", "not_settings"])
async def test_every_failure_of_a_save_keeps_the_last_valid_rules(access, main, copy):
    """{file} x {copy} x {file write} x {copy write} x {copy delete}"""
    real_write, real_remove = Store._async_write_data, Store.async_remove
    async with access() as item:
        main_key, copy_key = f"{DOMAIN}.{item.entry_id}.access", f"{DOMAIN}.recovery"
        copy_path = item.folder / copy_key
        for write_main, write_copy, delete_copy in itertools.product([True, False], repeat=3):
            case = f"write_main={write_main} write_copy={write_copy} delete_copy={delete_copy}"
            for path in item.folder.glob(f"{DOMAIN}.*"):
                if path.name.startswith((main_key, copy_key)):
                    path.unlink()
            text = {"good": _file(main_key, {"policy": OLD, "revision": 4}), "not_json": "{broken", "not_settings": "[]"}.get(main)
            if text:
                item.path.write_text(text)
            rules = COPIES[copy]
            if rules or copy == "damaged":
                copy_path.write_text(_file(copy_key, {"access": {"policy": rules[0] if rules else {"schema": 9}, "revision": 3}}))
            copy_text = copy_path.read_text() if copy_path.exists() else None

            async def write(store, *args):
                if (store.key == main_key and not write_main) or (store.key == copy_key and not write_copy):
                    raise WriteError("full")
                await real_write(store, *args)

            async def remove(store):
                if store.key == copy_key and not delete_copy:
                    raise OSError("read-only")
                await real_remove(store)

            restored = bool(rules) and main in ("missing", "not_json")
            if main == "good":
                before = SEEN_OLD
            elif restored:
                before = rules[1] if write_main else CLOSED
            else:
                before = OPEN if main == "missing" else CLOSED  # Nothing saved, or damaged.
            # An old copy that cannot go: back to the rules before, if there are any.
            stuck = bool(rules) and not write_copy and not delete_copy and main != "not_settings"
            saved = write_main and not stuck
            now = SEEN_NEW if saved else before
            later = rules[1] if restored and not saved else now

            with patch.object(Store, "_async_write_data", write), patch.object(Store, "async_remove", remove):
                assert await _seen(item) == before, case
                revision = (await item.ask(websocket_api.get_policy))["revision"]
                assert await item.save(NEW, revision) == ({"revision": revision + 1} if saved else "not_saved"), case
                assert await _seen(item) == now, case
            if not write_main:
                assert (copy_path.read_text() if copy_path.exists() else None) == copy_text, f"{case}: the copy was changed"
            assert await _seen(item) == later, case
            await item.reload()
            assert await _seen(item) == later, case
            if later != CLOSED and item.path.exists():
                # The copy now has the same rules, whatever was there before.
                item.path.write_text("{broken")
                assert await _seen(item) == later, case


async def test_a_crash_between_the_two_files_keeps_the_new_rules(access):
    async with access() as item:
        await item.data["recovery"].async_save({"access": {"policy": WIDE, "revision": 1}})
        await item.data["store"].async_save({"policy": STRICT, "revision": 2})
        await item.reload()
        assert await item.member_reads() is False
        item.path.write_text("{broken")
        assert await item.member_reads() is False


@pytest.mark.parametrize("failures", [1, 2])
async def test_a_failed_read_after_a_good_write_is_tried_again(access, failures):
    async with access() as item:
        assert await item.save(WIDE, 0) == {"revision": 1}
        store, left = item.data["store"], []
        load, write = store.async_load, store._async_write_data

        async def written(*args):
            await write(*args)
            left.extend([True] * failures)

        async def flaky():
            if left:
                left.pop()
                raise OSError("read")
            return await load()

        with patch.object(store, "_async_write_data", written), patch.object(store, "async_load", flaky):
            answer = await item.save(STRICT, 1)
        copy = json.loads((item.folder / f"{DOMAIN}.recovery").read_text())["data"]["access"]
        assert await item.member_reads() is False
        if failures == 1:
            assert answer == {"revision": 2} and copy == {"policy": STRICT, "revision": 2}
        else:  # Not known: no success is claimed and the copy waits for the next start.
            assert answer == "not_saved" and copy == {"policy": WIDE, "revision": 1}
            await item.reload()
            assert json.loads((item.folder / f"{DOMAIN}.recovery").read_text())["data"]["access"]["policy"] == STRICT


@pytest.mark.parametrize("rename", [True, False])
async def test_removal_when_the_copy_cannot_be_updated(access, rename):
    """The latest settings come back; only when even a rename fails, the old copy."""
    async def fail(*_args):
        raise WriteError("full")

    def no_rename(*_args):
        raise OSError("read-only")

    async with access() as item:
        await item.data["recovery"].async_save({"access": {"policy": COPIES["narrower"][0] if not rename else WIDE, "revision": 9}})
        await item.data["store"].async_save({"policy": OLD, "revision": 2})
        left = item.path
        real = Store._async_write_data

        async def write(store, *args):
            await (fail() if store.key.endswith(".recovery") else real(store, *args))

        with patch.object(Store, "_async_write_data", write), \
                patch("custom_components.ha_device_health.recovery.os.replace", os.replace if rename else no_rename):
            assert await item.hass.config_entries.async_remove(item.entry_id)
        assert left.exists() is not rename
        await item.hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
        await item.hass.async_block_till_done()
        assert await _seen(item) == (SEEN_OLD if rename else (False, False))
        copy = json.loads((item.folder / f"{DOMAIN}.recovery").read_text())["data"]
        assert set(copy) == {"access"}, "written in the usual form again"


async def test_a_save_while_home_assistant_stops_is_not_confirmed(access):
    async with access() as item:
        item.hass.set_state(CoreState.stopping)
        try:
            assert await item.save(STRICT, 0) == "not_saved"
        finally:
            item.hass.set_state(CoreState.running)
        assert await item.member_reads() is True and not item.path.exists()


async def test_a_copy_that_cannot_be_written_back_keeps_access_closed(access):
    async def fail(*_args):
        raise WriteError("full")

    async with access() as item:
        assert await item.save(STRICT, 0) == {"revision": 1}
        item.path.write_text("{broken")
        with patch.object(item.data["store"], "_async_write_data", fail):
            assert await item.member_reads() == "invalid_policy"
        assert await item.member_reads() is False


async def test_an_ignored_repair_of_home_assistant_does_not_hide_ours(access):
    async with access() as item:
        item.path.write_text("{broken")
        await item.reload()
        assert item.issues() == (False, 1)
        key = next(key for key in ir.async_get(item.hass).issues if key[0] == "homeassistant")
        ir.async_ignore_issue(item.hass, *key, True)
        await item.reload()
        assert item.issues() == (True, 1)


async def test_a_file_set_aside_long_ago_has_its_own_repair_until_saved(access):
    async with access() as item:
        assert item.issues() == (False, 0)
        (item.folder / f"{item.path.name}.corrupt.2026-10-01T08:00:00+00:00").write_text("{broken")
        await item.reload()
        assert await item.member_reads() == "invalid_policy" and item.issues() == (True, 0)
        assert await item.save(STRICT, 0) == {"revision": 1}
        assert item.issues() == (False, 0)
        await item.reload()
        assert item.issues() == (False, 0)


async def test_the_repair_does_not_double_the_one_of_home_assistant(access):
    async with access() as item:
        item.path.write_text("{broken")
        await item.reload()
        assert await item.member_reads() == "invalid_policy" and item.issues() == (False, 1)
        # Confirmed in Repairs, but the settings were still not saved again.
        for domain, issue_id in list(ir.async_get(item.hass).issues):
            ir.async_delete_issue(item.hass, domain, issue_id)
        await item.reload()
        assert item.issues() == (True, 0)


async def test_the_repair_goes_with_the_integration(access):
    async with access() as item:
        item.path.write_text("[]")
        await item.reload()
        assert item.issues() == (True, 0)
        assert await item.hass.config_entries.async_remove(item.entry_id)
        assert item.issues() == (False, 0)


def test_the_repair_names_the_button_of_the_card():
    from pathlib import Path
    component = Path(websocket_api.__file__).parent
    card = (component / "www/ha-device-health.js").read_text(encoding="utf-8")
    for language, label in (("en", "Feature access"), ("pl", "Dostęp do funkcji")):
        text = json.loads((component / f"translations/{language}.json").read_text(encoding="utf-8"))["issues"]
        assert f"**{label}**" in text["damaged_access_settings"]["description"] and f"'{label}'" in card


async def test_a_failed_card_clean_up_does_not_lose_the_settings(access):
    """Removal keeps the access settings also when the record of the card resource cannot be deleted."""
    async def fail(*_args):
        raise OSError("read-only")

    async with access() as item:
        await item.data["store"].async_save({"policy": OLD, "revision": 7})
        with patch("custom_components.ha_device_health.frontend.async_remove_ownership_if_empty", fail):
            assert await item.hass.config_entries.async_remove(item.entry_id)
        copy = json.loads((item.folder / f"{DOMAIN}.recovery").read_text())["data"]["access"]
        assert copy == {"policy": OLD, "revision": 7}
