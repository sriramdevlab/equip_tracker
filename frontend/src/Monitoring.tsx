import LifePanel from "./LifePanel";
import { useState, useEffect, useRef } from "react";
import {
  Activity,
  Factory,
  LayoutDashboard,
  Boxes,
  Bell,
  Wrench,
  Sparkles,
  Plus,
  ChevronRight,
  Radio,
  TriangleAlert,
  HeartPulse,
  ChartNoAxesCombined,
  Settings2,
  Menu,
  CheckCircle2,
  ArrowUpRight,
  Cpu,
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
const pages = [
  "Overview",
  "Machines",
  "Alerts",
  "Maintenance",
  "AI assistant",
  "Devices",
];
const icons = [LayoutDashboard, Boxes, Bell, Wrench, Sparkles, Cpu];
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
  logout,
  back,
}: {
  token: string;
  tenant: string;
  logout?: () => void;
  back?: () => void;
}) {
  const [fleet, setFleet] = useState<Fleet>({
    machines: [],
    connected: false,
    profiles: [],
  });
  const [page, go] = useState(0),
    [factory, filter] = useState(""),
    [selected, pick] = useState(""),
    [metric, choose] = useState("vibration_mm_s");
  const [loaded, setLoaded] = useState(false);
  const [error, fail] = useState(""),
    [open, menu] = useState(false),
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
  const [modelStatus, setModelStatus] = useState("Checking Ollama…");
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const { model, state } = await api("ollama");
        if (active) setModelStatus("Ollama · " + model + " · " + state);
      } catch {
        if (active) setModelStatus("Ollama status unavailable");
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
      setFleet(await api("fleet"));
      setLoaded(true);
      fail("");
    } catch (e) {
      fail(String(e));
    }
  }
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [token, tenant]);
  const machines = fleet.machines.filter(
    (m) => !factory || m.factory === factory,
  );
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
    menu(false);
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
          {x.machine.toUpperCase()} · {x.factory}
        </option>
      ))}
    </select>
  );
  const panel = (
    <section className="card">
      <div className="row">
        <h2>Active alerts</h2>
        <button onClick={() => nav(2)}>View all ↗</button>
      </div>
      {!alerts.length && (
        <p className="flex gap-2 py-6">
          <CheckCircle2 /> No active alerts
        </p>
      )}
      {alerts.slice(0, page === 0 ? 4 : undefined).map(({ x, a }) => (
        <button className="alert" key={id(x) + a} onClick={() => nav(6, x)}>
          <TriangleAlert size={19} />
          <span>
            {label(a)}
            <small>
              {x.machine.toUpperCase()} · {x.factory}
            </small>
          </span>
          <ChevronRight size={16} />
        </button>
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
          {page === 0 && select}
        </div>
        <div className="row my-4">
          <strong className="text-2xl">{m.metrics[k] ?? "—"}</strong>
          <select value={k} onChange={(e) => choose(e.target.value)}>
            {keys.map((x) => (
              <option key={x} value={x}>
                {label(x)}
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
              name={label(k || "")}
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
    <div className="shell">
      <aside className={open ? "show" : ""}>
        <div className="brand">
          <Activity /> Axon
        </div>
        {back && <button onClick={back}>← Portfolio</button>}
        <small>WORKSPACE</small>
        {pages.map((p, i) => {
          const Icon = icons[i];
          return (
            <button
              key={p}
              className={page === i ? "active" : ""}
              onClick={() => nav(i)}
            >
              <Icon size={18} />
              {p}
              {i === 2 && !!alerts.length && <b>{alerts.length}</b>}
            </button>
          );
        })}
        <footer>
          <Factory size={18} /> {tenant === "demo" && !token ? "AXON" : tenant}{" "}
          {logout && <button onClick={logout}>Sign out</button>}
        </footer>
      </aside>
      <main>
        <header>
          <button className="md:hidden" onClick={() => menu(!open)}>
            <Menu />
          </button>
          Monitoring <ChevronRight size={14} />
          {pages[page] || "Machine details"}
          <div className="grow" />
          <Radio size={17} />
          {error
            ? "Dashboard API error"
            : !loaded
              ? "Checking MQTT…"
              : fleet.connected
                ? "MQTT connected"
                : "MQTT disconnected"}
          <button onClick={() => nav(2)}>
            <Bell size={18} />
          </button>
        </header>
        <article>
          <div className="row mb-6">
            <div>
              <h1>
                {page === 0
                  ? "Fleet overview"
                  : pages[page] || m?.machine.toUpperCase()}
              </h1>
              <small>
                {page === 0
                  ? "Live production and equipment health"
                  : m?.factory}
              </small>
            </div>
            <div className="flex gap-2 flex-wrap">
              <select
                value={factory}
                onChange={(e) => {
                  filter(e.target.value);
                  edit(undefined);
                  reply("");
                }}
              >
                <option value="">All factories</option>
                {Array.from(new Set(fleet.machines.map((x) => x.factory))).map(
                  (f) => (
                    <option key={f}>{f}</option>
                  ),
                )}
              </select>
              <Button className="primary" onClick={() => nav(5)}>
                <Plus size={16} />
                Device
              </Button>
            </div>
          </div>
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
                            machines.filter((x) => x.state === "running")
                              .length,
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
          {[0, 1, 5].includes(page) && (
            <section className="card overflow-auto">
              <div className="row">
                <h2>Machine fleet</h2>
                <small>{online.length} online</small>
              </div>
              <table>
                <thead>
                  <tr>
                    {[
                      "Machine",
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
                        <button>{x.machine.toUpperCase()}</button>
                        <small>{x.factory}</small>
                      </td>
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
          {page === 5 && (
            <form
              className="card"
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await save(
                    Object.fromEntries(new FormData(e.currentTarget)),
                    "devices",
                  )
                ) {
                  filter("");
                  nav(1);
                }
              }}
            >
              <h2>Register device</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {["factory", "machine", "device_id"].map((x) => (
                  <label key={x}>
                    {label(x)}
                    <input name={x} required pattern="[a-zA-Z0-9_\-]+" />
                  </label>
                ))}
                <label>
                  Profile
                  <select name="profile">
                    {fleet.profiles.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              </div>
              <Button className="primary">Register</Button>
            </form>
          )}
          {!m && page !== 5 && <p>Register a device to begin monitoring.</p>}
          {m && [3, 4, 6].includes(page) && (
            <div className="row mb-4">
              {select}
              <Button
                className="primary"
                onClick={() => nav(page === 4 ? 3 : 4, m)}
              >
                <Sparkles size={16} />
                {page === 4 ? "Maintenance" : "Ask AI"}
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
                      Array.from(new FormData(e.currentTarget), ([a, b]) => [
                        a,
                        Number(b),
                      ]),
                    ),
                  });
                }}
              >
                <h2>Upper alert limits</h2>
                <div className="stats">
                  {keys.map((x) => (
                    <label key={x}>
                      {label(x)} · {m.metrics[x]}
                      <input
                        type="number"
                        required
                        step="any"
                        name={x}
                        defaultValue={m.limits[x]}
                      />
                    </label>
                  ))}
                </div>
                <Button className="primary">Save limits</Button>
              </form>
            </>
          )}
          {m && [3, 6].includes(page) && (
            <>
              <section className="card">
                <div className="row">
                  <h2>Remaining useful life</h2>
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
                </div>
                <small>
                  Estimated from running hours and configured wear rules
                </small>
                {modelBadge}
                {!!m.components.length && (
                  <LifePanel
                    key={id(m)}
                    m={m}
                    edit={edit}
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
                <input
                  name="note"
                  placeholder="Record service or inspection"
                  required
                />
                <Button>Log service</Button>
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
                      result.answer ||
                        "Review the proposed rule before saving.",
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
                {busy ? "Analyzing…" : "Ask assistant"}
              </Button>
              <p className="whitespace-pre-wrap my-4">{answer}</p>
            </form>
          )}
          {draft && m && (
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
                    {!keys.length && (
                      <option value="runtime">Runtime only</option>
                    )}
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
                  . Hours above the threshold accrue extra wear after the
                  sustained period.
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
        </article>
      </main>
    </div>
  );
}
