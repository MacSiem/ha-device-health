"""Pure classification shared by native entities; absent observations stay unknown."""
import math

def _battery_candidate(entity_id, attrs):
    name_match = '_battery' in entity_id or 'battery_level' in entity_id
    return attrs.get('unit_of_measurement') == '%' and (
        attrs.get('device_class') == 'battery' or (not attrs.get('device_class') and name_match))


def may_affect(entity_id, state):
    """Return whether a state can change classify(); None states never do."""
    if state is None:
        return False
    if entity_id.startswith('binary_sensor.'):
        return state.attributes.get('device_class') == 'connectivity'
    if entity_id.startswith('device_tracker.'):
        return True
    return _battery_candidate(entity_id, state.attributes)


def link_value(entity_id, state):
    """True or False for a connection reading, None when the state is not one."""
    attrs, value = state.attributes, state.state
    if value in ('unknown', 'unavailable'):
        return None
    if entity_id.startswith('binary_sensor.') and attrs.get('device_class') == 'connectivity' and value in ('on', 'off'):
        return value != 'off'
    if (entity_id.startswith('device_tracker.') and attrs.get('source_type') != 'gps'
            and attrs.get('tracking_type') != 'position'
            and (attrs.get('source_type') == 'router' or attrs.get('tracking_type') == 'connection')
            and isinstance(value, str) and value.strip()):
        return value != 'not_home'
    return None


def battery_value(entity_id, state):
    """A valid battery level in percent, or None."""
    if not _battery_candidate(entity_id, state.attributes):
        return None
    try:
        level = float(state.state)
    except (TypeError, ValueError):
        return None
    return level if math.isfinite(level) and 0 <= level <= 100 else None


def details(devices, entries, states, threshold=20):
    """Return (connections, offline, batteries): the per-device facts behind evaluate().

    connections maps each device to its observed links (True = connected);
    offline maps each offline device to the latest time one of its links
    changed (None when unknown); batteries maps a device (or an unlinked
    sensor) to its lowest valid level.
    """
    connections = {device_id: [] for device_id in devices}
    changed = {}
    batteries = {}
    for entity_id, state in states.items():
        entry = entries.get(entity_id)
        device_id = getattr(entry, 'device_id', None)
        if device_id in connections:
            link = link_value(entity_id, state)
            if link is not None:
                connections[device_id].append(link)
                when = getattr(state, 'last_changed', None)
                if when is not None and (changed.get(device_id) is None or when > changed[device_id]):
                    changed[device_id] = when
        level = battery_value(entity_id, state)
        if level is None:
            continue
        # Multiple sensors on a device describe one device. Unlinked sensors have
        # no proven physical identity and are intentionally counted individually.
        key = device_id if device_id in connections else entity_id
        batteries[key] = min(level, batteries.get(key, level))
    offline = {device_id: changed.get(device_id) for device_id, links in connections.items() if links and not any(links)}
    return connections, offline, batteries


# What is known about a remembered problem that is not measured right now (5.4.4).
FINE = 'fine'          # A real good reading.
UNKNOWN = 'unknown'    # No reading: missing state, unknown, unavailable. Never "fixed".
MISSING = 'missing'    # No reading and never registered: gone only after a long wait.
GONE = 'gone'          # The device, or the sensor that reported the problem, was removed.


def problem_sources(items, entries, states, threshold=20):
    """Map each current problem to the entities that report it."""
    keys = {item.split(':', 1)[1] for item in items}
    found = {item: [] for item in items}
    for entity_id, state in states.items():
        device_id = getattr(entries.get(entity_id), 'device_id', None)
        key = device_id if device_id in keys else entity_id
        if key not in keys:
            continue
        if f'offline:{key}' in found and link_value(entity_id, state) is False:
            found[f'offline:{key}'].append(entity_id)
        if f'low_battery:{key}' in found:
            level = battery_value(entity_id, state)
            if level is not None and level <= threshold:
                found[f'low_battery:{key}'].append(entity_id)
    return {item: sorted(value) for item, value in found.items()}


def follow_up(item, sources, facts, devices, entries, states, registered=()):
    """FINE, UNKNOWN, MISSING or GONE for a remembered item that is not a problem now.

    sources are the entities that reported it; facts is the result of details();
    registered are the remembered entities that were in the entity registry.
    """
    kind, key = item.split(':', 1)
    connections, _, batteries = facts

    def is_source(entity_id, state):
        """Whether the state is, or may become again, a reading of this kind."""
        if state is None or state.state in ('unknown', 'unavailable'):
            return True
        if kind == 'offline':
            return link_value(entity_id, state) is not None
        return _battery_candidate(entity_id, state.attributes)

    if '.' in key:  # A battery sensor without a registered device.
        entry, state = entries.get(key), states.get(key)
        if entry is not None and (getattr(entry, 'disabled_by', None) or getattr(entry, 'device_id', None) in devices):
            return GONE  # Turned off, or now counted as its device.
        if state is None:
            if entry is not None:
                return UNKNOWN
            return GONE if key in registered else MISSING
        if key in batteries:
            return FINE
        return UNKNOWN if is_source(key, state) else GONE
    if key not in devices:
        return GONE
    # Entities of a device are always registered: one that left the registry,
    # was disabled or moved to another device cannot report again.
    live = [entity_id for entity_id in sources
            if entity_id in entries and not getattr(entries[entity_id], 'disabled_by', None)
            and getattr(entries[entity_id], 'device_id', None) == key and is_source(entity_id, states.get(entity_id))]
    if kind == 'offline':
        if any(connections.get(key, ())):
            return FINE
    else:
        # A good reading of another battery says nothing about the low one.
        silent = [entity_id for entity_id in live
                  if states.get(entity_id) is None or battery_value(entity_id, states[entity_id]) is None]
        if key in batteries and not silent:
            return FINE
    if live:
        return UNKNOWN
    return GONE if sources else MISSING


def evaluate(devices, entries, states, threshold=20):
    """Return (offline, low_battery, problem_devices, problem); None means unknown."""
    connections, offline_ids, batteries = details(devices, entries, states, threshold)
    measured = any(connections.values())
    low_keys = {key for key, level in batteries.items() if level <= threshold}
    offline = len(offline_ids) if measured else None
    low = len(low_keys) if batteries else None
    known = offline is not None and low is not None
    problem = True if offline or low else (False if known else None)
    # A device that is offline and has a low battery is one device with problems.
    count = len(set(offline_ids) | low_keys)
    problem_devices = count if count or known else None
    return offline, low, problem_devices, problem


# Why a total is unknown (5.4.3). Translated as a state attribute of the entity.
UNKNOWN_CONNECTION = 'no_connection_sensors'
UNKNOWN_BATTERY = 'no_battery_sensors'
UNKNOWN_BOTH = 'no_connection_or_battery_sensors'


def unknown_reason(values, key):
    """Return the reason a published total is unknown, or None when it is known."""
    offline, low, problem_devices, problem = values
    value = {'offline': offline, 'low_battery': low, 'problem_devices': problem_devices, 'problem': problem}.get(key, 0)
    if value is not None:
        return None
    if key == 'offline':
        return UNKNOWN_CONNECTION
    if key == 'low_battery':
        return UNKNOWN_BATTERY
    if offline is None and low is None:
        return UNKNOWN_BOTH
    return UNKNOWN_CONNECTION if offline is None else UNKNOWN_BATTERY


def classify(devices, entries, states, threshold=20):
    """Return (offline, low_battery, problem) as published since 5.3."""
    offline, low, _, problem = evaluate(devices, entries, states, threshold)
    return offline, low, problem
