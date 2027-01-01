export const tenant = import.meta.env.VITE_TENANT || "demo";
export type RequestApi = (path: string, data?: unknown) => Promise<any>;
export function client(token: string, expired: () => void): RequestApi {
  return async (path, data) => {
    const response = await fetch("/api/" + path, {
      method: data ? "POST" : "GET",
      cache: "no-store",
      signal:
        path === "portfolio"
          ? AbortSignal.timeout(30000)
          : path === "server-health"
            ? AbortSignal.timeout(8000)
            : undefined,
      headers: {
        "Content-Type": "application/json",
        "X-Tenant": tenant,
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(data),
    });
    if (response.status === 401 && token) expired();
    const result = await response.json();
    if (!response.ok)
      throw Object.assign(
        Error(
          Array.isArray(result.detail)
            ? result.detail.map((e: any) => e.msg).join(", ")
            : result.detail || "Request failed",
        ),
        { status: response.status },
      );
    return result;
  };
}
export type Company = {
  uid: string;
  role: "customer" | "financier" | "dealer";
  dealer?: string | null;
  name: string;
  email: string;
  phone: string;
  contact: string;
  address: string;
};
export type Lease = {
  customer?: string;
  financier?: string;
  start?: string;
  daily?: number;
  at_buyback?: number;
  due?: string;
  years?: number;
  outcome?: string;
  revision?: string;
};
export type Review = {
  source: string;
  priority: string;
  facts: string[];
  percent: number | null;
  remaining: number | null;
  hours: number;
};
type Entry<T> = { ts: number; id: string; body: T };
export type Asset = {
  factory: string;
  machine: string;
  profile: string;
  label: string;
  make?: string;
  model?: string;
  serial?: string;
  idle: number;
  run: number;
  hours: number;
  lease_hours: number | null;
  state: string;
  health: number | null;
  remaining: number | null;
  percent: number | null;
  last_seen?: number;
  start?: string;
  daily?: number;
  at_buyback?: number;
  due?: string;
  outcome: string;
  config: {
    label?: string;
    make?: string;
    model?: string;
    serial?: string;
    rated?: number;
    initial?: number;
    sensors?: Record<string, number | null> | null;
  };
  lease: Lease;
  metrics: Record<string, number>;
  limits: Record<string, number>;
  missing: string[];
  history: Entry<Lease>[];
  reviews: Entry<Review>[];
};
export type Data = {
  discoveries: {
    factory: string;
    machine: string;
    device_id: string;
    profile: string;
    first_seen: number;
  }[];
  role: "dealer" | "demo" | "admin" | "developer" | "customer" | "financier";
  organisation?: Company;
  organisations: Company[];
  assets: Asset[];
  archived: {
    machine: string;
    factory: string;
    profile: string;
    revision: string;
  }[];
};
export const keyOf = (a: Asset) => a.factory + "/" + a.machine;
export const num = (n?: number | null, suffix = "") =>
  n == null
    ? "—"
    : n.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + suffix;
export const display = (s: string) => s.replaceAll("_", " ");
export const today = () => new Date().toISOString().slice(0, 10);

export const machineType = (key: string) =>
  key.toLowerCase() === "cnc"
    ? "CNC"
    : key.replace(/[_-]/g, " ").replace(/\b\w/g, (s) => s.toUpperCase());
export const unassigned = "unassigned";
export const customerOf = (a: Asset) => a.lease?.customer || unassigned;
