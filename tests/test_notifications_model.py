"""5.4.3 notifications, recovery and unknown reasons: pure tests, no running HA."""
import asyncio
import importlib
import json
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import ModuleType, SimpleNamespace as Obj

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "custom_components/ha_device_health"


# The component's modules without its __init__.py, which needs Home Assistant.
sys.modules["dh"] = ModuleType("dh")
sys.modules["dh"].__path__ = [str(COMPONENT)]


def load(name):
    return importlib.import_module(f"dh.{name}")


notify = load("notify_model")
model = load("model")
recovery = load("recovery")
T0 = datetime(2026, 12, 16, 8, 0, tzinfo=timezone.utc)


def minutes(value):
    return T0 + timedelta(minutes=value)


def run(record, problems, now, config=None, readings=None):
    """Without readings every remembered item that is not a problem has a good reading."""
    if readings is None:
        readings = {item: notify.FINE for item in {*record["since"], *record["notified"]}}
    return notify.plan(record, problems, now, config or notify.settings(None), readings)


class SettingsTest(unittest.TestCase):
    def test_defaults_are_on_out_of_the_box(self):
        self.assertEqual(notify.settings(None), {"events": {"offline": True, "low_battery": True},
                                                 "persistent": True, "notify_services": []})

    def test_validate_accepts_choices_and_rejects_bad_input(self):
        config = notify.validate({"events": {"offline": False}, "persistent": False,
                                  "notify_services": ["mobile_app_b", "mobile_app_a", "mobile_app_a"]})
        self.assertEqual(config, {"events": {"offline": False, "low_battery": True}, "persistent": False,
                                  "notify_services": ["mobile_app_a", "mobile_app_b"]})
        for bad in ({"other": 1}, {"events": {"unavailable": True}}, {"events": {"offline": "yes"}},
                    {"persistent": 1}, {"notify_services": ["notify.phone"]}, {"notify_services": ["x"] * 21}, []):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                notify.validate(bad)

    def test_damaged_memory_reads_as_empty(self):
        self.assertEqual(notify.memory({"since": {"a": "not a time"}, "notified": "x"}),
                         {"since": {}, "cleared": {}, "missing": {}, "seen": {}, "silent": {}, "notified": [], "sources": {}, "entities": {}, "pending": {}, "dismissed": False})
        self.assertEqual(notify.memory({"sources": [], "pending": {"a": 1, "b": {"items": "x"}}, "dismissed": 1, "missing": 4}),
                         notify.memory(None))
        record = {"since": {"offline:d": T0}, "cleared": {}, "missing": {"offline:e": T0}, "notified": ["offline:d"],
                  "seen": {"offline:f": T0}, "silent": {"offline:g": T0}, "entities": {"binary_sensor.d": "id"},
                  "sources": {"offline:d": ["binary_sensor.d"]}, "dismissed": True,
                  "pending": {"phone": {"items": ["offline:d"], "failures": 1, "at": minutes(5)},
                              "late": {"items": ["offline:d"], "failures": 0, "at": None}}}
        self.assertEqual(notify.memory(json.loads(json.dumps(notify.dump_memory(record)))), record)


