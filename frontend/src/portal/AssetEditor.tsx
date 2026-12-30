import { useState } from "react";
import type { Save } from "./Companies";
import { Asset, keyOf, num } from "./api";

export function Register({
  assets,
  save,
  discoveries,
}: {
  save: Save;
  assets: Asset[];
  discoveries: import("./api").Data["discoveries"];
}) {
  const [saving, setSaving] = useState(false);
  return (
    <div className="grid gap-4">
      <section className="card">
        <h2>Discovered devices ({discoveries.length})</h2>
        <p>
          Verify the gateway identifiers before approving. Monitoring starts
          with the next matching reading.
        </p>
        {!discoveries.length && <p>No devices awaiting approval.</p>}
        {discoveries.map(({ first_seen, ...device }) => (
          <div
            key={JSON.stringify(device)}
            className="flex flex-wrap items-center justify-between gap-3 border-t py-3"
          >
            <div className="min-w-0 break-all">
              <strong>
                {device.factory} / {device.machine}
              </strong>
              <p>
                Device ID {device.device_id} · Machine type {device.profile}
              </p>
              <small>
                First seen {new Date(first_seen * 1000).toLocaleString()}
              </small>
            </div>
            <button
              className="primary"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await save("devices", device);
                } finally {
                  setSaving(false);
                }
              }}
            >
              Approve
            </button>
          </div>
        ))}
      </section>
      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (await save("devices", Object.fromEntries(new FormData(form))))
            form.reset();
        }}
      >
        <h2>Register equipment</h2>
        <p>
          Enter an existing machine type or define a new one. Use the
          identifiers configured on your gateway.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {["factory", "machine", "device_id", "profile"].map((name, i) => (
            <label key={name}>
              {["Factory ID", "Equipment ID", "Device ID", "Machine type"][i]}
              <input
                name={name}
                required
                maxLength={64}
                pattern="[-a-zA-Z0-9_]+"
                placeholder={i === 3 ? "Choose or type a new type" : undefined}
                list={i === 3 ? "types" : undefined}
              />
            </label>
          ))}
          <label>
            Make
            <input name="make" maxLength={100} />
          </label>
          <label>
            Model
            <input name="model" maxLength={100} />
          </label>
          <label>
            Serial number
            <input name="serial" maxLength={100} />
          </label>
          <datalist id="types">
            {Array.from(
              new Set([...assets, ...discoveries].map((a) => a.profile)),
            )
              .sort()
              .map((t) => (
                <option key={t}>{t}</option>
              ))}
          </datalist>
        </div>
        <button className="primary">Register equipment</button>
      </form>
    </div>
  );
}
export function AssetEditor({ a, save }: { a: Asset; save: Save }) {
  const c = a.config;
  const [manual, set] = useState(c.sensors != null);
  const [rows, update] = useState(() =>
    Object.entries(
      c.sensors ?? {
        ...Object.fromEntries(Object.keys(a.metrics).map((k) => [k, null])),
        ...a.limits,
      },
    ).map(([name, v]) => ({ name, limit: String(a.limits[name] ?? v ?? "") })),
  );
  return (
    <form
      className="card"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.currentTarget));
        if (manual && new Set(rows.map((r) => r.name)).size !== rows.length)
          return alert("Use a unique key per sensor.");
        await save("assets/" + keyOf(a), {
          ...data,
          rated: data.rated || null,
          initial: data.initial || 0,
          sensors: manual
            ? Object.fromEntries(
                rows.map((r) => [
                  r.name,
                  r.limit === "" ? null : Number(r.limit),
                ]),
              )
            : null,
        });
      }}
    >
      <h2>Equipment profile</h2>
      <div className="grid sm:grid-cols-2 gap-3">
        <label>
          Display name
          <input name="label" defaultValue={c.label} />
        </label>
        <label>
          Serial number
          <input name="serial" defaultValue={c.serial} />
        </label>
        <label>
          Equipment make
          <input name="make" defaultValue={c.make} maxLength={100} />
        </label>
        <label>
          Equipment model
          <input name="model" defaultValue={c.model} maxLength={100} />
        </label>
        <label>
          Meter before first recorded sample (h)
          <input
            type="number"
            name="initial"
            defaultValue={c.initial ?? 0}
            min="0"
            step="any"
            required
          />
        </label>
        <label>
          Rated machine life (h)
          <input
            type="number"
            name="rated"
            defaultValue={c.rated}
            step="any"
            min="0.01"
            placeholder="Unknown"
          />
        </label>
      </div>
      <h2>Telemetry parameters</h2>
      <select
        value={manual ? "selected" : "auto"}
        onChange={(e) => set(e.target.value === "selected")}
      >
        <option value="auto">Detect incoming sensors</option>
        <option value="selected">Configure available sensors</option>
      </select>
      {manual && (
        <>
          <p>
            Only listed sensors contribute to monitoring. Leave the list empty
            for runtime only. Upper limits are optional.
          </p>
          {rows.map((r, i) => (
            <div className="sensorLine" key={i}>
              <input
                aria-label="Sensor key"
                placeholder="Sensor key"
                pattern="[-a-zA-Z0-9_]+"
                required
                value={r.name}
                onChange={(e) =>
                  update(
                    rows.map((v, j) =>
                      j === i ? { ...v, name: e.target.value } : v,
                    ),
                  )
                }
              />
              <input
                aria-label="Upper limit"
                type="number"
                step="any"
                placeholder="Upper limit"
                value={r.limit}
                onChange={(e) =>
                  update(
                    rows.map((v, j) =>
                      j === i ? { ...v, limit: e.target.value } : v,
                    ),
                  )
                }
              />
              <button
                type="button"
                onClick={() => update(rows.filter((_, j) => i !== j))}
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => update([...rows, { name: "", limit: "" }])}
          >
            + Add parameter
          </button>
        </>
      )}
      <p>
        Remaining machine hours use rated hours less the opening meter and
        recorded runtime. Verify the opening meter before a buyback review.
      </p>
      <button className="primary">Save equipment profile</button>
    </form>
  );
}
export function Reviews({ a, save }: { a: Asset; save?: Save }) {
  const [busy, wait] = useState(false);
  return (
    <section className="card">
      <div className="row">
        <h2>Residual life reviews</h2>
        {save && (
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              wait(true);
              await save("reviews/" + keyOf(a), {});
              wait(false);
            }}
          >
            {busy ? "Reviewing…" : "Run review"}
          </button>
        )}
      </div>
      <p>
        Hourly reviews use recorded hours and component estimates. Axon AI Engine
        prioritizes inspection findings when available. Confirm actual condition
        before resale.
      </p>
      {a.reviews.map(({ body: r, ts, id }, i) => (
        <details key={id} open={i === 0} className="entry">
          <summary>
            {new Date(ts * 1000).toLocaleString()} ·{" "}
            {num(r.remaining, " h left")} · {r.source.startsWith("Ollama") ? "Axon AI Engine" : r.source}
          </summary>
          <p>
            <strong>{r.priority}</strong>
          </p>
          {r.facts
            .filter((x) => x !== r.priority)
            .map((x) => (
              <p key={x}>{x}</p>
            ))}
        </details>
      ))}
      {!a.reviews.length && <small>Awaiting first review</small>}
    </section>
  );
}
