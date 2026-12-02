"""
Phase 9 - Maintenance module.

    GET   /maintenance           list maintenance items, most urgent first
                                 filters: ?risk= ?status= ?machineId= ?limit=
    GET   /maintenance/{id}      one item, e.g. /maintenance/MNT-0001
    PATCH /maintenance/{id}      move an item forward: pending -> scheduled -> completed

Items come from the `maintenance_items` collection seeded by
scripts/seed_db.py (risk, predicted failure and recommendation are derived
from the model's severity and dominant sensor).
Every route needs a logged-in user (operator or admin).

Order of the list: high risk first, then medium, then low; inside the same
risk the item that is due soonest comes first.

Status rules for PATCH (an item only ever moves forward):
    pending     -> scheduled | completed
    scheduled   -> completed
    completed   -> (final, cannot change)
Anything else (going backwards, or "changing" to the same status) is
rejected with 409 Conflict.

When a job is COMPLETED, the machine's open alerts are resolved too (the work is done, so the
incident is closed) - but only if the machine's sensors say Normal right now. If the machine
still reports a problem, its alerts stay open.
"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.alerts_engine import ACTIVE_STATUSES, OFFLINE_FAILURE_TYPE, build_close_update
from app.auth.dependencies import get_current_user
from app.db import get_db
from app.models.maintenance import (
    MaintenanceItem,
    MaintenanceRisk,
    MaintenanceStatus,
    MaintenanceStatusUpdate,
)
from app.models.user import UserPublic

router = APIRouter(dependencies=[Depends(get_current_user)])

# Never send Mongo's internal ObjectId to the client.
_NO_OBJECT_ID = {"_id": 0}

# Lifecycle position of each status; a PATCH must move to a higher number.
_STATUS_ORDER = {"pending": 0, "scheduled": 1, "completed": 2}

# Sort rank for the list: lower number = more urgent.
_RISK_RANK = {"high": 0, "medium": 1, "low": 2}


def _normalise_id(item_id: str) -> str:
    """'mnt-0001 ' -> 'MNT-0001' so lookups are forgiving about case/spaces."""
    return item_id.strip().upper()


def _urgency_key(item: dict):
    # risk first, then earliest due date (ISO strings sort correctly), then id.
    return (_RISK_RANK.get(item.get("risk"), 99), item.get("dueDate", ""), item.get("id", ""))


class MaintenanceItemOut(MaintenanceItem):
    """What the API sends. It names the date fields itself, so they always reach the page
    (even if app/models/maintenance.py is an older copy without them)."""

    createdAt: str | None = None
    scheduledAt: str | None = None
    scheduledBy: str | None = None
    completedAt: str | None = None
    completedBy: str | None = None


async def _close_alerts_after_maintenance(db, machine_id: str, who: str) -> None:
    """Work is done -> close the machine's open alerts, unless its sensors still report a problem."""
    machine = await db.machines.find_one({"id": machine_id}, {"_id": 0, "status": 1})
    if machine is None or machine.get("status") != "normal":
        return
    when = datetime.now(timezone.utc).isoformat(timespec="seconds")
    docs = await db.alerts.find(
        {"machineId": machine_id, "status": {"$in": ACTIVE_STATUSES}, "failureType": {"$ne": OFFLINE_FAILURE_TYPE}},
        {"_id": 0},
    ).to_list(length=None)
    for doc in docs:
        await db.alerts.update_one(
            {"id": doc["id"], "status": {"$in": ACTIVE_STATUSES}},
            {"$set": build_close_update(doc, when, "manual", who, recovered=False)},
        )


async def _get_item_or_404(db, item_id: str) -> dict:
    doc = await db.maintenance_items.find_one({"id": item_id}, _NO_OBJECT_ID)
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Maintenance item '{item_id}' not found.",
        )
    return doc


@router.get("", response_model=list[MaintenanceItemOut])
async def list_maintenance(
    risk: MaintenanceRisk | None = Query(
        default=None, description="Only items with this risk level."
    ),
    status_filter: MaintenanceStatus | None = Query(
        default=None, alias="status", description="Only items with this status."
    ),
    machine_id: str | None = Query(
        default=None, alias="machineId", description="Only items for this machine, e.g. MCH-001."
    ),
    limit: int = Query(default=100, ge=1, le=500, description="Maximum items to return."),
    db=Depends(get_db),
):
    query: dict = {}
    if risk is not None:
        query["risk"] = risk
    if status_filter is not None:
        query["status"] = status_filter
    if machine_id is not None:
        query["machineId"] = machine_id.strip().upper()

    # Collection is small (about one item per machine), so sorting by
    # urgency in Python is simple and fast.
    items = await db.maintenance_items.find(query, _NO_OBJECT_ID).to_list(length=None)
    items.sort(key=_urgency_key)
    return items[:limit]


@router.get("/{item_id}", response_model=MaintenanceItemOut)
async def get_maintenance_item(item_id: str, db=Depends(get_db)):
    return await _get_item_or_404(db, _normalise_id(item_id))


@router.patch("/{item_id}", response_model=MaintenanceItemOut)
async def update_maintenance_status(
    item_id: str,
    payload: MaintenanceStatusUpdate,
    db=Depends(get_db),
    current_user: UserPublic = Depends(get_current_user),
):
    item_id = _normalise_id(item_id)
    current = await _get_item_or_404(db, item_id)
    current_status = current["status"]
    new_status = payload.status

    if _STATUS_ORDER[new_status] <= _STATUS_ORDER[current_status]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Item is already '{current_status}'; it cannot be changed to "
                f"'{new_status}'. Status can only move forward: "
                "pending -> scheduled -> completed."
            ),
        )

    # Only update if the status is still what we just read; if another request
    # changed it meanwhile, matched_count is 0 and we report a conflict
    # instead of silently overwriting.
    # Remember when it happened and who pressed the button (shown on the Maintenance page).
    when = datetime.now(timezone.utc).isoformat(timespec="seconds")
    changes: dict = {"status": new_status}
    if new_status == "scheduled":
        changes.update({"scheduledAt": when, "scheduledBy": current_user.email})
    elif new_status == "completed":
        changes.update({"completedAt": when, "completedBy": current_user.email})

    result = await db.maintenance_items.update_one(
        {"id": item_id, "status": current_status},
        {"$set": changes},
    )
    if result.matched_count == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Item was changed by someone else; reload it and try again.",
        )

    if new_status == "completed":
        await _close_alerts_after_maintenance(db, current["machineId"], current_user.email)

    return await _get_item_or_404(db, item_id)