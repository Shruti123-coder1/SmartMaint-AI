"""
Loads every ML artifact exactly once and keeps them in module-level
globals. app/main.py calls `load_artifacts()` inside the FastAPI startup
event; every route/inference call afterwards reuses the already-loaded
objects instead of touching disk again.

Files read from settings.ML_ARTIFACTS_DIR (written by the notebook's
final save cell):
    encoder_domain_adapted.keras, decoder_domain_adapted.keras,
    gru_temporal_model.keras
    inference_config.json   <- features, scales, thresholds, domain mu/sd
    dae_scaler.joblib       <- StandardScaler fitted on SOURCE-normal rows
    domain_adaptation_metrics.json  (DA report numbers, unchanged)
"""
import json
import os

import joblib
import numpy as np
from tensorflow import keras

from app.config import settings

_artifacts: dict = {}


def _path(filename: str) -> str:
    return os.path.join(settings.ML_ARTIFACTS_DIR, filename)


class DomainScaler:
    """Target-domain standardisation: z = (raw - mu) / sd.
    Same numbers the notebook used (inference_config.json -> domain_norm).
    Has .transform() so it can be used like a sklearn scaler."""

    def __init__(self, mu, sd):
        self.mu = np.asarray(mu, dtype=np.float64)
        self.sd = np.asarray(sd, dtype=np.float64)

    def transform(self, X):
        X = np.asarray(X, dtype=np.float64)
        return (X - self.mu) / self.sd


def load_artifacts() -> dict:
    """Loads models + scalers + config into memory once.
    Safe to call multiple times - subsequent calls are a no-op."""
    if _artifacts:
        return _artifacts

    encoder = keras.models.load_model(_path("encoder_domain_adapted.keras"))
    decoder = keras.models.load_model(_path("decoder_domain_adapted.keras"))
    gru_model = keras.models.load_model(_path("gru_temporal_model.keras"))
    source_scaler = joblib.load(_path("dae_scaler.joblib"))

    with open(_path("inference_config.json")) as f:
        cfg = json.load(f)
    with open(_path("domain_adaptation_metrics.json")) as f:
        da_metrics = json.load(f)

    features = list(cfg["dae_features"])
    domain_scaler = DomainScaler(cfg["domain_norm"]["mu"], cfg["domain_norm"]["sd"])

    # Same shapes the rest of the backend (inference.py, seed_db.py) already expects.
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