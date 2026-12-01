import { useState, useCallback, useEffect } from "react";
import type { Screen } from "./types";

import {
  clearSession,
  getSession,
  onUnauthorized,
  type Session,
} from "./lib/auth";

import { DataProvider, useData } from "./context/DataContext";

import Login from "./pages/Login";
import ForgotPassword from "./pages/ForgotPassword";
import Profile from "./pages/Profile";

import Dashboard from "./screens/Dashboard";
import MachinesList from "./screens/MachinesList";
import LiveMonitor from "./screens/LiveMonitor";
import Alerts from "./screens/Alerts";
import History from "./screens/History";
import Maintenance from "./screens/Maintenance";
import Reports from "./screens/Reports";
import ModelInsights from "./screens/ModelInsights";
import Settings from "./screens/Settings";

import Sidebar from "./components/Sidebar";
import Header from "./components/Header";

const ADMIN_ONLY = (
  <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
    Admin access required
  </div>
);

function Shell({
  session,
  onLogout,
}: {
  session: Session;
  onLogout: () => void;
}) {
  const role = session.role;

  const { machines } = useData();

  const [screen, setScreen] = useState<Screen>("dashboard");

  const [pickedMachineId, setPickedMachineId] =
    useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Default selected machine
  const selectedMachineId =
    pickedMachineId ?? machines.items[0]?.id ?? null;

  const selectedMachine =
    machines.items.find((m) => m.id === selectedMachineId) ?? null;

  // Navigation
  const handleNavigate = useCallback((s: Screen) => {
    setScreen(s);
    setMobileSidebarOpen(false);
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileSidebarOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, []);

  // Machine selection
  const handleSelectMachine = useCallback((id: string) => {
    setPickedMachineId(id);
  }, []);

  // Screen rendering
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

      case "history":
        return (
          <History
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
        return role === "admin" ? (
          <Maintenance
            onSelectMachine={handleSelectMachine}
            onNavigate={handleNavigate}
          />
        ) : (
          ADMIN_ONLY
        );

      case "reports":
        return role === "admin" ? <Reports /> : ADMIN_ONLY;

      case "modelinsights":
        return role === "admin" ? <ModelInsights /> : ADMIN_ONLY;

      case "settings":
        return role === "admin" ? <Settings /> : ADMIN_ONLY;

      // Profile for both Admin and Operator
      case "profile":
        return (
          <Profile
            email={session.email}
            role={role}
          />
        );

      default:
        return null;
    }
  };

  return (
    <div
      className="flex h-full min-w-0"
      style={{ background: "#f1f5f9" }}
    >
      {/* Sidebar */}
      <Sidebar
        screen={screen}
        role={role}
        email={session.email}
        selectedMachineId={selectedMachineId}
        onNavigate={handleNavigate}
        onLogout={onLogout}
        mobileOpen={mobileSidebarOpen}
        onMobileClose={() => setMobileSidebarOpen(false)}
      />

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Header */}
        <Header
          screen={screen}
          role={role}
          email={session.email}
          selectedMachineId={selectedMachineId}
          selectedMachineName={
            selectedMachine
              ? `${selectedMachine.id} — ${selectedMachine.name}`
              : null
          }
          onNavigate={handleNavigate}
          onSelectMachine={handleSelectMachine}
          onSearch={setSearchQuery}
          onOpenMenu={() => setMobileSidebarOpen(true)}
        />

        {/* Current Screen */}
        {renderScreen()}
      </div>
    </div>
  );
}

export default function App() {
  // If the user opens the emailed reset link, always show the reset page,
  // even if an old session is still saved in this browser.
  const [session, setSession] = useState<Session | null>(() => {
    if (new URLSearchParams(window.location.search).get("reset_token")) {
      clearSession();
      return null;
    }
    return getSession();
  });

  const [notice, setNotice] = useState<string | null>(null);

  // Password reset token (from the emailed link)
  const [resetToken, setResetToken] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get("reset_token")
  );

  const [view, setView] = useState<"login" | "forgot">(() =>
    new URLSearchParams(window.location.search).get("reset_token")
      ? "forgot"
      : "login"
  );

  // Handle expired session
  useEffect(
    () =>
      onUnauthorized(() => {
        setSession(null);
        setNotice("Your session has expired. Please sign in again.");
      }),
    []
  );

  // Login
  const handleLogin = useCallback((s: Session) => {
    setNotice(null);
    setSession(s);
  }, []);

  // Logout
  const handleLogout = useCallback(() => {
    clearSession();
    setNotice(null);
    setSession(null);
  }, []);

  // Back to login (also removes ?reset_token=... from the address bar)
  const handleBackToLogin = useCallback(() => {
    window.history.replaceState({}, "", window.location.pathname);
    setResetToken(null);
    setView("login");
  }, []);

  // Authentication screens
  if (!session) {
    if (view === "forgot") {
      return (
        <ForgotPassword
          token={resetToken}
          onBack={handleBackToLogin}
        />
      );
    }

    return (
      <Login
        onLogin={handleLogin}
        notice={notice}
        onForgot={() => setView("forgot")}
      />
    );
  }

  // Authenticated application
  return (
    <DataProvider>
      <Shell
        session={session}
        onLogout={handleLogout}
      />
    </DataProvider>
  );
}