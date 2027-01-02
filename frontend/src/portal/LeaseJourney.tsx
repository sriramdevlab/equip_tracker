import { useEffect, useRef, useState } from "react";
import {
  Check,
  Clock3,
  FileDown,
  ArrowRight,
  ShieldCheck,
  Truck,
  Radio,
} from "lucide-react";
import { Data, today } from "./api";
import { encode } from "./LeaseDocuments";
import "./lease-journey.css";

const stages = [
  ["INTAKE_QUOTE", "Quote"],
  ["DOCS_AI_CHECK", "Documents"],
  ["NBFC_PENDING", "Lender review"],
  ["NBFC_APPROVED", "Sanction"],
  ["AGREEMENTS_PENDING", "Agreements"],
  ["PROCUREMENT", "Procurement"],
  ["DEPLOYMENT_IOT", "Deployment"],
  ["ONBOARDED", "Active lease"],
];
const records: Record<string, string> = {
  sanction: "Sanction letter",
  mra: "Master rental agreement",
  schedule: "Equipment schedule / addendum",
  signed_mra: "Executed MRA",
  signed_schedule: "Signed schedule",
  po: "Purchase order",
  invoice: "Supplier invoice",
  commissioning: "Commissioning sign-off",
};
const rs = (n: number) => "₹" + n.toLocaleString("en-IN");
export type Journey = {
  progress_stage: string;
  reference?: string;
  target_date?: string;
  submitted_at?: number;
  sanction?: {
    reference: string;
    amount: number;
    months: number;
    monthly: number;
    deposit: number;
    advance: number;
    valid: string;
  };
  notice?: { email: string; portal: string };
  signature?: string;
  payment?: string;
  envelope?: string;
  po?: string;
  tracking?: string;
  records?: Record<string, string>;
  credit_valid_until?: string;
  reuse_mra?: string;
  mra_until?: string;
  exposure?: { existing: number; delta: number; total: number; limit: number };
  mode?: string;
};
export function Progress({ stage }: { stage: string }) {
  const n = stages.findIndex(([k]) => k === stage);
  if (n < 0)
    return <div className="journeyAlert">Request closed · Declined</div>;
  return (
    <ol className="journeyTrack" aria-label="Lease progress">
      {stages.map(([key, name], i) => (
        <li
          key={key}
          aria-current={n === i ? "step" : undefined}
          className={i < n ? "passed" : ""}
        >
          <b>{i < n ? <Check size={15} /> : i + 1}</b>
          {name}
        </li>
      ))}
    </ol>
  );
}
export function DealerStatus({
  rows,
}: {
  rows: {
    id: string;
    customer: string;
    equipment: string;
    model: string;
    progress_stage: string;
    stage: string;
    updated: number;
  }[];
}) {
  return (
    <div className="applications">
      <section className="card">
        <h2>Customer lease progress</h2>
        <small>Read-only · Your assigned customers</small>
        {!rows.length && "No lease requests yet."}
        {rows.map((x) => (
          <div key={x.id} className="dealerStep">
            <strong>
              {x.customer} · {x.equipment} {x.model}
            </strong>
            <p>
              {x.stage} · Updated{" "}
              {new Date(x.updated * 1000).toLocaleString("en-IN")}
            </p>
            <Progress stage={x.progress_stage} />
          </div>
        ))}
      </section>
    </div>
  );
}

