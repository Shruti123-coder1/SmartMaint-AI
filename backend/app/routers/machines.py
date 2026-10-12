"""
Phase 7 - Machines module (read-only).

    GET /machines                    list every machine (optional ?status= filter)
    GET /machines/{id}               one machine, e.g. /machines/MCH-001
    GET /machines/{id}/history       recent sensor readings, oldest -> newest

Data comes from the `machines` and `sensor_readings` collections that
scripts/seed_db.py fills. Every route needs a logged-in user (operator or
admin); the token is checked by get_current_user.
"""
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.auth.dependencies import get_current_user
from app.db import get_db
from app.models.machine import Machine, MachineStatus
from app.models.sensor_reading import SensorReading

# One dependency on the whole router = every route below is login-protected.
router = APIRouter(dependencies=[Depends(get_current_user)])

# Never send Mongo's internal ObjectId to the client (it is not JSON-serialisable).
_NO_OBJECT_ID = {"_id": 0}


def _normalise_id(machine_id: str) -> str:
    """'mch-001 ' -> 'MCH-001' so lookups are forgiving about case/spaces."""
    return machine_id.strip().upper()


async def _get_machine_or_404(db, machine_id: str) -> dict:
    doc = await db.machines.find_one({"id": machine_id}, _NO_OBJECT_ID)
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Machine '{machine_id}' not found.",
        )
    return doc


@router.get("", response_model=list[Machine])
async def list_machines(
    status_filter: MachineStatus | None = Query(
        default=None,
        alias="status",
        description="Only return machines with this status.",
    ),
    db=Depends(get_db),
):
    query: dict = {}
    if status_filter is not None:
        query["status"] = status_filter

    cursor = db.machines.find(query, _NO_OBJECT_ID).sort("id", 1)
    return await cursor.to_list(length=None)


@router.get("/{machine_id}", response_model=Machine)
async def get_machine(machine_id: str, db=Depends(get_db)):
    return await _get_machine_or_404(db, _normalise_id(machine_id))


@router.get("/{machine_id}/history", response_model=list[SensorReading])
async def get_machine_history(
    machine_id: str,
    limit: int = Query(
        default=100,
        ge=1,
        le=1000,
        description="How many of the most recent readings to return.",
    ),
    db=Depends(get_db),
):
    machine_id = _normalise_id(machine_id)
    await _get_machine_or_404(db, machine_id)  # 404 if the machine does not exist

    # Newest first from MongoDB (uses the machineId+time index), then flipped
    # so charts receive oldest -> newest.
    cursor = (
        db.sensor_readings.find({"machineId": machine_id}, _NO_OBJECT_ID)
        .sort("time", -1)
        .limit(limit)
    )
    readings = await cursor.to_list(length=limit)
    readings.reverse()
    return readings