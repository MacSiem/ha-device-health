"""Device Health lifecycle."""
import logging

import voluptuous as vol

from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.core import SupportsResponse, callback
from homeassistant.exceptions import ServiceValidationError, Unauthorized, UnknownUser
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers import config_validation as cv
from homeassistant.util import dt as dt_util
from .const import AGGREGATE_KEYS, DOMAIN, SERVICE_REFRESH, SIGNAL, battery_threshold, global_aggregates
from .model import may_affect
from . import frontend, native, websocket_api

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
PLATFORMS = ["sensor", "binary_sensor", "button"]
_LOGGER = logging.getLogger(__name__)

async def async_setup(hass, config):
    hass.data.setdefault(DOMAIN, {})
    websocket_api.register(hass)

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
    await frontend.async_register_static(hass)
    result = await frontend.async_register_card(hass)
    if result == "migration_required":
        ir.async_create_issue(
            hass, DOMAIN, "legacy_card_resource", is_fixable=True,
            severity=ir.IssueSeverity.WARNING, translation_key="legacy_card_resource",
        )
    elif result != "manual_required":
        ir.async_delete_issue(hass, DOMAIN, "legacy_card_resource")
    store = Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.access", private=True, atomic_writes=True)
    hass.data[DOMAIN][entry.entry_id] = {"store": store}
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
        entry.async_on_unload(hass.bus.async_listen(event, changed))
    entry.async_on_unload(entry.add_update_listener(_async_options_updated))
    hass.data[DOMAIN][entry.entry_id]["platforms_loaded"] = global_aggregates(entry)
    if hass.data[DOMAIN][entry.entry_id]["platforms_loaded"]:
        runtime = native.AggregateRuntime(hass, entry)
        hass.data[DOMAIN][entry.entry_id]["runtime"] = runtime
        entry.async_on_unload(runtime.async_start())
        await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    else:
        # Clear any current states left by an older release; retain registry IDs
        # and Recorder history so a later opt-in uses the same unique IDs.
        for entity in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id):
            if entity.platform == DOMAIN and entity.unique_id in {
                f"{entry.entry_id}_{key}" for key in AGGREGATE_KEYS
            }:
                hass.states.async_remove(entity.entity_id)
    async_dispatcher_send(hass, websocket_api.ACCESS_SIGNAL)
    return True

async def _async_options_updated(hass, entry):
    await hass.config_entries.async_reload(entry.entry_id)

async def async_unload_entry(hass, entry):
    if hass.data[DOMAIN].get(entry.entry_id, {}).get("platforms_loaded") and not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    try:
        await frontend.async_unregister_card(hass)
    except Exception:
        _LOGGER.warning("Device Health resource cleanup deferred until the next setup", exc_info=True)
    data = hass.data[DOMAIN].get(entry.entry_id)
    if data and 'lock' in data:
        async with data['lock']:
            hass.data[DOMAIN].pop(entry.entry_id, None)
    else:
        hass.data[DOMAIN].pop(entry.entry_id, None)
    async_dispatcher_send(hass, websocket_api.ACCESS_SIGNAL)
    return True

async def async_remove_entry(hass, entry):
    ir.async_delete_issue(hass, DOMAIN, "legacy_card_resource")
    try:
        await frontend.async_remove_card_resources(hass)
    except Exception:
        _LOGGER.warning("Device Health resource could not be removed with the integration", exc_info=True)
    await frontend.async_remove_ownership_if_empty(hass)
    await Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.access", private=True, atomic_writes=True).async_remove()
