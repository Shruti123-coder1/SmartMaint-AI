"""
Alerts / incidents module.

    GET   /alerts            list alerts, newest first
                             filters: ?severity= ?status= ?machineId= ?limit= ?offset=
                                      ?view=active|history ?dateFrom=
    GET   /alerts/summary    numbers for the History tab (count, average / longest duration)
    GET   /alerts/machines   the machines that have History, with their incident counts (newest first)
    GET   /alerts/{id}       one alert, e.g. /alerts/ALT-0001
    PATCH /alerts/{id}       move an alert forward: open -> acknowledged -> resolved

One alert = one incident of one machine (see app/alerts_engine.py for how it is filled).

    view=active    open / acknowledged alerts  (the machine is still in trouble)
    view=history   resolved alerts, except the Warning alerts that were taken over by a Critical
                   alert of the same incident (closeReason "escalated"), so an incident is listed once
    ?status=       when given, it wins over ?view=
    ?dateFrom=     only alerts that started at or after this time (2026-11-22 or 2026-11-22T10:00:00Z)

Every route needs a logged-in user (operator or admin).

Status rules for PATCH (an alert only ever moves forward):
    open          -> acknowledged | resolved
    acknowledged  -> resolved
    resolved      -> (final, cannot change)
Anything else (going backwards, or "changing" to the same status) is
rejected with 409 Conflict. Who pressed the button and when is stored on the alert.
"""
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.alerts_engine import add_event, build_close_update
from app.auth.dependencies import get_current_user
from app.db import get_db
from app.models.alert import Alert, AlertSeverity, AlertStatus, AlertStatusUpdate, AlertSummary, MachineHistory
from app.models.user import UserPublic

router = APIRouter(dependencies=[Depends(get_current_user)])

# Never send Mongo's internal ObjectId to the client.
_NO_OBJECT_ID = {"_id": 0}

# Position of each status in the lifecycle; a PATCH must move to a higher number.
_STATUS_ORDER = {"open": 0, "acknowledged": 1, "resolved": 2}

_SUMMARY_MAX_ROWS = 5000


def _normalise_id(alert_id: str) -> str:
    """'alt-0001 ' -> 'ALT-0001' so lookups are forgiving about case/spaces."""
    return alert_id.strip().upper()


def _date_from_text(value: str | None) -> str | None:
    """'2026-11-22' / '2026-11-22T10:00:00Z' -> '2026-11-22T10:00:00' (UTC text that compares like the stored times)."""
    if value is None or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail="dateFrom must look like 2026-11-22 or 2026-11-22T10:00:00Z.",
        )
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
    return parsed.isoformat(timespec="seconds")


def _build_query(
    severity: str | None,
    status_filter: str | None,
    machine_id: str | None,
    view: str | None,
    date_from: str | None,
) -> dict:
    query: dict = {}
    if severity is not None:
        query["severity"] = severity
    if status_filter is not None:
        query["status"] = status_filter
    elif view == "active":
        query["status"] = {"$in": ["open", "acknowledged"]}
    elif view == "history":
        query["status"] = "resolved"
        query["closeReason"] = {"$ne": "escalated"}
    if machine_id is not None:
        query["machineId"] = machine_id.strip().upper()
    start = _date_from_text(date_from)
    if start is not None:
        query["timestamp"] = {"$gte": start}
    return query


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
    view: Literal["active", "history"] | None = Query(
        default=None, description="active = open/acknowledged, history = resolved incidents."
    ),
    date_from: str | None = Query(
        default=None, alias="dateFrom", description="Only alerts that started at or after this time."
    ),
    limit: int = Query(default=100, ge=1, le=500, description="Maximum alerts to return."),
    offset: int = Query(default=0, ge=0, description="Alerts to skip (for 'load more')."),
    db=Depends(get_db),
):
    query = _build_query(severity, status_filter, machine_id, view, date_from)

    # Newest first; id as a stable tie-breaker so the order never jumps around.
    cursor = (
        db.alerts.find(query, _NO_OBJECT_ID)
        .sort([("timestamp", -1), ("id", 1)])
        .skip(offset)
        .limit(limit)
    )
    return await cursor.to_list(length=limit)


