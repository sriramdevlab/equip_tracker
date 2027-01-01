import { useEffect, useState } from "react";
import { Company, RequestApi } from "./api";
import { ProfileForm, Save } from "./Companies";
type Account = {
  uid: string;
  name?: string;
  email?: string;
  role: string;
  active: boolean;
  self: boolean;
};
export default function Users({
  api,
  save,
  companies,
  nav,
  open,
}: {
  api: RequestApi;
  save: Save;
  companies: Company[];
  open: (uid: string) => void;
  nav: (i: number) => void;
}) {
  const [role, choose] = useState<Company["role"] | "developer" | "">("");
  const dealers = companies.filter((c) => c.role === "dealer");
  const [rows, set] = useState<Account[]>([]),
    [error, fail] = useState(""),
    [query, filter] = useState(""),
    [busy, wait] = useState(false);
  async function load() {
    try {
      set(await api("users"));
      fail("");
    } catch (e) {
      fail(String(e));
    }
  }
  useEffect(() => {
    load();
  }, [api]);
  async function toggle(user: Account) {
    if (
      user.active &&
      !confirm("Disable portal access for " + (user.email || user.name) + "?")
    )
      return;
    wait(true);
    try {
      await api("users/" + user.uid, { active: !user.active });
      await load();
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="card overflow-auto">
      <label>
        Create login
        <select
          value={role}
          onChange={(e) => choose(e.target.value as typeof role)}
        >
          <option value="">Choose account role</option>
          <option value="dealer">Dealer</option>
          <option value="customer">Customer</option>
          <option value="financier">Financier</option>
          <option value="developer">Developer</option>
        </select>
      </label>
      {role === "developer" ? (
        <button onClick={() => nav(9)}>
          Open developer account creation →
        </button>
      ) : (
        role && (
          <ProfileForm
            key={role}
            role={role}
            dealers={dealers}
            save={async (path, body) => {
              const ok = await save(path, body);
              if (ok) await load();
              return ok;
            }}
            close={() => choose("")}
          />
        )
      )}
      <h2 className="mt-5">Portal accounts</h2>
      <div className="row">
        <input
          className="search"
          placeholder="Search users or roles"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        <button onClick={() => nav(1)}>Customers</button>
        <button onClick={() => nav(2)}>Financiers</button>
        <button onClick={() => nav(9)}>Developers</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <table>
        <thead>
          <tr>
            <th>Login email</th>
            <th>Organisation</th>
            <th>Role</th>
            <th>Dealer</th>
            <th>Status</th>
            <th>Access</th>
          </tr>
        </thead>
        <tbody>
          {rows
            .filter((u) =>
              [u.email, u.name, u.role]
                .join(" ")
                .toLowerCase()
                .includes(query.toLowerCase()),
            )
            .map((u) => (
              <tr key={u.uid}>
                <td>
                  {u.email || u.uid}
                  {u.self ? " (you)" : ""}
                </td>
                <td>
                  {u.role === "dealer" ? (
                    u.name
                  ) : u.name ? (
                    <button className="companyLink" onClick={() => open(u.uid)}>
                      {u.name}
                    </button>
                  ) : (
                    "Axon"
                  )}
                </td>
                <td className="capitalize">{u.role}</td>
                <td>
                  {u.role === "customer" && u.name ? (
                    <select
                      aria-label={"Dealer for " + u.name}
                      disabled={busy}
                      value={
                        companies.find((c) => c.uid === u.uid)?.dealer || ""
                      }
                      onChange={async (e) => {
                        const dealer = e.target.value || null;
                        if (
                          !confirm("Change dealer access for " + u.name + "?")
                        )
                          return;
                        wait(true);
                        try {
                          await save("organisations/" + u.uid, {
                            name: u.name,
                            dealer,
                          });
                        } finally {
                          wait(false);
                        }
                      }}
                    >
                      <option value="">Direct customer</option>
                      {dealers.map((d) => (
                        <option key={d.uid} value={d.uid}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  <span className={"pill " + (u.active ? "running" : "")}>
                    {u.active ? "Active" : "Disabled"}
                  </span>
                </td>
                <td>
                  {u.role === "admin" ? (
                    "Protected"
                  ) : (
                    <button disabled={busy} onClick={() => toggle(u)}>
                      {u.active ? "Disable" : "Enable"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </section>
  );
}
