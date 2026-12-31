import { useEffect, useState } from "react";
import { Server, Cpu, Radio } from "lucide-react";
import { RequestApi } from "./api";

type Snapshot = {
  gpu?: {
    model: string;
    driver: string;
    state: string;
    total: number;
    used: number | null;
    usage: number | null;
    temp: number | null;
  } | null;
  cpu: number;
  cores: number;
  ram: number;
  ramTotal: number;
  disk: number;
  diskTotal: number;
  secondary?: { total: number; used: number; available: number } | null;
  available: number;
  swap: number;
  temp: number | null;
  rx: number;
  tx: number;
  uptime: number;
  services: boolean[];
};
type Host = {
  name: "axon" | "ai" | "simulator";
  labels: string[];
  age: number | null;
  sample: Snapshot | null;
};
const names = { axon: "Axon", ai: "AI server", simulator: "Simulator" };
const icons = { axon: Server, ai: Cpu, simulator: Radio };
const elapsed = (s: number) =>
  s < 60
    ? s + "s"
    : s < 3600
      ? Math.floor(s / 60) + "m"
      : Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m";
function Meter({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <div>
      <div className="row">
        <b>{label}</b>
        <strong>{value.toFixed(1)}%</strong>
      </div>
      <progress aria-label={label} max={100} value={value} />
      <small>{detail}</small>
    </div>
  );
}
export default function ServerHealth({ api }: { api: RequestApi }) {
  const [hosts, set] = useState<Host[]>(),
    [error, fail] = useState(false),
    [time, stamp] = useState("");
  useEffect(() => {
    let active = true,
      timer: number;
    async function poll() {
      try {
        const data = await api("server-health");
        if (active) {
          set(data);
          fail(false);
          stamp(new Date().toLocaleTimeString());
        }
      } catch {
        if (active) {
          set(undefined);
          fail(true);
        }
      }
      if (active) timer = window.setTimeout(poll, 5000);
    }
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api]);
  return (
    <section>
      <div className="row mb-4">
        <span>Updates every 5 seconds</span>
        {hosts && <small>Checked at {time}</small>}
      </div>
      {error ? (
        <p role="alert">Server data unavailable. Retrying…</p>
      ) : !hosts ? (
        <p>Checking servers…</p>
      ) : (
        <div className="hostGrid">
          {hosts.map(({ name, age, labels, sample: s }) => {
            const Icon = icons[name];
            return (
              <article className="card hostMetrics" key={name}>
                <div className="row">
                  <h2>
                    <Icon size={18} /> {names[name]}
                  </h2>
                  <b style={{ color: s ? "#08756a" : "#ac4927" }}>
                    {s ? "Reporting" : "No signal"}
                  </b>
                </div>
                <small>
                  {age === null
                    ? "Waiting for first valid sample"
                    : "Last sample " + elapsed(age) + " ago"}
                </small>
                {s ? (
                  <>
                    <Meter
                      label="CPU"
                      value={s.cpu}
                      detail={
                        s.cores +
                        " logical processors · " +
                        (s.temp === null
                          ? "Temperature unavailable"
                          : s.temp.toFixed(1) + " °C")
                      }
                    />
                    {s.gpu ? (
                      <div>
                        <div className="row">
                          <b>GPU power</b>
                          <strong>{s.gpu.state}</strong>
                        </div>
                        <small>{s.gpu.model} · {s.gpu.driver}</small>
                        {s.gpu.usage != null ? (
                          <Meter label="GPU usage" value={s.gpu.usage}
                            detail={s.gpu.temp == null ? "Temperature unavailable" : s.gpu.temp + " °C"} />
                        ) : (
                          <small>Usage unavailable{s.gpu.temp != null && " · " + s.gpu.temp + " °C"}</small>
                        )}
                        <small>VRAM · {s.gpu.used != null ? s.gpu.used + " / " : ""}{s.gpu.total} MiB{s.gpu.used == null && " total"}</small>
                      </div>
                    ) : name === "ai" ? (
                      <small>GPU status unavailable</small>
                    ) : null}
                    <Meter
                      label="Memory"
                      value={(100 * s.ram) / s.ramTotal}
                      detail={
                        s.ram.toFixed(1) +
                        " / " +
                        s.ramTotal.toFixed(1) +
                        " GiB · " +
                        Math.round(s.swap) +
                        " MiB swap used"
                      }
                    />
                    <Meter
                      label="Root disk"
                      value={(100 * s.disk) / s.diskTotal}
                      detail={
                        s.available.toFixed(1) +
                        " GiB available · " +
                        s.diskTotal.toFixed(1) +
                        " GiB total"
                      }
                    />
                    {name === "ai" && (s.secondary ? (
                      <Meter
                        label="Secondary SSD"
                        value={(100 * s.secondary.used) / s.secondary.total}
                        detail={s.secondary.used.toFixed(1) + " GiB used · " +
                          s.secondary.available.toFixed(1) + " GiB available · " +
                          s.secondary.total.toFixed(1) + " GiB total"}
                      />
                    ) : <small>Secondary SSD unavailable</small>)}
                    <div className="row">
                      <span>Network</span>
                      <b>
                        ↓ {s.rx.toFixed(1)} ↑ {s.tx.toFixed(1)} KiB/s
                      </b>
                    </div>
                    <div className="row">
                      <span>Uptime</span>
                      <b>{elapsed(s.uptime)}</b>
                    </div>
                    <hr />
                    {labels.map((label, i) => (
                      <div className="row" key={label}>
                        <span>{label}</span>
                        <b
                          style={{
                            color: s.services[i] ? "#08756a" : "#ac4927",
                          }}
                        >
                          {s.services[i] ? "Active" : "Inactive"}
                        </b>
                      </div>
                    ))}
                  </>
                ) : (
                  <p>
                    Usage and services are hidden until a fresh reading arrives.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
