import ForecastDemo from "./ForecastDemo";
import EquipmentMap from "./EquipmentMap";
import { MapPinned } from "lucide-react";
import Training from "./Training";
import ServerHealth from "./ServerHealth";
import AssignMany from "./AssignMany";
import LifeLab from "./LifeLab";
import Applications from "./Applications";
import { Activity as Screen, useState, useEffect, useMemo } from "react";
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
  Wrench,
  UserRound,
  ArrowUpRight,
} from "lucide-react";
import { client, tenant, Data, Asset, keyOf, display, num, today } from "./api";
import { TypeTabs } from "./FleetGroups";
import { machineType, customerOf, unassigned } from "./api";
import Companies, { ProfileForm } from "./Companies";
import LeaseEditor from "./LeaseEditor";
import { AssetEditor, Register, Reviews } from "./AssetEditor";
import { DeveloperAccounts, Diagnostics } from "./Diagnostics";
import { Radio, Code2 } from "lucide-react";
import UserTable from "./Users";
import { FleetViews } from "./FleetViews";
import { LayoutDashboard, FileChartColumn, CalendarDays } from "lucide-react";
import EquipmentQuestions from "./EquipmentQuestions";
import Monitoring from "../Monitoring";

const pages = [
  "Dashboard",
  "Customers",
  "Financiers",
  "Buyback & resale",
  "Add equipment",
  "Monitoring",
  "Maintenance",
  "My profile",
  "MQTT feed",
  "Developers",
  "Equipment",
  "Equipment summary",
  "Monthly summary",
  "Users",
  "Lease requests",
  "Equipment life lab",
  "Server health",
  "AI Intelligence",
  "India map",
  "Dealers & customers",
  "AI forecast demo",
];
const icons = [
  LayoutDashboard,
  Users,
  Landmark,
  Store,
  Plus,
  Monitor,
  Wrench,
  UserRound,
  Radio,
  Code2,
  Boxes,
  FileChartColumn,
  CalendarDays,
  Users,
  FileChartColumn,
  Activity,
  Monitor,
  FileChartColumn,
  MapPinned, Users, Activity,
];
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
  const [group, scope] = useState(""),
    [type, category] = useState("");
  async function refresh() {
    try {
      set(await api("portfolio"));
      fail("");
    } catch (e) {
      fail(
        e instanceof DOMException && e.name === "TimeoutError"
          ? "Portfolio took longer than 30 seconds. Retrying automatically."
          : String(e),
      );
    }
  }
  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      await refresh();
      if (active) timer = window.setTimeout(poll, 15000);
    }
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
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
  // Mount only visited sections. React pauses effects (including polling)
  // while a screen is hidden and restores its state when it returns.
  const [visited, remember] = useState(() => new Set([0]));
  function nav(i: number) {
    go(i);
    remember((seen) => (seen.has(i) ? seen : new Set([...seen, i])));
    scope("");
    category("");
    window.scrollTo(0, 0);
    pick("");
    search("");
    toggle(false);
    show("");
  }
  const demo = data?.role === "demo";
  const dealer = data?.role === "dealer";
  const canMap = demo || dealer || data?.role === "admin";
  const developer = data?.role === "developer";
  const admin = data?.role === "admin" || developer;
  const sections: [string, number[]][] = [
    [
      "Equipment Insights",
      [10, ...((demo || data?.role==="admin") ? [20] : []), ...(canMap ? [18] : []), ...(admin ? [5, 6] : []), ...(data?.role === "admin" ? [15] : [])],
    ],
    ["Leasing", [...(developer || demo ? [] : [14]), ...(admin ? [3] : [])]],
    ["Reports", [11, 12]],
    ["Directory", [...(canMap ? [19] : []), ...(admin ? [1, 2] : [])]],
    ["Admin", data?.role === "admin" ? [13, 9] : []],
    ["Development", admin ? [17, 16, 8] : []],
    ["Account", data?.role === "customer" ? [7] : []],
  ];
  function screen(i: number, content: React.ReactNode) {
    return visited.has(i) ? (
      <Screen key={i} mode={page === i && !a ? "visible" : "hidden"}>
        <div>{content}</div>
      </Screen>
    ) : null;
  }
  function menuItem(i: number) {
    const Icon = icons[i];
    return (
      <button
        key={i}
        className={page === i || (page === 4 && i === 10) ? "active" : ""}
        aria-current={page === i ? "page" : undefined}
        onClick={() => nav(i)}
      >
        <Icon size={17} />
        {pages[i]}
      </button>
    );
  }
  const all = data?.assets || [];
  const companies = data?.organisations || [];
  const customers = companies.filter((c) => c.role === "customer");
  const company = (uid?: string) => companies.find((c) => c.uid === uid);
  const name = (uid?: string) => company(uid)?.name || "Unassigned";
  const openCompany = (uid: string) => {
    nav(company(uid)?.role === "financier" ? 2 : 1);
    scope(uid);
  };
  const companyLink = (uid?: string) =>
    uid ? (
      <button
        type="button"
        className="companyLink"
        onClick={(e) => {
          e.stopPropagation();
          openCompany(uid);
        }}
      >
        {name(uid)}
      </button>
    ) : (
      <small>Unassigned</small>
    );
  const groupName = group === unassigned ? "Unassigned equipment" : name(group);
  const maintenance = page === 6;
  const directory = [1, 2, 6].includes(page) && !group;
  const base = all.filter(
    (x) =>
      (!group ||
        (page === 2
          ? x.lease?.financier === group
          : customerOf(x) === group)) &&
      (page !== 3 ||
        x.due ||
        ["marketplace", "bought_back", "sold"].includes(x.outcome)),
  );
  const a = base.find((x) => keyOf(x) === selected);
  const visible = base
    .filter(
      (x) =>
        (!type || type === x.profile) &&
        [
          x.label,
          x.serial,
          x.machine,
          machineType(x.profile),
          x.outcome,
          name(x.lease?.customer),
          name(x.lease?.financier),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort(
      (x, y) =>
        x.profile.localeCompare(y.profile) || x.label.localeCompare(y.label),
    );
  function chooseGroup(uid: string) {
    scope(uid);
    search("");
    category("");
    pick("");
    show("");
  }
  function maintain(asset: Asset) {
    nav(6);
    scope(customerOf(asset));
    pick(keyOf(asset));
  }
  const listing = !directory && [1, 2, 3, 6].includes(page) && !a;
  const heading = dealer ? "Dealer" : demo ? "Axon demo" : developer
    ? "Developer · read-only portfolio"
    : admin
      ? "Axon administrator"
      : data?.role === "customer"
        ? "Customer / lessee"
        : "Financier / NBFC";
  function detail(x: Asset) {
    window.scrollTo(0, 0);
    pick(keyOf(x));
    switchTab(0);
    show("");
  }
  return (
    <div className={page === 18 && !a && canMap ? "portal mapOpen" : page === 15 ? "portal labOpen" : "portal"}>
      <aside className={menu ? "show" : ""}>
        <div className="brand">
          <Activity />
          Axon
          <button
            aria-label="Close menu"
            className="md:hidden"
            onClick={() => toggle(false)}
          >
            ×
          </button>
        </div>
        <nav aria-label="Main navigation" className="portalMenu">
          {menuItem(0)}
          {data &&
            sections.map(
              ([title, links]) =>
                links.length > 0 && (
                  <section key={title} aria-label={title}>
                    <small>{title}</small>
                    {links.map(menuItem)}
                  </section>
                ),
            )}
        </nav>
        <footer>
          <button onClick={logout}>
            <LogOut size={17} /> Sign out
          </button>
        </footer>
      </aside>
      <main>
        <header>
          <button
            aria-label="Menu"
            className="md:hidden"
            onClick={() => toggle(!menu)}
          >
            <Menu />
          </button>
          {data && heading}
          <div className="grow" />
          {data?.role === "customer" ? (
            <button onClick={() => nav(7)}>{data.organisation?.name}</button>
          ) : (
            demo ? "Simulated equipment · Read only" : data?.organisation?.name || "Axon"
          )}
          <span className="avatar">
            {data?.organisation?.name.slice(0, 1) || "A"}
          </span>
        </header>
        <article>
          {error && <p role="alert">{error}</p>}
          {!data && !error && <p>Loading portfolio…</p>}
          {data && (
            <>
              {page !== 0 && (page !== 18 || a) && (
                <div className="row mb-5">
                  <div>
                    {group && a ? (
                      <nav className="trail" aria-label="Breadcrumb">
                        <button onClick={() => nav(page)}>{pages[page]}</button>
                        <span>›</span>
                        <button onClick={() => pick("")}>{groupName}</button>
                        <span>›</span>
                        <span>{a.label}</span>
                      </nav>
                    ) : (
                      (group || a) && (
                        <button
                          className="mb-2"
                          onClick={() => (group ? nav(page) : pick(""))}
                        >
                          ← Back to {pages[page].toLowerCase()}
                        </button>
                      )
                    )}
                    <h1>{a?.label || (group ? groupName : pages[page])}</h1>
                    {a ? (
                      <div className="row justify-start">
                        <small>
                          {[
                            machineType(a.profile),
                            a.machine !== a.label ? a.machine : "",
                            a.make,
                            a.model,
                            a.serial,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                        {admin && companyLink(a.lease.customer)}
                      </div>
                    ) : (
                      <small>
                        {group
                          ? company(group)?.email
                          : maintenance
                            ? "Select a customer, then choose a machine."
                            : ""}
                      </small>
                    )}
                  </div>
                  {admin && a && !maintenance && (
                    <button className="primary" onClick={() => maintain(a)}>
                      Open maintenance
                    </button>
                  )}
                  {admin && group && !a && page === 1 && (
                    <button
                      className="primary"
                      onClick={() => {
                        nav(6);
                        scope(group);
                      }}
                    >
                      Maintenance
                    </button>
                  )}
                  {admin &&
                    group &&
                    !a &&
                    page === 1 &&
                    company(group)?.role === "customer" && (
                      <AssignMany
                        key={group}
                        customer={company(group)!}
                        assets={data.assets}
                        api={api}
                        refresh={refresh}
                      />
                    )}
                  {page === 4 && (
                    <button onClick={() => nav(10)}>← Equipment</button>
                  )}
                </div>
              )}
              {(demo || data.role==="admin") && screen(20,<ForecastDemo api={api}/>)}
              {data.role === "admin" &&
                screen(15, <LifeLab api={api} assets={data.assets} />)}
              {!developer && !demo && screen(14, <Applications data={data} api={api} />)}
              {notice && (
                <button className="mb-3" onClick={() => show("")}>
                  {notice} ✓
                </button>
              )}
              {[0, 10, 11, 12].map((id) =>
                screen(
                  id,
                  <FleetViews
                    page={id}
                    data={data}
                    api={api}
                    save={save}
                    detail={detail}
                    open={openCompany}
                    add={() => nav(4)}
                  />,
                ),
              )}
              {data.role === "admin" &&
                screen(
                  13,
                  <UserTable save={save} companies={companies} api={api} nav={nav} open={openCompany} />,
                )}
              {directory && admin && (
                <Companies
                  key={page}
                  role={page === 2 ? "financier" : "customer"}
                  data={data}
                  save={save}
                  open={chooseGroup}
                  maintenance={maintenance}
                />
              )}
              {page === 7 && data.role === "customer" && data.organisation && (
                <ProfileForm
                  company={data.organisation}
                  role="customer"
                  self
                  save={save}
                />
              )}
              {canMap && (page===18 || page===19) && !a && (
                <EquipmentMap key={page} save={save} data={data} detail={detail} directory={page===19} />
              )}
              {admin && page === 17 && <Training api={api} admin={data.role==="admin"} />}
              {admin && page === 16 && <ServerHealth api={api} />}
              {admin && screen(8, <Diagnostics api={api} />)}
              {data.role === "admin" &&
                screen(9, <DeveloperAccounts api={api} />)}
              {page === 4 && data.role === "admin" && (
                <Register
                  assets={data.assets}
                  save={save}
                  discoveries={data.discoveries}
                />
              )}
              {admin &&
                screen(
                  5,
                  <Monitoring
                    token={token}
                    tenant={tenant}
                    data={data}
                    openCompany={openCompany}
                    maintain={maintain}
                  />,
                )}
              {admin && maintenance && a && (
                <Monitoring
                  key={a ? keyOf(a) : "overview"}
                  token={token}
                  tenant={tenant}
                  data={data}
                  focus={a}
                  openCompany={openCompany}
                  maintain={maintain}
                />
              )}
              {listing && (
                <>
                  <div className="stats">
                    {[
                      ["Equipment", visible.length],
                      [
                        "Total hours",
                        num(visible.reduce((n, x) => n + x.hours, 0)),
                      ],
                      [
                        "Buyback due",
                        visible.filter((x) => x.due && x.due <= today()).length,
                      ],
                      admin && !maintenance && !group
                        ? [
                            "Resale review",
                            visible.filter((x) => x.outcome === "marketplace")
                              .length,
                          ]
                        : [
                            "Online",
                            visible.filter((x) => x.state !== "offline").length,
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
                          : maintenance
                            ? "Choose equipment for maintenance"
                            : "Equipment by machine type"}
                      </h2>
                      <input
                        className="search"
                        placeholder="Search equipment…"
                        value={query}
                        onChange={(e) => search(e.target.value)}
                      />
                    </div>
                    <TypeTabs assets={base} selected={type} set={category} />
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
                                {machineType(x.profile)}
                                {x.label !== x.machine ? " · " + x.machine : ""}
                              </small>
                            </td>
                            {admin && (
                              <td>
                                {companyLink(x.lease.customer)}
                                {x.lease.financier && (
                                  <small>
                                    {companyLink(x.lease.financier)}
                                  </small>
                                )}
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
                        {query || type
                          ? "No matches."
                          : "No equipment in this view."}
                      </p>
                    )}
                    <p>
                      Life left uses the machine’s rated hours. A dash means
                      data is unavailable.
                    </p>
                  </section>
                </>
              )}
              {a && !maintenance && (
                <>
                  <div className="stats">
                    {[
                      ["Total hours", num(a.hours)],
                      ...(demo ? [] : [["This lease", num(a.lease_hours, " h")]]),
                      ["Device health", num(a.health, "%")],
                      ...(demo ? [] : [["Residual life", num(a.remaining, " h")]]),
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
                        {!demo && display(a.outcome) + " · "}{a.state}
                      </strong>
                      <span>
                        Working {num(a.run / 3600, " h")} · Idle{" "}
                        {num(a.idle / 3600, " h")}
                      </span>
                      {!demo && <span>Lease start {a.start || "—"}</span>}
                      {!demo && <span>Buyback {a.due || "—"}</span>}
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
                  {data.role === "customer" && <EquipmentQuestions key={keyOf(a)} asset={a} api={api} />}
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
                      {developer && tab === 0 && (
                        <section className="card">
                          <h2>Current assignment</h2>Customer ·{" "}
                          {companyLink(a.lease.customer)}
                          <p>Financier · {companyLink(a.lease.financier)}</p>
                          {a.history.map((h) => (
                            <div key={h.id} className="entry">
                              {new Date(h.ts * 1000).toLocaleString()} ·{" "}
                              {h.body.outcome} · {companyLink(h.body.customer)}{" "}
                              · {companyLink(h.body.financier)}
                            </div>
                          ))}
                        </section>
                      )}
                      {developer && tab === 1 && (
                        <section className="card">
                          <h2>Equipment settings</h2>
                          <p>
                            Rated hours · {num(a.config.rated)} · Opening meter
                            · {num(a.config.initial)}
                          </p>
                          <pre className="overflow-auto">
                            {JSON.stringify(
                              a.config.sensors ?? a.limits,
                              null,
                              2,
                            )}
                          </pre>
                        </section>
                      )}
                      {!developer && tab === 0 && (
                        <LeaseEditor
                          key={a.lease.revision || keyOf(a)}
                          a={a}
                          companies={data.organisations}
                          openCompany={openCompany}
                          save={save}
                        />
                      )}
                      {!developer && tab === 1 && (
                        <AssetEditor a={a} save={save} />
                      )}
                      {tab === 2 && (
                        <Reviews a={a} save={developer ? undefined : save} />
                      )}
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
