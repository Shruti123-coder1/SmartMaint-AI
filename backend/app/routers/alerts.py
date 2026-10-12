"""
Phase 8 - Alerts module.

    GET   /alerts            list alerts, newest first
                             filters: ?severity= ?status= ?machineId= ?limit=
    GET   /alerts/{id}       one alert, e.g. /alerts/ALT-0001
    PATCH /alerts/{id}       move an alert forward: open -> acknowledged -> resolved

Alerts come from the `alerts` collection seeded by scripts/seed_db.py.
Every route needs a logged-in user (operator or admin).

Status rules for PATCH (an alert only ever moves forward):
    open          -> acknowledged | resolved
    acknowledged  -> resolved
    resolved      -> (final, cannot change)
Anything else (going backwards, or "changing" to the same status) is
rejected with 409 Conflict.
"""
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.auth.dependencies import get_current_user
from app.db import get_db
from app.models.alert import Alert, AlertSeverity, AlertStatus, AlertStatusUpdate

router = APIRouter(dependencies=[Depends(get_current_user)])

# Never send Mongo's internal ObjectId to the client.
_NO_OBJECT_ID = {"_id": 0}

# Position of each status in the lifecycle; a PATCH must move to a higher number.
_STATUS_ORDER = {"open": 0, "acknowledged": 1, "resolved": 2}


def _normalise_id(alert_id: str) -> str:
    """'alt-0001 ' -> 'ALT-0001' so lookups are forgiving about case/spaces."""
    return alert_id.strip().upper()


async def _get_alert_or_404(db, alert_id: str) -> dict:
    doc = await db.alerts.find_one({"id": alert_id}, _NO_OBJECT_ID)
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Alert '{alert_id}' not found.",
        )
    return doc


@router.get("", response_model=list[Alert])
async def list_alerts(
    severity: AlertSeverity | None = Query(
        default=None, description="Only alerts with this severity."
    ),
    status_filter: AlertStatus | None = Query(
        default=None, alias="status", description="Only alerts with this status."
    ),
    machine_id: str | None = Query(
        default=None, alias="machineId", description="Only alerts for this machine, e.g. MCH-001."
    ),
    limit: int = Query(default=100, ge=1, le=500, description="Maximum alerts to return."),
    db=Depends(get_db),
):
    query: dict = {}
    if severity is not None:
        query["severity"] = severity
    if status_filter is not None:
        query["status"] = status_filter
    if machine_id is not None:
        query["machineId"] = machine_id.strip().upper()

    # Newest first; id as a stable tie-breaker so the order never jumps around.
    cursor = (
        db.alerts.find(query, _NO_OBJECT_ID)
        .sort([("timestamp", -1), ("id", 1)])
        .limit(limit)
    )
    return await cursor.to_list(length=limit)


@router.get("/{alert_id}", response_model=Alert)
async def get_alert(alert_id: str, db=Depends(get_db)):
    return await _get_alert_or_404(db, _normalise_id(alert_id))


@router.patch("/{alert_id}", response_model=Alert)
async def update_alert_status(
    alert_id: str,
    payload: AlertStatusUpdate,
    db=Depends(get_db),
):
    alert_id = _normalise_id(alert_id)
    current = await _get_alert_or_404(db, alert_id)
    current_status = current["status"]
    new_status = payload.status

    if _STATUS_ORDER[new_status] <= _STATUS_ORDER[current_status]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Alert is already '{current_status}'; it cannot be changed to "
                f"'{new_status}'. Status can only move forward: "
                "open -> acknowledged -> resolved."
            ),
        )

    # Only update if the status is still what we just read. If another request
    # changed it in the meantime, matched_count is 0 and we report a conflict
    # instead of silently overwriting.
    result = await db.alerts.update_one(
        {"id": alert_id, "status": current_status},
        {"$set": {"status": new_status}},
    )
    if result.matched_count == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Alert was changed by someone else; reload it and try again.",
        )

    return await _get_alert_or_404(db, alert_id)