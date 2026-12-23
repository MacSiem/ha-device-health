DOMAIN = "ha_device_health"
# In Repairs while the saved access settings are damaged.
DAMAGED_ACCESS_ISSUE = "damaged_access_settings"
SIGNAL = f"{DOMAIN}_updated"
SIGNAL_VALUES = f"{DOMAIN}_values"
CONF_GLOBAL_AGGREGATES = "global_aggregates"
CONF_BATTERY_THRESHOLD = "battery_threshold"
# Published by default since 5.4; before 5.4 they were opt-in.
DEFAULT_GLOBAL_AGGREGATES = True
DEFAULT_BATTERY_THRESHOLD = 20
SERVICE_REFRESH = "refresh"
# Keys of the entities published with global aggregates. unique_id is
# "{entry_id}_{key}" and entity_id "{platform}.device_health_{key}".
AGGREGATE_KEYS = ("offline", "low_battery", "problem", "problem_devices", "last_refresh", "refresh")


def battery_threshold(entry):
    """Battery level (percent) at or below which a battery counts as low."""
    value = entry.options.get(CONF_BATTERY_THRESHOLD, DEFAULT_BATTERY_THRESHOLD)
    return value if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 100 else DEFAULT_BATTERY_THRESHOLD


def global_aggregates(entry):
    """Whether the device totals are published as entities.

    A stored choice is kept as it is. An entry that never stored the option
    (created by 5.3 and never saved in the options) uses the current default.
    """
    if CONF_GLOBAL_AGGREGATES not in entry.options:
        return DEFAULT_GLOBAL_AGGREGATES
    return entry.options[CONF_GLOBAL_AGGREGATES] is True
