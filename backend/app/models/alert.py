from typing import Literal

from pydantic import BaseModel

AlertSeverity = Literal["critical", "warning", "info"]
AlertStatus = Literal["open", "acknowledged", "resolved"]
AlertCloseReason = Literal["recovered", "escalated", "manual"]
# what the machine's newest reading says; "normal" once it has recovered but the incident is still open
AlertCurrentSeverity = Literal["critical", "warning", "info", "normal"]


class AlertEvent(BaseModel):
    """One step of an incident's timeline, e.g. started -> escalated -> recovered."""

    time: str
    type: str                       # started | escalated | acknowledged | recovered | resolved
    severity: str | None = None
    by: str | None = None


class Alert(BaseModel):
    """Mirrors the `Alert` interface in frontend/src/types.ts exactly.

    The first 8 fields are the original alert. Everything below them is the incident
    timeline; it stays empty (None) for alerts that were created before incident tracking.
    """

    id: str
    timestamp: str
    machineId: str
    machineName: str
    severity: AlertSeverity
    failureType: str
    status: AlertStatus
    description: str

    startedAt: str | None = None            # when the incident began (an escalated alert keeps the start of its Warning)
    currentSeverity: AlertCurrentSeverity | None = None   # what the machine's latest reading said
    peakSeverity: AlertSeverity | None = None      # the worst level of the incident
    lastSeenAt: str | None = None           # time of the newest reading
    lastScore: float | None = None
    peakScore: float | None = None
    readingCount: int | None = None         # readings that were Warning/Critical during the incident
    acknowledgedAt: str | None = None
    acknowledgedBy: str | None = None
    resolvedAt: str | None = None
    resolvedBy: str | None = None           # an e-mail, or "system" when the machine recovered by itself
    recoveredAt: str | None = None          # the machine was Normal again
    endedAt: str | None = None
    durationSeconds: int | None = None
    closeReason: AlertCloseReason | None = None
    events: list[AlertEvent] | None = None


class AlertStatusUpdate(BaseModel):
    """Body for PATCH /alerts/{id} - only the status can change."""

    status: AlertStatus


class AlertSummary(BaseModel):
    """Numbers above the History list (GET /alerts/summary)."""

    total: int
    critical: int
    warning: int
    avgDurationSeconds: int | None = None
    longestDurationSeconds: int | None = None
    lastEndedAt: str | None = None


class MachineHistory(BaseModel):
    """One line of the History's machine list (GET /alerts/machines): a machine and how many incidents it had."""

    machineId: str
    machineName: str
    total: int
    critical: int
    warning: int
    lastStartedAt: str | None = None
    lastEndedAt: str | None = None