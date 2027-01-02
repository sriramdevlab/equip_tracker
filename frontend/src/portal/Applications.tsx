import LeaseJourney, { DealerStatus, Journey, Progress } from "./LeaseJourney";
import { DocumentReview, Review } from "./DocumentReview";
import LeaseDocuments, { useDocuments } from "./LeaseDocuments";
import { useEffect, useState } from "react";
import { Data, RequestApi, keyOf, num, today } from "./api";

const companyFields = {
  legal_name: "Legal business name",
  entity: "Entity type",
  gstin: "GSTIN (if registered)",
  registration: "MCA CIN / LLPIN (if applicable)",
  incorporated: "Incorporation / formation date",
  address: "Registered address",
  signatory: "Authorized signatory",
  phone: "Contact phone",
  email: "Contact email",
};
const equipmentFields = {
  equipment: "Equipment type",
  model: "Make and model",
  supplier: "Supplier",
  quote_number: "Quotation reference",
  quote_date: "Quotation date",
  price: "Quoted total incl. taxes (₹)",
  site: "Installation address",
};
type Fields = Record<string, string>;
type Application = Journey & {
  id: string;
  revision: string;
  stage: string;
  customer: string;
  financier?: string;
  partner?: string;
  request: {
    company: Fields;
    equipment: string;
    model: string;
    price: number;
    supplier: string;
    quote_number: string;
    quote_date: string;
    site: string;
  };
  files: Fields;
  reviews?: Record<string, Review>;
  verification: Fields;
  history: { stage: string; at: number; role: string; note: string }[];
  terms?: {
    monthly: number;
    deposit: number;
    refund: number;
    conditions: string;
  };
  lease?: {
    device_id?: string;
    factory: string;
    machine: string;
    start: string;
    due: string;
  };
};
const money = (n: number) => "₹" + num(n);
const types: Fields = {
  incorporated: "date",
  quote_date: "date",
  price: "number",
  email: "email",
  phone: "tel",
};
function FieldsGrid({
  labels,
  values,
  edit = false,
}: {
  labels: Fields;
  values: Record<string, unknown>;
  edit?: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Object.entries(labels)
        .filter(([key]) => !edit || key !== "entity")
        .map(([key, label]) => (
          <label key={key}>
            {label}
            {edit ? (
              <input
                name={key}
                type={types[key] || "text"}
                defaultValue={String(values[key] ?? "")}
                required={!["gstin", "registration"].includes(key)}
                max={types[key] === "date" ? today() : undefined}
                min={key === "price" ? 0.01 : undefined}
                step={key === "price" ? 0.01 : undefined}
              />
            ) : (
              <strong className="block">
                {key === "price"
                  ? money(Number(values[key]))
                  : String(values[key] || "—")}
              </strong>
            )}
          </label>
        ))}
    </div>
  );
}
export default function Applications({
  api,
  data,
}: {
  api: RequestApi;
  data: Data;
}) {
  const [items, set] = useState<Application[]>([]),
    [selected, pick] = useState(""),
    [editing, edit] = useState(false),
    [customer, choose] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [loaded, ready] = useState(false);
  const admin = data.role === "admin",
    customerRole = data.role === "customer";
  const customers = data.organisations.filter((c) => c.role === "customer");
  const uid = admin ? customer : data.organisation?.uid || "";
  const [elig, setElig] = useState<{
    uid: string;
    mode: string;
    company: Fields;
    source: string;
    valid_until: string;
    exposure: number;
    limit: number;
    options: Parameters<ReturnType<typeof useDocuments>["setOptions"]>[0];
  }>();
  const [reuse, reuseSet] = useState(false);
  const prior = editing && !selected && elig?.uid === uid ? elig : undefined;
  const mode = prior && reuse ? prior.mode : "full";
  const docs = useDocuments(api, uid, selected, mode);
  useEffect(() => {
    let live = true;
    reuseSet(false);
    setElig(undefined);
    if (editing && uid && !selected)
      api("applications/eligibility/" + uid)
        .then((r) => {
          if (
            live &&
            r.mode !== "full" &&
            !r.options.high &&
            !r.options.collateral &&
            !r.options.used
          )
            setElig({ ...r, uid });
        })
        .catch(() => {
          if (live)
            fail(
              "Credit history unavailable. Full document review is available.",
            );
        });
    return () => {
      live = false;
    };
  }, [editing, uid, selected, api]);
  useEffect(() => {
    if (!editing && !busy) {
      const timer = setInterval(() => {
        if (document.visibilityState === "visible")
          api("applications")
            .then(set)
            .catch(() => {});
      }, 30000);
      return () => clearInterval(timer);
    }
  }, [api, editing, busy]);
  const account = admin
    ? customers.find((c) => c.uid === uid)
    : data.organisation;
  const item = items.find((x) => x.id === selected);
  const previous = items.find((x) => x.customer === uid);
  const company = item?.request.company ||
    previous?.request.company || {
      legal_name: account?.name,
      email: account?.email,
      address: account?.address,
      phone: account?.phone,
      signatory: account?.contact,
    };
  async function run(fn: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(String(e));
      window.scrollTo(0, 0);
    } finally {
      wait(false);
    }
  }
  function refresh() {
    return run(async () => {
      const [rows, rules] = await Promise.all([
        api("applications"),
        data.role === "dealer"
          ? Promise.resolve({ slots: [], entities: [], sections: [] })
          : api("applications/checklist"),
      ]);
      docs.setRules(rules);
      set(rows);
      ready(true);
      if (selected && !rows.some((x) => x.id === selected)) pick("");
    });
  }
  useEffect(() => {
    refresh();
  }, [api]);
  async function post(path: string, body: unknown) {
    const result: Application = await api("applications" + path, body);
    if (data.role === "financier" && !result.financier) {
      set((rows) => rows.filter((x) => x.id !== result.id));
      pick("");
    } else {
      set((rows) => [result, ...rows.filter((x) => x.id !== result.id)]);
      pick(result.id);
    }
    if (editing) docs.reset(undefined, true);
    edit(false);
    window.scrollTo(0, 0);
  }
  function download(kind: string) {
    run(async () => {
      const result = await api("applications/" + selected + "/files/" + kind);
      const url = URL.createObjectURL(
        new Blob(
          [Uint8Array.from(atob(result.content), (c) => c.charCodeAt(0))],
          { type: result.mime || "application/pdf" },
        ),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download =
        kind +
        "-" +
        selected.slice(0, 8) +
        (result.mime === "image/png"
          ? ".png"
          : result.mime === "image/jpeg"
            ? ".jpg"
            : ".pdf");
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
  }
  const stage = item?.stage;
  const allApproved =
    item &&
    Object.keys(item.files).length > 0 &&
    Object.keys(item.files).every(
      (k) => item.reviews?.[k]?.status === "Approved",
    );
  const corrections = Object.entries(item?.reviews || {}).filter(
    ([, r]) => r.status === "Changes needed",
  );
  const needsReplacement = corrections.some(
    ([k]) => docs.files[k] === item?.files[k],
  );
  const review = admin && stage === "Company review",
    lender = (admin || data.role === "financier") && stage === "NBFC review",
    accept = customerRole && !item?.sanction && stage === "Offer ready",
    activate = admin && !item?.sanction && stage === "Offer accepted",
    start = admin && stage === "Submitted";
  const matches = data.assets.filter(
    (x) =>
      x.lease?.outcome === "leased" &&
      x.lease.years === 5 &&
      x.lease.customer === item?.customer &&
      x.lease.financier === item?.financier,
  );
  const [accountKey, clearAccount] = useState(0);
  const customerSelector = admin && (
    <label>
      Customer account
      <select
        required
        disabled={!!item || busy}
        value={uid}
        onChange={(e) => {
          if (uid) {
            docs.reset();
            clearAccount((k) => k + 1);
          }
          choose(e.target.value);
        }}
      >
        <option value="">Select a customer</option>
        {customers.map((c) => (
          <option key={c.uid} value={c.uid}>
            {c.name} · {c.email}
          </option>
        ))}
      </select>
      {!customers.length && "Create a customer under Admin → Customers first."}
    </label>
  );
  if (data.role === "dealer")
    return error ? (
      <p role="alert">{error}</p>
    ) : (
      <DealerStatus
        rows={items.map((x) => ({
          ...x,
          equipment: (x as any).equipment,
          model: (x as any).model,
          updated: (x as any).updated,
        }))}
      />
    );
  return (
    <div className="applications">
      <div className="row mb-4">
        {editing || item ? (
          <button
            disabled={busy}
            onClick={() => {
              docs.reset();
              edit(false);
              pick("");
              fail("");
            }}
          >
            ← All requests
          </button>
        ) : (
          <small>{items.length} requests · One device per application</small>
        )}
        {!editing && (
          <button disabled={busy} onClick={refresh}>
            Refresh status
          </button>
        )}
        {!editing && !item && (admin || customerRole) && (
          <button
            disabled={!loaded || busy}
            className="primary"
            onClick={() => {
              docs.reset();
              choose("");
              edit(true);
            }}
          >
            + New lease request
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!loaded && !error && <p>Loading requests…</p>}
      {editing ? (
        <form
          onChange={(e) => {
            const el = e.target;
            if (el instanceof HTMLInputElement && el.name === "price")
              docs.setPrice(Number(el.value));
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!docs.complete || busy || needsReplacement) return;
            const form = new FormData(e.currentTarget);
            run(async () => {
              const fields = (labels: Fields) =>
                Object.fromEntries(
                  Object.keys(labels).map((k) => [
                    k,
                    String(form.get(k)).trim(),
                  ]),
                );
              const profile = fields(companyFields);
              for (const key of ["gstin", "registration"])
                profile[key] = profile[key].toUpperCase();
              await post(item ? "/" + item.id + "/resubmit" : "", {
                customer: uid,
                revision: item?.revision || "",
                request: {
                  company: mode === "full" ? profile : prior!.company,
                  ...fields(equipmentFields),
                  consent: true,
                },
                mode,
                source: mode === "full" ? undefined : prior?.source,
                confirmed: form.get("confirmed") === "on",
                files: docs.files,
                options: docs.flags,
              });
            });
          }}
        >
          <section className="card">
            <Progress stage="INTAKE_QUOTE" />
            <h2>1 · Company details</h2>
            {customerSelector}
            {prior && (
              <div className="journeyHint">
                <strong>
                  {prior.mode === "refresh"
                    ? "12-month credit refresh required"
                    : "Repeat equipment · Credit valid through " +
                      prior.valid_until}
                </strong>
                <p>
                  {prior.company.legal_name} · Existing exposure{" "}
                  {money(prior.exposure)} + this request {money(docs.price)} ={" "}
                  {money(prior.exposure + docs.price)}
                </p>
                <p>
                  {prior.mode === "refresh"
                    ? "Update bank statements, GST returns, ITR, audited financials and debt statements. Confirm the authorised signatory."
                    : prior.exposure + docs.price <= prior.limit
                      ? "Within the recorded credit line. Submit the new quote and specification directly for lender review."
                      : "Credit line unavailable or exceeded. Axon must review this request."}
                </p>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    reuseSet(!reuse);
                    docs.setEntity(prior.company.entity);
                    docs.setOptions(prior.options);
                  }}
                >
                  {reuse
                    ? "Material change · Use full review"
                    : prior.mode === "refresh"
                      ? "Open annual refresh"
                      : "Use verified profile"}
                </button>
                {reuse && (
                  <label className="journeyCheck">
                    <input type="checkbox" name="confirmed" required />I confirm
                    that {prior.company.signatory} is authorised and there are
                    no material business, collateral or ownership changes. This
                    is new equipment.
                  </label>
                )}
                {reuse && docs.price > 20000000 && (
                  <div role="alert">
                    Use full review for a quote above ₹2 crore.
                  </div>
                )}
              </div>
            )}
            {mode !== "full" ? (
              <FieldsGrid labels={companyFields} values={prior!.company} />
            ) : (
              <>
                <label>
                  Business type
                  <select
                    required
                    name="entity"
                    value={docs.entity}
                    onChange={(e) => docs.setEntity(e.target.value)}
                  >
                    <option value="">Select business type</option>
                    {docs.rules.entities.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <FieldsGrid
                  key={uid}
                  labels={companyFields}
                  values={company}
                  edit
                />
              </>
            )}
            <small>
              GSTIN and MCA details are reviewed manually. No government lookup
              is connected.
            </small>
          </section>
          <section className="card">
            <h2>2 · One device and supplier quote</h2>
            <FieldsGrid
              key={accountKey}
              labels={equipmentFields}
              values={item?.request || {}}
              edit
            />
          </section>
          <section className="card">
            <h2>3 · Documents and consent</h2>
            {docs.entity && !uid && (
              <div className="docAccount" role="status">
                {admin ? (
                  <>
                    <strong>Choose a customer to enable uploads</strong>
                    {customerSelector}
                  </>
                ) : (
                  "Your login is missing a linked customer account. Contact your administrator to enable uploads."
                )}
              </div>
            )}
            {!!corrections.length && (
              <div className="reviewGuide">
                <strong>Corrections requested</strong>
                {corrections.map(([k, r]) => (
                  <p key={k}>
                    {docs.rules.slots.find((s) => s.key === k.split("-")[0])
                      ?.label || "File"}{" "}
                    · {r.comment}{" "}
                    {docs.files[k] === item?.files[k]
                      ? "— Remove this file and attach the correction."
                      : "— Original removed"}
                  </p>
                ))}
              </div>
            )}
            {mode === "refresh" ? (
              <details open>
                <summary>
                  12-month refresh · Financial documents & equipment
                </summary>
                <LeaseDocuments docs={docs} busy={busy} />
              </details>
            ) : (
              <LeaseDocuments docs={docs} busy={busy} />
            )}
            <p>
              The lender confirms tenure, rental, deposit and any refund in the
              signed agreement.
            </p>
            <label>
              <input type="checkbox" required style={{ width: "auto" }} /> I
              confirm authorization to share these details and documents with
              Axon and the selected NBFC for review.
            </label>
            <button
              className="primary"
              disabled={
                busy ||
                !docs.complete ||
                needsReplacement ||
                (mode !== "full" && docs.price > 20000000)
              }
            >
              {busy ? "Saving…" : "Submit for Credit Verification"}
            </button>
          </section>
        </form>
      ) : !item ? (
        <section className="card">
          <h2>Lease requests</h2>
          {customerRole &&
            items
              .filter((x) => x.sanction && x.progress_stage === "NBFC_APPROVED")
              .map((x) => (
                <div key={x.id} className="journeyHint" role="status">
                  <strong>
                    {x.sanction!.valid < today()
                      ? "Sanction expired"
                      : "Your sanction letter is ready"}{" "}
                    · {x.request.equipment} {x.request.model}
                  </strong>
                  <p>
                    {x.partner} · {money(x.sanction!.amount)} · Valid through{" "}
                    {x.sanction!.valid}
                  </p>
                  <button className="primary" onClick={() => pick(x.id)}>
                    Review lender terms
                  </button>
                </div>
              ))}
          <small>Updates every 30 seconds while this page is open.</small>
          {loaded && !items.length && (
            <p>
              {data.role === "financier"
                ? "Requests assigned to your NBFC appear here."
                : "No applications yet. Start with a supplier quote for one device."}
            </p>
          )}
          {items.map((x) => (
            <button
              className="applicationRow"
              key={x.id}
              onClick={() => {
                pick(x.id);
                fail("");
              }}
            >
              <span>
                <strong>
                  {x.request.equipment} · {x.request.model}
                </strong>
                <small className="block">
                  {x.request.company.legal_name} · #{x.id.slice(0, 8)}
                </small>
              </span>
              <span>{money(x.request.price)}</span>
              <b>
                {x.progress_stage === "NBFC_PENDING"
                  ? "Awaiting lender"
                  : x.progress_stage === "AGREEMENTS_PENDING"
                    ? "Agreements & payment"
                    : x.progress_stage === "DEPLOYMENT_IOT"
                      ? "Delivery & commissioning"
                      : x.stage}{" "}
                →
              </b>
            </button>
          ))}
        </section>
      ) : (
        <div key={item.id}>
          <LeaseJourney
            item={item}
            data={data}
            busy={busy}
            download={download}
            submit={(body) => post("/" + item.id + "/onboarding", body)}
          />
          <section className="card">
            <div className="row">
              <h2>
                {item.request.company.legal_name} · #{item.id.slice(0, 8)}
              </h2>
              <strong>{item.stage}</strong>
            </div>
            {item.credit_valid_until && (
              <small>
                Credit review valid through {item.credit_valid_until} · New
                equipment is subject to an exposure check.
              </small>
            )}
            <p>
              {item.partner || "NBFC pending"} · KYC: {item.verification.kyc} ·
              MCA: {item.verification.mca}
            </p>
            {!item.sanction && (
              <p className="rounded-lg bg-teal-50 p-3">
                {
                  (
                    {
                      Submitted:
                        "Axon will review the company details and supplier quote.",
                      "Company review":
                        "Axon is checking the documents before selecting an NBFC.",
                      "Changes requested":
                        "Awaiting customer corrections. Only the applicant can replace documents and resubmit.",
                      "NBFC review":
                        "The selected financing partner is reviewing the application.",
                      "Offer ready":
                        "The customer can now review the rental and five-year money-back conditions.",
                      "Offer accepted":
                        "Axon will link the signed lease to the assigned equipment.",
                      "Lease activated":
                        "The lease was linked. Check the signed agreement for refund eligibility.",
                      Declined: "This request has closed.",
                    } as Fields
                  )[item.stage]
                }
              </p>
            )}
            <ol className="leaseTimeline">
              {item.history.map((h, i) => (
                <li key={i}>
                  <strong>{h.stage}</strong>
                  <small>
                    {new Date(h.at * 1000).toLocaleString()} · {h.role}
                  </small>
                  {h.note && <p>{h.note}</p>}
                </li>
              ))}
            </ol>
            {stage === "Changes requested" && customerRole && (
              <button
                className="primary"
                onClick={() => {
                  docs.reset(item);
                  choose(item.customer);
                  edit(true);
                }}
              >
                Edit and resubmit
              </button>
            )}
            {item.lease && (
              <p>
                Equipment {item.lease.factory}/{item.lease.machine} · Started{" "}
                {item.lease.start} · Due {item.lease.due}
              </p>
            )}
          </section>
          <section className="card">
            <h2>Equipment and quote</h2>
            <FieldsGrid labels={equipmentFields} values={item.request} />
            <details>
              <summary>Company and signatory details</summary>
              <FieldsGrid
                labels={companyFields}
                values={item.request.company}
              />
            </details>
          </section>
          <DocumentReview
            item={item}
            rules={docs.rules}
            active={start || review}
            busy={busy}
            api={api}
            download={download}
            save={async (k, status, comment) => {
              wait(true);
              fail("");
              try {
                const updated: Application = await api(
                  "applications/" + item.id + "/files/" + k + "/review",
                  { revision: item.revision, status, comment },
                );
                set((rows) =>
                  rows.map((x) => (x.id === updated.id ? updated : x)),
                );
                return true;
              } catch (e) {
                fail(String(e));
                return false;
              } finally {
                wait(false);
              }
            }}
          />
          {item.terms && (
            <section className="card">
              <h2>Five-year offer · {item.partner}</h2>
              <div className="row">
                <strong>{money(item.terms.monthly)} / month × 60</strong>
                <span>Deposit {money(item.terms.deposit)}</span>
                <strong>
                  Money back after year 5 · {money(item.terms.refund)}
                </strong>
              </div>
              <p>{item.terms.conditions}</p>
              <small>
                Subject to the signed agreement. Accepting here records your
                decision only. No funds are transferred.
              </small>
            </section>
          )}
          {(start || review || lender || accept || activate) && (
            <form
              className="card"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const action = (
                  (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement
                )?.value;
                const asset = matches.find(
                  (x) => keyOf(x) === form.get("asset"),
                );
                if (!action) return;
                run(() =>
                  post("/" + item.id + "/decision", {
                    action,
                    revision: item.revision,
                    note: form.get("note"),
                    financier:
                      action === "forward" ? form.get("partner") : undefined,
                    factory: asset?.factory,
                    machine: asset?.machine,
                  }),
                );
              }}
            >
              <h2>
                {lender
                  ? "Lender corrections or decline"
                  : review
                    ? "Review outcome"
                    : "Next step"}
              </h2>
              {review && !allApproved && (
                <small>
                  {corrections.length
                    ? "Request changes to send all file comments to the customer."
                    : "Approve every document to unlock NBFC submission."}
                </small>
              )}
              {review && (
                <>
                  <label>
                    NBFC partner
                    <select name="partner" required>
                      <option value="">Select NBFC</option>
                      {data.organisations
                        .filter((c) => c.role === "financier")
                        .map((c) => (
                          <option key={c.uid} value={c.uid}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    <input type="checkbox" required style={{ width: "auto" }} />{" "}
                    I reviewed the company details and applicable KYC and MCA
                    documents manually.
                  </label>
                </>
              )}
              {activate && (
                <label>
                  Assign the equipment under Admin → Equipment first, then link
                  its matching five-year lease.
                  <select required name="asset">
                    <option value="">Select leased device</option>
                    {matches.map((x) => (
                      <option key={keyOf(x)} value={keyOf(x)}>
                        {keyOf(x)} · {x.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Message visible to all parties
                <input
                  name="note"
                  maxLength={600}
                  placeholder="Required for corrections or rejection"
                />
              </label>
              <div className="row">
                {(review || lender) && (
                  <>
                    <button disabled={busy} formNoValidate value="return">
                      Request changes
                    </button>
                    <button disabled={busy} formNoValidate value="reject">
                      Reject
                    </button>
                  </>
                )}
                {accept && (
                  <button disabled={busy} value="decline">
                    Decline offer
                  </button>
                )}
                {!lender && (
                  <button
                    className="primary"
                    disabled={busy || (review && !allApproved)}
                    value={
                      start
                        ? "review"
                        : review
                          ? "forward"
                          : accept
                            ? "accept"
                            : "activate"
                    }
                  >
                    {start
                      ? "Begin company review"
                      : review
                        ? "Send to NBFC"
                        : accept
                          ? "Accept offer"
                          : "Link active lease"}
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
