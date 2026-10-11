from pydantic import BaseModel


class SensorReading(BaseModel):
    """Mirrors the `SensorReading` interface in frontend/src/types.ts exactly.
    Stored in the MongoDB `sensor_readings` time-series collection."""

    machineId: str
    time: str
    temperature: float
    vibration: float
    humidity: float
    pressure: float
    energy: float
    anomalyScore: float