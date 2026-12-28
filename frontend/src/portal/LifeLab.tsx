import { useEffect, useRef, useState } from "react";
import { Activity, Pause, Play, Printer, ArrowRight } from "lucide-react";
import { Asset, RequestApi, keyOf, num } from "./api";
import "./lab.css";

type Profile = {
  key: string;
  name: string;
  category: string;
  unit: string;
  source: string;
  notes: string;
  sensors: { key: string; label: string; unit: string; maximum?: number }[];
  components: {
    name: string;
    metric: string;
    threshold: number;
    direction: string;
    factor: number;
    rated: number;
    used: number;
  }[];
};
type Version = { profile: Profile; version: number };
type Assessment = {
  asof: number;
  observed: number;
  days: number;
  risk: string;
  value: number | null;
  anomaly: boolean;
  sales: { count: number; low: number; high: number; median: number } | null;
  parts: {
    name: string;
    left: number;
    projected: number;
    rate: number;
    exposure: number;
    remaining: number;
    at_review: number;
    best: number;
    worst: number;
    inspect: string;
    survival: {
      count: number;
      events: number;
      through: number;
      median_left: number | null;
    } | null;
  }[];
  history: { timestamp: number; metrics: Record<string, number> }[];
};
const modes = [
  ["normal", "Normal"],
  ["heavy", "High duty"],
  ["degraded", "Degraded"],
];
const idOf = (v: Version) => v.profile.key + "@" + v.version;