@router.get("/summary", response_model=AlertSummary)
async def alert_summary(
    severity: AlertSeverity | None = Query(default=None),
    machine_id: str | None = Query(default=None, alias="machineId"),
    date_from: str | None = Query(default=None, alias="dateFrom"),
    db=Depends(get_db),
):
    """Numbers for the History tab: how many incidents, how long they lasted. Same filters as the list."""
    query = _build_query(severity, None, machine_id, "history", date_from)
    projection = {"_id": 0, "severity": 1, "peakSeverity": 1, "durationSeconds": 1, "endedAt": 1}
    docs = await db.alerts.find(query, projection).to_list(length=_SUMMARY_MAX_ROWS)

    durations = [d["durationSeconds"] for d in docs if isinstance(d.get("durationSeconds"), (int, float))]
    ends = [d["endedAt"] for d in docs if isinstance(d.get("endedAt"), str)]
    critical = sum(1 for d in docs if (d.get("peakSeverity") or d.get("severity")) == "critical")
    return AlertSummary(
        total=len(docs),
        critical=critical,
        warning=len(docs) - critical,
        avgDurationSeconds=int(round(sum(durations) / len(durations))) if durations else None,
        longestDurationSeconds=int(max(durations)) if durations else None,
        lastEndedAt=max(ends) if ends else None,
    )


@router.get("/machines", response_model=list[MachineHistory])
async def alert_machines(
    severity: AlertSeverity | None = Query(default=None),
    date_from: str | None = Query(default=None, alias="dateFrom"),
    db=Depends(get_db),
):
    """The machines that have History: one line per machine, the machine with the newest incident first."""
    query = _build_query(severity, None, None, "history", date_from)
    worst = {"$ifNull": ["$peakSeverity", "$severity"]}
    pipeline = [
        {"$match": query},
        {"$sort": {"timestamp": -1, "id": 1}},
        {
            "$group": {
                "_id": "$machineId",
                "machineName": {"$first": "$machineName"},
                "total": {"$sum": 1},
                "critical": {"$sum": {"$cond": [{"$eq": [worst, "critical"]}, 1, 0]}},
                "lastStartedAt": {"$first": {"$ifNull": ["$startedAt", "$timestamp"]}},
                "lastEndedAt": {"$max": "$endedAt"},
            }
        },
        {"$sort": {"lastStartedAt": -1, "_id": 1}},
    ]
    docs = await db.alerts.aggregate(pipeline).to_list(length=None)
    return [
        MachineHistory(
            machineId=d["_id"],
            machineName=d.get("machineName") or d["_id"],
            total=d["total"],
            critical=d["critical"],
            warning=d["total"] - d["critical"],
            lastStartedAt=d.get("lastStartedAt"),
            lastEndedAt=d.get("lastEndedAt"),
        )
        for d in docs
    ]


@router.get("/{alert_id}", response_model=Alert)
async def get_alert(alert_id: str, db=Depends(get_db)):
    return await _get_alert_or_404(db, _normalise_id(alert_id))


@router.patch("/{alert_id}", response_model=Alert)
async def update_alert_status(
    alert_id: str,
    payload: AlertStatusUpdate,
    db=Depends(get_db),
    current_user: UserPublic = Depends(get_current_user),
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

    # Who did it and when (kept on the alert, so the History can show it).
    when = datetime.now(timezone.utc).isoformat(timespec="seconds")
    if new_status == "acknowledged":
        changes = {
            "status": "acknowledged",
            "acknowledgedAt": when,
            "acknowledgedBy": current_user.email,
            "events": add_event(current, when, "acknowledged", by=current_user.email),
        }
    else:
        changes = build_close_update(current, when, "manual", current_user.email, recovered=False)

    # Only update if the status is still what we just read. If another request
    # changed it in the meantime, matched_count is 0 and we report a conflict
    # instead of silently overwriting.
    result = await db.alerts.update_one(
        {"id": alert_id, "status": current_status},
        {"$set": changes},
    )
    if result.matched_count == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Alert was changed by someone else; reload it and try again.",
        )

    return await _get_alert_or_404(db, alert_id)