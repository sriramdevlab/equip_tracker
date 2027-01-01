import { sensorLabel } from "../sensors";
import { useEffect, useState, useRef } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts";
import {
  Activity,
  PauseCircle,
  Square,
  Boxes,
  CloudOff,
  TriangleAlert,
} from "lucide-react";
import {
  Data,
  Asset,
  customerOf,
  unassigned,
  keyOf,
  machineType,
  num,
  RequestApi,
} from "./api";
import { CustomerSummary, TypeTabs } from "./FleetGroups";
import type { Save } from "./Companies";

const states = ["running", "idle", "stopped", "fault", "offline"];
const palette = ["#079882", "#e4a237", "#52689d", "#dc6258", "#98a7b7"];
const symbols = [Boxes, Activity, PauseCircle, Square, TriangleAlert, CloudOff];
const stateName = (s: string) => s[0].toUpperCase() + s.slice(1);
const hours = (s: number) => num(s / 3600, " h");
const utilization = (run: number, idle: number) =>
  run + idle ? num((100 * run) / (run + idle), "%") : "—";
const currentMonth = () =>
  new Date(Date.now() + 19800000).toISOString().slice(0, 7);
function elapsed(ts?: number) {
  if (!ts) return "Never";
  const h = Math.max(0, (Date.now() / 1000 - ts) / 3600);
  return h < 1 ? "< 1 hour" : h <= 24 ? num(h, " hours") : num(h / 24, " days");
}
type Props = {
  data: Data;
  page: number;
  api: RequestApi;
  save: Save;
  detail: (a: Asset) => void;
  open: (id: string) => void;
  add: () => void;
};
export function FleetViews({
  data,
  page,
  api,
  save,
  detail,
  open,
  add,
}: Props) {
  const [customer, filter] = useState(""),
    [type, select] = useState(""),
    [query, search] = useState("");
  const staff = ["admin", "developer"].includes(data.role);
  const companies = data.organisations.filter((c) => c.role === "customer");
  const company = (a: Asset) => companies.find((c) => c.uid === customerOf(a));
  const base = data.assets.filter(
    (a) =>
      (!customer || customerOf(a) === customer) &&
      [
        a.machine,
        a.label,
        a.serial,
        a.make,
        a.model,
        a.profile,
        company(a)?.name,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const assets = base
    .filter((a) => !type || a.profile === type)
    .sort((a, b) => a.machine.localeCompare(b.machine));
  const manage = page === 10 && data.role === "admin";
  const customerLink = (a: Asset) => data.role === "dealer" ? company(a)?.name :
    company(a) ? (
      <button className="companyLink" onClick={() => open(customerOf(a))}>
        {company(a)?.name}
      </button>
    ) : staff ? (
      "Unassigned"
    ) : data.role === "customer" ? (
      data.organisation?.name
    ) : (
      "—"
    );
  return (
    <>
      <section className="card filters">
        <div className="row">
          {(staff || data.role==="dealer") && (
            <label>
              Customer
              <select
                aria-label="Customer"
                value={customer}
                onChange={(e) => {
                  filter(e.target.value);
                  select("");
                }}
              >
                <option value="">All customers</option>
                {companies.map((c) => (
                  <option key={c.uid} value={c.uid}>
                    {c.name}
                  </option>
                ))}
                <option value={unassigned}>Unassigned equipment</option>
              </select>
            </label>
          )}
          {page !== 0 && (
            <label className="grow">
              Find equipment
              <input
                placeholder="Equipment ID, serial, make or model"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  select("");
                }}
              />
            </label>
          )}
          {manage && (
            <button className="primary" onClick={add}>
              + Add equipment
            </button>
          )}
          {staff && customer && customer !== unassigned && (
            <button onClick={() => open(customer)}>
              View customer assets ↗
            </button>
          )}
        </div>
        <TypeTabs assets={base} selected={type} set={select} />
      </section>
      {page === 0 && <Dashboard assets={assets} demo={data.role === "demo"} />}
      {page === 0 && staff && !customer && (
        <CustomerSummary customers={companies} assets={assets} open={open} />
      )}
      {page === 10 && (
        <section className="card overflow-auto">
          <h2>{assets.length} equipment records</h2>
          <table>
            <thead>
              <tr>
                {[
                  "Equipment ID",
                  ...(data.role === "demo" ? [] : ["Customer name"]),
                  "Serial number",
                  "Make",
                  "Model",
                  "Equipment type",
                  "Last connected",
                  manage ? "Actions" : "Summary",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {assets.map((a) => (
                <tr key={keyOf(a)}>
                  <td>
                    <button onClick={() => detail(a)}>{a.machine}</button>
                    <small>{a.label !== a.machine && a.label}</small>
                  </td>
                  {data.role !== "demo" && <td>{customerLink(a)}</td>}
                  <td>{a.serial || "—"}</td>
                  <td>{a.make || "—"}</td>
                  <td>{a.model || "—"}</td>
                  <td>{machineType(a.profile)}</td>
                  <td
                    title={
                      a.last_seen
                        ? new Date(a.last_seen * 1000).toLocaleString()
                        : ""
                    }
                  >
                    {a.last_seen ? elapsed(a.last_seen) + " ago" : "Never"}
                    <small>{stateName(a.state)}</small>
                  </td>
                  <td>
                    <div className="flex gap-4">
                      <button onClick={() => detail(a)}>
                        {manage ? "Assign / edit" : "View summary →"}
                      </button>
                      {manage && (
                        <button
                          className="due"
                          onClick={() => {
                            if (
                              confirm(
                                "Archive " +
                                  a.machine +
                                  "? This releases the customer and financier, stops recording telemetry and preserves history.",
                              )
                            )
                              save("archive/" + keyOf(a), {
                                archived: true,
                                revision: a.lease.revision || "",
                              });
                          }}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!assets.length && <p>No equipment matches these filters.</p>}
        </section>
      )}
      {manage && !!data.archived.length && (
        <section className="card">
          <h2>Archived equipment</h2>
          {data.archived.map((x) => (
            <div className="entry row" key={x.factory + "/" + x.machine}>
              {x.machine} · {machineType(x.profile)}
              <button
                onClick={() =>
                  save("archive/" + x.factory + "/" + x.machine, {
                    archived: false,
                    revision: x.revision,
                  })
                }
              >
                Restore as unassigned
              </button>
            </div>
          ))}
        </section>
      )}
      {page === 11 && <EquipmentReport assets={assets} detail={detail} />}
      {page === 12 && (
        <Monthly
          assets={assets}
          api={api}
          scope={JSON.stringify([
            data.role,
            data.assets
              .map((a) => [keyOf(a), a.start, a.lease?.customer, a.lease?.revision])
              .sort(),
          ])}
        />
      )}
    </>
  );
}
function Dashboard({ assets, demo }: { assets: Asset[]; demo: boolean }) {
  const counts = states.map((s, i) => ({
    state: stateName(s),
    value: assets.filter((a) => a.state === s).length,
    fill: palette[i],
  }));
  const [query, search] = useState("");
  const [offset, move] = useState(0);
  const groups = new Map<
    string,
    { name: string; total: number; values: number[] }
  >();
  for (const a of assets) {
    const row = groups.get(a.profile) ?? {
      name: machineType(a.profile),
      total: 0,
      values: states.map(() => 0),
    };
    row.total++;
    const index = states.indexOf(a.state);
    if (index >= 0) row.values[index]++;
    groups.set(a.profile, row);
  }
  const types = Array.from(groups.values()).sort(
    (a, b) => b.total - a.total || a.name.localeCompare(b.name),
  );
  const filtered = types.filter((t) =>
    t.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((filtered.length - 1) / 6) * 6),
  );
  const due = new Date();
  due.setDate(due.getDate() + 30);
  const end = due.toISOString().slice(0, 10);
  const now = new Date().toISOString().slice(0, 10);
  const run = assets.reduce((n, a) => n + a.run, 0),
    idle = assets.reduce((n, a) => n + a.idle, 0);
  return (
    <>
      <div className="fleetStats">
        {[
          { state: "Total devices", value: assets.length, fill: "#31475e" },
          ...counts,
        ].map((c, i) => {
          const Icon = symbols[i];
          return (
            <section className="card" key={c.state}>
              <Icon size={20} color={c.fill} />
              <small>{c.state}</small>
              <strong>{c.value}</strong>
            </section>
          );
        })}
      </div>
      {!assets.length ? (
        <p>No devices in this selection.</p>
      ) : (
        <div className="fleetCharts">
          <section className="card">
            <h2>Live device status</h2>
            <div className="relative">
              <ResponsiveContainer width="100%" height={225}>
                <PieChart>
                  <Pie
                    data={counts.filter((c) => c.value)}
                    dataKey="value"
                    nameKey="state"
                    innerRadius={70}
                    outerRadius={92}
                    paddingAngle={2}
                    isAnimationActive={false}
                  />
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
              <div className="ringLabel">
                <strong>
                  {num((100 * counts[0].value) / assets.length, "%")}
                </strong>
                <small>Running</small>
              </div>
            </div>
            <div className="legend">
              {counts.map((c) => (
                <span key={c.state}>
                  <i style={{ background: c.fill }} />
                  {c.state} · {c.value}
                </span>
              ))}
            </div>
          </section>
          <section className="card">
            <div className="row">
              <h2>Devices by equipment type</h2>
              <small>{types.length} types</small>
            </div>
            {(types.length > 6 || query) && (
              <input
                type="search"
                aria-label="Search equipment types"
                placeholder="Search types"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  move(0);
                }}
              />
            )}
            <div className="typeBars">
              {!filtered.length && <p>No matching types.</p>}
              {filtered.slice(start, start + 6).map((t, i) => {
                const detail = states
                  .map((s, j) => stateName(s) + ": " + t.values[j])
                  .join(" · ");
                return (
                  <div
                    key={start + i}
                    className="typeBar"
                    title={t.name + " · " + detail}
                    aria-label={t.name + " · " + detail}
                    role="img"
                  >
                    <span>{t.name}</span>
                    <div
                      style={{ width: (100 * t.total) / types[0].total + "%" }}
                    >
                      {t.values.map((v, j) => (
                        <i
                          key={j}
                          style={{
                            width: (100 * v) / t.total + "%",
                            background: palette[j],
                          }}
                        />
                      ))}
                    </div>
                    <b>{t.total}</b>
                  </div>
                );
              })}
            </div>
            {filtered.length > 6 && (
              <div className="row">
                <button disabled={!start} onClick={() => move(start - 6)}>
                  Previous
                </button>
                <small>
                  {start + 1}–{Math.min(filtered.length, start + 6)} of{" "}
                  {filtered.length}
                </small>
                <button
                  disabled={start + 6 >= filtered.length}
                  onClick={() => move(start + 6)}
                >
                  Next
                </button>
              </div>
            )}
          </section>
        </div>
      )}
      {assets.length > 0 && (
        <section className="card">
          <h2>Equipment Insights</h2>
          <div className="fleetInsights">
            {[
              [
                "Utilization",
                utilization(run, idle),
                hours(run) + " working · " + hours(idle) + " idle",
              ],
              [
                "Online",
                num(
                  (100 * (assets.length - counts[4].value)) / assets.length,
                  "%",
                ),
                "Reported in the last 20 seconds",
              ],
              [
                "Needs attention",
                counts[3].value + counts[4].value,
                "Fault or offline",
              ],
              demo ? ["Equipment types", types.length, "In this selection"] : [
                "Buybacks due",
                assets.filter((a) => a.due && a.due >= now && a.due <= end)
                  .length,
                "Next 30 days · " +
                  assets.filter((a) => a.due && a.due < now).length +
                  " overdue",
              ],
            ].map(([title, value, note]) => (
              <div key={title}>
                <small>{title}</small>
                <strong>{value}</strong>
                <small>{note}</small>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
function EquipmentReport({
  assets,
  detail,
}: {
  assets: Asset[];
  detail: (a: Asset) => void;
}) {
  if (!assets.length) return <p>No equipment matches these filters.</p>;
  return (
    <>
      {Array.from(new Set(assets.map((a) => a.profile))).map((profile) => {
        const group = assets.filter((a) => a.profile === profile);
        const keys = Array.from(
          new Set(
            group.flatMap((a) => [
              ...Object.keys(a.metrics || {}),
              ...Object.keys(a.limits || {}),
              ...Object.keys(a.config?.sensors || {}),
            ]),
          ),
        );
        return (
          <section className="card overflow-auto" key={profile}>
            <h2>
              {machineType(profile)} · {group.length}
            </h2>
            <table>
              <thead>
                <tr>
                  {[
                    "Equipment ID",
                    "Serial number",
                    "Working hours",
                    "Idle hours",
                    "Utilization",
                    ...keys.map(sensorLabel),
                  ].map((x, i) => (
                    <th key={i}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {group.map((a) => (
                  <tr key={keyOf(a)}>
                    <td>
                      <button onClick={() => detail(a)}>{a.machine}</button>
                    </td>
                    <td>{a.serial || "—"}</td>
                    <td>{hours(a.run)}</td>
                    <td>{hours(a.idle)}</td>
                    <td>{utilization(a.run, a.idle)}</td>
                    {keys.map((k) => (
                      <td key={k}>{num(a.metrics?.[k])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              Recorded hours exclude the opening meter. Sensor values show the
              last available snapshot.
            </p>
          </section>
        );
      })}
    </>
  );
}
type Times = { running: number; idle: number; stopped: number; fault: number };
type Month = Record<string, Times & { days: Record<string, Times> }>;
function total(rows: Times[]) {
  const sums = { running: 0, idle: 0, stopped: 0, fault: 0 };
  for (const r of rows)
    for (const k of Object.keys(sums) as (keyof Times)[]) sums[k] += r[k];
  return sums;
}
type Report = { data: Month; updated: number };

function Monthly({
  assets,
  api,
  scope,
}: {
  assets: Asset[];
  api: RequestApi;
  scope: string;
}) {
  const [month, set] = useState(currentMonth),
    [refresh, reload] = useState(0),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  // Session-local cache. One request per month even if the user leaves
  // while the server is still calculating the report.
  const reports = useRef(new Map<string, Report>());
  const pending = useRef(new Map<string, Promise<Report>>());
  const [shown, show] = useState<{ key: string; report: Report }>();
  const key = scope + ":" + month;
  const report = shown?.key === key ? shown.report : undefined;
  const result = report?.data;
  useEffect(() => {
    fail("");
    wait(false);
    if (!month) return;
    let active = true;
    let timer: number;
    const cache = reports.current;
    const requests = pending.current;

    function schedule(delay: number) {
      if (month === currentMonth()) timer = window.setTimeout(load, delay);
    }
    async function load() {
      wait(true);
      try {
        let request = requests.get(key);
        if (!request) {
          request = api("reports/monthly?month=" + month)
            .then((data: Month) => {
              const next = { data, updated: Date.now() };
              cache.delete(key);
              cache.set(key, next);
              if (cache.size > 12) cache.delete(cache.keys().next().value);
              return next;
            })
            .finally(() => requests.delete(key));
          requests.set(key, request);
        }
        const next = await request;
        if (active) {
          show({ key, report: next });
          fail("");
        }
      } catch (e) {
        if (active) fail(String(e));
      } finally {
        if (active) {
          wait(false);
          schedule(60000);
        }
      }
    }
    const cached = cache.get(key);
    if (cached) show({ key, report: cached });
    const age = cached ? Date.now() - cached.updated : Infinity;
    const ttl = month === currentMonth() ? 60000 : 15 * 60000;
    if (age >= ttl || requests.has(key)) load();
    else schedule(ttl - age);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [month, key, api, refresh]);
  const rows = assets.flatMap((a) =>
    result?.[keyOf(a)]
      ? [{ ...result[keyOf(a)], machine: a.machine, id: keyOf(a) }]
      : [],
  );
  const sums = total(rows);
  const [year, mo] = month.split("-").map(Number);
  const [yearText, editYear] = useState(() => month.slice(0, 4));
  function selectPeriod(y: number, m: number) {
    const yyyy = String(y).padStart(4, "0");
    editYear(yyyy);
    set(yyyy + "-" + String(m).padStart(2, "0"));
  }
  const days = Array.from(
    { length: month ? new Date(year, mo, 0).getDate() : 0 },
    (_, i) => {
      const t = total(rows.map((r) => r.days[i + 1]).filter(Boolean));
      return {
        day: i + 1,
        Working: t.running / 3600,
        Idle: t.idle / 3600,
        Stopped: t.stopped / 3600,
        Fault: t.fault / 3600,
      };
    },
  );
  return (
    <section className="card overflow-auto">
      <div className="row">
        <h2>Monthly utilization · {month}</h2>
        <div className="reportTools">
          {report && (
            <small>
              Updated {new Date(report.updated).toLocaleTimeString()}
            </small>
          )}
          <button aria-label="Previous month" disabled={year === 1 && mo === 1}
            onClick={() => selectPeriod(mo === 1 ? year - 1 : year, mo === 1 ? 12 : mo - 1)}>‹</button>
          <select aria-label="Report month" value={mo}
            onChange={(e) => selectPeriod(year, Number(e.target.value))}>
            {["January", "February", "March", "April", "May", "June", "July",
              "August", "September", "October", "November", "December"].map((label, i) =>
              <option key={label} value={i+1}>{label}</option>)}
          </select>
          <input aria-label="Report year" inputMode="numeric" maxLength={4} size={4}
            value={yearText} onFocus={(e) => e.target.select()}
            onBlur={() => editYear(month.slice(0, 4))}
            onChange={(e) => {
              const value = e.target.value;
              if (!/^\d{0,4}$/.test(value)) return;
              editYear(value);
              if (value.length === 4 && Number(value)) selectPeriod(Number(value), mo);
            }} />
          <button aria-label="Next month" disabled={year === 9999 && mo === 12}
            onClick={() => selectPeriod(mo === 12 ? year + 1 : year, mo === 12 ? 1 : mo + 1)}>›</button>
          <button
            disabled={busy || !month}
            onClick={() => {
              reports.current.delete(key);
              reload((n) => n + 1);
            }}
          >
            {busy ? "Refreshing…" : "Refresh report"}
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {!result ? (
        error ? null : (
          <p>{month ? "Calculating recorded hours…" : "Choose a month."}</p>
        )
      ) : (
        <>
          <div className="row my-5">
            <strong>{hours(sums.running)} working</strong>
            <strong>{hours(sums.idle)} idle</strong>
            <strong>{utilization(sums.running, sums.idle)} utilized</strong>
          </div>
          {Object.values(sums).some(Boolean) ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={days}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="day" />
                <YAxis width={45} />
                <Tooltip formatter={(v) => hours(Number(v) * 3600)} />
                <Legend />
                {["Working", "Idle", "Stopped", "Fault"].map((k, i) => (
                  <Bar
                    key={k}
                    dataKey={k}
                    stackId="hours"
                    fill={palette[i]}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p>No recorded intervals for this selection.</p>
          )}
          <table>
            <thead>
              <tr>
                {[
                  "Equipment ID",
                  "Working",
                  "Idle",
                  "Stopped",
                  "Fault",
                  "Utilization",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.machine}</td>
                  <td>{hours(r.running)}</td>
                  <td>{hours(r.idle)}</td>
                  <td>{hours(r.stopped)}</td>
                  <td>{hours(r.fault)}</td>
                  <td>{utilization(r.running, r.idle)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Daily hours in IST · Utilization = working ÷ (working + idle). Gaps
            over 20 seconds are excluded. Customer filters use current
            assignments.
          </p>
        </>
      )}
    </section>
  );
}
