"""Native aggregate entities, updated on state and registry changes."""
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity import DeviceInfo
from .const import DOMAIN, SIGNAL
from .frontend import VERSION
from .model import classify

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

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL, self.async_write_ha_state))

    def values(self):
        registry = dr.async_get(self.hass)
        # Older HA iterates device IDs; newer HA iterates device entries.
        devices = (registry.async_get(item) if isinstance(item, str) else item
                   for item in registry.devices)
        return classify(
            {item.id: item for item in devices if item is not None},
            {item.entity_id: item for item in er.async_get(self.hass).entities.values()},
            {state.entity_id: state for state in self.hass.states.async_all()},
        )
