import { useState } from "react";
import type { Asset } from "./api";

const prompts = [
  "How much life is left?",
  "What is the health score?",
  "How many hours has it run?",
  "When is buyback?",
];
const hours = (n: number) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " h";

export function answerEquipment(a: Asset, question: string) {
  const q = question.toLowerCase().trim();
  const unknown =
    "I can only check this equipment’s recorded status, health, usage, rated life and lease. Try one of the questions above.";
  const machineRefs = q.match(/\b[a-z][a-z0-9]*[-_]\d+\b/g) ?? [];
  if (
    machineRefs.some(
      (ref) => ![a.machine, a.label].some((id) => id.toLowerCase() === ref),
    )
  )
    return unknown;
  if (
    /\b(other|all|compare|fleet|today|yesterday|week|month|year|tomorrow|last night|trend|average|history|previous|predict|future)\b/.test(
      q,
    )
  )
    return unknown;
  if (
    /\b(why|cause|diagnos\w*|faulty|safe|repair|maintenance|service|fail\w*|breakdown|replace\w*|bearing|component|motor|spindle)\b/.test(
      q,
    )
  )
    return "The equipment record cannot establish a fault cause, failure date or safe operating condition. Ask your service team to review the readings and inspection history.";
  if (
    /\b(price|cost|payment|emi|rent|amount|credit|rate|value|balance|extend|change|update|delete|start it|stop it)\b/.test(
      q,
    )
  )
    return unknown;
  const answers: string[] = [];
  const buyback = /buy[ -]?back|repurchase/.test(q);
  const life =
    /life|remaining hours?|hours? remaining|hours? left|how long.*last/.test(q);
  const lease = /lease|leasing/.test(q);
  if (buyback) {
    answers.push(
      a.due
        ? "Recorded buyback date: " + a.due + "."
        : "No buyback date is recorded.",
    );
    if (a.at_buyback != null && a.daily != null)
      answers.push(
        "Estimated life at buyback: " +
          hours(a.at_buyback) +
          " assuming " +
          hours(a.daily) +
          " per day.",
      );
    else if (life) answers.push("Life at buyback is unavailable.");
  }
  if (lease && !buyback) {
    if (/end|expire|expiry|remaining|left/.test(q))
      answers.push("A confirmed lease end date is unavailable in this view.");
    else
      answers.push(
        a.start
          ? "Lease started on " + a.start + "."
          : "No lease start date is recorded.",
      );
    if (/hours?|usage|run/.test(q) && !/left|remaining/.test(q))
      answers.push(
        a.lease_hours == null
          ? "Lease hours are unavailable."
          : "Recorded lease hours: " + hours(a.lease_hours) + ".",
      );
  }
  if (life && !buyback && !lease) {
    answers.push(
      a.remaining == null
        ? "Remaining life is unavailable. Ask the equipment administrator to check the rated hours."
        : hours(a.remaining) +
            (a.percent == null ? "" : " (" + a.percent + "%)") +
            " of rated life remains after " +
            hours(a.hours) +
            " of total use. This estimate uses rated hours and does not predict a failure date.",
    );
  }
  if (/health|score|condition/.test(q))
    answers.push(
      a.health == null || a.state === "offline"
        ? "No current health score is available."
        : "The recorded health score is " +
            a.health +
            "%. This is separate from remaining rated life.",
    );
  if (
    /status|state|online|offline|running|stopped|working|connected|last (seen|reading)/.test(
      q,
    ) &&
    !lease
  )
    answers.push("Last recorded status: " + a.state + ".");
  if (
    !lease &&
    !life &&
    !buyback &&
    /hours?|usage|runtime|idle|has .* run|utili[sz]ation/.test(q)
  ) {
    const observed = a.run + a.idle;
    answers.push(
      "Total meter hours: " +
        hours(a.hours) +
        ". Recorded running time: " +
        hours(a.run / 3600) +
        ". Idle time: " +
        hours(a.idle / 3600) +
        ".",
    );
    if (/utili[sz]ation/.test(q))
      answers.push(
        observed
          ? "Utilisation was " +
              Math.round((100 * a.run) / observed) +
              "% of recorded running and idle time."
          : "No running or idle time is recorded.",
      );
  }
  return answers.join(" ") || unknown;
}

export default function EquipmentQuestions({ asset }: { asset: Asset }) {
  const [input, setInput] = useState("");
  const [question, ask] = useState("");
  return (
    <section className="card space-y-3">
      <h2>Axon AI Engine</h2>
      <small>Answers from the equipment record for {asset.label} only</small>
      <div className="flex flex-wrap gap-2">
        {prompts.map((p) => (
          <button
            type="button"
            key={p}
            onClick={() => {
              setInput(p);
              ask(p);
            }}
          >
            {p}
          </button>
        ))}
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input.trim());
        }}
      >
        <input
          className="min-w-0 flex-1"
          aria-label="Equipment question"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            ask("");
          }}
          maxLength={300}
          placeholder="Ask about this machine…"
        />
        <button className="primary" disabled={!input.trim()}>
          Ask
        </button>
      </form>
      <div aria-live="polite">
        {question && (
          <>
            <p className="leading-relaxed">
              <strong>{asset.label} · </strong>
              {answerEquipment(asset, question)}
            </p>
            <small>
              Last device reading ·{" "}
              {asset.last_seen
                ? new Date(asset.last_seen * 1000).toLocaleString()
                : "Unavailable"}
            </small>
          </>
        )}
      </div>
    </section>
  );
}
