"""Device problem notifications out of the box (5.4.3).

Without a blueprint or YAML, Device Health shows one Home Assistant
notification that lists the devices needing attention. It is replaced, never
duplicated, when the list changes and removed when every device is fine.
Optionally the same summary goes to phones (notify.<service>) chosen by an
administrator. What was already reported is kept in the Store, so a restart
does not report the same problems again. After a reload the notification
still shown is updated (or removed) when the list differs.

What happens to a reported problem (5.4.4), in short; every state and event is in
docs/device-health-backend-contract.md, "Notification states":
- good reading: off the list, forgotten after an hour of being fine; back within
  that hour it is listed again without a new message to phones;
- no reading (missing, unknown, unavailable): stays reported and listed;
- device or its sensor removed: off the list and forgotten; a new entity ID changes nothing;
- restart: Home Assistant drops its notifications, so the problems that still last
  are listed again without a message to phones; reload: the notification stays;
- closed by a user: stays closed, also after a restart, until something new is reported;
- integration disabled or removed, or this channel turned off: the notification
  is removed; the problems stay remembered and are shown again when it is back;
- phone not reached, or no answer within 30 seconds: tried again, only that phone.
  Nothing else waits for a phone.
"""
from __future__ import annotations

import asyncio
import logging
import os
from contextlib import contextmanager
from copy import deepcopy
from datetime import timedelta

from homeassistant.core import CoreState, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.helpers.start import async_at_started
from homeassistant.util import dt as dt_util

from . import notify_model
from .const import DOMAIN, SIGNAL
from .disk_store import DiskStore
from .model import details, follow_up, problem_sources

_LOGGER = logging.getLogger(__name__)

STORE_KEY = f"{DOMAIN}.notifications"
NOTIFICATION_ID = f"{DOMAIN}_problems"
TEST_NOTIFICATION_ID = f"{DOMAIN}_notification_test"
# Changes are collected for this long, so a burst of state changes is one check.
DEBOUNCE_SECONDS = 30
# Offline devices become due without a state change, so check on a timer too.
RECHECK = timedelta(minutes=5)
# Right after a start a sensor without a registration may only be late.
SETTLE = timedelta(hours=1)
# In hass.data while our notification is on screen. It outlives a reload but not a
# restart, so a missing notification with this mark was closed by a user.
SHOWN_KEY = f"{DOMAIN}_notification_shown"
SHARED_KEY = f"{DOMAIN}_notification_data"
# A notify action that has not answered by then counts as failed.
PHONE_TIMEOUT = 30
# A read or write of the file that has not ended by then is no longer waited for;
# settings count as not saved.
SAVE_TIMEOUT = 15


class NotSavedError(Exception):
    """The settings are not on disk; the previous ones still apply.

    With pending the disk has not answered yet: they apply if the write still succeeds.
    """

    def __init__(self, pending=False):
        super().__init__("not confirmed yet" if pending else "not saved")
        self.pending = pending


class Shared:
    """What two runs share while a reload overlaps a slow message to a phone."""

    def __init__(self):
        # The data in use: a check and a closed notification can be saved at the
        # same time and must not overwrite each other.
        self.raw = None
        # The content of the file as last read or confirmed. Anything else found
        # there was put there by somebody else, for example from a backup.
        self.saved = None
        self.save_failed = False
        # One read or write of the file at a time, also one nobody waits for any more:
        # a thread cannot be stopped, and an old write must not end after a newer one.
        self.io = asyncio.Lock()
        self.io_task = None
        # The settings being written right now.
        self.writing = None
        # A user closed the notification.
        self.dismissed = False
        # How many checks or saves are running, and the phones being called right now.
        self.busy = 0
        self.sending = set()

    @contextmanager
    def work(self):
        self.busy += 1
        try:
            yield
        finally:
            self.busy -= 1

    async def async_disk(self, loop, work):
        """Run work alone on the file; TimeoutError when it takes too long.

        It goes on after that, and the next one starts only when it has ended. One
        that had to wait too long for its turn never starts.
        """
        async def alone():
            try:
                with self.work():
                    return await work()
            finally:
                self.io_task = None
                self.io.release()

        async with asyncio.timeout(SAVE_TIMEOUT):
            await self.io.acquire()
            # Not a task of Home Assistant: its stop neither waits for a disk that
            # hangs nor cancels a write halfway.
            self.io_task = task = loop.create_task(alone(), name=f"{DOMAIN}_notification_file")
            # Without this an error after the limit would be logged as never retrieved.
            task.add_done_callback(lambda done: done.cancelled() or done.exception())
            return await asyncio.shield(task)


