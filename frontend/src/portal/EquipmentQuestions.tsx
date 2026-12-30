import { useState } from "react";
import type { Asset, RequestApi } from "./api";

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

type Turn = {
  question: string;
  answer: string;
  sources: { topic: string; record: string; definition: string }[];
  last_seen?: number;
  fallback?: boolean;
};

export default function EquipmentQuestions({
  asset,
  api,
}: {
  asset: Asset;
  api: RequestApi;
}) {
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  async function ask(text: string) {
    const question = text.trim();
    if (!question || pending) return;
    setPending(question);
    setInput("");
    setError("");
    try {
      const reply = await api(
        "equipment-chat/" + asset.factory + "/" + asset.machine,
        {
          question,
          previous: turns.slice(-4).map((t) => t.question),
          replies: turns.slice(-4).map((t) => t.answer.slice(0, 500)),
        },
      );
      setTurns((old) => [...old.slice(-7), { ...reply, question }]);
    } catch (e) {
      if ((e as { status?: number }).status === 503) {
        setTurns((old) => [
          ...old.slice(-7),
          {
            question,
            answer: answerEquipment(asset, question),
            sources: [],
            last_seen: asset.last_seen,
            fallback: true,
          },
        ]);
      } else {
        setTurns([]);
        setError(
          "Unable to verify this equipment. Refresh the portfolio and try again.",
        );
      }
    } finally {
      setPending("");
    }
  }
  return (
    <section className="card space-y-3">
      <div className="row">
        <h2>Axon AI Engine</h2>
        {!!turns.length && (
          <button
            type="button"
            disabled={!!pending}
            onClick={() => {
              setTurns([]);
              setInput("");
            }}
          >
            Clear chat
          </button>
        )}
      </div>
      <small>
        Equipment records for {asset.label} · Follow-ups use the last four
        exchanges
      </small>
      <div className="flex flex-wrap gap-2">
        {prompts.map((p) => (
          <button
            key={p}
            type="button"
            disabled={!!pending}
            onClick={() => ask(p)}
          >
            {p}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="space-y-3 break-words">
        {turns.map((t, i) => (
          <div key={i} className="border-t pt-3">
            <strong>{t.question}</strong>
            <p className="leading-relaxed">{t.answer}</p>
            {!!t.sources.length && (
              <details className="my-2">
                <summary className="cursor-pointer">
                  View supporting records
                </summary>
                {t.sources.map((s) => (
                  <div key={s.topic} className="my-2">
                    <strong className="capitalize">{s.topic}</strong>
                    <p>{s.record}</p>
                    <small>{s.definition}</small>
                  </div>
                ))}
              </details>
            )}
            <small>
              {t.fallback && "Basic lookup · "}Last device reading ·{" "}
              {t.last_seen
                ? new Date(t.last_seen * 1000).toLocaleString()
                : "Unavailable"}
            </small>
          </div>
        ))}
        {pending && <p>Checking {asset.label}…</p>}
        {error && <p>{error}</p>}
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <input
          className="min-w-0 flex-1"
          aria-label="Equipment question"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={300}
          placeholder={
            turns.length ? "Ask a follow-up…" : "Ask about this machine…"
          }
        />
        <button className="primary" disabled={!!pending || !input.trim()}>
          Ask
        </button>
      </form>
    </section>
  );
}
