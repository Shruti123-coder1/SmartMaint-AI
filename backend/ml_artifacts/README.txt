
FINAL ML ARTIFACTS
==================

These files are intended for integration into the
FastAPI + React application.

Models
------
encoder_domain_adapted.keras
decoder_domain_adapted.keras
gru_temporal_model.keras

Configuration
-------------
model_config.json
thresholds.json
recommendation_map.json

Evaluation
----------
before_after_DA_comparison.csv
domain_adaptation_metrics.json
target_final_results.csv

IMPORTANT
---------
Do NOT retrain these models inside the FastAPI request.
Load the trained models once when the backend starts
and use them only for inference.

Pipeline
--------
Input sensor data
        |
        v
Preprocessing / Scaling
        |
        v
Domain-adapted Encoder
        |
        +------> DAE anomaly score
        |
        v
Latent Z sequence
        |
        v
GRU temporal score
        |
        v
DAE + GRU fusion
        |
        v
Final anomaly score
        |
        v
Normal / Warning / Critical
        |
        v
SHAP explanation
        |
        v
Maintenance recommendation
