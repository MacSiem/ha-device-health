"""Device problem notifications: pure settings and decisions, no Home Assistant (5.4.3).

A problem is what the published totals already count: a device whose every
connection sensor reports it disconnected (offline) and a battery at or below
the integration's low battery threshold. An offline device is reported once it
has been offline for OFFLINE_AFTER, the default offline alert time of the card,
so a short drop is never reported. A problem that clears is forgotten only
after it stays clear for CLEAR_AFTER, so a device that flaps is reported once.
"""
import re
from datetime import timedelta

EVENTS = ("offline", "low_battery")
DEFAULT_SETTINGS = {"events": {"offline": True, "low_battery": True}, "persistent": True, "notify_services": []}
OFFLINE_AFTER = timedelta(minutes=60)
CLEAR_AFTER = timedelta(minutes=60)
# A longer list is cut: the notification always stays one summary.
MAX_LISTED = 10
MAX_SERVICES = 20
_SERVICE = re.compile(r"[a-z0-9_]{1,128}")


def settings(stored):
    """Effective settings: out of the box one HA notification for offline and low battery."""
    stored = stored if isinstance(stored, dict) else {}
    events = dict(DEFAULT_SETTINGS["events"])
    if isinstance(stored.get("events"), dict):
        events.update({key: value for key, value in stored["events"].items() if key in events and isinstance(value, bool)})
    persistent = stored.get("persistent")
    services = stored.get("notify_services")
    return {
        "events": events,
        "persistent": persistent if isinstance(persistent, bool) else True,
        "notify_services": sorted({item for item in services if isinstance(item, str) and _SERVICE.fullmatch(item)})
        if isinstance(services, list) else [],
    }


def validate(value):
    """Return complete settings from an administrator's input, or raise ValueError."""
    if not isinstance(value, dict) or set(value) - {"events", "persistent", "notify_services"}:
        raise ValueError("unknown_settings")
    events = value.get("events", {})
    if not isinstance(events, dict) or set(events) - set(EVENTS) or any(not isinstance(item, bool) for item in events.values()):
        raise ValueError("invalid_events")
    if "persistent" in value and not isinstance(value["persistent"], bool):
        raise ValueError("invalid_persistent")
    services = value.get("notify_services", [])
    if (not isinstance(services, list) or len(services) > MAX_SERVICES
            or any(not isinstance(item, str) or not _SERVICE.fullmatch(item) for item in services)):
        raise ValueError("invalid_notify_services")
    return settings({**value, "notify_services": services})


def _time(value):
    from datetime import datetime
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


def memory(stored):
    """Remembered problems; a damaged record is read as empty, never raises."""
    stored = stored if isinstance(stored, dict) else {}

    def times(key):
        raw = stored.get(key)
        result = {}
        if isinstance(raw, dict):
            for item, value in raw.items():
                when = _time(value)
                if isinstance(item, str) and when is not None:
                    result[item] = when
        return result

    notified = stored.get("notified")
    return {
        "since": times("since"),
        "cleared": times("cleared"),
        "notified": sorted({item for item in notified if isinstance(item, str)}) if isinstance(notified, list) else [],
    }


def dump_memory(record):
    return {
        "since": {key: value.isoformat() for key, value in sorted(record["since"].items())},
        "cleared": {key: value.isoformat() for key, value in sorted(record["cleared"].items())},
        "notified": sorted(record["notified"]),
    }


def plan(record, problems, now, config):
    """Decide what to do for the current problems.

    problems maps an item ("offline:<device>" or "low_battery:<device>") to
    the time it started, if known. Returns (new_record, due, new_items):
    due are the items to show now (sorted), new_items the ones never reported
    in this run of problems; only new items send a notification.
    """
    since = {}
    for item, started in problems.items():
        known = record["since"].get(item)
        candidates = [value for value in (known, started, now) if value is not None]
        since[item] = min(candidates)
    due = set()
    for item, started in since.items():
        kind = item.split(":", 1)[0]
        if not config["events"].get(kind):
            continue
        if kind == "offline" and now - started < OFFLINE_AFTER:
            continue
        due.add(item)
    notified = set(record["notified"])
    cleared = {}
    for item in notified - due:
        when = record["cleared"].get(item, now)
        if now - when >= CLEAR_AFTER:
            continue
        cleared[item] = when
    notified = {item for item in notified if item in due or item in cleared}
    new_items = sorted(due - notified)
    notified |= due
    return {"since": since, "cleared": cleared, "notified": sorted(notified)}, sorted(due), new_items


TEXT = {
    "en": {
        "title": "Device Health: devices need attention ({count})",
        "offline": "{name}: offline",
        "low_battery": "{name}: low battery ({level})",
        "low_battery_unknown": "{name}: low battery",
        "more": "…and {count} more.",
        "footer": "Open the Device Health card for details. This notification is removed when every device is fine again.",
        "test_title": "Device Health: test notification",
        "test": "This is a test. Device problem notifications from Device Health will arrive here.",
    },
    "pl": {
        "title": "Device Health: urządzenia wymagające uwagi ({count})",
        "offline": "{name}: offline",
        "low_battery": "{name}: niska bateria ({level})",
        "low_battery_unknown": "{name}: niska bateria",
        "more": "…i jeszcze {count}.",
        "footer": "Szczegóły są w karcie Device Health. To powiadomienie zniknie, gdy wszystkie urządzenia znów będą w porządku.",
        "test_title": "Device Health: powiadomienie testowe",
        "test": "To jest test. Tutaj będą przychodzić powiadomienia Device Health o problemach z urządzeniami.",
    },
}


def language(value):
    return "pl" if str(value or "").lower().startswith("pl") else "en"


def message(items, names, levels, lang):
    """One summary for all due items: (title, message). Never one per device."""
    text = TEXT[lang]
    rows = []
    for item in items:
        kind, key = item.split(":", 1)
        name = names.get(key) or key
        level = levels.get(key)
        if kind == "low_battery":
            shown = f"{level:g}%" if isinstance(level, (int, float)) else None
            rows.append(text["low_battery"].format(name=name, level=shown) if shown else text["low_battery_unknown"].format(name=name))
        else:
            rows.append(text["offline"].format(name=name))
    devices = {item.split(":", 1)[1] for item in items}
    lines = [f"- {row}" for row in rows[:MAX_LISTED]]
    if len(rows) > MAX_LISTED:
        lines.append(text["more"].format(count=len(rows) - MAX_LISTED))
    lines.append("")
    lines.append(text["footer"])
    return text["title"].format(count=len(devices)), "\n".join(lines)
