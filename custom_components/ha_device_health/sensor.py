from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.const import EntityCategory
from .native import Aggregate, Explained


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([
        Count(hass, entry, 'offline', 0), Count(hass, entry, 'low_battery', 1),
        Count(hass, entry, 'problem_devices', 2), LastRefresh(hass, entry, 'last_refresh'),
    ])


class Count(Explained, SensorEntity):
    _platform_domain = 'sensor'
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, hass, entry, key, index):
        super().__init__(hass, entry, key)
        self.index = index

    @property
    def native_value(self):
        return self.values()[self.index]


class LastRefresh(Aggregate, SensorEntity):
    """Time of the last full refresh: setup, the refresh service or the button."""
    _platform_domain = 'sensor'
    _attr_device_class = SensorDeviceClass.TIMESTAMP
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        return self.runtime.last_refresh
