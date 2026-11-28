"""
Device ingest - the door for REAL sensors (ESP32, PLC, gateway) and for scripts/sensor_sim.py.

    POST /ingest/{machine_id}      e.g. POST /ingest/MCH-020
    header:  X-API-Key: <INGEST_API_KEY from .env>
    body:    {"timestamp": "2026-11-27T10:15:30.250+00:00",      (optional, ISO-8601 or epoch; default = now)
              "temperature": 74.2, "vibration": 51.3, "humidity": 55.1,
              "pressure": 3.1, "energy": 2.7}                    ("energy_consumption" is accepted too)

    POST /ingest/reading           older form: the machine id is in the body ("machineId": "MCH-020")

What happens to every reading is described in app/pipeline.py (score -> steady status -> save ->
alerts / maintenance -> dashboard + Live Monitor).

Answers
    200  accepted (also {"skipped": true} while the Live Monitor demo stream drives that machine)
    401  wrong / missing X-API-Key
    404  unknown machine
    409  stale: the timestamp is not newer than the last accepted reading of that machine
         (a sensor must NOT retry it)
    422  invalid reading (non-numeric, absurd value, too many missing values, bad / future timestamp)
    503  the model is not loaded yet or the server is busy starting - the sensor should retry later

Up to INGEST_MAX_MISSING sensor values may be left out; they are filled with the machine's last known
value and listed in "imputed". Use the dataset's value ranges (temperature ~35-122, vibration ~-17-113,
humidity 30-80, pressure 1-5, energy 0.5-5) or the scores are meaningless.
"""
import secrets
from typing import Optional, Union

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict

from app.config import settings
from app.ml.loader import is_loaded
from app.pipeline import BadReading, PipelineError, StaleReading, UnknownMachine, pipeline

router = APIRouter()


class IngestBody(BaseModel):
    model_config = ConfigDict(extra="ignore")

    machineId: Optional[str] = None                 # only used by POST /ingest/reading
    timestamp: Optional[Union[str, float, int]] = None
    temperature: Optional[float] = None
    vibration: Optional[float] = None
    humidity: Optional[float] = None
    pressure: Optional[float] = None
    energy: Optional[float] = None
    energy_consumption: Optional[float] = None      # the dataset's name for `energy`


def _check_key(x_api_key: str) -> None:
    if not secrets.compare_digest((x_api_key or "").encode(), settings.INGEST_API_KEY.encode()):
        raise HTTPException(status_code=401, detail="Invalid API key.")


async def _handle(machine_id: str, body: IngestBody) -> dict:
    if not is_loaded():
        raise HTTPException(status_code=503, detail="Model not loaded yet.")
    energy = body.energy if body.energy is not None else body.energy_consumption
    values = {
        "temperature": body.temperature,
        "vibration": body.vibration,
        "humidity": body.humidity,
        "pressure": body.pressure,
        "energy_consumption": energy,
    }
    try:
        return await pipeline.process(machine_id, values, body.timestamp, source="ingest")
    except UnknownMachine as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except StaleReading as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except BadReading as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except PipelineError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


# NOTE: "/reading" must be declared BEFORE "/{machine_id}", otherwise "reading" would be taken as a machine id.
@router.post("/reading")
async def ingest_reading(body: IngestBody, x_api_key: str = Header(default="")):
    _check_key(x_api_key)
    if not body.machineId:
        raise HTTPException(status_code=422, detail="machineId is required in the body of POST /ingest/reading.")
    return await _handle(body.machineId, body)


@router.post("/{machine_id}")
async def ingest_machine(machine_id: str, body: IngestBody, x_api_key: str = Header(default="")):
    _check_key(x_api_key)
    return await _handle(machine_id, body)