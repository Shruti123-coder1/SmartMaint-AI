from typing import Literal

from pydantic import BaseModel

AlertSeverity = Literal["critical", "warning", "info"]
AlertStatus = Literal["open", "acknowledged", "resolved"]


class Alert(BaseModel):
    """Mirrors the `Alert` interface in frontend/src/types.ts exactly."""

    id: str
    timestamp: str
    machineId: str
    machineName: str
    severity: AlertSeverity
    failureType: str
    status: AlertStatus
    description: str


class AlertStatusUpdate(BaseModel):
    """Body for PATCH /alerts/{id} - only the status can change."""

    status: AlertStatus