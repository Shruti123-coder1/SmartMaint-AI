"""
Phase 11 - Model Insights module.

    GET /model/insights               model facts + domain-adaptation results +
                                      multi-seed validation (from `model_metadata`)
    GET /model/anomaly-trend          hourly warning/anomaly counts and scores
                                      (?hours= ?machineId=)
    GET /model/explain/{machine_id}   SHAP explanation of the machine's latest
                                      reading (slow, kept off the hot path)

Every route needs a logged-in user (operator or admin).

Notes
  * insights come from the single document seeded by scripts/seed_db.py.
    Re-run the seed after retraining the model to refresh it.
  * anomaly-trend takes the newest `hours` hourly buckets that exist in
    `sensor_readings` (not "the last N hours of wall-clock time"), so it works
    for replayed/historical data and follows live data once it arrives.
    A reading is a "warning" when its score is above the warning threshold
    and up to the critical threshold, and an "anomaly" above the critical one.
  * explain runs SHAP in a worker thread, one at a time, and caches the result
    per (machine, latest reading), so repeated clicks are instant.
"""
import asyncio
from collections import OrderedDict

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from app.auth.dependencies import get_current_user
from app.db import get_db
from app.ml.explain import explain_reading, shap_installed
from app.ml.loader import is_loaded
from app.models.model_meta import ModelMetadata

router = APIRouter(dependencies=[Depends(get_current_user)])

# Machines 1-25 are the source domain, 26-50 the target domain (same split as
# scripts/seed_db.py). Decides which scaler explain uses for a machine.
SOURCE_MACHINE_MAX = 25

# Dataset column name -> key used in stored sensor readings.
_READING_KEY = {"energy_consumption": "energy"}

_EXPLAIN_CACHE_SIZE = 256
_explain_cache: "OrderedDict[tuple, dict]" = OrderedDict()
_explain_lock = asyncio.Semaphore(1)  # SHAP is heavy: one at a time

CAVEATS = [
    "The target-domain shift used for training and evaluation is synthetic.",
    "Validation = mean and standard deviation over repeated splits of unseen "
    "machines; a single split is optimistic.",
    "The false-alarm rate is about 5% for every method because the "
    "thresholds are calibrated to that level - compare F1 / MCC / ROC-AUC.",
    "A plain Mahalanobis baseline scores higher than the DAE+GRU model in this validation.",
]


# ---------- response models ----------

class MetricStat(BaseModel):
    mean: float
    std: float


class ValidationRow(BaseModel):
    variant: str
    Precision: MetricStat
    Recall: MetricStat
    F1: MetricStat
    MCC: MetricStat
    ROC_AUC: MetricStat
    False_Alarm_Rate: MetricStat


class ModelInsights(ModelMetadata):
    validation: list[ValidationRow] = []
    validation_seeds: int | None = None
    caveats: list[str] = CAVEATS


class TrendPoint(BaseModel):
    hour: str            # e.g. "2025-01-13T05:00"
    avgScore: float
    maxScore: float
    readings: int
    warnings: int
    anomalies: int


class ExplainResponse(BaseModel):
    machineId: str
    readingTime: str
    domain: str
    method: str
    features: list[str]
    rawValues: dict[str, float]
    scaledValues: dict[str, float]
    anomalyScore: float
    baseValue: float
    contributions: dict[str, float]
    sharePercent: dict[str, float]
    topFeature: str
    recommendation: str
    computedMs: int


# ---------- helpers ----------

def _normalise_id(machine_id: str) -> str:
    return machine_id.strip().upper()


def _domain_for(machine_id: str) -> str:
    try:
        number = int(machine_id.split("-")[1])
    except (IndexError, ValueError):
        return "target"
    return "source" if number <= SOURCE_MACHINE_MAX else "target"


async def _get_metadata_or_404(db, projection: dict | None = None) -> dict:
    doc = await db.model_metadata.find_one({}, {"_id": 0, **(projection or {})})
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Model metadata not found. Run: python -m scripts.seed_db",
        )
    return doc


