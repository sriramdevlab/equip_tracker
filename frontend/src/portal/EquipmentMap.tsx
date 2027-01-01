import { ProfileForm, Save } from "./Companies";
import { useState } from "react";
import { MapPin, Minus, Plus, RotateCcw, X } from "lucide-react";
import {
  Asset,
  Data,
  customerOf,
  keyOf,
  machineType,
  num,
  unassigned,
} from "./api";
import "./equipment-map.css";

// Illustrative city centres only. Never infer a customer's location from their address.
const sites: [string, number, number][] = [
  ["Srinagar", 34.08, 74.8],
  ["Jammu", 32.73, 74.86],
  ["Amritsar", 31.63, 74.87],
  ["Chandigarh", 30.73, 76.78],
  ["Dehradun", 30.32, 78.03],
  ["Delhi", 28.61, 77.21],
  ["Hisar", 29.15, 75.72],
  ["Jaipur", 26.91, 75.79],
  ["Jodhpur", 26.24, 73.02],
  ["Bikaner", 28.02, 73.31],
  ["Kota", 25.17, 75.86],
  ["Udaipur", 24.58, 73.68],
  ["Rajkot", 22.3, 70.8],
  ["Ahmedabad", 23.02, 72.57],
  ["Surat", 21.17, 72.83],
  ["Indore", 22.72, 75.86],
  ["Mumbai", 19.08, 72.88],
  ["Pune", 18.52, 73.86],
  ["Nashik", 20, 73.79],
  ["Kolhapur", 16.7, 74.24],
  ["Bhopal", 23.26, 77.41],
  ["Gwalior", 26.22, 78.18],
  ["Nagpur", 21.15, 79.09],
  ["Jabalpur", 23.18, 79.99],
  ["Raipur", 21.25, 81.63],
  ["Ranchi", 23.34, 85.31],
  ["Kanpur", 26.45, 80.33],
  ["Varanasi", 25.32, 82.97],
  ["Gorakhpur", 26.76, 83.37],
  ["Patna", 25.61, 85.14],
  ["Bhagalpur", 25.24, 86.98],
  ["Siliguri", 26.73, 88.43],
  ["Kolkata", 22.57, 88.36],
  ["Bhubaneswar", 20.3, 85.82],
  ["Rourkela", 22.26, 84.85],
  ["Guwahati", 26.14, 91.74],
  ["Dibrugarh", 27.47, 94.91],
  ["Imphal", 24.82, 93.94],
  ["Agartala", 23.83, 91.28],
  ["Tezpur", 26.65, 92.79],
  ["Hyderabad", 17.39, 78.49],
  ["Visakhapatnam", 17.69, 83.22],
  ["Vijayawada", 16.51, 80.65],
  ["Kurnool", 15.83, 78.04],
  ["Hubballi", 15.36, 75.12],
  ["Bengaluru", 12.97, 77.59],
  ["Chennai", 13.08, 80.27],
  ["Mangaluru", 12.91, 74.85],
  ["Coimbatore", 11.02, 76.96],
  ["Madurai", 9.93, 78.12],
  ["Kochi", 9.93, 76.27],
];
const dealers = [
  "Northern Machine Co.",
  "Western Tooling",
  "Central Equipment",
  "Eastern Industrial",
  "Southern Machinery",
];
const customers = [
  "Cedar Works",
  "Saffron Engineering",
  "Hilltop Metalworks",
  "Indigo Components",
  "Orbit Foundry",
  "Coral Systems",
  "Amber Fabrication",
  "Mango Precision",
  "Copperline Works",
  "Sandalwood Tools",
  "Bamboo Components",
  "Delta Assembly",
  "Riverbend Steel",
  "Lotus Engineering",
  "Palm Fabrication",
];
const colors: Record<string, string> = {
  running: "#008565",
  idle: "#d48a08",
  stopped: "#4e61ab",
  fault: "#d44342",
  offline: "#718096",
};
const demoProfiles = [
  "ace-af30d",
  "bfw-bmv45",
  "cummins-c625d5p",
  "elgi-en11",
  "jcb-3dx",
  "haas-vf2",
];
const kind = (profile: string) =>
  [
    "Forklift",
    "CNC mill",
    "Generator",
    "Air compressor",
    "Backhoe loader",
    "CNC mill",
  ][demoProfiles.indexOf(profile)] || machineType(profile);