class PlanTest(unittest.TestCase):
    def test_low_battery_is_reported_once_and_cleared(self):
        record = notify.memory(None)
        record, due, new = run(record, {"low_battery:d": None}, T0)
        self.assertEqual((due, new), (["low_battery:d"], ["low_battery:d"]))
        record, due, new = run(record, {"low_battery:d": None}, minutes(5))
        self.assertEqual((due, new), (["low_battery:d"], []))
        record, due, new = run(record, {}, minutes(10))
        self.assertEqual((due, new), ([], []))

    def test_offline_counts_only_after_the_card_default_of_60_minutes(self):
        record = notify.memory(None)
        record, due, _ = run(record, {"offline:d": None}, T0)
        self.assertEqual(due, [])
        record, due, new = run(record, {"offline:d": None}, minutes(59))
        self.assertEqual(due, [])
        record, due, new = run(record, {"offline:d": None}, minutes(60))
        self.assertEqual(new, ["offline:d"])

    def test_offline_already_long_ago_is_due_at_once(self):
        _, due, new = run(notify.memory(None), {"offline:d": minutes(-120)}, T0)
        self.assertEqual(new, ["offline:d"])

    def test_flapping_device_is_reported_once(self):
        record = notify.memory(None)
        record, _, new = run(record, {"low_battery:d": None}, T0)
        self.assertEqual(new, ["low_battery:d"])
        for step in range(1, 6):
            record, _, new = run(record, {}, minutes(step * 10 - 5))
            self.assertEqual(new, [])
            record, _, new = run(record, {"low_battery:d": None}, minutes(step * 10))
            self.assertEqual(new, [], step)
        # Back after a full hour clear: a new problem, reported again.
        record, _, _ = run(record, {}, minutes(60))
        record, _, new = run(record, {}, minutes(121))
        self.assertEqual(record["notified"], [])
        _, _, new = run(record, {"low_battery:d": None}, minutes(122))
        self.assertEqual(new, ["low_battery:d"])

    def test_offline_flapping_never_reaches_the_threshold(self):
        record = notify.memory(None)
        for step in range(12):
            record, due, _ = run(record, {"offline:d": None} if step % 2 == 0 else {}, minutes(step * 20))
            self.assertEqual(due, [])

    def test_restart_with_the_same_problems_does_not_report_again(self):
        record, _, new = run(notify.memory(None), {"low_battery:d": None, "offline:e": minutes(-90)}, T0)
        self.assertEqual(len(new), 2)
        stored = json.loads(json.dumps(notify.dump_memory(record)))
        # After a restart, last_changed is the start time: the stored start wins.
        _, due, new = run(notify.memory(stored), {"low_battery:d": None, "offline:e": minutes(30)}, minutes(30))
        self.assertEqual((due, new), (["low_battery:d", "offline:e"], []))

    def test_turned_off_events_are_not_reported(self):
        config = notify.validate({"events": {"low_battery": False}})
        _, due, new = run(notify.memory(None), {"low_battery:d": None, "offline:e": minutes(-90)}, T0, config)
        self.assertEqual((due, new), (["offline:e"], ["offline:e"]))

    def test_many_problems_at_first_install_are_one_summary(self):
        problems = {f"low_battery:d{index:02}": None for index in range(25)}
        _, due, new = run(notify.memory(None), problems, T0)
        self.assertEqual(len(new), 25)
        names = {f"d{index:02}": f"Sensor {index}" for index in range(25)}
        title, text = notify.message(due, names, {f"d{index:02}": 5 for index in range(25)}, "en")
        self.assertEqual(title, "Device Health: devices need attention (25)")
        self.assertEqual(sum(1 for line in text.splitlines() if line.startswith("- ")), notify.MAX_LISTED)
        self.assertIn("…and 15 more.", text)


class MessageTest(unittest.TestCase):
    def test_polish_and_english_summary(self):
        items = ["low_battery:d", "offline:d", "offline:e"]
        names, levels = {"d": "Czujnik drzwi", "e": "Brama"}, {"d": 12.5}
        title, text = notify.message(items, names, levels, "pl")
        self.assertEqual(title, "Device Health: urządzenia wymagające uwagi (2)")
        self.assertIn("- Czujnik drzwi: niska bateria (12,5\u00a0%)", text)
        self.assertIn("- Brama: offline", text)
        self.assertIn("zniknie", text)
        title, text = notify.message(items, names, levels, "en")
        self.assertIn("- Czujnik drzwi: low battery (12.5%)", text)
        self.assertEqual(notify.language("pl-PL"), "pl")
        self.assertEqual(notify.language(None), "en")


class DetailsTest(unittest.TestCase):
    def test_offline_devices_carry_the_time_they_went_offline(self):
        entries = {"binary_sensor.a": Obj(device_id="d"), "binary_sensor.b": Obj(device_id="d")}
        states = {"binary_sensor.a": Obj(state="off", attributes={"device_class": "connectivity"}, last_changed=minutes(1)),
                  "binary_sensor.b": Obj(state="off", attributes={"device_class": "connectivity"}, last_changed=minutes(5))}
        _, offline, _ = model.details({"d": object()}, entries, states, 20)
        self.assertEqual(offline, {"d": minutes(5)})
        states["binary_sensor.b"].state = "on"
        self.assertEqual(model.details({"d": object()}, entries, states, 20)[1], {})

    def test_unknown_reasons(self):
        self.assertEqual(model.unknown_reason((None, None, None, None), "offline"), model.UNKNOWN_CONNECTION)
        self.assertEqual(model.unknown_reason((None, None, None, None), "low_battery"), model.UNKNOWN_BATTERY)
        self.assertEqual(model.unknown_reason((None, None, None, None), "problem"), model.UNKNOWN_BOTH)
        self.assertEqual(model.unknown_reason((0, None, None, None), "problem_devices"), model.UNKNOWN_BATTERY)
        self.assertEqual(model.unknown_reason((None, 0, None, None), "problem"), model.UNKNOWN_CONNECTION)
        self.assertIsNone(model.unknown_reason((0, 0, 0, False), "problem"))
        self.assertIsNone(model.unknown_reason((None, 1, 1, True), "problem"))

    def test_every_reason_is_translated(self):
        reasons = {model.UNKNOWN_CONNECTION, model.UNKNOWN_BATTERY, model.UNKNOWN_BOTH}
        for language in ("en", "pl"):
            strings = json.loads((COMPONENT / "translations" / f"{language}.json").read_text(encoding="utf-8"))
            entities = [*(strings["entity"]["sensor"][key] for key in ("offline", "low_battery", "problem_devices")),
                        strings["entity"]["binary_sensor"]["problem"]]
            for entity in entities:
                self.assertEqual(set(entity["state_attributes"]["unknown_reason"]["state"]), reasons, language)


