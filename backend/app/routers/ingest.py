"""
Device ingest - the door for REAL sensors (ESP32, PLC, gateway, script).

    POST /ingest/reading      header: x-api-key: <INGEST_API_KEY from .env>
    body: {"machineId": "MCH-020", "temperature": 74.2, "vibration": 51.3,
           "humidity": 55.1, "pressure": 3.1, "energy": 2.7}

The reading is scored by the same DAE+GRU model, saved, the machine status is
updated, alerts are raised and the dashboards are notified. While a machine
keeps posting, the fleet engine leaves it alone (60 s after the last post).

Use the dataset's value ranges (temperature ~35-122, vibration ~-17-113,
humidity 30-80, pressure 1-5, energy 0.5-5) or scores are meaningless.
"""
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from app.config import settings
from app.db import get_db
from app.ml.inference import score_reading
from app.ml.loader import inference_lock, is_loaded
from app.simulator import HISTORY_LEN, SEVERITY_TO_STATUS, SOURCE_MACHINE_MAX, hub

router = APIRouter()

EXTERNAL_HOLD_SECONDS = 60


class IngestReading(BaseModel):
    machineId: str
    temperature: float
    vibration: float
    humidity: float
    pressure: float
    energy: float


def _score(sensor, history, domain):
    with inference_lock:
        return score_reading(sensor, history, domain)


@router.post("/reading")
async def ingest_reading(body: IngestReading, x_api_key: str = Header(default=""), db=Depends(get_db)):
    if x_api_key != settings.INGEST_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid API key.")
    if not is_loaded():
        raise HTTPException(status_code=503, detail="Model not loaded yet.")

    machine_id = body.machineId.strip().upper()
    if await db.machines.find_one({"id": machine_id}, {"_id": 0, "id": 1}) is None:
        raise HTTPException(status_code=404, detail=f"Machine '{machine_id}' not found.")
    hub.external_until[machine_id] = time.monotonic() + EXTERNAL_HOLD_SECONDS

    # previous readings of this machine = history for the GRU stage
    cursor = db.sensor_readings.find({"machineId": machine_id}, {"_id": 0}).sort("time", -1).limit(HISTORY_LEN)
    old = list(reversed(await cursor.to_list(length=HISTORY_LEN)))
    history = [
        {"temperature": r["temperature"], "vibration": r["vibration"], "humidity": r["humidity"],
         "pressure": r["pressure"], "energy_consumption": r["energy"]}
        for r in old
    ]

    sensor = {"temperature": body.temperature, "vibration": body.vibration, "humidity": body.humidity,
              "pressure": body.pressure, "energy_consumption": body.energy}
    number = int(machine_id.split("-")[1])
    domain = "source" if number <= SOURCE_MACHINE_MAX else "target"
    result = await run_in_threadpool(_score, sensor, history, domain)

    message = {
        "type": "reading",
        "machineId": machine_id,
        "time": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "temperature": body.temperature, "vibration": body.vibration, "humidity": body.humidity,
        "pressure": body.pressure, "energy": body.energy,
        "anomalyScore": round(float(result["anomaly_score"]), 4),
        "severity": result["severity"],
        "status": SEVERITY_TO_STATUS.get(result["severity"], "normal"),
        "dominantSensor": result["dominant_sensor"],
        "recommendation": result["recommendation"],
    }
    await hub._persist(db, message)
    return {
        "machineId": machine_id,
        "status": message["status"],
        "anomalyScore": message["anomalyScore"],
        "severity": message["severity"],
        "dominantSensor": message["dominantSensor"],
        "recommendation": message["recommendation"],
    }