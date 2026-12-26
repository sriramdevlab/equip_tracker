import { useState, useEffect } from "react";
import { Radio, Pause, Play } from "lucide-react";
import { RequestApi } from "./api";
type Device = {
  device_id: string;
  machine: string;
  topic: string;
  live: boolean;
  last: number | null;
};
type Message = {
  device_id: string | null;
  topic: string;
  received: number;
  reason: string | null;
  sample?: { message_id: string; state: string };
  qos: number;
};
type Feed = {
  connected: boolean;
  devices: Device[];
  events: Message[];
  now: number;
};
type Developer = { uid: string; email: string; active: boolean };

export function DeveloperAccounts({ api }: { api: RequestApi }) {
  const [accounts, set] = useState<Developer[]>([]),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  async function load() {
    set(await api("developers"));
  }
  useEffect(() => {
    load().catch((e) => fail(String(e)));
  }, [api]);
  async function change(path: string, data: object) {
    wait(true);
    fail("");
    try {
      await api(path, data);
      await load();
      return true;
    } catch (e) {
      fail(String(e));
      return false;
    } finally {
      wait(false);
    }
  }
  return (
    <div className="columns">
      <section className="card">
        <h2>Developer accounts</h2>
        {!accounts.length && <p>No developers yet.</p>}
        {accounts.map((d) => (
          <div className="row entry" key={d.uid}>
            <span>
              {d.email}
              <small>{d.active ? "Active" : "Disabled"}</small>
            </span>
            <button
              disabled={busy}
              onClick={() =>
                change("developers/" + d.uid, { active: !d.active })
              }
            >
              {d.active ? "Disable" : "Enable"}
            </button>
          </div>
        ))}
      </section>
      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (
            await change("developers", Object.fromEntries(new FormData(form)))
          )
            form.reset();
        }}
      >
        <h2>Create developer login</h2>
        <p>
          Developers can inspect all equipment, customers and financing
          assignments, view MQTT messages and run a broker test. Business
          records are read-only.
        </p>
        <label>
          Email
          <input name="email" type="email" required />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            required
            minLength={10}
            maxLength={128}
            autoComplete="new-password"
            placeholder="At least 10 characters"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          Create developer
        </button>
      </form>
    </div>
  );
}

export function Diagnostics({ api }: { api: RequestApi }) {
  const [feed, set] = useState<Feed>(),
    [paused, pause] = useState(false),
    [filter, choose] = useState(""),
    [error, fail] = useState(""),
    [result, test] = useState(""),
    [busy, wait] = useState(false);
  const [ids, devices] = useState<string[]>([]);
  useEffect(() => {
    if (paused) return;
    let active = true,
      timer: number;
    async function poll() {
      try {
        const data: Feed = await api(
          "mqtt/feed" +
            (filter ? "?device_id=" + encodeURIComponent(filter) : ""),
        );
        if (active) {
          set(data);
          fail("");
          if (!filter)
            devices(
              Array.from(
                new Set([
                  ...data.devices.map((d) => d.device_id),
                  ...data.events.flatMap((e) =>
                    e.device_id ? [e.device_id] : [],
                  ),
                ]),
              ).sort(),
            );
        }
      } catch (e) {
        if (active) fail(String(e));
      } finally {
        if (active) timer = window.setTimeout(poll, 2000);
      }
    }
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [filter, paused, api]);
  function select(id: string) {
    set(undefined);
    pause(false);
    choose(id);
  }
  const events = feed?.events || [];
  const live = feed?.devices.filter((d) => d.live).length || 0;
  return (
    <>
      <section className="card">
        <div className="row">
          <strong className="flex gap-2">
            <Radio size={18} />
            {error
              ? "API unavailable"
              : !feed
                ? "Checking subscriber…"
                : feed.connected
                  ? "MQTT subscriber connected"
                  : "MQTT subscriber disconnected"}
          </strong>
          <select
            aria-label="Device ID"
            value={filter}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">All device IDs</option>
            {ids.map((id) => (
              <option key={id}>{id}</option>
            ))}
          </select>
          <button onClick={() => pause(!paused)}>
            {paused ? <Play size={16} /> : <Pause size={16} />}
            {paused ? "Resume" : "Pause display"}
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              wait(true);
              test("");
              try {
                const r = await api("mqtt/probe", {});
                test("Broker echo received in " + r.milliseconds + " ms");
              } catch (e) {
                test(String(e));
              } finally {
                wait(false);
              }
            }}
          >
            {busy ? "Testing…" : "Test MQTT"}
          </button>
        </div>
        <p>
          Test MQTT sends a non-retained ping on a separate diagnostics topic.
          Pausing freezes only this view.
        </p>
        <strong role="status">{error || result}</strong>
      </section>
      {feed && (
        <>
          <div className="stats">
            {[
              ["Registered devices", feed.devices.length],
              ["Live feeds", live],
              ["Recent messages", events.length],
              ["Rejected", events.filter((e) => e.reason).length],
            ].map(([title, value]) => (
              <section className="card" key={title}>
                <small>{title}</small>
                <h1>{value}</h1>
              </section>
            ))}
          </div>
          <section className="card overflow-auto">
            <div className="row">
              <h2>Device feeds</h2>
              <small>
                {paused ? "Paused · " : ""}Snapshot{" "}
                {new Date(feed.now * 1000).toLocaleTimeString()}
              </small>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Device ID</th>
                  <th>Equipment</th>
                  <th>Feed</th>
                  <th>Last valid arrival</th>
                  <th>Topic</th>
                </tr>
              </thead>
              <tbody>
                {feed.devices.map((d) => (
                  <tr key={d.topic}>
                    <td>
                      <button onClick={() => select(d.device_id)}>
                        {d.device_id}
                      </button>
                    </td>
                    <td>{d.machine}</td>
                    <td>
                      <span className={"pill " + (d.live ? "running" : "idle")}>
                        {d.live ? "Live" : "Quiet"}
                      </span>
                    </td>
                    <td>
                      {d.last
                        ? new Date(d.last * 1000).toLocaleString()
                        : "No recent data"}
                    </td>
                    <td>
                      <code>{d.topic}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              Live means a valid message arrived within 20 seconds. Counts below
              use up to 100 recent messages in this server session.
            </p>
          </section>
          <section className="card">
            <h2>Incoming messages</h2>
            {!events.length && <p>Waiting for telemetry…</p>}
            {events.map((e) => (
              <details className="entry" key={e.received + e.topic}>
                <summary>
                  {new Date(e.received * 1000).toLocaleTimeString()} ·{" "}
                  {e.device_id || "Unknown device"} · QoS {e.qos} ·{" "}
                  {e.reason || e.sample?.state}
                </summary>
                <code className="break-all">{e.topic}</code>
                {e.sample && (
                  <pre className="overflow-auto bg-slate-900 text-slate-100 rounded-lg p-4 mt-2">
                    {JSON.stringify(e.sample, null, 2)}
                  </pre>
                )}
              </details>
            ))}
          </section>
        </>
      )}
    </>
  );
}
