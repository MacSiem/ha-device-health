"""Pure aggregate classification tests, no running HA required."""
import importlib.util
from pathlib import Path
from types import SimpleNamespace as Obj

path = Path(__file__).parents[1] / 'custom_components/ha_device_health/model.py'
spec = importlib.util.spec_from_file_location('device_health_model', path)
model = importlib.util.module_from_spec(spec)
spec.loader.exec_module(model)

def test_missing_is_not_zero_and_problem_is_tristate():
    assert model.classify({'d': object()}, {}, {}) == (None, None, None)
    entries = {'binary_sensor.link': Obj(device_id='d')}
    states = {'binary_sensor.link': Obj(state='off', attributes={'device_class': 'connectivity'})}
    assert model.classify({'d': object()}, entries, states) == (1, None, True)
    states['binary_sensor.link'].state = 'unavailable'
    assert model.classify({'d': object()}, entries, states) == (None, None, None)

def test_multiple_links_and_batteries_count_devices():
    entries = {key: Obj(device_id='d') for key in ('binary_sensor.link', 'device_tracker.router', 'sensor.one_battery', 'sensor.two_battery')}
    states = {'binary_sensor.link': Obj(state='off', attributes={'device_class': 'connectivity'}),
              'device_tracker.router': Obj(state='home', attributes={'source_type': 'router'}),
              'sensor.one_battery': Obj(state='10', attributes={'device_class': 'battery', 'unit_of_measurement': '%'}),
              'sensor.two_battery': Obj(state='19', attributes={'device_class': 'battery', 'unit_of_measurement': '%'})}
    assert model.classify({'d': object()}, entries, states) == (0, 1, True)
    states['sensor.one_battery'].attributes['unit_of_measurement'] = 'V'
    states['sensor.two_battery'].state = '21'
    assert model.classify({'d': object()}, entries, states) == (0, 0, False)


def test_unregistered_battery_and_invalid_readings():
    states = {'sensor.remote_battery': Obj(state='12', attributes={'unit_of_measurement': '%'}),
              'sensor.voltage_battery': Obj(state='1', attributes={'unit_of_measurement': 'V'})}
    assert model.classify({}, {}, states) == (None, 1, True)
    states['sensor.remote_battery'].state = 'unknown'
    assert model.classify({}, {}, states) == (None, None, None)

def test_only_connectivity_trackers_and_batteries_can_change_aggregates():
    assert not model.may_affect('sensor.kitchen_power', Obj(attributes={'unit_of_measurement': 'W'}))
    assert not model.may_affect('sensor.humidity', Obj(attributes={'unit_of_measurement': '%', 'device_class': 'humidity'}))
    assert not model.may_affect('binary_sensor.door', Obj(attributes={'device_class': 'door'}))
    assert not model.may_affect('sensor.remote_battery', None)
    assert model.may_affect('sensor.remote_battery', Obj(attributes={'unit_of_measurement': '%'}))
    assert model.may_affect('sensor.remote', Obj(attributes={'unit_of_measurement': '%', 'device_class': 'battery'}))
    assert model.may_affect('binary_sensor.link', Obj(attributes={'device_class': 'connectivity'}))
    assert model.may_affect('device_tracker.phone', Obj(attributes={}))


def test_devices_with_problems_count_each_device_once_and_follow_the_threshold():
    devices = {'a': object(), 'b': object()}
    entries = {'binary_sensor.a_link': Obj(device_id='a'), 'sensor.a_battery': Obj(device_id='a'), 'sensor.b_battery': Obj(device_id='b')}
    states = {'binary_sensor.a_link': Obj(state='off', attributes={'device_class': 'connectivity'}),
              'sensor.a_battery': Obj(state='10', attributes={'device_class': 'battery', 'unit_of_measurement': '%'}),
              'sensor.b_battery': Obj(state='30', attributes={'device_class': 'battery', 'unit_of_measurement': '%'})}
    assert model.evaluate(devices, entries, states) == (1, 1, 1, True)
    assert model.evaluate(devices, entries, states, threshold=35) == (1, 2, 2, True)
    assert model.classify(devices, entries, states, threshold=35) == (1, 2, True)
    assert model.evaluate({}, {}, {}) == (None, None, None, None)
    # Unknown connectivity with a low battery: at least one device has a problem.
    assert model.evaluate({}, {}, {'sensor.x_battery': states['sensor.a_battery']}) == (None, 1, 1, True)
    assert model.evaluate({}, {}, {'sensor.x_battery': states['sensor.b_battery']}) == (None, 0, None, None)


def test_shared_problem_counts_fixture_matches_the_card():
    """5.4.3: the card test (problem_counts.test.cjs) asserts the same totals."""
    import json
    fixture = json.loads((Path(__file__).parent / 'fixtures/problem_counts.json').read_text())
    devices = {device['id']: Obj(**device) for device in fixture['devices']}
    entries = {item['entity_id']: Obj(device_id=item['device_id']) for item in fixture['entities']}
    states = {key: Obj(state=value['state'], attributes=value['attributes']) for key, value in fixture['states'].items()}
    for threshold, expected in fixture['expected'].items():
        offline, low, problem_devices, problem = model.evaluate(devices, entries, states, int(threshold))
        assert {'offline': offline, 'low_battery': low, 'problem_devices': problem_devices} == expected, threshold
        assert problem is True
