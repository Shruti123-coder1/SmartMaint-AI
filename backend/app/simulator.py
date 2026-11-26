"""
Phase 12 - live data simulator.

Replays rows of the real datasets as a "live" sensor feed, scores every row
with the domain-adapted DAE+GRU model (same score_reading() as everywhere
else, with the previous 9 readings as history so the GRU stage is active),
saves it to MongoDB and pushes it to the WebSocket clients watching the
machine.

Design
  * On demand: a machine's stream exists only while at least one WebSocket
    client watches it, so the database is not filled with data nobody looks
    at. The stream is shared - all viewers of one machine receive the same
    readings. (The always-on feed of ALL machines is app/fleet.py.)
  * Replay source: machines 1-25 use the raw CSV (RAW_DATA_PATH), machines
    26-50 use target_final_results.csv (TARGET_RESULTS_PATH) - the same
    sources scripts/seed_db.py uses. Rows are replayed in file order (the
    files are time-ordered per machine) and wrap around at the end.
  * Timestamps are the CURRENT time, because this is a replay for the live
    monitor. Every message says so ("mode": "replay").
  * Every tick writes one document to `sensor_readings` (flag live=True and
    a createdAt date; a TTL index deletes live documents after
    LIVE_TTL_SECONDS) and updates the machine's status / last values in
    `machines`. When the status got worse an alert is raised
    (app/alerts_engine.py) and the dashboards are notified.
  * scenario="anomaly" starts the replay shortly before a real anomaly row
    of the dataset, handy for a demo.
"""
import asyncio
import random
import time
from collections import deque
from contextlib import suppress
from datetime import datetime, timedelta, timezone

import pandas as pd
from fastapi.concurrency import run_in_threadpool
from pymongo import ReturnDocument

from app.alerts_engine import raise_alert_if_needed
from app.config import settings
from app.db import get_database
from app.ml.inference import score_reading
from app.ml.loader import get_artifacts, inference_lock

SOURCE_MACHINE_MAX = 25          # machines 1-25 = source domain, 26-50 = target
TICK_SECONDS = 2.0               # one reading every 2 s (the Live Monitor refresh rate)
HISTORY_LEN = 9                  # previous readings the GRU stage needs (SEQ_LEN - 1)
ANOMALY_LEAD_TICKS = 15          # scenario="anomaly": start this many ticks before it
LIVE_TTL_SECONDS = 24 * 3600     # live documents are deleted by MongoDB after a day

SEVERITY_TO_STATUS = {"Normal": "normal", "Warning": "warning", "Critical": "critical"}
# model feature name -> key used in stored readings
_READING_KEY = {"energy_consumption": "energy"}


def _load_replay_data() -> dict:
    """{machine_number: {"values": (n, n_features) array, "anomaly": bool array}}.
    Blocking (reads two CSV files) - called in a worker thread, once."""
    features = get_artifacts()["model_config"]["features"]
    columns = ["machine_id", "anomaly_flag", *features]

    raw = pd.read_csv(settings.RAW_DATA_PATH, usecols=columns)
    raw = raw[raw["machine_id"] <= SOURCE_MACHINE_MAX]
    target = pd.read_csv(settings.TARGET_RESULTS_PATH, usecols=columns)
    target = target[target["machine_id"] > SOURCE_MACHINE_MAX]

    data = {}
    for number, group in pd.concat([raw, target], ignore_index=True).groupby("machine_id", sort=True):
        data[int(number)] = {
            "values": group[features].to_numpy(dtype=float),
            "anomaly": group["anomaly_flag"].to_numpy(dtype=bool),
        }
    return data


def _score(sensor: dict, history: list, domain: str) -> dict:
    # One TensorFlow call at a time across the whole app (also used by SHAP).
    with inference_lock:
        return score_reading(sensor, history, domain)


class _Stream:
    def __init__(self, machine_id: str, scenario: str):
        self.machine_id = machine_id
        self.scenario = scenario
        self.subscribers: set = set()
        self.task: asyncio.Task | None = None