def notification_store(hass):
    """Kept when the integration is removed, so a re-added entry keeps the settings."""
    return DiskStore(hass, 1, STORE_KEY, private=True, atomic_writes=True)


def _usable(data):
    return isinstance(data, dict) and all(isinstance(data.get(key, {}), dict) for key in ("settings", "memory"))


async def _async_read(hass, store):
    """The stored data, or None. A file that cannot be used is kept as a copy, like Home Assistant does."""
    try:
        data = await store.async_load()
        if data is None or _usable(data):
            return data
    except (LookupError, TypeError, AttributeError, ValueError, NotImplementedError):
        pass  # JSON, but not a file of this Store.
    except HomeAssistantError as err:
        if isinstance(err.__cause__, OSError):
            raise  # The disk, not the content.
    aside = f"{store.path}.corrupt.{dt_util.utcnow().isoformat()}"
    await hass.async_add_executor_job(os.replace, store.path, aside)
    _LOGGER.warning("Device Health cannot use %s; it is kept as %s", store.path, aside)
    return None


def _device_name(device):
    return getattr(device, "name_by_user", None) or getattr(device, "name", None) or getattr(device, "id", "")


class Observation:
    """What Home Assistant knows now: the problems, and the remembered ones without a problem reading."""

    def __init__(self, hass, threshold, record):
        registry = dr.async_get(hass)
        self.devices = {}
        for item in registry.devices:
            device = registry.async_get(item) if isinstance(item, str) else item
            if device is not None:
                self.devices[device.id] = device
        self.states = {state.entity_id: state for state in hass.states.async_all()}
        self.entries = {item.entity_id: item for item in er.async_get(hass).entities.values()}
        self.registry = {entity_id: item.id for entity_id, item in self.entries.items()}
        # The same registration under another entity ID is the same sensor.
        current = {registry_id: entity_id for entity_id, registry_id in self.registry.items()}
        self.renames = {entity_id: current[registry_id] for entity_id, registry_id in record["entities"].items()
                        if current.get(registry_id, entity_id) != entity_id}
        self.record = record = notify_model.rename(record, self.renames)
        # The same facts as the published totals.
        facts = details(self.devices, self.entries, self.states, threshold)
        self.problems, self.levels = {}, {}
        for device_id, changed in facts[1].items():
            self.problems[f"offline:{device_id}"] = changed
        for key, level in facts[2].items():
            if level <= threshold:
                self.problems[f"low_battery:{key}"] = None
                self.levels[key] = level
        self.sources = problem_sources(self.problems, self.entries, self.states, threshold) if self.problems else {}
        self.readings = {
            item: follow_up(item, record["sources"].get(item, []), facts, self.devices, self.entries, self.states,
                            record["entities"])
            for item in (set(record["since"]) | set(record["notified"])) - set(self.problems)
        }
        self.silent_since = {}
        for item in self.readings:
            states = [self.states.get(entity_id) for entity_id in record["sources"].get(item, [])]
            if states and None not in states:
                self.silent_since[item] = max(state.last_changed for state in states)

    def names(self, items):
        result = {}
        for item in items:
            key = item.split(":", 1)[1]
            if key in self.devices:
                result[key] = _device_name(self.devices[key])
            else:
                state = self.states.get(key)
                result[key] = (state.attributes.get("friendly_name") if state else None) or key
        return result


