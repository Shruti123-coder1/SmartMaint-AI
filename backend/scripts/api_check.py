"""
Phase 13 - end-to-end check of the whole backend. The backend must be running.

    python scripts/api_check.py              # no PATCH/POST (only the WebSocket part writes, see below)
    python scripts/api_check.py --write      # also tests PATCH / POST (changes demo data)
    python scripts/api_check.py --skip-ws    # skip the WebSocket part (~15 s); with this, nothing is changed

Run it from the backend folder (it reads ml_artifacts/ to compare the API with
the notebook's own result files). Uses only the standard library plus the
`websockets` package that comes with uvicorn[standard].

What it checks
  1 health      2 auth and roles       3 machines (+ values vs target_final_results.csv)
  4 alerts      5 maintenance          6 reports
  7 model insights / trend / SHAP explain, compared with the notebook files
  8 live WebSocket (auth, replay, spacing, saved in the database)

Side effects
  * the WebSocket part (section 8) replays data for MCH-001: it saves a few live
    readings (MongoDB deletes them after 24 h) and updates that machine's
    current status / last values. Use --skip-ws to avoid it.
  * --write moves one alert and one maintenance item forward and adds two
    reports.
Run `python -m scripts.seed_db` afterwards to reset the demo data.
"""
import argparse
import asyncio
import csv
import json
import math
import os
import statistics
import sys
import time
import urllib.error
import urllib.request

try:
    import websockets
except ImportError:  # pragma: no cover
    websockets = None

ARTIFACTS = "ml_artifacts"
passed = failed = skipped = 0


# ----------------------------------------------------------------- helpers

def section(title):
    print(f"\n=== {title}")


def check(name, condition, detail=""):
    global passed, failed
    if condition:
        passed += 1
        print(f"PASS  {name}")
    else:
        failed += 1
        print(f"FAIL  {name}" + (f"\n      -> {detail}" if detail != "" else ""))
    return bool(condition)


def skip(name, reason):
    global skipped
    skipped += 1
    print(f"SKIP  {name} ({reason})")


def close(a, b, tol=1e-9):
    return a is not None and b is not None and math.isclose(a, b, rel_tol=tol, abs_tol=tol)


