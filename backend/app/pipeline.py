"""
The ONE processing pipeline for every sensor reading.

    sensor_sim.py / real device --HTTP--> POST /ingest/{machine}  --+
    fleet engine (replay fallback for machines nobody feeds)  ------+--> Pipeline.process()
    (Live Monitor "Near an anomaly" demo uses persist_reading only)

Pipeline.process() does, per reading and in this order:

  1. checks the machine exists                          (UnknownMachine  -> HTTP 404)
  2. reads the timestamp; rejects old / duplicate ones  (StaleReading    -> HTTP 409)
                          and far-future ones           (BadReading      -> HTTP 422)
  3. fills a few missing sensor values from the machine's last reading, remembers which
  4. scores it with the DAE+GRU model (previous 9 readings of the machine = GRU history)
  5. keeps the status steady: it gets worse at once, but only gets better after
     STATUS_RECOVER_READINGS better readings in a row (no flicker, fewer repeated alerts)
  6. saves it (sensor_readings, machines), raises alerts / maintenance, pushes the
     dashboard WebSocket, and pushes the reading to the Live Monitor of that machine

Because everything goes through here, the Dashboard, Alerts, Maintenance and the Live
Monitor always show the same data, whether it came from a sensor or from the replay.

Background watchdog (start_watchdog): a machine that was seen but then stays silent
for STALE_AFTER_SECONDS is set to "idle" and gets a "Sensor offline" alert; the alert
closes by itself when the machine reports again.

This module has no FastAPI import, so it can be tested with a fake database.
"""
import asyncio
import math
import re
import time
from collections import deque
from datetime import datetime, timedelta, timezone

from pymongo import ReturnDocument

from app.alerts_engine import raise_alert_if_needed, raise_offline_alert, resolve_offline_alerts

FEATURES = ["temperature", "vibration", "humidity", "pressure", "energy_consumption"]
READING_KEY = {"energy_consumption": "energy"}            # model feature name -> key used in stored readings
STORE_KEYS = ("temperature", "vibration", "humidity", "pressure", "energy")
SOURCE_MACHINE_MAX = 25                                   # machines 1-25 = source domain, 26-50 = target
HISTORY_LEN = 9                                           # previous readings the GRU stage needs (SEQ_LEN - 1)
MAX_ABS_VALUE = 1e6                                       # anything bigger is a sensor/wire error, not a reading
LIVE_TTL_SECONDS = 24 * 3600

LEVEL = {"normal": 0, "warning": 1, "critical": 2}
LEVEL_NAME = ["normal", "warning", "critical"]
LEVEL_TITLE = ["Normal", "Warning", "Critical"]
SEVERITY_TO_STATUS = {"Normal": "normal", "Warning": "warning", "Critical": "critical"}


# ---------------------------------------------------------------------------
# Errors (the ingest router turns them into HTTP codes)
# ---------------------------------------------------------------------------

class PipelineError(Exception):
    pass


class UnknownMachine(PipelineError):          # -> 404
    pass


class StaleReading(PipelineError):            # -> 409
    pass


class BadReading(PipelineError):              # -> 422
    pass


# ---------------------------------------------------------------------------
# Small pure helpers (easy to unit-test)
# ---------------------------------------------------------------------------

_FRACTION = re.compile(r"(\.\d+)")


def parse_timestamp(value):
    """ISO-8601 text (with 'Z' or an offset, any number of fraction digits), or epoch
    seconds / milliseconds -> timezone-aware UTC datetime. None -> None.
    Written to work on Python 3.10 too (its fromisoformat is strict)."""
    if value is None:
        return None
    if isinstance(value, bool):
        raise BadReading("timestamp has an invalid type")
    if isinstance(value, (int, float)):
        if not math.isfinite(value):
            raise BadReading("timestamp is not a finite number")
        seconds = value / 1000.0 if abs(value) > 1e11 else float(value)
        try:
            return datetime.fromtimestamp(seconds, tz=timezone.utc)
        except (OverflowError, OSError, ValueError):
            raise BadReading("timestamp is out of range")
    text = str(value).strip()
    if not text:
        return None
    if text[-1] in "zZ":
        text = text[:-1] + "+00:00"
    text = _FRACTION.sub(lambda m: (m.group(1) + "000000")[:7], text, count=1)
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        raise BadReading(f"timestamp '{value}' is not ISO-8601 (e.g. 2026-11-27T10:15:30.250+00:00)")
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def step_level(level, up_run, down_run, down_max, raw, escalate_n, recover_n):
    """Status stability. level/raw are 0 normal, 1 warning, 2 critical.

    * raw worse than level   -> after `escalate_n` such readings in a row the level becomes raw
    * raw better than level  -> after `recover_n` such readings in a row the level drops to the
                                worst raw level seen in that run (so it goes critical -> warning
                                -> normal one honest step at a time)
    * raw == level           -> counters reset
    """
    if raw > level:
        up_run += 1
        down_run, down_max = 0, 0
        if up_run >= max(1, escalate_n):
            level, up_run = raw, 0
    elif raw < level:
        up_run = 0
        down_run += 1
        down_max = max(down_max, raw)
        if down_run >= max(1, recover_n):
            level, down_run, down_max = down_max, 0, 0
    else:
        up_run, down_run, down_max = 0, 0, 0
    return level, up_run, down_run, down_max


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


