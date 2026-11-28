import math

import numpy as np

from app.ml.loader import get_artifacts


def _features(artifacts: dict) -> list[str]:
    return artifacts["model_config"]["features"]


def _scaler(artifacts: dict, domain: str):
    if domain == "source":
        return artifacts["source_scaler"]
    return artifacts["feature_scaler"]


def _typical_values(artifacts: dict, domain: str) -> np.ndarray:
    """Typical (mean) value of each sensor for this domain, in feature order.
    Target: DomainScaler.mu.  Source: StandardScaler.mean_."""
    scaler = _scaler(artifacts, domain)
    if hasattr(scaler, "mu"):
        return np.asarray(scaler.mu, dtype=np.float64)
    return np.asarray(scaler.mean_, dtype=np.float64)


def _clean_value(value):
    """Returns a finite float, or None if the value is missing/invalid."""
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if math.isnan(number) or math.isinf(number):
        return None
    return number


def _complete_reading(artifacts: dict, sensor: dict, domain: str):
    """Returns (row, imputed) where row is the 5 sensor values in training
    order with every gap filled, and imputed lists the sensors that were filled."""
    features = _features(artifacts)
    typical = _typical_values(artifacts, domain)

    row, imputed = [], []
    for i, name in enumerate(features):
        value = _clean_value(sensor.get(name))
        if value is None:
            value = float(typical[i])
            imputed.append(name)
        row.append(value)

    if len(imputed) == len(features):
        raise ValueError(
            "sensor reading has no valid values; expected at least one of: "
            f"{features}"
        )
    return row, imputed


def _scale(artifacts: dict, sensor: dict, domain: str = "target"):
    """Standardises one reading in the exact feature order used in training.
    Returns (scaled (5,), imputed feature names)."""
    row, imputed = _complete_reading(artifacts, sensor, domain)
    scaled = np.asarray(_scaler(artifacts, domain).transform([row])[0], dtype=np.float32)
    return scaled, imputed


_COMPILED: dict = {}      # id(model) -> compiled tf.function, or False when compiling is not possible


def _run(model, x: np.ndarray) -> np.ndarray:
    """Run a Keras model on a small batch, as fast as possible.

    1. a compiled graph (tf.function with a fixed input signature, batch size free): built once per
       model, then a call costs a few ms instead of tens/hundreds (the GRU in eager mode was ~250 ms);
    2. otherwise calling the model directly;
    3. otherwise model.predict() (the original, slowest path).
    The numbers are the same on every path; only the speed differs."""
    x = np.asarray(x, dtype=np.float32)
    compiled = _COMPILED.get(id(model))
    if compiled is not False:
        try:
            if compiled is None:
                import tensorflow as tf

                spec = tf.TensorSpec(shape=(None,) + tuple(x.shape[1:]), dtype=tf.float32)
                compiled = tf.function(lambda batch: model(batch, training=False), input_signature=[spec])
                _COMPILED[id(model)] = compiled
            out = compiled(x)
            return out.numpy() if hasattr(out, "numpy") else np.asarray(out)
        except Exception:  # noqa: BLE001
            _COMPILED[id(model)] = False          # do not try to compile this model again
    try:
        out = model(x, training=False)
        return out.numpy() if hasattr(out, "numpy") else np.asarray(out)
    except Exception:  # noqa: BLE001
        return model.predict(x, verbose=0)


def _dae_forward(artifacts: dict, scaled: np.ndarray):
    """scaled: (N, 5). Returns (latent (N, 8), squared_errors (N, 5))."""
    latent = _run(artifacts["encoder"], scaled)
    reconstruction = _run(artifacts["decoder"], latent)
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
    reconstruction = _run(artifacts["gru_model"], x)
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
             "pressure":..., "energy_consumption":...}. Missing / None / NaN
             values are filled automatically (see module docstring).
    history: previous readings of the SAME machine (same shape), oldest
             first. Needs at least SEQ_LEN - 1 (= 9) entries for the GRU stage.
    domain:  "target" (default) or "source" (machines 1-25).

    Returns {"dae_score", "gru_score" | None, "anomaly_score", "severity",
             "dominant_sensor", "recommendation", "used_gru",
             "imputed_features"}
    """
    artifacts = get_artifacts()
    thresholds = artifacts["thresholds"]
    seq_len = artifacts["model_config"]["sequence_length"]
    alpha, beta = thresholds["dae_weight"], thresholds["gru_weight"]

    scaled, imputed = _scale(artifacts, sensor, domain)
    scaled = scaled.reshape(1, -1)

    gru_norm = None
    used_gru = bool(history) and len(history) >= seq_len - 1
    if used_gru:
        past = np.vstack(
            [_scale(artifacts, r, domain)[0] for r in history[-(seq_len - 1):]]
        )
        # ONE encoder call and ONE decoder call for the 9 past readings + the current one (rows are
        # independent at inference time, so this gives the same numbers as separate calls)
        latents, sq_errs = _dae_forward(artifacts, np.vstack([past, scaled]))
        past_latent, latent, sq_err = latents[:-1], latents[-1:], sq_errs[-1:]
    else:
        latent, sq_err = _dae_forward(artifacts, scaled)
    dae_norm = float(sq_err.mean()) / thresholds["dae_scale"]
    dominant = _dominant_sensor(artifacts, sq_err[0])

    if used_gru:
        sequence = np.vstack([past_latent, latent])          # (10, 8)
        gru_norm = _gru_norm_score(artifacts, sequence)

    fused = alpha * dae_norm + beta * gru_norm if used_gru else dae_norm

    return {
        "dae_score": dae_norm,
        "gru_score": gru_norm,
        "anomaly_score": fused,
        "severity": _severity(fused, thresholds),
        "dominant_sensor": dominant,
        "recommendation": _recommendation(artifacts, dominant),
        "used_gru": used_gru,
        "imputed_features": imputed,
    }


def score_batch_dae_only(sensor_rows: list[dict], domain: str = "target") -> list[dict]:
    """
    Fast bulk path (used by scripts/seed_db.py): many readings through the DAE
    in a few batched predict() calls. No GRU stage (DAE-only fallback).
    Missing values are filled the same way as in score_reading().
    Returns one dict per row, same shape as score_reading().
    """
    if not sensor_rows:
        return []

    artifacts = get_artifacts()
    thresholds = artifacts["thresholds"]

    completed = [_complete_reading(artifacts, row, domain) for row in sensor_rows]
    matrix = np.array([row for row, _ in completed], dtype=np.float64)
    scaled = np.asarray(_scaler(artifacts, domain).transform(matrix), dtype=np.float32)

    _, sq_err = _dae_forward(artifacts, scaled)             # (N, 5)
    dae_norm = sq_err.mean(axis=1) / thresholds["dae_scale"]

    results = []
    for i, (_, imputed) in enumerate(completed):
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
                "imputed_features": imputed,
            }
        )
    return results