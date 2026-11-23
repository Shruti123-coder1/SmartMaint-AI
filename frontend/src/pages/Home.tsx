const FEATURES = [
  {
    title: "Domain-adaptive anomaly detection",
    desc: "Denoising autoencoder with a temporal GRU stage.",
  },
  {
    title: "Explainable alerts",
    desc: "SHAP shows which sensor pushed the score up or down.",
  },
  {
    title: "Live monitoring and maintenance planning",
    desc: "From first anomaly to scheduled repair, in one console.",
  },
];

export default function Home() {
  return (
    <div
      className="hidden lg:flex flex-col justify-between w-[48%] shrink-0 p-10 relative overflow-hidden"
      style={{
        background:
          "linear-gradient(160deg, #06111f 0%, #0b1f3a 55%, #0a2a4a 100%)",
      }}
    >
      {/* Subtle grid pattern */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
          maskImage:
            "radial-gradient(circle at 30% 30%, black 0%, transparent 75%)",
          WebkitMaskImage:
            "radial-gradient(circle at 30% 30%, black 0%, transparent 75%)",
        }}
      />

      {/* Glow */}
      <div
        className="absolute -top-28 -left-28 size-[360px] rounded-full pointer-events-none"
        style={{
          background:
            "radial-gradient(circle, rgba(8,145,178,0.28), transparent 70%)",
        }}
      />

      <div className="relative">
        {/* Brand */}
        <div className="flex items-center gap-3 mb-10">
          <img
            src="/logo.png"
            alt="SmartMaint AI"
            className="h-16 w-auto object-contain"
            draggable={false}
          />

          <div className="text-white font-bold text-2xl leading-none tracking-tight">
            SmartMaint AI
          </div>
        </div>

        {/* Headline */}
        <h2 className="text-white text-3xl font-semibold leading-[1.15] mb-3 tracking-tight">
          Predict the failure.
          <br />
          <span style={{ color: "#22d3ee" }}>
            Prevent the downtime.
          </span>
        </h2>

        {/* Description */}
        <p
          className="text-sm leading-relaxed"
          style={{ color: "#94a3b8" }}
        >
          AI-driven condition monitoring that spots abnormal machine
          behaviour early, explains why it happened, and helps your
          team act before a breakdown stops production.
        </p>

        {/* Features */}
        <ul className="mt-7 space-y-3.5">
          {FEATURES.map((f) => (
            <li
              key={f.title}
              className="flex items-start gap-3"
            >
              {/* Check icon */}
              <span
                className="mt-0.5 size-5 shrink-0 rounded-full flex items-center justify-center"
                style={{
                  background: "rgba(34,211,238,0.12)",
                  border: "1px solid rgba(34,211,238,0.35)",
                }}
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="#22d3ee"
                  className="size-3"
                >
                  <path
                    fillRule="evenodd"
                    d="M16.704 5.296a1 1 0 010 1.408l-7.5 7.5a1 1 0 01-1.408 0l-3.5-3.5a1 1 0 111.408-1.408L8.5 12.092l6.796-6.796a1 1 0 011.408 0z"
                    clipRule="evenodd"
                  />
                </svg>
              </span>

              {/* Feature text */}
              <div>
                <div className="text-sm font-medium text-slate-100">
                  {f.title}
                </div>

                <div
                  className="text-xs mt-0.5"
                  style={{ color: "#64748b" }}
                >
                  {f.desc}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>

      {/* Footer */}
      <div className="relative mt-8">
        <div
          className="text-[11px]"
          style={{ color: "#475569" }}
        >
          © 2026 SmartMaint AI
        </div>
      </div>
    </div>
  );
}