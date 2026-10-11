from typing import Literal

from pydantic import BaseModel

MaintenanceRisk = Literal["high", "medium", "low"]
MaintenanceStatus = Literal["pending", "scheduled", "completed"]


class MaintenanceItem(BaseModel):
    """Mirrors the `MaintenanceItem` interface in frontend/src/types.ts exactly."""

    id: str
    machineId: str
    machineName: str
    risk: MaintenanceRisk
    predictedFailure: str
    recommendation: str
    confidence: float
    dueDate: str
    status: MaintenanceStatus


class MaintenanceStatusUpdate(BaseModel):
    """Body for PATCH /maintenance/{id}."""

    status: MaintenanceStatus