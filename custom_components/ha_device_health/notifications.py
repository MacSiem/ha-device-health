"""Device problem notifications out of the box (5.4.3).

Without a blueprint or YAML, Device Health shows one Home Assistant
notification that lists the devices needing attention. It is replaced, never
duplicated, when the list changes and removed when every device is fine.
Optionally the same summary goes to phones (notify.<service>) chosen by an
administrator. What was already reported is kept in the Store, so a restart
does not report the same problems again. After a reload the notification
still shown is updated (or removed) when the list differs.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import timedelta

from homeassistant.core import callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import notify_model
from .const import DOMAIN, SIGNAL
from .model import details

_LOGGER = logging.getLogger(__name__)

STORE_KEY = f"{DOMAIN}.notifications"
NOTIFICATION_ID = f"{DOMAIN}_problems"
TEST_NOTIFICATION_ID = f"{DOMAIN}_notification_test"
# Changes are collected for this long, so a burst of state changes is one check.
DEBOUNCE_SECONDS = 30
# Offline devices become due without a state change, so check on a timer too.
RECHECK = timedelta(minutes=5)


def notification_store(hass):
    """Kept when the integration is removed, so a re-added entry keeps the settings."""
    return Store(hass, 1, STORE_KEY, private=True, atomic_writes=True)


def _device_name(device):
    return getattr(device, "name_by_user", None) or getattr(device, "name", None) or getattr(device, "id", "")


@callback
def current_problems(hass, threshold):
    """(problems, names, levels) from the same facts as the published totals."""
    registry = dr.async_get(hass)
    devices = {}
    for item in registry.devices:
        device = registry.async_get(item) if isinstance(item, str) else item
        if device is not None:
            devices[device.id] = device
    states = {state.entity_id: state for state in hass.states.async_all()}
    entries = {item.entity_id: item for item in er.async_get(hass).entities.values()}
    _, offline, batteries = details(devices, entries, states, threshold)
    problems, names, levels = {}, {}, {}
    for device_id, changed in offline.items():
        problems[f"offline:{device_id}"] = changed
        names[device_id] = _device_name(devices[device_id])
    for key, level in batteries.items():
        if level > threshold:
            continue
        problems[f"low_battery:{key}"] = None
        levels[key] = level
        if key in devices:
            names[key] = _device_name(devices[key])
        else:
            state = states.get(key)
            names[key] = (state.attributes.get("friendly_name") if state else None) or key
    return problems, names, levels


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

    async def async_load(self):
        raw = await self.store.async_load()
        return raw if isinstance(raw, dict) else {}

    async def async_settings(self):
        return notify_model.settings((await self.async_load()).get("settings"))

    async def async_save_settings(self, value):
        config = notify_model.validate(value)
        async with self._lock:
            raw = await self.async_load()
            raw["settings"] = config
            await self.store.async_save(raw)
        self.schedule()
        return config

    @callback
    def async_start(self):
        self._unsubs.append(async_dispatcher_connect(self.hass, SIGNAL, self.schedule))
        self._unsubs.append(async_track_time_interval(self.hass, self._interval, RECHECK))
        self.schedule()
        return self.async_stop

    @callback
    def async_stop(self):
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
            now = now or dt_util.utcnow()
            raw = await self.async_load()
            config = notify_model.settings(raw.get("settings"))
            before = notify_model.memory(raw.get("memory"))
            problems, names, levels = current_problems(self.hass, self.threshold)
            record, due, new_items = notify_model.plan(before, problems, now, config)
            stored = notify_model.dump_memory(record)
            empty = not (stored["since"] or stored["cleared"] or stored["notified"])
            if stored != raw.get("memory") and not (empty and raw.get("memory") is None):
                raw["memory"] = stored
                await self.store.async_save(raw)
            lang = notify_model.language(getattr(self.hass.config, "language", None))
            if not due:
                # All clear (also after a restart): remove the notification.
                self._dismiss()
                self._shown = None
                return None
            title, text = notify_model.message(due, names, levels, lang)
            if new_items:
                delivered = await self._deliver(title, text, config, NOTIFICATION_ID)
                self._shown = due if config["persistent"] else None
                return delivered
            existing = self._existing() if config["persistent"] else None
            if existing is None:
                # Not shown (turned off, dismissed, or gone with a restart of
                # Home Assistant): nothing is shown again for old problems.
                self._shown = None
                return None
            if self._shown is None:
                # First check after a reload: the notification of the previous
                # run may list problems that are fine now (for example after a
                # lower threshold).
                changed = (existing.get("title"), existing.get("message")) != (title, text)
            else:
                changed = self._shown != due
            if changed:
                # Same problems minus the ones that are fine again: replace quietly.
                self._create(title, text, NOTIFICATION_ID)
            self._shown = due
            return None

    def _existing(self):
        """Our notification as Home Assistant shows it now, or None."""
        from homeassistant.components import persistent_notification

        try:
            notifications = persistent_notification._async_get_or_create_notifications(self.hass)
        except Exception:  # noqa: BLE001 - internal helper; without it nothing is replaced
            return None
        return notifications.get(NOTIFICATION_ID)

    def _create(self, title, text, notification_id):
        from homeassistant.components import persistent_notification

        persistent_notification.async_create(self.hass, text, title=title, notification_id=notification_id)

    def _dismiss(self):
        from homeassistant.components import persistent_notification

        persistent_notification.async_dismiss(self.hass, NOTIFICATION_ID)

    async def _deliver(self, title, text, config, notification_id):
        """Send to every chosen channel; one failing phone never stops the others."""
        result = {"delivered": [], "skipped": [], "failed": []}
        if config.get("persistent"):
            self._create(title, text, notification_id)
            result["delivered"].append("persistent_notification")
        for service in config.get("notify_services") or []:
            if not self.hass.services.has_service("notify", service):
                _LOGGER.warning("Device Health: notify.%s is not available, skipped", service)
                result["skipped"].append(f"notify.{service}")
                continue
            try:
                await self.hass.services.async_call("notify", service, {"title": title, "message": text}, blocking=True)
                result["delivered"].append(f"notify.{service}")
            except Exception as err:  # noqa: BLE001 - one phone must not stop the others
                _LOGGER.warning("Device Health could not send the notification to notify.%s: %s", service, err)
                result["failed"].append(f"notify.{service}")
        return result

    async def async_send_test(self):
        config = await self.async_settings()
        lang = notify_model.language(getattr(self.hass.config, "language", None))
        text = notify_model.TEXT[lang]
        # The test always shows in Home Assistant, even with that channel off.
        return await self._deliver(text["test_title"], text["test"], {**config, "persistent": True}, TEST_NOTIFICATION_ID)


def notify_services(hass):
    """Names of the notify.<service> actions an administrator can choose."""
    return sorted(name for name in hass.services.async_services().get("notify", {})
                  if name not in ("send_message", "persistent_notification"))


async def async_setup_notifications(hass, threshold):
    from homeassistant.setup import async_setup_component

    if not await async_setup_component(hass, "persistent_notification", {}):
        _LOGGER.warning("Device Health notifications in Home Assistant are not available")
    return ProblemNotifier(hass, threshold)
