import { useState, useEffect } from "react";
import type { RequestApi } from "./api";
type Run = {
  id: string;
  family: number;
  version: string;
  ts: number;
  first: number;
  second: number;
  approved: boolean | null;
};
type Report = {
  state: string;
  stamp: number;
  due: number | null;
  cpu: number | null;
  gpu: { usage: number | null; temp: number | null } | null;
  runs: Run[];
  continuous?: boolean;
  stress?: number | null;
  queues?: [string, string, number, number, string][];
  roadmap?: number[] | null;
  extra?: [number, number | null, number | null, number | null][];
};
const when = (ts: number) =>
  new Date(ts * 1000).toLocaleString("en-IN", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const name = (r: Run) =>
  r.family ? "Pump · leaf " + r.version : "Bearing · " + r.version;
export default function Training({
  api,
  admin,
}: {
  api: RequestApi;
  admin: boolean;
}) {
  const [report, set] = useState<Report>(),
    [error, fail] = useState(""),
    [busy, save] = useState(false),
    [refresh, reload] = useState(0);
  useEffect(() => {
    let active = true,
      timer: number;
    async function poll() {
      try {
        const result = await api("training");
        if (active) set(result);
      } catch {
        if (active) set(undefined);
      } finally {
        if (active) timer = window.setTimeout(poll, 15000);
      }
    }
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, refresh]);
  async function review(run: string, approved: boolean) {
    save(true);
    fail("");
    try {
      await api("training/review", { run, approved });
      reload((x) => x + 1);
    } catch {
      fail("Review could not be saved. Refresh and try again.");
    } finally {
      save(false);
    }
  }
  if (!report)
    return (
      <section className="card">
        Waiting for training telemetry. Retrying automatically.
      </section>
    );
  const offline = report.state === "offline";
  const extra = report.extra ?? [];
  const total = 16 + 3 * extra.length;
  const count = report.runs.length + extra.reduce((sum, r) => sum + r[0], 0);
  const stages = [
    {
      label: "Motor excitation current",
      total: 124,
      doi: "C5W32R",
      detail:
        "Four models tested at 31 held-out load levels. Error is measured in amperes.",
    },
    {
      label: "Bearing uncertainty",
      total: 210,
      doi: "10.5281/zenodo.23615823",
      detail:
        "Two feature sets across 105 bearing pairs. One bearing sets the error range and the other checks its coverage, then they swap.",
    },
    {
      label: "Air compressor forecasts",
      total: 720,
      doi: "C5VW3R",
      detail:
        "Two models across 120 dates and three horizons (5, 15 and 30 minutes). Pressure, oil temperature and motor current are compared with the last reading.",
    },
  ];
  const pending = report.queues?.some(([, , done, limit]) => done < limit) || report.roadmap?.some((n, i) => n < stages[i].total);
  const state = offline
    ? "Offline"
    : report.state === "failed"
      ? "Training failed"
      : !pending &&
          count === total &&
          (report.stress == null || report.stress === 250)
        ? "Waiting for new work"
        : report.state === "activating"
          ? "Training"
          : report.continuous
            ? "Next experiment queued"
            : report.due
              ? "Scheduled"
              : "Timer unavailable";
  return (
    <div className="space-y-4">
      <section className="card">
        <div className="row">
          <h2>Axon AI Engine · Training</h2>
          <strong>{state}</strong>
        </div>
        <small>
          Last report {when(report.stamp)} ·{" "}
          {offline
            ? "Showing saved results only"
            : report.continuous
              ? "Continuous queue · Resumes from saved checkpoints after boot"
              : report.due
                ? "Next queue check " + when(report.due)
                : "No check scheduled"}
        </small>
        <div className="stats">
          {[
            ["Initial experiments", count + " / " + total],
            [
              "Approved for testing",
              report.runs.filter((r) => r.approved).length,
            ],
            ["CPU", report.cpu == null ? "—" : report.cpu.toFixed(1) + "%"],
            ["GPU", report.gpu?.usage == null ? "—" : report.gpu.usage + "%"],
          ].map(([label, value]) => (
            <div key={label} className="py-3">
              <small>{label}</small>
              <h2>{value}</h2>
            </div>
          ))}
        </div>
        <progress
          className="w-full accent-teal-600"
          max={total}
          value={count}
          aria-label="Experiments completed"
        />
        {report.queues?.map(([key, label, done, limit, doi]) => (
          <div className="my-3" key={key}>
            <strong>{label} · {done} / {limit}</strong>
            <progress className="w-full accent-teal-600" max={limit} value={done} aria-label={label} />
            <small>Validation only · <a className="underline" href={doi === "NASA Ames Milling" ? "https://data.nasa.gov/dataset/milling-wear" : "https://doi.org/" + doi} target="_blank" rel="noreferrer">Dataset</a></small>
          </div>
        ))}
        {report.roadmap?.map((n, i) => (
          <div className="my-3" key={stages[i].label}>
            <strong>
              {stages[i].label} · {n} / {stages[i].total}
            </strong>
            <progress
              className="w-full accent-teal-600"
              max={stages[i].total}
              value={n}
              aria-label={stages[i].label}
            />
            <small>
              {stages[i].detail}{" "}
              <a
                className="underline"
                href={
                  "https://doi.org/" +
                  (i === 1 ? "" : "10.24432/") +
                  stages[i].doi
                }
                target="_blank"
                rel="noreferrer"
              >
                Dataset
              </a>
            </small>
          </div>
        ))}
        {report.stress != null && (
          <div className="my-3">
            <strong>Bearing validation · {report.stress} / 250</strong>
            <progress
              className="w-full accent-indigo-600"
              max={250}
              value={report.stress}
              aria-label="Validation runs completed"
            />
            <small>
              Two feature sets across 125 splits. Each split holds out one
              bearing from each operating condition.
            </small>
          </div>
        )}
        <p>
          Production chat uses Axon AI Engine. The equipment models below are
          experimental. Approval allows further testing only.
        </p>
      </section>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {[0, 1].map((f) => {
          const rows = report.runs
            .filter((r) => r.family === f)
            .sort((a, b) => (f ? b.first - a.first : a.first - b.first));
          const scale = f
            ? 100
            : Math.max(1, ...rows.flatMap((r) => [r.first, r.second]));
          const value = (n: number) => n.toFixed(2) + (f ? "%" : " min");
          return (
            <section className="card min-w-0" key={f}>
              <div className="row">
                <h2>{f ? "Pump leakage" : "Bearing life"}</h2>
                <b>
                  {rows.length} / {f ? 4 : 12}
                </b>
              </div>
              <a
                className="underline text-teal-700"
                href={
                  f
                    ? "https://doi.org/10.24432/C5CW21"
                    : "https://doi.org/10.5281/zenodo.23615823"
                }
                target="_blank"
                rel="noreferrer"
              >
                {f
                  ? "UCI · 2,205 hydraulic cycles"
                  : "XJTU-SY · 9,216 readings · 15 bearings"}
              </a>
              <p>
                {f
                  ? "Extra Trees classifier · Higher is better. Each test holds out one cooler setting on the same rig."
                  : "Extra Trees regressor · Lower is better. Average error in minutes to the final lab reading."}
              </p>
              <div className="flex flex-wrap gap-3 my-3 text-sm">
                <b className="text-teal-700">
                  ● {f ? "Balanced accuracy" : "Unseen bearing"}
                </b>
                <b className="text-indigo-600">
                  ● {f ? "Macro F1" : "Unseen operating condition"}
                </b>
              </div>
              {!rows.length && <p>No completed experiments yet.</p>}
              {rows.map((r) => (
                <div key={r.id} className="border-t py-2">
                  <strong>
                    {f ? "Minimum leaf size " + r.version : r.version}
                  </strong>
                  {[r.first, r.second].map((v, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <div className="flex-1 bg-slate-100 rounded">
                        <div
                          className={
                            (i ? "bg-indigo-500" : "bg-teal-600") +
                            " rounded h-2"
                          }
                          style={{ width: (100 * v) / scale + "%" }}
                        />
                      </div>
                      <span className="text-sm tabular-nums">{value(v)}</span>
                    </div>
                  ))}
                </div>
              ))}
              <small>
                {f
                  ? "Three leakage classes. Chance-level balanced accuracy is about 33%."
                  : "History adds vibration changes. The two settings control leaf size and the fraction of features used."}
              </small>
            </section>
          );
        })}
      </div>
      <section className="card overflow-auto">
        {!!extra.length && (
          <>
            <h2>Additional equipment experiments</h2>
            <p>
              Best results so far. Each task tests three leaf sizes. These
              experiments stay offline.
            </p>
            <table>
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Completed</th>
                  <th>Best leaf size</th>
                  <th>Primary metric</th>
                  <th>Secondary metric</th>
                </tr>
              </thead>
              <tbody>
                {extra.map(([n, score, leaf, other], i) => (
                  <tr key={i}>
                    <td>
                      <a
                        className="underline"
                        target="_blank"
                        rel="noreferrer"
                        href={
                          "https://doi.org/10.24432/" +
                          (i === 3 ? "C5WC95" : "C5CW21")
                        }
                      >
                        {
                          [
                            "Valve condition",
                            "Cooler condition",
                            "Accumulator pressure",
                            "Turbine NOx",
                          ][i]
                        }
                      </a>
                    </td>
                    <td>{n} / 3</td>
                    <td>{leaf ?? "—"}</td>
                    <td>
                      {score == null
                        ? "—"
                        : i === 3
                          ? score + " mg/m³ · 2014 error"
                          : score + "% balanced accuracy"}
                    </td>
                    <td>
                      {other == null
                        ? "—"
                        : i === 3
                          ? other + " mg/m³ · 2015 error"
                          : other + "% macro F1"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <small>
              Turbine models estimate emissions from sensor readings. Lower
              error is better. Hydraulic models classify conditions on a single
              test rig.
            </small>
          </>
        )}
        <h2>Bearing and pump training history</h2>
        {error && <p role="alert">{error}</p>}
        <table>
          <thead>
            <tr>
              <th>Finished</th>
              <th>Candidate</th>
              <th>Review</th>
              {admin && <th>Admin decision</th>}
            </tr>
          </thead>
          <tbody>
            {[...report.runs].reverse().map((r) => (
              <tr key={r.id}>
                <td>{when(r.ts)}</td>
                <td>{name(r)}</td>
                <td>
                  {r.approved == null
                    ? "Pending"
                    : r.approved
                      ? "Approved for testing"
                      : "On hold"}
                </td>
                {admin && (
                  <td>
                    <button
                      disabled={busy || offline}
                      onClick={() => review(r.id, !r.approved)}
                    >
                      {r.approved ? "Hold" : "Approve for testing"}
                    </button>
                    {r.approved == null && (
                      <button
                        disabled={busy || offline}
                        onClick={() => review(r.id, false)}
                      >
                        Hold
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
