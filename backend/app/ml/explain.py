"""
SHAP explanation of one reading's DAE anomaly score (Phase 11).

Mirrors the notebook's STEP 51: KernelExplainer on the function
    reading -> mean squared reconstruction error of the domain-adapted DAE
but returns the result for a single reading and in the same normalised
units as the rest of the backend (error / dae_scale), so contributions can be
read against the warning/critical thresholds.

Baseline ("reference reading"): the standardised mean of normal data, i.e.
z = 0 for every sensor (both scalers standardise with the mean of normal rows).
The explainer is run with nsamples=200; with 5 features that is more than the
30 possible coalitions, so shap enumerates all of them and the values are the
EXACT Shapley values - deterministic, not an approximation.

Properties:
    base_value + sum(contributions) == anomalyScore        (additive)
    a positive contribution pushes the score up (more anomalous)

This is slow compared with normal inference, so it is only used by
GET /model/explain/{machine_id}, never on the live scoring path. `shap` is
imported lazily so the API still starts if the package is not installed.
"""
import time

import numpy as np

from app.ml.loader import get_artifacts, inference_lock

SHAP_NSAMPLES = 200
_REFERENCE_LABEL = "average normal reading (standardised z = 0)"


def shap_installed() -> bool:
    try:
        import shap  # noqa: F401
    except ImportError:
        return False
    return True


def explain_reading(sensor: dict, domain: str = "target") -> dict:
    """
    sensor: raw values keyed by the model's feature names
            (temperature, vibration, humidity, pressure, energy_consumption).
    domain: "target" (default) or "source" - decides which scaler is used.
    Raises ImportError if shap is missing, KeyError if a feature is absent.
    """
    import shap  # lazy: heavy import, optional dependency

    with inference_lock:  # one TensorFlow job at a time (shared with the live simulator)
        return _explain(shap, sensor, domain)


def _explain(shap, sensor: dict, domain: str) -> dict:
    started = time.perf_counter()
    artifacts = get_artifacts()
    features = artifacts["model_config"]["features"]
    dae_scale = artifacts["thresholds"]["dae_scale"]
    scaler = artifacts["source_scaler"] if domain == "source" else artifacts["feature_scaler"]

    raw = [float(sensor[f]) for f in features]
    z = np.asarray(scaler.transform([raw]), dtype=np.float64)          # (1, n_features)

    encoder, decoder = artifacts["encoder"], artifacts["decoder"]

    def anomaly_function(x):
        x = np.asarray(x, dtype=np.float32)
        x_hat = decoder.predict(encoder.predict(x, verbose=0), verbose=0)
        return np.mean(np.square(x - x_hat), axis=1) / dae_scale

    background = np.zeros((1, len(features)), dtype=np.float64)
    explainer = shap.KernelExplainer(anomaly_function, background)
    values = np.asarray(
        explainer.shap_values(z, nsamples=SHAP_NSAMPLES, silent=True)
    ).reshape(-1)[: len(features)]

    base_value = float(np.ravel(explainer.expected_value)[0])
    score = float(anomaly_function(z)[0])

    contributions = {f: float(v) for f, v in zip(features, values)}
    total_abs = sum(abs(v) for v in contributions.values()) or 1.0
    share = {f: round(100.0 * abs(v) / total_abs, 1) for f, v in contributions.items()}
    top_feature = max(contributions, key=contributions.get)

    return {
        "domain": domain,
        "method": (
            "SHAP KernelExplainer (exact Shapley values) on the DAE anomaly score; "
            f"reference = {_REFERENCE_LABEL}"
        ),
        "features": list(features),
        "rawValues": dict(zip(features, raw)),
        "scaledValues": {f: float(v) for f, v in zip(features, z[0])},
        "anomalyScore": score,
        "baseValue": base_value,
        "contributions": contributions,
        "sharePercent": share,
        "topFeature": top_feature,
        "recommendation": artifacts["recommendation_map"].get(
            top_feature, "Inspect machine - no specific recommendation available."
        ),
        "computedMs": int(round((time.perf_counter() - started) * 1000)),
    }