"""
Turns raw sensor readings into an anomaly score, severity, dominant sensor,
and maintenance recommendation, using the domain-adapted DAE+GRU model.

Architecture (from the frozen ml_artifacts):
    encoder:  5 sensor features -> Dense(32) -> latent Z (8-dim)
    decoder:  latent Z (8) -> Dense(32) -> reconstruction (5 features)
    DAE anomaly score = reconstruction error (MSE) between the scaled
    input and the decoder's reconstruction of it.

    gru:      a sequence of SEQ_LEN=10 consecutive latent-Z vectors for one
    machine -> GRU autoencoder -> reconstructed sequence.
    GRU anomaly score = reconstruction error over the sequence.

    fused_score = dae_weight * dae_score + gru_weight * gru_score

The GRU stage needs the previous SEQ_LEN-1 readings for the same machine,
so score_reading() accepts an optional `history` list. Without enough
history it falls back to a DAE-only score (documented behaviour, not a
silent approximation).

Key names below match the actual on-disk ml_artifacts files:
    model_config.json -> {"features": [...5 names...], "sequence_length": 10,
                           "fusion": {"dae_weight": 0.7, "gru_weight": 0.3}, ...}
    thresholds.json    -> {"warning_threshold": ..., "critical_threshold": ...,
                            "dae_weight": 0.7, "gru_weight": 0.3, ...}

Nothing here loads files directly - it always goes through
app.ml.loader.get_artifacts(), which is populated once at FastAPI startup.
"""
import numpy as np

from app.ml.loader import get_artifacts


def _dae_features(model_config: dict) -> list[str]:
    return model_config["features"]


def _fusion_weights(artifacts: dict) -> tuple[float, float]:
    """Prefers thresholds.json's weights (guaranteed present); falls back
    to model_config.json's "fusion" block if needed."""
    thresholds = artifacts["thresholds"]
    if "dae_weight" in thresholds and "gru_weight" in thresholds:
        return thresholds["dae_weight"], thresholds["gru_weight"]
    fusion = artifacts["model_config"].get("fusion", {})
    return fusion.get("dae_weight", 0.7), fusion.get("gru_weight", 0.3)


def _scale(artifacts: dict, sensor: dict) -> np.ndarray:
    """Scales one reading's DAE features in the exact order the scaler was
    fit on. Raises KeyError with a clear message if a feature is missing."""
    features = _dae_features(artifacts["model_config"])
    try:
        row = [float(sensor[f]) for f in features]
    except KeyError as exc:
        raise KeyError(
            f"sensor reading is missing required feature {exc}; "
            f"expected: {features}"
        ) from exc
    return artifacts["feature_scaler"].transform([row])[0]  # shape (5,)


def _dae_score_and_latent(artifacts: dict, scaled: np.ndarray) -> tuple[float, np.ndarray]:
    """Returns (reconstruction_error, latent_z) for one scaled reading."""
    encoder = artifacts["encoder"]
    decoder = artifacts["decoder"]

    x = scaled.reshape(1, -1)  # (1, 5)
    latent = encoder.predict(x, verbose=0)  # (1, 8)
    reconstruction = decoder.predict(latent, verbose=0)  # (1, 5)

    error = float(np.mean((x - reconstruction) ** 2))
    return error, latent[0]  # latent_z shape (8,)


def _per_feature_error(scaled: np.ndarray, reconstruction: np.ndarray, features: list[str]) -> str:
    """Returns the feature name with the largest squared reconstruction
    error - used as the 'dominant sensor' for the recommendation."""
    errors = (scaled - reconstruction) ** 2
    idx = int(np.argmax(errors))
    return features[idx]


def _gru_score(artifacts: dict, latent_sequence: np.ndarray) -> float:
    """latent_sequence: shape (SEQ_LEN, 8), most recent last."""
    gru_model = artifacts["gru_model"]
    seq_len = artifacts["model_config"]["sequence_length"]

    x = latent_sequence.reshape(1, seq_len, -1)  # (1, 10, 8)
    reconstruction = gru_model.predict(x, verbose=0)  # (1, 10, 8)
    return float(np.mean((x - reconstruction) ** 2))


def _severity(fused_score: float, thresholds: dict) -> str:
    if fused_score >= thresholds["critical_threshold"]:
        return "Critical"
    if fused_score >= thresholds["warning_threshold"]:
        return "Warning"
    return "Normal"


