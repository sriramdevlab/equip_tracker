import { useState } from "react";
import { Sparkles, Settings2 } from "lucide-react";
import type { Machine, Rule } from "./Monitoring";
import "./life.css";

type Result = { source: string; answer: string };
type Ask = (component: string, question: string) => Promise<Result>;
const fmt = (n?: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const color = (r: Rule) => (r.percent! <= r.warn ? "#ffb45c" : "#49e0be");

function Gauge({
  value,
  max,
  label,
  unit,
  tint,
}: {
  value?: number | null;
  max: number;
  label: string;
  unit: string;
  tint: string;
}) {
  return (
    <svg
      viewBox="0 0 150 115"
      role="img"
      aria-label={label + " " + fmt(value) + " " + unit}
    >
      <g
        fill="none"
        strokeWidth="9"
        strokeLinecap="round"
        transform="rotate(145 75 66)"
      >
        <circle
          cx="75"
          cy="66"
          r="51"
          stroke="#284259"
          pathLength="360"
          strokeDasharray="250 360"
        />
        <circle
          cx="75"
          cy="66"
          r="51"
          stroke={tint}
          pathLength="360"
          strokeDasharray={
            Math.min(1, Math.max(0, (value ?? 0) / max)) * 250 + " 360"
          }
          opacity={value ? 1 : 0}
        />
      </g>
      <g textAnchor="middle" fill="#f4fbff">
        <text x="75" y="68" fontSize="21" fontFamily="monospace">
          {fmt(value)}
          {unit}
        </text>
        <text x="75" y="90" fontSize="12" fill="#afc5d8">
          {label}
        </text>
      </g>
    </svg>
  );
}

function Twin({
  m,
  r,
  pick,
}: {
  m: Machine;
  r: Rule;
  pick: (s: string) => void;
}) {
  const bearing = m.components.find((x) => /spindle|bearing/i.test(x.name));
  const pump = m.components.find((x) => /pump/i.test(x.name));
  function marker(
    part: Rule | undefined,
    x: number,
    y: number,
    right: boolean,
  ) {
    if (!part) return null;
    const active = r.name === part.name;
    const point = right ? 420 : 24;
    return (
      <g
        role="button"
        tabIndex={0}
        aria-label={part.name}
        aria-pressed={active}
        onClick={() => pick(part.name)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pick(part.name);
          }
        }}
        style={{ cursor: "pointer" }}
      >
        <path
          d={`M${x} ${y} L${right ? 360 : 120} ${y - 32} H${point}`}
          fill="none"
          stroke={color(part)}
          strokeWidth="1.6"
        />
        <circle
          cx={x}
          cy={y}
          r="17"
          fill={color(part)}
          fillOpacity=".22"
          stroke={color(part)}
          strokeWidth={active ? 3 : 1}
        />
        <circle cx={x} cy={y} r="6" fill={color(part)} />
        <text
          x={point}
          y={y - 40}
          fill={color(part)}
          fontSize="14"
          fontWeight="600"
          textAnchor={right ? "end" : "start"}
        >
          {part.name.slice(0, 20)}
        </text>
      </g>
    );
  }
  return (
    <svg
      className="machineDrawing"
      viewBox="0 0 450 274"
      aria-label="CNC component schematic"
    >
      <defs>
        <linearGradient id="steel">
          <stop stopColor="#486780" />
          <stop offset=".38" stopColor="#deedf8" />
          <stop offset=".7" stopColor="#91afc4" />
          <stop offset="1" stopColor="#466881" />
        </linearGradient>
        <pattern id="mesh" width="18" height="18" patternUnits="userSpaceOnUse">
          <path d="M18 0H0V18" fill="none" stroke="#253e52" />
        </pattern>
      </defs>
      <rect width="450" height="274" fill="url(#mesh)" />
      <g stroke="#7496af" strokeLinejoin="round">
        <path d="M80 220V66L122 36H340L368 61V220Z" fill="#203e55" />
        <path d="M80 66H335L340 36H122Z" fill="#58768e" />
        <path d="M335 66L340 36L368 61V220H335Z" fill="#34546d" />
        <rect x="97" y="78" width="194" height="129" rx="3" fill="#0b2031" />
        {[119, 265].map((x) => (
          <rect
            key={x}
            x={x}
            y={81}
            width="10"
            height="119"
            fill="url(#steel)"
          />
        ))}
        <path d="M154 78H229V129H154Z" fill="#496880" />
        <path d="M167 100H216V141L204 152H179L167 141Z" fill="url(#steel)" />
        <path d="M187 152H196V173H187Z" fill="#d3e4f1" />
        <rect x="127" y="179" width="132" height="15" fill="url(#steel)" />
        <path d="M143 194H244L256 207H130Z" fill="#45667d" />
        <rect x="298" y="88" width="30" height="83" rx="3" fill="#091b29" />
        <rect x="302" y="94" width="22" height="26" fill="#1a675f" />
        {[127, 135, 143].map((y) => (
          <path
            key={y}
            d={"M303 " + y + "h21"}
            strokeDasharray="4 3"
            strokeWidth="3"
          />
        ))}
        <path d="M60 208H368L393 225V253H60Z" fill="#35526b" />
        <rect x="62" y="225" width="331" height="28" fill="#203c53" />
        <path d="M270 234V206H285V161H239V150" fill="none" strokeWidth="5" />
        <rect
          x="242"
          y="226"
          width="66"
          height="20"
          rx="5"
          fill="url(#steel)"
        />
        <circle
          cx="315"
          cy="159"
          r="5"
          fill={m.state === "running" ? "#49e0be" : "#8095a7"}
        />
      </g>
      {marker(bearing, 191, 130, false)}
      {marker(pump, 274, 235, true)}
    </svg>
  );
}

