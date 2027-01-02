import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  FileUp,
  Info,
  Eye,
  Trash2,
  CheckCircle2,
} from "lucide-react";
import { RequestApi } from "./api";
import "./lease-documents.css";

type Flags = Record<"msme" | "high" | "used" | "debt" | "collateral", boolean>;
type Slot = {
  key: string;
  section: number;
  label: string;
  hint: string;
  required: boolean | keyof Flags;
  types: string[];
  entities: string;
  show: keyof Flags | "";
};
export type Rules = { slots: Slot[]; sections: string[]; entities: string[] };
type Entry = {
  ref?: string;
  file?: File;
  error?: string;
  prior?: boolean;
  correction?: string;
};
type Entries = Record<string, Entry>;
const defaults: Flags = {
  msme: false,
  high: false,
  used: false,
  debt: false,
  collateral: false,
};
const tip =
  "Download original, machine-readable PDFs directly from your bank and GST portals. Scanned photos and screenshots can delay verification.";
const fileTypes: Record<string, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPG",
  "image/png": "PNG",
};
const category = (key: string) => key.split("-")[0];
const decode = (v: { content: string; mime?: string }) =>
  new Blob([Uint8Array.from(atob(v.content), (x) => x.charCodeAt(0))], {
    type: v.mime || "application/pdf",
  });
export async function encode(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}

export function useDocuments(
  api: RequestApi,
  uid: string,
  selected: string,
  mode = "full",
) {
  const [rules, setRules] = useState<Rules>({
    slots: [],
    sections: [],
    entities: [],
  });
  const [entity, setEntity] = useState(""),
    [price, setPrice] = useState(0),
    [options, setOptions] = useState(defaults);
  const [entries, setEntries] = useState<Entries>({});
  const session = useRef(0);
  const flags = {
    ...options,
    high: price > 20000000 || options.high || options.collateral,
  };
  const slots = rules.slots.filter(
    (s) =>
      (mode === "full" ||
        ["quote", "spec"].includes(s.key) ||
        (mode === "refresh" &&
          ["bank", "returns", "itr", "audit", "debt"].includes(s.key))) &&
      s.entities.includes(String(rules.entities.indexOf(entity))) &&
      (!s.show || flags[s.show]),
  );
  if (mode === "refresh") {
    for (let i = 0; i < slots.length; i++) {
      const hint: Record<string, string> = {
        bank: "Updated statements for the last 6–12 months",
        returns: "Latest GSTR-3B returns",
        itr: "Latest ITR and computation of income",
        audit: "Latest audited financial statements",
        debt: "Current statements of account or a declaration of no active debt",
      };
      if (hint[slots[i].key])
        slots[i] = { ...slots[i], hint: hint[slots[i].key] };
    }
  }
  const mandatory = (s: Slot) =>
    mode === "refresh"
      ? true
      : typeof s.required === "boolean"
        ? s.required
        : flags[s.required];
  const visible = Object.entries(entries).filter(([k]) =>
    slots.some((s) => s.key === category(k)),
  );
  const files = Object.fromEntries(
    visible.filter(([, v]) => v.ref).map(([k, v]) => [k, v.ref!]),
  );
  const uploaded = (s: Slot) =>
    Object.keys(files).some((k) => category(k) === s.key);
  const required = slots.filter(mandatory),
    done = required.filter(uploaded).length;
  const complete =
    !!uid &&
    required.length > 0 &&
    done === required.length &&
    visible.every(([, v]) => v.ref);
  const discard = (customer: string, ref: string) =>
    api("applications/uploads/" + customer + "/" + ref + "/remove", {}).catch(
      () => {},
    );
  function reset(
    item?: {
      request: { company: Record<string, string>; price: number };
      files: Record<string, string>;
      options?: Flags;
      reviews?: Record<string, { status: string; comment: string }>;
    },
    submitted = false,
  ) {
    session.current++;
    for (const [key, v] of Object.entries(entries))
      if (v.ref && !v.prior && !(submitted && files[key]))
        void discard(uid, v.ref);
    const value = item?.request.company.entity || "";
    setEntity(rules.entities.includes(value) ? value : "");
    setPrice(item?.request.price || 0);
    setOptions({ ...defaults, ...item?.options });
    setEntries(
      Object.fromEntries(
        Object.entries(item?.files || {}).map(([key, ref]) => [
          key,
          {
            ref,
            prior: true,
            correction:
              item?.reviews?.[key]?.status === "Changes needed"
                ? item.reviews[key].comment
                : undefined,
          },
        ]),
      ),
    );
  }
  function remove(key: string) {
    const v = entries[key];
    if (v.ref && !v.prior) void discard(uid, v.ref);
    setEntries((old) => {
      const next = { ...old };
      delete next[key];
      return next;
    });
  }
  async function upload(slot: Slot, file: File) {
    const token = session.current;
    const key =
      slot.key + "-" + crypto.getRandomValues(new Uint32Array(2)).join("");
    function update(entry: Entry) {
      if (token === session.current)
        setEntries((old) => ({ ...old, [key]: entry }));
    }
    try {
      if (!file.size || file.size > 10 * 1024 * 1024)
        throw Error("Choose a non-empty file up to 10 MB.");
      if (!slot.types.includes(file.type))
        throw Error(
          "Choose " + slot.types.map((t) => fileTypes[t]).join(" or ") + ".",
        );
      update({ file });
      const { ref } = await api("applications/uploads", {
        customer: uid,
        kind: slot.key,
        mime: file.type,
        content: await encode(file),
      });
      if (token !== session.current) {
        void discard(uid, ref);
        return;
      }
      update({ ref, file });
    } catch (e) {
      update({ error: String(e).replace(/^Error: /, ""), file });
    }
  }
  async function preview(key: string) {
    const entry = entries[key];
    return (
      entry.file ||
      decode(await api("applications/" + selected + "/files/" + key))
    );
  }
  return {
    mode,
    rules,
    setRules,
    entity,
    setEntity,
    price,
    setPrice,
    flags,
    setOptions,
    slots,
    mandatory,
    uploaded,
    visible,
    done,
    total: required.length,
    complete,
    files,
    reset,
    remove,
    upload,
    preview,
    uid,
  };
}

