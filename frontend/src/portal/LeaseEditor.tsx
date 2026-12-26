import { useState } from "react";
import { Asset, Company, display, keyOf, today } from "./api";
import type { Save } from "./Companies";
export default function LeaseEditor({
  a,
  companies,
  openCompany,
  save,
}: {
  a: Asset;
  companies: Company[];
  openCompany: (uid: string) => void;
  save: Save;
}) {
  const l = a.lease;
  const [customer, set] = useState(l.customer || "");
  const [finance, fund] = useState(l.financier || "");
  const [outcome, decide] = useState(a.outcome);
  const [start, date] = useState(l.start || today());
  const company = (uid?: string) =>
    uid ? (
      <button
        type="button"
        className="companyLink"
        onClick={() => openCompany(uid)}
      >
        {companies.find((c) => c.uid === uid)?.name}
      </button>
    ) : (
      "Unassigned"
    );
  const options = (role: string) =>
    companies
      .filter((c) => c.role === role)
      .map((c) => (
        <option key={c.uid} value={c.uid}>
          {c.name} · {c.email}
        </option>
      ));
  return (
    <div className="columns">
      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault();
          const years = Number(new FormData(e.currentTarget).get("years") || 5);
          await save("assignments/" + keyOf(a), {
            customer: customer || null,
            financier: finance || null,
            start: customer ? start : null,
            years,
            daily: new FormData(e.currentTarget).get("daily") || null,
            outcome,
            revision: l.revision || "",
          });
        }}
      >
        <h2>Equipment assignment</h2>
        <label>
          Customer / lessee
          <select
            value={customer}
            onChange={(e) => {
              set(e.target.value);
              date(e.target.value === l.customer ? l.start! : today());
              decide(e.target.value ? "leased" : "available");
            }}
          >
            <option value="">Unassigned</option>
            {options("customer")}
          </select>
        </label>
        <label>
          Financier / NBFC
          <select value={finance} onChange={(e) => fund(e.target.value)}>
            <option value="">Unassigned</option>
            {options("financier")}
          </select>
        </label>
        {customer && (
          <div className="grid grid-cols-2 gap-3">
            <label>
              Lease start
              <input
                type="date"
                max={today()}
                value={start}
                onChange={(e) => date(e.target.value)}
                required
              />
            </label>
            <label>
              Term in years
              <input
                type="number"
                name="years"
                min={1}
                max={30}
                defaultValue={l.years || 5}
                required
              />
            </label>
          </div>
        )}
        {customer && (
          <label>
            Expected running hours per calendar day
            <input
              key={customer}
              name="daily"
              type="number"
              min="0"
              max="24"
              step="any"
              defaultValue={l.customer === customer ? l.daily : undefined}
              placeholder="Optional buyback forecast"
            />
          </label>
        )}
        {!customer && (
          <label>
            Asset status
            <select value={outcome} onChange={(e) => decide(e.target.value)}>
              <option value="available">Available</option>
              {["leased", "bought_back"].includes(a.outcome) && (
                <option value="bought_back">Bought back</option>
              )}
              {["leased", "marketplace"].includes(a.outcome) && (
                <option value="marketplace">Marketplace review</option>
              )}
              {["marketplace", "sold"].includes(a.outcome) && (
                <option value="sold">Sold</option>
              )}
            </select>
          </label>
        )}
        <p>
          Choose Unassigned to revoke access. Release the customer to record a
          buyback or move the asset to marketplace review.
        </p>
        <button className="primary">Save assignment</button>
      </form>
      <section className="card">
        <h2>Assignment history</h2>
        {a.history.map(({ body: b, ts, id }) => (
          <div className="entry" key={id}>
            <small>{new Date(ts * 1000).toLocaleString()}</small>
            <strong>{display(b.outcome || "")}</strong>
            <p>
              Customer · {company(b.customer)}
              <br />
              Finance · {company(b.financier)}
            </p>
            {b.due && (
              <small>
                {b.start} → {b.due}
              </small>
            )}
          </div>
        ))}
        {!a.history.length && <p>No assignments recorded.</p>}
      </section>
    </div>
  );
}