class ProblemNotifier:
    """Checks the problems after changes (debounced) and every few minutes."""

    def __init__(self, hass, threshold, store=None):
        self.hass = hass
        self.threshold = threshold
        self.store = store or notification_store(hass)
        self._lock = asyncio.Lock()
        self._cancel_later = None
        self._unsubs = []
        # The problems listed in our notification, as last written by this run.
        # None after a start or reload: the notification shown then (if any)
        # comes from the previous run and is compared by its text instead.
        self._shown = None
        self._started = dt_util.utcnow()
        self._stopped = False
        # Last measured levels, for a battery that is listed but silent now.
        self._levels = {}
        # Listed items without a name or level yet, right after a start.
        self._gaps = set()
        self._shared = hass.data.setdefault(SHARED_KEY, Shared())
        if not self._shared.busy and self._shared.raw == self._shared.saved:
            # Nothing of the previous run is still working or unsaved: start from the disk.
            self._shared.raw, self._shared.saved, self._shared.dismissed = None, None, False

    async def async_load(self):
        """The data in use, after a look at the disk; a disk that hangs does not hold up what is known."""
        shared = self._shared
        try:
            await shared.async_disk(self.hass.loop, self._async_adopt)
        except TimeoutError:
            if shared.raw is None:
                raise
            _LOGGER.debug("Device Health goes on without its notification file, the disk does not answer")
        return shared.raw

    async def _async_adopt(self):
        """Take over a file that is not the one last read or saved.

        It can be put back from a backup while Home Assistant runs. Its settings
        apply, and problems it knows are not reported again.
        """
        shared = self._shared
        stored = await _async_read(self.hass, self.store)
        if shared.raw is None:
            shared.raw = deepcopy(stored) if stored else {}
            shared.dismissed = shared.dismissed or notify_model.memory(shared.raw.get("memory"))["dismissed"]
        elif stored is not None and stored != shared.saved:
            if "settings" in stored:
                shared.raw["settings"] = deepcopy(stored["settings"])
            shared.raw["memory"] = notify_model.dump_memory(notify_model.merge(
                {**notify_model.memory(shared.raw.get("memory")), "dismissed": shared.dismissed},
                notify_model.memory(stored.get("memory"))))
            shared.dismissed = shared.raw["memory"]["dismissed"]
            _LOGGER.info("Device Health took over the notification data found in %s", self.store.path)
        shared.saved = stored

    async def _async_save(self, settings=None):
        """Write the data and read it back; Home Assistant only logs a failed write.

        New settings are used only when they are confirmed on disk. The memory
        stays in use and the next check saves it again.
        """
        shared = self._shared

        async def write():
            shared.writing = settings
            try:
                await self._async_adopt()
                if self.hass.is_stopping:
                    raise OSError("Home Assistant is stopping")  # It puts the write off.
                # A copy: Home Assistant writes it in another thread while raw may change.
                data = deepcopy(shared.raw if settings is None else {**shared.raw, "settings": settings})
                await self.store.async_save(data)
                shared.saved = await self.store.async_load()
                if shared.saved != data:
                    raise OSError("the file was not written")
                if settings is not None:
                    shared.raw["settings"] = settings
                shared.save_failed = False
            finally:
                shared.writing = None

        try:
            await shared.async_disk(self.hass.loop, write)
        except Exception as err:  # noqa: BLE001 - e.g. a full disk
            if settings is not None:
                raise NotSavedError(shared.writing is settings) from err
            self._save_failed(err)

    def _save_failed(self, err):
        if not self._shared.save_failed:  # Logged once; every check tries again.
            self._shared.save_failed = True
            _LOGGER.warning("Device Health could not save its notification memory (%s); the next check tries again",
                            str(err) or type(err).__name__)

    async def async_settings(self):
        return notify_model.settings((await self.async_load()).get("settings"))

    async def async_save_settings(self, value):
        config = notify_model.validate(value)
        try:
            async with asyncio.timeout(SAVE_TIMEOUT), self._lock:
                with self._shared.work():
                    await self._async_save(config)
                    if not config["persistent"] and self._existing() is not None:
                        # The channel is off: its old list must not stay on screen.
                        self._dismiss()
                        self._shown = None
        except (TimeoutError, NotSavedError) as err:
            _LOGGER.error("Device Health could not confirm that the notification settings were saved (%s)",
                          err.__cause__ or "no answer from the disk")
            raise NotSavedError(self._shared.writing is config) from err
        self.schedule()
        return config

    @callback
    def async_withdraw(self):
        """The integration was disabled or removed: nothing updates the notification any more."""
        self.async_stop()
        self._dismiss()

    @callback
    def _notification_changed(self, update_type, notifications):
        """Remember on disk, at once, that a user closed the notification."""
        if update_type != "removed" or NOTIFICATION_ID not in notifications:
            return
        # Our own removal has cleared the mark; one while Home Assistant shuts
        # down is not a user's.
        if not self.hass.data.get(SHOWN_KEY) or self.hass.is_stopping:
            return
        self.hass.data.pop(SHOWN_KEY)
        self._shared.dismissed = True
        self.hass.async_create_task(self._async_save_dismissed(), f"{DOMAIN}_notification_closed")

    async def _async_save_dismissed(self):
        # Not under the lock: a restart may follow at once.
        try:
            with self._shared.work():
                raw = await self.async_load()
                if self._shared.dismissed:  # Nothing new was shown meanwhile.
                    raw["memory"] = notify_model.dump_memory({**notify_model.memory(raw.get("memory")), "dismissed": True})
                    await self._async_save()
        except Exception:  # noqa: BLE001 - the next check saves it
            _LOGGER.warning("Device Health could not save that its notification was closed", exc_info=True)

    @callback
    def async_start(self):
        self._stopped = False
        self._unsubs.append(async_dispatcher_connect(self.hass, SIGNAL, self.schedule))
        self._unsubs.append(async_track_time_interval(self.hass, self._interval, RECHECK))
        self._unsubs.append(async_at_started(self.hass, self.schedule))
        self._unsubs.append(self._listen())
        self.schedule()
        return self.async_stop

    @callback
    def async_stop(self):
        self._stopped = True
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()
        if self._cancel_later:
            self._cancel_later()
            self._cancel_later = None

    @callback
    def _interval(self, _now):
        self.hass.async_create_task(self._run(), f"{DOMAIN}_notifications")

    @callback
    def schedule(self, *_args):
        if self._cancel_later is not None:
            return

        @callback
        def fire(_now):
            self._cancel_later = None
            self.hass.async_create_task(self._run(), f"{DOMAIN}_notifications")

        self._cancel_later = async_call_later(self.hass, DEBOUNCE_SECONDS, fire)

    async def _run(self):
        try:
            await self.async_evaluate()
        except Exception:  # noqa: BLE001 - a notification must never break the totals
            _LOGGER.exception("Device Health notification check failed")

    async def async_evaluate(self, now=None):
        async with self._lock:
            with self._shared.work():
                await self._async_evaluate(now or dt_util.utcnow())

    async def _async_evaluate(self, now):
        shared = self._shared
        raw = await self.async_load()
        if self._stopped or self.hass.is_stopping:
            return  # Unloaded meanwhile; nothing may be shown any more.
        if self.hass.data.get(SHOWN_KEY) and self._existing() is None:
            # Closed while Device Health was not loaded, for example during a reload.
            self.hass.data.pop(SHOWN_KEY)
            shared.dismissed = True
        config = notify_model.settings(raw.get("settings"))
        seen = Observation(self.hass, self.threshold, notify_model.memory(raw.get("memory")))
        record, due, new_items = notify_model.plan(
            seen.record, seen.problems, now, config, seen.readings, seen.sources, settled=now - self._started >= SETTLE,
            registry=seen.registry, silent_since=seen.silent_since, run_started=self._started)
        levels = {seen.renames.get(key, key): level for key, level in self._levels.items()}
        self._levels = {key: level for key, level in {**levels, **seen.levels}.items()
                        if f"low_battery:{key}" in record["notified"]}
        self._show(record, due, seen, config, bool(new_items))
        services = config["notify_services"] if new_items else notify_model.retry_services(record["pending"], due, now)
        if new_items:
            # Remembered before sending, with every phone as not reached yet:
            # a restart in the middle neither repeats nor loses the message.
            for service in services:
                items = record["pending"].get(service, {"items": []})["items"]
                record["pending"][service] = {"items": sorted({*items, *new_items}), "failures": 0, "at": None}
        await self._async_save_memory(raw, record)
        if self._stopped or self.hass.is_stopping:
            return  # The next run sends what is still pending.
        # A phone called by an earlier check, also before a reload, has not answered yet:
        # its result decides, and what is new for it is sent after that. One that
        # answered while the memory was being saved is no longer pending, or waits.
        pending = notify_model.memory((await self.async_load()).get("memory"))["pending"]
        waiting = notify_model.retry_services(pending, due, now)
        services = [service for service in services if service in waiting and service not in shared.sending]
        if not services:
            return
        title, text = notify_model.message(due, seen.names(due), self._levels, self._language())
        for service in services:
            # In the background: a phone that does not answer holds up nothing else,
            # and Home Assistant cancels it when it stops.
            self.hass.async_create_background_task(
                self._async_deliver(service, title, text, now, pending[service]["items"], retry=not new_items),
                f"{DOMAIN}_notify_{service}")

    async def _async_deliver(self, service, title, text, now, items, *, retry):
        """Send to one phone; items are the problems it was missing."""
        self._shared.sending.add(service)
        try:
            result = await self._async_send_phones(title, text, [service], retry=retry)
        except BaseException:
            self._shared.sending.discard(service)
            raise
        # Not in the background: a stop of Home Assistant cancels that at once, and
        # a message that arrived would be sent again after the start.
        self.hass.async_create_task(self._async_remember(service, result, now, items), f"{DOMAIN}_notify_result")

    async def _async_remember(self, service, result, now, items):
        """Save what one phone answered."""
        shared, later = self._shared, []
        try:
            with shared.work():
                # Read again: a check, a reload or new settings may have saved more since.
                raw = await self.async_load()
                record = notify_model.memory(raw.get("memory"))
                waiting = record["pending"].get(service)
                if waiting is None:
                    return  # No longer chosen, or every problem is over.
                record["pending"] = notify_model.after_delivery(record["pending"], [], result, now)
                # Problems found after this message was written are still to be sent.
                later = [item for item in waiting["items"] if item not in items]
                if later and result["delivered"]:
                    record["pending"][service] = {"items": later, "failures": 0, "at": None}
                await self._async_save_memory(raw, record)
        except Exception:  # noqa: BLE001 - the phone stays pending and is tried again
            _LOGGER.warning("Device Health could not save the result of notify.%s", service, exc_info=True)
        finally:
            shared.sending.discard(service)
        if later and not self._stopped:
            self.schedule()

    async def _async_save_memory(self, raw, record):
        # The current value: a user may have closed the notification meanwhile.
        stored = notify_model.dump_memory({**record, "dismissed": self._shared.dismissed})
        if raw.get("memory") is not None or any(stored.values()):
            raw["memory"] = stored
        if raw != (self._shared.saved or {}):  # Also what an earlier save could not write.
            await self._async_save()

    def _language(self):
        return notify_model.language(getattr(self.hass.config, "language", None))

    def _show(self, record, due, seen, config, new):
        """Bring the Home Assistant notification in line with due."""
        existing = self._existing()
        if not due or not config["persistent"]:
            # All clear (also after a restart), or this channel is off.
            if existing is not None:
                self._dismiss()
            # A new problem ends "closed by a user" also when it cannot be shown now.
            self._shared.dismissed = self._shared.dismissed and bool(record["notified"]) and not new
            self._shown = None
            return
        names = seen.names(due)
        gaps = {item for item in due for key in [item.split(":", 1)[1]]
                if names[key] == key or (item.startswith("low_battery:") and key not in self._levels)}
        title, text = notify_model.message(due, names, self._levels, self._language(), markdown=True)
        if new:
            write = True
        elif existing is None:
            # Reported problems that still last, but nothing on screen: gone with a
            # restart or removed by Device Health itself. Phones already know.
            # Closed by a user: stays closed. While Home Assistant is starting,
            # most sensors are still missing: wait.
            write = not self._shared.dismissed and self.hass.state is CoreState.running
            if not write:
                self._shown = None
                return
        elif self._shown is None:
            # First check after a reload: the notification of the previous
            # run may list problems that are fine now (for example after a
            # lower threshold).
            write = (existing.get("title"), existing.get("message")) != (title, text)
        else:
            # Same problems minus the ones that are fine again, or a late sensor
            # that now has its name and level: replace quietly.
            write = self._shown != due or bool(self._gaps - gaps)
        if write:
            self._create(title, text, NOTIFICATION_ID)
        self.hass.data[SHOWN_KEY] = True
        self._shared.dismissed = False
        self._gaps = gaps
        self._shown = due

    def _listen(self):
        from homeassistant.components import persistent_notification

        return persistent_notification.async_register_callback(self.hass, self._notification_changed)

    def _existing(self):
        """Our notification as Home Assistant shows it now, or None."""
        return _notifications(self.hass).get(NOTIFICATION_ID)

    def _create(self, title, text, notification_id):
        from homeassistant.components import persistent_notification

        persistent_notification.async_create(self.hass, text, title=title, notification_id=notification_id)

    def _dismiss(self):
        from homeassistant.components import persistent_notification

        self.hass.data.pop(SHOWN_KEY, None)  # Not closed by a user.
        persistent_notification.async_dismiss(self.hass, NOTIFICATION_ID)

    async def _async_send_phones(self, title, text, services, *, retry=False):
        """Send to the given notify actions at once; a failing or silent phone never holds up the others."""
        outcomes = await asyncio.gather(*(self._async_send_phone(title, text, service, retry) for service in services))
        result = {"delivered": [], "skipped": [], "failed": []}
        for service, outcome in zip(services, outcomes):
            result[outcome].append(f"notify.{service}")
        return result

    async def _async_send_phone(self, title, text, service, retry):
        if not self.hass.services.has_service("notify", service):
            if not retry:  # Checked again quietly until it exists.
                _LOGGER.warning("Device Health: notify.%s is not available, skipped", service)
            return "skipped"
        try:
            async with asyncio.timeout(PHONE_TIMEOUT) as limit:
                await self.hass.services.async_call("notify", service, {"title": title, "message": text}, blocking=True)
        except Exception as err:  # noqa: BLE001 - one phone must not stop the others
            if not limit.expired():
                # The text of the error may quote the message.
                _LOGGER.warning("Device Health could not send the notification to notify.%s: %s", service, type(err).__name__)
                _LOGGER.debug("Error of notify.%s", service, exc_info=True)
            elif not retry:  # One warning; the retries stay quiet.
                _LOGGER.warning("Device Health: notify.%s did not answer within %s seconds", service, PHONE_TIMEOUT)
            return "failed"
        return "delivered"

    async def async_send_test(self):
        config = await self.async_settings()
        text = notify_model.TEXT[self._language()]
        # The test always shows in Home Assistant, even with that channel off.
        self._create(text["test_title"], text["test"], TEST_NOTIFICATION_ID)
        result = await self._async_send_phones(text["test_title"], text["test"], config["notify_services"])
        result["delivered"].insert(0, "persistent_notification")
        return result


