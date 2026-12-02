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
  * after a PERSON resolved an alert, the same severity is not raised again for
    ALERT_COOLDOWN_MINUTES (an incident that closed itself because the machine recovered
    does not start a cooldown: the next failure is a new incident)
  * at most one pending/scheduled maintenance item per machine

Data-quality alert: when a sensor goes silent the watchdog calls
raise_offline_alert(); the alert is closed automatically
(resolve_offline_alerts) as soon as the machine reports again.

INCIDENT LIFECYCLE (one alert = one incident of one machine)
  * every scored reading of a machine that has an active alert updates it live:
    lastSeenAt, lastScore, currentSeverity, peakScore, peakSeverity, readingCount
  * Warning -> Critical: the new Critical alert takes over the timeline of the Warning
    alert (same start time, "escalated" event) and the Warning alert is closed with
    closeReason "escalated", so a machine never shows two active lines for one incident
  * the machine is Normal again (the steady status, after STATUS_RECOVER_READINGS good
    readings) -> its active alerts close themselves (except Critical ones while
    KEEP_CRITICAL_UNTIL_RESOLVED is True; a person resolves those): status "resolved", resolvedBy
    "system", closeReason "recovered", recoveredAt/endedAt and durationSeconds are filled
  * a person pressing Ack / Resolve is recorded by routers/alerts.py with the helpers below
  * alerts created before this feature have no timeline: they close like the others,
    but their durationSeconds stays empty (unknown)
"""
from datetime import datetime, timedelta, timezone

from pymongo import ReturnDocument

ALERT_COOLDOWN_MINUTES = 10
# True  = an incident that reached CRITICAL stays in "Active" (showing "now Normal") until a person
#         presses Resolve; only Warning incidents close themselves when the machine recovers.
# False = every incident closes itself when the machine is Normal again.
KEEP_CRITICAL_UNTIL_RESOLVED = True
OFFLINE_FAILURE_TYPE = "Sensor offline"
ACTIVE_STATUSES = ["open", "acknowledged"]
_SEVERITY_RANK = {"info": 0, "warning": 1, "critical": 2}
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


# ---------------------------------------------------------------------------
# Incident helpers (also used by routers/alerts.py)
# ---------------------------------------------------------------------------

def _parse_time(value) -> datetime | None:
    """ISO text -> aware UTC datetime (None when it cannot be read)."""
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def duration_seconds(started, ended) -> int | None:
    a, b = _parse_time(started), _parse_time(ended)
    if a is None or b is None:
        return None
    return max(0, int((b - a).total_seconds()))


def is_tracked(alert: dict) -> bool:
    """False for alerts created before incident tracking existed (their duration is unknown)."""
    return bool(alert.get("events")) or alert.get("lastSeenAt") is not None


def add_event(alert: dict, when: str, kind: str, severity: str | None = None, by: str | None = None) -> list:
    """The alert's timeline with one more event at the end (a new list, the alert is not changed)."""
    events = list(alert.get("events") or [])
    event = {"time": when, "type": kind}
    if severity:
        event["severity"] = severity
    if by:
        event["by"] = by
    events.append(event)
    return events


_CLOSE_EVENT = {"recovered": "recovered", "escalated": "escalated", "manual": "resolved"}


def build_close_update(alert: dict, when: str, reason: str, by: str, recovered: bool) -> dict:
    """The $set that closes an alert. reason: 'recovered' | 'escalated' | 'manual'."""
    changes = {
        "status": "resolved",
        "resolvedAt": when,
        "resolvedBy": by,
        "endedAt": when,
        "closeReason": reason,
        "durationSeconds": duration_seconds(alert.get("startedAt") or alert.get("timestamp"), when) if is_tracked(alert) else None,
        "events": add_event(alert, when, _CLOSE_EVENT[reason], by=None if by == "system" else by),
    }
    if recovered:
        changes["recoveredAt"] = when
    return changes


async def _active_docs(db, machine_id: str) -> list:
    """The machine's open / acknowledged alerts about its readings ('Sensor offline' has its own rules)."""
    docs = await db.alerts.find(
        {"machineId": machine_id, "status": {"$in": ACTIVE_STATUSES}}, {"_id": 0}
    ).to_list(length=None)
    return [d for d in docs if d.get("failureType") != OFFLINE_FAILURE_TYPE]


