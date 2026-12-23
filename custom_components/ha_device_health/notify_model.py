"""Device problem notifications: pure settings and decisions, no Home Assistant (5.4.3).

A problem is what the published totals already count: a device whose every
connection sensor reports it disconnected (offline) and a battery at or below
the integration's low battery threshold. An offline device is reported once it
has been offline for OFFLINE_AFTER, the default offline alert time of the card,
so a short drop is never reported. A problem that clears is forgotten only
after it stays clear for CLEAR_AFTER, so a device that flaps is reported once.

No reading is not a recovery (5.4.4): while the state is missing, unknown or
unavailable a reported problem stays reported and listed. Only a good reading
starts the hour, and only a removed device or sensor ends it without one. A
problem not reported yet does not get closer to OFFLINE_AFTER while there is no
reading. Every state and event is in docs/device-health-backend-contract.md.
"""
import re
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

EVENTS = ("offline", "low_battery")
DEFAULT_SETTINGS = {"events": {"offline": True, "low_battery": True}, "persistent": True, "notify_services": []}
OFFLINE_AFTER = timedelta(minutes=60)
CLEAR_AFTER = timedelta(minutes=60)
# A sensor that was never registered and has no state (for example one from YAML
# that was deleted) is dropped after this long; until then it may only be late.
MISSING_AFTER = timedelta(hours=24)
# How often the last offline reading of a problem not reported yet is saved.
SEEN_STEP = timedelta(minutes=4)
# A phone whose notify action failed is tried again this long after each failure,
# then given up; one whose action does not exist yet waits until it does.
RETRY_AFTER = (timedelta(minutes=5), timedelta(minutes=15), timedelta(minutes=60))
FINE, UNKNOWN, MISSING, GONE = "fine", "unknown", "missing", "gone"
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

    def names(value):
        return sorted({item for item in value if isinstance(item, str)}) if isinstance(value, list) else []

    raw_sources, raw_entities = stored.get("sources"), stored.get("entities")
    raw_pending = stored.get("pending")
    pending = {}
    for service, value in (raw_pending.items() if isinstance(raw_pending, dict) else ()):
        if not (isinstance(service, str) and isinstance(value, dict) and names(value.get("items"))):
            continue
        failures = value.get("failures")
        pending[service] = {"items": names(value["items"]), "at": _time(value.get("at")),
                            "failures": failures if type(failures) is int and failures > 0 else 0}
    return {
        "since": times("since"),
        "cleared": times("cleared"),
        "missing": times("missing"),
        # Offline, not reported yet: the last known reading, and since when there is none.
        "seen": times("seen"),
        "silent": times("silent"),
        "notified": names(stored.get("notified")),
        # The entities that reported each problem.
        "sources": {item: names(value) for item, value in raw_sources.items() if isinstance(item, str)}
        if isinstance(raw_sources, dict) else {},
        # Their entity registry IDs, which stay the same when an entity ID changes.
        "entities": {item: value for item, value in raw_entities.items() if isinstance(item, str) and isinstance(value, str)}
        if isinstance(raw_entities, dict) else {},
        # Phones that did not get a reported problem yet.
        "pending": pending,
        # A user closed the notification: it stays closed until something new is reported.
        "dismissed": stored.get("dismissed") is True,
    }


def dump_memory(record):
    def times(key):
        return {item: value.isoformat() for item, value in sorted(record[key].items())}

    return {
        "since": times("since"),
        "cleared": times("cleared"),
        "missing": times("missing"),
        "seen": times("seen"),
        "silent": times("silent"),
        "notified": sorted(record["notified"]),
        "sources": {item: sorted(value) for item, value in sorted(record["sources"].items())},
        "entities": dict(sorted(record["entities"].items())),
        "pending": {service: {"items": sorted(value["items"]), "failures": value["failures"],
                              "at": value["at"].isoformat() if value["at"] else None}
                    for service, value in sorted(record["pending"].items())},
        "dismissed": record["dismissed"],
    }


