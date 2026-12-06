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


def evaluate(devices, entries, states, threshold=20):
    """Return (offline, low_battery, problem_devices, problem); None means unknown."""
    connections = {device_id: [] for device_id in devices}
    batteries = {}
    for entity_id, state in states.items():
        entry = entries.get(entity_id)
        device_id = getattr(entry, 'device_id', None)
        attrs = state.attributes
        value = state.state
        if device_id in connections and value not in ('unknown', 'unavailable'):
            if entity_id.startswith('binary_sensor.') and attrs.get('device_class') == 'connectivity' and value in ('on', 'off'):
                connections[device_id].append(value != 'off')
            elif (entity_id.startswith('device_tracker.') and attrs.get('source_type') != 'gps'
                  and attrs.get('tracking_type') != 'position'
                  and (attrs.get('source_type') == 'router' or attrs.get('tracking_type') == 'connection')
                  and isinstance(value, str) and value.strip()):
                connections[device_id].append(value != 'not_home')
        if not _battery_candidate(entity_id, attrs):
            continue
        try:
            level = float(value)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(level) or not 0 <= level <= 100:
            continue
        # Multiple sensors on a device describe one device. Unlinked sensors have
        # no proven physical identity and are intentionally counted individually.
        key = device_id if device_id in connections else entity_id
        batteries[key] = min(level, batteries.get(key, level))
    measured = any(connections.values())
    offline_ids = {device_id for device_id, links in connections.items() if links and not any(links)}
    low_keys = {key for key, level in batteries.items() if level <= threshold}
    offline = len(offline_ids) if measured else None
    low = len(low_keys) if batteries else None
    known = offline is not None and low is not None
    problem = True if offline or low else (False if known else None)
    # A device that is offline and has a low battery is one device with problems.
    count = len(offline_ids | low_keys)
    problem_devices = count if count or known else None
    return offline, low, problem_devices, problem


def classify(devices, entries, states, threshold=20):
    """Return (offline, low_battery, problem) as published since 5.3."""
    offline, low, _, problem = evaluate(devices, entries, states, threshold)
    return offline, low, problem
