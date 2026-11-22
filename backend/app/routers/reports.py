"""
Phase 10 - Reports module.

    GET  /reports                 list reports, newest first (?status= ?limit=)
    GET  /reports/{id}            one report record, e.g. /reports/RPT-001
    POST /reports                 request a new report -> returned immediately
                                  with status "generating"; a background task
                                  builds it and flips it to "ready"
    GET  /reports/{id}/download   the finished report as a JSON file
                                  (409 while it is still "generating")

What a generated report contains: a snapshot of the CURRENT data for the
chosen machine filter - machines by status, alerts by severity/status and
maintenance items by risk/status. `dateRange` is stored as a label only; it
is free text from the UI and is NOT used to filter the data (the summary's
"note" field says so).

machineFilter understood values:
    "All Machines"                 -> every machine
    "MCH-001" / "MCH-001 - name"   -> that one machine
    anything else (e.g. a zone)    -> machines whose name or location
                                      contains that text (case-insensitive)

Every route needs a logged-in user (operator or admin).
"""
import asyncio
import json
import re
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from fastapi.responses import Response
from pymongo import ReturnDocument

from app.auth.dependencies import get_current_user
from app.db import get_db
from app.models.report import Report, ReportCreate, ReportStatus

router = APIRouter(dependencies=[Depends(get_current_user)])

# Hide Mongo's ObjectId and the internal fields from every API response.
_PUBLIC_FIELDS = {"_id": 0, "seq": 0, "content": 0}

# The summary itself is computed in milliseconds. This pause only keeps the
# "generating" state visible long enough for the UI to show it.
GENERATION_DELAY_SECONDS = 3.0

_MAX_TEXT_LENGTH = 200


def _normalise_id(report_id: str) -> str:
    return report_id.strip().upper()


def _clean(value: str, field: str) -> str:
    """Trim a free-text field; reject empty or very long values with 422."""
    cleaned = value.strip()
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"'{field}' must not be empty.",
        )
    if len(cleaned) > _MAX_TEXT_LENGTH:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"'{field}' must be at most {_MAX_TEXT_LENGTH} characters.",
        )
    return cleaned


def _format_size(num_bytes: int) -> str:
    if num_bytes < 1024:
        return f"{num_bytes} B"
    if num_bytes < 1024 * 1024:
        return f"{round(num_bytes / 1024)} KB"
    return f"{num_bytes / (1024 * 1024):.1f} MB"


def _machine_query(machine_filter: str) -> dict:
    text = machine_filter.strip()
    if text.lower().startswith("all"):
        return {}
    match = re.match(r"^(MCH-\d+)", text, re.IGNORECASE)
    if match:
        return {"id": match.group(1).upper()}
    pattern = re.escape(text)
    return {
        "$or": [
            {"location": {"$regex": pattern, "$options": "i"}},
            {"name": {"$regex": pattern, "$options": "i"}},
        ]
    }


def _count_by(docs: list[dict], field: str) -> dict:
    counts: dict = {}
    for doc in docs:
        key = doc.get(field, "unknown")
        counts[key] = counts.get(key, 0) + 1
    return counts


async def _build_summary(db, record: dict) -> dict:
    machine_query = _machine_query(record["machineFilter"])
    machines = await db.machines.find(machine_query, {"_id": 0, "id": 1, "status": 1}).to_list(length=None)

    if machine_query:
        ids = [m["id"] for m in machines]
        related = {"machineId": {"$in": ids}}
    else:
        related = {}  # all machines: no need for a huge $in list

    alerts = await db.alerts.find(related, {"_id": 0, "severity": 1, "status": 1}).to_list(length=None)
    items = await db.maintenance_items.find(related, {"_id": 0, "risk": 1, "status": 1}).to_list(length=None)

    return {
        "report": {
            "id": record["id"],
            "type": record["type"],
            "dateRange": record["dateRange"],
            "machineFilter": record["machineFilter"],
        },
        "generatedAt": record["generatedAt"],
        "machines": {"total": len(machines), "byStatus": _count_by(machines, "status")},
        "alerts": {
            "total": len(alerts),
            "bySeverity": _count_by(alerts, "severity"),
            "byStatus": _count_by(alerts, "status"),
        },
        "maintenance": {
            "total": len(items),
            "byRisk": _count_by(items, "risk"),
            "byStatus": _count_by(items, "status"),
        },
        "note": (
            "Snapshot of current data for the machine filter. 'dateRange' is "
            "recorded as a label and is not used to filter the data."
        ),
    }


