"""
Always-on fleet engine.

Without this, a machine only gets new readings while somebody has its Live
Monitor open, so the dashboard shows frozen values. The fleet engine runs from
server start-up to shutdown and gives EVERY machine (1-50) a new reading every
FLEET_CYCLE_SECONDS:

    dataset row  ->  DAE+GRU model score  ->  machines / sensor_readings in MongoDB
                 ->  alert + maintenance item when it got worse  ->  dashboard WebSocket

Machines that are being streamed by Live Monitor (LiveHub) or fed by a real
device (POST /ingest/reading) are skipped, so one machine never gets two feeds.
The dataset is replayed in file order (timestamps = now) and wraps around.
"""
import asyncio
import math
import time
from collections import deque
from contextlib import suppress
from datetime import datetime, timezone

from fastapi.concurrency import run_in_threadpool

from app.config import settings
from app.db import get_database
from app.ml.loader import get_artifacts
from app.simulator import HISTORY_LEN, _score, SOURCE_MACHINE_MAX, hub

TICK_SECONDS = 1.0


class FleetEngine:
    def __init__(self):
        self.task: asyncio.Task | None = None
        self.running_machines = 0

    def start(self) -> None:
        if settings.FLEET_ENABLED and self.task is None:
            self.task = asyncio.create_task(self._run())
            print(f"[fleet] started - every machine gets a reading every {settings.FLEET_CYCLE_SECONDS:g} s")

    async def stop(self) -> None:
        if self.task is not None and not self.task.done():
            self.task.cancel()
            with suppress(asyncio.CancelledError, Exception):
                await self.task
        self.task = None

    @staticmethod
    def _prime(rows: dict, features: list[str], cursor: int):
        total = len(rows["values"])
        cursor %= total
        history = deque(
            (dict(zip(features, rows["values"][i])) for i in range(max(0, cursor - HISTORY_LEN), cursor)),
            maxlen=HISTORY_LEN,
        )
        return cursor, history

    async def _run(self) -> None:
        try:
            data = await hub._get_data()
            features = get_artifacts()["model_config"]["features"]
            db = get_database()
            await hub._ensure_indexes(db)

            numbers = sorted(data)
            self.running_machines = len(numbers)
            state = {}
            for number in numbers:
                total = len(data[number]["values"])
                start = hub.rng.randrange(HISTORY_LEN, total) if total > HISTORY_LEN else 0
                state[number] = list(self._prime(data[number], features, start))   # [cursor, history]

            per_tick = max(1, math.ceil(len(numbers) * TICK_SECONDS / max(1.0, settings.FLEET_CYCLE_SECONDS)))
            order = deque(numbers)

            while True:
                started = time.monotonic()
                for _ in range(per_tick):
                    number = order[0]
                    order.rotate(-1)
                    machine_id = f"MCH-{number:03d}"
                    if machine_id in hub.active_machines() or hub.external_until.get(machine_id, 0) > started:
                        continue
                    try:
                        await self._step(db, data[number], state[number], features, number, machine_id)
                    except asyncio.CancelledError:
                        raise
                    except Exception as exc:  # noqa: BLE001  (one bad machine must not stop the fleet)
                        print(f"[fleet] {machine_id} skipped: {exc}")
                await asyncio.sleep(max(0.0, TICK_SECONDS - (time.monotonic() - started)))
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            print(f"[fleet] stopped: {exc}")

    async def _step(self, db, rows: dict, slot: list, features: list[str], number: int, machine_id: str) -> None:
        cursor, history = slot
        total = len(rows["values"])
        domain = "source" if number <= SOURCE_MACHINE_MAX else "target"

        sensor = dict(zip(features, (float(v) for v in rows["values"][cursor])))
        result = await run_in_threadpool(_score, sensor, list(history), domain)
        message = hub._build_message(
            machine_id, sensor, result, cursor, total, bool(rows["anomaly"][cursor]), datetime.now(timezone.utc)
        )
        await hub._persist(db, message, store_reading=settings.FLEET_STORE_READINGS)

        history.append(sensor)
        cursor += 1
        if cursor >= total:                      # wrapped around the dataset
            cursor, history = self._prime(rows, features, HISTORY_LEN)
        slot[0], slot[1] = cursor, history


fleet = FleetEngine()