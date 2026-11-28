"""
Fleet engine = the REPLAY FALLBACK of the background monitoring.

The main data path is   sensor_sim.py / real devices --HTTP--> POST /ingest --> pipeline.
The fleet engine fills the gap when no sensor feeds a machine (for example the first demo, before
sensor_sim.py is started): it replays dataset rows for every machine that

  * is not being driven by the Live Monitor demo stream, and
  * has never been fed by a real sensor since the server started
    (a machine whose sensor went silent is NOT taken over: the watchdog reports it OFFLINE,
     unless FLEET_FALLBACK_AFTER_SECONDS > 0).

Each replayed row goes through the same app/pipeline.py as a real sensor reading:
    dataset row -> model score -> steady status -> machines / sensor_readings -> alerts / maintenance
                -> dashboard + Live Monitor WebSockets
Timestamps are the current time and the dataset wraps around ("replay").

Speed: FLEET_CYCLE_SECONDS = time for one full round of all machines (default 15 s).
A tick runs every second and handles n_machines / FLEET_CYCLE_SECONDS machines.

If the engine ever crashes it restarts itself after 10 s instead of staying dead.
"""
import asyncio
import time
from collections import deque
from contextlib import suppress

from app.config import settings
from app.ml.loader import get_artifacts
from app.pipeline import HISTORY_LEN, BadReading, PipelineError, StaleReading, UnknownMachine, pipeline
from app.simulator import hub

TICK_SECONDS = 1.0
RESTART_DELAY_SECONDS = 10.0


class FleetEngine:
    def __init__(self):
        self.task = None
        self.running_machines = 0

    def start(self) -> None:
        if settings.FLEET_ENABLED and self.task is None:
            self.task = asyncio.create_task(self._supervise())
            print(f"[fleet] replay fallback started - machines nobody feeds get a reading every "
                  f"{settings.FLEET_CYCLE_SECONDS:g} s")

    async def stop(self) -> None:
        if self.task is not None and not self.task.done():
            self.task.cancel()
            with suppress(asyncio.CancelledError, Exception):
                await self.task
        self.task = None

    @staticmethod
    def _history_rows(rows: dict, features: list, cursor: int) -> list:
        return [dict(zip(features, rows["values"][i].tolist())) for i in range(max(0, cursor - HISTORY_LEN), cursor)]

    async def _supervise(self) -> None:
        while True:
            try:
                await self._run()
                return
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001
                print(f"[fleet] crashed: {exc!r} - restarting in {RESTART_DELAY_SECONDS:g} s")
                await asyncio.sleep(RESTART_DELAY_SECONDS)

    async def _run(self) -> None:
        data = await hub._get_data()
        features = get_artifacts()["model_config"]["features"]
        await hub._ensure_indexes(pipeline._db())

        numbers = sorted(data)
        self.running_machines = len(numbers)
        cursors = {}
        for number in numbers:
            total = len(data[number]["values"])
            start = hub.rng.randrange(HISTORY_LEN, total) if total > HISTORY_LEN else 0
            cursors[number] = start
            await pipeline.prime(f"MCH-{number:03d}", self._history_rows(data[number], features, start))

        order = deque(numbers)
        credit = 0.0
        while True:
            started = time.monotonic()
            credit += len(numbers) * TICK_SECONDS / max(1.0, settings.FLEET_CYCLE_SECONDS)
            batch = int(credit)
            credit -= batch
            for _ in range(min(batch, len(numbers))):
                number = order[0]
                order.rotate(-1)
                machine_id = f"MCH-{number:03d}"
                if pipeline.fleet_should_skip(machine_id):
                    continue
                try:
                    await self._step(data[number], cursors, features, number, machine_id)
                except asyncio.CancelledError:
                    raise
                except (StaleReading, UnknownMachine, BadReading) as exc:
                    print(f"[fleet] {machine_id} skipped: {exc}")
                except PipelineError as exc:
                    print(f"[fleet] {machine_id} skipped: {exc}")
                except Exception as exc:  # noqa: BLE001  (one bad machine must not stop the fleet)
                    print(f"[fleet] {machine_id} skipped: {exc!r}")
            await asyncio.sleep(max(0.0, TICK_SECONDS - (time.monotonic() - started)))

    async def _step(self, rows: dict, cursors: dict, features: list, number: int, machine_id: str) -> None:
        cursor = cursors[number]
        total = len(rows["values"])
        values = dict(zip(features, (float(v) for v in rows["values"][cursor])))
        try:
            await pipeline.process(
                machine_id, values, None, source="fleet",
                replay={"index": cursor, "total": total},
                ground_truth=bool(rows["anomaly"][cursor]),
                store_reading=settings.FLEET_STORE_READINGS,
            )
        finally:
            cursor += 1
            if cursor >= total:                      # wrapped around the dataset
                cursor = HISTORY_LEN % total
                await pipeline.prime(machine_id, self._history_rows(rows, features, cursor))
            cursors[number] = cursor


fleet = FleetEngine()