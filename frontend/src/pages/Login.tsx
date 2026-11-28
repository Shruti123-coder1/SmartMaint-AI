import { useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { saveSession, sessionFromToken, type Session } from "../lib/auth";
import Home from "../pages/Home";

interface LoginProps {
  onLogin: (session: Session) => void;
  notice?: string | null;
  onForgot: () => void;
}

const inputStyle = {
  background: "#f8fafc",
  border: "1px solid #e2e8f0",
  color: "#0f172a",
} as const;

export default function Login({ onLogin, notice, onForgot }: LoginProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await api.login(email.trim(), password);
      const session = sessionFromToken(
        response.access_token,
        response.role
      );

      saveSession(session);
      onLogin(session);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Sign in failed."
      );
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-3 sm:p-6"
      style={{
        background:
          "linear-gradient(135deg, #f8fafc 0%, #e8eef6 100%)",
      }}
    >
      {/* Main Login Card */}
      <div
        className="w-full max-w-[980px] lg:min-h-[600px] flex rounded-2xl overflow-hidden bg-white"
        style={{
          border: "1px solid #e2e8f0",
          boxShadow:
            "0 25px 60px -15px rgba(15,23,42,0.25)",
        }}
      >
        {/* Left Branding Panel */}
        <Home />

        {/* Right Login Panel */}
        <div className="flex-1 flex items-center justify-center px-5 sm:px-8 lg:px-10 py-8 sm:py-12 bg-white">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md"
          >
            {/* Mobile Logo */}
            <div className="flex items-center gap-3 mb-7 lg:hidden">
              <img
                src="/logo-256.png"
                alt="SmartMaint AI"
                className="h-12 w-auto object-contain"
                draggable={false}
              />

              <span className="font-bold text-xl text-slate-800">
                SmartMaint AI
              </span>
            </div>

            {/* Heading */}
            <div className="mb-8">
              <h1 className="text-3xl font-semibold text-slate-900 mb-2">
                Welcome back
              </h1>

              <p className="text-base text-slate-500">
                Sign in to your account to continue
              </p>
            </div>

            {/* Notice */}
            {notice && (
              <div
                className="mb-5 px-4 py-3.5 rounded-lg text-sm"
                style={{
                  background: "#fffbeb",
                  color: "#b45309",
                  border: "1px solid #fde68a",
                }}
              >
                {notice}
              </div>
            )}

            {/* Email */}
            <div className="mb-5">
              <label
                htmlFor="email"
                className="block text-sm font-medium mb-2 text-slate-600"
              >
                Email
              </label>

              <input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full px-4 py-3 rounded-lg text-base outline-none placeholder:text-slate-400 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 transition-all"
                style={inputStyle}
              />
            </div>

            {/* Password */}
            <div className="mb-2">
              <label
                htmlFor="password"
                className="block text-sm font-medium mb-2 text-slate-600"
              >
                Password
              </label>

              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-4 pr-12 py-3 rounded-lg text-base outline-none placeholder:text-slate-400 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 transition-all"
                  style={inputStyle}
                />

                {/* Show / Hide Password */}
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={
                    showPassword
                      ? "Hide password"
                      : "Show password"
                  }
                  className="absolute right-3 top-1/2 -translate-y-1/2 size-8 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 transition-colors"
                >
                  {showPassword ? (
                    <svg
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      className="size-5"
                    >
                      <path
                        fillRule="evenodd"
                        d="M3.707 2.293a1 1 0 00-1.414 1.414l14 14a1 1 0 001.414-1.414l-1.473-1.473A10.014 10.014 0 0019.542 10C18.268 5.943 14.478 3 10 3a9.958 9.958 0 00-4.512 1.074l-1.78-1.781zm4.261 4.26l1.514 1.515a2.003 2.003 0 012.45 2.45l1.514 1.514a4 4 0 00-5.478-5.478z"
                        clipRule="evenodd"
                      />

                      <path d="M12.454 16.697L9.75 13.992a4 4 0 01-3.742-3.741L2.335 6.578A9.98 9.98 0 00.458 10c1.274 4.057 5.065 7 9.542 7 .847 0 1.669-.105 2.454-.303z" />
                    </svg>
                  ) : (
                    <svg
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      className="size-5"
                    >
                      <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />

                      <path
                        fillRule="evenodd"
                        d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z"
                        clipRule="evenodd"
                      />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {/* Forgot password */}
            <div className="flex justify-end mb-6">
              <button
                type="button"
                onClick={onForgot}
                className="text-sm font-medium text-cyan-600 hover:text-cyan-700 transition-colors"
              >
                Forgot password?
              </button>
            </div>

            {/* Error Message */}
            {error && (
              <div
                role="alert"
                className="mb-5 px-4 py-3.5 rounded-lg text-sm"
                style={{
                  background: "#fef2f2",
                  color: "#dc2626",
                  border: "1px solid #fecaca",
                }}
              >
                {error}
              </div>
            )}

            {/* Sign In Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-lg text-base font-semibold text-white transition-all duration-150"
              style={{
                background: loading
                  ? "#0e6b8a"
                  : "linear-gradient(135deg, #0891b2, #0284c7)",
                opacity: loading ? 0.8 : 1,
              }}
            >
              {loading ? "Signing in..." : "Sign in"}
            </button>

            {/* Footer */}
            <p className="text-center text-xs mt-7 text-slate-400">
              AI-Based Predictive Maintenance · Domain-Adaptive Anomaly Detection
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}