# ---------------------------------------------------------------------------
# Saving a scored reading (shared by the pipeline and the Live Monitor demo stream)
# ---------------------------------------------------------------------------

def _default_hub():
    from app.simulator import hub
    return hub


async def persist_reading(db, message: dict, store_reading: bool = True, hub=None):
    """Save the reading, refresh the machine, raise an alert when the status is
    Warning/Critical, and tell the dashboards. A database hiccup must not stop the
    stream, so failures are only logged. Returns None when nothing was saved."""
    hub = hub or _default_hub()
    try:
        sensors = {k: message[k] for k in STORE_KEYS}
        if store_reading:
            await db.sensor_readings.insert_one(
                {
                    "machineId": message["machineId"],
                    "time": message["time"],
                    **sensors,
                    "anomalyScore": message["anomalyScore"],
                    "live": True,
                    "createdAt": datetime.now(timezone.utc),     # the TTL index deletes live readings after a day
                }
            )
        machine = await db.machines.find_one_and_update(
            {"id": message["machineId"]},
            {"$set": {
                "status": message["status"],
                "lastReading": message["time"],
                "anomalyScore": message["anomalyScore"],
                **sensors,
            }},
            projection={"_id": 0, "id": 1, "name": 1, "status": 1},
            return_document=ReturnDocument.BEFORE,              # the document as it was before this reading
        )
    except Exception as exc:  # noqa: BLE001
        print(f"[pipeline] could not save reading for {message.get('machineId')}: {exc}")
        return None
    if machine is None:
        return None
    alert_created = await raise_alert_if_needed(db, machine, message)
    await hub.broadcast_dashboard(
        {
            "type": "fleet_update",
            "machineId": message["machineId"],
            "status": message["status"],
            "previousStatus": machine.get("status"),
            "alertCreated": alert_created,
        }
    )
    return {"alertCreated": alert_created, "previousStatus": machine.get("status")}


# ---------------------------------------------------------------------------
# Per-machine memory
# ---------------------------------------------------------------------------

class MachineState:
    def __init__(self):
        self.lock = asyncio.Lock()                 # readings of ONE machine are processed one at a time, in order
        self.loaded = False
        self.history = deque(maxlen=HISTORY_LEN)   # previous readings (model feature names) for the GRU
        self.last_ts = None                        # timestamp of the newest accepted reading
        self.last_source = None
        self.last_values = {}                      # newest value of every sensor (fills missing values)
        self.level = 0                             # steady status: 0 normal, 1 warning, 2 critical
        self.up_run = 0
        self.down_run = 0
        self.down_max = 0
        self.abnormal_run = 0                      # consecutive readings that were warning/critical
        self.last_seen = None                      # time.monotonic() of the newest reading
        self.externally_seen = False               # fed by a real sensor at least once since start-up
        self.last_external = None
        self.offline = False


