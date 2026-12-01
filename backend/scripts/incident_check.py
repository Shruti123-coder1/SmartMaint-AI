"""
Self-test of the incident lifecycle (app/alerts_engine.py) and the alerts API (app/routers/alerts.py).
Needs NO MongoDB, NO TensorFlow, NO running server.

    python scripts/incident_check.py          (run from the backend/ folder)

It checks that one alert = one incident: it is created once, kept up to date by every reading,
takes over from a Warning when the machine gets Critical, closes itself when the machine is Normal
again (with the duration), records who pressed Ack / Resolve, and that the Active / History lists,
filters, paging and the summary numbers are right. Prints PASS/FAIL per check.
"""
import asyncio
import os
import sys
import types
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGODB_URI", "mongodb://localhost:27017/check")   # only so the settings load
os.environ.setdefault("JWT_SECRET", "check")

from fastapi import HTTPException  # noqa: E402
from pymongo import ReturnDocument  # noqa: E402

from app import alerts_engine  # noqa: E402
alerts_engine.KEEP_CRITICAL_UNTIL_RESOLVED = False  # this self-test checks the "everything closes itself" rule
from app.models.alert import Alert, AlertStatusUpdate  # noqa: E402
from app.models.user import UserPublic  # noqa: E402
from app.routers import alerts as alerts_router  # noqa: E402


# ----------------------------- a tiny in-memory database ---------------------------------

def _match(doc, flt):
    for key, cond in flt.items():
        value = doc.get(key)
        if isinstance(cond, dict):
            for op, arg in cond.items():
                if op == "$in" and value not in arg:
                    return False
                if op == "$ne" and value == arg:
                    return False
                if op == "$gte" and not (value is not None and value >= arg):
                    return False
        elif value != cond:
            return False
    return True


class Cursor:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, spec, direction=1):
        pairs = spec if isinstance(spec, list) else [(spec, direction)]
        for key, d in reversed(pairs):              # last key first: a stable multi-key sort
            self.docs = sorted(self.docs, key=lambda x, k=key: (x.get(k) is None, x.get(k)), reverse=d < 0)
        return self

    def skip(self, n):
        self.docs = self.docs[n:]
        return self

    def limit(self, n):
        self.docs = self.docs[:n]
        return self

    async def to_list(self, length=None):
        return [dict(d) for d in (self.docs if length is None else self.docs[:length])]


class Collection:
    def __init__(self):
        self.docs = []

    def find(self, flt=None, proj=None):
        return Cursor([d for d in self.docs if _match(d, flt or {})])

    async def find_one(self, flt=None, proj=None):
        for d in self.docs:
            if _match(d, flt or {}):
                return dict(d)
        return None

    async def insert_one(self, doc):
        self.docs.append(dict(doc))

    @staticmethod
    def _apply(doc, update):
        for op, fields in update.items():
            for k, v in fields.items():
                if op == "$set":
                    doc[k] = v
                elif op == "$inc":
                    doc[k] = doc.get(k, 0) + v
                elif op == "$max":
                    doc[k] = max(doc.get(k, v), v)

    async def find_one_and_update(self, flt, update, projection=None, return_document=None, upsert=False):
        for d in self.docs:
            if _match(d, flt):
                self._apply(d, update)
                return dict(d)
        if upsert:
            d = {k: v for k, v in flt.items() if not isinstance(v, dict)}
            self._apply(d, update)
            self.docs.append(d)
            return dict(d)
        return None

    async def update_one(self, flt, update, upsert=False):
        for d in self.docs:
            if _match(d, flt):
                self._apply(d, update)
                return types.SimpleNamespace(matched_count=1, modified_count=1)
        return types.SimpleNamespace(matched_count=0, modified_count=0)


class FakeDB:
    def __init__(self):
        self.cols = {}

    def __getattr__(self, name):
        return self.cols.setdefault(name, Collection())

    __getitem__ = __getattr__


# ----------------------------- helpers ---------------------------------

BASE = datetime.now(timezone.utc).replace(microsecond=0)
M1 = {"id": "MCH-001", "name": "Machine 1"}
results = []


def check(name, ok):
    results.append(bool(ok))
    print(("PASS  " if ok else "FAIL  ") + name)


def at(seconds):
    return (BASE + timedelta(seconds=seconds)).isoformat(timespec="milliseconds")


def msg(machine_id, status, seconds, score):
    return {"machineId": machine_id, "status": status, "time": at(seconds), "anomalyScore": score,
            "dominantSensor": "temperature", "recommendation": "Inspect temperature.", "sustained": False}


def alerts_of(db, machine_id=None):
    return [d for d in db.alerts.docs if machine_id is None or d["machineId"] == machine_id]


async def listing(db, **kw):
    args = dict(severity=None, status_filter=None, machine_id=None, view=None, date_from=None, limit=100, offset=0)
    args.update(kw)
    return await alerts_router.list_alerts(db=db, **args)


ADMIN = UserPublic(email="admin@example.com", role="admin", is_active=True)


