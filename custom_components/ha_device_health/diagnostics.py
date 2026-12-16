"""Diagnostics for Device Health: version, option flags and counts only.

No device or entity names, IDs, areas, addresses or user IDs leave Home
Assistant through this file.
"""
from .const import DOMAIN, battery_threshold, global_aggregates
from .frontend import VERSION


async def async_get_config_entry_diagnostics(hass, entry):
    data = hass.data.get(DOMAIN, {}).get(entry.entry_id, {})
    runtime = data.get("runtime")
    policy = None
    store = data.get("store")
    if store is not None:
        try:
            stored = await store.async_load()
        except Exception:  # noqa: BLE001 - diagnostics must not fail on a damaged store
            stored = None
        if isinstance(stored, dict):
            features = (stored.get("policy") or {}).get("features") or {}
            policy = {"revision": stored.get("revision"), "customized_rules": sum(
                1 for rules in features.values() if isinstance(rules, dict) for _ in rules)}
    notifications = None
    notifier = data.get("notifier")
    if notifier is not None:
        try:
            config = await notifier.async_settings()
            notifications = {"events": config["events"], "persistent": config["persistent"],
                             "notify_services": len(config["notify_services"])}
        except Exception:  # noqa: BLE001 - diagnostics must not fail on a damaged store
            notifications = None
    values = runtime.values if runtime else (None, None, None, None)
    return {
        "version": VERSION,
        "options": {
            "global_aggregates": global_aggregates(entry),
            "battery_threshold": battery_threshold(entry),
        },
        "aggregates": None if runtime is None else {
            "offline": values[0], "low_battery": values[1], "problem_devices": values[2], "problem": values[3],
            "last_refresh": runtime.last_refresh.isoformat() if runtime.last_refresh else None,
        },
        "feature_access": policy,
        "notifications": notifications,
    }