class Pipeline:
    def __init__(self, db_getter=None, scorer=None, hub_getter=None, cfg=None, mono=None, utcnow=None):
        self._db_getter = db_getter
        self._scorer = scorer
        self._hub_getter = hub_getter
        self._cfg = cfg
        self._mono = mono or time.monotonic
        self._utcnow = utcnow or (lambda: datetime.now(timezone.utc))
        self.states: dict = {}
        self._machines: dict = {}
        self._machines_loaded_at = None
        self._watchdog_task = None
        self._stats = {"n": 0, "score": 0.0, "save": 0.0, "worst": 0.0}

    # ----- dependencies (resolved lazily so tests can inject fakes) -----

    @property
    def cfg(self):
        if self._cfg is None:
            from app.config import settings
            self._cfg = settings
        return self._cfg

    def _db(self):
        if self._db_getter is not None:
            return self._db_getter()
        from app.db import get_database
        return get_database()

    def _hub(self):
        return self._hub_getter() if self._hub_getter is not None else _default_hub()

    async def _score(self, sensor: dict, history: list, domain: str) -> dict:
        if self._scorer is not None:
            return await self._scorer(sensor, history, domain)
        from fastapi.concurrency import run_in_threadpool
        from app.simulator import _score          # takes the TensorFlow lock
        return await run_in_threadpool(_score, sensor, history, domain)

    # ----- machine registry / state -----

    def _state(self, machine_id: str) -> MachineState:
        st = self.states.get(machine_id)
        if st is None:
            st = self.states[machine_id] = MachineState()
        return st

    async def _machine(self, machine_id: str) -> dict:
        doc = self._machines.get(machine_id)
        if doc is None:
            now = self._mono()
            # an unknown id re-reads the list at most every 5 s (a wrong id must not hammer the database)
            if self._machines_loaded_at is None or now - self._machines_loaded_at >= 5.0:
                docs = await self._db().machines.find({}, {"_id": 0, "id": 1, "name": 1}).to_list(length=None)
                self._machines = {d["id"]: d for d in docs}
                self._machines_loaded_at = now
                doc = self._machines.get(machine_id)
        if doc is None:
            raise UnknownMachine(f"Machine '{machine_id}' not found.")
        return doc

    async def _bootstrap(self, st: MachineState, machine_id: str) -> None:
        """First reading of a machine since the server started: restore what the database knows."""
        if st.loaded:
            return
        db = self._db()
        doc = await db.machines.find_one({"id": machine_id}, {"_id": 0}) or {}
        try:
            st.last_ts = parse_timestamp(doc.get("lastReading"))
        except BadReading:
            st.last_ts = None
        if st.last_ts is not None and st.last_ts > self._utcnow() + timedelta(seconds=self.cfg.INGEST_MAX_FUTURE_SECONDS):
            # a "last reading" far in the future (old test data / wrong clock) must not block every new reading
            print(f"[pipeline] {machine_id}: stored lastReading {st.last_ts.isoformat()} is in the future - ignored")
            st.last_ts = None
        for feature in FEATURES:
            value = doc.get(READING_KEY.get(feature, feature))
            if _is_number(value):
                st.last_values[feature] = float(value)
        st.level = LEVEL.get(doc.get("status"), 0)             # "idle" (offline) counts as normal
        rows = await (
            db.sensor_readings.find({"machineId": machine_id}, {"_id": 0}).sort("time", -1).limit(HISTORY_LEN)
        ).to_list(length=HISTORY_LEN)
        for row in reversed(rows):
            entry = {f: row.get(READING_KEY.get(f, f)) for f in FEATURES}
            if all(_is_number(v) for v in entry.values()):
                st.history.append({f: float(v) for f, v in entry.items()})
        st.loaded = True

    def _complete(self, st: MachineState, values: dict):
        """-> (full sensor dict, names of the values that had to be filled in)"""
        cfg = self.cfg
        sensor, imputed = {}, []
        for feature in FEATURES:
            value = values.get(feature)
            if value is not None and not isinstance(value, bool) and _is_number(value):
                if abs(value) > MAX_ABS_VALUE:
                    raise BadReading(f"{feature} = {value} is not a plausible sensor value")
                sensor[feature] = float(value)
                continue
            if feature in st.last_values:
                sensor[feature] = st.last_values[feature]
                imputed.append(READING_KEY.get(feature, feature))
            else:
                raise BadReading(f"{READING_KEY.get(feature, feature)} is missing and this machine has no earlier value")
        if len(imputed) > cfg.INGEST_MAX_MISSING:
            raise BadReading(f"too many sensor values missing ({', '.join(imputed)})")
        return sensor, imputed

    # ----- the pipeline -----

    async def process(self, machine_id, values: dict, timestamp=None, *, source: str = "ingest",
                      replay: dict = None, ground_truth: bool = False, store_reading: bool = True) -> dict:
        cfg = self.cfg
        machine_id = str(machine_id).strip().upper()
        machine = await self._machine(machine_id)
        hub = self._hub()
        if machine_id in hub.active_machines():
            # the Live Monitor demo stream is driving this machine right now
            return {"machineId": machine_id, "skipped": True, "reason": "demo stream active on this machine"}
        ts_in = parse_timestamp(timestamp)
        ensure_indexes = getattr(hub, "_ensure_indexes", None)
        if ensure_indexes is not None:
            await ensure_indexes(self._db())       # the 24 h TTL index on live readings (no-op after the first call)
        try:
            number = int(machine_id.split("-")[1])
        except (IndexError, ValueError):
            raise UnknownMachine(f"Machine '{machine_id}' not found.")
        domain = "source" if number <= SOURCE_MACHINE_MAX else "target"

        st = self._state(machine_id)
        async with st.lock:
            await self._bootstrap(st, machine_id)
            now = self._utcnow()
            ts = ts_in or now
            if ts > now + timedelta(seconds=cfg.INGEST_MAX_FUTURE_SECONDS):
                raise BadReading("timestamp is too far in the future (check the device clock)")
            # a different source (fleet <-> sensor) has its own clock: only compare within one source
            if st.last_ts is not None and ts <= st.last_ts and (st.last_source is None or st.last_source == source):
                raise StaleReading(f"reading at {ts.isoformat(timespec='milliseconds')} is not newer than the last one "
                                   f"({st.last_ts.isoformat(timespec='milliseconds')})")

            sensor, imputed = self._complete(st, values)
            started = time.perf_counter()
            result = await self._score(sensor, list(st.history), domain)
            took = time.perf_counter() - started
            if took > 1.0:
                print(f"[pipeline] slow scoring for {machine_id}: {took * 1000:.0f} ms "
                      f"(the model is the bottleneck - raise the sensor interval or check CPU load)")

            raw_status = SEVERITY_TO_STATUS.get(result.get("severity"), "normal")
            raw_level = LEVEL[raw_status]
            st.level, st.up_run, st.down_run, st.down_max = step_level(
                st.level, st.up_run, st.down_run, st.down_max, raw_level,
                cfg.STATUS_ESCALATE_READINGS, cfg.STATUS_RECOVER_READINGS,
            )
            st.abnormal_run = st.abnormal_run + 1 if raw_level >= 1 else 0

            message = {
                "type": "reading",
                "machineId": machine_id,
                "time": ts.isoformat(timespec="milliseconds"),
                **{READING_KEY.get(f, f): v for f, v in sensor.items()},
                "anomalyScore": round(float(result["anomaly_score"]), 4),
                "severity": LEVEL_TITLE[st.level],
                "status": LEVEL_NAME[st.level],
                "rawSeverity": LEVEL_TITLE[raw_level],
                "dominantSensor": result.get("dominant_sensor"),
                "recommendation": result.get("recommendation"),
                "usedGru": bool(result.get("used_gru")),
                "replay": {
                    "index": int((replay or {}).get("index", 0)),
                    "total": int((replay or {}).get("total", 0)),
                    "groundTruthAnomaly": bool(ground_truth),
                },
                "source": source,
                "imputed": imputed,
                "sustained": st.abnormal_run >= cfg.MAINTENANCE_SUSTAIN_READINGS,
            }

            save_started = time.perf_counter()
            await persist_reading(self._db(), message, store_reading=store_reading, hub=hub)
            self._note_timing(took, time.perf_counter() - save_started)

            st.history.append(sensor)
            st.last_ts = ts
            st.last_source = source
            st.last_values = dict(sensor)
            st.last_seen = self._mono()
            if source == "ingest":
                st.externally_seen = True
                st.last_external = st.last_seen
            if st.offline:
                st.offline = False
                await resolve_offline_alerts(self._db(), machine_id)

        await hub.publish_feed(machine_id, message)            # Live Monitor viewers of this machine
        return {
            "machineId": machine_id,
            "time": message["time"],
            "status": message["status"],
            "severity": message["severity"],
            "rawSeverity": message["rawSeverity"],
            "anomalyScore": message["anomalyScore"],
            "dominantSensor": message["dominantSensor"],
            "recommendation": message["recommendation"],
            "usedGru": message["usedGru"],
            "imputed": imputed,
            "name": machine.get("name"),
        }

    def _note_timing(self, score_seconds: float, save_seconds: float) -> None:
        """Every 100 readings print where the time goes (score = waiting for the model + the model; save = database)."""
        st = self._stats
        st["n"] += 1
        st["score"] += score_seconds
        st["save"] += save_seconds
        st["worst"] = max(st["worst"], score_seconds + save_seconds)
        if st["n"] >= 100:
            print(f"[pipeline] last 100 readings: model avg {st['score'] * 10:.0f} ms | database avg {st['save'] * 10:.0f} ms "
                  f"| slowest {st['worst'] * 1000:.0f} ms")
            self._stats = {"n": 0, "score": 0.0, "save": 0.0, "worst": 0.0}

    # ----- helpers used by the fleet engine / demo stream -----

    async def prime(self, machine_id: str, history_rows: list) -> None:
        """Fleet engine: start (or restart after the dataset wrapped) from this GRU history."""
        st = self._state(machine_id)
        async with st.lock:
            await self._bootstrap(st, machine_id)
            st.history = deque(history_rows[-HISTORY_LEN:], maxlen=HISTORY_LEN)
            st.last_ts = None                      # a new replay position has its own time line

    def fleet_should_skip(self, machine_id: str) -> bool:
        """True when the fleet engine must leave this machine alone."""
        if machine_id in self._hub().active_machines():
            return True                            # Live Monitor demo stream
        st = self.states.get(machine_id)
        if st is None or not st.externally_seen:
            return False                           # nobody feeds it -> the fleet engine does
        fallback = self.cfg.FLEET_FALLBACK_AFTER_SECONDS
        if fallback <= 0:
            return True                            # a silent sensor is a fault: the watchdog reports it offline
        return self._mono() - st.last_external < fallback

    async def touch(self, machine_id: str) -> None:
        """The demo stream saved a reading for this machine: it is alive."""
        st = self._state(machine_id)
        st.last_seen = self._mono()
        if st.offline:
            st.offline = False
            await resolve_offline_alerts(self._db(), machine_id)

    # ----- background watchdog -----

    async def sweep_offline(self) -> list:
        """Mark machines that went silent. Returns the ids marked in this sweep."""
        cfg = self.cfg
        limit = max(cfg.STALE_AFTER_SECONDS, 3 * cfg.SENSOR_INTERVAL_SECONDS)
        marked = []
        hub = self._hub()
        for machine_id, st in list(self.states.items()):
            if st.offline or st.last_seen is None or machine_id in hub.active_machines():
                continue
            if self._mono() - st.last_seen <= limit:
                continue
            async with st.lock:                    # a reading may just have arrived
                silent = self._mono() - st.last_seen
                if st.offline or silent <= limit:
                    continue
                st.offline = True
                db = self._db()
                machine = self._machines.get(machine_id) or {"id": machine_id}
                try:
                    before = await db.machines.find_one_and_update(
                        {"id": machine_id}, {"$set": {"status": "idle"}},
                        projection={"_id": 0, "id": 1, "name": 1, "status": 1}, return_document=ReturnDocument.BEFORE,
                    )
                except Exception as exc:  # noqa: BLE001
                    print(f"[watchdog] could not mark {machine_id} idle: {exc}")
                    before = None
                created = await raise_offline_alert(db, before or machine, silent)
                await hub.broadcast_dashboard(
                    {"type": "fleet_update", "machineId": machine_id, "status": "idle",
                     "previousStatus": (before or {}).get("status"), "alertCreated": created}
                )
                marked.append(machine_id)
                print(f"[watchdog] {machine_id}: no data for {silent:.0f}s -> idle + 'Sensor offline' alert")
        return marked

    def start_watchdog(self) -> None:
        if self.cfg.WATCHDOG_ENABLED and self._watchdog_task is None:
            self._watchdog_task = asyncio.create_task(self._watchdog_loop())
            print(f"[watchdog] started - a silent machine is reported offline after "
                  f"{max(self.cfg.STALE_AFTER_SECONDS, 3 * self.cfg.SENSOR_INTERVAL_SECONDS):g} s")

    async def stop_watchdog(self) -> None:
        task, self._watchdog_task = self._watchdog_task, None
        if task is not None and not task.done():
            task.cancel()
            try:
                await task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass

    async def _watchdog_loop(self) -> None:
        while True:
            try:
                await asyncio.sleep(max(1.0, self.cfg.WATCHDOG_INTERVAL_SECONDS))
                await self.sweep_offline()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001  (the watchdog must never die)
                print(f"[watchdog] sweep failed: {exc}")


pipeline = Pipeline()