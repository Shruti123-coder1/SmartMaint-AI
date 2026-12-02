import type { Screen } from "../types";
import IncidentHistory from "../components/IncidentHistory";

interface HistoryProps {
  onSelectMachine: (id: string) => void;
  onNavigate: (screen: Screen) => void;
}

export default function History({ onSelectMachine, onNavigate }: HistoryProps) {
  const openLive = (machineId: string) => {
    onSelectMachine(machineId);
    onNavigate("livemonitor");
  };

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1200px] mx-auto">
        <IncidentHistory onOpenLive={openLive} />
      </div>
    </div>
  );
}