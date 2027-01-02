import { useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  RotateCcw,
  Timer,
} from "lucide-react";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { RequestApi } from "./api";
import "./forecast-demo.css";

type Replay = {
  currentFloored: boolean;
  date: string;
  slots: number[];
  slot: number;
  minutes: number;
  history: number[][];
  prediction: number[];
  observed?: number[][];
  training: number;
  metrics: { mae: number[]; baseline: number[] };
};
const clock = (t: number) =>
  [Math.floor(t / 60), t % 60].map((v) => String(v).padStart(2, "0")).join(":");
const signals = ["Compressor pressure", "Oil temperature", "Motor current"];
const units = ["bar", "°C", "A"];
export default function ForecastDemo({ api }: { api: RequestApi }) {
  const [slot, pick] = useState(0),
    [minutes, horizon] = useState(15),
    [signal, focus] = useState(1),
    [reveal, open] = useState(false);
  const [data, set] = useState<Replay>(),
    [busy, wait] = useState(true),
    [error, fail] = useState(""),
    [retry, again] = useState(0);
  useEffect(() => {
    let live = true;
    wait(true);
    fail("");
    api(
      "forecast-demo?slot=" +
        slot +
        "&minutes=" +
        minutes +
        "&reveal=" +
        reveal,
    )
      .then((r) => {
        if (live) set(r);
      })
      .catch(() => {
        if (live)
          fail(
            "Unable to run the forecast. Check the connection and try again.",
          );
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
    };
  }, [api, slot, minutes, reveal, retry]);
  if (error)
    return (
      <div className="card" role="alert">
        {error}{" "}
        <button className="primary" onClick={() => again(retry + 1)}>
          Retry
        </button>
      </div>
    );
  if (!data) return <div className="card">Loading the compressor replay…</div>;
  const time = data.slots[data.slot],
    end = time + data.minutes;
  const last = data.history[30][signal],
    pred = data.prediction[signal],
    actual = data.observed?.at(-1)?.[signal];
  const unit = units[signal],
    fmt = (v: number) => v.toFixed(2) + " " + unit;
  const mae = data.metrics.mae[signal],
    base = data.metrics.baseline[signal],
    gain = 100 * (1 - mae / base);
  const points = Array.from({ length: 31 + data.minutes }, (_, i) => ({
    t: time + i - 30,
    history: data.history[i]?.[signal],
    observed: i === 30 ? last : data.observed?.[i - 31]?.[signal],
    prediction: i === 30 ? last : i === 30 + data.minutes ? pred : undefined,
  }));
  const change = (n: number) => {
    pick(n);
    open(false);
  };
  return (
    <div className="forecastDemo" aria-busy={busy}>
      <section className="forecastHero">
        <div>
          <small>
            <Activity size={16} /> AXON AI ENGINE · HISTORICAL REPLAY
          </small>
          <h2>Can we predict the next reading?</h2>
          <p>Rail compressor · MetroPT-3 · 31 August 2020</p>
        </div>
        <div className="forecastScore">
          <b>{gain.toFixed(0)}% lower error</b>
          <span>
            {signals[signal]} · {data.minutes} min ahead
          </span>
          <span>120-day backtest vs. last reading</span>
        </div>
      </section>
      <section className="card forecastBoard">
        <div className="forecastControls">
          <div>
            <label htmlFor="moment">Replay time</label>
            <div className="forecastSwitch">
              <button
                aria-label="Previous time"
                disabled={busy || !slot}
                onClick={() => change(slot - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <select
                id="moment"
                disabled={busy}
                value={slot}
                onChange={(e) => change(+e.target.value)}
              >
                {data.slots.map((t, i) => (
                  <option key={t} value={i}>
                    {clock(t)}
                  </option>
                ))}
              </select>
              <button
                aria-label="Next time"
                disabled={busy || slot === data.slots.length - 1}
                onClick={() => change(slot + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <div>
            <label>Forecast horizon</label>
            <div className="forecastSwitch">
              {[5, 15, 30].map((h) => (
                <button
                  key={h}
                  disabled={busy}
                  aria-pressed={minutes === h}
                  onClick={() => {
                    horizon(h);
                    open(false);
                  }}
                >
                  {h} min
                </button>
              ))}
            </div>
          </div>
          <button
            className="primary"
            disabled={busy}
            onClick={() => open(!reveal)}
          >
            {reveal ? <RotateCcw size={16} /> : <Eye size={16} />}
            {busy
              ? "Running…"
              : reveal
                ? "Hide outcome"
                : "Reveal actual reading"}
          </button>
        </div>
        <div className="signalChoices">
          {[1, 0, 2].map((i) => (
            <button
              key={i}
              aria-pressed={signal === i}
              onClick={() => focus(i)}
            >
              {signals[i]}
              <b>
                {data.history[30][i].toFixed(2)} <small>{units[i]}</small>
                <ArrowRight size={15} />
                {data.prediction[i].toFixed(2)} <small>{units[i]}</small>
              </b>
            </button>
          ))}
        </div>
        {data.currentFloored && (
          <small>
            Motor current was adjusted to 0 A because the raw forecast fell
            below zero.
          </small>
        )}
        <div className="forecastLegend">
          <span>● Recorded history</span>
          <span>◆ Forecast at {clock(end)}</span>
          {data.observed && <span>● Actual outcome</span>}
        </div>
        <div className="forecastChart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={points}
              margin={{ top: 20, right: 28, left: 0, bottom: 4 }}
            >
              <CartesianGrid vertical={false} stroke="#e5ecf1" />
              <XAxis
                dataKey="t"
                type="number"
                domain={["dataMin", "dataMax"]}
                tickFormatter={clock}
                ticks={[time - 30, time - 15, time, end]}
                tickLine={false}
                axisLine={false}
                fontSize={12}
              />
              <YAxis
                domain={["auto", "auto"]}
                tickFormatter={(v) => Number(v).toFixed(1)}
                tickLine={false}
                axisLine={false}
                fontSize={12}
                width={48}
              />
              <Tooltip
                labelFormatter={(v) => clock(Number(v))}
                formatter={(v: any) => fmt(Number(v))}
              />
              <ReferenceLine
                x={time}
                stroke="#71869c"
                strokeDasharray="3 4"
                label={{
                  value: "Forecast starts",
                  position: "top",
                  fontSize: 11,
                  fill: "#53667b",
                }}
              />
              <Line
                dataKey="history"
                name="History"
                stroke="#164968"
                strokeWidth={2.7}
                dot={false}
                isAnimationActive={false}
              />
              {data.observed && (
                <Line
                  dataKey="observed"
                  name="Recorded"
                  stroke="#dc7123"
                  strokeWidth={2.5}
                  dot={false}
                  isAnimationActive={false}
                />
              )}
              <Line
                dataKey="prediction"
                name="Forecast"
                connectNulls
                stroke="#008377"
                strokeWidth={2.8}
                strokeDasharray="6 5"
                dot={{ r: 5, fill: "#008377" }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="forecastFinding" aria-live="polite">
          <Timer size={23} />
          <div>
            <strong>
              {actual === undefined
                ? "At " + clock(end) + ", Axon predicts " + fmt(pred)
                : "Actual " +
                  fmt(actual) +
                  " · Forecast error " +
                  fmt(Math.abs(actual - pred))}
            </strong>
            <p>
              {actual === undefined
                ? "Only readings through " +
                  clock(time) +
                  " enter the model. The dashed guide connects the last reading to one prediction. Reveal the next " +
                  data.minutes +
                  " minutes to test it."
                : "Holding the reading at " +
                  fmt(last) +
                  " would give " +
                  fmt(Math.abs(actual - last)) +
                  " error. " +
                  (Math.abs(actual - last) > Math.abs(actual - pred)
                    ? "Axon was closer."
                    : Math.abs(actual - last) < Math.abs(actual - pred)
                      ? "The last reading was closer this time."
                      : "Both were equally close.")}
            </p>
          </div>
        </div>
      </section>
      <section className="card forecastEvidence">
        <h3>How the forecast was tested</h3>
        <p>
          Axon trained on the preceding 21 days of compressor readings. Across
          120 historical test days, average daily mean absolute error before
          display adjustments was <b>{fmt(mae)}</b> for Axon and{" "}
          <b>{fmt(base)}</b> for a forecast that repeats the last reading.
        </p>
        <small>
          This replay uses recorded industrial data. It tests sensor
          forecasting. Machine life and failure probability require separate
          validation.{" "}
          <a
            href="https://doi.org/10.24432/C5VW3R"
            target="_blank"
            rel="noreferrer"
          >
            MetroPT-3 · Davari et al. (2021), UCI
          </a>{" "}
          ·{" "}
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noreferrer"
          >
            CC BY 4.0
          </a>{" "}
          · Aggregated into one-minute readings.
        </small>
      </section>
    </div>
  );
}
