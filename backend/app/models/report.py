from typing import Literal

from pydantic import BaseModel

ReportStatus = Literal["ready", "generating"]


class Report(BaseModel):
    """Mirrors the `Report` interface in frontend/src/types.ts exactly."""

    id: str
    type: str
    dateRange: str
    machineFilter: str
    generatedAt: str
    size: str
    status: ReportStatus


class ReportCreate(BaseModel):
    """Body for POST /reports."""

    type: str
    dateRange: str
    machineFilter: str