import { useState, type FormEvent } from "react";
import { API_BASE } from "../lib/api";
import Home from "./Home";

interface ForgotPasswordProps {
  /** Present when the user opened the emailed link (?reset_token=...) */
  token: string | null;
  onBack: () => void;
}

const inputStyle = {
  background: "#f8fafc",
  border: "1px solid #e2e8f0",
  color: "#0f172a",
} as const;

const inputClass =
  "w-full px-4 py-3 rounded-lg text-base outline-none placeholder:text-slate-400 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 transition-all";

async function post(path: string, body: unknown): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(`Cannot reach the backend at ${API_BASE}. Is it running?`);
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const detail = data?.detail;
    if (typeof detail === "string") throw new Error(detail);
    if (Array.isArray(detail) && detail[0]?.msg) throw new Error("Please enter a valid email address.");
    throw new Error("Something went wrong. Please try again.");
  }
  return typeof data?.message === "string" ? data.message : "Done.";
}

export default function ForgotPassword({ token, onBack }: ForgotPasswordProps) {
  const resetMode = !!token;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (resetMode) {
      if (password.length < 8) return setError("Password must be at least 8 characters.");
      if (password !== confirm) return setError("Passwords do not match.");
    }

    setLoading(true);
    try {
      const message = resetMode
        ? await post("/auth/reset-password", { token, new_password: password })
        : await post("/auth/forgot-password", { email: email.trim() });
      setDone(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-3 sm:p-6"
      style={{ background: "linear-gradient(135deg, #f8fafc 0%, #e8eef6 100%)" }}
    >
      <div
        className="w-full max-w-[980px] lg:min-h-[600px] flex rounded-2xl overflow-hidden bg-white"
        style={{
          border: "1px solid #e2e8f0",
          boxShadow: "0 25px 60px -15px rgba(15,23,42,0.25)",
        }}
      >
        {/* Left Branding Panel */}
        <Home />

        {/* Right Panel */}
        <div className="flex-1 flex items-center justify-center px-5 sm:px-8 lg:px-10 py-8 sm:py-12 bg-white">
          <div className="w-full max-w-md">
            {/* Mobile Logo */}
            <div className="flex items-center gap-3 mb-7 lg:hidden">
              <img
                src="/logo-256.png"
                alt="SmartMaint AI"
                className="h-12 w-auto object-contain"
                draggable={false}
              />
              <span className="font-bold text-xl text-slate-800">SmartMaint AI</span>
            </div>

            {done ? (
              /* ---------- Success ---------- */
              <div>
                <div
                  className="size-14 rounded-full flex items-center justify-center mb-6"
                  style={{ background: "#ecfeff" }}
                >
                  <svg viewBox="0 0 20 20" fill="#0891b2" className="size-7">
                    <path
                      fillRule="evenodd"
                      d="M16.704 5.296a1 1 0 010 1.408l-7.5 7.5a1 1 0 01-1.408 0l-3.5-3.5a1 1 0 111.408-1.408L8.5 12.092l6.796-6.796a1 1 0 011.408 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                </div>

                <h1 className="text-3xl font-semibold text-slate-900 mb-2">
                  {resetMode ? "Password updated" : "Check your email"}
                </h1>
                <p className="text-base text-slate-500 mb-8">{done}</p>

                {!resetMode && (
                  <p className="text-sm text-slate-400 mb-6">
                    The link is valid for 30 minutes. Also check your spam folder.
                  </p>
                )}

                <button
                  onClick={onBack}
                  className="w-full py-3.5 rounded-lg text-base font-semibold text-white"
                  style={{ background: "linear-gradient(135deg, #0891b2, #0284c7)" }}
                >
                  Back to sign in
                </button>
              </div>
            ) : (
              /* ---------- Form ---------- */
              <form onSubmit={handleSubmit}>
                <div className="mb-8">
                  <h1 className="text-3xl font-semibold text-slate-900 mb-2">
                    {resetMode ? "Set a new password" : "Forgot password?"}
                  </h1>
                  <p className="text-base text-slate-500">
                    {resetMode
                      ? "Choose a new password for your account."
                      : "Enter your email and we will send you a link to reset your password."}
                  </p>
                </div>

                {resetMode ? (
                  <>
                    <div className="mb-5">
                      <label htmlFor="new-password" className="block text-sm font-medium mb-2 text-slate-600">
                        New password
                      </label>
                      <div className="relative">
                        <input
                          id="new-password"
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="At least 8 characters"
                          className={`${inputClass} pr-12`}
                          style={inputStyle}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          className="absolute right-3 top-1/2 -translate-y-1/2 px-2 py-1 rounded-md text-xs font-medium text-slate-400 hover:text-slate-700 transition-colors"
                        >
                          {showPassword ? "Hide" : "Show"}
                        </button>
                      </div>
                    </div>

                    <div className="mb-6">
                      <label htmlFor="confirm-password" className="block text-sm font-medium mb-2 text-slate-600">
                        Confirm password
                      </label>
                      <input
                        id="confirm-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        required
                        value={confirm}
                        onChange={(e) => setConfirm(e.target.value)}
                        placeholder="Re-enter your password"
                        className={inputClass}
                        style={inputStyle}
                      />
                    </div>
                  </>
                ) : (
                  <div className="mb-6">
                    <label htmlFor="forgot-email" className="block text-sm font-medium mb-2 text-slate-600">
                      Email
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@company.com"
                      className={inputClass}
                      style={inputStyle}
                    />
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="mb-5 px-4 py-3.5 rounded-lg text-sm"
                    style={{ background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca" }}
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3.5 rounded-lg text-base font-semibold text-white transition-all duration-150"
                  style={{
                    background: loading ? "#0e6b8a" : "linear-gradient(135deg, #0891b2, #0284c7)",
                    opacity: loading ? 0.8 : 1,
                  }}
                >
                  {loading
                    ? "Please wait..."
                    : resetMode
                      ? "Update password"
                      : "Send reset link"}
                </button>

                <button
                  type="button"
                  onClick={onBack}
                  className="w-full mt-3 py-3 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors"
                >
                  ← Back to sign in
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}