function siteIndex(a: Asset) {
  const i = demoProfiles.indexOf(a.profile),
    n = Number(a.machine.split("-").pop());
  // A fixed permutation keeps the original 51 demo pins distinct after filtering.
  if (i >= 0 && n >= 1 && n <= 10)
    return ((10 * i + n - 1) * 23 + 7) % sites.length;
  return (
    Array.from(keyOf(a)).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 1) %
    sites.length
  );
}
function picture(profile: string) {
  const type = kind(profile);
  const loader = type === "Backhoe loader",
    fork = type === "Forklift";
  return (
    <svg
      viewBox="0 0 220 92"
      role="img"
      aria-label={type + " illustration"}
      className="machinePicture"
    >
      <ellipse cx="110" cy="81" rx="88" ry="6" fill="#cededc" />
      {loader || fork ? (
        <g stroke="#233f53" strokeWidth="4" strokeLinejoin="round">
          <path d="M62 58L73 17H114L126 56" fill="#93cada" />
          <path d="M43 43H75L88 56H122L125 40H153V70H43Z" fill="#f6b743" />
          <path d="M72 17H118M92 18V55" fill="none" />
          {fork ? (
            <path d="M158 9V76H205M166 9V76M142 50H175" fill="none" />
          ) : (
            <path
              d="M60 51L26 14L14 56H29L25 44L31 28L51 62M130 48L173 73H202L178 53L168 63L138 38Z"
              fill="#f6b743"
            />
          )}
          {[68, 139].map((x) => (
            <g key={x}>
              <circle cx={x} cy="66" r="16" fill="#314957" />
              <circle cx={x} cy="66" r="8" fill="#adc0c6" />
            </g>
          ))}
        </g>
      ) : (
        <g stroke="#314e60" strokeWidth="2">
          <path fill="#36546a" d="M40 71H180V80H40Z" />
          <rect
            x="32"
            y="12"
            width="156"
            height="60"
            rx="4"
            fill={
              type === "Generator"
                ? "#90b8a2"
                : type === "Air compressor"
                  ? "#67b9b9"
                  : "#f7fafc"
            }
          />
          <rect x="143" y="20" width="33" height="42" rx="3" fill="#37536a" />
          <rect x="148" y="25" width="23" height="16" fill="#a6e6dd" />
          <circle cx="154" cy="52" r="4" fill="#eb8151" />
          {type === "CNC mill" ? (
            <>
              <rect x="49" y="23" width="78" height="36" fill="#7798ab" />
              <path d="M88 12V72M80 12V72M40 67H134" strokeWidth="3" />
            </>
          ) : (
            Array.from({ length: 10 }, (_, i) => (
              <path key={i} d={"M" + (48 + i * 9) + " 24v34"} strokeWidth="4" />
            ))
          )}
        </g>
      )}
    </svg>
  );
}