class FakeStore:
    def __init__(self, data=None, broken=False):
        self.data, self.broken, self.removed = data, broken, False

    async def async_load(self):
        if self.broken:
            raise ValueError("damaged")
        return self.data

    async def async_save(self, data):
        self.data = json.loads(json.dumps(data))

    async def async_remove(self):
        self.data, self.removed = None, True


class RecoveryTest(unittest.TestCase):
    POLICY = {"policy": {"schema": 1, "features": {"history": {"read": {"mode": "admin"}}}}, "revision": 3}

    def test_remove_then_add_again_keeps_feature_access(self):
        old, kept, new = FakeStore(dict(self.POLICY)), FakeStore(), FakeStore()
        self.assertTrue(asyncio.run(recovery.async_keep(old, kept)))
        self.assertTrue(old.removed)
        self.assertEqual(kept.data, {"access": self.POLICY})
        self.assertTrue(asyncio.run(recovery.async_restore(new, kept)))
        self.assertEqual(new.data, self.POLICY)
        self.assertFalse(kept.removed, "5.4.4: the copy also replaces a damaged file")

    def test_existing_settings_are_never_replaced(self):
        current = FakeStore({"policy": {"schema": 1, "features": {}}, "revision": 9})
        kept = FakeStore({"access": dict(self.POLICY)})
        self.assertFalse(asyncio.run(recovery.async_restore(current, kept)))
        self.assertEqual(current.data["revision"], 9)
        self.assertFalse(kept.removed)

    def test_damaged_file_is_left_in_place(self):
        for old in (FakeStore(broken=True), FakeStore({"policy": [], "revision": -1})):
            kept = FakeStore()
            self.assertFalse(asyncio.run(recovery.async_keep(old, kept)))
            self.assertFalse(old.removed)
            self.assertIsNone(kept.data)
        self.assertFalse(asyncio.run(recovery.async_restore(FakeStore(), FakeStore({"access": "bad"}))))

    def test_invalid_content_neither_replaces_the_copy_nor_comes_back(self):
        bad = {"policy": {"schema": 9}, "revision": 5}
        old, kept = FakeStore(dict(bad)), FakeStore({"access": dict(self.POLICY)})
        self.assertFalse(asyncio.run(recovery.async_keep(old, kept)))
        self.assertEqual((old.removed, kept.data), (False, {"access": self.POLICY}))
        new = FakeStore()
        self.assertFalse(asyncio.run(recovery.async_restore(new, FakeStore({"access": bad}))))
        self.assertIsNone(new.data)

    def test_an_unreadable_copy_is_replaced(self):
        kept = FakeStore(broken=True)
        with self.assertLogs("dh.recovery", "DEBUG"):
            self.assertFalse(asyncio.run(recovery.async_copy(self.POLICY, kept)))
        self.assertTrue(kept.removed, "it cannot be read back either, so it goes")

    def test_removal_keeps_instead_of_deleting(self):
        source = (COMPONENT / "__init__.py").read_text(encoding="utf-8")
        remove = source[source.index("async def async_remove_entry"):]
        self.assertIn("recovery.async_keep(", remove)
        self.assertNotIn(".access\", private=True, atomic_writes=True).async_remove()", remove)
        notifications = (COMPONENT / "notifications.py").read_text(encoding="utf-8")
        self.assertIn('STORE_KEY = f"{DOMAIN}.notifications"', notifications)
        self.assertNotIn("notifications", remove.split("recovery.async_keep(")[1])


if __name__ == "__main__":
    unittest.main()
