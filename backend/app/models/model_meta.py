from pydantic import BaseModel


class FusionWeights(BaseModel):
    dae: float
    gru: float


class Thresholds(BaseModel):
    warning: float
    critical: float


class BeforeAfterMetrics(BaseModel):
    MMD: float
    Domain_Acc: float
    Precision: float | None = None
    Recall: float | None = None
    F1: float | None = None
    MCC: float | None = None
    ROC_AUC: float | None = None


class ModelMetadata(BaseModel):
    """Single document stored in the `model_metadata` collection - mirrors
    ml_artifacts/model_config.json + thresholds.json so /model/insights can
    serve it straight from Mongo without touching the filesystem."""

    features: list[str]
    sequence_length: int
    fusion_weights: FusionWeights
    thresholds: Thresholds
    before_da: BeforeAfterMetrics
    after_da: BeforeAfterMetrics
    domain_adaptation_success: bool
    mmd_improvement_percent: float