function Spark({ values }: { values: number[] }) {
  const low = Math.min(...values),
    span = Math.max(0.001, Math.max(...values) - low);
  const points = values
    .map((v, i) =>
      [
        (i * 150) / Math.max(1, values.length - 1),
        32 - (29 * (v - low)) / span,
      ].join(","),
    )
    .join(" ");
  return (
    <svg viewBox="0 0 150 36" preserveAspectRatio="none" aria-hidden="true">
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function ProfileEditor({
  api,
  entry,
  saved,
}: {
  api: RequestApi;
  entry: Version;
  saved: (v: Version) => void;
}) {
  const [draft, edit] = useState(
    JSON.stringify(
      {
        ...entry.profile,
        key: entry.profile.key === "haas-vf2" ? "" : entry.profile.key,
      },
      null,
      2,
    ),
  );
  const [text, write] = useState(""),
    [evidence, setEvidence] = useState<string[]>([]),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  async function submit(extract: boolean) {
    wait(true);
    fail("");
    try {
      if (extract) {
        const result = await api("intelligence/extract", { text });
        setEvidence([
          result.source + " · Verify against the manual",
          ...result.evidence,
        ]);
      } else {
        const profile = JSON.parse(draft);
        if (!profile.key)
          throw Error("Enter a unique profile key, for example mill-line-2.");
        if (
          confirm(
            "Approve " +
              profile.name +
              " as a new version of " +
              profile.key +
              "?",
          )
        )
          saved(await api("intelligence/profiles", profile));
      }
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <details className="card noPrint">
      <summary>Equipment profiles · Add or revise a profile</summary>
      <div className="labPair mt-4">
        <div>
          <h2>Review specifications</h2>
          <p>
            Paste a manual excerpt to select numeric specifications. Verify each
            line before entering values in the draft. The draft starts as a copy
            of the selected profile.
          </p>
          <textarea
            aria-label="Manual excerpt"
            maxLength={4000}
            rows={5}
            value={text}
            onChange={(e) => {
              write(e.target.value);
              setEvidence([]);
            }}
          />
          <button
            disabled={busy || text.trim().length < 10}
            onClick={() => submit(true)}
          >
            Find specification lines
          </button>
          {evidence.map((line, i) => (
            <p className="mt-2" key={i}>
              {line}
            </p>
          ))}
        </div>
        <div>
          <h2>Profile draft</h2>
          <p>
            Set a new key for a different model. Match MQTT sensor keys and
            units. Set rated and used in the same unit, such as hours or cycles.
            Use a reviewed baseline for each asset. For optional evidence, enter
            component history as <code>{'{"age": 17000, "failed": true}'}</code>{" "}
            per observation in equivalent units. Use false for still operating
            at last follow-up. Enter comparable sales as{" "}
            <code>{'{"remaining_fraction": 0.3, "price_inr": 820000}'}</code>{" "}
            per sale. Use only comparable equipment with the same wear rules and
            no personal data.
          </p>
          <textarea
            className="font-mono"
            aria-label="Profile JSON"
            rows={13}
            value={draft}
            onChange={(e) => edit(e.target.value)}
          />
          <button
            className="primary"
            disabled={busy}
            onClick={() => submit(false)}
          >
            Approve & save version
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

function Experiment({
  api,
  entry,
  assets,
}: {
  api: RequestApi;
  entry: Version;
  assets: Asset[];
}) {
  const p = entry.profile;
  const [mode, setMode] = useState("heavy"),
    [daily, setDaily] = useState(p.unit === "hours" ? 8 : 100),
    [days, setDays] = useState(180),
    [cost, setCost] = useState(0);
  const [pause, freeze] = useState<number | null>(null),
    [result, setResult] = useState<Assessment>(),
    [error, fail] = useState("");
  const [question, ask] = useState(
      "Why is the first component wearing faster?",
    ),
    [reply, answer] = useState(""),
    [busy, wait] = useState(false);
  const machine = assets.find((a) => keyOf(a) === mode);
  const req = {
    key: p.key,
    version: entry.version,
    asof: pause,
    daily,
    days,
    replacement: cost,
    scenario: machine ? "mqtt" : mode,
    factory: machine?.factory,
    machine: machine?.machine,
  };
  const query = JSON.stringify(req);
  const previousQuery = useRef("");
  useEffect(() => {
    let active = true,
      timer: number;
    if (query !== previousQuery.current) {
      previousQuery.current = query;
      setResult(undefined);
      fail("");
      answer("");
    } else if (pause && result) {
      return;
    }
    async function update() {
      try {
        const next = await api("intelligence/assess", JSON.parse(query));
        if (active) {
          setResult(next);
          fail("");
        }
      } catch (e) {
        if (active) {
          fail(String(e));
          setResult(undefined);
        }
      }
      if (active && !pause) timer = window.setTimeout(update, 5000);
    }
    update();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, api, pause]);
  const first = result?.parts[0];
  const readings = result?.history.at(-1)?.metrics;
  async function explain() {
    if (!result) return;
    freeze(result.asof);
    wait(true);
    answer("");
    try {
      const res = await api("intelligence/assess", {
        ...req,
        question,
        asof: result.asof,
      });
      setResult(res);
      answer(res.answer.source + " · " + res.answer.answer);
    } catch (e) {
      answer(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <section className="card labControls">
        <div className="row">
          <div>
            <h2>{p.name}</h2>
            <small>
              {p.category} · Version {entry.version} ·{" "}
              {machine ? "MQTT · " + mode : "Simulated · rolling 10 minutes"}
            </small>
          </div>
          <div className="labModes">
            {modes.map(([k, v]) => (
              <button
                disabled={busy}
                key={k}
                aria-pressed={mode === k}
                onClick={() => {
                  setMode(k);
                  freeze(null);
                }}
              >
                {v}
              </button>
            ))}
            <button
              disabled={busy}
              onClick={() => freeze(pause ? null : (result?.asof ?? null))}
            >
              {pause ? <Play size={14} /> : <Pause size={14} />}
              {pause ? "Resume" : "Pause"}
            </button>
          </div>
        </div>
        {assets.some((a) => a.profile === p.key) && (
          <label>
            Registered feed · uses the selected profile’s opening wear counters
            <select
              disabled={busy}
              value={machine ? mode : ""}
              onChange={(e) => {
                setMode(e.target.value || "normal");
                freeze(null);
              }}
            >
              <option value="">Simulation</option>
              {assets
                .filter((a) => a.profile === p.key)
                .map((a) => (
                  <option value={keyOf(a)} key={keyOf(a)}>
                    {keyOf(a)}
                  </option>
                ))}
            </select>
          </label>
        )}
        <div className="labFields">
          <label>
            Daily use ({p.unit})
            <input
              type="number"
              min={1}
              max={p.unit === "hours" ? 24 : undefined}
              disabled={busy}
              value={daily || ""}
              onChange={(e) => setDaily(+e.target.value)}
            />
          </label>
          <label>
            Review in days
            <input
              type="number"
              min={1}
              max={3650}
              disabled={busy}
              value={days || ""}
              onChange={(e) => setDays(+e.target.value)}
            />
          </label>
          <label>
            Illustrative cost base (₹)
            <input
              type="number"
              placeholder="Optional"
              min={0}
              disabled={busy}
              value={cost || ""}
              onChange={(e) => setCost(+e.target.value)}
            />
          </label>
        </div>
        <small>
          {p.notes}{" "}
          {p.key === "haas-vf2" ? (
            <a href={p.source} target="_blank" rel="noreferrer">
              Haas specifications ↗
            </a>
          ) : (
            p.source
          )}
        </small>
      </section>
      {error && (
        <div className="card" role="alert">
          {error}
        </div>
      )}
      {!result && !error && <p>Calculating exposure…</p>}
      {result && first && (
        <>
          <section className="labHero">
            <div>
              <div className="labKicker">
                First component limit · {first.name}
              </div>
              <div className="labNumber">
                {num(Math.round(first.projected))} <span>{p.unit}</span>
              </div>
              <p>
                About {num(Math.round(result.days))} days at {daily} {p.unit}
                /day
              </p>
              <div className="mt-3">
                {result.risk} · {first.rate.toFixed(2)}× average wear
              </div>
            </div>
            <div>
              <div className="labKicker">Remaining {p.unit} by exposure</div>
              {[
                ["No excess wear", first.best],
                ["Observed mix", first.projected],
                ["Continuous excess", first.worst],
              ].map(([label, v]) => (
                <div className="labRange" key={label}>
                  <span>{label}</span>
                  <div>
                    <i
                      style={{
                        width:
                          (100 * Number(v)) / Math.max(0.001, first.best) + "%",
                      }}
                    />
                  </div>
                  <b>{num(Math.round(Number(v)))}</b>
                </div>
              ))}
              <p>
                Scenario bounds only. A component limit does not predict machine
                failure.
              </p>
            </div>
          </section>
          <section className="card">
            <div className="row">
              <h2>Condition signals</h2>
              <small>
                {pause ? "Paused" : "Updated"} ·{" "}
                {new Date(result.asof * 1000).toLocaleTimeString()} ·{" "}
                {result.observed}s observed running
              </small>
            </div>
            <div className="labSignals">
              {p.sensors.map((s) => (
                <div key={s.key}>
                  <small>{s.label}</small>
                  <strong>
                    {num(readings?.[s.key])} {s.unit}
                  </strong>
                  <Spark
                    values={result.history
                      .map((h) => h.metrics[s.key])
                      .filter(Number.isFinite)}
                  />
                  <small>
                    {s.maximum != null
                      ? "Max " + s.maximum + " " + s.unit
                      : "Auto-scaled trend"}
                  </small>
                </div>
              ))}
            </div>
            <p>
              <b>
                {result.anomaly
                  ? "Unusual pattern"
                  : "Within reference pattern"}
              </b>{" "}
              · Isolation Forest compares the latest sample with a synthetic
              normal baseline.
            </p>
          </section>
          <section className="card overflow-auto">
            <div className="row">
              <h2>Wear and maintenance</h2>
              <small>
                At day {days} · {num(days * daily)} {p.unit} planned
              </small>
            </div>
            <table>
              <thead>
                <tr>
                  {[
                    "Component",
                    "Exposure rule",
                    "Time exposed",
                    "Wear",
                    "Projected " + p.unit,
                    "Budget at review",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.parts.map((part) => {
                  const c = p.components.find((c) => c.name === part.name)!;
                  const s = p.sensors.find((s) => s.key === c.metric)!;
                  return (
                    <tr key={part.name}>
                      <td>
                        <strong>{part.name}</strong>
                        <small>
                          {num(c.used)} / {num(c.rated)} used
                        </small>
                      </td>
                      <td>
                        {s.label}
                        <small>
                          {c.direction} {c.threshold} {s.unit} · {c.factor}×
                        </small>
                      </td>
                      <td>{num(part.exposure * 100)}%</td>
                      <td>{part.rate.toFixed(2)}×</td>
                      <td>{num(part.projected)}</td>
                      <td>
                        {num(part.at_review)} {p.unit}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="labAdvice">
              <Activity size={17} />
              <div>
                <strong>Inspect first · {first.name}</strong>
                <p>{first.inspect}</p>
              </div>
            </div>
          </section>
          <section className="card">
            <h2>Historical evidence</h2>
            {result.parts.map(
              (part) =>
                part.survival && (
                  <p key={part.name}>
                    <strong>{part.name}</strong> · {part.survival.count}{" "}
                    comparable units beyond opening wear, {part.survival.events}{" "}
                    failures. Estimated survival through day {days} is{" "}
                    {num(100 * part.survival.through)}% (Kaplan–Meier).
                    {part.survival.median_left != null &&
                      " Historical median remaining at this duty: " +
                        num(part.survival.median_left / part.rate) +
                        " " +
                        p.unit +
                        "."}
                  </p>
                ),
            )}
            {!result.parts.some((part) => part.survival) && (
              <p>
                Failure probability unavailable. No comparable lifetime records
                cover the selected horizon.
              </p>
            )}
            {result.sales ? (
              <p>
                Median resale ₹{num(result.sales.median)} · {result.sales.count}{" "}
                sales within 10 percentage points of the review condition, range
                ₹{num(result.sales.low)}–₹{num(result.sales.high)}.
              </p>
            ) : (
              <p>
                Resale estimate unavailable. At least three comparable sales
                near the projected condition are needed.
              </p>
            )}
            <small>
              Only reviewed profile inputs are used. Small samples can give
              unstable estimates.
            </small>
          </section>
          <div className="labPair">
            <section className="card">
              <h2>Buyback scenario</h2>
              <div className="text-2xl font-semibold my-2">
                {result.value == null
                  ? "Enter a cost base above"
                  : "₹" + num(Math.round(result.value))}
              </div>
              <p>
                Cost base × lowest remaining component fraction at review.
                Assumes constant duty and no replacements. This stress scenario
                excludes market prices, salvage and repair costs.
              </p>
              <small className="mt-2">
                Illustrative only · No appraisal or credit decision
              </small>
            </section>
            <section className="card">
              <h2>Ask Axon</h2>
              <small>Answers use the first component’s calculated facts.</small>
              <form
                className="noPrint"
                onSubmit={(e) => {
                  e.preventDefault();
                  explain();
                }}
              >
                <input
                  aria-label="Question"
                  maxLength={400}
                  value={question}
                  onChange={(e) => ask(e.target.value)}
                />
                <button className="primary" disabled={!question.trim() || busy}>
                  {busy ? "Reviewing…" : "Ask about this estimate"}{" "}
                  <ArrowRight size={15} />
                </button>
              </form>
              <p className="mt-3" aria-live="polite">
                {reply}
              </p>
            </section>
          </div>
          <details className="card">
            <summary>Method and limitations</summary>
            <p className="mt-3">
              Remaining budget = rated life − opening wear. Projected use =
              remaining budget ÷ [1 + exposed fraction × (multiplier − 1)]. Only
              complete running intervals up to 20 seconds count. The rolling
              sample estimates future duty. Opening counters stay fixed until
              the profile is revised.
            </p>
            <p className="mt-2">
              The anomaly model detects differences from simulated data. The
              life model uses wear rules and has no field validation or
              statistical confidence interval. Check the manual and service
              record with an engineer before acting.
            </p>
          </details>
        </>
      )}
    </>
  );
}

export default function LifeLab({
  api,
  assets,
}: {
  api: RequestApi;
  assets: Asset[];
}) {
  const [entries, set] = useState<Version[]>([]),
    [id, select] = useState(""),
    [error, fail] = useState("");
  useEffect(() => {
    api("intelligence/profiles")
      .then(set)
      .catch((e) => fail(String(e)));
  }, [api]);
  const entry = entries.find((v) => idOf(v) === id) || entries[0];
  if (!entry) return <p>{error || "Loading profiles…"}</p>;
  return (
    <div className="lifeLab">
      <div className="row mb-4">
        <select
          aria-label="Equipment profile"
          value={idOf(entry)}
          onChange={(e) => select(e.target.value)}
        >
          {entries.map((v) => (
            <option key={idOf(v)} value={idOf(v)}>
              {v.profile.name} · v{v.version}
            </option>
          ))}
        </select>
        <button className="noPrint" onClick={() => window.print()}>
          <Printer size={15} />
          Print assessment
        </button>
      </div>
      <Experiment key={idOf(entry)} api={api} entry={entry} assets={assets} />
      <ProfileEditor
        api={api}
        entry={entry}
        key={"edit" + idOf(entry)}
        saved={(v) => {
          set([v, ...entries]);
          select(idOf(v));
        }}
      />
    </div>
  );
}
