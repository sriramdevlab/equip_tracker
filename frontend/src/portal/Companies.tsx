import { useState } from "react";
import { Pencil, ChevronRight, Plus } from "lucide-react";
import { Company, Data, machineType, customerOf, unassigned } from "./api";
export type Save = (path: string, body: unknown) => Promise<boolean>;

export function ProfileForm({
  company,
  role,
  save,
  self = false,
  dealers = [],
  defaultDealer,
  close,
}: {
  company?: Company;
  role: Company["role"];
  save: Save;
  self?: boolean;
  dealers?: Company[];
  defaultDealer?: string;
  close?: () => void;
}) {
  const [busy, wait] = useState(false);
  return (
    <form
      className="card profileForm"
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        if (fields.dealer === "") fields.dealer = null;
        wait(true);
        const ok = await save(
          self
            ? "profile"
            : company
              ? "organisations/" + company.uid
              : "organisations",
          company ? fields : { ...fields, role },
        );
        wait(false);
        if (ok) close?.();
      }}
    >
      <h2>{self ? "Company details" : (company ? "Edit " : "New ") + role}</h2>
      <label>
        Company name
        <input
          name="name"
          required
          maxLength={100}
          defaultValue={company?.name}
        />
      </label>
      {role === "customer" && !self && (
        <label>
          Dealer
          <select
            name="dealer"
            defaultValue={company?.dealer || defaultDealer || ""}
          >
            <option value="">Direct customer (no dealer)</option>
            {dealers.map((d) => (
              <option key={d.uid} value={d.uid}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Contact person
          <input
            name="contact"
            maxLength={100}
            defaultValue={company?.contact}
          />
        </label>
        <label>
          Phone
          <input
            type="tel"
            name="phone"
            maxLength={30}
            defaultValue={company?.phone}
          />
        </label>
      </div>
      <label>
        Address
        <textarea
          name="address"
          maxLength={300}
          defaultValue={company?.address}
        />
      </label>
      <label>
        Login email
        <input
          type="email"
          required
          name="email"
          disabled={!!company}
          defaultValue={company?.email}
        />
      </label>
      {!company && (
        <label>
          Account password
          <input
            type="password"
            minLength={10}
            maxLength={128}
            required
            autoComplete="new-password"
            name="password"
            placeholder="At least 10 characters"
          />
        </label>
      )}
      <div className="row">
        <button className="primary" disabled={busy}>
          {busy
            ? "Saving…"
            : company
              ? "Save profile"
              : "Create profile & login"}
        </button>
        {close && (
          <button type="button" onClick={close}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export default function Companies({
  role,
  data,
  save,
  open,
  maintenance = false,
}: {
  role: Company["role"];
  data: Data;
  save: Save;
  open: (uid: string) => void;
  maintenance?: boolean;
}) {
  const [editing, edit] = useState<Company | null | undefined>();
  const [query, search] = useState("");
  const list = data.organisations
    .filter((c) => c.role === role)
    .sort((a, b) => a.name.localeCompare(b.name));
  const groups = list.map((c) => ({
    uid: c.uid,
    name: c.name,
    email: c.email,
    company: c as Company | undefined,
  }));
  if (
    role === "customer" &&
    data.assets.some((a) => customerOf(a) === unassigned)
  )
    groups.push({
      uid: unassigned,
      name: "Unassigned equipment",
      email: "Axon inventory",
      company: undefined,
    });
  const visible = groups.filter((c) =>
    (c.name + " " + c.email).toLowerCase().includes(query.toLowerCase()),
  );
  if (editing !== undefined)
    return (
      <ProfileForm
        dealers={data.organisations.filter((c) => c.role === "dealer")}
        company={editing || undefined}
        role={role}
        save={save}
        close={() => edit(undefined)}
      />
    );
  return (
    <section className="card directory">
      <div className="row">
        <h2>
          {maintenance
            ? "Choose a customer"
            : role === "customer"
              ? "Customer accounts"
              : "Finance partners"}
        </h2>
        <input
          aria-label="Search companies"
          className="search"
          placeholder="Search company or email"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {!maintenance && data.role === "admin" && (
          <button className="primary" onClick={() => edit(null)}>
            <Plus size={16} />
            New {role}
          </button>
        )}
      </div>
      {visible.map((c) => {
        const assets = data.assets.filter((a) =>
          role === "customer"
            ? customerOf(a) === c.uid
            : a.lease.financier === c.uid,
        );
        return (
          <div key={c.uid} className="org">
            <button className="companyRow" onClick={() => open(c.uid)}>
              <span className="avatar">{c.name[0].toUpperCase()}</span>
              <span>
                <strong>{c.name}</strong>
                <small>{c.email}</small>
                {role === "customer" && c.company && (
                  <small>
                    {data.organisations.find((d) => d.uid === c.company?.dealer)
                      ?.name || "Direct customer"}
                  </small>
                )}
              </span>
              <span className="types">
                {Array.from(
                  new Set(assets.map((a) => machineType(a.profile))),
                ).join(" · ")}
              </span>
              <span>
                {assets.length} assets
                <small>
                  {assets.filter((a) => a.state !== "offline").length} online
                </small>
              </span>
              <ChevronRight size={17} />
            </button>
            {c.company && !maintenance && data.role === "admin" && (
              <button
                aria-label={"Edit " + c.name}
                onClick={() => edit(c.company)}
              >
                <Pencil size={15} /> Edit
              </button>
            )}
          </div>
        );
      })}
      {!visible.length && (
        <p>
          {query
            ? "No matching accounts."
            : "Create a profile to assign equipment."}
        </p>
      )}
    </section>
  );
}