def score_reading(sensor: dict, history: list[dict] | None = None) -> dict:
    """
    sensor: one reading, e.g.
        {"temperature": 78.6, "vibration": 28.6, "humidity": 80.0,
         "pressure": 3.7, "energy_consumption": 2.2}
    history: optional list of the machine's previous readings (same shape
        as `sensor`), oldest first, most recent last. Needs at least
        SEQ_LEN - 1 entries for the GRU stage to run.

    Returns:
        {
            "dae_score": float,
            "gru_score": float | None,
            "anomaly_score": float,       # the fused score actually used
            "severity": "Normal" | "Warning" | "Critical",
            "dominant_sensor": str,
            "recommendation": str,
            "used_gru": bool,
        }
    """
    artifacts = get_artifacts()
    model_config = artifacts["model_config"]
    features = _dae_features(model_config)
    thresholds = artifacts["thresholds"]
    dae_weight, gru_weight = _fusion_weights(artifacts)

    scaled = _scale(artifacts, sensor)
    dae_score, latent = _dae_score_and_latent(artifacts, scaled)

    # dominant sensor: recompute the decoder's reconstruction to get
    # per-feature error (cheap - decoder already ran once above).
    reconstruction = artifacts["decoder"].predict(latent.reshape(1, -1), verbose=0)[0]
    dominant_sensor = _per_feature_error(scaled, reconstruction, features)

    seq_len = model_config["sequence_length"]
    gru_score = None
    used_gru = False

    if history and len(history) >= seq_len - 1:
        recent_history = history[-(seq_len - 1):]
        latents = []
        for past_reading in recent_history:
            past_scaled = _scale(artifacts, past_reading)
            _, past_latent = _dae_score_and_latent(artifacts, past_scaled)
            latents.append(past_latent)
        latents.append(latent)  # current reading is the most recent
        latent_sequence = np.stack(latents)  # (10, 8)
        gru_score = _gru_score(artifacts, latent_sequence)
        used_gru = True

    if used_gru:
        fused_score = dae_weight * dae_score + gru_weight * gru_score
    else:
        # Documented fallback: not enough history yet for the temporal
        # stage, so the DAE score alone stands in for the fused score.
        fused_score = dae_score

    severity = _severity(fused_score, thresholds)
    recommendation = artifacts["recommendation_map"].get(
        dominant_sensor, "Inspect machine - no specific recommendation available."
    )

    return {
        "dae_score": dae_score,
        "gru_score": gru_score,
        "anomaly_score": fused_score,
        "severity": severity,
        "dominant_sensor": dominant_sensor,
        "recommendation": recommendation,
        "used_gru": used_gru,
    }


def score_batch_dae_only(sensor_rows: list[dict]) -> list[dict]:
    """
    Fast path for seeding/bulk scoring: runs MANY readings through the DAE
    in a handful of batched model.predict() calls instead of one call per
    row. No GRU stage here (matches the documented DAE-only fallback for
    machines with no temporal history) - this is what scripts/seed_db.py
    uses to score the 25 source-domain machines without taking forever.

    sensor_rows: list of dicts, each shaped like the `sensor` arg of
        score_reading() (temperature, vibration, humidity, pressure,
        energy_consumption).

    Returns a list of dicts, one per input row, same shape as
    score_reading()'s return value (gru_score always None, used_gru
    always False).
    """
    if not sensor_rows:
        return []

    artifacts = get_artifacts()
    model_config = artifacts["model_config"]
    features = _dae_features(model_config)
    thresholds = artifacts["thresholds"]

    # Build one big (N, 5) matrix and scale it in a single call.
    matrix = np.array([[float(row[f]) for f in features] for row in sensor_rows])
    scaled = artifacts["feature_scaler"].transform(matrix)  # (N, 5)

    encoder = artifacts["encoder"]
    decoder = artifacts["decoder"]
    latents = encoder.predict(scaled, verbose=0)            # (N, 8)
    reconstructions = decoder.predict(latents, verbose=0)   # (N, 5)

    squared_errors = (scaled - reconstructions) ** 2         # (N, 5)
    dae_scores = squared_errors.mean(axis=1)                 # (N,)
    dominant_idx = squared_errors.argmax(axis=1)              # (N,)

    results = []
    for i in range(len(sensor_rows)):
        dae_score = float(dae_scores[i])
        dominant_sensor = features[int(dominant_idx[i])]
        severity = _severity(dae_score, thresholds)
        recommendation = artifacts["recommendation_map"].get(
            dominant_sensor, "Inspect machine - no specific recommendation available."
        )
        results.append(
            {
                "dae_score": dae_score,
                "gru_score": None,
                "anomaly_score": dae_score,
                "severity": severity,
                "dominant_sensor": dominant_sensor,
                "recommendation": recommendation,
                "used_gru": False,
            }
        )
    return results