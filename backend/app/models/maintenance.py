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

    # When things happened and who did it (None for jobs made before these fields existed).
    createdAt: str | None = None
    scheduledAt: str | None = None
    scheduledBy: str | None = None
    completedAt: str | None = None
    completedBy: str | None = None


class MaintenanceStatusUpdate(BaseModel):
    """Body for PATCH /maintenance/{id}."""

    status: MaintenanceStatus