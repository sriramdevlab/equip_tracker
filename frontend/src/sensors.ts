// Longest suffix first. Unknown sensor keys remain readable without assuming units.
const units = new Map(
  Object.entries({
    mm_s: "mm/s",
    mm_min: "mm/min",
    m3_min: "m³/min",
    l_h: "L/h",
    kmh: "km/h",
    rpm: "RPM",
    pct: "%",
    bar: "bar",
    kw: "kW",
    hz: "Hz",
    kg: "kg",
    c: "°C",
    v: "V",
    a: "A",
    m: "m",
    mm: "mm",
    kpa: "kPa",
  }).sort(([a], [b]) => b.length - a.length),
);

export function sensorLabel(key: string) {
  const title = (s: string) =>
    s.replace(/[_-]/g, " ").replace(/^./, (c) => c.toUpperCase());
  if (key === "rpm") return "RPM";
  for (const [suffix, unit] of units) {
    if (key.endsWith("_" + suffix))
      return title(key.slice(0, -suffix.length - 1)) + " (" + unit + ")";
  }
  return title(key);
}
