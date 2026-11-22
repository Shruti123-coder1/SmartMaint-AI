"""
Loads every ML artifact exactly once and keeps them in module-level
globals. app/main.py calls `load_artifacts()` inside the FastAPI startup
event; every route/inference call afterwards reuses the already-loaded
objects instead of touching disk again.

Files read from settings.ML_ARTIFACTS_DIR (written by the notebook):
    encoder_domain_adapted.keras, decoder_domain_adapted.keras,
    gru_temporal_model.keras
    inference_config.json   <- features, scales, thresholds, domain mu/sd
    dae_scaler.joblib       <- StandardScaler fitted on SOURCE-normal rows

Optional (only used to fill the model_metadata collection when seeding):
    before_after_DA_comparison.csv   <- DA before/after metrics (current run)
    strict_multiseed_results.csv     <- per-seed validation results
"""
import csv
import json
import os
import statistics
import threading

import joblib
import numpy as np
from tensorflow import keras

from app.config import settings

_artifacts: dict = {}

# TensorFlow predict() calls come from several places (live simulator, SHAP);
# they all take this lock so only one runs at a time.
inference_lock = threading.Lock()


def _path(filename: str) -> str:
    return os.path.join(settings.ML_ARTIFACTS_DIR, filename)


class DomainScaler:
    """Standardisation z = (raw - mu) / sd with plain numbers, so it works on
    lists/arrays without sklearn's 'no feature names' warning.
    Used for the target domain (inference_config.json -> domain_norm) and,
    via from_sklearn(), for the source-domain StandardScaler."""

    def __init__(self, mu, sd):
        self.mu = np.asarray(mu, dtype=np.float64)
        self.sd = np.asarray(sd, dtype=np.float64)

    @classmethod
    def from_sklearn(cls, scaler):
        """Equivalent of StandardScaler.transform for a fitted StandardScaler."""
        mean = scaler.mean_ if getattr(scaler, "with_mean", True) else np.zeros_like(scaler.scale_)
        scale = scaler.scale_ if getattr(scaler, "with_std", True) else np.ones_like(scaler.mean_)
        return cls(mean, scale)

    def transform(self, X):
        X = np.asarray(X, dtype=np.float64)
        return (X - self.mu) / self.sd


def _load_da_comparison():
    """{'before': {...}, 'after': {...}} from before_after_DA_comparison.csv,
    or None if the file does not exist."""
    path = _path("before_after_DA_comparison.csv")
    if not os.path.exists(path):
        return None
    rows = {}
    with open(path, newline="") as f:
        for row in csv.DictReader(f):
            label = (row.get("") or row.get("index") or "").strip().lower()
            rows[label] = {k: float(v) for k, v in row.items() if k and v not in (None, "")}
    if "before_da" not in rows or "after_da" not in rows:
        raise ValueError("before_after_DA_comparison.csv must have Before_DA and After_DA rows.")
    return {"before": rows["before_da"], "after": rows["after_da"]}


_VALIDATION_METRICS = ["Precision", "Recall", "F1", "MCC", "ROC_AUC", "False_Alarm_Rate"]


def _load_validation():
    """{'seeds': n, 'rows': [{'variant', metric: {'mean','std'}}]} from
    strict_multiseed_results.csv (sample std, like pandas), or None."""
    path = _path("strict_multiseed_results.csv")
    if not os.path.exists(path):
        return None
    grouped: dict = {}
    seeds = set()
    with open(path, newline="") as f:
        for row in csv.DictReader(f):
            variant = row["variant"]
            seeds.add(row["seed"])
            grouped.setdefault(variant, {m: [] for m in _VALIDATION_METRICS})
            for m in _VALIDATION_METRICS:
                grouped[variant][m].append(float(row[m]))
    rows = []
    for variant, metrics in grouped.items():
        entry = {"variant": variant}
        for m, values in metrics.items():
            entry[m] = {
                "mean": statistics.fmean(values),
                "std": statistics.stdev(values) if len(values) > 1 else 0.0,
            }
        rows.append(entry)
    return {"seeds": len(seeds), "rows": rows}


def load_artifacts() -> dict:
    """Loads models + scalers + config into memory once.
    Safe to call multiple times - subsequent calls are a no-op."""
    if _artifacts:
        return _artifacts

    encoder = keras.models.load_model(_path("encoder_domain_adapted.keras"))
    decoder = keras.models.load_model(_path("decoder_domain_adapted.keras"))
    gru_model = keras.models.load_model(_path("gru_temporal_model.keras"))
    source_scaler = DomainScaler.from_sklearn(joblib.load(_path("dae_scaler.joblib")))

    with open(_path("inference_config.json")) as f:
        cfg = json.load(f)

    features = list(cfg["dae_features"])
    domain_scaler = DomainScaler(cfg["domain_norm"]["mu"], cfg["domain_norm"]["sd"])

    # Same shapes the rest of the backend (inference.py, seed_db.py) expects.
    model_config = {
        "features": features,
        "sequence_length": int(cfg["seq_len"]),
        "latent_dimension": int(cfg["latent_dim"]),
        "fusion": {"dae_weight": cfg["alpha"], "gru_weight": cfg["beta"]},
    }
    thresholds = {
        "warning_threshold": cfg["T_warning"],
        "critical_threshold": cfg["T_critical"],
        "dae_weight": cfg["alpha"],
        "gru_weight": cfg["beta"],
        "dae_scale": cfg["dae_scale"],
        "gru_scale": cfg["gru_scale"],
        "feature_thresholds": cfg["feature_thresholds"],
    }

    _artifacts.update(
        {
            "encoder": encoder,
            "decoder": decoder,
            "gru_model": gru_model,
            "feature_scaler": domain_scaler,   # target machines (26-50 / new data)
            "source_scaler": source_scaler,    # source machines (1-25)
            "config": cfg,
            "model_config": model_config,
            "thresholds": thresholds,
            "recommendation_map": cfg["recommendation_map"],
            "da_comparison": _load_da_comparison(),
            "validation": _load_validation(),
        }
    )
    print(f"[ml] Loaded artifacts from {settings.ML_ARTIFACTS_DIR}: "
          f"{list(_artifacts.keys())}")
    return _artifacts


def get_artifacts() -> dict:
    if not _artifacts:
        raise RuntimeError(
            "ML artifacts not loaded yet - load_artifacts() must run at "
            "FastAPI startup before any inference call."
        )
    return _artifacts


def is_loaded() -> bool:
    return bool(_artifacts)