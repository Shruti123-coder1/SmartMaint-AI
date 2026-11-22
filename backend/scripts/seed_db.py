import asyncio
import re
import sys
from datetime import datetime, timezone

import pandas as pd
from motor.motor_asyncio import AsyncIOMotorDatabase

from app.auth.security import hash_password
from app.config import settings
from app.db import close_db, get_database

# --- how much history to keep per machine (keeps the demo DB small) ---
READINGS_PER_MACHINE = 100

# --- machine identity, derived ONLY from the actual dataset -----------
# The raw CSV has no machine name/type/location columns - only
# `machine_id` and a numeric `machine_status` code (0/1/2). Rather than
# inventing plant names/locations that don't exist in the data, identity
# here stays traceable straight back to the dataset:
#   - name/id  -> the real machine_id
#   - domain   -> "Source" (1-25) or "Target" (26-50), per the project's
#                 actual domain-adaptation split (Section 2.1 of the docs)
#   - status   -> the model's own severity output, nothing invented

SEVERITY_TO_STATUS = {"Normal": "normal", "Warning": "warning", "Critical": "critical"}
SEVERITY_TO_RISK = {"Critical": "high", "Warning": "medium", "Normal": "low"}


def _machine_identity(machine_id: int) -> tuple[str, str, str]:
    """Returns (name, type, location) using only what the dataset
    actually supports - no fabricated plant/equipment names."""
    domain = "Source Domain" if machine_id <= 25 else "Target Domain"
    name = f"Machine {machine_id}"
    m_type = "Industrial Machine"  # dataset does not distinguish equipment types
    location = domain  # dataset does not include a physical location field
    return name, m_type, location


_ISO_TS = re.compile(r"^\d{4}-\d{2}-\d{2}")


def _parse_ts(ts):
    """Raw source CSV uses day-first '01-01-2025 00:00'; the notebook's
    target_final_results.csv uses ISO '2025-01-13 00:00:00'. Handle both
    (dayfirst=True would swap day and month on ISO strings)."""
    ts = str(ts)
    if _ISO_TS.match(ts):
        return pd.to_datetime(ts, format="ISO8601")
    return pd.to_datetime(ts, dayfirst=True)


def _to_iso(ts: str) -> str:
    """Converts either timestamp style to a UTC ISO string."""
    return _parse_ts(ts).tz_localize(timezone.utc).isoformat()


# ---------------------------------------------------------------------
# Load + prepare source (1-25) and target (26-50) data
# ---------------------------------------------------------------------

def load_source_df() -> pd.DataFrame:
    df = pd.read_csv(settings.RAW_DATA_PATH)
    df = df[(df["machine_id"] >= 1) & (df["machine_id"] <= 25)].copy()
    df["timestamp_dt"] = pd.to_datetime(df["timestamp"], dayfirst=True)
    df.sort_values(["machine_id", "timestamp_dt"], inplace=True)
    return df


def load_target_df() -> pd.DataFrame:
    df = pd.read_csv(settings.TARGET_RESULTS_PATH)
    df["timestamp_dt"] = pd.to_datetime(df["timestamp"].map(_parse_ts))
    df.sort_values(["machine_id", "timestamp_dt"], inplace=True)
    return df


def score_source_rows(df: pd.DataFrame) -> pd.DataFrame:
    """Runs the last READINGS_PER_MACHINE rows of every source machine
    through the DAE, ONE BATCHED model.predict() call per machine (not
    one call per row - that was ~2500 individual calls and far too slow
    on CPU). Uses score_batch_dae_only(), the fast bulk-scoring path in
    app/ml/inference.py. Imported lazily so this script can still be
    inspected/tested without TensorFlow loaded."""
    from app.ml.inference import score_batch_dae_only
    from app.ml.loader import load_artifacts

    load_artifacts()

    scored_rows = []
    for machine_id, group in df.groupby("machine_id"):
        recent = group.tail(READINGS_PER_MACHINE)
        sensor_rows = [
            {
                "temperature": row["temperature"],
                "vibration": row["vibration"],
                "humidity": row["humidity"],
                "pressure": row["pressure"],
                "energy_consumption": row["energy_consumption"],
            }
            for _, row in recent.iterrows()
        ]
        results = score_batch_dae_only(sensor_rows, domain="source")

        for (_, row), result in zip(recent.iterrows(), results):
            scored_rows.append(
                {
                    "machine_id": machine_id,
                    "timestamp": row["timestamp"],
                    "timestamp_dt": row["timestamp_dt"],
                    "temperature": row["temperature"],
                    "vibration": row["vibration"],
                    "humidity": row["humidity"],
                    "pressure": row["pressure"],
                    "energy_consumption": row["energy_consumption"],
                    "anomaly_score": result["anomaly_score"],
                    "severity": result["severity"],
                    "dominant_sensor": result["dominant_sensor"],
                    "recommendation": result["recommendation"],
                }
            )
        print(f"  scored machine {machine_id} ({len(recent)} readings, 1 batch call)")
    return pd.DataFrame(scored_rows)