def merge(record, found):
    """The memory in use plus the problems another one (a file put back from a backup) had reported.

    Its messages still waiting for phones are left out: they may have arrived since.
    """
    known, more = set(record["notified"]), set(found["notified"]) - set(record["notified"])
    result = {**record, "notified": sorted(known | more)}
    for key in ("since", "cleared", "missing", "silent", "sources"):
        result[key] = {**{item: value for item, value in found[key].items() if item in more}, **record[key]}
    for item in more & set(found["since"]):
        result["since"][item] = found["since"][item]
    result["entities"] = {**found["entities"], **record["entities"]}
    # Closed by a user with everything that is reported now on the list.
    result["dismissed"] = record["dismissed"] or (found["dismissed"] and known <= set(found["notified"]))
    return result


def rename(record, renames):
    """The same memory after entity IDs changed (old: new)."""
    if not renames:
        return record

    def item(value):
        kind, key = value.split(":", 1)
        return f"{kind}:{renames.get(key, key)}"

    def items(values):
        return sorted({item(value) for value in values})

    return {
        **record,
        **{key: {item(name): value for name, value in record[key].items()}
           for key in ("since", "cleared", "missing", "seen", "silent")},
        "notified": items(record["notified"]),
        "sources": {item(name): sorted({renames.get(value, value) for value in values})
                    for name, values in record["sources"].items()},
        "entities": {renames.get(key, key): value for key, value in record["entities"].items()},
        "pending": {service: {**value, "items": items(value["items"])} for service, value in record["pending"].items()},
    }


def _without_reading(record, item, back, run_started):
    """How long there was no reading before this one, which holds since back."""
    start, seen = record["silent"].get(item), record["seen"].get(item)
    if start is None and seen is not None and run_started is not None and seen < run_started:
        start = seen  # Home Assistant or Device Health was not running.
    return max(back - start, timedelta(0)) if start is not None else timedelta(0)


def plan(record, problems, now, config, readings=None, sources=None, settled=True,
         registry=None, silent_since=None, run_started=None):
    """Decide what to do for the current problems.

    problems maps an item ("offline:<device>" or "low_battery:<device>") to
    the time it started, if known. readings says what is known about remembered
    items that are not problems now (FINE, UNKNOWN, MISSING or GONE); without an
    entry nothing is known. settled is False shortly after a start, when a
    missing sensor may only be late. registry maps entity IDs to registry IDs;
    silent_since says when the sensors of an offline item stopped reporting;
    run_started is when Device Health started: nothing was seen before it since
    the last saved reading. Returns (new_record, due, new_items):
    due are the items to show now (sorted), new_items the ones never reported
    in this run of problems; only new items send a notification.
    """
    readings, sources, registry, silent_since = readings or {}, sources or {}, registry or {}, silent_since or {}
    since, cleared, missing, seen, silent = {}, {}, {}, {}, {}
    notified = set(record["notified"])
    for item, started in problems.items():
        known = record["since"].get(item)
        waits = item.startswith("offline:") and item not in notified
        if known is not None and waits:
            known += _without_reading(record, item, min(started or now, now), run_started)
        # Any problem reading ends the hour of being fine, also one not yet due.
        since[item] = min(value for value in (known, started, now) if value is not None)
        if waits and now - since[item] < OFFLINE_AFTER:
            last = record["seen"].get(item)
            fresh = (last is not None and item not in record["silent"] and now - last < SEEN_STEP
                     and (run_started is None or last >= run_started))
            seen[item] = last if fresh else now
    waiting = set()
    for item in (set(record["since"]) | notified) - set(problems):
        reading = readings.get(item, UNKNOWN)
        if reading == MISSING:
            first = record["missing"].get(item, now)
            if settled and now - first >= MISSING_AFTER:
                reading = GONE
            else:
                missing[item] = first
        if reading == GONE:
            notified.discard(item)
        elif reading == FINE:
            if item in notified:
                when = record["cleared"].get(item, now)
                if now - when >= CLEAR_AFTER:
                    notified.discard(item)
                else:
                    cleared[item] = when
        else:
            # Nothing known: what was known before stays as it was.
            if item in record["since"]:
                since[item] = record["since"][item]
                if item.startswith("offline:") and item not in notified:
                    last = record["seen"].get(item)
                    if item in record["silent"]:
                        silent[item] = record["silent"][item]
                    elif last is not None and run_started is not None and last < run_started:
                        silent[item] = last
                    else:
                        silent[item] = min(max(silent_since.get(item) or now, last or since[item]), now)
            if item in record["cleared"]:
                cleared[item] = record["cleared"][item]
            elif item in notified:
                waiting.add(item)
    due = set()
    for item in set(problems) | waiting:
        kind = item.split(":", 1)[0]
        if not config["events"].get(kind):
            continue
        if kind == "offline" and now - since.get(item, now - OFFLINE_AFTER) < OFFLINE_AFTER:
            continue
        due.add(item)
    new_items = sorted(due - notified)
    notified |= due
    kept = set(since) | notified
    kept_sources = {item: value for item, value in {**record["sources"], **sources}.items() if item in kept and value}
    tracked = {entity_id for value in kept_sources.values() for entity_id in value}
    tracked |= {key for key in (item.split(":", 1)[1] for item in kept) if "." in key}
    entities = {**record["entities"], **registry}
    return {
        "since": since, "cleared": cleared, "missing": missing, "notified": sorted(notified),
        "seen": {item: value for item, value in seen.items() if item not in notified}, "silent": silent,
        "sources": kept_sources,
        "entities": {entity_id: entities[entity_id] for entity_id in tracked if entity_id in entities},
        "pending": prune_pending(record["pending"], notified, config),
        "dismissed": record["dismissed"],
    }, sorted(due), new_items