async def _track_active(db, message: dict) -> None:
    """Live update of the machine's active alerts with the newest reading."""
    try:
        docs = await _active_docs(db, message["machineId"])
        severity = message["status"]
        score = message.get("anomalyScore")
        for doc in docs:
            old_peak = doc.get("peakSeverity") or doc.get("severity") or "warning"
            peak_severity = severity if _SEVERITY_RANK.get(severity, 0) > _SEVERITY_RANK.get(old_peak, 0) else old_peak
            old_score = doc.get("peakScore")
            if score is None:
                peak_score = old_score
            elif old_score is None:
                peak_score = score
            else:
                peak_score = max(score, old_score)
            await db.alerts.update_one(
                {"id": doc["id"], "status": {"$in": ACTIVE_STATUSES}},
                {"$set": {
                    "lastSeenAt": message["time"],
                    "lastScore": score,
                    "currentSeverity": severity,
                    "peakScore": peak_score,
                    "peakSeverity": peak_severity,
                    "readingCount": int(doc.get("readingCount") or 0) + 1,
                }},
            )
    except Exception as exc:  # noqa: BLE001
        print(f"[alerts] could not update the active alerts of {message.get('machineId')}: {exc}")


async def _auto_recover(db, message: dict) -> int:
    """The machine is Normal again -> close its active alerts. Returns how many were closed."""
    closed = 0
    try:
        for doc in await _active_docs(db, message["machineId"]):
            reached = doc.get("peakSeverity") or doc.get("severity")
            if KEEP_CRITICAL_UNTIL_RESOLVED and reached == "critical":
                # A person must Resolve it (the machine is Normal again, but somebody should look at it).
                # Keep its live numbers current so the list shows "now normal" and the real score.
                await db.alerts.update_one(
                    {"id": doc["id"], "status": {"$in": ACTIVE_STATUSES}},
                    {"$set": {
                        "lastSeenAt": message["time"],
                        "lastScore": message.get("anomalyScore"),
                        "currentSeverity": message["status"],
                    }},
                )
                continue
            await db.alerts.update_one(
                {"id": doc["id"], "status": {"$in": ACTIVE_STATUSES}},
                {"$set": build_close_update(doc, message["time"], "recovered", "system", recovered=True)},
            )
            closed += 1
    except Exception as exc:  # noqa: BLE001
        print(f"[alerts] could not close the alerts of {message.get('machineId')}: {exc}")
    return closed


def _wants_maintenance(severity: str, message: dict) -> bool:
    """Only when the machine stayed abnormal for several readings in a row (message['sustained']).
    A short spike that goes away again gets an alert, but no maintenance job."""
    return bool(message.get("sustained"))