export default function EquipmentMap({
  data,
  detail,
  directory,
  save,
}: {
  data: Data;
  detail: (a: Asset) => void;
  directory: boolean;
  save: Save;
}) {
  const [adding, setAdding] = useState("");
  const [dealer, setDealer] = useState(""),
    [customer, setCustomer] = useState(""),
    [type, setType] = useState(""),
    [query, setQuery] = useState(""),
    [focus, setFocus] = useState(""),
    [zoom, setZoom] = useState(1);
  const demo = data.role === "demo";
  const ds = demo
    ? dealers.map((name, i) => ({ uid: "d" + i, name }))
    : data.role === "dealer"
      ? data.organisation
        ? [data.organisation]
        : []
      : data.organisations.filter((c) => c.role === "dealer");
  const cs = demo
    ? customers.map((name, i) => ({
        uid: "c" + i,
        name,
        dealer: "d" + Math.floor(i / 3),
      }))
    : data.organisations.filter((c) => c.role === "customer");
  const rows = data.assets.map((a) => {
    const index = siteIndex(a),
      [city, lat, lon] = sites[index],
      district = Math.min(4, Math.floor(index / 10));
    const c = demo
      ? cs[district * 3 + (index % 3)]
      : cs.find((c) => c.uid === customerOf(a));
    const d = ds.find((d) => d.uid === c?.dealer);
    return {
      a,
      id: keyOf(a),
      city,
      x: (lon - 66) * 20,
      y: (39 - lat) * 21,
      c,
      d,
    };
  });
  const match = (d?: string) => !dealer || dealer === (d || unassigned);
  const filtered = rows.filter(
    (r) =>
      match(r.d?.uid) &&
      (!customer || customer === (r.c?.uid || unassigned)) &&
      (!type || kind(r.a.profile) === type) &&
      [r.a.machine, r.a.serial]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const active = filtered.find((r) => r.id === focus);
  const types = Array.from(new Set(rows.map((r) => kind(r.a.profile)))).sort();
  const direct = data.role === "admin";
  const reset = () => {
    setDealer("");
    setCustomer("");
    setType("");
    setQuery("");
    setFocus("");
    setZoom(1);
  };
  const heading = demo
    ? "Fictional dealers and customers"
    : data.role === "dealer"
      ? "Your customers"
      : "Dealer assignments";
  return (
    <div
      className="indiaPanel"
      onKeyDown={(e) => {
        if (e.key === "Escape") setFocus("");
      }}
    >
      <section className="card">
        <div className="geoFilters">
          <label>
            Dealer
            <select
              value={dealer}
              onChange={(e) => {
                setDealer(e.target.value);
                setCustomer("");
                setFocus("");
              }}
            >
              <option value="">All dealers</option>
              {ds.map((d) => (
                <option key={d.uid} value={d.uid}>
                  {d.name}
                </option>
              ))}
              {direct && <option value={unassigned}>No dealer</option>}
            </select>
          </label>
          <label>
            Customer
            <select
              value={customer}
              onChange={(e) => {
                setCustomer(e.target.value);
                setFocus("");
              }}
            >
              <option value="">All customers</option>
              {cs
                .filter((c) => match(c.dealer))
                .map((c) => (
                  <option value={c.uid} key={c.uid}>
                    {c.name}
                  </option>
                ))}
              {direct && match() && (
                <option value={unassigned}>Unassigned equipment</option>
              )}
            </select>
          </label>
          {!directory && (
            <>
              <label>
                Machine type
                <select
                  value={type}
                  onChange={(e) => {
                    setType(e.target.value);
                    setFocus("");
                  }}
                >
                  <option value="">All types</option>
                  {types.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                Serial number
                <input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setFocus("");
                  }}
                  placeholder="Serial or equipment ID"
                />
              </label>
            </>
          )}
          <button onClick={reset}>
            <RotateCcw size={15} /> Reset
          </button>
        </div>
      </section>
      {directory ? (
        <section className="card">
          <h2>{heading}</h2>
          {ds
            .concat(
              direct ? [{ uid: unassigned, name: "Direct customers" }] : [],
            )
            .filter((d) => match(d.uid))
            .map((d) => {
              const members = cs.filter(
                (c) =>
                  (c.dealer || unassigned) === d.uid &&
                  (!customer || customer === c.uid),
              );
              if (customer && !members.length) return null;
              return (
                <section className="dealerBlock" key={d.uid}>
                  <h3>
                    {d.name} · {members.length} customers
                  </h3>
                  {direct &&
                    d.uid !== unassigned &&
                    (adding === d.uid ? (
                      <ProfileForm
                        role="customer"
                        save={save}
                        defaultDealer={d.uid}
                        dealers={data.organisations.filter(
                          (c) => c.role === "dealer",
                        )}
                        close={() => {
                          setAdding("");
                          setCustomer("");
                        }}
                      />
                    ) : (
                      <button
                        className="companyLink"
                        onClick={() => setAdding(d.uid)}
                      >
                        <Plus size={14} />
                        Add customer
                      </button>
                    ))}
                  {!members.length && <p>No customers assigned yet.</p>}
                  {members.map((c) => (
                    <details key={c.uid}>
                      <summary>
                        {c.name} ·{" "}
                        {rows.filter((r) => r.c?.uid === c.uid).length} machines
                      </summary>
                      {rows
                        .filter((r) => r.c?.uid === c.uid)
                        .map((r) => (
                          <button key={r.id} onClick={() => detail(r.a)}>
                            {r.a.machine} · {r.a.state}
                          </button>
                        ))}
                    </details>
                  ))}
                </section>
              );
            })}
        </section>
      ) : (
        <>
          <section className="card geoBody">
            <div className="row">
              <h2>
                India · {filtered.length} of {rows.length} machines
              </h2>
              <small>Illustrative locations · No GPS tracking</small>
            </div>
            <div className="geoLayout">
              <div className="geoViewport">
                <div className="geoTools">
                  {[1, -1].map((dir) => (
                    <button
                      key={dir}
                      aria-label={dir > 0 ? "Zoom in" : "Zoom out"}
                      disabled={dir > 0 ? zoom >= 3 : zoom <= 1}
                      onClick={() => setZoom(zoom + dir * 0.5)}
                    >
                      {dir > 0 ? <Plus size={16} /> : <Minus size={16} />}
                    </button>
                  ))}
                </div>
                <div className="geoScroll">
                  <div
                    className="geoCanvas"
                    style={{
                      width: zoom * 100 + "%",
                      height: zoom * 100 + "%",
                    }}
                  >
                    <svg
                      className="countryPlot"
                      viewBox="0 0 660 710"
                      aria-label="India equipment locations"
                    >
                      <image href="/india.svg" width="660" height="710" />
                      <text x="70" y="495" className="seaLabel">
                        ARABIAN SEA
                      </text>
                      <text x="427" y="500" className="seaLabel">
                        BAY OF BENGAL
                      </text>
                      {filtered.map((r) => (
                        <g
                          key={r.id}
                          role="button"
                          tabIndex={0}
                          className="geoMarker"
                          transform={`translate(${r.x} ${r.y})`}
                          aria-label={
                            r.a.machine + " " + r.city + " " + r.a.state
                          }
                          onClick={() => setFocus(r.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setFocus(r.id);
                            }
                          }}
                        >
                          <title>
                            {r.city} · {r.a.machine} · {r.a.state}
                          </title>
                          <circle r="14" fill="transparent" />
                          <path
                            d="M0 3C-4-3-11-8-11-15a11 11 0 1 1 22 0C11-8 4-3 0 3Z"
                            fill={colors[r.a.state] || colors.offline}
                            stroke="white"
                            strokeWidth="2"
                          />
                          <circle cy="-15" r="3.6" fill="white" />
                        </g>
                      ))}
                    </svg>
                  </div>
                </div>
                {active && (
                  <section
                    className="machinePopup"
                    role="dialog"
                    aria-label="Machine details"
                  >
                    <div className="row">
                      <b>{active.city}</b>
                      <button
                        aria-label="Close machine details"
                        onClick={() => setFocus("")}
                      >
                        <X size={17} />
                      </button>
                    </div>
                    {picture(active.a.profile)}
                    <strong>
                      {[active.a.make, active.a.model]
                        .filter(Boolean)
                        .join(" ") || kind(active.a.profile)}
                    </strong>
                    <small>
                      {active.a.machine} · {active.a.serial || "No serial"}
                    </small>
                    <div className="geoReading">
                      <i style={{ background: colors[active.a.state] }} />
                      {active.a.state} · {num(active.a.health, "%")} health ·{" "}
                      {num(active.a.hours, " h")}
                    </div>
                    <small>Dealer · {active.d?.name || "Unassigned"}</small>
                    <small>Customer · {active.c?.name || "Unassigned"}</small>
                    <button
                      className="primary"
                      onClick={() => detail(active.a)}
                    >
                      View equipment →
                    </button>
                  </section>
                )}
              </div>
              <div className="geoList">
                {filtered.length === 0 && (
                  <p>No matching machines. Reset filters to see all.</p>
                )}
                {filtered.map((r) => (
                  <button
                    key={r.id}
                    aria-pressed={r.id === focus}
                    onClick={() => setFocus(r.id)}
                  >
                    <MapPin size={18} color={colors[r.a.state]} />
                    <span>
                      {r.city} · {r.a.state}
                      <small>{r.a.machine}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="geoTotals">
              {["total", ...Object.keys(colors)].map((s) => (
                <div key={s}>
                  <small>
                    {colors[s] && <i style={{ background: colors[s] }} />}
                    {s}
                  </small>
                  <b>
                    {s === "total"
                      ? filtered.length
                      : filtered.filter((r) => r.a.state === s).length}
                  </b>
                </div>
              ))}
            </div>
            <small>
              Boundary adapted from{" "}
              <a
                href="https://github.com/datameet/maps/tree/master/Country"
                target="_blank"
                rel="noreferrer"
              >
                DataMeet India (CC0)
              </a>{" "}
              · Machine illustrations are representative.
            </small>
          </section>
        </>
      )}
    </div>
  );
}