type Props = {
  data: Data;
  busy: boolean;
  item: Journey & {
    id: string;
    revision: string;
    partner?: string;
    stage: string;
    lease?: {
      factory: string;
      machine: string;
      device_id?: string;
      due: string;
    };
  };
  submit: (body: unknown) => Promise<void>;
  download: (k: string) => void;
};
export default function LeaseJourney({
  data,
  item,
  busy,
  submit,
  download,
}: Props) {
  const [error, fail] = useState(""),
    [saving, lock] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const admin = data.role === "admin",
    customer = data.role === "customer";
  const stage = item.progress_stage,
    s = item.sanction,
    expired = s && s.valid < today(),
    disabled = busy || saving;
  const reusable = item.reuse_mra && item.mra_until! >= today();
  const linked = data.assets.find(
    (x) =>
      x.factory === item.lease?.factory && x.machine === item.lease.machine,
  );
  const exposure = item.exposure;
  useEffect(() => {
    modal.current?.close();
    fail("");
  }, [item.revision]);
  async function act(action: string, form?: HTMLFormElement) {
    fail("");
    lock(true);
    try {
      const body: Record<string, unknown> = { revision: item.revision, action };
      const files: Record<string, string> = {};
      if (form)
        for (const [key, value] of new FormData(form)) {
          if (value instanceof File) {
            if (
              !value.size ||
              value.size > 10485760 ||
              value.type !== "application/pdf"
            )
              throw Error("Attach a PDF of up to 10 MB per file.");
            files[key] = await encode(value);
          } else if (key === "asset") {
            [body.factory, body.machine] = value.split("/");
          } else if (["commissioned", "delivered"].includes(key))
            body[key] = true;
          else if (value) body[key] = value;
        }
      await submit({ ...body, files });
    } catch (e) {
      fail(String(e));
    } finally {
      lock(false);
    }
  }
  function field(name: string, label: string, type = "text", value?: number) {
    return (
      <label>
        {label}
        <input
          name={name}
          required={name !== "limit"}
          type={type}
          min={
            type === "date"
              ? today()
              : type === "number"
                ? name === "months"
                  ? 1
                  : 0
                : undefined
          }
          max={name === "months" ? 360 : undefined}
          step={type === "number" && name !== "months" ? 0.01 : undefined}
          defaultValue={value}
        />
      </label>
    );
  }
  function file(name: string) {
    return (
      <label>
        {records[name]} · PDF, max 10 MB
        <input name={name} type="file" required accept="application/pdf" />
      </label>
    );
  }
  function task(action: string, title: string, inputs: React.ReactNode) {
    return (
      <form
        className="journeyTask"
        onSubmit={(e) => {
          e.preventDefault();
          void act(action, e.currentTarget);
        }}
      >
        <div>{inputs}</div>
        <button disabled={disabled} className="primary">
          {title} <ArrowRight size={15} />
        </button>
      </form>
    );
  }
  const sanctionButton = admin && (
    <>
      <button
        className="primary"
        disabled={disabled}
        onClick={() => {
          fail("");
          modal.current?.showModal();
        }}
      >
        Record NBFC sanction
      </button>
      <dialog ref={modal} className="sanctionDialog">
        <div className="row">
          <h2>Record lender approval</h2>
          <button disabled={disabled} onClick={() => modal.current?.close()}>
            Close
          </button>
        </div>
        <p>
          Enter the approved terms exactly as issued by {item.partner}. The
          customer will see these terms and the letter.
        </p>
        {task(
          "sanction",
          "Publish sanction & notify customer",
          <>
            {file("sanction")}
            {field("reference", "Lender reference")}
            {field("amount", "Approved amount (₹)", "number")}
            {field("months", "Tenure (months)", "number", 60)}
            {field("monthly", "Monthly rental (₹)", "number")}
            {field("deposit", "Security deposit (₹)", "number", 0)}
            {field("advance", "Advance (₹)", "number", 0)}
            {field("valid", "Accept by", "date")}
            {field(
              "limit",
              "Total approved credit line (₹, optional)",
              "number",
            )}
          </>,
        )}
        {error && <div role="alert">{error}</div>}
      </dialog>
    </>
  );
  return (
    <section className="card journey">
      <Progress stage={stage} />
      {exposure && (
        <div className="journeyHint">
          Repeat equipment · Existing exposure {rs(exposure.existing)} + request{" "}
          {rs(exposure.delta)} = {rs(exposure.total)} ·{" "}
          {exposure.limit
            ? "Credit line " + rs(exposure.limit)
            : "No credit line recorded"}
        </div>
      )}
      {stage === "NBFC_PENDING" && (
        <>
          <div className="journeyTitle">
            <Clock3 />
            <div>
              <h2>Submitted to lending partner</h2>
              <small>Off-platform review · {item.partner}</small>
            </div>
          </div>
          <div className="termGrid">
            <div>
              Request reference<b>{item.reference || item.id.slice(0, 10)}</b>
            </div>
            <div>
              Follow-up target<b>{item.target_date || "Awaiting update"}</b>
            </div>
            <div>
              Equipment link<b>Pending deployment</b>
            </div>
          </div>
          <p>
            {admin
              ? "Record the sanction when the lender responds. Use the decision panel below for corrections or a decline."
              : "Axon will publish the lender’s decision here. No telemetry is required during underwriting."}
          </p>
          {sanctionButton}
        </>
      )}
      {s && stage !== "DECLINED" && (
        <>
          <div className="journeyTitle">
            <ShieldCheck />
            <div>
              <h2>
                {stage === "NBFC_APPROVED"
                  ? expired
                    ? "Sanction expired"
                    : "Your lender has approved the request"
                  : "Approved terms"}
              </h2>
              <small>
                {item.partner} · {s.reference} · Accept by {s.valid}
              </small>
            </div>
          </div>
          <div className="termGrid">
            {[
              ["Approved", rs(s.amount)],
              ["Tenure", s.months + " months"],
              ["Monthly rental", rs(s.monthly)],
              ["Deposit", rs(s.deposit)],
              ["Advance", rs(s.advance)],
            ].map(([k, v]) => (
              <div key={k}>
                {k}
                <b>{v}</b>
              </div>
            ))}
          </div>
          {stage === "NBFC_APPROVED" && (
            <>
              {customer && !expired && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act("accept");
                  }}
                >
                  <label className="journeyCheck">
                    <input type="checkbox" required />I have reviewed the
                    sanction letter and accept the commercial terms.
                  </label>
                  <div className="row">
                    <button className="primary" disabled={disabled}>
                      Accept terms
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        if (
                          confirm(
                            "Decline this sanction and close the request?",
                          )
                        )
                          void act("decline");
                      }}
                    >
                      Decline terms
                    </button>
                  </div>
                </form>
              )}
              {admin && (
                <div className="row">
                  <small>
                    In portal · {item.notice?.portal} · Email ·{" "}
                    {item.notice?.email}
                  </small>
                  {!expired && (
                    <button disabled={disabled} onClick={() => act("notify")}>
                      Send reminder
                    </button>
                  )}
                </div>
              )}
              {expired && sanctionButton}
            </>
          )}
        </>
      )}
      {stage === "AGREEMENTS_PENDING" && s && (
        <>
          <h2>Agreements & e-sign</h2>
          <div className="journeyHint">
            {item.reuse_mra ? "Master agreement reused · " : ""}Equipment
            schedule · {item.signature || "Awaiting issue"} {item.envelope}{" "}
            <br />
            Deposit and advance · {rs(s.deposit + s.advance)} · {item.payment}
          </div>
          <small>
            Sign through the lender’s signing service or offline. Axon records
            completion when the executed PDFs are received.
          </small>
          {admin &&
            !item.envelope &&
            task(
              "agreements",
              "Publish agreements",
              <>
                {!reusable && (
                  <>
                    {file("mra")}
                    {field("valid", "Master agreement valid until", "date")}
                  </>
                )}
                {file("schedule")}
                {field("reference", "Agreement / signing envelope reference")}
              </>,
            )}
          {admin &&
            item.envelope &&
            item.signature !== "Signed" &&
            task(
              "signed",
              "Confirm executed agreements",
              <>
                {!item.reuse_mra && file("signed_mra")}
                {file("signed_schedule")}
                {field("reference", "Signature receipt reference")}
              </>,
            )}
          {admin &&
            item.payment === "Pending" &&
            task(
              "payment",
              "Confirm funds received",
              <>
                {field("amount", "Amount received (₹)", "number")}
                {field("reference", "Receipt reference")}
              </>,
            )}
        </>
      )}
      {stage === "PROCUREMENT" && (
        <>
          <div className="journeyTitle">
            <Truck />
            <h2>
              Procurement ·{" "}
              {item.po ? "Awaiting dispatch" : "Awaiting purchase order"}
            </h2>
          </div>
          {admin &&
            (item.po
              ? task(
                  "dispatch",
                  "Confirm dispatch",
                  <>
                    {file("invoice")}
                    {field("reference", "Carrier and tracking reference")}
                  </>,
                )
              : task(
                  "order",
                  "Record issued PO",
                  <>
                    {file("po")}
                    {field("reference", "Purchase order number")}
                  </>,
                ))}
        </>
      )}
      {item.po && (
        <small>
          PO {item.po} · Tracking {item.tracking || "pending"}
        </small>
      )}
      {stage === "DEPLOYMENT_IOT" && (
        <>
          <div className="journeyTitle">
            <Radio />
            <h2>Delivery & device commissioning</h2>
          </div>
          <p>
            Pending deployment · Monitoring begins after equipment and device
            binding.
          </p>
          {admin &&
            task(
              "commission",
              "Activate lease & link monitoring",
              <>
                <label>
                  Registered equipment
                  <select name="asset" required>
                    <option value="">Choose available equipment</option>
                    {data.assets
                      .filter((x) => x.outcome === "available" || !x.outcome)
                      .map((x) => (
                        <option
                          key={x.factory + "/" + x.machine}
                          value={x.factory + "/" + x.machine}
                        >
                          {x.factory} / {x.machine} · {x.label}
                        </option>
                      ))}
                  </select>
                </label>
                {field("device", "Registered telemetry device ID")}
                {file("commissioning")}
                <label className="journeyCheck">
                  <input required type="checkbox" name="delivered" />
                  Delivery confirmed
                </label>
                <label className="journeyCheck">
                  <input required type="checkbox" name="commissioned" />
                  Commissioning signed off
                </label>
              </>,
            )}
        </>
      )}
      {stage === "ONBOARDED" && item.lease && (
        <div className="journeyHint">
          Lease active · {item.lease.factory} / {item.lease.machine} · Device{" "}
          {item.lease.device_id || "assigned"} · Monitoring{" "}
          {linked?.state || "awaiting portfolio update"} · Due {item.lease.due}
        </div>
      )}
      {item.records && (
        <div className="recordLinks">
          {Object.keys(item.records).map((k) => (
            <button key={k} onClick={() => download(k)}>
              <FileDown size={15} />
              {records[k]}
            </button>
          ))}
        </div>
      )}
      {error && <div role="alert">{error}</div>}
    </section>
  );
}
