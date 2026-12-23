"""Device Health lifecycle."""
import logging

import voluptuous as vol

from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.core import DOMAIN as HOMEASSISTANT_DOMAIN, SupportsResponse, callback
from homeassistant.exceptions import ServiceValidationError, Unauthorized, UnknownUser
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers import config_validation as cv
from homeassistant.util import dt as dt_util
from .const import AGGREGATE_KEYS, DAMAGED_ACCESS_ISSUE, DOMAIN, SERVICE_REFRESH, SIGNAL, battery_threshold, global_aggregates
from .model import may_affect
from . import frontend, native, notifications, recovery, websocket_api

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
PLATFORMS = ["sensor", "binary_sensor", "button"]
_LOGGER = logging.getLogger(__name__)
# Repair of 5.3-5.4.1. The card source is now settled automatically, so the
# issue is removed on start-up after an update instead of staying in Repairs.
_RETIRED_ISSUES = ("legacy_card_resource",)
RECOVERY_KEY = f"{DOMAIN}.recovery"


def _access_store(hass, entry):
    return Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.access", private=True, atomic_writes=True)


def _recovery_store(hass):
    return Store(hass, 1, RECOVERY_KEY, private=True, atomic_writes=True)


def _delete_retired_issues(hass):
    for issue_id in _RETIRED_ISSUES:
        ir.async_delete_issue(hass, DOMAIN, issue_id)


async def async_setup(hass, config):
    _delete_retired_issues(hass)
    hass.data.setdefault(DOMAIN, {})
    websocket_api.register(hass)
    notifications.async_watch_disabled(hass)

    async def refresh(call):
        """Recompute the aggregates; administrators and automations only.

        The response holds counts only, never device names or IDs. Entities are
        updated only while the device totals are published.
        """
        # Same check as HA's admin services; HA 2025.2 admin services cannot return a response.
        if call.context.user_id:
            user = await hass.auth.async_get_user(call.context.user_id)
            if user is None:
                raise UnknownUser(context=call.context)
            if not user.is_admin:
                raise Unauthorized(context=call.context)
        entry = next((item for item in hass.config_entries.async_entries(DOMAIN)
                      if item.state is ConfigEntryState.LOADED and item.entry_id in hass.data[DOMAIN]), None)
        if entry is None:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")
        runtime = hass.data[DOMAIN][entry.entry_id].get("runtime")
        threshold = battery_threshold(entry)
        values = runtime.async_refresh() if runtime else native.compute(hass, threshold)
        offline, low_battery, problem_devices, problem = values
        return {
            "offline": offline, "low_battery": low_battery, "problem_devices": problem_devices,
            "problem": problem, "battery_threshold": threshold, "published": runtime is not None,
            "refreshed_at": (runtime.last_refresh if runtime else dt_util.utcnow()).isoformat(),
        }

    hass.services.async_register(DOMAIN, SERVICE_REFRESH, refresh, schema=vol.Schema({}),
                                 supports_response=SupportsResponse.OPTIONAL)
    return True

async def async_setup_entry(hass, entry):
    store = _access_store(hass, entry)
    before = _registered_ids(hass, entry)
    # Listeners and timers of this attempt. Home Assistant 2025.2 does not run
    # async_on_unload after a failed setup, so they are handed over on success.
    stops = []
    try:
        await frontend.async_register_static(hass)
        # One card source, settled now and after every resource change: the newer of
        # the integration's copy and a Dashboard (HACS plugin) download serves it.
        await frontend.async_register_card(hass)
        # Settings kept when Device Health was removed come back with the new entry.
        await recovery.async_restore(store, _recovery_store(hass))
        hass.data[DOMAIN][entry.entry_id] = {"store": store, "recovery": _recovery_store(hass)}
        await _async_check_access(hass, hass.data[DOMAIN][entry.entry_id])
        await _async_start_entry(hass, entry, stops)
    except BaseException:
        await _async_discard_failed_setup(hass, entry, before, stops)
        raise
    for stop in stops:
        entry.async_on_unload(stop)
    async_dispatcher_send(hass, websocket_api.ACCESS_SIGNAL)
    return True


async def _async_check_access(hass, data):
    """Copy settings saved before 5.4.4; tell an administrator about damaged ones."""
    damaged = False
    try:
        policy = await websocket_api.read_policy(data)
        if await data["store"].async_load() is not None:
            await recovery.async_copy(policy, data["recovery"])
    except ValueError:
        damaged = True
        _LOGGER.error("The Device Health access settings are damaged; access stays closed until an administrator "
                      "saves them again under Feature access in the card")
    except Exception:  # noqa: BLE001 - access stays closed while they cannot be read
        _LOGGER.warning("Device Health could not read or copy its access settings", exc_info=True)
        return
    # A file damaged just now already has an issue of Home Assistant itself; an ignored one is not seen.
    reported = f"storage_corruption_{data['store'].key}_"
    if damaged and not any(domain == HOMEASSISTANT_DOMAIN and issue_id.startswith(reported) and not issue.dismissed_version
                           for (domain, issue_id), issue in ir.async_get(hass).issues.items()):
        ir.async_create_issue(hass, DOMAIN, DAMAGED_ACCESS_ISSUE, is_fixable=False, severity=ir.IssueSeverity.ERROR,
                              translation_key=DAMAGED_ACCESS_ISSUE)
    else:
        ir.async_delete_issue(hass, DOMAIN, DAMAGED_ACCESS_ISSUE)


def _registered_ids(hass, entry):
    """(entity registry IDs, device registry IDs) the entry has now."""
    return (
        {item.entity_id for item in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)},
        {item.id for item in dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id)},
    )


