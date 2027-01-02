import { useEffect, useState, useRef } from "react";
import {
  Eye,
  Download,
  CheckCircle2,
  Clock3,
  MessageSquare,
  FileText,
  X,
  ShieldCheck,
} from "lucide-react";
import { Rules } from "./LeaseDocuments";
import { RequestApi } from "./api";
import "./document-review.css";

type Status = "Pending" | "Approved" | "Changes needed";
export type Review = {
  status: Status;
  comment: string;
  at: number;
  actor: string;
};
type Request = {
  id: string;
  files: Record<string, string>;
  reviews?: Record<string, Review>;
  stage: string;
};
const states = ["All", "Pending", "Changes needed", "Approved"] as const;
export function DocumentReview({
  item,
  rules,
  active,
  busy,
  save,
  api,
  download,
}: {
  item: Request;
  rules: Rules;
  active: boolean;
  busy: boolean;
  api: RequestApi;
  save: (key: string, status: Status, comment: string) => Promise<boolean>;
  download: (key: string) => void;
}) {
  const [filter, setFilter] = useState<(typeof states)[number]>("All");
  const [open, select] = useState(""),
    [note, write] = useState(""),
    [url, show] = useState(""),
    [mime, type] = useState(""),
    [error, fail] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const rows = Object.keys(item.files)
    .map((key) => {
      const group = key.split("-")[0];
      const slot = rules.slots.find((s) => s.key === group);
      const siblings = Object.keys(item.files).filter(
        (k) => k.split("-")[0] === group,
      );
      const label =
        (slot?.label || "Supporting document") +
        (siblings.length > 1 ? " · File " + (siblings.indexOf(key) + 1) : "");
      const review = item.reviews?.[key];
      return {
        key,
        label,
        section: slot?.section ?? 5,
        review,
        status: review?.status || "Pending",
      };
    })
    .sort((a, b) => a.section - b.section);
  const selected = rows.find((r) => r.key === open);
  const count = (s: (typeof states)[number]) =>
    rows.filter((r) => s === "All" || s === r.status).length;
  const approved = count("Approved"),
    flagged = count("Changes needed");
  useEffect(() => {
    if (!open) return;
    let alive = true,
      src = "";
    dialog.current?.showModal();
    api("applications/" + item.id + "/files/" + open)
      .then((file) => {
        if (!alive) return;
        const format = file.mime || "application/pdf";
        src = URL.createObjectURL(
          new Blob(
            [Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0))],
            { type: format },
          ),
        );
        type(format);
        show(src);
      })
      .catch(() => {
        if (alive) fail("Unable to load this file. Close and try again.");
      });
    return () => {
      alive = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [open, api, item.id]);
  async function decide(status: Status) {
    fail("");
    if (status === "Changes needed" && !note.trim()) {
      fail("Tell the applicant what needs to change.");
      return;
    }
    if (await save(open, status, note.trim())) dialog.current?.close();
    else
      fail(
        "Could not save this review. Close and refresh the request before retrying.",
      );
  }
  return (
    <section className="card reviewDesk">
      <div className="reviewHead">
        <div>
          <small>
            <ShieldCheck size={16} /> MANUAL VERIFICATION
          </small>
          <h2>Document review</h2>
        </div>
        <div className="reviewCount">
          <strong>
            {approved} of {rows.length} approved
          </strong>
          <progress
            aria-label="Documents approved"
            max={rows.length || 1}
            value={approved}
          />
        </div>
      </div>
      <div className="reviewGuide">
        {active
          ? flagged
            ? "Use Request changes below to send the flagged files and comments back to the applicant."
            : approved === rows.length
              ? "All files approved. Check the company details and select an NBFC below."
              : "Open each file to approve it or request a correction. Only the customer can replace submitted files."
          : item.stage === "Changes requested"
            ? "The customer must correct the marked files and resubmit. Unchanged approvals are retained."
            : "These decisions record the document checks performed by Axon staff. Credit approval is a separate step."}
      </div>
      <div className="reviewFilters">
        {states.map((s) => (
          <button
            type="button"
            key={s}
            aria-pressed={filter === s}
            onClick={() => setFilter(s)}
          >
            {s} <b>{count(s)}</b>
          </button>
        ))}
      </div>
      {[...rules.sections, "Additional files"].map((title, i) => {
        const group = rows.filter(
          (r) => r.section === i && (filter === "All" || filter === r.status),
        );
        return group.length ? (
          <div key={i}>
            <h3>{title}</h3>
            {group.map((r) => (
              <div className="reviewLine" key={r.key}>
                <div>
                  <strong>{r.label}</strong>
                  {r.review && (
                    <small>
                      Reviewed by Axon ·{" "}
                      {new Date(r.review.at * 1000).toLocaleString("en-IN")}
                    </small>
                  )}
                  {r.review?.comment && (
                    <div className="reviewMessage">
                      <MessageSquare size={14} />
                      {r.review.comment}
                    </div>
                  )}
                </div>
                <span className="reviewPill" data-state={r.status}>
                  {r.status === "Approved" ? (
                    <CheckCircle2 size={14} />
                  ) : (
                    <Clock3 size={14} />
                  )}
                  {r.status}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    show("");
                    fail("");
                    write(r.review?.comment || "");
                    select(r.key);
                  }}
                >
                  <Eye size={16} />
                  {active ? "View & review" : "View"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={"Download " + r.label}
                  onClick={() => download(r.key)}
                >
                  <Download size={16} />
                </button>
              </div>
            ))}
          </div>
        ) : null;
      })}
      {!count(filter) && <small>No files in this view.</small>}
      <dialog
        ref={dialog}
        aria-label="Document review"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => {
          show("");
          select("");
        }}
      >
        {selected && (
          <>
            <div className="reviewHead">
              <strong>
                <FileText size={18} /> {selected.label}
              </strong>
              <button
                type="button"
                disabled={busy}
                aria-label="Close document"
                onClick={() => dialog.current?.close()}
              >
                <X size={18} />
              </button>
            </div>
            <div className="reviewBody">
              <div className="reviewSheet">
                {url ? (
                  mime === "application/pdf" ? (
                    <iframe title="Document preview" src={url} />
                  ) : (
                    <img src={url} alt={selected.label} />
                  )
                ) : (
                  !error && "Loading document…"
                )}
              </div>
              <div className="reviewSide">
                <span className="reviewPill" data-state={selected.status}>
                  {selected.status}
                </span>
                <button
                  type="button"
                  onClick={() => download(open)}
                  disabled={busy}
                >
                  <Download size={16} /> Download original
                </button>
                {active ? (
                  <>
                    <label>
                      Reviewer comment
                      <textarea
                        maxLength={600}
                        value={note}
                        onChange={(e) => write(e.target.value)}
                        placeholder="Explain any missing or incorrect information."
                      />
                    </label>
                    <small>
                      Visible to the customer and assigned NBFC. A comment is
                      required for corrections. Avoid entering ID numbers.
                    </small>
                    <button
                      type="button"
                      className="primary"
                      disabled={!url || busy}
                      onClick={() => decide("Approved")}
                    >
                      <CheckCircle2 size={16} /> Approve document
                    </button>
                    <button
                      type="button"
                      disabled={!url || busy}
                      onClick={() => decide("Changes needed")}
                    >
                      Flag for correction
                    </button>
                    <button
                      type="button"
                      disabled={busy || !url}
                      onClick={() => decide("Pending")}
                    >
                      Save as pending
                    </button>
                  </>
                ) : (
                  <p>{selected.review?.comment}</p>
                )}
                {error && <div role="alert">{error}</div>}
              </div>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
