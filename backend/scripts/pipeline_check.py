"""
Self-test of app/pipeline.py + app/alerts_engine.py - needs NO MongoDB, NO TensorFlow, NO running server.

    python scripts/pipeline_check.py          (run from the backend/ folder)

It runs the real pipeline code against a tiny in-memory fake database and a fake model and checks:
timestamps (stale / duplicate / future / formats), missing-value filling, steady status (no flicker),
alerts and maintenance rules, the "Sensor offline" watchdog and its recovery, the fleet-fallback
rules, the Live Monitor feed, and ordering under concurrent requests. Prints PASS/FAIL per check.
"""
import asyncio
import os
import sys
import types
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

try:                                    # the real driver is installed with the backend; stub it only if absent
    import pymongo  # noqa: F401
except ImportError:
    stub = types.ModuleType("pymongo")
    stub.ReturnDocument = types.SimpleNamespace(BEFORE="before", AFTER="after")
    sys.modules["pymongo"] = stub
from pymongo import ReturnDocument  # noqa: E402

from app import alerts_engine  # noqa: E402
from app.pipeline import (  # noqa: E402
    BadReading, Pipeline, StaleReading, UnknownMachine, parse_timestamp, persist_reading, step_level,
)


# ----------------------------- fakes ---------------------------------

def _match(doc, flt):
    for key, cond in flt.items():
        value = doc.get(key)
        if isinstance(cond, dict):
            for op, arg in cond.items():
                if op == "$in" and value not in arg:
                    return False
                if op == "$ne" and value == arg:
                    return False
                if op == "$gte" and not (value is not None and value >= arg):
                    return False
        elif value != cond:
            return False
    return True


class Cursor:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, key, direction=1):
        self.docs = sorted(self.docs, key=lambda d: d.get(key), reverse=direction < 0)
        return self

    def limit(self, n):
        self.docs = self.docs[:n]
        return self

    async def to_list(self, length=None):
        return [dict(d) for d in (self.docs if length is None else self.docs[:length])]


class Collection:
    def __init__(self):
        self.docs = []
        self.fail_inserts = False

    def find(self, flt=None, proj=None):
        return Cursor([d for d in self.docs if _match(d, flt or {})])

    async def find_one(self, flt=None, proj=None):
        for d in self.docs:
            if _match(d, flt or {}):
                return dict(d)
        return None

    async def insert_one(self, doc):
        if self.fail_inserts:
            raise RuntimeError("database down")
        self.docs.append(dict(doc))

    @staticmethod
    def _apply(doc, update):
        for op, fields in update.items():
            for k, v in fields.items():
                if op == "$set":
                    doc[k] = v
                elif op == "$inc":
                    doc[k] = doc.get(k, 0) + v
                elif op == "$max":
                    doc[k] = max(doc.get(k, v), v)

    async def find_one_and_update(self, flt, update, projection=None, return_document=None, upsert=False):
        for d in self.docs:
            if _match(d, flt):
                before = dict(d)
                self._apply(d, update)
                return before if return_document == ReturnDocument.BEFORE else dict(d)
        if upsert:
            d = {k: v for k, v in flt.items() if not isinstance(v, dict)}
            self._apply(d, update)
            self.docs.append(d)
            return dict(d)
        return None

    async def update_one(self, flt, update, upsert=False):
        await self.find_one_and_update(flt, update, upsert=upsert)

    async def update_many(self, flt, update):
        n = 0
        for d in self.docs:
            if _match(d, flt):
                self._apply(d, update)
                n += 1
        return types.SimpleNamespace(modified_count=n)


class FakeDB:
    def __init__(self):
        self.cols = {}

    def __getattr__(self, name):
        return self.cols.setdefault(name, Collection())

    __getitem__ = __getattr__