async def _async_discard_failed_setup(hass, entry, before, stops):
    """Undo what a failed setup attempt created; what existed before stays.

    Stored settings and notification memory are never touched. Each step is
    separate, so one failure does not hide the setup error.
    """
    for stop in reversed(stops):
        stop()
    for platform in PLATFORMS:
        try:
            await hass.config_entries.async_unload_platforms(entry, [platform])
        except ValueError:
            pass  # This platform was never set up.
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Device Health could not unload %s after a failed setup", platform, exc_info=True)
    try:
        await frontend.async_discard_created_card(hass)
        await frontend.async_remove_ownership_if_empty(hass)
    except Exception:  # noqa: BLE001
        _LOGGER.warning("Device Health could not remove the card resource of a failed setup", exc_info=True)
    entities, devices = before
    new_entities, new_devices = _registered_ids(hass, entry)
    for entity_id in new_entities - entities:
        er.async_get(hass).async_remove(entity_id)
    for device_id in new_devices - devices:
        dr.async_get(hass).async_update_device(device_id, remove_config_entry_id=entry.entry_id)
    hass.data[DOMAIN].pop(entry.entry_id, None)
    async_dispatcher_send(hass, websocket_api.ACCESS_SIGNAL)


async def _async_start_entry(hass, entry, stops):
    """Everything setup starts once the entry has its data."""
    @callback
    def changed(event):
        if event.event_type == EVENT_STATE_CHANGED:
            entity_id = event.data.get("entity_id", "")
            # Most state changes (power, temperature, ...) cannot change the
            # aggregates; skip them instead of reclassifying every entity.
            if not (may_affect(entity_id, event.data.get("old_state"))
                    or may_affect(entity_id, event.data.get("new_state"))):
                return
            registry_entry = er.async_get(hass).async_get(entity_id)
            if registry_entry and registry_entry.config_entry_id == entry.entry_id:
                return
        async_dispatcher_send(hass, SIGNAL)
    for event in (EVENT_STATE_CHANGED, dr.EVENT_DEVICE_REGISTRY_UPDATED, er.EVENT_ENTITY_REGISTRY_UPDATED):
        stops.append(hass.bus.async_listen(event, changed))
    stops.append(entry.add_update_listener(_async_options_updated))
    hass.data[DOMAIN][entry.entry_id]["platforms_loaded"] = global_aggregates(entry)
    if hass.data[DOMAIN][entry.entry_id]["platforms_loaded"]:
        runtime = native.AggregateRuntime(hass, entry)
        hass.data[DOMAIN][entry.entry_id]["runtime"] = runtime
        stops.append(runtime.async_start())
        await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    else:
        # Clear any current states left by an older release; retain registry IDs
        # and Recorder history so a later opt-in uses the same unique IDs.
        for entity in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id):
            if entity.platform == DOMAIN and entity.unique_id in {
                f"{entry.entry_id}_{key}" for key in AGGREGATE_KEYS
            }:
                hass.states.async_remove(entity.entity_id)
    # Device problem notifications run with or without the published totals.
    notifier = await notifications.async_setup_notifications(hass, battery_threshold(entry))
    hass.data[DOMAIN][entry.entry_id]["notifier"] = notifier
    stops.append(notifier.async_start())

async def _async_options_updated(hass, entry):
    await hass.config_entries.async_reload(entry.entry_id)

async def async_unload_entry(hass, entry):
    if hass.data[DOMAIN].get(entry.entry_id, {}).get("platforms_loaded") and not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    try:
        # Disabled: hand the card back to the Dashboard download (if any), as on removal.
        await frontend.async_unregister_card(hass, hand_back=entry.disabled_by is not None)
    except Exception:
        _LOGGER.warning("Device Health resource cleanup deferred until the next setup", exc_info=True)
    data = hass.data[DOMAIN].get(entry.entry_id)
    if entry.disabled_by is not None and data and data.get("notifier"):
        # Disabled: nobody would update or remove the notification. A reload keeps it.
        data["notifier"].async_withdraw()
    if data and 'lock' in data:
        async with data['lock']:
            hass.data[DOMAIN].pop(entry.entry_id, None)
    else:
        hass.data[DOMAIN].pop(entry.entry_id, None)
    async_dispatcher_send(hass, websocket_api.ACCESS_SIGNAL)
    return True

async def async_remove_entry(hass, entry):
    _delete_retired_issues(hass)
    ir.async_delete_issue(hass, DOMAIN, DAMAGED_ACCESS_ISSUE)
    try:
        # With the Dashboard download on disk its resource takes over in place;
        # otherwise the integration's resource goes, since its path is gone after a restart.
        await frontend.async_remove_card_resources(hass)
    except Exception:
        _LOGGER.warning("Device Health resource could not be handed back", exc_info=True)
    try:
        await frontend.async_remove_ownership_if_empty(hass)
    except Exception:  # noqa: BLE001 - the steps below must still run
        _LOGGER.warning("Device Health resource record could not be deleted", exc_info=True)
    notifications.async_withdraw(hass)
    # Keep the administrator's settings as a recovery source: adding Device
    # Health again restores feature access; notification settings and what was
    # already reported stay in their own Store.
    try:
        await recovery.async_keep(_access_store(hass, entry), _recovery_store(hass))
    except Exception:  # noqa: BLE001 - removal must not fail on a storage error
        _LOGGER.warning("Device Health could not keep its access settings for recovery", exc_info=True)
    # The entry leaves Home Assistant's list right after this returns; cards then
    # learn that the integration is absent, not only unloaded.
    hass.loop.call_soon(async_dispatcher_send, hass, websocket_api.ACCESS_SIGNAL)
