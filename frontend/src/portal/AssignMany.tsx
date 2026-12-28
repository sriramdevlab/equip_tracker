import { useRef, useState } from "react";
import { Asset, Company, keyOf, machineType, RequestApi, today } from "./api";

export default function AssignMany({
  customer,
  assets,
  api,
  refresh,
}: {
  customer: Company;
  assets: Asset[];
  api: RequestApi;
  refresh: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, search] = useState("");
  const [picked, set] = useState(new Map<string, string>());
  const [busy, working] = useState(false);
  const [message, report] = useState("");
  const available = assets.filter(
    (a) => !a.lease.customer && a.outcome === "available",
  );
  const matches = available.filter((a) =>
    [
      a.factory,
      a.machine,
      a.label,
      a.serial,
      a.make,
      a.model,
      machineType(a.profile),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const all = matches.length > 0 && matches.every((a) => picked.has(keyOf(a)));
  function toggle(rows: Asset[], yes: boolean) {
    const next = new Map(picked);
    for (const a of rows)
      if (yes) next.set(keyOf(a), a.lease.revision || "");
      else next.delete(keyOf(a));
    set(next);
  }
  return (
    <>
      <button
        className="primary"
        onClick={() => {
          search("");
          set(new Map());
          report("");
          dialog.current?.showModal();
        }}
      >
        Assign equipment
      </button>
      <dialog
        ref={dialog}
        aria-label="Assign equipment"
        className="assignMany"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || !picked.size) return;
            const rows = available.filter(
              (a) => picked.get(keyOf(a)) === (a.lease.revision || ""),
            );
            if (rows.length !== picked.size) {
              report(
                "Availability changed. Clear the selection and review the list.",
              );
              return;
            }
            const form = new FormData(e.currentTarget);
            working(true);
            const failed = new Map(picked);
            const errors: string[] = [];
            for (const a of rows) {
              try {
                await api("assignments/" + keyOf(a), {
                  customer: customer.uid,
                  financier: a.lease.financier || null,
                  start: form.get("start"),
                  years: Number(form.get("years")),
                  daily: a.lease.daily ?? null,
                  outcome: "leased",
                  revision: a.lease.revision || "",
                });
                failed.delete(keyOf(a));
              } catch (err) {
                errors.push(keyOf(a) + " · " + String(err));
              }
            }
            set(failed);
            await refresh();
            working(false);
            report(
              [
                String(rows.length - failed.size) +
                  " assigned to " +
                  customer.name,
                ...errors,
              ].join("\n"),
            );
          }}
        >
          <div className="row">
            <h2>Assign to {customer.name}</h2>
            <button
              type="button"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
          </div>
          <p>
            Only available, unassigned equipment is listed. Existing financiers
            are kept.
          </p>
          <fieldset disabled={busy}>
            <div className="grid grid-cols-2 gap-3">
              <label>
                Lease start
                <input
                  type="date"
                  name="start"
                  required
                  max={today()}
                  defaultValue={today()}
                />
              </label>
              <label>
                Term in years
                <input
                  type="number"
                  required
                  min={1}
                  max={30}
                  name="years"
                  defaultValue={5}
                />
              </label>
            </div>
            <label>
              Find available equipment
              <input
                type="search"
                placeholder="ID, type, model or serial"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <div className="row">
              <button
                type="button"
                disabled={!matches.length}
                onClick={() => toggle(matches, !all)}
              >
                {all ? "Deselect" : "Select all"} ({matches.length})
              </button>
              <button
                type="button"
                disabled={!picked.size}
                onClick={() => set(new Map())}
              >
                Clear selection
              </button>
            </div>
            <div className="pickList">
              {matches.map((a) => (
                <label key={keyOf(a)}>
                  <input
                    type="checkbox"
                    checked={picked.has(keyOf(a))}
                    onChange={(e) => toggle([a], e.target.checked)}
                  />
                  <span>
                    {a.label}
                    <small>
                      {keyOf(a)} · {machineType(a.profile)} {a.serial}
                    </small>
                  </span>
                </label>
              ))}
              {!matches.length && <p>No matching available equipment.</p>}
            </div>
            <button type="submit" className="primary" disabled={!picked.size}>
              {busy ? "Assigning…" : "Assign selected (" + picked.size + ")"}
            </button>
          </fieldset>
          {message && (
            <p role="status" style={{ whiteSpace: "pre-line" }}>
              {message}
            </p>
          )}
        </form>
      </dialog>
    </>
  );
}
