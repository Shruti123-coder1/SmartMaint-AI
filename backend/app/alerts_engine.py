"""
Automatic alerts + maintenance items.

Called after every scored reading (sensor ingest, fleet engine and the Live
Monitor demo stream all go through app/pipeline.py -> persist_reading). When a
machine is in Warning/Critical state this creates

  * an alert in `alerts`                (id ALT-xxxx, status "open")
  * a maintenance item in `maintenance` (id MNT-xxxx, status "pending")  - but only when
        - the status is CRITICAL, or
        - the machine has been abnormal for several readings in a row ("sustained"),
    so one noisy Warning reading does not fill the maintenance list.

without flooding the lists:
  * no new alert while the machine already has an open/acknowledged alert of the
    same or a higher severity (Warning -> Critical still creates a new, critical one)
  * after an alert is resolved, the same severity is not raised again for
    ALERT_COOLDOWN_MINUTES
  * at most one pending/scheduled maintenance item per machine

Data-quality alert: when a sensor goes silent the watchdog calls
raise_offline_alert(); the alert is closed automatically
(resolve_offline_alerts) as soon as the machine reports again.
"""
from datetime import datetime, timedelta, timezone

from pymongo import ReturnDocument

ALERT_COOLDOWN_MINUTES = 10
OFFLINE_FAILURE_TYPE = "Sensor offline"
_SEVERITIES_AT_LEAST = {"warning": ["warning", "critical"], "critical": ["critical"]}
_STATUS_TO_RISK = {"warning": "medium", "critical": "high"}
_DUE_DAYS = {"warning": 10, "critical": 3}

_counters_ready: set = set()


async def _next_id(db, key: str, collection: str, prefix: str) -> str:
    """ALT-0021, ALT-0022 ... safe even when several readings are processed at once."""
    if key not in _counters_ready:
        last = await db[collection].find({}, {"_id": 0, "id": 1}).sort("id", -1).limit(1).to_list(1)
        highest = int(last[0]["id"].split("-")[1]) if last else 0
        await db.counters.update_one({"_id": key}, {"$max": {"seq": highest}}, upsert=True)
        _counters_ready.add(key)
    doc = await db.counters.find_one_and_update(
        {"_id": key}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER
    )
    return f"{prefix}-{doc['seq']:04d}"


def _wants_maintenance(severity: str, message: dict) -> bool:
    """CRITICAL always; WARNING only when it has lasted (message['sustained'])."""
    return severity == "critical" or bool(message.get("sustained"))


async def raise_alert_if_needed(db, machine: dict, message: dict) -> bool:
    """machine = the machine document BEFORE this reading; message = the scored reading.
    Returns True when a new alert was created."""
    severity = message.get("status")
    if severity not in _SEVERITIES_AT_LEAST:
        return False
    try:
        machine_id = message["machineId"]
        now = datetime.now(timezone.utc)

        active = await db.alerts.find_one(
            {
                "machineId": machine_id,
                "failureType": {"$ne": OFFLINE_FAILURE_TYPE},
                "severity": {"$in": _SEVERITIES_AT_LEAST[severity]},
                "status": {"$in": ["open", "acknowledged"]},
            },
            {"_id": 0, "id": 1},
        )
        if active is not None:
            if _wants_maintenance(severity, message):
                await _ensure_maintenance(db, machine, message, severity, now)
            return False

        cutoff = (now - timedelta(minutes=ALERT_COOLDOWN_MINUTES)).isoformat(timespec="seconds")
        recent = await db.alerts.find_one(
            {
                "machineId": machine_id,
                "failureType": {"$ne": OFFLINE_FAILURE_TYPE},
                "severity": severity,
                "timestamp": {"$gte": cutoff},
            },
            {"_id": 0, "id": 1},
        )
        if recent is not None:
            return False

        sensor = str(message.get("dominantSensor") or "unknown").replace("_", " ").title()
        await db.alerts.insert_one(
            {
                "id": await _next_id(db, "alerts", "alerts", "ALT"),
                "timestamp": message["time"],
                "machineId": machine_id,
                "machineName": machine.get("name", machine_id),
                "severity": severity,
                "failureType": sensor,
                "status": "open",
                "description": message.get("recommendation")
                or f"{sensor} reading is outside the normal range (score {message['anomalyScore']}).",
            }
        )
        if _wants_maintenance(severity, message):
            await _ensure_maintenance(db, machine, message, severity, now)
        return True
    except Exception as exc:  # noqa: BLE001  (never break the live stream because of an alert)
        print(f"[alerts] could not raise alert for {message.get('machineId')}: {exc}")
        return False


