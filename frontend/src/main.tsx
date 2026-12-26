import { createRoot } from "react-dom/client";
import { createClient } from "@supabase/supabase-js";
import { useState, useEffect } from "react";
import Monitoring from "./Monitoring";
import "./style.css";
const env = import.meta.env;
const auth = env.VITE_SUPABASE_URL
  ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY).auth
  : null;
function App() {
  const [token, set] = useState("");
  useEffect(() => {
    auth?.onAuthStateChange((_, s) => set(s?.access_token || ""));
  }, []);
  if (auth && !token)
    return (
      <form
        className="card mx-auto mt-20 max-w-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          const { error } = await auth.signInWithPassword({
            email: String(d.get("email")),
            password: String(d.get("password")),
          });
          if (error) alert(error.message);
        }}
      >
        <h2>Sign in to Axon</h2>
        <input name="email" placeholder="Email" />
        <input name="password" type="password" placeholder="Password" />
        <button>Sign in</button>
      </form>
    );
  return (
    <Monitoring
      token={token}
      tenant={env.VITE_TENANT || "demo"}
      logout={auth ? () => auth.signOut() : undefined}
    />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