# ---------------------------------------------------------------------
# Build documents
# ---------------------------------------------------------------------

def build_machine_doc(machine_id: int, latest_row: pd.Series, uptime: float) -> dict:
    name, m_type, location = _machine_identity(machine_id)
    return {
        "id": f"MCH-{machine_id:03d}",
        "name": name,
        "type": m_type,
        "location": location,
        "status": SEVERITY_TO_STATUS.get(latest_row["severity"], "normal"),
        "lastReading": _to_iso(latest_row["timestamp"]),
        "temperature": float(latest_row["temperature"]),
        "vibration": float(latest_row["vibration"]),
        "humidity": float(latest_row["humidity"]),
        "pressure": float(latest_row["pressure"]),
        "energy": float(latest_row["energy_consumption"]),
        "anomalyScore": float(latest_row["anomaly_score"]),
        "uptime": round(uptime, 2),
    }


def build_reading_doc(machine_id: int, row: pd.Series) -> dict:
    return {
        "machineId": f"MCH-{machine_id:03d}",
        "time": _to_iso(row["timestamp"]),
        "temperature": float(row["temperature"]),
        "vibration": float(row["vibration"]),
        "humidity": float(row["humidity"]),
        "pressure": float(row["pressure"]),
        "energy": float(row["energy_consumption"]),
        "anomalyScore": float(row["anomaly_score"]),
    }


def build_alert_doc(alert_id: int, machine_id: int, machine_name: str, row: pd.Series) -> dict:
    # Deterministic status spread for a believable demo: every 3rd alert
    # acknowledged, every 5th resolved, rest stay open.
    if alert_id % 5 == 0:
        status = "resolved"
    elif alert_id % 3 == 0:
        status = "acknowledged"
    else:
        status = "open"

    severity_map = {"Critical": "critical", "Warning": "warning"}
    return {
        "id": f"ALT-{alert_id:04d}",
        "timestamp": _to_iso(row["timestamp"]),
        "machineId": f"MCH-{machine_id:03d}",
        "machineName": machine_name,
        "severity": severity_map.get(row["severity"], "info"),
        "failureType": row["dominant_sensor"].replace("_", " ").title(),
        "status": status,
        "description": row["recommendation"],
    }


def build_maintenance_doc(item_id: int, machine_id: int, machine_name: str, row: pd.Series) -> dict:
    confidence = min(0.99, round(float(row["anomaly_score"]) / 2.0 + 0.5, 2))
    due_in_days = 3 if row["severity"] == "Critical" else 10
    due_date = (row["timestamp_dt"] + pd.Timedelta(days=due_in_days)).isoformat()
    return {
        "id": f"MNT-{item_id:04d}",
        "machineId": f"MCH-{machine_id:03d}",
        "machineName": machine_name,
        "risk": SEVERITY_TO_RISK.get(row["severity"], "low"),
        "predictedFailure": f"{row['dominant_sensor'].replace('_', ' ').title()} anomaly",
        "recommendation": row["recommendation"],
        "confidence": confidence,
        "dueDate": due_date,
        "status": "pending",
    }


# ---------------------------------------------------------------------
# Seeding steps
# ---------------------------------------------------------------------

async def seed_machines_and_readings(db: AsyncIOMotorDatabase, source_scored: pd.DataFrame, target_df: pd.DataFrame):
    machines, readings = [], []
    machine_names: dict[int, str] = {}

    for machine_id, group in source_scored.groupby("machine_id"):
        latest = group.iloc[-1]
        uptime = 100 * (1 - (group["severity"] != "Normal").mean())
        doc = build_machine_doc(machine_id, latest, uptime)
        machines.append(doc)
        machine_names[machine_id] = doc["name"]
        for _, row in group.iterrows():
            readings.append(build_reading_doc(machine_id, row))

    for machine_id, group in target_df.groupby("machine_id"):
        recent = group.tail(READINGS_PER_MACHINE)
        latest = recent.iloc[-1]
        uptime = 100 * (1 - (recent["severity"] != "Normal").mean())
        doc = build_machine_doc(machine_id, latest, uptime)
        machines.append(doc)
        machine_names[machine_id] = doc["name"]
        for _, row in recent.iterrows():
            readings.append(build_reading_doc(machine_id, row))

    await db.machines.delete_many({})
    await db.sensor_readings.delete_many({})
    if machines:
        await db.machines.insert_many(machines)
    if readings:
        await db.sensor_readings.insert_many(readings)

    print(f"Seeded {len(machines)} machines, {len(readings)} sensor readings.")
    return machine_names


