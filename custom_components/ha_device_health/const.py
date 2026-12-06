DOMAIN = "ha_device_health"
SIGNAL = f"{DOMAIN}_updated"
SIGNAL_VALUES = f"{DOMAIN}_values"
CONF_GLOBAL_AGGREGATES = "global_aggregates"
CONF_BATTERY_THRESHOLD = "battery_threshold"
DEFAULT_BATTERY_THRESHOLD = 20
SERVICE_REFRESH = "refresh"
# Keys of the entities published with global aggregates. unique_id is
# "{entry_id}_{key}" and entity_id "{platform}.device_health_{key}".
AGGREGATE_KEYS = ("offline", "low_battery", "problem", "problem_devices", "last_refresh", "refresh")


def battery_threshold(entry):
    """Battery level (percent) at or below which a battery counts as low."""
    value = entry.options.get(CONF_BATTERY_THRESHOLD, DEFAULT_BATTERY_THRESHOLD)
    return value if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 100 else DEFAULT_BATTERY_THRESHOLD