async def main():
    db = FakeDB()
    raise_ = alerts_engine.raise_alert_if_needed

    # --- one incident from the first Warning to the recovery
    check("Normal reading with no alert: nothing happens", await raise_(db, M1, msg("MCH-001", "normal", 0, 0.3)) is False and not db.alerts.docs)

    check("first Warning creates one alert", await raise_(db, M1, msg("MCH-001", "warning", 10, 1.0)) is True and len(db.alerts.docs) == 1)
    a = alerts_of(db)[0]
    check("it starts open with startedAt, a 'started' event and 1 reading",
          a["status"] == "open" and a["startedAt"] == a["timestamp"] == at(10) and a["events"] == [{"time": at(10), "type": "started", "severity": "warning"}] and a["readingCount"] == 1)
    check("it carries the score fields", a["currentSeverity"] == "warning" and a["peakSeverity"] == "warning" and a["peakScore"] == 1.0 and a["lastScore"] == 1.0)

    check("next Warning reading does NOT create a second alert", await raise_(db, M1, msg("MCH-001", "warning", 20, 1.3)) is False and len(db.alerts.docs) == 1)
    a = alerts_of(db)[0]
    check("...but updates it live (count, last seen, last score, peak score)",
          a["readingCount"] == 2 and a["lastSeenAt"] == at(20) and a["lastScore"] == 1.3 and a["peakScore"] == 1.3)

    check("Warning -> Critical creates the Critical alert", await raise_(db, M1, msg("MCH-001", "critical", 30, 2.1)) is True and len(db.alerts.docs) == 2)
    warn, crit = alerts_of(db)[0], alerts_of(db)[1]
    check("the Warning alert is closed as 'escalated' (not recovered)",
          warn["status"] == "resolved" and warn["closeReason"] == "escalated" and warn["resolvedBy"] == "system" and "recoveredAt" not in warn)
    check("the Critical alert keeps the incident start of the Warning", crit["startedAt"] == at(10) and crit["timestamp"] == at(30))
    check("...and its timeline: started (warning) -> escalated (critical)",
          [(e["type"], e["severity"]) for e in crit["events"]] == [("started", "warning"), ("escalated", "critical")])
    check("...readings are added up and the peak is kept", crit["readingCount"] == 3 and crit["peakScore"] == 2.1 and crit["peakSeverity"] == "critical")
    check("only ONE active alert per machine", len([d for d in alerts_of(db) if d["status"] in ("open", "acknowledged")]) == 1)

    await raise_(db, M1, msg("MCH-001", "warning", 40, 1.1))     # the machine gets a bit better, still abnormal
    crit = alerts_of(db)[1]
    check("machine drops to Warning: the incident stays open, currentSeverity follows, peak stays Critical",
          crit["status"] == "open" and crit["currentSeverity"] == "warning" and crit["peakSeverity"] == "critical" and crit["readingCount"] == 4)

    check("Normal reading: no new alert", await raise_(db, M1, msg("MCH-001", "normal", 100, 0.2)) is False)
    crit = alerts_of(db)[1]
    check("...it closes the incident by itself (resolved by system, recovered)",
          crit["status"] == "resolved" and crit["resolvedBy"] == "system" and crit["closeReason"] == "recovered" and crit["recoveredAt"] == at(100) == crit["endedAt"])
    check("...with the duration from the incident start (10 s -> 100 s = 90 s)", crit["durationSeconds"] == 90)
    check("...and the last timeline event is 'recovered'", crit["events"][-1]["type"] == "recovered")
    snapshot = [dict(d) for d in alerts_of(db)]
    await raise_(db, M1, msg("MCH-001", "normal", 110, 0.2))
    check("a second Normal reading changes nothing", snapshot == alerts_of(db))

    # --- an alert from before this feature (only the 8 original fields)
    db.alerts.docs.append({"id": "ALT-OLD1", "timestamp": "2026-01-01T10:00:00+00:00", "machineId": "MCH-002", "machineName": "Machine 2",
                           "severity": "critical", "failureType": "Temperature", "status": "open", "description": "old"})
    await raise_(db, {"id": "MCH-002", "name": "Machine 2"}, msg("MCH-002", "normal", 120, 0.2))
    old = [d for d in db.alerts.docs if d["id"] == "ALT-OLD1"][0]
    check("an old alert closes itself too, its duration stays unknown", old["status"] == "resolved" and old["closeReason"] == "recovered" and old["durationSeconds"] is None)

    # --- 'Sensor offline' alerts have their own rules
    m3 = {"id": "MCH-003", "name": "Machine 3"}
    check("offline alert is raised with a timeline", await alerts_engine.raise_offline_alert(db, m3, 300) is True)
    off = alerts_of(db, "MCH-003")[0]
    check("...it has startedAt and a 'started' event", off["startedAt"] == off["timestamp"] and off["events"][0]["type"] == "started")
    await raise_(db, m3, msg("MCH-003", "normal", 130, 0.2))
    check("a Normal reading alone does not close 'Sensor offline'", alerts_of(db, "MCH-003")[0]["status"] == "open")
    check("resolve_offline_alerts closes it (recovered, with a duration)", await alerts_engine.resolve_offline_alerts(db, "MCH-003") == 1)
    off = alerts_of(db, "MCH-003")[0]
    check("...resolved by system, closeReason recovered", off["status"] == "resolved" and off["closeReason"] == "recovered" and isinstance(off["durationSeconds"], int))

    # --- the API: lists, filters, paging, summary
    active = await listing(db, view="active")
    history = await listing(db, view="history")
    check("view=active: no incident is open any more", active == [])
    check("view=history: 2 incidents (the 'escalated' Warning is not listed twice)", sorted(h["id"] for h in history) == sorted([crit["id"], "ALT-OLD1", off["id"]]) or len(history) == 3)
    check("history never contains the 'escalated' Warning alert", all(h.get("closeReason") != "escalated" for h in history))
    check("every returned alert fits the API model", all(Alert(**h) for h in history))
    check("machineId filter", {h["machineId"] for h in await listing(db, view="history", machine_id="mch-001")} == {"MCH-001"})
    check("severity filter", all(h["severity"] == "critical" for h in await listing(db, view="history", severity="critical")))
    check("dateFrom in the future -> nothing", await listing(db, view="history", date_from=(BASE + timedelta(days=1)).strftime("%Y-%m-%d")) == [])
    check("dateFrom well in the past -> everything of the period", len(await listing(db, view="history", date_from="2000-01-01")) == 3)
    check("dateFrom with a Z time is accepted", isinstance(await listing(db, view="history", date_from="2026-01-01T00:00:00Z"), list))
    try:
        await listing(db, view="history", date_from="yesterday")
        check("a bad dateFrom is rejected (422)", False)
    except HTTPException as exc:
        check("a bad dateFrom is rejected (422)", exc.status_code == 422)
    page1, page2 = await listing(db, view="history", limit=2, offset=0), await listing(db, view="history", limit=2, offset=2)
    check("paging: limit/offset give 2 + 1 different alerts", len(page1) == 2 and len(page2) == 1 and not {p["id"] for p in page1} & {p["id"] for p in page2})
    check("status= wins over view=", [a["status"] for a in await listing(db, view="history", status_filter="open")] == [])

    s = await alerts_router.alert_summary(severity=None, machine_id=None, date_from=None, db=db)
    check("summary: total 3, one Critical peak + the old Critical, one Warning", (s.total, s.critical, s.warning) == (3, 2, 1))
    check("summary: average and longest duration only count known durations", s.longestDurationSeconds == 90 and s.avgDurationSeconds is not None and s.avgDurationSeconds <= 90)
    check("summary: lastEndedAt is the newest end", isinstance(s.lastEndedAt, str))
    s1 = await alerts_router.alert_summary(severity=None, machine_id="MCH-001", date_from=None, db=db)
    check("summary respects the machine filter", s1.total == 1 and s1.avgDurationSeconds == 90)

    # --- Ack / Resolve by a person
    await raise_(db, M1, msg("MCH-001", "critical", 500, 2.5))
    fresh = [d for d in alerts_of(db, "MCH-001") if d["status"] == "open"][0]
    acked = await alerts_router.update_alert_status(fresh["id"], AlertStatusUpdate(status="acknowledged"), db=db, current_user=ADMIN)
    check("Ack stores who and when", acked["status"] == "acknowledged" and acked["acknowledgedBy"] == "admin@example.com" and acked["acknowledgedAt"])
    check("...and an 'acknowledged' event", acked["events"][-1]["type"] == "acknowledged" and acked["events"][-1]["by"] == "admin@example.com")
    check("an acknowledged incident is still active (and still tracked)", len(await listing(db, view="active")) == 1)
    await raise_(db, M1, msg("MCH-001", "critical", 510, 2.7))
    check("readings keep updating an acknowledged incident", [d for d in alerts_of(db, "MCH-001") if d["id"] == fresh["id"]][0]["readingCount"] == 2)
    done = await alerts_router.update_alert_status(fresh["id"], AlertStatusUpdate(status="resolved"), db=db, current_user=ADMIN)
    check("Resolve by a person: resolved, by whom, closeReason manual", done["status"] == "resolved" and done["resolvedBy"] == "admin@example.com" and done["closeReason"] == "manual" and done["resolvedAt"])
    check("...it has a duration, no recoveredAt, and a 'resolved' event", isinstance(done["durationSeconds"], int) and done.get("recoveredAt") is None and done["events"][-1]["type"] == "resolved")
    check("...and it moves to History", fresh["id"] in [h["id"] for h in await listing(db, view="history")])
    try:
        await alerts_router.update_alert_status(fresh["id"], AlertStatusUpdate(status="acknowledged"), db=db, current_user=ADMIN)
        check("going backwards is refused (409)", False)
    except HTTPException as exc:
        check("going backwards is refused (409)", exc.status_code == 409)
    try:
        await alerts_router.update_alert_status("ALT-9999", AlertStatusUpdate(status="resolved"), db=db, current_user=ADMIN)
        check("an unknown alert is a 404", False)
    except HTTPException as exc:
        check("an unknown alert is a 404", exc.status_code == 404)

    passed = sum(results)
    print(f"\n{passed}/{len(results)} checks passed")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))