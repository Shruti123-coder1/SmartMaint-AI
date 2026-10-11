import { useState, useCallback } from "react";
import type { Role, Screen } from "./types";
import { MACHINES } from "./data/mockData";
import Login from "./screens/Login";
import Dashboard from "./screens/Dashboard";
import MachinesList from "./screens/MachinesList";
import LiveMonitor from "./screens/LiveMonitor";
import Alerts from "./screens/Alerts";
import Maintenance from "./screens/Maintenance";
import Reports from "./screens/Reports";
import ModelInsights from "./screens/ModelInsights";
import Settings from "./screens/Settings";
import Sidebar from "./components/Sidebar";
import Header from "./components/Header";

export default function App() {
  const [role, setRole] = useState<Role | null>(null);
  const [screen, setScreen] = useState<Screen>("dashboard");
  const [selectedMachineId, setSelectedMachineId] = useState<string | null>(MACHINES[0].id);
  const [searchQuery, setSearchQuery] = useState("");

  const handleLogin = useCallback((r: Role) => {
    setRole(r);
    setScreen("dashboard");
  }, []);

  const handleLogout = useCallback(() => {
    setRole(null);
    setScreen("dashboard");
    setSelectedMachineId(MACHINES[0].id);
  }, []);

  const handleNavigate = useCallback((s: Screen) => {
    setScreen(s);
  }, []);

  const handleSelectMachine = useCallback((id: string) => {
    setSelectedMachineId(id);
  }, []);

  if (!role) {
    return <Login onLogin={handleLogin} />;
  }

  const selectedMachine = MACHINES.find(m => m.id === selectedMachineId) ?? null;

  const renderScreen = () => {
    switch (screen) {
      case "dashboard":
        return (
          <Dashboard
            role={role}
            selectedMachineId={selectedMachineId}
            onSelectMachine={handleSelectMachine}
            onNavigate={handleNavigate}
          />
        );
      case "machines":
        return (
          <MachinesList
            selectedMachineId={selectedMachineId}
            onSelectMachine={handleSelectMachine}
            onNavigate={handleNavigate}
            searchQuery={searchQuery}
          />
        );
      case "livemonitor":
        return (
          <LiveMonitor
            selectedMachineId={selectedMachineId}
            onSelectMachine={handleSelectMachine}
            onNavigate={handleNavigate}
          />
        );
      case "alerts":
        return (
          <Alerts
            role={role}
            selectedMachineId={selectedMachineId}
            onSelectMachine={handleSelectMachine}
            onNavigate={handleNavigate}
          />
        );
      case "maintenance":
        return role === "admin"
          ? <Maintenance onSelectMachine={handleSelectMachine} onNavigate={handleNavigate} />
          : <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">Admin access required</div>;
      case "reports":
        return role === "admin"
          ? <Reports />
          : <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">Admin access required</div>;
      case "modelinsights":
        return role === "admin"
          ? <ModelInsights />
          : <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">Admin access required</div>;
      case "settings":
        return role === "admin"
          ? <Settings />
          : <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">Admin access required</div>;
      default:
        return null;
    }
  };

  return (
    <div className="flex h-full" style={{ background: "#f1f5f9" }}>
      <Sidebar
        screen={screen}
        role={role}
        selectedMachineId={selectedMachineId}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
      />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header
          screen={screen}
          role={role}
          selectedMachineId={selectedMachineId}
          selectedMachineName={selectedMachine ? `${selectedMachine.id} — ${selectedMachine.name}` : null}
          onNavigate={handleNavigate}
          onSelectMachine={handleSelectMachine}
          onSearch={setSearchQuery}
        />
        {renderScreen()}
      </div>
    </div>
  );
}