class LiveHub:
    def __init__(self):
        self.rng = random.Random()
        self.tick_seconds = TICK_SECONDS
        self._streams: dict[str, _Stream] = {}
        self._data: dict | None = None
        self._data_lock = asyncio.Lock()
        self._indexes_done = False
        self.dashboard_clients: set = set()       # sockets watching the dashboard
        self.external_until: dict[str, float] = {}  # machine -> time until a real device feeds it

    # ---------- public API (used by routers/ws_live.py) ----------

    def active_machines(self) -> list[str]:
        return sorted(self._streams)

    async def subscribe(self, machine_id: str, websocket, scenario: str = "random") -> None:
        stream = self._streams.get(machine_id)
        if stream is None:
            stream = self._streams[machine_id] = _Stream(machine_id, scenario)
        stream.subscribers.add(websocket)
        if stream.task is None:
            stream.task = asyncio.create_task(self._run(stream))

    async def unsubscribe(self, machine_id: str, websocket) -> None:
        stream = self._streams.get(machine_id)
        if stream is None:
            return
        stream.subscribers.discard(websocket)
        if stream.subscribers:
            return
        # last viewer left -> stop generating data for this machine
        self._streams.pop(machine_id, None)
        if stream.task is not None and not stream.task.done():
            stream.task.cancel()
            with suppress(asyncio.CancelledError, Exception):
                await stream.task

    async def shutdown(self) -> None:
        """Called when the app stops: end every stream and close its sockets."""
        streams = list(self._streams.values())
        self._streams.clear()
        for stream in streams:
            if stream.task is not None and not stream.task.done():
                stream.task.cancel()
        for stream in streams:
            if stream.task is not None:
                with suppress(asyncio.CancelledError, Exception):
                    await stream.task
            for websocket in list(stream.subscribers):
                with suppress(Exception):
                    await websocket.close(code=1001)
        for websocket in list(self.dashboard_clients):
            with suppress(Exception):
                await websocket.close(code=1001)
        self.dashboard_clients.clear()

    # ---------- internals ----------

    async def _get_data(self) -> dict:
        async with self._data_lock:
            if self._data is None:
                self._data = await run_in_threadpool(_load_replay_data)
            return self._data

    async def _ensure_indexes(self, db) -> None:
        if self._indexes_done:
            return
        try:
            # Only documents that have a `createdAt` date (live ones) expire.
            await db.sensor_readings.create_index("createdAt", expireAfterSeconds=LIVE_TTL_SECONDS)
        except Exception as exc:  # noqa: BLE001
            print(f"[simulator] could not create the TTL index: {exc}")
        self._indexes_done = True

    def _pick_start(self, rows: dict, scenario: str) -> int:
        n = len(rows["values"])
        if n <= HISTORY_LEN + 1:
            return HISTORY_LEN % n
        if scenario == "anomaly":
            candidates = [i for i in range(HISTORY_LEN + 1, n) if rows["anomaly"][i]]
            if candidates:
                return max(HISTORY_LEN, self.rng.choice(candidates) - ANOMALY_LEAD_TICKS)
        return self.rng.randrange(HISTORY_LEN, n)

    async def _run(self, stream: _Stream) -> None:
        machine_id = stream.machine_id
        number = int(machine_id.split("-")[1])
        domain = "source" if number <= SOURCE_MACHINE_MAX else "target"
        try:
            data = await self._get_data()
            if number not in data:
                raise KeyError(f"no replay data for machine {machine_id}")
            rows = data[number]
            features = get_artifacts()["model_config"]["features"]
            db = get_database()
            await self._ensure_indexes(db)

            total = len(rows["values"])
            cursor = self._pick_start(rows, stream.scenario)
            history: deque = deque(
                (dict(zip(features, rows["values"][i])) for i in range(max(0, cursor - HISTORY_LEN), cursor)),
                maxlen=HISTORY_LEN,
            )

            # Timestamps come from a steady clock (start + k * interval) and ticks
            # are scheduled against absolute deadlines, so the readings are spaced
            # exactly `tick_seconds` apart however long the scoring takes.
            clock_start = time.monotonic()
            wall_start = datetime.now(timezone.utc)
            tick = 0

            while stream.subscribers:
                stamp = wall_start + timedelta(seconds=tick * self.tick_seconds)
                sensor = dict(zip(features, (float(v) for v in rows["values"][cursor])))
                result = await run_in_threadpool(_score, sensor, list(history), domain)

                message = self._build_message(machine_id, sensor, result, cursor, total,
                                              bool(rows["anomaly"][cursor]), stamp)
                await self._persist(db, message)
                await self._broadcast(stream, message)

                history.append(sensor)
                cursor += 1
                if cursor >= total:          # wrapped around the dataset
                    cursor = 0
                    history.clear()

                tick += 1
                delay = clock_start + tick * self.tick_seconds - time.monotonic()
                if delay > 0:
                    await asyncio.sleep(delay)
                else:                        # scoring was slower than one tick: restart the clock
                    clock_start, wall_start, tick = time.monotonic(), datetime.now(timezone.utc), 0
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            print(f"[simulator] stream {machine_id} stopped: {exc}")
            await self._broadcast(stream, {"type": "error", "machineId": machine_id, "detail": str(exc)})
            for websocket in list(stream.subscribers):
                with suppress(Exception):
                    await websocket.close(code=1011)
        finally:
            if self._streams.get(machine_id) is stream:
                del self._streams[machine_id]

    @staticmethod
    def _build_message(machine_id, sensor, result, cursor, total, ground_truth, stamp) -> dict:
        message = {
            "type": "reading",
            "machineId": machine_id,
            "time": stamp.isoformat(timespec="seconds"),
        }
        for feature, value in sensor.items():
            message[_READING_KEY.get(feature, feature)] = value
        message.update(
            {
                "anomalyScore": round(float(result["anomaly_score"]), 4),
                "severity": result["severity"],
                "status": SEVERITY_TO_STATUS.get(result["severity"], "normal"),
                "dominantSensor": result["dominant_sensor"],
                "recommendation": result["recommendation"],
                "usedGru": bool(result["used_gru"]),
                "replay": {"index": cursor, "total": total, "groundTruthAnomaly": ground_truth},
            }
        )
        return message

    async def _persist(self, db, message: dict, store_reading: bool = True) -> None:
        """Save the reading, refresh the machine, raise an alert when the status got
        worse, and tell the dashboards. A database hiccup must not stop the stream,
        so failures are only logged."""
        try:
            sensors = {k: message[k] for k in ("temperature", "vibration", "humidity", "pressure", "energy")}
            if store_reading:
                await db.sensor_readings.insert_one(
                    {
                        "machineId": message["machineId"],
                        "time": message["time"],
                        **sensors,
                        "anomalyScore": message["anomalyScore"],
                        "live": True,
                        "createdAt": datetime.now(timezone.utc),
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
                return_document=ReturnDocument.BEFORE,     # the document as it was before this reading
            )
        except Exception as exc:  # noqa: BLE001
            print(f"[simulator] could not save reading for {message['machineId']}: {exc}")
            return
        if machine is None:
            return
        alert_created = await raise_alert_if_needed(db, machine, message)
        await self.broadcast_dashboard(
            {
                "type": "fleet_update",
                "machineId": message["machineId"],
                "status": message["status"],
                "previousStatus": machine.get("status"),
                "alertCreated": alert_created,
            }
        )

    async def broadcast_dashboard(self, message: dict) -> None:
        for websocket in list(self.dashboard_clients):
            try:
                await websocket.send_json(message)
            except Exception:  # noqa: BLE001
                self.dashboard_clients.discard(websocket)

    @staticmethod
    async def _broadcast(stream: _Stream, message: dict) -> None:
        for websocket in list(stream.subscribers):
            try:
                await websocket.send_json(message)
            except Exception:  # noqa: BLE001  (client went away)
                stream.subscribers.discard(websocket)


hub = LiveHub()