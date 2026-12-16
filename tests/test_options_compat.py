"""The options flow works on old HA and with a read-only new-HA property."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


class Flow:
    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__()

    def async_show_form(self, **kwargs):
        return {"type": "form", **kwargs}

    def async_create_entry(self, **kwargs):
        return {"type": "create_entry", **kwargs}


class OptionsWithReadOnlyProperty(Flow):
    @property
    def config_entry(self):
        raise AssertionError("flow must use the explicit entry on every HA version")


class Required:
    def __init__(self, name, default):
        self.name, self.default = name, default


class OptionsCompatTest(unittest.IsolatedAsyncioTestCase):
    async def test_form_and_save_preserve_options_for_both_ha_contracts(self):
        for base in (Flow, OptionsWithReadOnlyProperty):
            mods = {n: types.ModuleType(n) for n in ("homeassistant", "homeassistant.config_entries", "homeassistant.helpers", "homeassistant.helpers.selector", "voluptuous", "device_test", "device_test.const")}
            mods['device_test'].__path__ = []
            mods['device_test.const'].DOMAIN = 'ha_device_health'
            mods['device_test.const'].CONF_GLOBAL_AGGREGATES = 'global_aggregates'
            mods['device_test.const'].CONF_BATTERY_THRESHOLD = 'battery_threshold'
            mods['device_test.const'].battery_threshold = lambda entry: entry.options.get('battery_threshold', 20)
            mods['device_test.const'].DEFAULT_GLOBAL_AGGREGATES = True
            mods['device_test.const'].global_aggregates = lambda entry: entry.options.get('global_aggregates', True) is True
            mods['homeassistant.config_entries'].ConfigFlow = Flow
            mods['homeassistant.config_entries'].OptionsFlow = base
            selector = mods['homeassistant.helpers.selector']
            selector.NumberSelectorConfig = dict
            selector.NumberSelector = lambda config: ('number', config)
            selector.NumberSelectorMode = types.SimpleNamespace(BOX='box')
            mods['voluptuous'].Required = Required
            mods['voluptuous'].Schema = lambda schema: schema
            spec = importlib.util.spec_from_file_location('device_test.config_flow', ROOT / 'custom_components/ha_device_health/config_flow.py')
            module = importlib.util.module_from_spec(spec)
            with patch.dict(sys.modules, mods):
                spec.loader.exec_module(module)
                entry = types.SimpleNamespace(options={'global_aggregates': False, 'future': 'keep'})
                flow = module.DeviceHealthFlow.async_get_options_flow(entry)
                form = await flow.async_step_init()
                self.assertEqual(form['type'], 'form')
                fields = {key.name: key.default for key in form['data_schema']}
                self.assertEqual(fields, {'global_aggregates': False, 'battery_threshold': 20})
                result = await flow.async_step_init({'global_aggregates': True})
                self.assertEqual(result['data'], {'global_aggregates': True, 'battery_threshold': 20, 'future': 'keep'})
                # The selector shows the value in a box with %, 1..100 in steps of 1.
                validator = {key.name: value for key, value in form['data_schema'].items()}['battery_threshold']
                self.assertEqual(validator, ('number', {'min': 1, 'max': 100, 'step': 1, 'unit_of_measurement': '%', 'mode': 'box'}))
                # The selector returns a float; the option stays an int.
                result = await flow.async_step_init({'global_aggregates': True, 'battery_threshold': 35.0})
                self.assertEqual(result['data'], {'global_aggregates': True, 'battery_threshold': 35, 'future': 'keep'})
                self.assertIs(type(result['data']['battery_threshold']), int)
                # A stored 0 (allowed before) is shown as 1, the lowest value of the box.
                zero = module.DeviceHealthFlow.async_get_options_flow(types.SimpleNamespace(options={'battery_threshold': 0}))
                fields = {key.name: key.default for key in (await zero.async_step_init())['data_schema']}
                self.assertEqual(fields['battery_threshold'], 1)
                # An entry that never stored the choice (5.3) shows the new default.
                legacy = module.DeviceHealthFlow.async_get_options_flow(types.SimpleNamespace(options={}))
                fields = {key.name: key.default for key in (await legacy.async_step_init())['data_schema']}
                self.assertEqual(fields, {'global_aggregates': True, 'battery_threshold': 20})


class OptionsTranslationsTest(unittest.TestCase):
    def test_options_step_describes_its_content_in_both_languages(self):
        import json, re
        base = ROOT / 'custom_components/ha_device_health/translations'
        texts = {lang: json.loads((base / f'{lang}.json').read_text(encoding='utf-8')) for lang in ('en', 'pl')}

        def flat(node, prefix=''):
            for key, value in node.items():
                if isinstance(value, dict):
                    yield from flat(value, prefix + key + '.')
                else:
                    yield prefix + key, value

        en, pl = (dict(flat(texts[lang])) for lang in ('en', 'pl'))
        self.assertEqual(set(en), set(pl))
        for key in en:
            self.assertEqual(sorted(re.findall(r'\{\w+\}', en[key])), sorted(re.findall(r'\{\w+\}', pl[key])), key)
        step = {lang: texts[lang]['options']['step']['init'] for lang in texts}
        self.assertEqual(step['en']['title'], 'Device Health settings')
        self.assertEqual(step['pl']['title'], 'Ustawienia Device Health')
        for lang, words in (('en', ('notifications', 'the card', 'battery_warning')), ('pl', ('powiadomieniach', 'w karcie', 'battery_warning'))):
            text = step[lang]['data_description']['battery_threshold']
            for word in words:
                self.assertIn(word, text)
            self.assertNotIn('own warning level' if lang == 'en' else 'własny próg', text)
