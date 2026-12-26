import { useState } from "react";
import { Company, Data } from "./api";
export type Save = (path: string, body: unknown) => Promise<boolean>;
export default function Companies({
  role,
  data,
  save,
}: {
  role: Company["role"];
  data: Data;
  save: Save;
}) {
  const [selected, choose] = useState<Company | undefined>();
  const title = role === "customer" ? "customer" : "financier";
  return (
    <div className="columns">
      <section className="card">
        <div className="row">
          <h2>Organisation profiles</h2>
          <button onClick={() => choose(undefined)}>+ New {title}</button>
        </div>
        {data.organisations
          .filter((c) => c.role === role)
          .map((c) => (
            <button key={c.uid} className="org" onClick={() => choose(c)}>
              <span>
                {c.name}
                <small>{c.email}</small>
              </span>
              <b>
                {data.assets.filter((a) => a.lease[role] === c.uid).length}{" "}
                assets
              </b>
            </button>
          ))}
        {!data.organisations.some((c) => c.role === role) && (
          <p>No profiles yet. Create one to assign equipment.</p>
        )}
      </section>
      <form
        className="card"
        key={selected?.uid || role}
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (
            await save(
              selected ? "organisations/" + selected.uid : "organisations",
              { role, ...Object.fromEntries(new FormData(form)) },
            )
          ) {
            form.reset();
            choose(undefined);
          }
        }}
      >
        <h2>
          {selected ? "Edit" : "Create"} {title}
        </h2>
        <label>
          Organisation name
          <input
            name="name"
            required
            maxLength={100}
            defaultValue={selected?.name}
          />
        </label>
        <label>
          Contact person
          <input name="contact" defaultValue={selected?.contact} />
        </label>
        <label>
          Phone
          <input name="phone" defaultValue={selected?.phone} />
        </label>
        <label>
          Address
          <textarea name="address" defaultValue={selected?.address} />
        </label>
        <label>
          Login email
          <input
            type="email"
            name="email"
            required
            disabled={!!selected}
            defaultValue={selected?.email}
          />
        </label>
        {!selected && (
          <label>
            Account password
            <input
              name="password"
              type="password"
              minLength={10}
              maxLength={128}
              required
              autoComplete="new-password"
              placeholder="At least 10 characters"
            />
          </label>
        )}
        <button className="primary">
          {selected ? "Save profile" : "Create profile & login"}
        </button>
      </form>
    </div>
  );
}
