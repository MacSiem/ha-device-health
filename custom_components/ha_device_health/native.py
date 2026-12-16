"""Native aggregate entities, computed once per relevant state or registry change."""
from homeassistant.core import callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.entity import DeviceInfo
from homeassistant.util import dt as dt_util
from .const import DOMAIN, SIGNAL, SIGNAL_VALUES, battery_threshold
from .frontend import VERSION
from .model import evaluate, unknown_reason


@callback
def compute(hass, threshold):
    """Return (offline, low_battery, problem_devices, problem) for all devices."""
    registry = dr.async_get(hass)
    # Older HA iterates device IDs; newer HA iterates device entries.
    devices = (registry.async_get(item) if isinstance(item, str) else item
               for item in registry.devices)
    return evaluate(
        {item.id: item for item in devices if item is not None},
        {item.entity_id: item for item in er.async_get(hass).entities.values()},
        {state.entity_id: state for state in hass.states.async_all()},
        threshold,
    )


class AggregateRuntime:
    """Shared values of the published aggregates; one computation per change."""

    def __init__(self, hass, entry):
        self.hass = hass
        self.threshold = battery_threshold(entry)
        self.values = (None, None, None, None)
        self.last_refresh = None

    @callback
    def async_start(self):
        self.async_refresh()
        return async_dispatcher_connect(self.hass, SIGNAL, self._async_changed)

    @callback
    def _async_changed(self):
        self.values = compute(self.hass, self.threshold)
        async_dispatcher_send(self.hass, SIGNAL_VALUES)

    @callback
    def async_refresh(self):
        """Full refresh: recompute, record the time and update every entity."""
        self.values = compute(self.hass, self.threshold)
        self.last_refresh = dt_util.utcnow()
        async_dispatcher_send(self.hass, SIGNAL_VALUES)
        return self.values


class Aggregate:
    _attr_has_entity_name = True
    _attr_should_poll = False
    _platform_domain = ""

    def __init__(self, hass, entry, key):
        self.hass = hass
        self._entry = entry
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_translation_key = key
        # Same entity IDs in every language; names are still translated.
        self.entity_id = f"{self._platform_domain}.device_health_{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)}, name="Device Health", manufacturer="MacSiem",
            model="Device Health", sw_version=VERSION, entry_type=dr.DeviceEntryType.SERVICE,
        )

    @property
    def runtime(self):
        return self.hass.data[DOMAIN][self._entry.entry_id]["runtime"]

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_VALUES, self.async_write_ha_state))

    def values(self):
        return self.runtime.values


class Explained(Aggregate):
    """A total that says why it is unknown (5.4.3), as a translated attribute."""
    _unrecorded_attributes = frozenset({"unknown_reason"})

    @property
    def extra_state_attributes(self):
        reason = unknown_reason(self.values(), self._attr_translation_key)
        return {"unknown_reason": reason} if reason else None
