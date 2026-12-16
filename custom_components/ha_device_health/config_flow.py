"""Device Health configuration and privacy options."""
import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, OptionsFlow
from homeassistant.helpers.selector import NumberSelector, NumberSelectorConfig, NumberSelectorMode
from .const import CONF_BATTERY_THRESHOLD, CONF_GLOBAL_AGGREGATES, DEFAULT_GLOBAL_AGGREGATES, DOMAIN, battery_threshold, global_aggregates


class DeviceHealthFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()
        # New installs store the choice, so a later default never changes it.
        return self.async_create_entry(title="Device Health", data={},
                                       options={CONF_GLOBAL_AGGREGATES: DEFAULT_GLOBAL_AGGREGATES})

    @staticmethod
    def async_get_options_flow(config_entry):
        return DeviceHealthOptionsFlow(config_entry)


class DeviceHealthOptionsFlow(OptionsFlow):
    def __init__(self, config_entry):
        # Use a separate attribute: newer HA exposes a read-only config_entry.
        self._options_entry = config_entry

    async def async_step_init(self, user_input=None):
        # HA's options-flow HTTP endpoints require an authenticated admin on
        # both initiation and submission. HA does not pass an actor in context.
        if user_input is not None:
            return self.async_create_entry(title="", data={
                **self._options_entry.options,
                CONF_GLOBAL_AGGREGATES: user_input[CONF_GLOBAL_AGGREGATES],
                # The number selector returns a float; the option is stored as an int.
                CONF_BATTERY_THRESHOLD: int(round(user_input.get(CONF_BATTERY_THRESHOLD, battery_threshold(self._options_entry)))),
            })
        return self.async_show_form(
            step_id="init",
            data_schema=vol.Schema({
                vol.Required(
                    CONF_GLOBAL_AGGREGATES,
                    default=global_aggregates(self._options_entry),
                ): bool,
                # Low battery: level at or below this percentage (20 before 5.4).
                # A box shows the value; a bare range would render a slider without it.
                # A stored 0 (allowed before) is shown as the lowest value, 1.
                vol.Required(
                    CONF_BATTERY_THRESHOLD,
                    default=max(1, battery_threshold(self._options_entry)),
                ): NumberSelector(NumberSelectorConfig(
                    min=1, max=100, step=1, unit_of_measurement="%", mode=NumberSelectorMode.BOX,
                )),
            }),
        )