def notify_services(hass):
    """Names of the notify.<service> actions an administrator can choose."""
    return sorted(name for name in hass.services.async_services().get("notify", {})
                  if name not in ("send_message", "persistent_notification"))


async def async_setup_notifications(hass, threshold):
    from homeassistant.setup import async_setup_component

    if not await async_setup_component(hass, "persistent_notification", {}):
        _LOGGER.warning("Device Health notifications in Home Assistant are not available")
    return ProblemNotifier(hass, threshold)


@callback
def async_watch_disabled(hass):
    """Take the notification down when an entry that is not running is disabled.

    After a failed reload Home Assistant does not call async_unload_entry.
    """
    from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED, ConfigEntryState

    @callback
    def changed(_change, entry):
        if (entry.domain == DOMAIN and entry.disabled_by and entry.state is ConfigEntryState.NOT_LOADED
                and NOTIFICATION_ID in _notifications(hass)):
            async_withdraw(hass)

    async_dispatcher_connect(hass, SIGNAL_CONFIG_ENTRY_CHANGED, changed)


def _notifications(hass):
    """All notifications as Home Assistant shows them now."""
    from homeassistant.components import persistent_notification

    try:
        return persistent_notification._async_get_or_create_notifications(hass)
    except Exception:  # noqa: BLE001 - internal helper; without it nothing is replaced
        return {}


@callback
def async_withdraw(hass):
    """The integration was removed: take its notification down, keep what was reported."""
    ProblemNotifier(hass, 0).async_withdraw()
