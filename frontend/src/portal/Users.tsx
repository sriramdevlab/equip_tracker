import { useEffect, useState } from "react";
import { RequestApi } from "./api";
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
  nav,
  open,
}: {
  api: RequestApi;
  open: (uid: string) => void;
  nav: (i: number) => void;
}) {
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
                  {u.name ? (
                    <button className="companyLink" onClick={() => open(u.uid)}>
                      {u.name}
                    </button>
                  ) : (
                    "Axon"
                  )}
                </td>
                <td className="capitalize">{u.role}</td>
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