async def raise_alert_if_needed(db, machine: dict, message: dict) -> bool:
    """machine = the machine document BEFORE this reading; message = the scored reading.
    Warning/Critical: creates an alert when needed and keeps the active alert up to date.
    Normal: closes the machine's active alerts. Returns True when a new alert was created."""
    severity = message.get("status")
    if severity == "normal":
        await _auto_recover(db, message)
        return False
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
            await _track_active(db, message)
            if _wants_maintenance(severity, message):
                await _ensure_maintenance(db, machine, message, severity, now)
            return False

        # Cooldown: a person resolved an alert of this severity a moment ago -> do not raise it again at once.
        # An incident that closed itself (machine recovered) or was taken over by a Critical does not count:
        # the steady status already needs several good / bad readings in a row, so a new failure is a new incident.
        cutoff = (now - timedelta(minutes=ALERT_COOLDOWN_MINUTES)).isoformat(timespec="seconds")
        recent_docs = await db.alerts.find(
            {
                "machineId": machine_id,
                "failureType": {"$ne": OFFLINE_FAILURE_TYPE},
                "severity": severity,
                "timestamp": {"$gte": cutoff},
            },
            {"_id": 0, "id": 1, "closeReason": 1},
        ).to_list(length=None)
        if any(d.get("closeReason") not in ("recovered", "escalated") for d in recent_docs):
            await _track_active(db, message)
            return False

        sensor = str(message.get("dominantSensor") or "unknown").replace("_", " ").title()
        score = message.get("anomalyScore")
        when = message["time"]

        # A lower-severity alert of this machine that is still active becomes part of this incident.
        prior = await _active_docs(db, machine_id)
        started, events, readings, peak_score, peak_severity = when, [], 0, score, severity
        if prior:
            prior.sort(key=lambda d: str(d.get("startedAt") or d.get("timestamp") or ""))
            first = prior[0]
            started = first.get("startedAt") or first.get("timestamp") or when
            events = list(first.get("events") or [
                {"time": first.get("timestamp") or when, "type": "started", "severity": first.get("severity")}
            ])
            events.append({"time": when, "type": "escalated", "severity": severity})
            readings = sum(int(d.get("readingCount") or 0) for d in prior)
            scores = [d["peakScore"] for d in prior if d.get("peakScore") is not None]
            if score is not None and scores:
                peak_score = max(score, *scores)
            elif scores:
                peak_score = max(scores)
            for d in prior:
                if _SEVERITY_RANK.get(d.get("peakSeverity") or d.get("severity") or "", 0) > _SEVERITY_RANK.get(peak_severity, 0):
                    peak_severity = d.get("peakSeverity") or d["severity"]
        else:
            events = [{"time": when, "type": "started", "severity": severity}]

        await db.alerts.insert_one(
            {
                "id": await _next_id(db, "alerts", "alerts", "ALT"),
                "timestamp": when,
                "startedAt": started,
                "machineId": machine_id,
                "machineName": machine.get("name", machine_id),
                "severity": severity,
                "failureType": sensor,
                "status": "open",
                "description": message.get("recommendation")
                or f"{sensor} reading is outside the normal range (score {message['anomalyScore']}).",
                "currentSeverity": severity,
                "lastSeenAt": when,
                "lastScore": score,
                "peakScore": peak_score,
                "peakSeverity": peak_severity,
                "readingCount": readings + 1,
                "events": events,
            }
        )
        for doc in prior:                                    # only after the new alert exists
            await db.alerts.update_one(
                {"id": doc["id"], "status": {"$in": ACTIVE_STATUSES}},
                {"$set": build_close_update(doc, when, "escalated", "system", recovered=False)},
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
    open_item = await db.maintenance_items.find_one(
        {"machineId": machine_id, "status": {"$in": ["pending", "scheduled"]}}, {"_id": 0, "id": 1, "risk": 1}
    )
    if open_item is not None:
        if risk == "high" and open_item.get("risk") != "high":      # got worse: upgrade the item
            await db.maintenance_items.update_one(
                {"id": open_item["id"]}, {"$set": {"risk": "high", "dueDate": due}}
            )
        return
    sensor = str(message.get("dominantSensor") or "unknown").replace("_", " ").title()
    await db.maintenance_items.insert_one(
        {
            "id": await _next_id(db, "maintenance", "maintenance_items", "MNT"),
            "machineId": machine_id,
            "machineName": machine.get("name", machine_id),
            "risk": risk,
            "predictedFailure": f"{sensor} anomaly",
            "recommendation": message.get("recommendation") or "Inspect machine.",
            "confidence": min(0.99, round(float(message["anomalyScore"]) / 2.0 + 0.5, 2)),
            "dueDate": due,
            "status": "pending",
            "source": "auto",          # made by the backend itself (the old demo items from seed_db.py have no source)
            "createdAt": now.isoformat(timespec="seconds"),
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
        when = datetime.now(timezone.utc).isoformat(timespec="seconds")
        await db.alerts.insert_one(
            {
                "id": await _next_id(db, "alerts", "alerts", "ALT"),
                "timestamp": when,
                "startedAt": when,
                "machineId": machine_id,
                "machineName": machine.get("name", machine_id),
                "severity": "warning",
                "failureType": OFFLINE_FAILURE_TYPE,
                "status": "open",
                "description": f"No sensor data from {machine.get('name', machine_id)} for about {minutes} min. "
                               "Check the sensor, the gateway and the network connection.",
                "currentSeverity": "warning",
                "peakSeverity": "warning",
                "readingCount": 0,
                "events": [{"time": when, "type": "started", "severity": "warning"}],
            }
        )
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"[alerts] could not raise offline alert for {machine.get('id')}: {exc}")
        return False


async def resolve_offline_alerts(db, machine_id: str) -> int:
    """The machine reports again -> close its 'Sensor offline' alerts. Returns how many."""
    try:
        docs = await db.alerts.find(
            {"machineId": machine_id, "failureType": OFFLINE_FAILURE_TYPE, "status": {"$in": ACTIVE_STATUSES}},
            {"_id": 0},
        ).to_list(length=None)
        when = datetime.now(timezone.utc).isoformat(timespec="seconds")
        for doc in docs:
            await db.alerts.update_one(
                {"id": doc["id"], "status": {"$in": ACTIVE_STATUSES}},
                {"$set": build_close_update(doc, when, "recovered", "system", recovered=True)},
            )
        return len(docs)
    except Exception as exc:  # noqa: BLE001
        print(f"[alerts] could not close offline alerts for {machine_id}: {exc}")
        return 0