function Agent({ r, ask }: { r: Rule; ask: Ask }) {
  const [result, set] = useState<Result>(),
    [busy, wait] = useState(false);
  async function run(question: string) {
    wait(true);
    try {
      set(await ask(r.name, question));
    } catch (e) {
      set({ source: "Request failed", answer: String(e) });
    } finally {
      wait(false);
    }
  }
  return (
    <form
      className="lifeAgent"
      onSubmit={(e) => {
        e.preventDefault();
        run(String(new FormData(e.currentTarget).get("q")));
      }}
    >
      <div className="row">
        <strong className="flex gap-2">
          <Sparkles size={18} /> Life assistant · {r.name}
        </strong>
        <button disabled={busy} type="button" onClick={() => run("")}>
          Explain calculation
        </button>
      </div>
      <div className="flex gap-2 items-center">
        <input
          name="q"
          required
          maxLength={1500}
          defaultValue="What is driving wear and when should I inspect this component?"
        />
        <button disabled={busy} className="primary rounded-lg px-4 py-2">
          Ask
        </button>
      </div>
      <div aria-live="polite">
        {busy
          ? "Analyzing…"
          : result && (
              <>
                <small>{result.source} · snapshot at request time</small>
                <p className="whitespace-pre-wrap">{result.answer}</p>
              </>
            )}
      </div>
    </form>
  );
}
export default function LifePanel({
  m,
  edit,
  ask,
}: {
  m: Machine;
  edit?: (r: Rule) => void;
  ask: Ask;
}) {
  const [selected, pick] = useState("");
  const r = m.components.find((x) => x.name === selected) || m.components[0];
  const reading = m.metrics[r.metric];
  return (
    <>
      <div className="lifePanel">
        <div className="row">
          <strong>
            {m.machine.toUpperCase()} ·{" "}
            {m.profile === "cnc" ? "Digital twin" : "Component monitor"}
          </strong>
          <span>
            {m.state} ·{" "}
            {m.history.length
              ? new Date(
                  m.history.at(-1)!.timestamp * 1000,
                ).toLocaleTimeString()
              : "No samples"}
          </span>
        </div>
        <div className="lifeTabs">
          {m.components.map((x) => (
            <button
              key={x.name}
              aria-pressed={x === r}
              onClick={() => pick(x.name)}
            >
              {x.name} <b style={{ color: color(x) }}>{fmt(x.percent)}%</b>
            </button>
          ))}
        </div>
        <div className={m.profile === "cnc" ? "lifeGrid" : ""}>
          {m.profile === "cnc" && (
            <div>
              <Twin m={m} r={r} pick={pick} />
              <small>
                Illustrative layout · {fmt(m.metrics.spindle_rpm)} RPM ·{" "}
                {fmt(m.metrics.temperature_c)} °C
              </small>
            </div>
          )}
          <div>
            <div className="row">
              <strong>{r.name}</strong>
              {edit && (
                <button onClick={() => edit(r)}>
                  <Settings2 size={16} /> Edit rule
                </button>
              )}
            </div>
            <div className="lifeGauges">
              <Gauge
                label="Life left"
                value={r.percent}
                max={100}
                unit="%"
                tint={color(r)}
              />
              <Gauge
                label="Wear rate"
                value={r.wear_rate}
                max={Math.max(1, r.factor)}
                unit="×"
                tint="#7ec5ff"
              />
            </div>
            <small>Projected running hours at recent wear rate</small>
            <div className="lifeDigits">{fmt(r.projected_hours)} h</div>
            <small>
              {fmt(r.left)} equivalent hours left · {fmt(r.rated)} rated
            </small>
          </div>
        </div>
        <div className="lifeEvidence">
          <span>
            {r.metric.replaceAll("_", " ")} <b>{fmt(reading)}</b> /{" "}
            {r.threshold} limit
          </span>
          <span>
            {r.factor}× after {r.duration} s above limit
          </span>
          <span>
            {r.accelerated_seconds ?? 0} / {r.observed_seconds ?? 0} running
            seconds at extra wear · last hour
          </span>
        </div>
        <small>
          {r.projected_hours == null
            ? "Projection needs an online device and 60 observed running seconds with sensor data."
            : "Estimate assumes the same operating mix. Actual life depends on workload and condition."}
        </small>
      </div>
      <Agent
        key={JSON.stringify([
          r.name,
          r.rated,
          r.used,
          r.threshold,
          r.factor,
          r.metric,
          r.duration,
          r.since,
          r.warn,
        ])}
        r={r}
        ask={ask}
      />
    </>
  );
}