# ---------- routes ----------

@router.get("/insights", response_model=ModelInsights)
async def get_model_insights(db=Depends(get_db)):
    return await _get_metadata_or_404(db)


@router.get("/anomaly-trend", response_model=list[TrendPoint])
async def get_anomaly_trend(
    hours: int = Query(default=24, ge=1, le=168, description="How many hourly buckets to return."),
    machine_id: str | None = Query(
        default=None, alias="machineId", description="Only this machine, e.g. MCH-001."
    ),
    db=Depends(get_db),
):
    meta = await _get_metadata_or_404(db, {"thresholds": 1})
    warning = meta["thresholds"]["warning"]
    critical = meta["thresholds"]["critical"]

    match: dict = {}
    if machine_id is not None:
        machine_id = _normalise_id(machine_id)
        if await db.machines.find_one({"id": machine_id}, {"_id": 0, "id": 1}) is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Machine '{machine_id}' not found.",
            )
        match["machineId"] = machine_id

    pipeline = [
        {"$match": match},
        {
            "$group": {
                # "2025-01-13T05:30:00+00:00"[0:13] -> "2025-01-13T05"
                "_id": {"$substr": ["$time", 0, 13]},
                "avgScore": {"$avg": "$anomalyScore"},
                "maxScore": {"$max": "$anomalyScore"},
                "readings": {"$sum": 1},
                "warnings": {
                    "$sum": {
                        "$cond": [
                            {"$and": [
                                {"$gt": ["$anomalyScore", warning]},
                                {"$lte": ["$anomalyScore", critical]},
                            ]},
                            1,
                            0,
                        ]
                    }
                },
                "anomalies": {"$sum": {"$cond": [{"$gt": ["$anomalyScore", critical]}, 1, 0]}},
            }
        },
        {"$sort": {"_id": -1}},
        {"$limit": hours},
    ]
    rows = await db.sensor_readings.aggregate(pipeline).to_list(length=hours)
    rows.reverse()  # oldest -> newest, ready for a chart

    return [
        {
            "hour": f"{row['_id']}:00",
            "avgScore": round(row["avgScore"], 4),
            "maxScore": round(row["maxScore"], 4),
            "readings": row["readings"],
            "warnings": row["warnings"],
            "anomalies": row["anomalies"],
        }
        for row in rows
    ]


@router.get("/explain/{machine_id}", response_model=ExplainResponse)
async def explain_machine(machine_id: str, db=Depends(get_db)):
    machine_id = _normalise_id(machine_id)

    if await db.machines.find_one({"id": machine_id}, {"_id": 0, "id": 1}) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Machine '{machine_id}' not found.",
        )

    reading = await db.sensor_readings.find_one(
        {"machineId": machine_id}, {"_id": 0}, sort=[("time", -1)]
    )
    if reading is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Machine '{machine_id}' has no sensor readings yet.",
        )

    cache_key = (machine_id, reading["time"])
    if cache_key in _explain_cache:
        _explain_cache.move_to_end(cache_key)
        return _explain_cache[cache_key]

    if not is_loaded():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="ML models are not loaded.",
        )
    if not shap_installed():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The 'shap' package is not installed on the server (pip install shap==0.49.1).",
        )

    from app.ml.loader import get_artifacts

    features = get_artifacts()["model_config"]["features"]
    sensor = {f: reading[_READING_KEY.get(f, f)] for f in features}

    async with _explain_lock:
        # Another request may have computed it while this one waited.
        if cache_key in _explain_cache:
            return _explain_cache[cache_key]
        result = await run_in_threadpool(explain_reading, sensor, _domain_for(machine_id))

    result.update({"machineId": machine_id, "readingTime": reading["time"]})
    _explain_cache[cache_key] = result
    while len(_explain_cache) > _EXPLAIN_CACHE_SIZE:
        _explain_cache.popitem(last=False)
    return result