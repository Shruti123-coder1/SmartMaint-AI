"""
Turns raw sensor readings into an anomaly score, severity, dominant sensor,
and maintenance recommendation, using the domain-adapted DAE+GRU model.

Pipeline (matches the notebook):
    raw reading -> z = (raw - mu) / sd   (target-domain standardisation)
    encoder -> latent Z (8) -> decoder -> reconstruction (5)
    dae_error  = mean squared error(z, reconstruction)
    dae_norm   = dae_error / dae_scale
    GRU stage  : 10 consecutive latent vectors -> GRU autoencoder
    gru_norm   = mean squared error / gru_scale
    fused      = alpha * dae_norm + beta * gru_norm      (with >= 9 past readings)
                 dae_norm                                (otherwise)
    severity   : fused > T_critical -> Critical, > T_warning -> Warning, else Normal
    dominant sensor = feature with the largest (error / feature_threshold)

Nothing here loads files directly - it always goes through
app.ml.loader.get_artifacts(), populated once at FastAPI startup.

Note: dae_score / gru_score returned below are the NORMALISED scores
(already divided by dae_scale / gru_scale), i.e. the numbers that are
compared against the thresholds.
"""
import numpy as np

from app.ml.loader import get_artifacts


def _features(artifacts: dict) -> list[str]:
    return artifacts["model_config"]["features"]


def _scaler(artifacts: dict, domain: str):
    if domain == "source":
        return artifacts["source_scaler"]
    return artifacts["feature_scaler"]


def _scale(artifacts: dict, sensor: dict, domain: str = "target") -> np.ndarray:
    """Standardises one reading in the exact feature order used in training."""
    features = _features(artifacts)
    try:
        row = [float(sensor[f]) for f in features]
    except KeyError as exc:
        raise KeyError(
            f"sensor reading is missing required feature {exc}; "
            f"expected: {features}"
        ) from exc
    return np.asarray(_scaler(artifacts, domain).transform([row])[0], dtype=np.float32)


def _dae_forward(artifacts: dict, scaled: np.ndarray):
    """scaled: (N, 5). Returns (latent (N, 8), squared_errors (N, 5))."""
    latent = artifacts["encoder"].predict(scaled, verbose=0)
    reconstruction = artifacts["decoder"].predict(latent, verbose=0)
    squared_errors = (scaled - reconstruction) ** 2
    return latent, squared_errors


def _dominant_sensor(artifacts: dict, squared_errors_row: np.ndarray) -> str:
    """Feature whose error is largest relative to its own threshold."""
    features = _features(artifacts)
    ft = artifacts["thresholds"]["feature_thresholds"]
    limits = np.array([max(float(ft[f]), 1e-12) for f in features])
    return features[int(np.argmax(squared_errors_row / limits))]


def _gru_norm_score(artifacts: dict, latent_sequence: np.ndarray) -> float:
    """latent_sequence: (SEQ_LEN, 8), most recent last."""
    seq_len = artifacts["model_config"]["sequence_length"]
    x = latent_sequence.reshape(1, seq_len, -1).astype(np.float32)
    reconstruction = artifacts["gru_model"].predict(x, verbose=0)
    err = float(np.mean((x - reconstruction) ** 2))
    return err / artifacts["thresholds"]["gru_scale"]


def _severity(fused_score: float, thresholds: dict) -> str:
    if fused_score > thresholds["critical_threshold"]:
        return "Critical"
    if fused_score > thresholds["warning_threshold"]:
        return "Warning"
    return "Normal"


def _recommendation(artifacts: dict, dominant_sensor: str) -> str:
    return artifacts["recommendation_map"].get(
        dominant_sensor, "Inspect machine - no specific recommendation available."
    )


def score_reading(sensor: dict, history: list[dict] | None = None,
                  domain: str = "target") -> dict:
    """
    sensor:  one reading {"temperature":..., "vibration":..., "humidity":...,
             "pressure":..., "energy_consumption":...}
    history: previous readings of the SAME machine (same shape), oldest
             first. Needs at least SEQ_LEN - 1 (= 9) entries for the GRU stage.
    domain:  "target" (default) or "source" (machines 1-25).

    Returns {"dae_score", "gru_score" | None, "anomaly_score", "severity",
             "dominant_sensor", "recommendation", "used_gru"}
    """
    artifacts = get_artifacts()
    thresholds = artifacts["thresholds"]
    seq_len = artifacts["model_config"]["sequence_length"]
    alpha, beta = thresholds["dae_weight"], thresholds["gru_weight"]

    scaled = _scale(artifacts, sensor, domain).reshape(1, -1)
    latent, sq_err = _dae_forward(artifacts, scaled)
    dae_norm = float(sq_err.mean()) / thresholds["dae_scale"]
    dominant = _dominant_sensor(artifacts, sq_err[0])

    gru_norm = None
    used_gru = False
    if history and len(history) >= seq_len - 1:
        past = np.vstack([_scale(artifacts, r, domain) for r in history[-(seq_len - 1):]])
        past_latent, _ = _dae_forward(artifacts, past)
        sequence = np.vstack([past_latent, latent])          # (10, 8)
        gru_norm = _gru_norm_score(artifacts, sequence)
        used_gru = True

    fused = alpha * dae_norm + beta * gru_norm if used_gru else dae_norm

    return {
        "dae_score": dae_norm,
        "gru_score": gru_norm,
        "anomaly_score": fused,
        "severity": _severity(fused, thresholds),
        "dominant_sensor": dominant,
        "recommendation": _recommendation(artifacts, dominant),
        "used_gru": used_gru,
    }


def score_batch_dae_only(sensor_rows: list[dict], domain: str = "target") -> list[dict]:
    """
    Fast bulk path (used by scripts/seed_db.py): many readings through the DAE
    in a few batched predict() calls. No GRU stage (DAE-only fallback).
    Returns one dict per row, same shape as score_reading().
    """
    if not sensor_rows:
        return []

    artifacts = get_artifacts()
    thresholds = artifacts["thresholds"]
    features = _features(artifacts)

    matrix = np.array([[float(row[f]) for f in features] for row in sensor_rows])
    scaled = np.asarray(_scaler(artifacts, domain).transform(matrix), dtype=np.float32)

    _, sq_err = _dae_forward(artifacts, scaled)             # (N, 5)
    dae_norm = sq_err.mean(axis=1) / thresholds["dae_scale"]

    results = []
    for i in range(len(sensor_rows)):
        score = float(dae_norm[i])
        dominant = _dominant_sensor(artifacts, sq_err[i])
        results.append(
            {
                "dae_score": score,
                "gru_score": None,
                "anomaly_score": score,
                "severity": _severity(score, thresholds),
                "dominant_sensor": dominant,
                "recommendation": _recommendation(artifacts, dominant),
                "used_gru": False,
            }
        )
    return results