export default function LeaseDocuments({
  docs,
  busy,
}: {
  docs: ReturnType<typeof useDocuments>;
  busy: boolean;
}) {
  const { rules, slots, flags, mandatory, uploaded, visible, done, total } =
    docs;
  const [preview, setPreview] = useState<Blob>(),
    [failure, setFailure] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!preview) return;
    const u = URL.createObjectURL(preview);
    setUrl(u);
    dialog.current?.showModal();
    return () => URL.revokeObjectURL(u);
  }, [preview]);
  function toggle(key: keyof Flags, label: string, locked = false) {
    return (
      <label className="docToggle">
        <input
          type="checkbox"
          checked={flags[key]}
          disabled={locked || busy}
          onChange={(e) => {
            const value = e.target.checked;
            docs.setOptions((old) => ({
              ...old,
              [key]: value,
              ...(key === "high" && !value ? { collateral: false } : {}),
            }));
          }}
        />
        {label}
      </label>
    );
  }
  return (
    <div className="leaseDocs">
      {docs.mode === "full" && (
        <div className="docChoices">
          {toggle("msme", "Applying for MSME classification")}
          {toggle(
            "high",
            "Lease value exceeds ₹2 crore or requires collateral",
            docs.price > 20000000,
          )}
          {flags.high && toggle("collateral", "Collateral is being pledged")}
          {toggle("debt", "Existing loans or leases are active")}
          {toggle("used", "Used or refurbished machinery")}
        </div>
      )}
      {!docs.entity ? (
        <p>Select a business type to see the document checklist.</p>
      ) : (
        <>
          <div className="docProgress">
            <strong aria-live="polite">
              {done} / {total} Required Uploaded
            </strong>
            <span>10 MB max per file</span>
            <progress
              value={done}
              max={total}
              aria-label="Required documents uploaded"
            />
          </div>
          <div className="docTip">
            <Info size={17} />
            <span>
              {tip} You can add several files per document. Use sample documents
              for this demo. Pending drafts expire in 24 hours.
            </span>
          </div>
          {rules.sections.map((title, i) => {
            const group = slots.filter((s) => s.section === i);
            if (!group.length) return null;
            const must = group.filter(mandatory);
            return (
              <details
                key={title}
                open={i === slots[0]?.section}
                className="docSection"
              >
                <summary>
                  <ChevronDown size={17} />
                  <span>
                    {i + 1}. {title}
                  </span>
                  <b>
                    {must.filter(uploaded).length} / {must.length}
                  </b>
                </summary>
                {group.map((s) => {
                  const list = visible.filter(([k]) => category(k) === s.key);
                  const error = list.some(([, v]) => v.error),
                    loading = list.some(([, v]) => !v.error && !v.ref);
                  const status = error
                    ? "Error"
                    : loading
                      ? "Uploading…"
                      : uploaded(s)
                        ? "Uploaded"
                        : "Pending";
                  return (
                    <div key={s.key} className="docSlot">
                      <div>
                        <strong>{s.label}</strong>{" "}
                        <small>{mandatory(s) ? "Required" : "Optional"}</small>
                        {s.hint && (
                          <div className="docHint">
                            {s.hint}{" "}
                            {i === 2 && (
                              <span
                                className="docHelp"
                                tabIndex={0}
                                aria-label={tip}
                              >
                                <Info size={14} />
                                <span role="tooltip">{tip}</span>
                              </span>
                            )}
                          </div>
                        )}
                        <div
                          role="status"
                          className={
                            "docState " +
                            (error ? "bad" : uploaded(s) ? "ok" : "")
                          }
                        >
                          {status === "Uploaded" && <CheckCircle2 size={14} />}
                          {status}
                        </div>
                      </div>
                      <label
                        className="docDrop"
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (!busy && docs.uid)
                            for (const file of Array.from(e.dataTransfer.files))
                              void docs.upload(s, file);
                        }}
                      >
                        <input
                          type="file"
                          aria-label={s.label}
                          disabled={busy || !docs.uid}
                          multiple
                          accept={s.types.join(",")}
                          onChange={(e) => {
                            for (const file of Array.from(e.target.files || []))
                              void docs.upload(s, file);
                            e.target.value = "";
                          }}
                        />
                        <FileUp size={17} />{" "}
                        {docs.uid ? "Drop or browse" : "Customer required"}
                        <small>
                          {s.types.map((t) => fileTypes[t]).join(" · ")}
                        </small>
                      </label>
                      {list.map(([k, v]) => (
                        <div className="docFile" key={k}>
                          <span>
                            {v.file?.name || "Previously uploaded file"}{" "}
                            {v.correction && (
                              <em>Replace this file · {v.correction}</em>
                            )}
                            {v.error && <em role="alert">{v.error}</em>}
                          </span>
                          {v.ref && (
                            <button
                              type="button"
                              onClick={async () => {
                                setFailure("");
                                try {
                                  setPreview(await docs.preview(k));
                                } catch {
                                  setFailure(
                                    "Preview unavailable. Please try again.",
                                  );
                                }
                              }}
                            >
                              <Eye size={15} /> Preview
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy || (!v.ref && !v.error)}
                            onClick={() => docs.remove(k)}
                          >
                            <Trash2 size={15} /> Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </details>
            );
          })}
          {failure && <div role="alert">{failure}</div>}
          <dialog
            ref={dialog}
            onClose={() => {
              setPreview(undefined);
              setUrl("");
            }}
            aria-label="Document preview"
          >
            <button type="button" onClick={() => dialog.current?.close()}>
              Close preview
            </button>
            {url &&
              (preview?.type === "application/pdf" ? (
                <iframe title="PDF preview" src={url} />
              ) : (
                <img alt="Uploaded document" src={url} />
              ))}
          </dialog>
        </>
      )}
    </div>
  );
}
