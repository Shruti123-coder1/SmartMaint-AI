from typing import Literal

from pydantic import BaseModel

MachineStatus = Literal["normal", "warning", "critical", "idle"]


class Machine(BaseModel):
    """Mirrors the `Machine` interface in frontend/src/types.ts exactly."""

    id: str
    name: str
    type: str
    location: str
    status: MachineStatus
    lastReading: str
    temperature: float
    vibration: float
    humidity: float
    pressure: float
    energy: float
    anomalyScore: float
    uptime: float