async def seed_alerts_and_maintenance(
    db: AsyncIOMotorDatabase,
    source_scored: pd.DataFrame,
    target_df: pd.DataFrame,
    machine_names: dict[int, str],
    max_alerts: int = 20,
    max_maintenance: int = 15,
):
    flagged = pd.concat(
        [
            source_scored[source_scored["severity"] != "Normal"],
            target_df[target_df["severity"] != "Normal"],
        ],
        ignore_index=True,
    )
    # most recent flagged readings first, one per machine preferred
    flagged = flagged.sort_values("timestamp_dt", ascending=False)
    flagged_dedup_machine = flagged.drop_duplicates(subset="machine_id")

    alerts = [
        build_alert_doc(i + 1, int(row["machine_id"]), machine_names.get(int(row["machine_id"]), "Unknown"), row)
        for i, (_, row) in enumerate(flagged.head(max_alerts).iterrows())
    ]
    maintenance_items = [
        build_maintenance_doc(i + 1, int(row["machine_id"]), machine_names.get(int(row["machine_id"]), "Unknown"), row)
        for i, (_, row) in enumerate(flagged_dedup_machine.head(max_maintenance).iterrows())
    ]

    await db.alerts.delete_many({})
    await db.maintenance_items.delete_many({})
    if alerts:
        await db.alerts.insert_many(alerts)
    if maintenance_items:
        await db.maintenance_items.insert_many(maintenance_items)

    print(f"Seeded {len(alerts)} alerts, {len(maintenance_items)} maintenance items.")


async def seed_model_metadata(db: AsyncIOMotorDatabase):
    """One document for GET /model/insights. DA before/after numbers come from
    before_after_DA_comparison.csv and the validation table from
    strict_multiseed_results.csv - both written by the notebook's current run
    (the old domain_adaptation_metrics.json is no longer used)."""
    from app.ml.loader import get_artifacts

    artifacts = get_artifacts()
    model_config = artifacts["model_config"]
    thresholds = artifacts["thresholds"]
    da = artifacts["da_comparison"]
    validation = artifacts["validation"]
    if da is None or validation is None:
        raise FileNotFoundError(
            "before_after_DA_comparison.csv and strict_multiseed_results.csv must be "
            "in ml_artifacts/ (run the notebook's STEP 53 and STEP 55 cells)."
        )

    before, after = da["before"], da["after"]
    mmd_improvement = (before["MMD"] - after["MMD"]) / before["MMD"] * 100.0

    doc = {
        "features": model_config["features"],
        "sequence_length": model_config["sequence_length"],
        "fusion_weights": {
            "dae": thresholds["dae_weight"],
            "gru": thresholds["gru_weight"],
        },
        "thresholds": {
            "warning": thresholds["warning_threshold"],
            "critical": thresholds["critical_threshold"],
        },
        "before_da": before,
        "after_da": after,
        # "success" = the adapted model detects better AND the domains moved closer.
        "domain_adaptation_success": bool(
            after["F1"] > before["F1"] and after["MMD"] < before["MMD"]
        ),
        "mmd_improvement_percent": mmd_improvement,
        "validation": validation["rows"],
        "validation_seeds": validation["seeds"],
    }

    await db.model_metadata.delete_many({})
    await db.model_metadata.insert_one(doc)
    print("Seeded model_metadata.")


async def seed_users(db: AsyncIOMotorDatabase):
    users = [
        {
            "email": settings.DEMO_ADMIN_EMAIL,
            "password_hash": hash_password(settings.DEMO_ADMIN_PASSWORD),
            "role": "admin",
        },
        {
            "email": settings.DEMO_OPERATOR_EMAIL,
            "password_hash": hash_password(settings.DEMO_OPERATOR_PASSWORD),
            "role": "operator",
        },
    ]
    await db.users.delete_many({})
    await db.users.insert_many(users)
    print(f"Seeded {len(users)} demo users "
          f"({settings.DEMO_ADMIN_EMAIL} / {settings.DEMO_OPERATOR_EMAIL}).")


# ---------------------------------------------------------------------
# Indexes (Section 4 of the project doc)
# ---------------------------------------------------------------------

async def ensure_indexes(db: AsyncIOMotorDatabase):
    await db.sensor_readings.create_index([("machineId", 1), ("time", -1)])
    await db.alerts.create_index("status")
    await db.alerts.create_index("severity")
    await db.users.create_index("email", unique=True)
    print("Indexes ensured.")


# ---------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------

async def main():
    print(f"[{datetime.now(timezone.utc).isoformat()}] Starting Phase 5 seeding...")

    print("Loading raw source CSV (machines 1-25)...")
    source_df = load_source_df()
    print(f"  {len(source_df)} raw rows loaded for {source_df['machine_id'].nunique()} source machines.")

    print("Loading target_final_results.csv (machines 26-50)...")
    target_df = load_target_df()
    print(f"  {len(target_df)} scored rows loaded for {target_df['machine_id'].nunique()} target machines.")

    print("Scoring source machines through the DAE (this loads TensorFlow, "
          "may take a minute)...")
    source_scored = score_source_rows(source_df)

    db = get_database()

    machine_names = await seed_machines_and_readings(db, source_scored, target_df)
    await seed_alerts_and_maintenance(db, source_scored, target_df, machine_names)
    await seed_model_metadata(db)
    await seed_users(db)
    await ensure_indexes(db)

    await close_db()
    print("Phase 5 seeding complete.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:  # noqa: BLE001
        print(f"\nSEEDING FAILED: {exc}", file=sys.stderr)
        raise