class FakeHub:
    def __init__(self):
        self.demo = []
        self.dashboard = []
        self.feed = []
        self.index_calls = 0

    async def _ensure_indexes(self, db):
        self.index_calls += 1

    def active_machines(self):
        return list(self.demo)

    async def broadcast_dashboard(self, message):
        self.dashboard.append(message)

    async def publish_feed(self, machine_id, message):
        self.feed.append((machine_id, message))


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def fake_scorer_factory(log):
    async def scorer(sensor, history, domain):
        log.append((len(history), domain))
        t = sensor["temperature"]
        sev = "Critical" if t > 100 else "Warning" if t > 90 else "Normal"
        return {"anomaly_score": t / 100.0, "severity": sev, "dominant_sensor": "temperature",
                "recommendation": "Inspect temperature.", "used_gru": len(history) >= 9}
    return scorer


CFG = types.SimpleNamespace(
    INGEST_MAX_MISSING=2, INGEST_MAX_FUTURE_SECONDS=300.0, STATUS_ESCALATE_READINGS=1, STATUS_RECOVER_READINGS=3,
    MAINTENANCE_SUSTAIN_READINGS=3, FLEET_FALLBACK_AFTER_SECONDS=0.0, STALE_AFTER_SECONDS=120.0,
    SENSOR_INTERVAL_SECONDS=5.0, WATCHDOG_ENABLED=True, WATCHDOG_INTERVAL_SECONDS=15.0,
)


def build(cfg=None):
    db, hub, clock, log = FakeDB(), FakeHub(), Clock(), []
    for number in (1, 2, 30):
        db.machines.docs.append({"id": f"MCH-{number:03d}", "name": f"Machine {number}", "status": "normal",
                                 "lastReading": "2025-03-11T09:00:00+00:00", "temperature": 70.0, "vibration": 50.0,
                                 "humidity": 55.0, "pressure": 3.0, "energy": 2.5, "anomalyScore": 0.2})
    p = Pipeline(db_getter=lambda: db, scorer=fake_scorer_factory(log), hub_getter=lambda: hub,
                 cfg=cfg or types.SimpleNamespace(**vars(CFG)), mono=clock)
    return p, db, hub, clock, log


BASE = datetime.now(timezone.utc) - timedelta(seconds=1000)


def ts(n):
    return (BASE + timedelta(seconds=n)).isoformat(timespec="milliseconds")


def vals(temp=70.0, **over):
    v = {"temperature": temp, "vibration": 50.0, "humidity": 55.0, "pressure": 3.0, "energy_consumption": 2.5}
    v.update(over)
    return v


results = []


def check(name, condition, detail=""):
    results.append(bool(condition))
    print(("PASS  " if condition else "FAIL  ") + name + (f"   [{detail}]" if detail and not condition else ""))


async def raises(coro, exc):
    try:
        await coro
    except exc:
        return True
    except Exception as other:  # noqa: BLE001
        print("      got", repr(other))
        return False
    return False


# ----------------------------- checks --------------------------------

