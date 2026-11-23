
import { useEffect, useState } from "react";
import type { Role } from "../types";

interface ProfileProps {
  email: string;
  role: Role;
}

interface ProfileData {
  fullName: string;
  email: string;
}

const getStorageKey = (email: string) =>
  `smartmaint-profile-${email.toLowerCase()}`;

function getInitialName(email: string, role: Role) {
  if (role === "admin") return "Admin";

  const username = email.split("@")[0] || "Operator";
  return username.charAt(0).toUpperCase() + username.slice(1);
}

function getSavedProfile(email: string, role: Role): ProfileData {
  const defaultProfile: ProfileData = {
    fullName: getInitialName(email, role),
    email,
  };

  try {
    const saved = localStorage.getItem(getStorageKey(email));

    if (saved) {
      const parsed = JSON.parse(saved);

      return {
        fullName: parsed.fullName || defaultProfile.fullName,
        email: parsed.email || defaultProfile.email,
      };
    }
  } catch {
    // Fallback to default profile
  }

  return defaultProfile;
}

export default function Profile({ email, role }: ProfileProps) {
  const [profile, setProfile] = useState<ProfileData>(() =>
    getSavedProfile(email, role)
  );

  const [formData, setFormData] = useState<ProfileData>(profile);
  const [editMode, setEditMode] = useState(false);
  const [savedMessage, setSavedMessage] = useState("");
  const [error, setError] = useState("");

  const isAdmin = role === "admin";

  const accountRole = isAdmin
    ? "Administrator"
    : "Maintenance Operator";

  const avatarLetter =
    profile.fullName.trim().charAt(0).toUpperCase() || "U";

  useEffect(() => {
    const savedProfile = getSavedProfile(email, role);

    setProfile(savedProfile);
    setFormData(savedProfile);
  }, [email, role]);

  const handleEdit = () => {
    setFormData(profile);
    setEditMode(true);
    setError("");
    setSavedMessage("");
  };

  const handleCancel = () => {
    setFormData(profile);
    setEditMode(false);
    setError("");
    setSavedMessage("");
  };

  const handleSave = () => {
    const trimmedName = formData.fullName.trim();
    const trimmedEmail = formData.email.trim();

    if (!trimmedName) {
      setError("Full name is required.");
      return;
    }

    if (!trimmedEmail) {
      setError("Email address is required.");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(trimmedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    const updatedProfile: ProfileData = {
      fullName: trimmedName,
      email: trimmedEmail,
    };

    try {
      // Keep profile stored under the original login email key
      localStorage.setItem(
        getStorageKey(email),
        JSON.stringify(updatedProfile)
      );

      setProfile(updatedProfile);
      setFormData(updatedProfile);
      setEditMode(false);
      setError("");
      setSavedMessage("Profile updated successfully.");

      setTimeout(() => setSavedMessage(""), 3000);
    } catch {
      setError("Unable to save profile changes.");
    }
  };

  return (
    <main
      className="flex-1 min-w-0 overflow-y-auto"
      style={{ background: "#f5f8fc" }}
    >
      <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-7">

        {/* Page Heading */}
        <div className="mb-7">
          <h1 className="text-2xl font-bold text-slate-900">
            My Profile
          </h1>

          <p className="text-sm text-slate-500 mt-1">
            Manage your account information and review your access permissions.
          </p>
        </div>

        {/* Main Profile Card */}
        <div
          className="bg-white rounded-2xl overflow-hidden mb-6"
          style={{
            border: "1px solid #e2e8f0",
            boxShadow: "0 2px 8px rgba(15,23,42,0.05)",
          }}
        >

          {/* Profile Banner */}
          <div
            className="relative h-36 overflow-hidden"
            style={{
              background:
                "linear-gradient(120deg, #07304c 0%, #086b91 55%, #0788c5 100%)",
            }}
          >
            {/* Background Grid */}
            <div
              className="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(rgba(255,255,255,0.055) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.055) 1px, transparent 1px)",
                backgroundSize: "28px 28px",
              }}
            />

            {/* Decorative Circle */}
            <div
              className="absolute -right-8 -top-12 rounded-full"
              style={{
                width: 190,
                height: 190,
                border: "1px solid rgba(255,255,255,0.13)",
              }}
            />

            <div
              className="absolute right-10 top-5 rounded-full"
              style={{
                width: 125,
                height: 125,
                border: "1px solid rgba(255,255,255,0.12)",
              }}
            />

            {/* Logo Text */}
            <div className="absolute left-7 bottom-5 z-10">
              <h2
                className="font-bold tracking-[0.24em]"
                style={{
                  color: "#d7f1ff",
                  fontSize: "18px",
                }}
              >
                SMARTMAINT AI
              </h2>

              <p
                className="mt-1 font-medium"
                style={{
                  color: "#b8e5fb",
                  fontSize: "16px",
                }}
              >
                Account Profile
              </p>
            </div>
          </div>

          {/* Profile Information */}
          <div className="px-7 py-6">

            {/* Avatar + Name */}
            <div className="flex items-center justify-between gap-4 sm:gap-5 flex-wrap mb-7">

              <div className="flex items-center gap-3 sm:gap-5 min-w-0">

                {/* Profile Avatar */}
                <div
                  className="size-[76px] rounded-2xl flex items-center justify-center text-2xl font-bold text-white shrink-0"
                  style={{
                    background:
                      "linear-gradient(145deg, #0891b2, #0369a1)",
                    border: "4px solid white",
                    boxShadow: "0 3px 8px rgba(15,23,42,0.15)",
                  }}
                >
                  {avatarLetter}
                </div>

                {/* Name Only */}
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    {profile.fullName}
                  </h2>
                </div>
              </div>

              {/* Active Session */}
              <div
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium"
                style={{
                  background: "#ecfdf5",
                  border: "1px solid #d1fae5",
                  color: "#047857",
                }}
              >
                <span className="size-2 rounded-full bg-emerald-500" />
                Active Session
              </div>
            </div>

            {/* Information Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

              {/* Full Name */}
              <div
                className="rounded-xl p-4"
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e8eef5",
                }}
              >
                <div className="flex items-start gap-3">

                  <div
                    className="size-10 rounded-lg bg-white flex items-center justify-center shrink-0"
                    style={{ border: "1px solid #e2e8f0" }}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#64748b"
                      strokeWidth="1.8"
                      className="size-5"
                    >
                      <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-slate-500 mb-1">
                      Full Name
                    </p>

                    {editMode ? (
                      <input
                        type="text"
                        value={formData.fullName}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            fullName: e.target.value,
                          }))
                        }
                        placeholder="Enter full name"
                        className="w-full px-3 py-2 rounded-lg text-sm outline-none bg-white"
                        style={{
                          border: "1px solid #cbd5e1",
                          color: "#0f172a",
                        }}
                      />
                    ) : (
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {profile.fullName}
                      </p>
                    )}

                    <p className="text-xs text-slate-400 mt-1">
                      Account display name
                    </p>
                  </div>
                </div>
              </div>

              {/* Email Address */}
              <div
                className="rounded-xl p-4"
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e8eef5",
                }}
              >
                <div className="flex items-start gap-3">

                  <div
                    className="size-10 rounded-lg bg-white flex items-center justify-center shrink-0"
                    style={{ border: "1px solid #e2e8f0" }}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#64748b"
                      strokeWidth="1.8"
                      className="size-5"
                    >
                      <rect
                        x="3"
                        y="5"
                        width="18"
                        height="14"
                        rx="2"
                      />
                      <path d="m3 7 9 6 9-6" />
                    </svg>
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-slate-500 mb-1">
                      Email Address
                    </p>

                    {editMode ? (
                      <input
                        type="email"
                        value={formData.email}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            email: e.target.value,
                          }))
                        }
                        placeholder="Enter email address"
                        className="w-full px-3 py-2 rounded-lg text-sm outline-none bg-white"
                        style={{
                          border: "1px solid #cbd5e1",
                          color: "#0f172a",
                        }}
                      />
                    ) : (
                      <p className="text-sm font-semibold text-slate-900 break-all">
                        {profile.email}
                      </p>
                    )}

                    <p className="text-xs text-slate-400 mt-1">
                      Registered account email
                    </p>
                  </div>
                </div>
              </div>

              {/* Account Role */}
              <div
                className="rounded-xl p-4"
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e8eef5",
                }}
              >
                <div className="flex items-start gap-3">

                  <div
                    className="size-10 rounded-lg bg-white flex items-center justify-center shrink-0"
                    style={{ border: "1px solid #e2e8f0" }}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#64748b"
                      strokeWidth="1.8"
                      className="size-5"
                    >
                      <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z" />
                      <path d="m9 12 2 2 4-4" />
                    </svg>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500 mb-1">
                      Account Role
                    </p>

                    <p className="text-sm font-semibold text-slate-900">
                      {accountRole}
                    </p>

                    <p className="text-xs text-slate-400 mt-1">
                      {isAdmin
                        ? "Administrator privileges"
                        : "Maintenance operator privileges"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Session Status */}
              <div
                className="rounded-xl p-4"
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e8eef5",
                }}
              >
                <div className="flex items-start gap-3">

                  <div
                    className="size-10 rounded-lg bg-white flex items-center justify-center shrink-0"
                    style={{ border: "1px solid #e2e8f0" }}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#64748b"
                      strokeWidth="1.8"
                      className="size-5"
                    >
                      <path d="M5 12l4 4L19 6" />
                    </svg>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500 mb-1">
                      Session Status
                    </p>

                    <p className="text-sm font-semibold text-slate-900">
                      Authenticated
                    </p>

                    <p className="text-xs text-emerald-600 mt-1">
                      You are currently signed in.
                    </p>
                  </div>
                </div>
              </div>

            </div>

            {/* Edit / Save Buttons */}
            <div className="flex flex-wrap justify-end gap-3 mt-6">

              {editMode ? (
                <>
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-slate-100"
                    style={{
                      color: "#475569",
                      border: "1px solid #cbd5e1",
                      background: "white",
                    }}
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    onClick={handleSave}
                    className="px-5 py-2.5 rounded-lg text-sm font-semibold text-white hover:opacity-90"
                    style={{
                      background:
                        "linear-gradient(135deg, #0891b2, #0284c7)",
                    }}
                  >
                    Save Changes
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleEdit}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-white hover:opacity-90"
                  style={{
                    background:
                      "linear-gradient(135deg, #0891b2, #0284c7)",
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    className="size-4"
                  >
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.1 2.1 0 013 3L8 18l-4 1 1-4z" />
                  </svg>

                  Edit Profile
                </button>
              )}
            </div>

            {/* Success Message */}
            {savedMessage && (
              <div
                className="mt-4 px-4 py-3 rounded-lg text-sm"
                style={{
                  background: "#ecfdf5",
                  border: "1px solid #a7f3d0",
                  color: "#047857",
                }}
              >
                {savedMessage}
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div
                className="mt-4 px-4 py-3 rounded-lg text-sm"
                style={{
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#dc2626",
                }}
              >
                {error}
              </div>
            )}

          </div>
        </div>

        {/* Access and Security */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

          {/* Access & Permissions */}
          <div
            className="lg:col-span-2 bg-white rounded-2xl overflow-hidden"
            style={{
              border: "1px solid #e2e8f0",
              boxShadow: "0 2px 8px rgba(15,23,42,0.04)",
            }}
          >
            <div className="px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-3">

                <div
                  className="size-10 rounded-xl flex items-center justify-center"
                  style={{ background: "#ecfeff" }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#0891b2"
                    strokeWidth="1.8"
                    className="size-5"
                  >
                    <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z" />
                  </svg>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Access & Permissions
                  </h3>

                  <p className="text-xs text-slate-500 mt-0.5">
                    Your available system permissions
                  </p>
                </div>
              </div>
            </div>

            <PermissionRow
              title="Dashboard & Machine Monitoring"
              description="View fleet overview and machine condition monitoring."
            />

            <PermissionRow
              title="Live Monitor"
              description="View real-time machine status and sensor readings."
            />

            <PermissionRow
              title="Machines"
              description="View machine information and health status."
            />

            <PermissionRow
              title="Alerts"
              description={
                isAdmin
                  ? "View and manage machine alerts."
                  : "View machine alerts and anomaly notifications."
              }
            />

            {isAdmin && (
              <>
                <PermissionRow
                  title="Maintenance Management"
                  description="Create, update and manage maintenance schedules."
                />

                <PermissionRow
                  title="Reports"
                  description="Generate and download maintenance reports."
                />

                <PermissionRow
                  title="User Management"
                  description="Manage system users and account permissions."
                />

                <PermissionRow
                  title="Model Insights"
                  description="Review anomaly detection model performance and insights."
                />

                <PermissionRow
                  title="System Settings"
                  description="Access administrator system settings."
                />
              </>
            )}
          </div>

          {/* Account Security */}
          <div
            className="bg-white rounded-2xl p-5"
            style={{
              border: "1px solid #e2e8f0",
              boxShadow: "0 2px 8px rgba(15,23,42,0.04)",
            }}
          >
            <div className="flex items-center gap-3 mb-5">

              <div
                className="size-10 rounded-xl flex items-center justify-center"
                style={{ background: "#ecfdf5" }}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#059669"
                  strokeWidth="1.8"
                  className="size-5"
                >
                  <rect
                    x="3"
                    y="11"
                    width="18"
                    height="11"
                    rx="2"
                  />
                  <path d="M7 11V7a5 5 0 0110 0v4" />
                </svg>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Account Security
                </h3>

                <p className="text-xs text-slate-500 mt-0.5">
                  Access information
                </p>
              </div>
            </div>

            <SecurityRow
              label="Authentication"
              value="Login verified"
            />

            <SecurityRow
              label="Account access"
              value={isAdmin ? "Administrator access" : "Operator access"}
            />

            <SecurityRow
              label="Permission level"
              value={isAdmin ? "Full access" : "View-only access"}
            />

            <div
              className="mt-5 p-3 rounded-lg"
              style={{
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
              }}
            >
              <p className="text-xs text-slate-500 leading-relaxed">
                Your account permissions are determined by your assigned system role.
                Contact your administrator if you require additional access.
              </p>
            </div>
          </div>
        </div>

      </div>
    </main>
  );
}

/* Permission Row */
function PermissionRow({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="px-5 py-4 flex items-start gap-3 border-b border-slate-100 last:border-b-0">

      <div
        className="size-8 rounded-lg flex items-center justify-center shrink-0"
        style={{ background: "#ecfdf5" }}
      >
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="#059669"
          strokeWidth="2"
          className="size-4"
        >
          <path d="M4 10l4 4 8-8" />
        </svg>
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-800">
          {title}
        </p>

        <p className="text-xs text-slate-500 mt-1">
          {description}
        </p>
      </div>

      <span className="text-xs font-medium text-emerald-600 shrink-0 mt-1">
        Granted
      </span>
    </div>
  );
}

/* Security Row */
function SecurityRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-3 border-b border-slate-100 last:border-b-0">
      <span className="text-xs text-slate-500">
        {label}
      </span>

      <span className="text-xs font-medium text-slate-800 text-right">
        {value}
      </span>
    </div>
  );
}
