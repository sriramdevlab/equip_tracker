import { useEffect, useRef, useState } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LocateFixed, Minus, Plus, Layers } from "lucide-react";

// Geographic locations are WGS84 degrees. Pixel conversion belongs only to Leaflet.
export interface MachinePoint {
  id: string;
  latitude: number;
  longitude: number;
  source: "illustrative" | "gps";
  title: string;
  color: string;
}

const streets =
  import.meta.env.VITE_OSM_TILE_URL ||
  "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const india = L.latLngBounds([7.8, 68], [35.3, 97]);
function fit(map: L.Map) {
  const narrow = map.getSize().x < 650;
  map.fitBounds(india, {
    paddingTopLeft: [20, 64],
    paddingBottomRight: narrow ? [20, 104] : [106, 42],
    animate: false,
  });
}

export default function IndiaBase({
  points,
  selected,
  choose,
  locate,
}: {
  points: MachinePoint[];
  selected: string;
  choose: (id: string) => void;
  locate: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const [local, setLocal] = useState(false);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    const m = L.map(container.current!, {
      zoomControl: false,
      attributionControl: false,
      zoomSnap: 0.1,
      zoomDelta: 1,
      minZoom: 1,
      maxZoom: 18,
      worldCopyJump: true,
    });
    map.current = m;
    const update = () => setZoom(m.getZoom());
    m.on("zoomend", update);
    fit(m);
    update();
    const observer = new ResizeObserver(() => m.invalidateSize({ pan: false }));
    observer.observe(container.current!);
    return () => {
      observer.disconnect();
      m.remove();
      map.current = null;
      markers.current.clear();
    };
  }, []);
  useEffect(() => {
    const m = map.current!;
    if (local) {
      const outline = L.imageOverlay(
        "/india.svg",
        [
          [39 - 710 / 21, 66],
          [39, 99],
        ],
        { interactive: false },
      ).addTo(m);
      fit(m);
      return () => {
        outline.remove();
      };
    }
    let failures = 0;
    const tiles = L.tileLayer(streets, {
      maxZoom: 18,
      referrerPolicy: "strict-origin-when-cross-origin",
      updateWhenIdle: true,
      keepBuffer: 1,
    });
    const fallback = () => {
      if (++failures >= 4) {
        setFailed(true);
        setLocal(true);
      }
    };
    tiles.on("tileerror", fallback).addTo(m);
    return () => {
      tiles.off("tileerror", fallback);
      tiles.remove();
    };
  }, [local]);
  useEffect(() => {
    const m = map.current!;
    const ids = new Set(points.map((p) => p.id));
    markers.current.forEach((mark, id) => {
      if (!ids.has(id)) {
        mark.remove();
        markers.current.delete(id);
      }
    });
    for (const p of points) {
      const position = L.latLng(p.latitude, p.longitude);
      let mark = markers.current.get(p.id);
      if (!mark) {
        const icon = L.divIcon({
          className: "geoMarker",
          iconSize: [26, 32],
          iconAnchor: [13, 29],
          html: "<span></span>",
        });
        mark = L.marker(position, {
          icon,
          keyboard: true,
          riseOnHover: true,
        }).addTo(m);
        mark.on("click", () => choose(p.id));
        markers.current.set(p.id, mark);
      }
      mark.setLatLng(position).setZIndexOffset(selected === p.id ? 1200 : 0);
      const el = mark.getElement()!;
      el.style.setProperty("--pin", p.color);
      el.classList.toggle("isSelected", selected === p.id);
      el.title = p.title;
      el.setAttribute("aria-label", p.title);
      el.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          choose(p.id);
        }
      };
    }
  }, [points, selected, choose]);
  useEffect(() => {
    const mark = markers.current.get(locate);
    if (mark && locate) map.current?.panTo(mark.getLatLng());
  }, [locate]);
  return (
    <>
      <div
        className="mapLayer"
        ref={container}
        role="region"
        aria-label="India equipment locations"
      />
      <div className="geoTools">
        <button
          aria-label="Fit India"
          title="Fit India"
          onClick={() => fit(map.current!)}
        >
          <LocateFixed size={18} />
        </button>
        <button
          aria-label="Zoom in"
          disabled={zoom >= 18}
          onClick={() => map.current?.zoomIn()}
        >
          <Plus size={18} />
        </button>
        <button
          aria-label="Zoom out"
          disabled={zoom <= 1}
          onClick={() => map.current?.zoomOut()}
        >
          <Minus size={18} />
        </button>
        <button
          aria-label={local ? "Show street map" : "Show offline map"}
          title={local ? "Show street map" : "Show offline map"}
          aria-pressed={local}
          onClick={() => {
            setFailed(false);
            setLocal(!local);
          }}
        >
          <Layers size={18} />
        </button>
      </div>
      <div className="mapCredit">
        {local ? (
          <>
            {failed ? "Street tiles unavailable · " : ""}
            <a
              href="https://github.com/datameet/maps/tree/master/Country"
              target="_blank"
              rel="noreferrer"
            >
              DataMeet India · CC0
            </a>
          </>
        ) : (
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © OpenStreetMap contributors
          </a>
        )}
      </div>
    </>
  );
}
