import { createRoot } from "react-dom/client";
import { createClient } from "@supabase/supabase-js";
import { useState, useEffect } from "react";
import { Activity } from "lucide-react";
import { client } from "./portal/api";
import Portal from "./portal/Portal";
import "./style.css";
import "./portal/portal.css";

const env = import.meta.env;
const auth = env.VITE_SUPABASE_URL
  ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY).auth
  : null;
function App() {
  const [token, set] = useState(
    auth ? "" : sessionStorage.getItem("axonSession") || "",
  );
  const [first, setup] = useState<boolean | null>(auth ? false : null);
  const [error, fail] = useState(""),
    [busy, wait] = useState(false);
  function logout() {
    if (auth) void auth.signOut();
    else void client(token, () => {})("logout", {}).catch(() => {});
    sessionStorage.removeItem("axonSession");
    set("");
  }
  useEffect(() => {
    if (auth) {
      const sub = auth.onAuthStateChange((_, session) =>
        set(session?.access_token || ""),
      );
      return () => sub.data.subscription.unsubscribe();
    }
    let stopped = false;
    let timer: number;
    async function init() {
      try {
        const result = await client("", () => {})("setup");
        if (!stopped) {
          setup(result.first);
          fail("");
        }
      } catch {
        if (!stopped) {
          fail("Waiting for the portal server…");
          timer = window.setTimeout(init, 3000);
        }
      }
    }
    init();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  if (token) return <Portal token={token} logout={logout} />;
  return (
    <div className="login">
      <div className="intro">
        <div className="brand">
          <Activity />
          Axon
        </div>
        <h1>
          Equipment leasing
          <br /> & fleet intelligence
        </h1>
        <p>
          Track operating hours, asset condition and buyback dates across your
          portfolio.
        </p>
      </div>
      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          fail("");
          const data = new FormData(e.currentTarget);
          const credentials = {
            email: String(data.get("email")).trim(),
            password: String(data.get("password")),
          };
          try {
            if (auth) {
              const { error } = await auth.signInWithPassword(credentials);
              if (error) throw error;
            } else {
              const api = client("", () => {});
              if (first) {
                await api("setup", credentials);
                setup(false);
              }
              const session = await api("login", credentials);
              sessionStorage.setItem("axonSession", session.token);
              set(session.token);
            }
          } catch (e) {
            fail(String(e));
          } finally {
            wait(false);
          }
        }}
      >
        <small>AXON / EQUIPMENT PORTAL</small>
        <h1>{first ? "Create Axon admin" : "Sign in"}</h1>
        <p>
          {first
            ? "Set the first administrator credentials for this local portal."
            : "Use the account provided by your Axon administrator."}
        </p>
        <label>
          Email address
          <input required type="email" name="email" autoComplete="username" />
        </label>
        <label>
          Password
          <input
            required
            type="password"
            name="password"
            minLength={first ? 10 : 1}
            placeholder={first ? "At least 10 characters" : ""}
            autoComplete={first ? "new-password" : "current-password"}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy || first === null}>
          {busy ? "Please wait…" : first ? "Create account" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