def prune_pending(pending, notified, config):
    """Forget phones no longer chosen and problems that are over."""
    result = {}
    for service, value in pending.items():
        items = [item for item in value["items"] if item in notified]
        if items and service in config["notify_services"]:
            result[service] = {**value, "items": items}
    return result


def retry_services(pending, due, now):
    """Phones to try now: they miss a problem that is still there and their wait is over."""
    return sorted(service for service, value in pending.items()
                  if set(value["items"]) & set(due) and (value["at"] is None or now >= value["at"]))


def after_delivery(pending, items, result, now):
    """Pending phones after a send of the summary to some of them."""
    pending = dict(pending)
    for name in result["delivered"]:
        pending.pop(name.removeprefix("notify."), None)
    for name in result["skipped"]:
        service = name.removeprefix("notify.")
        old = pending.get(service, {"items": [], "failures": 0})
        pending[service] = {"items": sorted({*old["items"], *items}), "failures": old["failures"], "at": None}
    for name in result["failed"]:
        service = name.removeprefix("notify.")
        old = pending.get(service, {"items": [], "failures": 0})
        if old["failures"] >= len(RETRY_AFTER):
            pending.pop(service, None)
            continue
        pending[service] = {"items": sorted({*old["items"], *items}), "failures": old["failures"] + 1,
                            "at": now + RETRY_AFTER[old["failures"]]}
    return pending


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


def percent(level, lang):
    """At most one decimal, as in the card: 12.5% in English, 12,5 % in Polish."""
    text = f"{Decimal(str(level)).quantize(Decimal('0.1'), ROUND_HALF_UP):f}".removesuffix(".0")
    return f"{text.replace('.', ',')}\u00a0%" if lang == "pl" else f"{text}%"


def plain(name):
    """A device name on one line."""
    return " ".join(str(name).split())


def escape_markdown(name):
    """A device name shown as typed: no formatting, link, image or HTML in Home Assistant."""
    text = re.sub(r"([\\`*_\[\]<>#|~!&@])", r"\\\1", plain(name))
    text = text.replace("://", "\\://")
    text = re.sub(r"(?i)\b(www)\.", r"\1\\.", text)
    return re.sub(r"^(\d+)([.)])|^([-+=])", lambda m: f"{m[1]}\\{m[2]}" if m[1] else f"\\{m[3]}", text)


def message(items, names, levels, lang, markdown=False):
    """One summary for all due items: (title, message). Never one per device.

    markdown escapes the names for Home Assistant, which renders the message as
    Markdown; phones show plain text.
    """
    text = TEXT[lang]
    shown_name = escape_markdown if markdown else plain
    rows = []
    for item in items:
        kind, key = item.split(":", 1)
        name = shown_name(names.get(key) or key)
        level = levels.get(key)
        if kind == "low_battery":
            shown = percent(level, lang) if isinstance(level, (int, float)) else None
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