class Api:
    def __init__(self, base):
        self.base = base

    def call(self, method, path, body=None, token=None, timeout=180):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        request = urllib.request.Request(
            f"http://{self.base}{path}",
            data=json.dumps(body).encode() if body is not None else None,
            headers=headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                status, raw = response.status, response.read()
                content_type = response.headers.get("content-type", "")
        except urllib.error.HTTPError as error:
            status, raw, content_type = error.code, error.read(), error.headers.get("content-type", "")
        try:
            data = json.loads(raw) if raw else None
        except ValueError:
            data = raw.decode("utf-8", "replace")
        return status, data, content_type


def read_csv(name):
    path = os.path.join(ARTIFACTS, name)
    if not os.path.exists(path):
        return None
    with open(path, newline="", encoding="utf-8-sig") as handle:
        return list(csv.DictReader(handle))


def read_json(name):
    path = os.path.join(ARTIFACTS, name)
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


# ----------------------------------------------------------------- sections

def check_health(api):
    section("1. Health")
    status, data, _ = api.call("GET", "/")
    check("GET / is alive", status == 200 and data.get("status") == "ok", (status, data))
    status, data, _ = api.call("GET", "/health")
    check("GET /health: MongoDB connected and ML artifacts loaded",
          status == 200 and data.get("mongodb_connected") is True and data.get("ml_artifacts_loaded") is True, data)
    status, data, _ = api.call("GET", "/openapi.json")
    paths = set((data or {}).get("paths", {}))
    wanted = {"/auth/login", "/settings/users/", "/machines", "/machines/{machine_id}", "/machines/{machine_id}/history",
              "/alerts", "/alerts/{alert_id}", "/maintenance", "/maintenance/{item_id}", "/reports", "/reports/{report_id}",
              "/reports/{report_id}/download", "/model/insights", "/model/anomaly-trend", "/model/explain/{machine_id}"}
    check("all expected routes are registered", wanted <= paths, sorted(wanted - paths))


def check_auth(api, operator_password):
    section("2. Auth and roles")
    tokens = {}
    status, data, _ = api.call("POST", "/auth/login", {"email": "admin@smartmaint.ai", "password": "admin123"})
    if not check("admin login", status == 200 and data.get("role") == "admin" and data.get("token_type") == "bearer", (status, data)):
        return None
    tokens["admin"] = data["access_token"]
    status, data, _ = api.call("POST", "/auth/login", {"email": "operator@smartmaint.ai", "password": operator_password})
    if status == 200:
        check("operator login", data.get("role") == "operator", data)
        tokens["operator"] = data["access_token"]
    else:
        skip("operator login and role checks", f"login returned {status}; pass --operator-password if you changed it")
    status, _, _ = api.call("POST", "/auth/login", {"email": "admin@smartmaint.ai", "password": "definitely-wrong"})
    check("wrong password -> 401", status == 401, status)
    status, _, _ = api.call("POST", "/auth/login", {"email": "nobody@example.com", "password": "x"})
    check("unknown email -> 401", status == 401, status)
    status, _, _ = api.call("GET", "/machines")
    check("no token -> 401/403", status in (401, 403), status)
    status, _, _ = api.call("GET", "/machines", token="not-a-real-token")
    check("garbage token -> 401", status == 401, status)
    status, data, _ = api.call("GET", "/settings/users/", token=tokens["admin"])
    emails = {u["email"] for u in data} if status == 200 else set()
    check("admin can list users", status == 200 and "admin@smartmaint.ai" in emails and "operator@smartmaint.ai" in emails, (status, emails))
    check("user list never exposes password hashes", status == 200 and all(set(u) == {"email", "role"} for u in data), data)
    if "operator" in tokens:
        status, _, _ = api.call("GET", "/settings/users/", token=tokens["operator"])
        check("operator cannot list users -> 403 (role enforced server-side)", status == 403, status)
        status, _, _ = api.call("POST", "/settings/users/", {"email": "x@y.com", "password": "pw12345", "role": "operator"}, token=tokens["operator"])
        check("operator cannot create users -> 403", status == 403, status)
        status, _, _ = api.call("GET", "/machines", token=tokens["operator"])
        check("operator can read machines", status == 200, status)
    status, _, _ = api.call("GET", "/settings/users/")
    check("user list without token -> 401/403", status in (401, 403), status)
    return tokens


def check_machines(api, token):
    section("3. Machines")
    status, machines, _ = api.call("GET", "/machines", token=token)
    ids = [m["id"] for m in machines] if status == 200 else []
    check("GET /machines returns 50 machines MCH-001..MCH-050", ids == [f"MCH-{i:03d}" for i in range(1, 51)], (status, len(ids)))
    fields = {"id", "name", "type", "location", "status", "lastReading", "temperature", "vibration", "humidity",
              "pressure", "energy", "anomalyScore", "uptime"}
    check("every machine has all fields", all(fields <= set(m) for m in machines))
    check("status values are valid", {m["status"] for m in machines} <= {"normal", "warning", "critical", "idle"},
          {m["status"] for m in machines})
    counts = {}
    for m in machines:
        counts[m["status"]] = counts.get(m["status"], 0) + 1
    print(f"      status counts: {counts}")
    for state, expected in counts.items():
        s, data, _ = api.call("GET", f"/machines?status={state}", token=token)
        check(f"filter ?status={state} matches the full list ({expected})", s == 200 and len(data) == expected, (s, len(data or [])))
    s, _, _ = api.call("GET", "/machines?status=bogus", token=token)
    check("bad status filter -> 422", s == 422, s)
    s, data, _ = api.call("GET", "/machines/mch-001", token=token)
    check("detail works (case-insensitive id)", s == 200 and data["id"] == "MCH-001", s)
    s, _, _ = api.call("GET", "/machines/MCH-999", token=token)
    check("unknown machine -> 404", s == 404, s)
    s, hist, _ = api.call("GET", "/machines/MCH-001/history?limit=10", token=token)
    check("history: 10 readings, oldest -> newest",
          s == 200 and len(hist) == 10 and [h["time"] for h in hist] == sorted(h["time"] for h in hist), s)
    check("history readings have all fields",
          all({"machineId", "time", "temperature", "vibration", "humidity", "pressure", "energy", "anomalyScore"} <= set(h) for h in hist))
    for bad in ("0", "1001"):
        s, _, _ = api.call("GET", f"/machines/MCH-001/history?limit={bad}", token=token)
        check(f"history limit={bad} -> 422", s == 422, s)
    s, _, _ = api.call("GET", "/machines/MCH-999/history", token=token)
    check("history of unknown machine -> 404", s == 404, s)

    # served values == the notebook's results file
    rows = read_csv("target_final_results.csv")
    if rows is None:
        skip("seeded readings vs target_final_results.csv", "file not found")
        return
    lookup = {(r["machine_id"], r["timestamp"]): r for r in rows}
    s, hist, _ = api.call("GET", "/machines/MCH-030/history?limit=1000", token=token)
    seeded = [h for h in hist if h["time"].startswith("2025-")]
    matched = bad = 0
    for h in seeded:
        row = lookup.get(("30", h["time"][:19].replace("T", " ")))
        if row is not None and close(h["anomalyScore"], float(row["anomaly_score"]), 1e-6) \
                and close(h["temperature"], float(row["temperature"]), 1e-6) \
                and close(h["energy"], float(row["energy_consumption"]), 1e-6):
            matched += 1
        else:
            bad += 1
    check(f"MCH-030: {len(seeded)} seeded readings equal target_final_results.csv (score + sensors)",
          len(seeded) > 0 and bad == 0, f"{matched} match, {bad} differ")


def check_alerts(api, token, write):
    section("4. Alerts")
    s, alerts, _ = api.call("GET", "/alerts?limit=500", token=token)
    check("GET /alerts works and returns alerts", s == 200 and len(alerts) >= 1, (s, len(alerts or [])))
    if s != 200 or not alerts:
        return
    check("alert fields + valid values",
          all({"id", "timestamp", "machineId", "machineName", "severity", "failureType", "status", "description"} <= set(a) for a in alerts)
          and {a["severity"] for a in alerts} <= {"critical", "warning", "info"}
          and {a["status"] for a in alerts} <= {"open", "acknowledged", "resolved"})
    check("sorted newest first", [a["timestamp"] for a in alerts] == sorted((a["timestamp"] for a in alerts), reverse=True))
    print(f"      {len(alerts)} alerts")
    sev = alerts[0]["severity"]
    s, data, _ = api.call("GET", f"/alerts?severity={sev}", token=token)
    check(f"?severity={sev} returns only that severity", s == 200 and data and all(a["severity"] == sev for a in data), s)
    st = alerts[0]["status"]
    s, data, _ = api.call("GET", f"/alerts?status={st}", token=token)
    check(f"?status={st} returns only that status", s == 200 and data and all(a["status"] == st for a in data), s)
    mid = alerts[0]["machineId"]
    s, data, _ = api.call("GET", f"/alerts?machineId={mid.lower()}", token=token)
    check(f"?machineId={mid.lower()} filters (case-insensitive)", s == 200 and data and all(a["machineId"] == mid for a in data), s)
    s, data, _ = api.call("GET", "/alerts?limit=2", token=token)
    check("?limit=2", s == 200 and len(data) == 2, s)
    for query in ("limit=0", "severity=bogus", "status=bogus"):
        s, _, _ = api.call("GET", f"/alerts?{query}", token=token)
        check(f"?{query} -> 422", s == 422, s)
    s, data, _ = api.call("GET", f"/alerts/{alerts[0]['id'].lower()}", token=token)
    check("detail (case-insensitive id)", s == 200 and data["id"] == alerts[0]["id"], s)
    s, _, _ = api.call("GET", "/alerts/ALT-9999", token=token)
    check("unknown alert -> 404", s == 404, s)
    # read-safe PATCH checks: every one of these is rejected, nothing changes
    s, _, _ = api.call("PATCH", f"/alerts/{alerts[0]['id']}", {"status": alerts[0]["status"]}, token=token)
    check("PATCH to the same status -> 409", s == 409, s)
    s, _, _ = api.call("PATCH", f"/alerts/{alerts[0]['id']}", {"status": "bogus"}, token=token)
    check("PATCH invalid status -> 422", s == 422, s)
    s, _, _ = api.call("PATCH", "/alerts/ALT-9999", {"status": "resolved"}, token=token)
    check("PATCH unknown alert -> 404", s == 404, s)
    s, _, _ = api.call("PATCH", f"/alerts/{alerts[0]['id']}", {"status": "acknowledged"})
    check("PATCH without token -> 401/403", s in (401, 403), s)
    done = next((a for a in alerts if a["status"] != "open"), None)
    if done:
        s, _, _ = api.call("PATCH", f"/alerts/{done['id']}", {"status": "open"}, token=token)
        check("PATCH backwards (-> open) -> 409", s == 409, s)
    if not write:
        skip("alert status transitions open -> acknowledged -> resolved", "use --write")
        return
    target = next((a for a in alerts if a["status"] == "open"), None)
    if target is None:
        skip("alert status transitions", "no open alert left (re-run the seed)")
        return
    s, data, _ = api.call("PATCH", f"/alerts/{target['id']}", {"status": "acknowledged"}, token=token)
    check(f"{target['id']}: open -> acknowledged", s == 200 and data["status"] == "acknowledged", (s, data))
    s, data, _ = api.call("GET", f"/alerts/{target['id']}", token=token)
    check("change is saved", data["status"] == "acknowledged" and data["description"] == target["description"], data)
    s, data, _ = api.call("PATCH", f"/alerts/{target['id']}", {"status": "resolved"}, token=token)
    check(f"{target['id']}: acknowledged -> resolved", s == 200 and data["status"] == "resolved", (s, data))
    s, _, _ = api.call("PATCH", f"/alerts/{target['id']}", {"status": "open"}, token=token)
    check("resolved is final -> 409", s == 409, s)


def check_maintenance(api, token, write):
    section("5. Maintenance")
    s, items, _ = api.call("GET", "/maintenance?limit=500", token=token)
    check("GET /maintenance works and returns items", s == 200 and len(items) >= 1, (s, len(items or [])))
    if s != 200 or not items:
        return
    rank = {"high": 0, "medium": 1, "low": 2}
    check("item fields + valid values",
          all({"id", "machineId", "machineName", "risk", "predictedFailure", "recommendation", "confidence", "dueDate", "status"} <= set(i) for i in items)
          and {i["risk"] for i in items} <= set(rank) and {i["status"] for i in items} <= {"pending", "scheduled", "completed"})
    keys = [(rank[i["risk"]], i["dueDate"], i["id"]) for i in items]
    check("most urgent first (risk, then due date)", keys == sorted(keys))
    check("confidence is between 0 and 1", all(0 <= i["confidence"] <= 1 for i in items))
    print(f"      {len(items)} items")
    risk = items[0]["risk"]
    s, data, _ = api.call("GET", f"/maintenance?risk={risk}", token=token)
    check(f"?risk={risk} returns only that risk", s == 200 and data and all(i["risk"] == risk for i in data), s)
    st = items[0]["status"]
    s, data, _ = api.call("GET", f"/maintenance?status={st}", token=token)
    check(f"?status={st} returns only that status", s == 200 and data and all(i["status"] == st for i in data), s)
    s, data, _ = api.call("GET", "/maintenance?limit=2", token=token)
    check("?limit=2 keeps the most urgent", s == 200 and [i["id"] for i in data] == [i["id"] for i in items[:2]], s)
    for query in ("limit=0", "risk=bogus"):
        s, _, _ = api.call("GET", f"/maintenance?{query}", token=token)
        check(f"?{query} -> 422", s == 422, s)
    s, data, _ = api.call("GET", f"/maintenance/{items[0]['id'].lower()}", token=token)
    check("detail (case-insensitive id)", s == 200 and data["id"] == items[0]["id"], s)
    s, _, _ = api.call("GET", "/maintenance/MNT-9999", token=token)
    check("unknown item -> 404", s == 404, s)
    s, _, _ = api.call("PATCH", f"/maintenance/{items[0]['id']}", {"status": items[0]["status"]}, token=token)
    check("PATCH to the same status -> 409", s == 409, s)
    s, _, _ = api.call("PATCH", f"/maintenance/{items[0]['id']}", {"status": "bogus"}, token=token)
    check("PATCH invalid status -> 422", s == 422, s)
    s, _, _ = api.call("PATCH", "/maintenance/MNT-9999", {"status": "completed"}, token=token)
    check("PATCH unknown item -> 404", s == 404, s)
    s, _, _ = api.call("PATCH", f"/maintenance/{items[0]['id']}", {"status": "scheduled"})
    check("PATCH without token -> 401/403", s in (401, 403), s)
    if not write:
        skip("maintenance transitions pending -> scheduled -> completed", "use --write")
        return
    target = next((i for i in items if i["status"] == "pending"), None)
    if target is None:
        skip("maintenance transitions", "no pending item left (re-run the seed)")
        return
    s, data, _ = api.call("PATCH", f"/maintenance/{target['id']}", {"status": "scheduled"}, token=token)
    check(f"{target['id']}: pending -> scheduled", s == 200 and data["status"] == "scheduled", (s, data))
    s, data, _ = api.call("PATCH", f"/maintenance/{target['id']}", {"status": "completed"}, token=token)
    check(f"{target['id']}: scheduled -> completed", s == 200 and data["status"] == "completed", (s, data))
    s, _, _ = api.call("PATCH", f"/maintenance/{target['id']}", {"status": "pending"}, token=token)
    check("completed is final -> 409", s == 409, s)


def check_reports(api, token, write):
    section("6. Reports")
    s, data, _ = api.call("GET", "/reports", token=token)
    check("GET /reports works", s == 200 and isinstance(data, list), s)
    for query in ("status=bogus", "limit=0"):
        s, _, _ = api.call("GET", f"/reports?{query}", token=token)
        check(f"?{query} -> 422", s == 422, s)
    s, _, _ = api.call("GET", "/reports/RPT-9999", token=token)
    check("unknown report -> 404", s == 404, s)
    s, _, _ = api.call("GET", "/reports/RPT-9999/download", token=token)
    check("download of unknown report -> 404", s == 404, s)
    s, _, _ = api.call("POST", "/reports", {"type": "  ", "dateRange": "x", "machineFilter": "All Machines"}, token=token)
    check("blank report type -> 422 (nothing created)", s == 422, s)
    s, _, _ = api.call("POST", "/reports", {"type": "x"}, token=token)
    check("missing fields -> 422", s == 422, s)
    s, _, _ = api.call("POST", "/reports", {"type": "x", "dateRange": "y", "machineFilter": "All Machines"})
    check("POST without token -> 401/403", s in (401, 403), s)
    if not write:
        skip("create a report, wait for it, download it", "use --write")
        return
    s, a_list, _ = api.call("GET", "/alerts?limit=500", token=token)
    s, m_list, _ = api.call("GET", "/maintenance?limit=500", token=token)
    for flt, machines_expected in (("All Machines", 50), ("MCH-001 - Machine 1", 1)):
        s, created, _ = api.call("POST", "/reports", {"type": "API check report", "dateRange": "any", "machineFilter": flt}, token=token)
        check(f"POST report ({flt}) -> 201 generating",
              s == 201 and created["status"] == "generating" and created["id"].startswith("RPT-"), (s, created))
        if s != 201:
            continue
        rid, state = created["id"], "generating"
        for _ in range(30):
            _, record, _ = api.call("GET", f"/reports/{rid}", token=token)
            state = record["status"]
            if state == "ready":
                break
            time.sleep(1)
        check(f"{rid} becomes ready", state == "ready" and record["size"] not in ("-", ""), record)
        s, data, ctype = api.call("GET", f"/reports/{rid}/download", token=token)
        check(f"{rid} downloads as JSON", s == 200 and "json" in ctype and isinstance(data, dict), (s, ctype))
        if s == 200 and isinstance(data, dict):
            check(f"{rid}: machines total = {machines_expected}", data["machines"]["total"] == machines_expected, data["machines"])
            if flt == "All Machines":
                check(f"{rid}: alert and maintenance totals equal the API lists",
                      data["alerts"]["total"] == len(a_list) and data["maintenance"]["total"] == len(m_list),
                      (data["alerts"]["total"], len(a_list), data["maintenance"]["total"], len(m_list)))
    s, listing, _ = api.call("GET", "/reports", token=token)
    check("new reports are listed, newest first",
          s == 200 and len(listing) >= 2 and int(listing[0]["id"][4:]) > int(listing[1]["id"][4:]), s)


def check_model(api, token):
    section("7. Model insights, trend and SHAP (compared with the notebook files)")
    config = read_json("inference_config.json")
    da_rows = read_csv("before_after_DA_comparison.csv")
    runs = read_csv("strict_multiseed_results.csv")
    summary = read_csv("strict_multiseed_summary.csv")
    s, ins, _ = api.call("GET", "/model/insights", token=token)
    if not check("GET /model/insights works", s == 200, (s, ins)):
        return
    if config:
        check("features, sequence length, fusion weights equal inference_config.json",
              ins["features"] == config["dae_features"] and ins["sequence_length"] == config["seq_len"]
              and close(ins["fusion_weights"]["dae"], config["alpha"]) and close(ins["fusion_weights"]["gru"], config["beta"]),
              (ins["features"], ins["fusion_weights"]))
        check("thresholds equal inference_config.json",
              close(ins["thresholds"]["warning"], config["T_warning"]) and close(ins["thresholds"]["critical"], config["T_critical"]),
              ins["thresholds"])
    else:
        skip("config comparison", "inference_config.json not found")
    if da_rows:
        by_label = {(r[""] if "" in r else list(r.values())[0]).strip().lower(): r for r in da_rows}
        for key, label in (("before_da", "before_da"), ("after_da", "after_da")):
            expected = {k: float(v) for k, v in by_label[label].items() if k}
            got = ins[key]
            check(f"{key} (Precision, Recall, F1, MCC, ROC_AUC, MMD, Domain_Acc) equals before_after_DA_comparison.csv",
                  all(close(got[k], v) for k, v in expected.items()), {k: (got[k], v) for k, v in expected.items() if not close(got[k], v)})
        b, a = float(by_label["before_da"]["MMD"]), float(by_label["after_da"]["MMD"])
        check("MMD improvement = (before - after) / before", close(ins["mmd_improvement_percent"], (b - a) / b * 100, 1e-6), ins["mmd_improvement_percent"])
        check("DA success flag is consistent (F1 up and MMD down)",
              ins["domain_adaptation_success"] == (float(by_label["after_da"]["F1"]) > float(by_label["before_da"]["F1"]) and a < b))
        print(f"      DA: F1 {float(by_label['before_da']['F1']):.4f} -> {float(by_label['after_da']['F1']):.4f}, MMD improvement {ins['mmd_improvement_percent']:.1f}%")
    else:
        skip("DA comparison", "before_after_DA_comparison.csv not found")
    if runs:
        metrics = ["Precision", "Recall", "F1", "MCC", "ROC_AUC", "False_Alarm_Rate"]
        grouped = {}
        for r in runs:
            grouped.setdefault(r["variant"], []).append(r)
        api_rows = {v["variant"]: v for v in ins["validation"]}
        check("validation variants equal strict_multiseed_results.csv", list(api_rows) == list(grouped), list(api_rows))
        bad = []
        for variant, rs in grouped.items():
            for m in metrics:
                values = [float(r[m]) for r in rs]
                if variant not in api_rows or not close(api_rows[variant][m]["mean"], statistics.fmean(values)) \
                        or not close(api_rows[variant][m]["std"], statistics.stdev(values)):
                    bad.append((variant, m))
        check("every validation mean and std equals the notebook's per-seed results", not bad, bad[:3])
        check("validation_seeds equals the number of seeds in the file",
              ins["validation_seeds"] == len({r["seed"] for r in runs}), ins["validation_seeds"])
        d = api_rows.get("D) DAE + DA + GRU")
        if d:
            print(f"      validation D) DAE + DA + GRU: F1 {d['F1']['mean']:.4f} +- {d['F1']['std']:.4f}, ROC-AUC {d['ROC_AUC']['mean']:.4f} +- {d['ROC_AUC']['std']:.4f}")
    else:
        skip("validation comparison", "strict_multiseed_results.csv not found")
    if summary:
        mismatches = []
        api_rows = {v["variant"]: v for v in ins["validation"]}
        for r in summary:
            for m in ["Precision", "Recall", "F1", "MCC", "ROC_AUC", "False_Alarm_Rate"]:
                mean_text, std_text = [t.strip() for t in r[m].split("\u00b1")]
                v = api_rows.get(r["variant"])
                if not v or round(v[m]["mean"], 4) != round(float(mean_text), 4) or round(v[m]["std"], 4) != round(float(std_text), 4):
                    mismatches.append((r["variant"], m))
        check("validation also matches the rounded 'mean +- std' table in strict_multiseed_summary.csv", not mismatches, mismatches[:3])
    check("honest caveats are served with the metrics", len(ins.get("caveats", [])) >= 3)

    # trend
    s, trend, _ = api.call("GET", "/model/anomaly-trend", token=token)
    check("GET /model/anomaly-trend: at most 24 points, oldest -> newest",
          s == 200 and 0 < len(trend) <= 24 and [t["hour"] for t in trend] == sorted(t["hour"] for t in trend), (s, len(trend or [])))
    check("every point: warnings + anomalies <= readings and avg <= max",
          all(t["warnings"] + t["anomalies"] <= t["readings"] and t["avgScore"] <= t["maxScore"] + 1e-9 for t in trend))
    s, hist, _ = api.call("GET", "/machines/MCH-001/history?limit=1000", token=token)
    s2, tr3, _ = api.call("GET", "/model/anomaly-trend?machineId=MCH-001&hours=3", token=token)
    if s == 200 and s2 == 200 and len(hist) < 1000:
        warn, crit = ins["thresholds"]["warning"], ins["thresholds"]["critical"]
        buckets = {}
        for h in hist:
            b = buckets.setdefault(h["time"][:13], [0, 0, 0, []])
            b[0] += 1
            b[1] += warn < h["anomalyScore"] <= crit
            b[2] += h["anomalyScore"] > crit
            b[3].append(h["anomalyScore"])
        last3 = sorted(buckets)[-3:]
        same = [t["hour"][:13] for t in tr3] == last3 and all(
            t["readings"] == buckets[k][0] and t["warnings"] == buckets[k][1] and t["anomalies"] == buckets[k][2]
            and abs(t["avgScore"] - sum(buckets[k][3]) / len(buckets[k][3])) < 1e-3 for t, k in zip(tr3, last3))
        check("MCH-001 trend equals an independent hourly count from its history", same, tr3)
    else:
        skip("independent trend recount", "machine has 1000+ readings")
    s, _, _ = api.call("GET", "/model/anomaly-trend?machineId=MCH-999", token=token)
    check("trend of unknown machine -> 404", s == 404, s)
    for query in ("hours=0", "hours=169"):
        s, _, _ = api.call("GET", f"/model/anomaly-trend?{query}", token=token)
        check(f"trend ?{query} -> 422", s == 422, s)

    # SHAP
    features = (config or {}).get("dae_features") or ins["features"]
    for machine in ("MCH-001", "MCH-030"):
        started = time.time()
        s, e, _ = api.call("GET", f"/model/explain/{machine}", token=token)
        took = time.time() - started
        if not check(f"GET /model/explain/{machine} works ({took:.1f} s)", s == 200, (s, e)):
            continue
        additive = abs(e["baseValue"] + sum(e["contributions"].values()) - e["anomalyScore"])
        check(f"{machine}: SHAP is additive (base + contributions = score)", additive < 1e-6, f"gap {additive:.2e}")
        check(f"{machine}: features, shares and top sensor are consistent",
              e["features"] == features and abs(sum(e["sharePercent"].values()) - 100) < 0.6
              and e["topFeature"] == max(e["contributions"], key=e["contributions"].get))
        if config:
            check(f"{machine}: recommendation comes from the recommendation map",
                  e["recommendation"] == config["recommendation_map"][e["topFeature"]], e["recommendation"])
        print(f"      {machine}: top sensor {e['topFeature']} ({e['sharePercent'][e['topFeature']]}%), DAE score {e['anomalyScore']:.4f}, domain {e['domain']}")
        s, again, _ = api.call("GET", f"/model/explain/{machine.lower()}", token=token)
        check(f"{machine}: second call is served from the cache", s == 200 and again == e)
    s, _, _ = api.call("GET", "/model/explain/MCH-999", token=token)
    check("explain of unknown machine -> 404", s == 404, s)
    s, _, _ = api.call("GET", "/model/explain/MCH-001")
    check("explain without token -> 401/403", s in (401, 403), s)


async def ws_section(api, token, base):
    section("8. Live WebSocket")
    if websockets is None:
        skip("WebSocket checks", "the 'websockets' package is not installed")
        return
    config = read_json("inference_config.json")

    async def refused(url):
        try:
            async with websockets.connect(url, open_timeout=15) as ws:
                await asyncio.wait_for(ws.recv(), timeout=5)
            return False
        except websockets.exceptions.InvalidHandshake:
            return True
        except websockets.exceptions.ConnectionClosed:
            return True
        except Exception:
            return False

    check("no token -> refused", await refused(f"ws://{base}/ws/live/MCH-001"))
    check("garbage token -> refused", await refused(f"ws://{base}/ws/live/MCH-001?token=abc"))
    check("unknown machine -> refused", await refused(f"ws://{base}/ws/live/MCH-999?token={token}"))
    check("unknown scenario -> refused", await refused(f"ws://{base}/ws/live/MCH-001?token={token}&scenario=bogus"))

    messages = []
    try:
        async with websockets.connect(f"ws://{base}/ws/live/MCH-001?token={token}", open_timeout=15) as ws:
            hello = json.loads(await ws.recv())
            check("hello message (mode=replay, features, thresholds)",
                  hello.get("type") == "hello" and hello.get("mode") == "replay" and hello["machineId"] == "MCH-001", hello)
            if config:
                check("hello thresholds equal inference_config.json",
                      close(hello["thresholds"]["warning"], config["T_warning"]) and close(hello["thresholds"]["critical"], config["T_critical"]))
            for _ in range(5):
                messages.append(json.loads(await asyncio.wait_for(ws.recv(), timeout=40)))
    except Exception as exc:
        check("WebSocket stream", False, f"{type(exc).__name__}: {exc}")
        return
    check("5 readings received", len(messages) == 5 and all(m["type"] == "reading" for m in messages))
    warn, crit = hello["thresholds"]["warning"], hello["thresholds"]["critical"]
    rule = lambda sc: "Critical" if sc > crit else ("Warning" if sc > warn else "Normal")
    check("every reading: severity follows the thresholds, status follows severity",
          all(m["severity"] == rule(m["anomalyScore"]) and m["status"] == m["severity"].lower() for m in messages),
          [(m["anomalyScore"], m["severity"]) for m in messages])
    check("every reading has sensors, dominant sensor, recommendation, replay info",
          all({"temperature", "vibration", "humidity", "pressure", "energy", "dominantSensor", "recommendation", "usedGru", "replay"} <= set(m) for m in messages))
    check("GRU stage active (history was pre-filled)", all(m["usedGru"] for m in messages))
    seconds = [time.mktime(time.strptime(m["time"][:19], "%Y-%m-%dT%H:%M:%S")) for m in messages]
    gaps = [b - a for a, b in zip(seconds, seconds[1:])]
    interval = hello["intervalSeconds"]
    check(f"readings are {interval:g} s apart (the first gap may be longer: model warm-up)",
          all(abs(g - interval) < 0.01 for g in gaps[1:]), gaps)
    time.sleep(1)
    s, hist, _ = api.call("GET", "/machines/MCH-001/history?limit=5", token=token)
    saved = [h["time"] for h in hist] if s == 200 else []
    check("streamed readings are saved in MongoDB", all(m["time"] in saved or m["time"] < saved[0] for m in messages[-2:]) and messages[-1]["time"] in saved, saved)
    s, machine, _ = api.call("GET", "/machines/MCH-001", token=token)
    check("machine record follows the live feed", s == 200 and machine["lastReading"] >= messages[-1]["time"], machine.get("lastReading"))
    await asyncio.sleep(3)
    s, hist2, _ = api.call("GET", "/machines/MCH-001/history?limit=1", token=token)
    await asyncio.sleep(3)
    s, hist3, _ = api.call("GET", "/machines/MCH-001/history?limit=1", token=token)
    check("stream stops when the last viewer disconnects (no new readings saved)", hist2[0]["time"] == hist3[0]["time"], (hist2, hist3))


# ----------------------------------------------------------------- main

def main():
    parser = argparse.ArgumentParser(description="Check the whole SmartMaint AI backend.")
    parser.add_argument("--base", default="127.0.0.1:8000")
    parser.add_argument("--write", action="store_true", help="also test PATCH/POST (changes demo data)")
    parser.add_argument("--skip-ws", action="store_true")
    parser.add_argument("--operator-password", default="operator123")
    args = parser.parse_args()

    api = Api(args.base)
    started = time.time()
    try:
        api.call("GET", "/", timeout=10)
    except Exception as exc:  # noqa: BLE001
        print(f"Backend is not reachable on {args.base} ({exc}).\nStart it with: uvicorn app.main:app")
        return 2
    mode = "with PATCH/POST (--write)" if args.write else "without PATCH/POST"
    print(f"Checking http://{args.base}  ({mode}{', without WebSocket' if args.skip_ws else ''})")

    check_health(api)
    tokens = check_auth(api, args.operator_password)
    if not tokens:
        print("\nCannot continue without an admin token.")
        return 1
    token = tokens["admin"]
    check_machines(api, token)
    check_alerts(api, token, args.write)
    check_maintenance(api, token, args.write)
    check_reports(api, token, args.write)
    check_model(api, token)
    if args.skip_ws:
        section("8. Live WebSocket")
        skip("WebSocket checks", "--skip-ws")
    else:
        asyncio.run(ws_section(api, token, args.base))

    print("\n" + "=" * 60)
    print(f"{passed} passed, {failed} failed, {skipped} skipped  ({time.time() - started:.0f} s)")
    print("ALL CHECKS PASSED" if failed == 0 else "SOME CHECKS FAILED - see the FAIL lines above")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())