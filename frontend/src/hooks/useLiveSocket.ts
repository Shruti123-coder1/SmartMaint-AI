import { useEffect, useState } from "react";
import { openLiveSocket, type LiveStatus, type Scenario } from "../lib/ws";
import { featureLabel, fmtTimeSec } from "../lib/format";
import type { LiveHello, LiveReading } from "../types";

export interface LogEntry {
  time: string;
  msg: string;
  level: "info" | "warn" | "crit";
}

const MAX_READINGS = 60;

/** Current time as HH:MM:SS in UTC - the same format as the reading timestamps in the log. */
const nowUtc = () => new Date().toISOString().slice(11, 19);
const MAX_LOG = 50;

/**
 * Live feed of one machine (WebSocket). Everything is reset when the machine
 * or the scenario changes, and the socket is closed when the screen is left.
 */
export function useLiveSocket(machineId: string, scenario: Scenario) {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [statusDetail, setStatusDetail] = useState<string | null>(null);
  const [hello, setHello] = useState<LiveHello | null>(null);
  const [readings, setReadings] = useState<LiveReading[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);

  useEffect(() => {
    setStatus("connecting");
    setStatusDetail(null);
    setHello(null);
    setReadings([]);
    setLog([]);

    const addLog = (entry: LogEntry) => setLog((prev) => [entry, ...prev].slice(0, MAX_LOG));
    let normalCount = 0;

    const close = openLiveSocket(machineId, scenario, {
      onStatus: (next, detail) => {
        setStatus(next);
        setStatusDetail(detail ?? null);
        if (next === "reconnecting") {
          addLog({ time: nowUtc(), msg: "Connection lost - reconnecting...", level: "warn" });
        }
        if (next === "error") {
          addLog({ time: nowUtc(), msg: detail ?? "Live stream stopped.", level: "crit" });
        }
      },
      onHello: (message) => {
        setHello(message);
        addLog({
          time: nowUtc(),
          msg: `Connected to ${message.machineId} - ${message.mode} stream, one reading every ${message.intervalSeconds} s`,
          level: "info",
        });
      },
      onReading: (reading) => {
        setReadings((prev) => [...prev, reading].slice(-MAX_READINGS));
        const time = fmtTimeSec(reading.time);
        const truth = reading.replay.groundTruthAnomaly ? " [dataset label: anomaly]" : "";
        if (reading.severity !== "Normal") {
          addLog({
            time,
            msg: `${reading.severity}: score ${reading.anomalyScore.toFixed(2)}, top sensor ${featureLabel(reading.dominantSensor)}${truth}`,
            level: reading.severity === "Critical" ? "crit" : "warn",
          });
        } else {
          normalCount += 1;
          if (normalCount % 5 === 1 || reading.replay.groundTruthAnomaly) {
            addLog({
              time,
              msg: `Normal: score ${reading.anomalyScore.toFixed(2)}${truth}`,
              level: reading.replay.groundTruthAnomaly ? "warn" : "info",
            });
          }
        }
      },
      onServerError: (detail) => {
        addLog({ time: nowUtc(), msg: `Server: ${detail}`, level: "crit" });
      },
    });
    return close;
  }, [machineId, scenario]);

  const latest = readings.length > 0 ? readings[readings.length - 1] : null;
  return { status, statusDetail, hello, readings, latest, log };
}