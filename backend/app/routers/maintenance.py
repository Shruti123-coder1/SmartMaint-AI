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
"""
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.auth.dependencies import get_current_user
from app.db import get_db
from app.models.maintenance import (
    MaintenanceItem,
    MaintenanceRisk,
    MaintenanceStatus,
    MaintenanceStatusUpdate,
)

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


async def _get_item_or_404(db, item_id: str) -> dict:
    doc = await db.maintenance_items.find_one({"id": item_id}, _NO_OBJECT_ID)
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Maintenance item '{item_id}' not found.",
        )
    return doc


@router.get("", response_model=list[MaintenanceItem])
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


@router.get("/{item_id}", response_model=MaintenanceItem)
async def get_maintenance_item(item_id: str, db=Depends(get_db)):
    return await _get_item_or_404(db, _normalise_id(item_id))


@router.patch("/{item_id}", response_model=MaintenanceItem)
async def update_maintenance_status(
    item_id: str,
    payload: MaintenanceStatusUpdate,
    db=Depends(get_db),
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
    result = await db.maintenance_items.update_one(
        {"id": item_id, "status": current_status},
        {"$set": {"status": new_status}},
    )
    if result.matched_count == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Item was changed by someone else; reload it and try again.",
        )

    return await _get_item_or_404(db, item_id)