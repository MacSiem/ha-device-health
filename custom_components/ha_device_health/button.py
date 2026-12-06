from homeassistant.components.button import ButtonEntity
from .const import DOMAIN, SERVICE_REFRESH
from .native import Aggregate


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([Refresh(hass, entry, 'refresh')])


class Refresh(Aggregate, ButtonEntity):
    """Calls the administrator-only refresh service in the presser's context."""
    _platform_domain = 'button'

    async def async_press(self):
        await self.hass.services.async_call(DOMAIN, SERVICE_REFRESH, {}, blocking=True, context=self._context)
