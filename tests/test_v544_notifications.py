"""5.4.4: what is known about a reported problem, retries for phones and safe names."""
import importlib.util
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace as Obj

COMPONENT = Path(__file__).resolve().parents[1] / "custom_components/ha_device_health"


def load(name):
    spec = importlib.util.spec_from_file_location(f"dh544_{name}", COMPONENT / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


notify, model = load("notify_model"), load("model")
T0 = datetime(2026, 12, 23, 8, 0, tzinfo=timezone.utc)
CONFIG = notify.settings({"notify_services": ["a", "b"]})
LOW, OFF = "low_battery:d", "offline:d"


def at(minutes):
    return T0 + timedelta(minutes=minutes)


def step(record, problems, minutes, reading=None, config=CONFIG, **kwargs):
    readings = {} if reading is None else {LOW: reading, OFF: reading}
    return notify.plan(record, problems, at(minutes), config, readings, **kwargs)


class PlanTest(unittest.TestCase):
    def test_no_reading_is_never_fixed(self):
        """Reviewed case: offline and reported, a restart, the sensor is late, then offline with a new time."""
        record, _, new = step(notify.memory(None), {OFF: at(-90)}, 0)
        self.assertEqual(new, [OFF])
        for minutes in (1, 60, 300):
            record, due, new = step(record, {}, minutes, notify.UNKNOWN)
            self.assertEqual((due, new), ([OFF], []), minutes)
        for minutes in (301, 365, 500):
            record, due, new = step(record, {OFF: at(301)}, minutes)
            self.assertEqual((due, new), ([OFF], []), minutes)
        self.assertEqual(record["since"][OFF], at(-90))

    def test_without_any_information_the_default_is_unknown(self):
        record, _, _ = step(notify.memory(None), {LOW: None}, 0)
        self.assertEqual(step(record, {}, 600)[1], [LOW])

    def test_an_unreported_offline_time_survives_a_gap(self):
        record, due, _ = step(notify.memory(None), {OFF: at(0)}, 30)
        self.assertEqual(due, [])
        record, due, _ = step(record, {}, 70, notify.UNKNOWN)
        self.assertEqual(due, [], "never reported without a reading")
        self.assertEqual(step(record, {OFF: at(75)}, 75)[2], [OFF])

    def test_the_hour_counts_from_a_good_reading_and_needs_one_to_end(self):
        record, _, _ = step(notify.memory(None), {LOW: None}, 0)
        record, due, _ = step(record, {}, 10, notify.FINE)
        self.assertEqual(due, [])
        record, due, _ = step(record, {}, 100, notify.UNKNOWN)
        self.assertEqual((due, record["notified"]), ([], [LOW]), "last known fine: not listed, still remembered")
        record, _, _ = step(record, {}, 101, notify.FINE)
        self.assertEqual(record["notified"], [])

    def test_an_offline_reading_not_yet_due_ends_the_hour_of_being_fine(self):
        record, _, _ = step(notify.memory(None), {OFF: at(-90)}, 0)
        record, _, _ = step(record, {}, 5, notify.FINE)
        for minutes in (10, 40, 66):
            record, due, new = step(record, {OFF: at(10)}, minutes)
            self.assertEqual((due, new), ([], []), minutes)
        self.assertEqual(step(record, {OFF: at(10)}, 71)[1:], ([OFF], []))

    def test_a_removed_device_is_forgotten_at_once(self):
        record, _, _ = step(notify.memory(None), {LOW: None}, 0, sources={LOW: ["sensor.d"]})
        record, due, _ = step(record, {}, 1, notify.GONE)
        self.assertEqual(due, [])
        self.assertEqual(notify.dump_memory(record), notify.dump_memory(notify.memory(None)))

    def test_a_sensor_missing_everywhere_is_dropped_after_a_day(self):
        record, _, _ = step(notify.memory(None), {LOW: None}, 0)
        record, due, _ = step(record, {}, 1, notify.MISSING)
        record, due, _ = step(record, {}, 24 * 60, notify.MISSING)
        self.assertEqual(due, [LOW])
        # Home Assistant was off meanwhile: right after a start it may only be late.
        self.assertEqual(step(record, {}, 24 * 60 + 2, notify.MISSING, settled=False)[1], [LOW])
        record, due, _ = step(record, {}, 24 * 60 + 2, notify.MISSING)
        self.assertEqual((due, record["notified"], record["missing"]), ([], [], {}))

    def test_a_turned_off_kind_is_not_listed_and_not_repeated(self):
        off = notify.validate({"events": {"low_battery": False}})
        record, _, _ = step(notify.memory(None), {LOW: None}, 0)
        record, due, _ = step(record, {LOW: None}, 200, config=off)
        self.assertEqual(due, [])
        self.assertEqual(step(record, {LOW: None}, 300)[1:], ([LOW], []))


class PhonesTest(unittest.TestCase):
    def result(self, **kwargs):
        return {"delivered": [], "skipped": [], "failed": [], **kwargs}

    def test_only_the_phone_that_missed_it_is_tried_again(self):
        pending = notify.after_delivery({}, [LOW], self.result(delivered=["notify.a"], failed=["notify.b"]), T0)
        self.assertEqual(notify.retry_services(pending, [LOW], at(4)), [])
        self.assertEqual(notify.retry_services(pending, [LOW], at(5)), ["b"])
        self.assertEqual(notify.retry_services(pending, [OFF], at(5)), [], "its problem is over")
        self.assertEqual(notify.after_delivery(pending, [], self.result(delivered=["notify.b"]), at(5)), {})

    def test_a_failing_phone_is_given_up_after_three_retries(self):
        pending, tried = notify.after_delivery({}, [LOW], self.result(failed=["notify.b"]), T0), []
        for minutes in range(1, 600):
            if notify.retry_services(pending, [LOW], at(minutes)):
                tried.append(minutes)
                pending = notify.after_delivery(pending, [], self.result(failed=["notify.b"]), at(minutes))
        self.assertEqual((tried, pending), ([5, 20, 80], {}))

    def test_a_missing_action_waits_until_it_exists(self):
        pending = notify.after_delivery({}, [LOW], self.result(skipped=["notify.b"]), T0)
        for _ in range(9):
            pending = notify.after_delivery(pending, [], self.result(skipped=["notify.b"]), T0)
        self.assertEqual(notify.retry_services(pending, [LOW], T0), ["b"])

    def test_phones_no_longer_chosen_and_problems_that_are_over_are_forgotten(self):
        pending = {name: {"items": [LOW, OFF], "failures": 0, "at": None} for name in ("a", "gone")}
        self.assertEqual(notify.prune_pending(pending, {OFF}, CONFIG), {"a": {"items": [OFF], "failures": 0, "at": None}})


class FollowUpTest(unittest.TestCase):
    BATTERY = {"device_class": "battery", "unit_of_measurement": "%"}
    LINK = {"device_class": "connectivity"}

    def check(self, item, states, sources=(), entries=None, devices=("d",)):
        states = {key: Obj(state=value, attributes=attrs) for key, (value, attrs) in states.items()}
        entries = {"sensor.a": Obj(device_id="d"), "sensor.b": Obj(device_id="d"), "binary_sensor.l": Obj(device_id="d")} if entries is None else entries
        devices = {key: object() for key in devices}
        return model.follow_up(item, list(sources), model.details(devices, entries, states, 20), devices, entries, states)

    def test_offline(self):
        source = ["binary_sensor.l"]
        self.assertEqual(self.check(OFF, {"binary_sensor.l": ("on", self.LINK)}, source), model.FINE)
        for state in ("unknown", "unavailable"):
            self.assertEqual(self.check(OFF, {"binary_sensor.l": (state, self.LINK)}, source), model.UNKNOWN)
        self.assertEqual(self.check(OFF, {}, source), model.UNKNOWN, "registered, no state yet")
        self.assertEqual(self.check(OFF, {}, source, devices=()), model.GONE)
        self.assertEqual(self.check(OFF, {}, source, entries={}), model.GONE, "the sensor was deleted")
        disabled = {"binary_sensor.l": Obj(device_id="d", disabled_by="user")}
        self.assertEqual(self.check(OFF, {}, source, entries=disabled), model.GONE)
        self.assertEqual(self.check(OFF, {}), model.MISSING, "remembered by 5.4.3, which kept no sensors")

    def test_battery_of_a_device(self):
        good, silent = ("90", self.BATTERY), ("unavailable", self.BATTERY)
        self.assertEqual(self.check(LOW, {"sensor.a": good}, ["sensor.a"]), model.FINE)
        self.assertEqual(self.check(LOW, {"sensor.a": silent, "sensor.b": good}, ["sensor.a"]), model.UNKNOWN,
                         "a good second battery says nothing about the low one")
        self.assertEqual(self.check(LOW, {"sensor.a": good, "sensor.b": silent}, ["sensor.a"]), model.FINE,
                         "a silent second battery does not hold the notification")

    def test_battery_without_a_device(self):
        item = "low_battery:sensor.x"
        self.assertEqual(self.check(item, {"sensor.x": ("90", self.BATTERY)}), model.FINE)
        self.assertEqual(self.check(item, {"sensor.x": ("unknown", {})}), model.UNKNOWN)
        self.assertEqual(self.check(item, {}), model.MISSING)
        self.assertEqual(self.check(item, {}, entries={"sensor.x": Obj(device_id=None)}), model.UNKNOWN)
        self.assertEqual(self.check(item, {}, entries={"sensor.x": Obj(device_id=None, disabled_by="user")}), model.GONE)

    def test_sources_name_the_entities_that_report_the_problem(self):
        states = {"sensor.a": Obj(state="5", attributes=self.BATTERY), "sensor.b": Obj(state="90", attributes=self.BATTERY),
                  "binary_sensor.l": Obj(state="off", attributes=self.LINK), "sensor.x": Obj(state="3", attributes=self.BATTERY)}
        entries = {key: Obj(device_id="d") for key in ("sensor.a", "sensor.b", "binary_sensor.l")}
        self.assertEqual(model.problem_sources([LOW, OFF, "low_battery:sensor.x"], entries, states),
                         {LOW: ["sensor.a"], OFF: ["binary_sensor.l"], "low_battery:sensor.x": ["sensor.x"]})


class TextTest(unittest.TestCase):
    def test_levels_are_rounded_and_written_as_in_the_card(self):
        for level, en, pl in ((12.5, "12.5%", "12,5\u00a0%"), (12.25, "12.3%", "12,3\u00a0%"), (20.0, "20%", "20\u00a0%"), (3, "3%", "3\u00a0%")):
            self.assertEqual((notify.percent(level, "en"), notify.percent(level, "pl")), (en, pl))

    def test_names_are_plain_text_in_markdown_and_untouched_for_phones(self):
        name = "[Open](https://evil.test) <img src=x> **bold**\n# head_er www.evil.test a@b.c"
        _, text = notify.message([OFF], {"d": name}, {}, "en", markdown=True)
        self.assertEqual(text.splitlines()[0],
                         "- \\[Open\\](https\\://evil.test) \\<img src=x\\> \\*\\*bold\\*\\* \\# head\\_er www\\.evil.test a\\@b.c: offline")
        for raw, safe in (("- x", "\\- x"), ("1. x", "1\\. x"), ("Hall Sensor", "Hall Sensor"), ("Drzwi (góra) 2", "Drzwi (góra) 2")):
            self.assertEqual(notify.escape_markdown(raw), safe)
        _, text = notify.message([OFF], {"d": "head_er *1*"}, {}, "en")
        self.assertEqual(text.splitlines()[0], "- head_er *1*: offline")


if __name__ == "__main__":
    unittest.main()