async def _ensure_maintenance(db, machine: dict, message: dict, severity: str, now: datetime) -> None:
    machine_id = message["machineId"]
    risk = _STATUS_TO_RISK[severity]
    due = (now + timedelta(days=_DUE_DAYS[severity])).isoformat(timespec="seconds")
    open_item = await db.maintenance.find_one(
        {"machineId": machine_id, "status": {"$in": ["pending", "scheduled"]}}, {"_id": 0, "id": 1, "risk": 1}
    )
    if open_item is not None:
        if risk == "high" and open_item.get("risk") != "high":      # got worse: upgrade the item
            await db.maintenance.update_one(
                {"id": open_item["id"]}, {"$set": {"risk": "high", "dueDate": due}}
            )
        return
    sensor = str(message.get("dominantSensor") or "unknown").replace("_", " ").title()
    await db.maintenance.insert_one(
        {
            "id": await _next_id(db, "maintenance", "maintenance", "MNT"),
            "machineId": machine_id,
            "machineName": machine.get("name", machine_id),
            "risk": risk,
            "predictedFailure": f"{sensor} anomaly",
            "recommendation": message.get("recommendation") or "Inspect machine.",
            "confidence": min(0.99, round(float(message["anomalyScore"]) / 2.0 + 0.5, 2)),
            "dueDate": due,
            "status": "pending",
        }
    )


# ---------------------------------------------------------------------------
# Data-quality alert: sensor offline
# ---------------------------------------------------------------------------

async def raise_offline_alert(db, machine: dict, silent_seconds: float) -> bool:
    """One 'Sensor offline' alert per silent machine. Returns True when created."""
    try:
        machine_id = machine["id"]
        existing = await db.alerts.find_one(
            {"machineId": machine_id, "failureType": OFFLINE_FAILURE_TYPE, "status": {"$in": ["open", "acknowledged"]}},
            {"_id": 0, "id": 1},
        )
        if existing is not None:
            return False
        minutes = max(1, int(round(silent_seconds / 60.0)))
        await db.alerts.insert_one(
            {
                "id": await _next_id(db, "alerts", "alerts", "ALT"),
                "timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "machineId": machine_id,
                "machineName": machine.get("name", machine_id),
                "severity": "warning",
                "failureType": OFFLINE_FAILURE_TYPE,
                "status": "open",
                "description": f"No sensor data from {machine.get('name', machine_id)} for about {minutes} min. "
                               "Check the sensor, the gateway and the network connection.",
            }
        )
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"[alerts] could not raise offline alert for {machine.get('id')}: {exc}")
        return False


async def resolve_offline_alerts(db, machine_id: str) -> int:
    """The machine reports again -> close its 'Sensor offline' alerts. Returns how many."""
    try:
        result = await db.alerts.update_many(
            {"machineId": machine_id, "failureType": OFFLINE_FAILURE_TYPE, "status": {"$in": ["open", "acknowledged"]}},
            {"$set": {"status": "resolved"}},
        )
        return int(getattr(result, "modified_count", 0) or 0)
    except Exception as exc:  # noqa: BLE001
        print(f"[alerts] could not close offline alerts for {machine_id}: {exc}")
        return 0