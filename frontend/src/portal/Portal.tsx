import { useState, useEffect, useMemo } from "react";
import {
  Activity,
  Boxes,
  Users,
  Landmark,
  Monitor,
  Store,
  Plus,
  LogOut,
  Menu,
  ArrowUpRight,
} from "lucide-react";
import { client, tenant, Data, Asset, keyOf, display, num, today } from "./api";
import Companies from "./Companies";
import LeaseEditor from "./LeaseEditor";
import { AssetEditor, Register, Reviews } from "./AssetEditor";
import Monitoring from "../Monitoring";

const pages = [
  "Portfolio",
  "Customers",
  "Financiers",
  "Buyback & resale",
  "Add equipment",
  "Monitoring",
];
const icons = [Boxes, Users, Landmark, Store, Plus, Monitor];
export default function Portal({
  token,
  logout,
}: {
  token: string;
  logout: () => void;
}) {
  const api = useMemo(() => client(token, logout), [token]);
  const [data, set] = useState<Data>(),
    [error, fail] = useState(""),
    [notice, show] = useState(""),
    [page, go] = useState(0),
    [selected, pick] = useState(""),
    [tab, switchTab] = useState(0),
    [menu, toggle] = useState(false),
    [query, search] = useState("");
  async function refresh() {
    try {
      set(await api("portfolio"));
      fail("");
    } catch (e) {
      fail(String(e));
    }
  }
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [api]);
  async function save(path: string, body: unknown) {
    try {
      await api(path, body);
      await refresh();
      show("Saved");
      return true;
    } catch (e) {
      fail(String(e));
      alert(String(e));
      return false;
    }
  }
  function nav(i: number) {
    go(i);
    pick("");
    search("");
    toggle(false);
    show("");
  }
  const admin = data?.role === "admin";
  if (page === 5 && admin)
    return (
      <Monitoring
        token={token}
        tenant={tenant}
        logout={logout}
        back={() => nav(0)}
      />
    );
  const all = data?.assets || [];
  const a = all.find((x) => keyOf(x) === selected);
  const name = (uid?: string) =>
    data?.organisations.find((c) => c.uid === uid)?.name || "—";
  const visible = all.filter(
    (x) =>
      (page !== 3 ||
        x.due ||
        ["marketplace", "bought_back", "sold"].includes(x.outcome)) &&
      [
        x.label,
        x.factory,
        x.serial,
        x.machine,
        x.profile,
        x.outcome,
        name(x.lease?.customer),
        name(x.lease?.financier),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const heading = admin
    ? "Axon administrator"
    : data?.role === "customer"
      ? "Customer / lessee"
      : "Financier / NBFC";
  function detail(x: Asset) {
    pick(keyOf(x));
    switchTab(0);
    show("");
  }
  return (
    <div className="portal">
      <aside className={menu ? "show" : ""}>
        <div className="brand">
          <Activity />
          Axon
        </div>
        <small>EQUIPMENT</small>
        {pages.map((p, i) => {
          const Icon = icons[i];
          return (
            (i === 0 || admin) && (
              <button
                className={page === i ? "active" : ""}
                key={p}
                onClick={() => nav(i)}
              >
                <Icon size={18} />
                {p}
              </button>
            )
          );
        })}
        <footer>
          <button onClick={logout}>
            <LogOut size={17} /> Sign out
          </button>
        </footer>
      </aside>
      <main>
        <header>
          <button className="md:hidden" onClick={() => toggle(!menu)}>
            <Menu />
          </button>
          {data && heading}
          <div className="grow" />
          {data?.organisation?.name || "Axon"}
          <span className="avatar">
            {data?.organisation?.name.slice(0, 1) || "A"}
          </span>
        </header>
        <article>
          {error && <p role="alert">{error}</p>}
          {!data && !error && <p>Loading portfolio…</p>}
          {data && (
            <>
              <div className="row mb-5">
                <div>
                  {a && (
                    <button onClick={() => pick("")}>← {pages[page]}</button>
                  )}
                  <h1>{a?.label || pages[page]}</h1>
                  <small>
                    {a
                      ? [a.factory, a.machine, a.profile, a.serial]
                          .filter(Boolean)
                          .join(" · ")
                      : data.organisation?.email || "Axon equipment management"}
                  </small>
                </div>
                {admin && page === 0 && !a && (
                  <button className="primary" onClick={() => nav(4)}>
                    + Add equipment
                  </button>
                )}
              </div>
              {notice && (
                <button className="mb-3" onClick={() => show("")}>
                  {notice} ✓
                </button>
              )}
              {[1, 2].includes(page) && admin && (
                <Companies
                  key={page}
                  role={page === 1 ? "customer" : "financier"}
                  data={data}
                  save={save}
                />
              )}
              {page === 4 && admin && <Register save={save} />}
              {[0, 3].includes(page) && !a && (
                <>
                  <div className="stats">
                    {[
                      ["Equipment", all.length],
                      [
                        "Total hours",
                        num(all.reduce((n, x) => n + x.hours, 0)),
                      ],
                      [
                        "Buyback due",
                        all.filter((x) => x.due && x.due <= today()).length,
                      ],
                      admin
                        ? [
                            "Resale review",
                            all.filter((x) => x.outcome === "marketplace")
                              .length,
                          ]
                        : [
                            "Online",
                            all.filter((x) => x.state !== "offline").length,
                          ],
                    ].map(([title, value]) => (
                      <section key={title} className="card">
                        <small>{title}</small>
                        <h1>{value}</h1>
                      </section>
                    ))}
                  </div>
                  <section className="card overflow-auto">
                    <div className="row">
                      <h2>
                        {page === 3
                          ? "Buyback and marketplace review"
                          : "Equipment register"}
                      </h2>
                      <input
                        className="search"
                        placeholder="Search equipment…"
                        value={query}
                        onChange={(e) => search(e.target.value)}
                      />
                    </div>
                    <table>
                      <thead>
                        <tr>
                          {[
                            "Equipment",
                            ...(admin ? ["Customer / finance"] : []),
                            "Total hours",
                            "Health",
                            "Life left",
                            "Buyback",
                            "Status",
                            "",
                          ].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map((x) => (
                          <tr key={keyOf(x)} onClick={() => detail(x)}>
                            <td>
                              <button>{x.label}</button>
                              <small>
                                {x.profile} · {x.factory}
                              </small>
                            </td>
                            {admin && (
                              <td>
                                {name(x.lease.customer)}
                                <small>{name(x.lease.financier)}</small>
                              </td>
                            )}
                            <td>{num(x.hours)}</td>
                            <td>
                              {num(x.health, "%")}
                              <small>{x.state}</small>
                            </td>
                            <td>
                              {num(x.percent, "%")}
                              <small>{num(x.remaining, " h")}</small>
                            </td>
                            <td
                              className={x.due && x.due <= today() ? "due" : ""}
                            >
                              {x.due || "—"}
                              {x.at_buyback != null && (
                                <small>
                                  {num(x.at_buyback, " h projected")}
                                </small>
                              )}
                            </td>
                            <td>
                              <span
                                className={
                                  "pill " +
                                  (x.outcome === "leased" ? "running" : "")
                                }
                              >
                                {display(x.outcome)}
                              </span>
                            </td>
                            <td>
                              <ArrowUpRight size={16} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!visible.length && (
                      <p>
                        {query ? "No matches." : "No equipment in this view."}
                      </p>
                    )}
                    <p>
                      Life left uses the machine’s rated hours. A dash means
                      data is unavailable.
                    </p>
                  </section>
                </>
              )}
              {a && (
                <>
                  <div className="stats">
                    {[
                      ["Total hours", num(a.hours)],
                      ["This lease", num(a.lease_hours, " h")],
                      ["Device health", num(a.health, "%")],
                      ["Residual life", num(a.remaining, " h")],
                    ].map(([k, v]) => (
                      <section className="card" key={k}>
                        <small>{k}</small>
                        <h1>{v}</h1>
                      </section>
                    ))}
                  </div>
                  <section className="card">
                    <div className="row">
                      <strong>
                        {display(a.outcome)} · {a.state}
                      </strong>
                      <span>Lease start {a.start || "—"}</span>
                      <span>Buyback {a.due || "—"}</span>
                      {a.at_buyback != null && (
                        <span>
                          {num(a.at_buyback, " h left at buyback")} at {a.daily}{" "}
                          h/day
                        </span>
                      )}
                      <span>
                        Last reading{" "}
                        {a.last_seen
                          ? new Date(a.last_seen * 1000).toLocaleString()
                          : "—"}
                      </span>
                    </div>
                    {!!a.missing?.length && (
                      <p>Missing sensors · {a.missing.join(", ")}</p>
                    )}
                  </section>
                  {admin && (
                    <>
                      <div className="tabs">
                        {[
                          "Assignment",
                          "Equipment settings",
                          "Life reviews",
                        ].map((x, i) => (
                          <button
                            key={x}
                            className={tab === i ? "chosen" : ""}
                            onClick={() => {
                              switchTab(i);
                              show("");
                            }}
                          >
                            {x}
                          </button>
                        ))}
                      </div>
                      {tab === 0 && (
                        <LeaseEditor
                          key={a.lease.revision || keyOf(a)}
                          a={a}
                          companies={data.organisations}
                          save={save}
                        />
                      )}
                      {tab === 1 && <AssetEditor a={a} save={save} />}
                      {tab === 2 && <Reviews a={a} save={save} />}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </article>
      </main>
    </div>
  );
}