async def _generate_report(db, report_id: str) -> None:
    """Background task: build the summary, then mark the report ready."""
    try:
        await asyncio.sleep(GENERATION_DELAY_SECONDS)
        record = await db.reports.find_one({"id": report_id}, {"_id": 0})
        if record is None:
            return
        summary = await _build_summary(db, record)
        payload = json.dumps(summary, indent=2)
        await db.reports.update_one(
            {"id": report_id},
            {
                "$set": {
                    "status": "ready",
                    "size": _format_size(len(payload.encode("utf-8"))),
                    "content": payload,
                }
            },
        )
    except Exception as exc:  # noqa: BLE001
        # The Report model only allows "generating" or "ready", so a failed
        # report is removed instead of being stuck on "generating" forever.
        print(f"[reports] generation of {report_id} failed: {exc}")
        await db.reports.delete_one({"id": report_id})


async def _get_report_or_404(db, report_id: str) -> dict:
    doc = await db.reports.find_one({"id": report_id}, _PUBLIC_FIELDS)
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Report '{report_id}' not found.",
        )
    return doc


@router.get("", response_model=list[Report])
async def list_reports(
    status_filter: ReportStatus | None = Query(
        default=None, alias="status", description="Only reports with this status."
    ),
    limit: int = Query(default=100, ge=1, le=500, description="Maximum reports to return."),
    db=Depends(get_db),
):
    query: dict = {}
    if status_filter is not None:
        query["status"] = status_filter

    cursor = (
        db.reports.find(query, _PUBLIC_FIELDS)
        .sort([("seq", -1), ("id", 1)])
        .limit(limit)
    )
    return await cursor.to_list(length=limit)


@router.get("/{report_id}", response_model=Report)
async def get_report(report_id: str, db=Depends(get_db)):
    return await _get_report_or_404(db, _normalise_id(report_id))


@router.post("", response_model=Report, status_code=status.HTTP_201_CREATED)
async def create_report(
    payload: ReportCreate,
    background_tasks: BackgroundTasks,
    db=Depends(get_db),
):
    report_type = _clean(payload.type, "type")
    date_range = _clean(payload.dateRange, "dateRange")
    machine_filter = _clean(payload.machineFilter, "machineFilter")

    # Atomic counter -> unique ids (RPT-001, RPT-002, ...) even with
    # simultaneous requests.
    counter = await db.counters.find_one_and_update(
        {"_id": "reports"},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    seq = int(counter["seq"])

    record = {
        "id": f"RPT-{seq:03d}",
        "seq": seq,
        "type": report_type,
        "dateRange": date_range,
        "machineFilter": machine_filter,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M"),
        "size": "-",
        "status": "generating",
    }
    await db.reports.insert_one(dict(record))  # copy: insert_one adds _id to the dict

    background_tasks.add_task(_generate_report, db, record["id"])

    return {k: v for k, v in record.items() if k != "seq"}


@router.get("/{report_id}/download")
async def download_report(report_id: str, db=Depends(get_db)):
    report_id = _normalise_id(report_id)
    doc = await db.reports.find_one({"id": report_id}, {"_id": 0})
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Report '{report_id}' not found.",
        )
    if doc.get("status") != "ready" or not doc.get("content"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Report is still generating; try again in a moment.",
        )
    return Response(
        content=doc["content"],
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{report_id}.json"'},
    )