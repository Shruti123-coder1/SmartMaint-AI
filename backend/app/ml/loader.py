"""
Loads every ML artifact exactly once and keeps them in module-level
globals. app/main.py calls `load_artifacts()` inside the FastAPI startup
event; every route/inference call afterwards reuses the already-loaded
objects instead of touching disk again.
"""
import json
import os

import joblib
from tensorflow import keras

from app.config import settings

_artifacts: dict = {}


def _path(filename: str) -> str:
    return os.path.join(settings.ML_ARTIFACTS_DIR, filename)


def load_artifacts() -> dict:
    """Loads models + scaler + config JSON files into memory once.
    Safe to call multiple times - subsequent calls are a no-op."""
    if _artifacts:
        return _artifacts

    encoder = keras.models.load_model(_path("encoder_domain_adapted.keras"))
    decoder = keras.models.load_model(_path("decoder_domain_adapted.keras"))
    gru_model = keras.models.load_model(_path("gru_temporal_model.keras"))
    feature_scaler = joblib.load(_path("feature_scaler.pkl"))

    with open(_path("model_config.json")) as f:
        model_config = json.load(f)
    with open(_path("thresholds.json")) as f:
        thresholds = json.load(f)
    with open(_path("recommendation_map.json")) as f:
        recommendation_map = json.load(f)
    with open(_path("domain_adaptation_metrics.json")) as f:
        da_metrics = json.load(f)

    _artifacts.update(
        {
            "encoder": encoder,
            "decoder": decoder,
            "gru_model": gru_model,
            "feature_scaler": feature_scaler,
            "model_config": model_config,
            "thresholds": thresholds,
            "recommendation_map": recommendation_map,
            "da_metrics": da_metrics,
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