import { sensorLabel } from "./sensors";
import LifePanel from "./LifePanel";
import { useState, useEffect, useRef } from "react";
import {
  Activity,
  Boxes,
  Sparkles,
  ChevronRight,
  Radio,
  TriangleAlert,
  HeartPulse,
  ChartNoAxesCombined,
  CheckCircle2,
  ArrowUpRight,
} from "lucide-react";
import {
  AreaChart,
  Area,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from "recharts";
import { Button } from "./components/ui/button";
import {
  Data,
  Asset,
  customerOf,
  unassigned,
  machineType,
  keyOf,
} from "./portal/api";
import { TypeTabs } from "./portal/FleetGroups";
const pages = [
  "Overview",
  "Machines",
  "Alerts",
  "Maintenance",
  "Axon AI Engine",
  "",
  "Sensors",
];
export type Rule = {
  wear_rate?: number | null;
  projected_hours?: number | null;
  observed_seconds?: number;
  accelerated_seconds?: number;
  name: string;
  rated: number;
  used: number;
  metric: string;
  threshold: number;
  duration: number;
  factor: number;
  warn: number;
  since?: number;
  left?: number;
  percent?: number;
};
export type Machine = {
  machine: string;
  factory: string;
  profile: string;
  device_id: string;
  state: string;
  utilization: number;
  health: number;
  run: number;
  idle: number;
  alerts: string[];
  limits: Record<string, number>;
  metrics: Record<string, number>;
  components: Rule[];
  history: { timestamp: number; metrics: Record<string, number> }[];
  log: { ts: number; body: { note: string } }[];
};
type Fleet = { machines: Machine[]; profiles: string[]; connected: boolean };
const id = (m: Machine) => m.factory + "/" + m.machine;
const label = (s: string) => s.replaceAll("_", " ");
const clock = (n: number) =>
  new Date(n * 1000).toLocaleTimeString([], { hour12: false });
const hours = (n: number) => (n / 3600).toFixed(2) + " h";
const fields = {
  rated: "Rated hours",
  used: "Initial hours used",
  threshold: "Upper threshold",
  duration: "Sustained seconds",
  factor: "Wear multiplier",
  warn: "Warn below (%)",
};
export default function Monitoring({
  token,
  tenant,
  data,
  focus,
  openCompany,
  maintain,
}: {
  token: string;
  tenant: string;
  data: Data;
  focus?: Asset;
  openCompany: (uid: string) => void;
  maintain: (asset: Asset) => void;
}) {
  const readonly = data.role === "developer";
  const [fleet, setFleet] = useState<Fleet>({
    machines: [],
    connected: false,
    profiles: [],
  });
  const [page, go] = useState(focus ? 3 : 0),
    [customer, filter] = useState(""),
    [type, category] = useState(""),
    [selected, pick] = useState(""),
    [metric, choose] = useState("vibration_mm_s");
  const [loaded, setLoaded] = useState(false);
  const [error, fail] = useState(""),
    [draft, edit] = useState<Rule>(),
    [answer, reply] = useState(""),
    [busy, wait] = useState(false);
  async function api(path: string, body?: object) {
    const r = await fetch("/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        "X-Tenant": tenant,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (r.status === 403)
      throw Error(
        "Access denied for tenant " +
          tenant +
          ". Check VITE_TENANT and tenant membership.",
      );
    if (!r.ok)
      throw Error("API " + r.status + ": " + (await r.text()).slice(0, 240));
    return r.json();
  }
  const [modelStatus, setModelStatus] = useState("Checking Axon AI Engine…");
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const { state } = await api("engine/status");
        if (active) setModelStatus("Axon AI Engine · " + state);
      } catch {
        if (active) setModelStatus("Axon AI Engine status unavailable");
      }
    }
    check();
    const timer = setInterval(check, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token, tenant]);
  const modelBadge = <small className="my-2 font-medium">{modelStatus}</small>;
  async function refresh() {
    try {
      const path = focus
        ? `fleet?factory=${encodeURIComponent(focus.factory)}&machine=${encodeURIComponent(focus.machine)}`
        : "fleet";
      setFleet(await api(path));
      setLoaded(true);
      fail("");
    } catch (e) {
      fail(String(e));
    }
  }
  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      await refresh();
      if (active) timer = window.setTimeout(poll, 5000);
    }
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, tenant]);
  const customers = data.organisations.filter((c) => c.role === "customer");
  const scoped = data.assets.filter((a) =>
    focus ? keyOf(a) === keyOf(focus) : !customer || customerOf(a) === customer,
  );
  const assets = new Map(scoped.map((a) => [keyOf(a), a]));
  const machines = fleet.machines
    .filter((x) => assets.has(id(x)) && (!type || x.profile === type))
    .sort(
      (x, y) =>
        x.profile.localeCompare(y.profile) ||
        x.machine.localeCompare(y.machine),
    );
  const asset = (x: Machine) => assets.get(id(x))!;
  const owner = (x: Machine) =>
    customers.find((c) => c.uid === asset(x).lease.customer);
  const link = (x: Machine) =>
    owner(x) ? (
      <button
        className="companyLink"
        onClick={(e) => {
          e.stopPropagation();
          openCompany(owner(x)!.uid);
        }}
      >
        {owner(x)!.name}
      </button>
    ) : (
      <small>Unassigned</small>
    );
  const title = (x: Machine) =>
    asset(x).label === x.machine ? x.machine.toUpperCase() : asset(x).label;
  const m = machines.find((m) => id(m) === selected) || machines[0];
  const current = useRef(m);
  current.current = m;
  const alerts = machines.flatMap((x) => x.alerts.map((a) => ({ x, a })));
  const online = machines.filter((x) => x.state !== "offline");
  const average = (key: "health" | "utilization") => {
    const valid = online.filter((x) => x[key] != null);
    return valid.length
      ? Math.round(valid.reduce((n, x) => n + x[key], 0) / valid.length) + "%"
      : "—";
  };
  const keys = m
    ? Array.from(new Set([...Object.keys(m.metrics), ...Object.keys(m.limits)]))
    : [];
  const k = keys.includes(metric) ? metric : keys[0];
  function nav(n: number, x?: Machine) {
    go(n);
    if (x) pick(id(x));
    edit(undefined);

    reply("");
  }
  async function save(data: object, path = id(m) + "/change") {
    try {
      await api(path, data);
      edit(undefined);
      await refresh();
      return true;
    } catch (e) {
      alert(String(e));
      return false;
    }
  }
  const select = m && (
    <select
      aria-label="Machine"
      value={id(m)}
      onChange={(e) => {
        pick(e.target.value);
        edit(undefined);
        reply("");
      }}
    >
      {machines.map((x) => (
        <option key={id(x)} value={id(x)}>
          {title(x)} · {machineType(x.profile)} ·{" "}
          {owner(x)?.name || "Unassigned"}
        </option>
      ))}
    </select>
  );
  const panel = (
    <section className="card">
      <div className="row">
        <h2>Active alerts</h2>
        {page === 0 && <button onClick={() => nav(2)}>View all ↗</button>}
      </div>
      {!alerts.length && (
        <p className="flex gap-2 py-6">
          <CheckCircle2 /> No active alerts
        </p>
      )}
      {alerts.slice(0, page === 0 ? 4 : undefined).map(({ x, a }) => (
        <div key={id(x) + a}>
          <button className="alert" onClick={() => nav(6, x)}>
            <TriangleAlert size={19} />
            <span>
              {label(a)}
              <small>
                {title(x)} · {machineType(x.profile)}
              </small>
            </span>
            <ChevronRight size={16} />
          </button>
          <div className="ml-8 text-xs">{link(x)}</div>
        </div>
      ))}
    </section>
  );
  const chart =
    m &&
    (!keys.length ? (
      <section className="card">
        <h2>Runtime monitoring</h2>
        <p>No sensor readings configured for this machine.</p>
      </section>
    ) : (
      <section className="card min-w-0">
        <div className="row">
          <h2>Sensor trends</h2>
          {page === 0 && (
            <div className="flex flex-wrap gap-2 items-center">
              {select}
              {link(m)}
            </div>
          )}
        </div>
        <div className="sensorReadings" aria-label="Sensor readings">
          {keys.map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={key === k}
              title={key}
              onClick={() => choose(key)}
            >
              <small>{sensorLabel(key)}</small>
              <strong>{m.metrics[key] ?? "—"}</strong>
            </button>
          ))}
        </div>
        <div className="row my-4">
          <strong className="text-2xl">{m.metrics[k] ?? "—"}</strong>
          <select
            aria-label="Trend sensor"
            value={k}
            onChange={(e) => choose(e.target.value)}
          >
            {keys.map((x) => (
              <option key={x} value={x}>
                {sensorLabel(x)}
              </option>
            ))}
          </select>
        </div>
        <ResponsiveContainer width="100%" height={208}>
          <AreaChart
            data={m.history.map((s) => ({
              time: clock(s.timestamp),
              value: s.metrics[k],
            }))}
            margin={{ top: 8, right: 12 }}
          >
            <defs>
              <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#12b89a" stopOpacity=".35" />
                <stop offset="100%" stopColor="#12b89a" stopOpacity=".01" />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="4 4" />
            <XAxis dataKey="time" minTickGap={35} />
            <YAxis width={36} domain={["auto", "auto"]} />
            <Tooltip />
            <ReferenceLine
              y={m.limits[k]}
              ifOverflow="extendDomain"
              stroke="#f59e0b"
              strokeDasharray="5 4"
            />
            <Area
              dataKey="value"
              name={sensorLabel(k || "")}
              stroke="#059c86"
              strokeWidth={2.2}
              fill="url(#fill)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
        <small>Latest 120 samples · dashed line indicates alert limit</small>
      </section>
    ));
  return (
    <div className="monitor">
      <div className="row mb-4">
        <div className="tabs">
          {(focus ? [3, 6, 4] : [0, 1, 2, 4]).map((n) => (
            <button
              key={n}
              className={page === n ? "chosen" : ""}
              onClick={() => nav(n)}
            >
              {pages[n]}
              {n === 2 ? " (" + alerts.length + ")" : ""}
            </button>
          ))}
        </div>
        <small className="flex gap-2">
          <Radio size={16} />
          {error
            ? "Dashboard API error"
            : !loaded
              ? "Checking MQTT…"
              : fleet.connected
                ? "MQTT connected"
                : "MQTT disconnected"}
        </small>
      </div>
      {!focus && (
        <section className="card">
          <div className="row">
            <select
              aria-label="Customer"
              value={customer}
              onChange={(e) => {
                filter(e.target.value);
                category("");
                pick("");
                nav(page === 6 ? 1 : page);
              }}
            >
              <option value="">All customers</option>
              {customers.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {c.name}
                </option>
              ))}
              <option value={unassigned}>Unassigned equipment</option>
            </select>
            {customer && customer !== unassigned && (
              <button onClick={() => openCompany(customer)}>
                View customer assets ↗
              </button>
            )}
          </div>
          <TypeTabs
            assets={scoped}
            selected={type}
            set={(t) => {
              category(t);
              pick("");
              nav(page === 6 ? 1 : page);
            }}
          />
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      {page === 0 && (
        <>
          <div className="stats">
            {[Boxes, Activity, ChartNoAxesCombined, HeartPulse].map(
              (Icon, i) => (
                <section className="card" key={i}>
                  <Icon />
                  <small>
                    {
                      [
                        "Total machines",
                        "Running",
                        "Utilization",
                        "Avg. health",
                      ][i]
                    }
                  </small>
                  <h1>
                    {
                      [
                        machines.length,
                        machines.filter((x) => x.state === "running").length,
                        average("utilization"),
                        average("health"),
                      ][i]
                    }
                  </h1>
                </section>
              ),
            )}
          </div>
          <div className="split">
            {chart}
            {panel}
          </div>
        </>
      )}
      {page === 2 && panel}
      {[0, 1].includes(page) && (
        <section className="card overflow-auto">
          <div className="row">
            <h2>Equipment Insights</h2>
            <small>{online.length} online</small>
          </div>
          <table>
            <thead>
              <tr>
                {[
                  "Machine",
                  "Customer",
                  "Status",
                  "Health",
                  "Runtime",
                  "Idle",
                  "Utilization",
                  "Device",
                  "",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {machines.map((x) => (
                <tr key={id(x)} onClick={() => nav(6, x)}>
                  <td>
                    <button>{title(x)}</button>
                    <small>{machineType(x.profile)}</small>
                  </td>
                  <td>{link(x)}</td>
                  <td>
                    <span className={"pill " + x.state}>{x.state}</span>
                  </td>
                  <td>
                    {x.health ?? "—"}
                    <progress max="100" value={x.health || 0} />
                  </td>
                  <td>{hours(x.run)}</td>
                  <td>{hours(x.idle)}</td>
                  <td>{x.utilization}%</td>
                  <td>{x.device_id}</td>
                  <td>
                    <ArrowUpRight size={16} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {!m && loaded && <p>No equipment matches this selection.</p>}
      {m && !focus && [4, 6].includes(page) && (
        <div className="row mb-4">
          {select}
          {link(m)}
          <Button className="primary" onClick={() => maintain(asset(m))}>
            Open maintenance
          </Button>
        </div>
      )}
      {m && page === 6 && (
        <>
          {chart}
          <form
            className="card"
            key={id(m)}
            onSubmit={(e) => {
              e.preventDefault();
              save({
                kind: "limits",
                values: Object.fromEntries(
                  Array.from(new FormData(e.currentTarget))
                    .filter(([, value]) => value !== "")
                    .map(([name, value]) => [name, Number(value)]),
                ),
              });
            }}
          >
            <h2>Upper alert limits</h2>
            <div className="stats">
              {keys.map((x) => (
                <label key={x}>
                  {sensorLabel(x)} · {m.metrics[x]}
                  <input
                    type="number"
                    placeholder="No custom limit"
                    step="any"
                    name={x}
                    disabled={readonly}
                    defaultValue={m.limits[x]}
                  />
                </label>
              ))}
            </div>
            {!readonly && <Button className="primary">Save limits</Button>}
          </form>
        </>
      )}
      {m && [3, 6].includes(page) && (
        <>
          <section className="card">
            <div className="row">
              <h2>Remaining useful life</h2>
              {!readonly && (
                <button
                  onClick={() =>
                    edit({
                      name: "",
                      rated: 10000,
                      used: 0,
                      metric: k || "runtime",
                      threshold: m.limits[k] || 1,
                      duration: 60,
                      factor: 1.5,
                      warn: 20,
                    })
                  }
                >
                  + Component
                </button>
              )}
            </div>
            <small>
              Estimated from running hours and configured wear rules
            </small>
            {modelBadge}
            {!!m.components.length && (
              <LifePanel
                key={id(m)}
                m={m}
                edit={readonly ? undefined : edit}
                ask={(component, question) =>
                  api(id(m) + "/life", { component, question })
                }
              />
            )}
          </section>
          <form
            className="card"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              if (
                await save({
                  kind: "service",
                  note: new FormData(form).get("note"),
                })
              )
                form.reset();
            }}
          >
            <h2>Maintenance history</h2>
            {!readonly && (
              <>
                <input
                  name="note"
                  placeholder="Record service or inspection"
                  required
                />
                <Button>Log service</Button>
              </>
            )}
            {m.log.map((l) => (
              <p key={l.ts + l.body.note}>
                {new Date(l.ts * 1000).toLocaleString()} · {l.body.note}
              </p>
            ))}
          </form>
        </>
      )}
      {m && page === 4 && (
        <form
          key={id(m)}
          className="card"
          onSubmit={async (e) => {
            e.preventDefault();
            wait(true);
            try {
              const result = await api(id(m) + "/ask", {
                question: new FormData(e.currentTarget).get("q"),
              });
              if (current.current && id(current.current) === id(m)) {
                reply(
                  result.answer || "Review the proposed rule before saving.",
                );
                edit(result.proposal);
              }
            } catch (e) {
              reply(String(e));
            } finally {
              wait(false);
            }
          }}
        >
          <h2>Machine health report</h2>
          {modelBadge}
          <textarea
            name="q"
            defaultValue="Generate a health report, explain anomalies and estimate remaining component life."
          />
          <Button className="primary" disabled={busy}>
            {busy ? "Analyzing…" : "Ask Axon AI Engine"}
          </Button>
          {answer && (
            <div className="my-4 space-y-2 break-words leading-relaxed" aria-live="polite">
              {answer.split(/\r?\n/).map((raw, i) => {
                const line = raw.replace(/^#+\s*/, "").replace(/\*\*|__|`/g, "").trim();
                if (!line) return null;
                if (["Summary", "Alerts", "Estimated component life", "Recommended checks", "Sensor readings", "Last recorded readings"].includes(line) ||
                    /^#{1,6} |^\*\*[^*]+\*\*:?$/.test(raw.trim()))
                  return <h3 key={i} className="border-t pt-3 font-semibold">{line}</h3>;
                if (/^[-*] /.test(line))
                  return <p key={i} className="rounded-lg bg-slate-50 p-3">{line.slice(2)}</p>;
                return <p key={i}>{line}</p>;
              })}
            </div>
          )}
        </form>
      )}
      {!readonly && draft && m && (
        <dialog open>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save({ kind: "rule", rule: draft });
            }}
          >
            <h2>Review wear rule · {m.machine}</h2>
            <label>
              Component
              <input
                required
                value={draft.name}
                onChange={(e) => edit({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              Sensor
              <select
                value={draft.metric}
                onChange={(e) => edit({ ...draft, metric: e.target.value })}
              >
                {!keys.length && <option value="runtime">Runtime only</option>}
                {keys.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              {Object.entries(fields).map(([x, title]) => (
                <label key={x}>
                  {title}
                  <input
                    type="number"
                    step="any"
                    required
                    value={draft[x as keyof Rule]}
                    onChange={(e) =>
                      edit({ ...draft, [x]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
            </div>
            <p>
              Applies to all samples since{" "}
              {draft.since
                ? new Date(draft.since * 1000).toLocaleString()
                : "registration"}
              . Hours above the threshold accrue extra wear after the sustained
              period.
            </p>
            <button
              type="button"
              onClick={() =>
                edit({
                  ...draft,
                  used: 0,
                  since: Math.floor(Date.now() / 1000),
                })
              }
            >
              Reset for replacement
            </button>
            <div className="row mt-4">
              <Button type="button" onClick={() => edit(undefined)}>
                Cancel
              </Button>
              <Button className="primary">Apply rule</Button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
