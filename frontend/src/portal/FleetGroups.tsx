import { Asset, Company, customerOf, machineType, unassigned } from "./api";
import { Building2, ChevronRight } from "lucide-react";

export function CustomerSummary({
  customers,
  assets,
  open,
}: {
  customers: Company[];
  assets: Asset[];
  open: (uid: string) => void;
}) {
  const counts = new Map<string, number>();
  assets.forEach((a) =>
    counts.set(customerOf(a), (counts.get(customerOf(a)) || 0) + 1),
  );
  const groups = customers.map((c) => ({ id: c.uid, name: c.name }));
  if (counts.has(unassigned))
    groups.push({ id: unassigned, name: "Unassigned equipment" });
  if (!groups.length) return null;
  return (
    <section className="card">
      <div className="row">
        <h2>Equipment by customer</h2>
        <small>{customers.length} customer accounts</small>
      </div>
      <div className="customerStrip">
        {groups
          .sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0))
          .map((c) => (
            <button key={c.id} onClick={() => open(c.id)}>
              <Building2 size={17} />
              <span>
                {c.name}
                <small>{counts.get(c.id) || 0} assets</small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
      </div>
    </section>
  );
}
export function TypeTabs({
  assets,
  selected,
  set,
}: {
  assets: Asset[];
  selected: string;
  set: (s: string) => void;
}) {
  const counts = new Map<string, number>();
  for (const a of assets)
    counts.set(a.profile, (counts.get(a.profile) || 0) + 1);
  const types = Array.from(counts.keys()).sort();
  if (types.length > 8)
    return (
      <label>
        Equipment type
        <select value={selected} onChange={(e) => set(e.target.value)}>
          <option value="">All types ({assets.length})</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {machineType(t)} ({counts.get(t)})
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <div className="typeTabs" aria-label="Machine types">
      {["", ...types].map((k) => (
        <button key={k} aria-pressed={selected === k} onClick={() => set(k)}>
          {k ? machineType(k) : "All types"}
          <b>{k ? counts.get(k) : assets.length}</b>
        </button>
      ))}
    </div>
  );
}