async def main():
    # --- pure helpers
    check("parse: Z suffix", parse_timestamp("2026-11-27T10:15:30Z") == datetime(2026, 11, 27, 10, 15, 30, tzinfo=timezone.utc))
    check("parse: 3-digit ms", parse_timestamp("2026-11-27T10:15:30.250+00:00").microsecond == 250000)
    check("parse: 1-digit fraction (py3.10 would reject it raw)", parse_timestamp("2026-11-27T10:15:30.5+00:00").microsecond == 500000)
    check("parse: naive = UTC", parse_timestamp("2026-11-27T10:15:30").tzinfo is not None)
    check("parse: offset converted to UTC", parse_timestamp("2026-11-27T12:15:30+02:00").hour == 10)
    check("parse: epoch ms", parse_timestamp(1795000000000).year >= 2026)
    check("parse: garbage -> BadReading", await raises(asyncio.sleep(0, parse_timestamp("yesterday")), BadReading) if False else _raises_sync(parse_timestamp, "yesterday"))
    state = (0, 0, 0, 0)
    seen = []
    for raw in [0, 2, 0, 0, 0, 1, 1, 1]:
        state = step_level(*state, raw, 1, 3)
        seen.append(state[0])
    check("step_level: up at once, down after 3 better readings (worst of the run)", seen == [0, 2, 2, 2, 0, 1, 1, 1], str(seen))

    # --- basic accept
    p, db, hub, clock, log = build()
    r = await p.process("mch-001", vals(), ts(0))
    check("accepts a normal reading (id is normalised)", r["status"] == "normal" and r["machineId"] == "MCH-001")
    check("reading stored", len(db.sensor_readings.docs) == 1 and db.sensor_readings.docs[0]["energy"] == 2.5)
    check("machine document updated", (await db.machines.find_one({"id": "MCH-001"}))["lastReading"].startswith(BASE.strftime("%Y-%m-%dT%H:%M:%S")))
    check("TTL index is ensured by the ingest path itself (works with FLEET_ENABLED=False)", hub.index_calls >= 1)
    check("dashboard notified", hub.dashboard and hub.dashboard[-1]["machineId"] == "MCH-001")
    check("Live Monitor feed notified with replay/usedGru fields", hub.feed and "replay" in hub.feed[-1][1] and "usedGru" in hub.feed[-1][1])
    await p.process("MCH-030", vals(), ts(0))
    check("machine 30 scored as target domain", log[-1][1] == "target" and log[0][1] == "source", str(log))
    check("unknown machine -> UnknownMachine", await raises(p.process("MCH-099", vals(), ts(1)), UnknownMachine))

    # --- timestamps
    check("same timestamp again -> StaleReading (409)", await raises(p.process("MCH-001", vals(), ts(0)), StaleReading))
    check("older timestamp -> StaleReading (409)", await raises(p.process("MCH-001", vals(), ts(-5)), StaleReading))
    check("newer timestamp accepted", (await p.process("MCH-001", vals(), ts(5)))["status"] == "normal")
    check("far-future timestamp -> BadReading (422)", await raises(p.process("MCH-001", vals(), (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()), BadReading))
    check("garbage timestamp -> BadReading (422)", await raises(p.process("MCH-001", vals(), "not a time"), BadReading))
    check("no timestamp = server time (accepted)", (await p.process("MCH-002", vals(), None))["machineId"] == "MCH-002")

    # --- missing values
    r = await p.process("MCH-001", {"temperature": 71.0, "vibration": 51.0, "humidity": None, "pressure": 3.1, "energy_consumption": 2.6}, ts(10))
    check("one missing value is filled from the last reading and reported", r["imputed"] == ["humidity"], str(r["imputed"]))
    check("three missing values -> BadReading", await raises(p.process("MCH-001", {"temperature": 71.0, "vibration": None, "humidity": None, "pressure": None, "energy_consumption": 2.6}, ts(11)), BadReading))
    check("NaN / absurd value -> BadReading", await raises(p.process("MCH-001", vals(1e9), ts(12)), BadReading))
    p2, *_ = build()
    p2._machines = {}
    db2 = p2._db()
    db2.machines.docs[0].pop("temperature")
    check("missing value with no earlier value -> BadReading", await raises(p2.process("MCH-001", {"temperature": None, "vibration": 50.0, "humidity": 55.0, "pressure": 3.0, "energy_consumption": 2.5}, ts(0)), BadReading))
    check("rejected readings were not stored", len(db.sensor_readings.docs) == 5, str(len(db.sensor_readings.docs)))

    # --- steady status, alerts, maintenance
    p, db, hub, clock, log = build()
    seq = [70, 105, 70, 70, 70, 70]             # normal, CRITICAL, then 4 normal
    statuses = []
    for i, t in enumerate(seq):
        statuses.append((await p.process("MCH-001", vals(t), ts(i)))["status"])
    check("status: worse at once, better only after 3 good readings", statuses == ["normal", "critical", "critical", "critical", "normal", "normal"], str(statuses))
    check("one critical -> exactly one alert", len([a for a in db.alerts.docs if a["failureType"] != alerts_engine.OFFLINE_FAILURE_TYPE]) == 1)
    check("one critical spike -> alert but NO maintenance item (it went away again)", len(db.maintenance_items.docs) == 0)

    p, db, hub, clock, log = build()
    for i in range(3):
        await p.process("MCH-001", vals(105), ts(i))
    check("3 critical readings in a row (sustained) -> maintenance item (risk high)", len(db.maintenance_items.docs) == 1 and db.maintenance_items.docs[0]["risk"] == "high")

    p, db, hub, clock, log = build()
    await p.process("MCH-002", vals(95), ts(0))
    check("one WARNING -> alert but NO maintenance item", len(db.alerts.docs) == 1 and len(db.maintenance_items.docs) == 0)
    await p.process("MCH-002", vals(95), ts(1))
    await p.process("MCH-002", vals(95), ts(2))
    check("3 abnormal readings in a row (sustained) -> maintenance item (risk medium)", len(db.maintenance_items.docs) == 1 and db.maintenance_items.docs[0]["risk"] == "medium")
    check("sustained warnings did not duplicate the alert", len(db.alerts.docs) == 1)
    await p.process("MCH-002", vals(105), ts(3))
    check("warning -> critical raises a NEW critical alert and upgrades the maintenance item", len(db.alerts.docs) == 2 and db.maintenance_items.docs[0]["risk"] == "high")
    check("GRU history grows by one reading each time", [h for h, _ in log] == [0, 1, 2, 3], str([h for h, _ in log]))

    # --- history length for the GRU
    p, db, hub, clock, log = build()
    for i in range(12):
        await p.process("MCH-001", vals(70 + i * 0.1), ts(i))
    check("GRU history is capped at 9 readings", [h for h, _ in log][-3:] == [9, 9, 9] and max(h for h, _ in log) == 9, str([h for h, _ in log]))

    # --- ordering under concurrency
    p, db, hub, clock, log = build()
    outcomes = await asyncio.gather(*[p.process("MCH-001", vals(70), ts(i)) for i in range(20)], return_exceptions=True)
    check("20 concurrent readings of one machine: all accepted in order", all(isinstance(o, dict) for o in outcomes), str([o for o in outcomes if not isinstance(o, dict)][:2]))
    times = [d["time"] for d in db.sensor_readings.docs]
    check("...and stored in timestamp order", times == sorted(times))
    outcomes = await asyncio.gather(*[p.process(m, vals(70), ts(100)) for m in ("MCH-001", "MCH-002", "MCH-030")])
    check("different machines are processed independently", len(outcomes) == 3)

    # --- watchdog: offline and recovery
    p, db, hub, clock, log = build()
    await p.process("MCH-001", vals(), ts(0))
    await p.process("MCH-002", vals(), ts(0))
    clock.t += 100
    check("sweep before the limit marks nobody", await p.sweep_offline() == [])
    await p.process("MCH-002", vals(), ts(100))            # MCH-002 keeps reporting
    clock.t += 60                                          # MCH-001 silent for 160 s > 120 s
    marked = await p.sweep_offline()
    check("silent machine is marked offline, the reporting one is not", marked == ["MCH-001"], str(marked))
    check("machine status -> idle", (await db.machines.find_one({"id": "MCH-001"}))["status"] == "idle")
    offline = [a for a in db.alerts.docs if a["failureType"] == "Sensor offline"]
    check("one 'Sensor offline' alert (warning, open)", len(offline) == 1 and offline[0]["severity"] == "warning" and offline[0]["status"] == "open")
    check("dashboard told about the idle machine", any(m["status"] == "idle" for m in hub.dashboard))
    clock.t += 60
    check("second sweep does not raise it again", await p.sweep_offline() == [] and len([a for a in db.alerts.docs if a["failureType"] == "Sensor offline"]) == 1)
    r = await p.process("MCH-001", vals(), ts(200))
    check("machine reports again -> status back to normal", r["status"] == "normal" and (await db.machines.find_one({"id": "MCH-001"}))["status"] == "normal")
    check("'Sensor offline' alert closes itself", [a for a in db.alerts.docs if a["failureType"] == "Sensor offline"][0]["status"] == "resolved")
    await p.process("MCH-001", vals(95), ts(201))
    check("real warning after recovery still alerts", len([a for a in db.alerts.docs if a["failureType"] not in ("Sensor offline",)]) == 1)

    # --- fleet fallback rules
    p, db, hub, clock, log = build()
    check("fleet feeds a machine nobody fed", p.fleet_should_skip("MCH-001") is False)
    await p.process("MCH-001", vals(), ts(0), source="fleet")
    check("fleet-fed machine is still the fleet's", p.fleet_should_skip("MCH-001") is False)
    await p.process("MCH-001", vals(), ts(1), source="ingest")
    check("after a real sensor reading the fleet leaves the machine alone", p.fleet_should_skip("MCH-001") is True)
    clock.t += 1000
    check("...even when the sensor went silent (watchdog reports it offline instead)", p.fleet_should_skip("MCH-001") is True)
    p.cfg.FLEET_FALLBACK_AFTER_SECONDS = 60.0
    check("with FLEET_FALLBACK_AFTER_SECONDS the fleet takes a silent machine back", p.fleet_should_skip("MCH-001") is False)
    p.cfg.FLEET_FALLBACK_AFTER_SECONDS = 0.0
    hub.demo = ["MCH-002"]
    check("Live Monitor demo stream blocks the fleet", p.fleet_should_skip("MCH-002") is True)
    r = await p.process("MCH-002", vals(), ts(0))
    check("ingest for a demo-streamed machine is skipped (not an error)", r.get("skipped") is True)
    hub.demo = []

    # --- fleet -> sensor switch (device clock differs from the server's)
    p, db, hub, clock, log = build()
    await p.process("MCH-001", vals(), ts(500), source="fleet")
    r = await p.process("MCH-001", vals(), ts(100), source="ingest")
    check("first sensor reading is not 'stale' against the fleet's timeline", r["machineId"] == "MCH-001")
    check("...but within the sensor's own timeline stale is still refused", await raises(p.process("MCH-001", vals(), ts(100), source="ingest"), StaleReading))

    # --- restart: state restored from the database
    p, db, hub, clock, log = build()
    for i in range(3):
        await p.process("MCH-001", vals(), ts(i))
    p_new = Pipeline(db_getter=lambda: db, scorer=fake_scorer_factory(log), hub_getter=lambda: hub, cfg=types.SimpleNamespace(**vars(CFG)), mono=clock)
    check("after a restart an old timestamp is still refused", await raises(p_new.process("MCH-001", vals(), ts(1)), StaleReading))
    log.clear()
    await p_new.process("MCH-001", vals(), ts(10))
    check("after a restart the GRU history is rebuilt from the database", log and log[0][0] == 3, str(log))

    # --- a lastReading in the future (old test data / wrong clock) must not block the machine
    p, db, hub, clock, log = build()
    db.machines.docs[0]["lastReading"] = (datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)).isoformat()
    r = await p.process("MCH-001", vals(), ts(0))
    check("a lastReading 5.5 h in the future in the database does not cause 409s", r["machineId"] == "MCH-001")

    # --- outage replay: buffered readings arrive oldest first
    p, db, hub, clock, log = build()
    ok = [await p.process("MCH-001", vals(), ts(i * 5)) for i in range(10)]
    check("buffered readings in original order are all accepted", len(ok) == 10)

    # --- database trouble must not crash the pipeline
    p, db, hub, clock, log = build()
    db.sensor_readings.fail_inserts = True
    r = await p.process("MCH-001", vals(), ts(0))
    check("a failing database does not break processing", r["status"] == "normal")
    check("persist_reading returns None on failure", await persist_reading(db, {"machineId": "MCH-001", "time": ts(1), "temperature": 1, "vibration": 1, "humidity": 1, "pressure": 1, "energy": 1, "anomalyScore": 0.1, "status": "normal"}, True, hub) is None)

    passed = sum(results)
    print(f"\n{passed}/{len(results)} checks passed")
    return passed == len(results)


def _raises_sync(fn, *args):
    try:
        fn(*args)
    except BadReading:
        return True
    return False


if __name__ == "__main__":
    ok = asyncio.run(main())
    sys.exit(0 if ok else 1)